# A股热讯

自用的 A 股热点与自选股公告站：采集信源，用模型预筛、评分、写摘要，把同一件事的报道聚成事件并按热度排序，出日报、周报、月报；自选股公告每五分钟进一次精选，主题页带行情、K 线和对应个股研判。首页 `/` 直接显示自选股个股研判，精选迁到 `/featured`。

这个仓库只服务这一个站：不是给别人复制用的模板，也不接收外部贡献。
ssh w@192.168.2.169是真正的发布位置，在那边重启服务才行。在这个工作区修改然后到那边发布。

## 它是怎么工作的

一条资料从信源进来，先判重，再预筛；可能重要的独立打两次分，写好中文标题和摘要，和别的报道聚成事件，算进热度。分数过了门槛、又不是精选里已有新闻的重复，才进精选；日报按规则编出当天要闻，周报、月报再从日报里汇编。每一步的提示词都在 [`industry/prompts/`](industry/prompts/)，改标准不用改代码。详见 [精选与校准](docs/selection.md)。

**聚簇与热点**：同一件事，官网发一篇、媒体转十篇，读者只需要看到一次。先用标题摘要的向量（没配向量服务时比文字重合度）在最近两周里找候选，再让模型判断是同一件事、后续进展，还是两件事；写入前再让模型复核一遍（复核可以单独换一家模型，设 `GROUP_REVIEW_MODEL`）。热度按事件算：48 小时内，每个独立来源只算一次，24 小时减半。

**自选股**（`modules/watchlist/`）：巨潮公告每五分钟抓一次，新公告走外部推送入口进精选；交易时段每五分钟抓一次东方财富公开行情；看板在 `/watchlist`，自选股主题页有行情、近 120 个交易日的 K 线（蜡烛、MA20、成交量，标出这个主题的精选新闻与自选股公告，有发布时刻的新闻按对应交易日的涨跌标红或标绿）和本股个股研判。

**给 Agent 用**：RSS、公开 API、MCP、Agent Markdown、`llms.txt`。后台 `/admin` 用 `.env` 里的管理员密码登录。

## 目录

| 位置 | 内容 |
|---|---|
| `site/` | 这个站自己的：站名文案、每一步的模型、品牌与 Logo、条款与隐私页、根目录固定文件、更新日志、启用的模块 |
| `industry/` | 行业知识：分类标签、主题、信源、提示词、入选门槛 |
| `modules/watchlist/` | 自选股监控、看板、主题页行情与 K 线 |
| `modules/brain/` | 个股研判：首页 `/` 展示长期档案、投资逻辑、带冻结量价证据的短线相对强弱方向判断与自动复盘，访问者可免登录追加投资逻辑 |
| `apps/`、`packages/` | 引擎：api、worker、web 三个进程和公共代码 |
| `docs/` | 部署、架构、信源、精选、归组等说明 |

配置怎么改见 [站点配置](docs/customize.md)。

## 跑起来

需要 Node.js 24、PostgreSQL 16 或 17、一个 OpenAI 兼容的模型接口。本机运行、服务器部署、备份和发布见 [部署](docs/deploy.md)；服务器上发布直接跑：

```bash
bash scripts/deploy.sh --pull
```

改完至少跑：

```bash
npm run typecheck
DATABASE_URL=postgres://127.0.0.1:5432/ashare_test npm test   # 库名必须以 _test 或 _ci 结尾
npm run build -w @aihot/web && npm run test:web
node scripts/smoke.ts --base http://localhost:3000             # 站点跑起来以后
```

## 文档

| 文档 | 内容 |
|---|---|
| [站点配置](docs/customize.md) | 站名文案、分类、主题、信源、提示词、门槛、模型、品牌、条款页、自选股和个股研判 |
| [信源](docs/sources.md) | 六种信源怎么配，分级和全文，抓取频率，旧文和存档，外部推送接口 |
| [精选与校准](docs/selection.md) | 一条资料怎么变成精选、怎么编进日报周报月报，怎么用标注样本校准 |
| [事件归组与关系评测](docs/grouping.md) | 事件关系怎么判断，怎么用标注的成对样本评测 |
| [综述评测](docs/story-digest-evaluation.md) | 改事件综述提示词前，怎么在同一批事件上并排比较 |
| [部署](docs/deploy.md) | Docker、域名和 HTTPS、更新、备份、花多少钱，不用 Docker 时怎么跑 |
| [架构](docs/architecture.md) | 三个进程、几条不变的规则、目录、模块、数据库迁移、对外出口、测试 |

技术栈：Node.js 24 · TypeScript · React Router（服务端渲染）· Fastify · PostgreSQL · pg-boss · Tailwind CSS · Docker Compose。

代码来自 AIHOT（MIT），署名见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)。
