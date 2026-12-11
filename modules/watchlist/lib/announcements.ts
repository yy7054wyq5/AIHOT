// 自选股的巨潮（cninfo）公告：只有新增的公告才进精选，程序性附件直接挡掉，省掉模型和正文抓取的额度。
import { spawn } from "node:child_process";
import type { WatchStock } from "./watchlist.ts";

/** 把 PDF 交给 python3 读文字；读不出来（没装 pypdf、超时、坏文件）就当没有正文。 */
function pdfTextWithPython(script: string, input: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("python3", ["-c", script], { stdio: ["pipe", "pipe", "ignore"] });
    let out = "";
    const finish = (error: Error | null) => {
      clearTimeout(timer);
      child.kill();
      if (error) reject(error);
      else resolve(out);
    };
    const timer = setTimeout(() => finish(new Error("python3 读 PDF 超时")), 20_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (out.length < 40_000) out += chunk;
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => finish(code === 0 ? null : new Error(`python3 退出码 ${code}`)));
    child.stdin.end(input);
  });
}

/** 没有实质基本面变化的程序性附件：股东会通知、法律意见书、核查意见这类，不进精选。 */
export const PROGRAM_NOISE = /法律意见书|独立董事(?:候选人|提名人)声明|独立董事述职报告|核查意见|鉴证报告|议事规则|工作细则|管理制度|章程修正案|董事会决议公告|监事会决议公告|召开.*股东(?:大)?会的通知|股东(?:大)?会决议公告/;

const USER_AGENT = "Mozilla/5.0 (compatible; aihot-watchlist)";

export interface Announcement {
  /** 巨潮的公告编号，用来判断这条公告是不是新的。 */
  id: string;
  /** 公告标题，去掉接口加的高亮标签。 */
  title: string;
  at: Date;
  /** 公告 PDF 的地址。 */
  url: string;
}

/** 巨潮的公告正文是 PDF：能读出文字就带上，让评分看到金额、数量这些标题里没有的事实；读不出就只发标题。 */
export async function announcementText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const pdf = Buffer.from(await res.arrayBuffer());
    const script = [
      "import sys, io, pypdf",
      "reader = pypdf.PdfReader(io.BytesIO(sys.stdin.buffer.read()))",
      "parts = [(page.extract_text() or '').strip() for page in reader.pages[:10]]",
      "sys.stdout.write('\\n\\n'.join(part for part in parts if part)[:8000])",
    ].join("\n");
    const text = (await pdfTextWithPython(script, pdf)).trim();
    return text.length >= 20 ? text : null;
  } catch {
    return null;
  }
}

function title(tag: string): string {
  return tag.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

function ymd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** 解析巨潮的 hisAnnouncement 回答：挡掉程序性附件，按顺序返回（新的在前）。 */
export function parseAnnouncements(payload: unknown): Announcement[] {
  const rows = (payload as { announcements?: unknown } | null | undefined)?.announcements;
  if (!Array.isArray(rows)) return [];
  const found: Announcement[] = [];
  for (const row of rows) {
    const item = (row ?? {}) as Record<string, unknown>;
    const id = typeof item.announcementId === "string" ? item.announcementId : "";
    const adjunct = typeof item.adjunctUrl === "string" ? item.adjunctUrl : "";
    const heading = typeof item.announcementTitle === "string" ? title(item.announcementTitle) : "";
    const at = typeof item.announcementTime === "number" ? item.announcementTime : Number(item.announcementTime);
    if (!id || !adjunct || !heading || !Number.isFinite(at)) continue;
    if (PROGRAM_NOISE.test(heading)) continue;
    found.push({ id, title: heading, at: new Date(at), url: `https://static.cninfo.com.cn/${adjunct.replace(/^\/+/, "")}` });
  }
  return found;
}

/** 查一个时间段的一页公告。seDate 的格式是 2026-12-03~2026-12-10。 */
export async function queryAnnouncements(
  stock: WatchStock, start: Date, end: Date, pageNum = 1, pageSize = 30,
): Promise<{ items: Announcement[]; pages: number }> {
  const body = new URLSearchParams({
    stock: `${stock.code},${stock.cninfo.orgId}`,
    tabName: "fulltext",
    pageSize: String(pageSize),
    pageNum: String(pageNum),
    column: stock.cninfo.column,
    plate: stock.cninfo.plate,
    seDate: `${ymd(start)}~${ymd(end)}`,
    isHLtitle: "false",
  });
  const res = await fetch("http://www.cninfo.com.cn/new/hisAnnouncement/query", {
    method: "POST",
    headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`cninfo ${stock.code} HTTP ${res.status}`);
  const payload = (await res.json()) as { totalpages?: number };
  return { items: parseAnnouncements(payload), pages: Number(payload.totalpages) || 1 };
}

/** 读这只股票最近几天的公告。 */
export async function fetchAnnouncements(stock: WatchStock, days = 3, now = new Date()): Promise<Announcement[]> {
  const { items } = await queryAnnouncements(stock, new Date(now.getTime() - days * 86_400_000), now);
  return items;
}
