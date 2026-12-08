"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Page tabs: plain words on a hairline, the active one underlined in charcoal.
 * They belong to the page's structure rather than looking like buttons.
 * Arrow keys move between tabs (roving focus); 44px tall on phones.
 */
export function PageTabs<T extends string>({
  label,
  items,
  value,
  onChange,
  className,
  trailing,
}: {
  label: string;
  items: { value: T; label: string; count?: number; /** Count drawn in Bob orange when non-zero (something waiting). */ highlight?: boolean }[];
  /** The active tab, or null when none is (e.g. while searching everything). */
  value: T | null;
  onChange: (v: T) => void;
  className?: string;
  /** Optional controls aligned to the right of the tab row. */
  trailing?: React.ReactNode;
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + items.length) % items.length;
    refs.current[n]?.focus();
    onChange(items[n].value);
  };
  return (
    <div className={cn("flex items-end gap-4 border-b border-line", className)}>
      <div role="tablist" aria-label={label} className="scrollbar-none -mb-px flex min-w-0 items-end gap-5 overflow-x-auto lg:gap-6">
        {items.map((it, i) => {
          const on = value === it.value;
          return (
            <button
              key={it.value}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              aria-selected={on}
              tabIndex={on || (value === null && i === 0) ? 0 : -1}
              onClick={() => onChange(it.value)}
              onKeyDown={(e) => onKey(e, i)}
              className={cn(
                "relative flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 text-[15px] font-medium leading-none transition-colors lg:h-10 lg:text-[14px]",
                on ? "border-charcoal text-heading" : "border-transparent text-subtle hover:border-line-strong hover:text-foreground",
              )}
            >
              {it.label}
              {it.count !== undefined ? <span className={cn("tabular text-[13.5px] font-normal lg:text-[13px]", it.highlight && it.count ? "font-medium text-copper-700" : on ? "text-muted-foreground" : "text-subtle/80")}>{it.count}</span> : null}
            </button>
          );
        })}
      </div>
      {trailing ? <div className="ml-auto flex items-center gap-2 pb-1.5">{trailing}</div> : null}
    </div>
  );
}

/** A compact icon toggle group (e.g. List / Photo cards): hairline, 4px corners, the pressed one filled white. */
export function IconToggle<T extends string>({
  label,
  items,
  value,
  onChange,
  className,
}: {
  label: string;
  items: { value: T; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("flex h-11 items-center gap-0.5 rounded-md bg-surface-3 p-[3px] lg:h-9", className)}>
      {items.map((it) => {
        const on = value === it.value;
        return (
          <button
            key={it.value}
            type="button"
            aria-pressed={on}
            aria-label={it.label}
            title={it.label}
            onClick={() => onChange(it.value)}
            className={cn(
              "grid h-full w-10 place-items-center rounded-[3px] transition-colors lg:w-8",
              on ? "bg-card text-heading shadow-[0_0_0_1px_rgb(37_38_34/0.08)]" : "text-subtle hover:text-foreground",
            )}
          >
            <it.icon className="size-4" strokeWidth={1.8} />
          </button>
        );
      })}
    </div>
  );
}
