// 这个行业的分类体系：类别、标签词表、公司（主体）名录，以及防止张冠李戴的身份词典。
// 模型按这里的词表打标签，主题页（topics.json）按标签归类，筛选栏按类别分组。
// 换行业时：类别的 key 会出现在网址里（/all?category=…），上线后就不要再改；标签和名录可以随时增减。

/**
 * 网页上的类别（筛选栏、卡片角标、RSS 分类订阅）。key 是网址和接口里的身份，上线后不要改。
 * section 是日报里的分节标题（几个类别可以共用一节，按这里的顺序排）；guide 告诉结构抽取模型这一类收什么、
 * 和相邻类别的边界在哪（总的归类原则写在 prompts/structure.md 里）。
 * commentary 标出评论类（教程、观点）：日报写过的事又有评论类的后续报道，只占一行快讯（报道它的信源够多时除外）。
 * 没归上类的资料在日报里放进第一个 key 为 industry 的类别所在的节（没有就放最后一节）。
 * tagColor 是飞书推送卡片里跟在标题后面的这一类小标签的颜色（飞书 text_tag 的颜色名）。
 * feedLabel 是分类 RSS 标题里的名字（不写就用 label）。公开接口、RSS 和 MCP 里要把一类并进另一类发布，写在站点设置里（site/site.ts 的 PUBLIC_CATEGORIES）。
 */
export const CATEGORIES = [
  { key: "policy", tagColor: "indigo", label: "政策", feedLabel: "政策与监管", section: "政策与监管", guide: "国务院、发改委、工信部、财政部、央行、证监会、交易所等发布的宏观政策、产业规划、货币财政工具与监管规则变化。" },
  { key: "industry", tagColor: "turquoise", label: "产业", feedLabel: "产业催化", section: "产业与题材催化", guide: "行业供需变化、产品涨价、技术突破、重大投产/招投标、出海订单及影响板块景气度的产业事件。" },
  { key: "announcement", tagColor: "orange", label: "公告", feedLabel: "自选股公告", section: "自选股公告与业绩", guide: "上市公司正式披露的业绩预告/快报/财报、重大合同中标、并购重组、股权激励、增减持、分红回购及监管问询或处罚。" },
  { key: "market", tagColor: "purple", label: "市场", feedLabel: "宏观与市场", section: "宏观与市场焦点", guide: "重要宏观经济数据（GDP/CPI/PMI/社融/进出口）、重要市场制度调整与高信息量的宏观解读。", commentary: true },
] as const satisfies ReadonlyArray<{ key: string; tagColor: string; label: string; feedLabel?: string; section: string; guide: string; commentary?: true }>;

/**
 * 这个行业最受关注的一类发布：日报报头按它计数；没有设成 null。
 */
export const RELEASE: { category: string; tag: string; unit: string } | null = { category: "announcement", tag: "业绩/公告", unit: "条重要公告" };

/** 周报月报的总述可以直接写、不必在报道里找到出处的行业通用词（小写）。站名会自动算进去。 */
export const PLAIN_TERMS: readonly string[] = ["a股", "etf", "ipo", "pe", "pb", "roe", "gdp", "cpi", "ppi", "pmi", "mlf", "lpr"];

/**
 * 内容理解一步给每篇资料判的“内容类型”（写在 prompts/content-understanding.md 里，改了类型要同步改那份提示词）。
 * 评分提示词（prompts/selection-score.md）按类型给五个维度不同的权重。
 */
export const ITEM_TYPES = ["policy_document", "industry_catalyst", "company_announcement", "earnings_report", "major_contract_ma", "macro_market"] as const;

// ── 标签词表 ────────────────────────────────────────────────────────────────────────────

/** 每篇资料的第一个标签必须是这些“分类标签”之一。 */
export const CATEGORY_TAGS = [
  "政策/监管", "产业催化", "业绩/公告", "订单/并购", "风险/警示", "宏观/市场", "其他",
] as const;

/** 可选的主题标签。 */
export const TOPIC_TAGS = [
  "电力/新能源", "工程机械", "通用动力/低空", "文旅/消费", "半导体/算力", "人工智能", "医药/创新药", "宏观/货币", "国企改革/并购", "出海/出口",
] as const;

/** 可选的实体标签（自选股公司与核心监管机构）。 */
export const ENTITY_TAGS = ["龙源电力", "徐工机械", "宗申动力", "祥源文旅", "长安汽车", "海南机场", "国务院", "证监会", "发改委", "央行"] as const;

/** 模型常写的近义词，统一成词表里的写法。 */
export const TAG_SYNONYMS: Readonly<Record<string, string>> = {
  政策: "政策/监管", 监管: "政策/监管", 法规: "政策/监管", 指导意见: "政策/监管",
  产业: "产业催化", 行业催化: "产业催化", 题材: "产业催化", 涨价: "产业催化",
  业绩: "业绩/公告", 财报: "业绩/公告", 公告: "业绩/公告", 业绩预告: "业绩/公告", 年报: "业绩/公告", 季报: "业绩/公告",
  订单: "订单/并购", 中标: "订单/并购", 并购: "订单/并购", 重组: "订单/并购", 收购: "订单/并购", 合同: "订单/并购",
  风险: "风险/警示", 处罚: "风险/警示", 问询: "风险/警示", 减持: "风险/警示", 立案: "风险/警示",
  宏观: "宏观/市场", 市场: "宏观/市场", 数据: "宏观/市场",
  绿电: "电力/新能源", 风电: "电力/新能源", 光伏: "电力/新能源", 新能源: "电力/新能源",
  低空经济: "通用动力/低空", 无人机: "通用动力/低空", 航空发动机: "通用动力/低空",
  旅游: "文旅/消费", 景区: "文旅/消费", 消费: "文旅/消费",
  芯片: "半导体/算力", 算力: "半导体/算力", AI: "人工智能",
  出海: "出海/出口", 出口: "出海/出口",
};

