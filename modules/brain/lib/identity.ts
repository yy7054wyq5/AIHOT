// 自选股的身份匹配：优先用主题/公司名录里的主体和别名，再加代码与标题里的明确名称。
// 不靠向量分，也不把别家公司名字里碰巧出现的同名子串当成这家公司。
import { ENTITIES } from "@aihot/industry/taxonomy";
import { findTopic } from "@aihot/backend/publication/topics";
import type { BrainStock } from "./profile.ts";

export interface StockIdentity {
  entityId: string | null;
  /** 可以出现在标题里的公司名称（过滤掉过短的常见词，避免误伤）。 */
  names: string[];
  /** 股票代码与名录里同一主体的其它代码。 */
  codes: string[];
  /** 包括短别名在内的本主体全部写法，用来判断更长的名称是不是它自己。 */
  ownNames: string[];
}

const MIN_NAME_LENGTH = 3;
const CODE = /^\d{5,6}$/;
/** 短名称后面紧跟这些词时，通常是在说另一家同名前缀的公司（例如「烟台龙源电力技术」）。 */
const COMPANY_SUFFIXES = [
  "技术", "科技", "股份", "有限", "集团", "新能源", "重工", "装备", "制造", "实业", "投资", "控股",
  "自动化", "电气", "研究院", "工程", "建设", "智能", "信息", "软件", "网络", "电子", "材料", "化工",
];

const codepoints = (value: string) => [...value].length;

function entityIdFor(stock: BrainStock): string | null {
  const topic = stock.topicSlug ? findTopic(stock.topicSlug) : null;
  if (topic?.entityId) return topic.entityId;
  const name = stock.name.trim();
  const found = Object.entries(ENTITIES).find(([, entity]) =>
    [entity.name, ...entity.aliases, ...(entity.orgNames ?? []), ...(entity.otherNames ?? [])]
      .some((candidate) => candidate === name || candidate === stock.code));
  return found?.[0] ?? null;
}

export function stockIdentity(stock: BrainStock): StockIdentity {
  const entityId = entityIdFor(stock);
  const entity = entityId ? ENTITIES[entityId] : undefined;
  const topic = stock.topicSlug ? findTopic(stock.topicSlug) : null;
  const rawNames = [
    stock.name,
    ...(topic?.aliases ?? []),
    ...(entity?.aliases ?? []),
    ...(entity?.orgNames ?? []),
    ...(entity?.otherNames ?? []),
  ].map((name) => name.trim()).filter(Boolean);
  const codes = new Set<string>([stock.code]);
  for (const name of rawNames) if (CODE.test(name)) codes.add(name);
  const ownNames = [...new Set(rawNames)];
  const fullName = stock.name.trim();
  const names = [...new Set(ownNames.filter((name) =>
    !CODE.test(name) && (name === fullName || codepoints(name) >= MIN_NAME_LENGTH)))];
  return { entityId, names, codes: [...codes], ownNames };
}

function confusableOccurrence(text: string, name: string, ownNames: readonly string[]): boolean {
  let index = text.indexOf(name);
  while (index >= 0) {
    const after = text.slice(index + name.length);
    const suffix = COMPANY_SUFFIXES.find((item) => after.startsWith(item));
    if (!suffix || ownNames.includes(`${name}${suffix}`)) return false;
    index = text.indexOf(name, index + 1);
  }
  return true;
}

/** 文本里是否明确出现这家公司（代码要整段匹配，名称不能只是别家公司名字的前缀子串）。 */
export function explicitCompanyMention(text: string | null | undefined, identity: StockIdentity): boolean {
  if (!text) return false;
  for (const code of identity.codes) {
    const pattern = new RegExp(`(?<!\\d)${code}(?!\\d)`);
    if (pattern.test(text)) return true;
  }
  for (const name of identity.names) {
    if (text.includes(name) && !confusableOccurrence(text, name, identity.ownNames)) return true;
  }
  return false;
}

/** 公开报道是否明确涉及这只自选股：标题或摘要必须点名公司名或代码，标签不参与判断；行业稿和同名子串不算。 */
export function articleMatchesCompany(
  article: { title?: string | null; summary?: string | null; tags?: readonly string[] | null },
  stock: BrainStock | StockIdentity,
): boolean {
  const identity = "entityId" in stock && "names" in stock ? stock : stockIdentity(stock);
  return explicitCompanyMention(article.title, identity) || explicitCompanyMention(article.summary, identity);
}
