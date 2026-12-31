import { useCallback, useEffect, useState } from "react";
import type { BrainStockPageData } from "./api-types.ts";
import { StockSection } from "./page.tsx";

export function BrainTopicSection({ topicSlug }: { topicSlug: string }) {
  const [page, setPage] = useState<BrainStockPageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/site/brain/${encodeURIComponent(topicSlug)}`, {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const body = await response.json().catch(() => ({})) as Partial<BrainStockPageData> & { detail?: string };
      if (!response.ok || !body.stock || typeof body.csrf !== "string") {
        throw new Error(body.detail ?? `读取失败（${response.status}）`);
      }
      if (!signal?.aborted) setPage(body as BrainStockPageData);
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : "读取失败，请稍后再试");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [topicSlug]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (!page) {
    return (
      <div className="mb-6 text-ui-caption text-ink-4" role={error ? "alert" : "status"}>
        {error ? `个股研判暂时不可用：${error}` : loading ? "正在读取个股研判…" : null}
      </div>
    );
  }

  return (
    <div className="mb-6">
      <StockSection
        stock={page.stock}
        csrf={page.csrf}
        revalidate={() => { void load(); }}
        showIdentity={false}
        collapseOlderJudgments
      />
    </div>
  );
}
