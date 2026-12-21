// 影子模式：给最近入库的新闻和公告算一个和 6 只自选股的向量相关度（余弦），只存分、只在主题页的
// “相关动态”里展示；不改主题归属，也不进 K 线。等分数分布和人工标注校准阈值后再说并入。
import { sql } from "@aihot/backend/db";
import { listedCondition } from "@aihot/backend/publication/scope";
import { findTopic, relatedReportsCondition, TOPICS } from "@aihot/backend/publication/topics";
import { EMBEDDING_MODEL, embeddingsAvailable, ensureEmbeddings } from "@aihot/backend/providers/embeddings";
import { stockByCode, WATCHLIST, type WatchStock } from "./watchlist.ts";

/** 主题页“相关动态”的最低分。低于 0.55 开始混入大盘午评、指数成分股列表这类行情稿，所以不整体下调。 */
export const RELATED_MIN_SCORE = 0.55;
/** 只给最近这段入库的文章算分：留在向量表的保留窗口内，不会刚算完就被清掉。 */
const WINDOW_DAYS = 14;
/** 一次最多算多少篇，避免把工作进程堵住。 */
const MAX_PER_RUN = 120;
/** 画像或文章文本改了以后递增：旧分数不再参与展示，近期文章会按新文本重算。 */
const TEXT_VERSION = "tags-v2";
const SCORE_MODEL = `${EMBEDDING_MODEL}/${TEXT_VERSION}`;

/** 股票画像：名称、代码、行业、概念词、别名和主题定义，向量对比的就是这段文字。 */
export function profileText(stock: WatchStock): string {
  const topic = stock.topicSlug ? findTopic(stock.topicSlug) : null;
  const related = topic ? TOPICS.filter((t) => t !== topic && t.tags.some((tag) => topic.relatedTags.includes(tag))) : [];
  const definition = [topic?.definition, ...related.map((t) => t.definition)].filter(Boolean).join("");
  const aliases = topic?.aliases.length ? topic.aliases.join("、") : stock.name;
  return `${stock.name} ${stock.code}。行业：${stock.industry}。概念：${stock.concepts.join("、")}。别名：${aliases}。${definition}`;
}

/** 文章向量对比的文字：标题、摘要和读者看到的标签。 */
export function articleText(title: string, summary: string | null, tags: readonly string[] = []): string {
  const shown = tags.filter((tag) => !tag.startsWith("entity:"));
  const body = summary ? `${title}\n${summary}` : title;
  return shown.length ? `${body}\n标签：${shown.join("、")}` : body;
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
  const rows = await sql<{ article_id: string; title: string; summary: string; tags: string[] }[]>`
    SELECT p.article_id, coalesce(p.title, a.title) AS title, coalesce(p.summary, '') AS summary, p.tags
    FROM publications p JOIN articles a ON a.id = p.article_id
    WHERE p.visibility = 'public' AND p.discovered_at > ${since}
      AND NOT EXISTS (
        SELECT 1 FROM watchlist_relevance r WHERE r.article_id = p.article_id AND r.model = ${SCORE_MODEL}
      )
    ORDER BY p.discovered_at DESC
    LIMIT ${limit}`;
  if (!rows.length) return { scored: 0 };
  const inputs = [
    ...WATCHLIST.map((stock) => ({ id: `profile:${stock.code}`, text: profileText(stock) })),
    ...rows.map((row) => ({ id: `rel:${row.article_id}`, text: articleText(row.title, row.summary, row.tags) })),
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
      scored.push({ article_id: row.article_id, code: profile.code, score: cosine(vector, profile.vector), model: SCORE_MODEL });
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
  /** 向量相关度；只靠主题标签或关键词命中的内容没有分数。 */
  score: number | null;
}

interface RelatedRow {
  article_id: string;
  title: string;
  published_at: Date;
  score: number | null;
}

/** 一只自选股的相关动态：向量分数过线，或命中该股主题配置的行业标签/关键词的近期公开文章，新的在前。 */
export async function relatedArticles(code: string, limit = 30, minScore = RELATED_MIN_SCORE): Promise<RelatedArticle[]> {
  const now = new Date();
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const stock = stockByCode(code);
  const topic = stock?.topicSlug ? findTopic(stock.topicSlug) : null;
  const sector = topic ? relatedReportsCondition(topic) : null;
  const rows = sector
    ? await sql<RelatedRow[]>`
      WITH candidates AS (
        SELECT r.article_id, r.score, coalesce(p.published_at, p.timeline_at) AS published_at, coalesce(p.title, a.title) AS title
        FROM watchlist_relevance r
        JOIN publications p ON p.article_id = r.article_id
        JOIN articles a ON a.id = r.article_id
        WHERE r.code = ${code} AND r.model = ${SCORE_MODEL} AND r.score >= ${minScore} AND p.visibility = 'public'
        UNION ALL
        SELECT p.article_id, NULL::real AS score, coalesce(p.published_at, p.timeline_at) AS published_at, coalesce(p.title, a.title) AS title
        FROM publications p JOIN articles a ON a.id = p.article_id
        WHERE ${listedCondition(now)} AND ${sector} AND coalesce(p.published_at, p.timeline_at) > ${since}
      ), picked AS (
        SELECT DISTINCT ON (article_id) article_id, score, published_at, title
        FROM candidates ORDER BY article_id, score DESC NULLS LAST
      )
      SELECT article_id, title, published_at, score FROM picked
      ORDER BY published_at DESC NULLS LAST, article_id DESC
      LIMIT ${limit}`
    : await sql<RelatedRow[]>`
      SELECT r.article_id, coalesce(p.title, a.title) AS title, coalesce(p.published_at, p.timeline_at) AS published_at, r.score
      FROM watchlist_relevance r
      JOIN publications p ON p.article_id = r.article_id
      JOIN articles a ON a.id = r.article_id
      WHERE r.code = ${code} AND r.model = ${SCORE_MODEL} AND r.score >= ${minScore} AND p.visibility = 'public'
      ORDER BY published_at DESC NULLS LAST, r.article_id DESC
      LIMIT ${limit}`;
  return rows.map((row) => ({
    id: row.article_id,
    title: row.title,
    date: row.published_at.toISOString(),
    score: row.score === null ? null : Number(row.score),
  }));
}
