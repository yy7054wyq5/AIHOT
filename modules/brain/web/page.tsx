// 个股研判首页：每只自选股的长期档案与投资逻辑、历史判断、证据快照和 D+1/D+3/D+5 复盘。
// 任何访问者都能查看并追加投资逻辑；页面只读 api 已经存好的数据，不在页面里调模型。
import { useState, type ReactNode } from "react";
import { data, useLoaderData, useRevalidator } from "react-router";
import { SITE } from "@aihot/site";
import { beijingDate, beijingTime } from "@aihot/contracts/time";
import { loadOr404 } from "@aihot/web/lib/api.server";
import { pageMeta, siteLd } from "@aihot/web/lib/seo";
import type { Screen } from "@aihot/web/components/shell/screens";
import type {
  BrainCheckView, BrainDirection, BrainHorizonStats, BrainJudgmentView, BrainMarketView, BrainPageData,
  BrainRealizedStrengthView, BrainStockView,
} from "./api-types.ts";

export const handle: Screen = { tab: "brain", name: "个股研判" };

export async function loader({ request }: { request: Request }) {
  const overview = await loadOr404<BrainPageData>("/api/site/brain", { signal: request.signal });
  return data(overview, { headers: { "Cache-Control": "private, no-store" } });
}

export function meta() {
  const tags = pageMeta({
    locale: "zh",
    path: "/",
    title: "个股研判",
    description: "自选股的长期档案、投资逻辑、历史判断与复盘；访客可以直接追加投资逻辑，判断由 worker 自动生成并复盘，这只是研究记录，不构成投资建议。",
    jsonLd: siteLd("zh"),
  });
  return [...tags, ...Object.entries(SITE.siteVerification).map(([name, content]) => ({ name, content }))];
}

const DIRECTION_LABEL: Record<BrainDirection, string> = {
  bullish: "看多（相对沪深300偏强）",
  bearish: "看空（相对沪深300偏弱）",
  abstain: "弃权",
};
const DIRECTION_TONE: Record<BrainDirection, string> = {
  bullish: "bg-hot-soft text-hot ring-hot/25",
  bearish: "bg-ok/10 text-ok ring-ok/20",
  abstain: "bg-bg-sunk text-ink-3 ring-line",
};
const STATUS_LABEL: Record<string, string> = {
  correct: "正确",
  incorrect: "错误",
  pending: "待验证",
  no_data: "缺数据",
};
const STATUS_TONE: Record<string, string> = {
  correct: "bg-ok/10 text-ok ring-ok/20",
  incorrect: "bg-hot-soft text-hot ring-hot/25",
  pending: "bg-amber/10 text-amber ring-amber/25",
  no_data: "bg-bg-sunk text-ink-3 ring-line",
};
const KIND_LABEL: Record<string, string> = {
  announcement: "公司公告", article: "公司相关新闻", industry: "行业背景（仅作背景）", market: "量价快照",
};
const PRICE_TREND_LABEL: Record<string, string> = {
  above_ma20: "收盘在 MA20 之上", below_ma20: "收盘在 MA20 之下", at_ma20: "收盘等于 MA20",
};
const SIGNAL_LABEL: Record<string, string> = {
  positive: "偏强", negative: "偏弱", neutral: "中性", expanding: "放量", shrinking: "缩量",
};
const decimal = (value: number | null, digits = 2): string =>
  value === null ? "—" : value.toFixed(digits);

const stamp = (iso: string | null | undefined): string =>
  iso && !Number.isNaN(new Date(iso).getTime()) ? `${beijingDate(iso)} ${beijingTime(iso)}` : "—";
const percent = (value: number | null): string =>
  value === null ? "—" : `${value > 0 ? "+" : ""}${(value * 100).toFixed(2)}%`;
const percentagePoints = (value: number | null): string =>
  value === null ? "—" : `${value > 0 ? "+" : ""}${(value * 100).toFixed(2)} 个百分点`;
