// 英文版用的行业词：类别、标签、主题和公司的英文名。键是 taxonomy.ts、topics.json 里的中文写法或 key；
// 换行业时和它们一起改。网页英文页和英文的公开接口都读这里，没写到的词照原样显示；tests/industry-english.standalone.test.ts 检查都写到了。
import type { CATEGORIES } from "./taxonomy.ts";

type CategoryKey = (typeof CATEGORIES)[number]["key"];

/** 类别：筛选标签、分类 RSS 标题、日报栏目。 */
export const CATEGORY_EN: Record<CategoryKey, { label: string; feedLabel: string; section: string }> = {
  policy: { label: "Policy", feedLabel: "Policy & Regulation", section: "Policy & regulation" },
  industry: { label: "Industry", feedLabel: "Industry Catalysts", section: "Industry & theme catalysts" },
  announcement: { label: "Filings", feedLabel: "Watchlist Filings", section: "Watchlist filings & earnings" },
  market: { label: "Market", feedLabel: "Macro & Market", section: "Macro & market focus" },
};

/** 标签（含 TAG_DISPLAY 里给读者看的短词）。 */
export const TAG_EN: Record<string, string> = {
  "政策/监管": "Policy", 政策监管: "Policy", 产业催化: "Industry catalysts", "业绩/公告": "Earnings & filings", 业绩公告: "Earnings & filings",
  "订单/并购": "Orders & M&A", 订单并购: "Orders & M&A", "风险/警示": "Risk alerts", 风险警示: "Risk alerts",
  "宏观/市场": "Macro & market", 宏观市场: "Macro & market", 其他: "Other",
  "电力/新能源": "Power & renewables", 电力新能源: "Power & renewables", 工程机械: "Construction machinery",
  "通用动力/低空": "General power & low-altitude", 通用动力与低空: "General power & low-altitude",
  "文旅/消费": "Tourism & consumer", 文旅消费: "Tourism & consumer",
  "半导体/算力": "Semiconductors & compute", 半导体算力: "Semiconductors & compute",
  人工智能: "AI", "医药/创新药": "Healthcare & biotech", "宏观/货币": "Macro & monetary", 宏观货币: "Macro & monetary",
  "国企改革/并购": "SOE reform & M&A", 国改并购: "SOE reform & M&A", "出海/出口": "Exports & overseas", 出海出口: "Exports & overseas",
};

/** 主题（topics.json 的 slug）：名字和一句话介绍。 */
export const TOPIC_EN: Record<string, { name: string; definition: string }> = {
  "longyuan-power": { name: "Longyuan Power (001289)", definition: "Longyuan Power filings, monthly generation data, earnings and renewable power policy." },
  xcmg: { name: "XCMG Machinery (000425)", definition: "XCMG Machinery filings, overseas sales, earnings, buybacks and equipment renewal catalysts." },
  "zongshen-power": { name: "Zongshen Power (001696)", definition: "Zongshen Power filings, aero engines, low-altitude economy catalysts and earnings." },
  "xiangyuan-culture": { name: "Xiangyuan Culture (600576)", definition: "Xiangyuan Culture filings, scenic spot acquisitions, earnings and tourism policy." },
  "power-new-energy": { name: "Power & Renewables", definition: "Wind, solar, grid integration, power market reform and energy storage catalysts." },
  "construction-machinery": { name: "Construction Machinery", definition: "Excavator sales, equipment renewal, infrastructure investment and overseas exports." },
  "low-altitude-power": { name: "General Power & Low-Altitude", definition: "Low-altitude economy policy, eVTOL/UAV certification and aero engine supply chain." },
  "culture-tourism": { name: "Tourism & Consumer", definition: "Tourism consumption policies, travel data and scenic spot operators." },
  "semiconductor-ai": { name: "Semiconductors & AI", definition: "Compute infrastructure, semiconductor cycle and AI deployment catalysts." },
  "macro-monetary": { name: "Macro & Monetary Policy", definition: "Rate/RRR cuts, fiscal bonds, credit, inflation and PMI data." },
  "overseas-export": { name: "Exports & Overseas", definition: "Tariff policies, trade data and overseas manufacturing expansion." },
  policy: { name: "Policy & Regulation", definition: "Major policy documents and regulatory rules from ministries and regulators." },
  "industry-catalyst": { name: "Industry Catalysts", definition: "Price hikes, supply-demand inflections and major sector catalysts." },
  earnings: { name: "Earnings & Filings", definition: "Earnings previews, financial reports, dividends and buybacks." },
  "orders-ma": { name: "Orders & M&A", definition: "Major contract wins, asset restructurings and equity transfers." },
  "risk-alert": { name: "Risk Alerts", definition: "Regulatory probes, warning letters, major share sales and downside risks." },
};

/** 主题分组（topics.json 的 groups）。 */
export const TOPIC_GROUP_EN: Record<string, { name: string; blurb: string }> = {
  company: { name: "Watchlist Stocks", blurb: "Track filings, earnings and catalysts for watchlist stocks" },
  field: { name: "Key Sectors", blurb: "Browse by sector: power, machinery, low-altitude, tourism…" },
  genre: { name: "Catalyst Types", blurb: "Browse by type: policy, industry, earnings, M&A, risk alerts" },
};

/** 日报报头计数。 */
export const RELEASE_UNIT_EN = { one: "key filing", many: "key filings" };
