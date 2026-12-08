"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronRight, FlaskConical, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { PageTabs } from "@/components/ui/tabs";

export function SectionHeader({
  title,
  href,
  linkLabel = "View all",
  className,
}: {
  title: string;
  href?: string;
  linkLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn("mb-3 flex items-center justify-between", className)}>
      <h2 className="t-section">{title}</h2>
      {href ? (
        <Link href={href} className="flex h-9 items-center gap-0.5 rounded-md px-1 text-[14.5px] font-medium text-muted-foreground transition-colors hover:text-heading lg:text-[14px]">
          {linkLabel} <ChevronRight className="size-4" />
        </Link>
      ) : null}
    </div>
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("card-surface", className)} {...props} />;
}

export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-[14.5px] font-medium ring-1 ring-inset transition-colors active:bg-surface-3 lg:h-8 lg:text-[13.5px]",
              active
                ? "bg-selected text-heading ring-copper-500/50"
                : "bg-card text-muted-foreground ring-line-strong hover:text-foreground hover:ring-[#c4c1b8]",
            )}
          >
            {o.label}
            {typeof o.count === "number" ? (
              <span className={cn("tabular text-[13px] font-normal", active ? "text-muted-foreground" : "text-subtle")}>
                {o.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function MoneyRow({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: "green" | "amber" | "red" }) {
  return (
    <div className="flex items-center justify-between border-b border-line py-2.5 last:border-0">
      <span className="text-[14.5px] text-muted-foreground">{label}</span>
      <span
        className={cn(
          "tabular text-[15px]",
          strong && "font-semibold",
          tone === "green" && "text-good-fg",
          tone === "amber" && "text-warn-fg",
          tone === "red" && "text-danger-fg",
        )}
      >
        {value}
      </span>
    </div>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-surface-3", className)} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-status-green" style={{ width: `${value}%` }} />
    </div>
  );
}

/* ------------------------------ Shared list pieces ------------------------------ */

/** A titled panel holding a divided list. Thin dividers, no boxes per row. */
export function ListPanel({
  id,
  title,
  count,
  action,
  footer,
  children,
  className,
}: {
  id: string;
  title: string;
  count?: number;
  action?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("panel overflow-hidden", className)}>
      {/* On narrow screens the action drops to its own line, right under the heading. */}
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap sm:py-2 lg:px-5">
        <h2 id={id} className="t-section">
          {title}
          {typeof count === "number" && count > 0 ? <span className="ml-2 text-[14px] font-normal text-subtle tabular">{count}</span> : null}
        </h2>
        {action ? <div className="basis-full sm:basis-auto">{action}</div> : null}
      </div>
      <div className="border-t border-line">{children}</div>
      {footer ? <div className="flex min-h-12 items-center justify-between gap-3 border-t border-line px-4 lg:px-5">{footer}</div> : null}
    </section>
  );
}

/** Quiet, tappable outline action used at the end of a row ("Draft reply", "Chase deposit"). */
export const rowActionClass =
  "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-card px-3 text-[14.5px] font-medium text-foreground ring-1 ring-inset ring-line-strong transition-colors hover:bg-raised-hover hover:ring-[#c4c1b8] active:bg-surface-3 disabled:opacity-45 lg:h-8 lg:text-[13.5px] [&_svg]:size-4";

/** Text link-button for panel headers/footers ("Show all 12", "View all"). */
export const textActionClass =
  "inline-flex h-11 items-center gap-1 rounded-md px-1 text-[14.5px] font-medium text-foreground underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-foreground lg:h-9 lg:text-[14px]";

/**
 * One record in a list: leading mark, name, a short detail that may wrap, an
 * optional secondary action, and — when the row opens something — a chevron.
 * The whole row is the target (a stretched button), so it's easy to hit on a
 * phone; the secondary action sits above it and does only what its label says.
 */
export function ListRow({
  leading,
  title,
  meta,
  aside,
  action,
  onOpen,
  openLabel,
  selected,
  className,
}: {
  leading?: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  aside?: React.ReactNode;
  action?: React.ReactNode;
  onOpen?: () => void;
  openLabel?: string;
  selected?: boolean;
  className?: string;
}) {
  const body = (
    <>
      {leading}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="t-name line-clamp-2 min-w-0 break-words">{title}</span>
          {aside ? <span className="shrink-0 text-[14px] tabular text-muted-foreground">{aside}</span> : null}
        </span>
        {meta ? <span className="mt-0.5 block text-[14px] leading-snug text-subtle">{meta}</span> : null}
      </span>
    </>
  );
  return (
    <li className={cn("flex items-center gap-3 px-4 py-3 lg:px-5", onOpen && "row-open", className)} data-selected={selected || undefined}>
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-label={openLabel}
          aria-current={selected || undefined}
          className="row-target flex min-w-0 flex-1 items-center gap-3 text-left after:absolute after:inset-0 after:content-['']"
        >
          {body}
        </button>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-3">{body}</span>
      )}
      {action ? <span className="row-secondary shrink-0">{action}</span> : null}
      {onOpen ? <ChevronRight aria-hidden strokeWidth={1.75} className="row-chevron -mr-1 size-4 shrink-0" /> : null}
    </li>
  );
}