/** 网页前端展示的标签名：把内部斜杠写法换成自然短词，null 表示不对读者展示（存储、接口与后台仍保留原标签）。 */
export const TAG_DISPLAY: Readonly<Record<string, string | null>> = {
  "政策/监管": "政策监管",
  "业绩/公告": "业绩公告",
  "订单/并购": "订单并购",
  "风险/警示": "风险警示",
  "宏观/市场": "宏观市场",
  "电力/新能源": "电力新能源",
  "通用动力/低空": "通用动力与低空",
  "文旅/消费": "文旅消费",
  "半导体/算力": "半导体算力",
  "宏观/货币": "宏观货币",
  "国企改革/并购": "国改并购",
  "出海/出口": "出海出口",
};

// ── 公司与主体 ──────────────────────────────────────────────────────────────────────────

/**
 * 公司主题：id → 显示名、卡片上显示的标签（null 表示只用 entity:<id> 归类）、别名。
 */
export const ENTITIES: Record<string, { name: string; displayTag: string | null; aliases: string[]; orgNames?: string[]; otherNames?: string[] }> = {
  "longyuan-power": { name: "龙源电力 (001289)", displayTag: "龙源电力", aliases: ["龙源电力", "001289", "00916", "龙源电力集团"], orgNames: ["龙源电力集团股份有限公司", "龙源电力"] },
  xcmg: { name: "徐工机械 (000425)", displayTag: "徐工机械", aliases: ["徐工机械", "000425", "徐工集团", "徐工"], orgNames: ["徐工集团工程机械股份有限公司", "徐工机械"] },
  "zongshen-power": { name: "宗申动力 (001696)", displayTag: "宗申动力", aliases: ["宗申动力", "001696", "宗申航发", "宗申"], orgNames: ["重庆宗申动力机械股份有限公司", "宗申动力"] },
  "xiangyuan-culture": { name: "祥源文旅 (600576)", displayTag: "祥源文旅", aliases: ["祥源文旅", "600576", "祥源控股", "祥源"], orgNames: ["浙江祥源文旅股份有限公司", "祥源文旅"] },
  "changan-auto": { name: "长安汽车 (000625)", displayTag: "长安汽车", aliases: ["长安汽车", "000625", "长安福特", "长安系"], orgNames: ["重庆长安汽车股份有限公司", "长安汽车"] },
  "hainan-airport": { name: "海南机场 (600515)", displayTag: "海南机场", aliases: ["海南机场", "600515", "美兰空港"], orgNames: ["海南机场设施股份有限公司", "海南机场"] },
  "gov-cn": { name: "国务院", displayTag: "国务院", aliases: ["国务院", "国办", "国务院办公厅", "国常会"], orgNames: ["国务院", "国务院办公厅"] },
  csrc: { name: "证监会", displayTag: "证监会", aliases: ["证监会", "中国证监会"], orgNames: ["中国证券监督管理委员会", "中国证监会", "证监会"] },
  ndrc: { name: "发改委", displayTag: "发改委", aliases: ["发改委", "国家发改委", "国家发展改革委"], orgNames: ["国家发展改革委", "国家发改委"] },
  pboc: { name: "央行", displayTag: "央行", aliases: ["央行", "中国人民银行", "人民银行"], orgNames: ["中国人民银行", "央行"] },
};

/**
 * 身份词典：摘要和标题里出现的自选股公司，必须在原文里也出现过，否则退回原标题、丢掉摘要（防止模型张冠李戴）。
 */
export const IDENTITY_LEXICON: ReadonlyArray<{ id: string; name: string; patterns: RegExp[] }> = [
  { id: "longyuan-power", name: "龙源电力", patterns: [/龙源电力|\b001289\b|\b00916\b/] },
  { id: "xcmg", name: "徐工机械", patterns: [/徐工机械|徐工集团|\b000425\b/] },
  { id: "zongshen-power", name: "宗申动力", patterns: [/宗申动力|宗申航发|\b001696\b/] },
  { id: "xiangyuan-culture", name: "祥源文旅", patterns: [/祥源文旅|祥源控股|\b600576\b/] },
  { id: "changan-auto", name: "长安汽车", patterns: [/长安汽车|长安福特|\b000625\b/] },
  { id: "hainan-airport", name: "海南机场", patterns: [/海南机场|美兰空港|\b600515\b/] },
];

/** 这些域名上的文章，发布方就是对应的机构。 */
export const PUBLISHER_DOMAINS: ReadonlyArray<{ entityId: string; domains: readonly string[] }> = [
  { entityId: "gov-cn", domains: ["gov.cn"] },
  { entityId: "csrc", domains: ["csrc.gov.cn"] },
  { entityId: "ndrc", domains: ["ndrc.gov.cn"] },
  { entityId: "pboc", domains: ["pbc.gov.cn"] },
];

/** 原文里的这些写法也算提到了对应公司。 */
export const IDENTITY_CONTEXT_ALIASES: ReadonlyArray<{ entityId: string; pattern: RegExp }> = [];
