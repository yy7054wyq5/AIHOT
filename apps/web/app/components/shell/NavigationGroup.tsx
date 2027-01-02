import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState } from "react";
import { useLocation } from "react-router";
import { IconChevronDown, IconChevronRight } from "../icons";
import { IntentLink } from "../ui/IntentLink";
import { Collapse } from "../ui/Presence";
import { useLocale } from "../../lib/i18n";
import { activeSidebarItem, type NavigationGroup as NavigationGroupData } from "./nav";

type Variant = "sidebar" | "rail" | "tab" | "more";

function labelOf(value: NavigationGroupData["label"], locale: "zh" | "en"): string {
  return typeof value === "string" ? value : locale === "zh" ? value.zh : value.en;
}

export function NavigationGroup({ group, variant, active = false }: {
  group: NavigationGroupData;
  variant: Variant;
  active?: boolean;
}) {
  const locale = useLocale();
  const { pathname } = useLocation();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const popup = variant === "rail" || variant === "tab";
  const title = labelOf(group.label, locale);
  const current = activeSidebarItem(group.items, pathname);
  const activeItem = (item: NavigationGroupData["items"][number]) => current?.to === item.to;

  function showPopup() {
    if (!trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const width = Math.min(248, window.innerWidth - 16);
    const height = Math.min(group.items.length * 44 + 8, window.innerHeight - 16);
    if (variant === "tab") {
      setPosition({
        left: Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8)),
        bottom: window.innerHeight - rect.top + 8,
      });
    } else {
      setPosition({
        left: Math.max(8, Math.min(rect.right + 8, window.innerWidth - width - 8)),
        top: Math.max(8, Math.min(rect.top, window.innerHeight - height - 8)),
      });
    }
    setOpen(true);
  }

  useEffect(() => {
    if (!open || !popup) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !panel.current?.contains(target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    const onScroll = () => setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, true);
    panel.current?.querySelector("a")?.focus();
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, popup]);

  const buttonClass = variant === "sidebar"
    ? `flex h-10 w-full items-center gap-2.5 rounded-control px-3 text-left text-ui-label transition-colors ${active ? "bg-accent/10 font-semibold text-ink dark:bg-accent-soft" : "text-ink-3 hover:bg-bg-sunk hover:text-ink"}`
    : variant === "rail"
      ? `flex h-14 w-full flex-col items-center justify-center gap-1 rounded-control text-[10px] leading-none transition-colors ${active ? "font-semibold text-accent-ink dark:text-accent" : "text-ink-3 hover:bg-bg-sunk hover:text-ink"}`
      : variant === "tab"
        ? `flex min-w-0 flex-col items-center justify-center gap-1 rounded-control text-[10px] leading-none transition-colors ${active ? "font-semibold text-accent-ink dark:text-accent" : "text-ink-3 active:bg-bg-sunk"}`
        : `flex min-h-[52px] w-full items-center gap-3 px-4 text-left text-ui-body-lg transition-colors hover:bg-bg-sunk ${active ? "font-semibold text-accent-ink dark:text-accent" : "text-ink"}`;
  const iconSize = variant === "tab" ? 23 : variant === "rail" ? 20 : variant === "more" ? 20 : 17;
  const TriggerIcon = group.icon;

  const links = group.items.map((item) => {
    const Icon = item.icon;
    const selected = activeItem(item);
    const itemClass = popup
      ? "flex min-h-11 items-center gap-2.5 px-3 text-ui-label text-ink-2 transition-colors hover:bg-bg-sunk hover:text-ink focus-visible:bg-bg-sunk"
      : variant === "more"
        ? "flex min-h-12 items-center gap-3 px-4 text-ui-body-lg text-ink-2 transition-colors hover:bg-bg-sunk hover:text-ink"
        : "flex h-10 items-center gap-2.5 rounded-control pl-9 pr-3 text-left text-ui-label text-ink-3 transition-colors hover:bg-bg-sunk hover:text-ink";
    return (
      <IntentLink
        key={item.to}
        to={item.to}
        aria-current={selected ? "page" : undefined}
        onClick={() => setOpen(false)}
        className={`${itemClass} ${selected ? "font-semibold text-accent-ink dark:text-accent" : ""}`}
      >
        <Icon size={popup ? 18 : variant === "more" ? 20 : 16} />
        <span className="min-w-0 flex-1 truncate">{labelOf(item.label, locale)}</span>
      </IntentLink>
    );
  });

  return (
    <div className={variant === "tab" ? "relative flex min-w-0 justify-center" : "relative w-full"}>
      <button
        ref={trigger}
        type="button"
        aria-label={title}
        aria-controls={popup ? (open ? id : undefined) : id}
        aria-expanded={open}
        aria-haspopup={popup ? "true" : undefined}
        aria-current={active ? "page" : undefined}
        title={title}
        onClick={() => popup ? (open ? setOpen(false) : showPopup()) : setOpen(!open)}
        className={buttonClass}
      >
        <TriggerIcon size={iconSize} />
        {variant !== "rail" && <span className="min-w-0 flex-1 truncate">{title}</span>}
        {variant === "sidebar" || variant === "more"
          ? <IconChevronRight size={14} className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
          : variant === "tab"
            ? <IconChevronDown size={10} className="absolute right-1 top-1 opacity-70" />
            : null}
      </button>
      {!popup && (
        <div id={id}>
          <Collapse open={open}>
            <div className="py-1">{links}</div>
          </Collapse>
        </div>
      )}
      {popup && open && position && typeof document !== "undefined" && createPortal(
        <nav
          ref={panel}
          id={id}
          aria-label={title}
          className="fixed z-50 w-[248px] max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-tile border border-line bg-raised py-1 shadow-[var(--shadow-pop)]"
          style={{ ...position, maxHeight: "calc(100dvh - 16px)" }}
        >
          {links}
        </nav>,
        document.body,
      )}
    </div>
  );
}