/** Primary page action ("New project", "Create invoice draft"): warm charcoal, 4px corners, 36px on desktop. */
export const pageActionClass =
  "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-charcoal px-4 text-[15px] font-medium tracking-[-0.006em] text-white transition-colors hover:bg-charcoal-hover active:bg-charcoal-active disabled:pointer-events-none disabled:opacity-45 lg:h-9 lg:px-3.5 lg:text-[14px] [&_svg]:size-4 [&_svg]:shrink-0";

/** Secondary page action: white with a hairline border. */
export const pageSecondaryClass =
  "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-card px-4 text-[15px] font-medium tracking-[-0.006em] text-foreground ring-1 ring-inset ring-line-strong transition-colors hover:bg-raised-hover hover:ring-[#c4c1b8] active:bg-surface-3 lg:h-9 lg:px-3.5 lg:text-[14px] [&_svg]:size-4 [&_svg]:shrink-0";

/**
 * Creation actions read "New project +": the verb first, a small trailing plus
 * as the cue. One pattern for every "new" action.
 */
export function NewLabel({ children }: { children: React.ReactNode }) {
  return (
    <>
      <span>{children}</span>
      <Plus aria-hidden strokeWidth={2} className="-mr-0.5 opacity-70" />
    </>
  );
}

/**
 * Tables: one look for every list of records. A quiet header (small, medium
 * weight, no fill), hairline row separators, a gentle hover. Rows keep using
 * `.row-open` for the click target and focus ring.
 */
export const tableHeadRowClass = "items-center gap-4 border-b border-line px-5 h-10";
export const tableHeadCellClass = "text-[12.5px] font-medium text-subtle";

/** One page header everywhere: strong title, a quiet summary line, actions on the right. */
export function PageHeader({ title, subtitle, actions, className, stackActions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; className?: string; /** Phones: put the actions on their own row under the title (for two wide buttons). */ stackActions?: boolean }) {
  return (
    <header className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 lg:items-end", className)}>
      <h1 className="t-page min-w-0 lg:col-start-1 lg:row-start-1">{title}</h1>
      {actions ? (
        <div
          className={cn(
            "flex shrink-0 flex-wrap items-center justify-end gap-2 lg:row-span-2",
            stackActions
              ? "col-span-2 row-start-3 mt-2.5 grid grid-cols-2 [&>*]:justify-center sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:mt-0 sm:flex sm:[&>*]:justify-start"
              : "col-start-2 row-start-1",
          )}
        >
          {actions}
        </div>
      ) : null}
      {subtitle ? <p className="col-span-2 text-[14.5px] text-subtle lg:col-span-1 lg:col-start-1 lg:text-[14px]">{subtitle}</p> : null}
    </header>
  );
}

/** A headline figure: label, big number, a quiet line of context. */
export function StatCard({ label, value, sub, tone, accent: _accent, onClick, active }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "danger" | "warn" | "good" | "muted"; /** Kept for callers; figures are no longer shown on black cards. */ accent?: boolean; onClick?: () => void; active?: boolean }) {
  const accent = false;
  void _accent;
  const toneCls = tone === "danger" ? "text-danger-fg" : tone === "warn" ? "text-warn-fg" : tone === "good" ? "text-good-fg" : tone === "muted" ? "text-subtle" : "text-heading";
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      {...(onClick ? { type: "button" as const, onClick, "aria-pressed": active } : {})}
      className={cn(
        "relative flex min-w-0 flex-col rounded-lg bg-card px-4 py-3.5 text-left ring-1 ring-line transition-colors sm:px-5 sm:py-4",
        onClick && "hover:ring-line-strong",
        active && "ring-1 ring-charcoal",
        accent && "bg-sidebar text-white ring-0",
      )}
    >
      <span className={cn("text-[13px] font-medium leading-tight sm:text-[13.5px]", accent ? "text-white/60" : "text-subtle")}>{label}</span>
      <span className={cn("mt-1 truncate text-[22px] font-semibold tabular leading-tight tracking-[-0.025em] sm:text-[24px]", accent ? "text-white" : toneCls)}>{value}</span>
      {sub ? <span className={cn("mt-1 line-clamp-2 text-[13px] leading-snug sm:text-[13.5px]", accent ? "text-white/55" : "text-subtle")}>{sub}</span> : null}
    </Comp>
  );
}

