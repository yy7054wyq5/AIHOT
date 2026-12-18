// 影子模式：给最近入库的新闻和公告算一个和 6 只自选股的向量相关度（余弦），只存分、只在主题页的
// “相关动态”里展示；不改主题归属，也不进 K 线。等分数分布和人工标注校准阈值后再说并入。
import { sql } from "@aihot/backend/db";
import { EMBEDDING_MODEL, embeddingsAvailable, ensureEmbeddings } from "@aihot/backend/providers/embeddings";
import { WATCHLIST, type WatchStock } from "./watchlist.ts";

/** 主题页“相关动态”的最低分。 */
export const RELATED_MIN_SCORE = 0.55;
/** 只给最近这段入库的文章算分：留在向量表的保留窗口内，不会刚算完就被清掉。 */
const WINDOW_DAYS = 14;
/** 一次最多算多少篇，避免把工作进程堵住。 */
const MAX_PER_RUN = 120;

/** 股票画像：名称、代码、行业、概念词，向量对比的就是这段文字。 */
export function profileText(stock: WatchStock): string {
  return `${stock.name} ${stock.code}。行业：${stock.industry}。概念：${stock.concepts.join("、")}。`;
}

/** 文章向量对比的文字：标题和摘要。 */
export function articleText(title: string, summary: string | null): string {
  return summary ? `${title}\n${summary}` : title;
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** 给还没算过分的近期公开文章算与 6 只自选股的相似度，写进 watchlist_relevance。 */
export async function scoreRelevance(now = new Date(), limit = MAX_PER_RUN): Promise<{ scored: number; skipped?: string }> {
  if (!embeddingsAvailable()) return { scored: 0, skipped: "no-embeddings" };
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const rows = await sql<{ article_id: string; title: string; summary: string }[]>`
    SELECT p.article_id, coalesce(p.title, a.title) AS title, coalesce(p.summary, '') AS summary
    FROM publications p JOIN articles a ON a.id = p.article_id
    WHERE p.visibility = 'public' AND p.discovered_at > ${since}
      AND NOT EXISTS (
        SELECT 1 FROM watchlist_relevance r WHERE r.article_id = p.article_id AND r.model = ${EMBEDDING_MODEL}
      )
    ORDER BY p.discovered_at DESC
    LIMIT ${limit}`;
  if (!rows.length) return { scored: 0 };
  const inputs = [
    ...WATCHLIST.map((stock) => ({ id: `profile:${stock.code}`, text: profileText(stock) })),
    ...rows.map((row) => ({ id: `rel:${row.article_id}`, text: articleText(row.title, row.summary) })),
  ];
  const vectors = await ensureEmbeddings(inputs);
  const profiles = WATCHLIST.flatMap((stock) => {
    const vector = vectors.get(`profile:${stock.code}`);
    return vector ? [{ code: stock.code, vector }] : [];
  });
  if (!profiles.length) return { scored: 0 };
  const scored: Array<{ article_id: string; code: string; score: number; model: string }> = [];
  for (const row of rows) {
    const vector = vectors.get(`rel:${row.article_id}`);
    if (!vector) continue;
    for (const profile of profiles) {
      scored.push({ article_id: row.article_id, code: profile.code, score: cosine(vector, profile.vector), model: EMBEDDING_MODEL });
    }
  }
  if (!scored.length) return { scored: 0 };
  await sql`
    INSERT INTO watchlist_relevance ${sql(scored, "article_id", "code", "score", "model")}
    ON CONFLICT (article_id, code) DO UPDATE SET score = excluded.score, model = excluded.model, updated_at = now()`;
  return { scored: rows.filter((row) => vectors.has(`rel:${row.article_id}`)).length };
}

export interface RelatedArticle {
  id: string;
  title: string;
  date: string;
  score: number;
}

/** 一只自选股的相关动态：分数过线的近期公开文章，新的在前。影子展示用，不影响任何归属。 */
export async function relatedArticles(code: string, limit = 20, minScore = RELATED_MIN_SCORE): Promise<RelatedArticle[]> {
  const rows = await sql<{ article_id: string; title: string; published_at: Date; score: number }[]>`
    SELECT r.article_id, coalesce(p.title, a.title) AS title, p.published_at, r.score
    FROM watchlist_relevance r
    JOIN publications p ON p.article_id = r.article_id
    JOIN articles a ON a.id = r.article_id
    WHERE r.code = ${code} AND r.model = ${EMBEDDING_MODEL} AND r.score >= ${minScore} AND p.visibility = 'public'
    ORDER BY p.published_at DESC
    LIMIT ${limit}`;
  return rows.map((row) => ({
    id: row.article_id,
    title: row.title,
    date: row.published_at.toISOString(),
    score: row.score,
  }));
}
