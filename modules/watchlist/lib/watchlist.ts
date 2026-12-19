// 自选股：代码、行情接口的 secid、巨潮公告的参数、公告所属的信源，以及它对应的主题页。
// 换自选股时改这一张表；主题页 slug 要和 industry/topics.json 里的对得上，信源 id 要和 industry/sources.json 里的一致。
export interface WatchStock {
  /** 六位代码。 */
  code: string;
  name: string;
  /** 东方财富行情的 secid：0 深市，1 沪市。 */
  secid: string;
  /** 日线的代码：sz001289、sh600576（腾讯的 K 线接口用这个）。 */
  symbol: string;
  /** 巨潮公告接口的参数。 */
  cninfo: { orgId: string; column: "szse" | "sse"; plate: "sz" | "sh" };
  /** industry/sources.json 里承接这只股票公告的信源（kind: external）。 */
  sourceId: string;
  sourceName: string;
  /** industry/topics.json 里这只股票的主题页。 */
  topicSlug: string;
  /** 主题页上显示的行业和概念词；后面算相关性也会用。 */
  industry: string;
  concepts: readonly string[];
}

export const WATCHLIST: readonly WatchStock[] = [
  {
    code: "001289", name: "龙源电力", secid: "0.001289", symbol: "sz001289",
    cninfo: { orgId: "9900009768", column: "szse", plate: "sz" },
    sourceId: "ext-cninfo-001289", sourceName: "巨潮公告 · 龙源电力 (001289)",
    topicSlug: "longyuan-power",
    industry: "电力/新能源", concepts: ["风电", "光伏", "绿电", "可再生能源", "消纳", "装机", "发电量", "电价"],
  },
  {
    code: "000425", name: "徐工机械", secid: "0.000425", symbol: "sz000425",
    cninfo: { orgId: "gssz0000425", column: "szse", plate: "sz" },
    sourceId: "ext-cninfo-000425", sourceName: "巨潮公告 · 徐工机械 (000425)",
    topicSlug: "xcmg",
    industry: "工程机械", concepts: ["挖掘机", "装载机", "起重机", "设备更新", "出海"],
  },
  {
    code: "001696", name: "宗申动力", secid: "0.001696", symbol: "sz001696",
    cninfo: { orgId: "gssz0001696", column: "szse", plate: "sz" },
    sourceId: "ext-cninfo-001696", sourceName: "巨潮公告 · 宗申动力 (001696)",
    topicSlug: "zongshen-power",
    industry: "通用动力/低空", concepts: ["航空发动机", "低空经济", "通航", "eVTOL", "无人机"],
  },
  {
    code: "600576", name: "祥源文旅", secid: "1.600576", symbol: "sh600576",
    cninfo: { orgId: "gssh0600576", column: "sse", plate: "sh" },
    sourceId: "ext-cninfo-600576", sourceName: "巨潮公告 · 祥源文旅 (600576)",
    topicSlug: "xiangyuan-culture",
    industry: "文旅/消费", concepts: ["景区", "旅游", "客流", "文旅消费"],
  },
  {
    code: "000625", name: "长安汽车", secid: "0.000625", symbol: "sz000625",
    cninfo: { orgId: "gssz0000625", column: "szse", plate: "sz" },
    sourceId: "ext-cninfo-000625", sourceName: "巨潮公告 · 长安汽车 (000625)",
    topicSlug: "changan-auto",
    industry: "汽车整车", concepts: ["新能源汽车", "整车销量", "智能驾驶", "出海", "低空经济", "飞行汽车", "人形机器人"],
  },
  {
    code: "600515", name: "海南机场", secid: "1.600515", symbol: "sh600515",
    cninfo: { orgId: "gssh0600515", column: "sse", plate: "sh" },
    sourceId: "ext-cninfo-600515", sourceName: "巨潮公告 · 海南机场 (600515)",
    topicSlug: "hainan-airport",
    industry: "机场/免税", concepts: ["离岛免税", "海南自贸港", "封关", "机场客流"],
  },
];

export function stockByCode(code: string): WatchStock | null {
  return WATCHLIST.find((stock) => stock.code === code) ?? null;
}

export function stockByTopicSlug(slug: string): WatchStock | null {
  return WATCHLIST.find((stock) => stock.topicSlug === slug) ?? null;
}
