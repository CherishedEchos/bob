"use client";

/**
 * A small dropdown menu (e.g. "+ Add", a project's "More"). Closes on outside
 * tap, Esc or after a choice. Arrow keys move between items.
 *
 * On phones it opens as a bottom action sheet instead: rendered in a portal
 * (so no card can clip it), above the floating bottom nav, with 48px rows, a
 * Cancel button, tap-outside to dismiss, safe-area padding and background
 * scrolling locked while open.
 */
import * as React from "react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent } from "@/components/ui/sheet";

/** Phones (below Tailwind's sm breakpoint) get the action sheet. */
function useIsPhone() {
  const [phone, setPhone] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}

export interface MenuItem {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect?: () => void;
  /** Render as a <label> for a file input (e.g. Add photo), so the picker opens from a real tap. */
  htmlFor?: string;
  hint?: string;
  /** Destructive (e.g. Delete project): red, at the end, after a divider. */
  destructive?: boolean;
}

export function Menu({
  label,
  trigger,
  items,
  align = "end",
  triggerClassName,
}: {
  label: string;
  trigger: React.ReactNode;
  items: MenuItem[];
  align?: "start" | "end";
  triggerClassName?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const phone = useIsPhone();
  const root = React.useRef<HTMLDivElement>(null);
  const list = React.useRef<HTMLDivElement>(null);
  const id = React.useId();

  React.useEffect(() => {
    if (!open || phone) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        (root.current?.querySelector("[data-menu-trigger]") as HTMLElement | null)?.focus();
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const els = [...(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
        const i = els.indexOf(document.activeElement as HTMLElement);
        els[(i + (e.key === "ArrowDown" ? 1 : -1) + els.length) % els.length]?.focus();
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus());
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open, phone]);

  const itemCls =
    "mx-1 flex min-h-10 w-[calc(100%-0.5rem)] cursor-pointer items-center gap-2.5 rounded-[4px] px-3 text-left text-[14.5px] font-medium text-foreground outline-none transition-colors hover:bg-surface-3 focus-visible:bg-surface-3";

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        data-menu-trigger
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {phone ? (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="bottom" title={label} className="max-h-[85dvh] gap-0 p-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="px-5 pb-1 pt-4 text-[12px] font-medium uppercase tracking-[0.08em] text-subtle">{label}</div>
            <div role="menu" aria-label={label} className="flex-1 overflow-y-auto px-2">
              {items.map((it) => {
                const Icon = it.icon;
                const rowCls = "flex min-h-[52px] w-full cursor-pointer items-center gap-3.5 rounded-md px-3 text-left text-[16px] font-medium text-foreground active:bg-surface-2";
                const content = (
                  <>
                    {Icon ? <Icon className="size-5 shrink-0 text-accent-icon" /> : null}
                    <span className="min-w-0">
                      <span className="block">{it.label}</span>
                      {it.hint ? <span className="block text-[14px] font-normal text-muted-foreground">{it.hint}</span> : null}
                    </span>
                  </>
                );
                return it.htmlFor ? (
                  <label key={it.label} role="menuitem" htmlFor={it.htmlFor} className={rowCls} onClick={() => setTimeout(() => setOpen(false), 0)}>
                    {content}
                  </label>
                ) : (
                  <button
                    key={it.label}
                    type="button"
                    role="menuitem"
                    className={rowCls}
                    onClick={() => {
                      setOpen(false);
                      // Let the sheet close first so anything this opens (a form, another sheet) isn't covered.
                      setTimeout(() => it.onSelect?.(), 120);
                    }}
                  >
                    {content}
                  </button>
                );
              })}
            </div>
            <div className="px-4 pt-2">
              <button type="button" onClick={() => setOpen(false)} className="flex h-12 w-full items-center justify-center rounded-md bg-surface-3 text-[16px] font-medium text-foreground">
                Cancel
              </button>
            </div>
          </SheetContent>
        </Sheet>
      ) : open ? (
        <div
          ref={list}
          id={id}
          role="menu"
          aria-label={label}
          className={cn(
            "absolute top-[calc(100%+6px)] z-40 w-64 overflow-hidden rounded-lg bg-card py-1 shadow-[0_12px_32px_-12px_rgb(32_33_36/0.24)] ring-1 ring-line",
            align === "end" ? "right-0" : "left-0",
          )}
        >
          {items.map((it, idx) => {
            const Icon = it.icon;
            const divider = it.destructive && idx > 0 ? <div role="separator" className="my-1 h-px bg-line" /> : null;
            const content = (
              <>
                {Icon ? <Icon className={cn("size-4 shrink-0", it.destructive ? "text-danger-fg" : "text-subtle")} /> : null}
                <span className="min-w-0">
                  <span className="block">{it.label}</span>
                  {it.hint ? <span className="block text-[14px] font-normal text-muted-foreground">{it.hint}</span> : null}
                </span>
              </>
            );
            return it.htmlFor ? (
              <label
                key={it.label}
                role="menuitem"
                tabIndex={-1}
                htmlFor={it.htmlFor}
                className={itemCls}
                onClick={() => setTimeout(() => setOpen(false), 0)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    document.getElementById(it.htmlFor!)?.click();
                    setOpen(false);
                  }
                }}
              >
                {content}
              </label>
            ) : (
              <React.Fragment key={it.label}>
                {divider}
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className={cn(itemCls, it.destructive && "text-danger-fg")}
                  onClick={() => {
                    setOpen(false);
                    it.onSelect?.();
                  }}
                >
                  {content}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