const ratio = (value: number | null): string =>
  value === null ? "—" : `${(value * 100).toFixed(1)}%`;
const tone = (value: number | null): string => (value === null || value === 0 ? "text-ink-4" : value > 0 ? "text-hot" : "text-ok");

function Badge({ children, className }: { children: ReactNode; className: string }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-ui-caption-md font-medium ring-1 ${className}`}>
      {children}
    </span>
  );
}

function HorizonSummary({ stats }: { stats: BrainHorizonStats[] }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {stats.map((item) => (
        <div key={item.horizon} className="rounded-tile bg-bg-sunk/50 px-3 py-2 ring-1 ring-line">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-ui-caption-lg text-ink-3">D+{item.horizon} 命中率</span>
            <span className="num text-ui-label-lg font-semibold text-ink">{ratio(item.accuracy)}</span>
          </div>
          <div className="mt-1 text-ui-caption text-ink-4">
            正确 {item.correct} · 错误 {item.incorrect} · 待验证 {item.pending} · 缺数据 {item.noData}
          </div>
        </div>
      ))}
    </div>
  );
}

function CheckRow({ check }: { check: BrainCheckView }) {
  return (
    <tr className="border-t border-line/70">
      <td className="px-2 py-1.5 text-ui-caption-lg text-ink-2">D+{check.horizon}</td>
      <td className="px-2 py-1.5">
        <Badge className={STATUS_TONE[check.status] ?? STATUS_TONE.no_data!}>{STATUS_LABEL[check.status] ?? check.status}</Badge>
      </td>
      <td className="num px-2 py-1.5 text-ui-caption text-ink-3">
        {check.baseDate ? `${check.baseDate} → ${check.targetDate ?? "待定"}` : "—"}
      </td>
      <td className={`num px-2 py-1.5 text-ui-caption ${tone(check.stockReturn)}`}>{percent(check.stockReturn)}</td>
      <td className={`num px-2 py-1.5 text-ui-caption ${tone(check.benchReturn)}`}>{percent(check.benchReturn)}</td>
      <td className={`num px-2 py-1.5 text-ui-caption font-medium ${tone(check.excess)}`}>{percent(check.excess)}</td>
    </tr>
  );
}

function MarketPanel({ market }: { market: BrainMarketView }) {
  const metric = (label: string, value: string, note?: string, toneValue: number | null = null) => (
    <div className="rounded-tile bg-bg-sunk/50 px-3 py-2 ring-1 ring-line">
      <div className="text-ui-caption text-ink-4">{label}</div>
      <div className={`num mt-0.5 text-ui-label-lg font-semibold ${tone(toneValue)}`}>{value}</div>
      {note ? <div className="mt-0.5 text-ui-caption text-ink-4">{note}</div> : null}
    </div>
  );
  return (
    <section className="mt-3 rounded-tile bg-surface p-3 ring-1 ring-line">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h4 className="text-ui-caption-lg font-semibold text-ink">判断前量价快照</h4>
        <span className="num text-ui-caption text-ink-4">截至 {market.asOf ?? "—"} 收盘（沪深300同步对齐）</span>
        {market.window ? <span className="num text-ui-caption text-ink-4">窗口 {market.window.start} → {market.window.end} · {market.window.bars} 根日线</span> : null}
      </div>
      {market.dataStatus !== "ok" ? (
        <p className="mt-2 text-ui-caption text-ink-3">快照缺数据：{market.missing.join("、") || "数据不足"}</p>
      ) : null}
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {metric("当日收盘", decimal(market.close, 3), `前收 ${decimal(market.prevClose, 3)} · 当日 ${percent(market.dayChangePct)}`, market.dayChangePct)}
        {metric("沪深300当日", percent(market.benchDayChangePct), `收盘 ${decimal(market.benchClose, 3)}`, market.benchDayChangePct)}
        {metric("成交量", `${decimal(market.volumeLots, 0)} 手`, `较前日 ${percent(market.volumeChangePct)} · 5/20日量比 ${decimal(market.volumeRatio5To20, 2)}`, market.volumeChangePct)}
        {metric("5日相对沪深300超额", percent(market.excess5d), `个股 ${percent(market.stockReturn5d)} · 沪深300 ${percent(market.benchReturn5d)}（${SIGNAL_LABEL[market.signals.relativeStrength5d ?? ""] ?? "—"}）`, market.excess5d)}
        {metric("20日相对沪深300超额", percent(market.excess20d), `个股 ${percent(market.stockReturn20d)} · 沪深300 ${percent(market.benchReturn20d)}（${SIGNAL_LABEL[market.signals.relativeStrength20d ?? ""] ?? "—"}）`, market.excess20d)}
        {metric("均线与量能", `MA5 ${decimal(market.ma5, 3)} / MA20 ${decimal(market.ma20, 3)}`, `${PRICE_TREND_LABEL[market.signals.priceTrend ?? ""] ?? "—"} · 量能${SIGNAL_LABEL[market.signals.volumeTrend ?? ""] ?? "—"}`)}
      </div>
      {market.signals.conflicts.length ? (
        <p className="mt-2 text-ui-caption text-ink-3">量价冲突：{market.signals.conflicts.join("；")}</p>
      ) : null}
    </section>
  );
}

function RealizedStrength({ strength }: { strength: BrainRealizedStrengthView }) {
  const { market, event } = strength;
  const positive = strength.direction === "positive";
  return (
    <section className="mt-4 rounded-tile border border-line bg-bg-sunk/30 px-4 py-3">
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="text-ui-label-lg font-semibold text-ink">已实现相对强弱（历史表现，非预测）</h3>
        <Badge className={positive ? "bg-hot-soft text-hot ring-hot/25" : "bg-ok/10 text-ok ring-ok/20"}>
          {positive ? "相对沪深300偏强" : "相对沪深300偏弱"}
        </Badge>
        <span className="num text-ui-caption text-ink-4">截至 {strength.asOf} 收盘</span>
      </header>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-tile bg-surface px-3 py-2 ring-1 ring-line">
          <div className="text-ui-caption text-ink-4">5日相对沪深300超额</div>
          <div className={`num mt-0.5 text-ui-label-lg font-semibold ${tone(market.excess5d)}`}>{percentagePoints(market.excess5d)}</div>
          <div className="mt-0.5 text-ui-caption text-ink-4">个股 {percent(market.stockReturn5d)} · 沪深300 {percent(market.benchReturn5d)}</div>
        </div>
        <div className="rounded-tile bg-surface px-3 py-2 ring-1 ring-line">
          <div className="text-ui-caption text-ink-4">20日相对沪深300超额</div>
          <div className={`num mt-0.5 text-ui-label-lg font-semibold ${tone(market.excess20d)}`}>{percentagePoints(market.excess20d)}</div>
          <div className="mt-0.5 text-ui-caption text-ink-4">个股 {percent(market.stockReturn20d)} · 沪深300 {percent(market.benchReturn20d)}</div>
        </div>
        <div className="rounded-tile bg-surface px-3 py-2 ring-1 ring-line">
          <div className="text-ui-caption text-ink-4">成交量变化</div>
          <div className={`num mt-0.5 text-ui-label-lg font-semibold ${tone(market.volumeChangePct)}`}>{percent(market.volumeChangePct)}</div>
          <div className="mt-0.5 text-ui-caption text-ink-4">
            5/20日量比 {decimal(market.volumeRatio5To20, 2)}（{SIGNAL_LABEL[market.signals.volumeTrend ?? ""] ?? "—"}）
          </div>
        </div>
        <div className="rounded-tile bg-surface px-3 py-2 ring-1 ring-line">
          <div className="text-ui-caption text-ink-4">{KIND_LABEL[event.kind] ?? event.kind} · {stamp(event.publishedAt)}</div>
          <div className="mt-0.5 text-ui-body-sm text-ink-2">
            {event.url
              ? <a href={event.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">{event.title}</a>
              : event.title}
          </div>
        </div>
      </div>
      <p className="mt-2 text-ui-caption text-ink-4">
        基于截至 {strength.asOf} 已收盘日线（个股与沪深300同步对齐）计算；只描述已经发生的相对强弱，不是预测，也不计入历史判断和复盘命中率。公司事件与走势仅并列展示，不代表因果关系。
      </p>
    </section>
  );
}

function Judgment({ judgment }: { judgment: BrainJudgmentView }) {
  return (
    <article className="rounded-tile border border-line px-4 py-3">
      <header className="flex flex-wrap items-center gap-2">
        <span className="num text-ui-label font-semibold text-ink">v{judgment.version}</span>
        <Badge className={DIRECTION_TONE[judgment.direction]}>{DIRECTION_LABEL[judgment.direction]}</Badge>
        <span className="num text-ui-caption text-ink-4">{stamp(judgment.createdAt)}</span>
        <span className="text-ui-caption text-ink-4">触发：{KIND_LABEL[judgment.triggerKind] ?? judgment.triggerKind} · {stamp(judgment.triggerPublishedAt)}</span>
      </header>
      <p className="mt-2 text-ui-body-sm text-ink">
        {judgment.triggerUrl
          ? <a href={judgment.triggerUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">{judgment.triggerTitle}</a>
          : judgment.triggerTitle}
      </p>
      {judgment.market ? <MarketPanel market={judgment.market} /> : null}
      <dl className="mt-3 space-y-2 text-ui-body-sm">
        <div>
          <dt className="text-ui-caption text-ink-4">核心逻辑</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-ink-2">{judgment.thesis}</dd>
        </div>
        <div>
          <dt className="text-ui-caption text-ink-4">反证与回应</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-ink-2">{judgment.counterEvidence}</dd>
        </div>
        <div>
          <dt className="text-ui-caption text-ink-4">综合结论</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-ink">{judgment.conclusion}</dd>
        </div>
      </dl>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] text-left">
          <thead>
            <tr className="text-ui-caption text-ink-4">
              <th className="px-2 py-1 font-normal">期限</th>
              <th className="px-2 py-1 font-normal">复盘</th>
              <th className="px-2 py-1 font-normal">起点 → 终点</th>
              <th className="px-2 py-1 font-normal">个股</th>
              <th className="px-2 py-1 font-normal">沪深300</th>
              <th className="px-2 py-1 font-normal">超额</th>
            </tr>
          </thead>
          <tbody>{judgment.checks.map((check) => <CheckRow key={check.horizon} check={check} />)}</tbody>
        </table>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-ui-caption text-ink-3">证据快照（{judgment.evidence.length} 条）</summary>
        <ul className="mt-2 space-y-2">
          {judgment.evidence.map((item) => (
            <li key={`${item.kind}:${item.ref}`} className="rounded-tile bg-bg-sunk/50 px-3 py-2 text-ui-caption">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-ink-4">{KIND_LABEL[item.kind] ?? item.kind}</span>
                <span className="num text-ink-4">{stamp(item.publishedAt)}</span>
                {item.url
                  ? <a href={item.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">{item.title}</a>
                  : <span className="text-ink-2">{item.title}</span>}
              </div>
              <details className="mt-1">
                <summary className="cursor-pointer text-ink-4">快照（捕获于 {stamp(item.capturedAt)}）</summary>
                <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all rounded-control bg-surface p-2 text-ui-caption text-ink-3">{JSON.stringify(item.snapshot, null, 2)}</pre>
              </details>
            </li>
          ))}
        </ul>
      </details>
    </article>
  );
}

function ProfileEditor({ stock, csrf, onSaved }: { stock: BrainStockView; csrf: string; onSaved: () => void }) {
  const [logic, setLogic] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const save = async () => {
    if (!logic.trim() || pending) return;
    setPending(true);
    setMessage(null);
    try {
      const res = await fetch("/api/site/brain/profiles", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-csrf-token": csrf },
        body: JSON.stringify({ code: stock.code, logic }),
      });
      const json = await res.json().catch(() => ({})) as { detail?: string; version?: number };
      if (!res.ok) {
        setMessage(json.detail ?? `保存失败（${res.status}）`);
        return;
      }
      setLogic("");
      setMessage(`已追加第 ${json.version} 版投资逻辑`);
      onSaved();
    } catch {
      setMessage("网络错误，请稍后再试");
    } finally {
      setPending(false);
    }
  };
  return (
    <section className="mt-4 rounded-tile bg-bg-sunk/40 p-3 ring-1 ring-line">
      <h3 className="text-ui-label-lg font-semibold text-ink">长期档案与投资逻辑</h3>
      <pre className="mt-2 whitespace-pre-wrap break-words text-ui-body-sm leading-relaxed text-ink-2">{stock.profileText}</pre>
      {stock.profileVersions.length ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-ui-caption text-ink-3">历史投资逻辑版本（{stock.profileVersions.length} 版，旧版本保留不覆盖）</summary>
          <ul className="mt-2 space-y-2">
            {[...stock.profileVersions].reverse().map((version) => (
              <li key={version.version} className="rounded-tile bg-surface px-3 py-2 text-ui-caption">
                <div className="text-ink-4">第 {version.version} 版 · {stamp(version.createdAt)}</div>
                <div className="mt-1 whitespace-pre-wrap text-ink-2">{version.logic}</div>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <textarea
        value={logic}
        onChange={(event) => setLogic(event.target.value)}
        rows={4}
        maxLength={20_000}
        placeholder="写一版长期投资逻辑：关注什么、什么算证伪、哪些证据重要……"
        className="mt-3 w-full rounded-control border border-line bg-surface px-3 py-2 text-ui-body-sm leading-relaxed text-ink"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={pending || !logic.trim()}
          onClick={() => void save()}
          className="inline-flex min-h-9 items-center justify-center rounded-control bg-ink px-3 text-ui-label font-medium text-bg disabled:opacity-45"
        >
          {pending ? "保存中…" : "追加一版投资逻辑"}
        </button>
        {message ? <span className="text-ui-caption text-ink-3" role="status">{message}</span> : null}
      </div>
    </section>
  );
}

export function StockSection({
  stock, csrf, revalidate, showIdentity = true, collapseOlderJudgments = false,
}: {
  stock: BrainStockView;
  csrf: string;
  revalidate: () => void;
  showIdentity?: boolean;
  collapseOlderJudgments?: boolean;
}) {
  const [latest, ...older] = stock.judgments;
  return (
    <section className="rounded-panel bg-surface p-4 ring-1 ring-line">
      {showIdentity ? (
        <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-ui-title-3 font-bold text-ink">{stock.name}</h2>
          <span className="num text-ui-caption-lg text-ink-4">{stock.code}</span>
          {stock.industry ? <span className="text-ui-caption text-ink-3">{stock.industry}</span> : null}
          {stock.concepts.map((concept) => (
            <span key={concept} className="rounded-full bg-bg-sunk px-2 py-0.5 text-ui-caption text-ink-3">{concept}</span>
          ))}
        </header>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-3 text-ui-caption-lg text-ink-3">
        <span>有量价证据的方向判断 {stock.stats.directional} 条</span>
      </div>
      <div className="mt-3">
        <HorizonSummary stats={stock.stats.horizons} />
      </div>
      {stock.realizedStrength ? <RealizedStrength strength={stock.realizedStrength} /> : null}
      <ProfileEditor stock={stock} csrf={csrf} onSaved={revalidate} />
      <section className="mt-5">
        <h3 className="text-ui-label-lg font-semibold text-ink">历史判断与复盘</h3>
        {collapseOlderJudgments ? (
          <>
            {latest ? <div className="mt-2"><Judgment judgment={latest} /></div> : null}
            {older.length ? (
              <details className="mt-2">
                <summary className="cursor-pointer text-ui-caption text-ink-3">更早的判断与复盘（{older.length} 条）</summary>
                <div className="mt-2 space-y-3">
                  {older.map((judgment) => <Judgment key={judgment.id} judgment={judgment} />)}
                </div>
              </details>
            ) : null}
            {!stock.judgments.length ? (
              <p className="mt-2 text-ui-body-sm text-ink-3">
                暂无可核对量价证据的方向判断。只有近期公司公告或明确涉及该公司的新闻、并且有判断前已收盘的日线量价与沪深300同期超额作为依据时，才会在这里展示方向判断和复盘；弃权记录和旧版无证据判断保留在库内，不会混入这里和命中率。
              </p>
            ) : null}
          </>
        ) : stock.judgments.length ? (
          <div className="mt-2 space-y-3">
            {stock.judgments.map((judgment) => <Judgment key={judgment.id} judgment={judgment} />)}
          </div>
        ) : (
          <p className="mt-2 text-ui-body-sm text-ink-3">
            暂无可核对量价证据的方向判断。只有近期公司公告或明确涉及该公司的新闻、并且有判断前已收盘的日线量价与沪深300同期超额作为依据时，才会在这里展示方向判断和复盘；弃权记录和旧版无证据判断保留在库内，不会混入这里和命中率。
          </p>
        )}
      </section>
    </section>
  );
}

export default function BrainPage() {
  const overview = useLoaderData() as BrainPageData;
  const revalidator = useRevalidator();
  const total = overview.stocks.reduce<BrainHorizonStats[]>((acc, stock) => acc.map((item, index) => {
    const add = stock.stats.horizons[index]!;
    const correct = item.correct + add.correct;
    const incorrect = item.incorrect + add.incorrect;
    const evaluated = correct + incorrect;
    return {
      horizon: item.horizon,
      correct,
      incorrect,
      pending: item.pending + add.pending,
      noData: item.noData + add.noData,
      accuracy: evaluated ? correct / evaluated : null,
    };
  }), [1, 3, 5].map((horizon) => ({ horizon: horizon as 1 | 3 | 5, correct: 0, incorrect: 0, pending: 0, noData: 0, accuracy: null })));
  return (
    <div className="pb-6">
      <header className="pt-5 lg:pt-0">
        <h1 data-page-title="" className="text-ui-title-2 font-black text-ink">个股研判</h1>
        <p className="mt-2 text-ui-caption leading-relaxed text-ink-4">
          自选股的长期档案、投资逻辑、短线相对强弱判断与复盘，任何访问者都可以直接追加投资逻辑。只有收到公司公告或明确涉及该公司的新闻时才触发，
          判断前先用代码算好已收盘的量价快照（日线收盘、成交量变化、相对沪深300同期超额），只展示有公司事件且量价证据支持方向、可核对的判断；
          缺数据、证据不足或冲突时弃权，不混入列表和命中率。每只股票另外单独展示基于最新已收盘日线和近期公司事件的已实现相对强弱，那是历史表现而不是预测，也不计入复盘。
          判断生成后再按沪深300对齐验证 D+1/D+3/D+5。这只是研究记录，不构成投资建议。
        </p>
      </header>
      <section className="mt-5 rounded-panel bg-surface p-4 ring-1 ring-line">
        <h2 className="text-ui-label-lg font-semibold text-ink">全部自选股复盘汇总</h2>
        <div className="mt-3"><HorizonSummary stats={total} /></div>
        <p className="mt-2 text-ui-caption text-ink-4">数据生成于 {stamp(overview.generatedAt)}（北京时间）</p>
      </section>
      <div className="mt-5 space-y-5">
        {overview.stocks.map((stock) => (
          <StockSection key={stock.code} stock={stock} csrf={overview.csrf} revalidate={() => revalidator.revalidate()} />
        ))}
      </div>
    </div>
  );
}
