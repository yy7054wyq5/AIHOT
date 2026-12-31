# 自选股监控

这个站自己要的模块：自选股（清单在 `lib/watchlist.ts`）的巨潮公告每五分钟进一次精选，交易时段的行情每五分钟抓一次，喂给自己的看板、主题页和 Agent。

| 文件 | 内容 |
|---|---|
| `lib/watchlist.ts` | 自选股清单：代码、行情 secid、巨潮参数、公告信源、主题页 slug。换股票改这里，同时改 `industry/sources.json` 的信源和 `industry/topics.json` 的主题 |
| `lib/announcements.ts` | 巨潮公告的抓取与解析，程序性附件挡掉；PDF 用 `python3` + `pypdf` 读正文，没装就只发标题 |
| `lib/quotes.ts` | 东方财富公开行情接口，即时段判断（`inTradingHours`） |
| `lib/relevance.ts` | 影子模式的向量相关度：给近 14 天公开文章算与 6 只自选股画像（名称/行业/概念词/别名/主题定义）的余弦，写 `watchlist_relevance`，主题页「相关动态」展示；行业政策还按 `industry/topics.json` 的 `relatedTags`/`relatedKeywords` 直接关联（同一组配置也用于公司主题归属）；分数本身不改归属 |
| `lib/search.ts` | DeepSeek 搜索接口补信源：按自选股和主题词搜近 48 小时的网页（`ext-deepseek-search` 信源），走回执和预算，一天四次；没配 `DEEPSEEK_API_KEY` 就不跑 |
| `lib/history.ts` | 每条公告的“同类公告之后 5 天平均涨跌”，样本不足就明说；看板底部用它，算一次缓存五分钟 |
| `lib/metrics.ts` | 回购/增持公告的规模：从正文解析金额和占总股本比例，按档（大/中/小）分组统计；结果缓存到 `watchlist_announcements.metrics` |
| `lib/store.ts` | 两张表：`watchlist_quotes` 每只股票一份最新快照，`watchlist_announcements` 记已处理过的公告 |
| `lib/daily.ts` | 腾讯的前复权日线（自选股 + 沪深300），带每日换手率（给筹码分布按日衰减） |
| `lib/chips.ts` | 用近 750 根日线和换手率算最新交易日的筹码分布：平均成本、获利盘比例、90% 成本区间 |
| `server.ts` | 定时任务（`watchlist.announcements`、`watchlist.quotes`、`watchlist.daily`、`watchlist.search`）、`/api/site/watchlist/quotes`、Agent 能力 `/api/v1/agent/watchlist` 与 MCP 工具 `get_watchlist_quotes`、自选股主题页上的行情部件的数据 |
| `web/` | 自选股看板（`/watchlist`）和主题页上的行情块 + K 线（`kline.tsx`：自己画的 SVG，近 120 个交易日的蜡烛 + MA20 + 成交量，右侧单独一块区域显示最新交易日的筹码分布（自己的价格刻度覆盖近 750 根日线），按日期标出这个主题的精选新闻与自选股公告；有发布时刻的新闻按对应交易日的收盘涨跌标红或标绿，只有日期的保持灰色；划过看当日数据、事件标题和事件后 5 天相对沪深300 的涨跌与超额）；命中自选股 `topicSlug` 的主题页还会在 K 线后、相关动态前显示本股个股研判 |
| `scripts/signals.ts` | 公告事件后的 D+1/D+3/D+5 超额收益（相对沪深300），按类型汇总样本数、胜率、最差。研究用，不是买卖信号 |
| `scripts/announcements-history.ts` | 回填历史公告到 `watchlist_announcements`，供事件研究用；不推进精选 |
| `scripts/backfill-turnover.ts` | 给已有日线回填每日换手率，筹码分布用 |
| `migrations/` | 它的表：行情快照、公告去重、日线 |

## 为什么是模块

公告走框架已有的外部推送入口（`ingest/items`）：照常判重、评分、归组、进日报，和脚本推送的一样。框架本身没有“盯某几只股票”的概念，所以定时抓取、行情和看板都放在这里，不写进 `packages/`。

## 运行

模块列进 `site/modules/` 的三份清单后，api 和 worker 启动就装上；两个定时任务的时间在 `server.ts` 顶部。第一次跑会读最近 3 天的公告，超过 48 小时的按框架规则归档、不进精选。

行情只在交易时段抓：周一到周五 9:15–11:35、12:55–15:05（北京时间）。休市时不动快照，看板和主题页显示上一个交易日的收盘价。

## 注意

- 行情是公开接口，可能延迟，不是投资建议；页面上有一句说明。
- 想读公告 PDF 的正文，worker 能跑 `python3 -c "import pypdf"`；没有就只推标题，评分照样能过（公告标题里通常带主体和公告类型）。
- 换自选股时 `topicSlug` 找不到对应主题页也可以，只是看板上那一行没有“主题页”链接。