/** Useful empty state: an icon, one line of what's missing, and the action that fixes it. */
export function EmptyState({ icon: Icon, title, body, action, className, bare }: { icon: React.ComponentType<{ className?: string }>; title: string; body?: React.ReactNode; action?: React.ReactNode; className?: string; bare?: boolean }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", !bare && "card-surface", className)}>
      <span className="grid size-10 place-items-center rounded-md bg-surface-3 text-subtle">
        <Icon className="size-5" />
      </span>
      <p className="mt-4 text-[15px] font-semibold text-heading">{title}</p>
      {body ? <p className="mt-1 max-w-sm text-[14.5px] text-subtle">{body}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/** Skeleton rows while data loads. */
export function SkeletonRows({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-3", className)} aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="skeleton size-10 rounded-md" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3.5 w-2/5" />
            <div className="skeleton h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * "Demo · sample data" — one compact label used across the workspace. Pass
 * `detail` to explain what a particular action does in the demo.
 */
export function DemoTag({ detail, className }: { detail?: string; className?: string }) {
  return (
    <span
      title={detail ?? "Fictional sample data. Nothing is sent to real customers."}
      className={cn("inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md bg-surface-3 px-2 text-[13.5px] font-medium text-muted-foreground", className)}
    >
      <FlaskConical aria-hidden className="size-3" /> Demo · sample data
    </span>
  );
}

/** A specific explanation of a simulated action ("Simulated — nothing is sent"). */
export function DemoNote({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-start gap-2 text-[14px] leading-snug text-muted-foreground", className)}>
      <FlaskConical aria-hidden className="mt-0.5 size-3.5 shrink-0 text-subtle" />
      <span>{children}</span>
    </p>
  );
}

/** A collapsed section ("Business at a glance"). The heading is the toggle. */
export function Disclosure({
  id,
  title,
  summary,
  defaultOpen = false,
  children,
  className,
}: {
  id: string;
  title: string;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <section className={cn("panel overflow-hidden", className)}>
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          id={id}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-surface-2 active:bg-surface-3 lg:px-5"
        >
          <span className="min-w-0 flex-1">
            <span className="t-section block">{title}</span>
            {summary && !open ? <span className="mt-0.5 block truncate text-[14px] text-muted-foreground">{summary}</span> : null}
          </span>
          <ChevronRight strokeWidth={1.75} className={cn("size-[18px] shrink-0 text-subtle transition-transform", open && "rotate-90")} />
        </button>
      </h2>
      {open ? (
        <div id={`${id}-body`} role="region" aria-labelledby={id} className="border-t border-line">
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** Plain-text status with a small coloured dot — readable without the colour. */
export function StatusText({ tone, children, className }: { tone: "neutral" | "amber" | "green" | "red" | "blue" | "violet"; children: React.ReactNode; className?: string }) {
  const dot = { neutral: "bg-status-grey", amber: "bg-status-amber", green: "bg-status-green", red: "bg-status-red", blue: "bg-status-blue", violet: "bg-status-violet" }[tone];
  const text = tone === "red" ? "text-danger-fg" : tone === "neutral" ? "text-muted-foreground" : "text-foreground";
  return (
    <span className={cn("inline-flex items-center gap-[7px] whitespace-nowrap text-[14px] font-medium lg:text-[13.5px]", text, className)}>
      <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", dot)} />
      {children}
    </span>
  );
}

/**
 * A page's lists. `tabs` (default): text tabs on a hairline, the active one
 * underlined in charcoal — for a page's main sections. `segmented`: a compact
 * grey track with the chosen option in white — for filters within a section.
 */
export function Tabs<T extends string>({ label, value, onChange, options, className, variant = "tabs" }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number; highlight?: boolean }[]; className?: string; variant?: "tabs" | "segmented" }) {
  if (variant === "tabs") {
    return <PageTabs label={label} value={value} onChange={onChange} items={options.map((o) => ({ value: o.value, label: o.label, count: o.count, highlight: o.highlight }))} className={cn(className, "self-stretch")} />;
  }
  return (
    <div role="tablist" aria-label={label} className={cn("scrollbar-none inline-flex min-w-0 max-w-full gap-0.5 overflow-x-auto rounded-md bg-surface-3 p-[3px]", className)}>
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] px-3 text-[14.5px] font-medium transition-colors lg:h-[30px] lg:text-[13.5px]",
              active ? "bg-card text-heading shadow-[0_0_0_1px_rgb(37_38_34/0.08)]" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
            {typeof o.count === "number" ? <span className={cn("tabular text-[13px] font-normal", o.highlight && o.count ? "font-medium text-copper-700" : "text-subtle")}>{o.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
