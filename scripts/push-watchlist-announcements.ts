// 抓取自选股巨潮（cninfo）最新公告并推送到本站 /api/ingest/items。
// 用法：node --env-file=.env scripts/push-watchlist-announcements.ts [--days 14] [--dry-run]

import { execFileSync } from "node:child_process";

interface WatchStock {
  sourceId: string;
  sourceName: string;
  code: string;
  orgId: string;
  name: string;
  column: "szse" | "sse";
  plate: "sz" | "sh";
}

const WATCHLIST: WatchStock[] = [
  { sourceId: "ext-cninfo-001289", sourceName: "巨潮公告 · 龙源电力 (001289)", code: "001289", orgId: "9900009768", name: "龙源电力", column: "szse", plate: "sz" },
  { sourceId: "ext-cninfo-000425", sourceName: "巨潮公告 · 徐工机械 (000425)", code: "000425", orgId: "gssz0000425", name: "徐工机械", column: "szse", plate: "sz" },
  { sourceId: "ext-cninfo-001696", sourceName: "巨潮公告 · 宗申动力 (001696)", code: "001696", orgId: "gssz0001696", name: "宗申动力", column: "szse", plate: "sz" },
  { sourceId: "ext-cninfo-600576", sourceName: "巨潮公告 · 祥源文旅 (600576)", code: "600576", orgId: "gssh0600576", name: "祥源文旅", column: "sse", plate: "sh" },
];

// 过滤无实质基本面变化的程序性附件，节省模型额度
const NOISE_TITLE_RE = /法律意见书|独立董事(?:候选人|提名人)声明|独立董事述职报告|核查意见|鉴证报告|议事规则|工作细则|管理制度|章程修正案|董事会决议公告|监事会决议公告|召开.*股东(?:大)?会的通知|股东(?:大)?会决议公告/;

interface CninfoItem {
  announcementId: string;
  announcementTitle: string;
  announcementTime: number;
  adjunctUrl: string;
  secCode: string;
  secName: string;
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

async function fetchAnnouncements(stock: WatchStock, days: number): Promise<CninfoItem[]> {
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400_000);
  const body = new URLSearchParams({
    stock: `${stock.code},${stock.orgId}`,
    tabName: "fulltext",
    pageSize: "30",
    pageNum: "1",
    column: stock.column,
    plate: stock.plate,
    seDate: `${formatDate(start)}~${formatDate(end)}`,
    isHLtitle: "false",
  });
  const res = await fetch("http://www.cninfo.com.cn/new/hisAnnouncement/query", {
    method: "POST",
    headers: {
      "User-Agent": "Mozilla/5.0",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!res.ok) throw new Error(`cninfo ${stock.code} HTTP ${res.status}`);
  const data = (await res.json()) as { announcements?: CninfoItem[] | null };
  return (data.announcements ?? []).filter((a) => a.announcementTitle && a.adjunctUrl && !NOISE_TITLE_RE.test(a.announcementTitle));
}

async function extractPdfText(pdfUrl: string): Promise<string | null> {
  try {
    const res = await fetch(pdfUrl, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const py = [
      "import sys, io, pypdf",
      "reader = pypdf.PdfReader(io.BytesIO(sys.stdin.buffer.read()))",
      "parts = [(p.extract_text() or '').strip() for p in reader.pages[:10]]",
      "text = '\\n\\n'.join(x for x in parts if x)",
      "sys.stdout.write(text[:8000])",
    ].join("\n");
    const out = execFileSync("python3", ["-c", py], {
      input: buf,
      maxBuffer: 4 * 1024 * 1024,
      timeout: 20_000,
    });
    const text = out.toString("utf8").trim();
    return text.length >= 20 ? text : null;
  } catch {
    return null;
  }
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const daysIdx = process.argv.indexOf("--days");
  const days = daysIdx > 0 ? Number(process.argv[daysIdx + 1]) || 14 : 14;
  const apiBase = (process.env.API_BASE_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
  const token = process.env.INGEST_TOKEN || "";

  if (!dryRun && token.length < 16) {
    console.error("缺少有效的 INGEST_TOKEN（至少 16 位），请在 .env 中配置。");
    process.exit(1);
  }

  for (const stock of WATCHLIST) {
    const anns = await fetchAnnouncements(stock, days);
    const items = [];
    for (const a of anns) {
      const url = `https://static.cninfo.com.cn/${a.adjunctUrl.replace(/^\//, "")}`;
      const bodyText = dryRun ? null : await extractPdfText(url);
      items.push({
        title: `${stock.name}（${stock.code}）：${a.announcementTitle.replace(/<[^>]+>/g, "").trim()}`,
        url,
        publishedAt: new Date(a.announcementTime).toISOString(),
        author: stock.name,
        ...(bodyText ? { bodyText, excerpt: bodyText.slice(0, 300) } : {}),
        externalId: `cninfo-${stock.code}-${a.announcementId}`,
      });
    }

    if (dryRun) {
      console.log(`[dry-run] ${stock.name} (${stock.code}): ${items.length} 条有效公告`);
      for (const it of items.slice(0, 5)) console.log(`  - ${it.publishedAt.slice(0, 10)} ${it.title}`);
      continue;
    }

    if (items.length === 0) {
      console.log(`${stock.name} (${stock.code}): 近 ${days} 天无新增重要公告`);
      continue;
    }

    const res = await fetch(`${apiBase}/api/ingest/items`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sourceId: stock.sourceId,
        sourceName: stock.sourceName,
        items: items.slice(0, 50),
      }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`推送 ${stock.sourceId} 失败 HTTP ${res.status}: ${text}`);
    console.log(`${stock.name} (${stock.code}): 推送 ${items.length} 条 -> ${text}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
