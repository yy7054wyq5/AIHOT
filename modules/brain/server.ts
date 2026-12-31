// 个股研判模块的后端：公开页读取、投资逻辑追加、定时研判和复盘。数据只读公开快照；
// 追加投资逻辑需要防跨站校验，旧版本和审计记录都留在库里，不对外暴露。
import { z } from "zod";
import { modelCallsEnabled } from "@aihot/backend/config";
import { defineServerModule } from "@aihot/backend/modules";
import { siteUrl } from "@aihot/backend/publication/links";
import type { BrainStock } from "./lib/profile.ts";
import { runBrainJudgments } from "./lib/research.ts";
import { issueBrainCsrf, sameOriginRequest, verifyBrainCsrf } from "./lib/security.ts";
import { readBrainOverview, saveBrainProfile } from "./lib/store.ts";
import { verifyBrainJudgments } from "./lib/verify.ts";

const SaveProfileSchema = z.object({
  code: z.string().trim().min(1).max(20),
  logic: z.string().trim().min(1).max(20_000),
});

function isJson(req: { headers: Record<string, unknown> }): boolean {
  const raw = req.headers["content-type"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return String(value ?? "").split(";")[0]?.trim().toLowerCase() === "application/json";
}

export function brainServer(stocks: readonly BrainStock[]) {
  return defineServerModule({
    name: "brain",
    models: {
      brainJudge: {
        label: "个股研判（研究和反证，一次结构化模型调用）",
        env: "BRAIN_MODEL",
        purposes: ["brain_judgment"],
      },
    },
    schedules: [
      // 每半小时看一眼自选股的新公告和相关新闻，有新触发就做一次研判；模型关闭时不排程。
      { name: "brain.judge", cron: "*/30 * * * *", run: () => runBrainJudgments(stocks), when: () => modelCallsEnabled() },
      // 收盘后自选股日线在 15:35 更新，15:50 自动复盘新判断的 D+1/D+3/D+5。
      { name: "brain.verify", cron: "50 15 * * 1-5", run: () => verifyBrainJudgments(stocks) },
    ],
    llms: () => ({
      pages: [`- [首页 · 个股研判](${siteUrl("/")}): 自选股的长期档案、投资逻辑、历史判断与复盘，任何访问者都可以追加投资逻辑`],
    }),
    http: (app) => {
      app.get("/api/site/brain", async (_req, reply) => {
        reply.header("Cache-Control", "private, no-store");
        return { ...await readBrainOverview(stocks), csrf: issueBrainCsrf() };
      });
      app.get<{ Params: { topicSlug: string } }>("/api/site/brain/:topicSlug", async (req, reply) => {
        reply.header("Cache-Control", "private, no-store");
        const stock = stocks.find((item) => item.topicSlug === req.params.topicSlug);
        if (!stock) return reply.code(404).send({ detail: "Unknown watchlist topic." });
        const [view] = (await readBrainOverview([stock])).stocks;
        return { stock: view!, csrf: issueBrainCsrf() };
      });
      app.post("/api/site/brain/profiles", async (req, reply) => {
        reply.header("Cache-Control", "private, no-store");
        const token = req.headers["x-csrf-token"];
        if (!isJson(req) || !sameOriginRequest(req.headers) || !verifyBrainCsrf(typeof token === "string" ? token : undefined)) {
          return reply.code(403).send({ detail: "Missing or stale CSRF token." });
        }
        const parsed = SaveProfileSchema.safeParse(req.body);
        if (!parsed.success) {
          return reply.code(400).send({
            detail: parsed.error.issues.map((issue) => `${issue.path.join(".") || "请求"}: ${issue.message}`).join("; ").slice(0, 300),
          });
        }
        const stock = stocks.find((item) => item.code === parsed.data.code);
        if (!stock) return reply.code(404).send({ detail: "Unknown watchlist stock." });
        const version = await saveBrainProfile(stock.code, parsed.data.logic, "public");
        return { ok: true, version };
      });
    },
  });
}
