# TODO：用向量做个股相关性

2026-12-18 定下的待办。**阶段一（影子模式）已上线**：`bge-m3` 跑在 Ollama，`watchlist.relevance` 每 10 分钟给近 14 天的公开文章算分，主题页底部有「相关动态」区；阶段二、三还没做。

2026-12-21 调整：画像补上别名和主题定义，文章向量带上读者标签；宗申动力主题在 `industry/topics.json` 配了 `relatedTags`（`通用动力/低空`）和 `relatedKeywords`，命中的低空政策既归入宗申动力主题，也直接进个股页「相关动态」。按近 14 天 2167 篇的分数分布复核，0.55 再往下会混入午评和指数成分股列表，门槛保留 0.55。

## 背景

- 例子：《发改委等印发通知，可再生能源消纳权重及考核双加码》（article `k0hni99lcptxxej1fhfwf91hm`）模型标的 subject 是 `发改委` + `龙源电力`，标题和原标题都没点名龙源电力，按现有归属规则（`packages/backend/src/publication/topics.ts` 的 `topicMatch`：标签交集 + 标题点名公司或唯一主体）没进龙源电力主题。这条评分 72，低于搜索信源 T2 门槛 76，也没进精选。
- 目标是让所有和某只自选股有关的新闻、公告尽量进它的主题，好观察信源相关性、积累数据。
- 结论：加一层向量相关度，先走影子模式（只算分、只展示），不改现有归属。

## 已定的设计

- **模型**：本机 Ollama 的 embedding（建议 `bge-m3`，1024 维，中文好）。服务器 RTX 2080 Ti 22GB，Qwen3-14B 占约 16GB，够；量估算：约 330 篇/天，每篇 1 次 embedding，一天一分钟内。
- **配置**：`.env` 配 `EMBEDDING_BASE_URL=http://127.0.0.1:11434/v1`、`EMBEDDING_API_KEY=ollama`、`EMBEDDING_MODEL=bge-m3`、`EMBEDDING_DIMS=1024`，复用 `providers/embeddings.ts` 的回执与 `embedding` 预算。生效后事件归组召回也会从“文字重合”切到向量相似度。
- **股票画像**：每只自选股一条向量，文本 = 名称 + 行业 + 概念词（`modules/watchlist/lib/watchlist.ts` 已有 `industry`、`concepts`）+ 别名 + `industry/topics.json` 的 definition。
- **文章向量**：标题 + 摘要（没有摘要时用原文标题），一篇一条；对 6 个画像算余弦相似度。
- **落表**：`watchlist_relevance(article_id, code, score, model, updated_at)`，保留分数和模型名，供后续统计“哪个信源、哪些概念得分高”。

## 阶段

1. **影子模式（已完成，2026-12-18）**
   - 拉 `bge-m3`，配 `.env`（并补进 `.env.example` 说明）
   - 迁移建 `watchlist_relevance` 表
   - `watchlist` 模块加定时任务：给最近 N 天新入库（已分析）的文章算分数
   - 主题页单独一个“相关动态”区（或后台页）展示相关度与分数，**不改**主题成员、共收录、K 线新闻点
2. **校准**
   - 跑几天看分数分布；挑一批人工标注“相关 / 不相关”的稿子定阈值（参考 Relia 的 0–3 分级），不靠感觉拍
3. **并入归属（确认后再做）**
   - 归入条件改成 `现有规则 OR score ≥ 阈值`；要改 `topics.ts` 的 SQL，波及共收录数、主题页分页、日报统计，带上测试

## 待定

- 阈值、是否按概念词分档（只命中行业词的弱相关要不要进）
- 词表调整：六只票的 `industry` / `concepts` 在 `modules/watchlist/lib/watchlist.ts`，要改直接改那几行
- 主题页“相关动态”放哪、是否只给管理员看
