// 个股长期档案：默认来自自选股配置和主题定义，访客可以追加投资逻辑版本（不可覆盖）。
import { findTopic } from "@aihot/backend/publication/topics";

export interface BrainStock {
  code: string;
  name: string;
  industry?: string;
  concepts?: readonly string[];
  topicSlug?: string;
}

export interface ProfileVersion {
  version: number;
  logic: string;
  createdBy: string;
  createdAt: string;
}

export function defaultProfileText(stock: BrainStock): string {
  const topic = stock.topicSlug ? findTopic(stock.topicSlug) : null;
  const lines = [
    `长期档案（默认，来自自选股配置）：${stock.name}（${stock.code}）`,
    `行业：${stock.industry || "未配置"}`,
    `概念：${stock.concepts?.length ? stock.concepts.join("、") : "未配置"}`,
  ];
  if (topic) {
    lines.push(`主题：${topic.name}`);
    lines.push(`主题定义：${topic.definition}`);
    if (topic.aliases.length) lines.push(`别名：${topic.aliases.join("、")}`);
  }
  return lines.join("\n");
}

export function composeProfileText(stock: BrainStock, latest?: Pick<ProfileVersion, "version" | "logic" | "createdAt">): string {
  const base = defaultProfileText(stock);
  if (!latest) return base;
  return `${base}\n\n追加的投资逻辑（第 ${latest.version} 版，${latest.createdAt}）：\n${latest.logic}`;
}

export function latestProfile(versions: readonly ProfileVersion[]): ProfileVersion | undefined {
  return versions.at(-1);
}
