"use client";

/**
 * The project pages' shared design system — the Overview is the benchmark and every tab uses these:
 * one motion curve (150ms, none for reduced motion), one focus ring, one card surface (12px radius,
 * hairline ring, no shadow), one section heading, one quiet link, one row action and one icon button.
 */
import * as React from "react";
import Link from "next/link";
import { ChevronRight, Phone } from "lucide-react";
import { cn, firstName } from "@/lib/utils";

const tel = (n: string) => `tel:${n.replace(/\s/g, "")}`;

/** Motion: one curve and duration everywhere, off for reduced motion. */
export const EASE = "transition-[background-color,color,box-shadow,transform,opacity] duration-150 ease-out motion-reduce:transition-none motion-reduce:transform-none";
export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";
export const FOCUS_DARK = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-charcoal";
/** A white surface: a hairline ring, no shadow. */
export const CARD = "min-w-0 rounded-xl bg-card p-4 ring-1 ring-line sm:p-5";

export function SectionHead({ title, meta, action }: { title: string; meta?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <h2 className="flex min-w-0 items-baseline gap-2 text-[14px] font-semibold tracking-[-0.006em] text-heading">
        <span className="shrink-0 whitespace-nowrap">{title}</span>
        {meta ? <span className="truncate text-[13px] font-normal text-subtle">{meta}</span> : null}
      </h2>
      {action}
    </div>
  );
}

/** Quiet "Go somewhere ›". */
export function GoLink({ onClick, children, dark, testId }: { onClick: () => void; children: React.ReactNode; dark?: boolean; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "group -mr-2 inline-flex h-8 shrink-0 items-center gap-0.5 rounded-md px-2 text-[13px] font-medium active:scale-[0.98]",
        EASE,
        dark ? cn("text-white/60 hover:bg-white/[0.08] hover:text-white active:bg-white/[0.12]", FOCUS_DARK) : cn("text-muted-foreground hover:bg-surface-3 hover:text-heading active:bg-surface-3", FOCUS),
      )}
    >
      {children}
      <ChevronRight className="size-3.5 opacity-70 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:opacity-100 motion-reduce:transition-none" aria-hidden />
    </button>
  );
}

/** The one action on a list row. */
export function RowAction({ onClick, href, children }: { onClick?: () => void; href?: string; children: React.ReactNode }) {
  const cls = cn("group inline-flex h-8 shrink-0 items-center gap-0.5 rounded-md px-2.5 text-[13px] font-semibold text-heading ring-1 ring-inset ring-line hover:bg-surface-2 hover:ring-line-strong active:scale-[0.98] active:bg-surface-3", EASE, FOCUS);
  const body = (
    <>
      {children}
      <ChevronRight className="size-3.5 text-subtle transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-heading motion-reduce:transition-none" aria-hidden />
    </>
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

/** A small call button with the same tooltip as the header's actions. */
export function CallButton({ phone, name }: { phone: string; name: string }) {
  return (
    <a href={tel(phone)} aria-label={`Call ${name}`} className={cn("group/tip relative grid size-8 shrink-0 place-items-center rounded-md text-subtle hover:bg-surface-3 hover:text-heading active:scale-95", EASE, FOCUS)}>
      <Phone className="size-[15px]" aria-hidden />
      <span role="tooltip" className="pointer-events-none absolute bottom-full right-0 z-20 mb-1.5 whitespace-nowrap rounded-md bg-charcoal px-2 py-1 text-[12px] font-medium text-white opacity-0 shadow-sm transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-visible/tip:opacity-100 motion-reduce:transition-none">
        Call {firstName(name)}
      </span>
    </a>
  );
}


/** A quiet button for secondary actions on a card (Add task, Upload…), matching RowAction's surface. */
export const BTN_QUIET = cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold text-heading ring-1 ring-inset ring-line-strong hover:bg-surface-2 active:scale-[0.98] active:bg-surface-3 disabled:opacity-50", EASE, FOCUS);
/** The primary action on a card (charcoal). */
export const BTN_DARK = cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-charcoal px-3 text-[13px] font-semibold text-white hover:bg-charcoal-hover active:scale-[0.98] active:bg-charcoal-active disabled:opacity-50", EASE, FOCUS);

/** A compact empty state: one line of text and, optionally, one action. */
export function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-1">
      <p className="text-[14px] text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}

/** A label/value line used in breakdowns (tabular figures, value right-aligned). */
export function Line({ label, value, strong, muted, testId }: { label: React.ReactNode; value: React.ReactNode; strong?: boolean; muted?: boolean; testId?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5" data-testid={testId}>
      <dt className={cn("min-w-0 text-[13.5px]", muted ? "text-subtle" : "text-muted-foreground")}>{label}</dt>
      <dd className={cn("shrink-0 text-right text-[14px] tabular-nums", strong ? "font-semibold text-heading" : "text-foreground")}>{value}</dd>
    </div>
  );
}
