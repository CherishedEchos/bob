"use client";

/**
 * Pieces shared by the Calendar views: the booking block, leave block, the
 * move/reassign flow (with the clash check before anything is saved), the
 * date picker and the view switch.
 */
import * as React from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CalendarClock, CalendarDays, CalendarOff, ChevronLeft, ChevronRight, Mic, Recycle, Square, SquareCheck, Truck } from "lucide-react";
import { LOGISTICS_LABEL, LOGISTICS_SHORT } from "@/lib/logistics";
import { useRouter } from "next/navigation";
import { useUI } from "@/lib/store/ui";
import { useBob } from "@/lib/bob/provider";
import { ABSENCE_LABEL, PART_LABEL } from "@/lib/leave";
import { useStore } from "@/lib/store/store";
import { addDays, daysBetween, formatDayShort, formatTimeRange, weekStart } from "@/lib/dates";
import { bookingDays, bookingLabel } from "@/lib/schedule";
import { jobTown, monthWeeks, siteName, type DiaryView, type PlannedProject } from "@/lib/diary";
import type { Absence, Booking, Job, Person } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PeopleStack, jobTone } from "@/components/common/people";
import { Sheet, DialogContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";

export const firstName = (n?: string) => (n ?? "").split(" ")[0] || "Someone";
export const dow = (d: string, style: "short" | "narrow" | "long" = "short") => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: style });
export const dayNum = (d: string) => Number(d.slice(8));
/** Width of the fixed name column (people or projects) on the desktop Calendar. */
export const LABEL_W = 232;
const isWeekendDay = (d: string) => [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
/** Column shading shared by every row: today first, then weekends. */
export const dayShade = (d: string, today: string) => (d === today ? "bg-copper-500/[0.05]" : isWeekendDay(d) ? "bg-surface-2" : "");
/**
 * Day columns. Week: weekdays get the room, weekends are a little narrower.
 * Month: every day the same readable width (scrolls sideways), or squeezed
 * to fit the screen when "Fit month" is on. Every row uses the same template,
 * so header, projects and people always line up.
 */
const COL = { weekday: 124, weekend: 84, month: 80 };
export const dayCols = (days: string[], month: boolean, fit = false) =>
  fit ? `repeat(${days.length}, minmax(0, 1fr))` : month ? `repeat(${days.length}, minmax(${COL.month}px, 1fr))` : days.map((d) => (isWeekendDay(d) ? `minmax(${COL.weekend}px, 0.68fr)` : `minmax(${COL.weekday}px, 1fr)`)).join(" ");
/** The narrowest the day columns may get before the Calendar scrolls sideways. */
export const dayColsMinWidth = (days: string[], month: boolean, fit = false) =>
  fit ? 0 : month ? days.length * COL.month : days.reduce((w, d) => w + (isWeekendDay(d) ? COL.weekend : COL.weekday), 0);

/**
 * How a project is named on the Calendar: where it is first (so two "Bathrooms"
 * jobs can be told apart at a glance), then what it is. Falls back to the
 * project name when no town or address is known.
 */
export function projectHeading(job?: Pick<Job, "title" | "location" | "siteAddress" | "locationId">, locations?: { id: string; name: string }[]): { primary: string; secondary?: string } {
  if (!job) return { primary: "Project" };
  // The saved location's name leads ("Oak Road"), falling back to the town.
  const town = siteName(job, locations);
  return town && town.toLowerCase() !== job.title.toLowerCase() && town !== "Not set" ? { primary: town, secondary: job.title } : { primary: job.title };
}

/* --------------------------------- Blocks --------------------------------- */

/** Standalone calendar entries (no project): a calm neutral, so project colours stay meaningful. */
const ENTRY_TONE = { card: "bg-[#f3f1ee] ring-[#e2ddd5] hover:ring-[#cfc7bb]", bar: "bg-[#8a8178]", text: "text-[#4a443e]", dot: "bg-[#8a8178]" } as const;

export function BookingBlock({
  booking: b,
  job,
  people,
  compact,
  dense,
  conflict,
  continuesBefore,
  continuesAfter,
  draggable,
  dimmed,
  onOpen,
  onDragStart,
  onDragEnd,
  className,
}: {
  booking: Booking;
  job?: Job;
  people: Map<string, Person>;
  /** Team view: one person per row, so no avatars. */
  compact?: boolean;
  /** Month columns are narrower: one or two lines instead of three. */
  dense?: boolean;
  conflict?: string;
  continuesBefore?: boolean;
  continuesAfter?: boolean;
  draggable?: boolean;
  dimmed?: boolean;
  onOpen: () => void;
  onDragStart?: (e: React.DragEvent<HTMLButtonElement>) => void;
  onDragEnd?: () => void;
  className?: string;
}) {
  const { data } = useStore();
  const task = b.taskId ? data.tasks.find((t) => t.id === b.taskId) : undefined;
  const taskDone = !!task?.done;
  const who = b.personIds.map((id) => people.get(id)).filter(Boolean) as Person[];
  // Calendar entries keep their linked project's colour, or a neutral one when standalone; the title is written on the block.
  const entry = !!b.title;
  const tone = entry && !job ? ENTRY_TONE : jobTone(b.jobId);
  const town = jobTown(job);
  const days = bookingDays(b);
  const time = formatTimeRange(b.startTime, b.endTime);
  const label = bookingLabel(b, job);
  // Delivery / waste collection: same project colour (bar, text), but on a white card with its own icon,
  // so it reads as "for this project" yet is never mistaken for the installation itself.
  const logistics = b.kind;
  const LogIcon = logistics === "waste" ? Recycle : Truck;
  const projHeading = projectHeading(job, data.locations);
  const heading = entry
    ? { primary: label, secondary: job ? projHeading.primary : undefined }
    : logistics
      ? { primary: `${LOGISTICS_SHORT[logistics]} · ${projHeading.primary}`, secondary: projHeading.secondary ?? job?.customerName }
      : projHeading;
  const [tip, setTip] = React.useState<{ x: number; y: number; above: boolean } | null>(null);
  // "Unassigned" is a project allocation with nobody on it; an entry with nobody is for everyone.
  const unassigned = !who.length && !entry;
  return (
    <button
      type="button"
      onClick={onOpen}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      data-task={b.taskId ? (taskDone ? "done" : "open") : undefined}
      data-logistics={logistics}
      aria-label={`${logistics ? `${LOGISTICS_LABEL[logistics]}: ` : ""}${b.taskId ? `Task${taskDone ? " (done)" : ""}: ${label}${job ? `, ${job.title}` : ""}` : entry ? `Calendar entry: ${label}${job ? `, ${job.title}` : ""}` : `${job?.title ?? "Job"}, ${job?.customerName ?? ""}, ${town}`}, ${time}${days.length > 1 ? `, ${formatDayShort(days[0])} to ${formatDayShort(days.at(-1)!)}` : ""}, ${unassigned ? "nobody assigned" : who.length ? who.map((p) => p.name).join(", ") : "everyone"}${conflict ? `. Clash: ${conflict}` : ""}`}
      onMouseEnter={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const above = r.bottom + 170 > window.innerHeight;
        setTip({ x: Math.max(8, Math.min(r.left, window.innerWidth - 300)), y: above ? r.top - 6 : r.bottom + 6, above });
      }}
      onMouseLeave={() => setTip(null)}
      onFocus={() => setTip(null)}
      className={cn(
        "@container group relative flex h-full w-full min-w-0 flex-col justify-center overflow-hidden rounded-[5px] text-left ring-1 ring-inset transition-[box-shadow,opacity] duration-100 hover:shadow-[0_1px_2px_rgb(17_17_17/0.06),0_2px_6px_-2px_rgb(17_17_17/0.08)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-copper-500",
        unassigned ? "bg-[#fffaf0] ring-[#ecd29c] [background-image:repeating-linear-gradient(135deg,transparent_0_7px,rgb(209_138_28/0.07)_7px_14px)]" : logistics ? "bg-card ring-line-strong hover:ring-foreground/25" : tone.card,
        conflict && "ring-2 ring-destructive/70",
        continuesBefore && "rounded-l-none",
        continuesAfter && "rounded-r-none",
        compact ? (dense ? "py-[5px] pl-2.5 pr-1.5 @max-[60px]:pl-2" : "py-[6px] pl-3 pr-2 @max-[72px]:pl-2") : "px-3 py-2.5",
        draggable && "cursor-grab active:cursor-grabbing",
        dimmed && "opacity-40",
        className,
      )}
    >
      {continuesBefore ? null : <span aria-hidden className={cn("absolute inset-y-0 left-0 w-[3px]", unassigned ? "bg-[#d18a1c]" : tone.bar)} />}
      <span className="flex min-w-0 items-center gap-1">
        {b.taskId ? (
          taskDone ? <SquareCheck aria-hidden className="size-3 shrink-0 text-good-fg" /> : <Square aria-hidden className={cn("size-3 shrink-0", tone.text)} />
        ) : entry ? (
          <CalendarClock aria-hidden className={cn("size-3 shrink-0", tone.text)} />
        ) : logistics ? (
          <LogIcon aria-hidden className={cn("shrink-0", compact ? "size-3" : "size-3.5", unassigned ? "text-[#8a5c0a]" : tone.text)} />
        ) : null}
        <span className={cn("min-w-0 flex-1 truncate font-semibold leading-[1.25] tracking-[-0.005em] @max-[40px]:sr-only", compact ? "text-[12.5px]" : "text-[14px]", unassigned ? "text-[#6e4a0c]" : tone.text, taskDone && "font-normal line-through opacity-70")}>{heading.primary}</span>
        {b.taskId && !compact ? <span className="shrink-0 rounded bg-white/70 px-1 text-[11px] font-semibold uppercase tracking-wide text-foreground/60 @max-[110px]:hidden">Task</span> : null}
        {conflict ? <AlertTriangle aria-hidden className="size-3 shrink-0 text-destructive" /> : null}
      </span>
      {heading.secondary && !dense ? <span className={cn("leading-[1.3] @max-[56px]:hidden", unassigned && compact ? "line-clamp-2 break-words" : "truncate", compact ? "text-[12px]" : "text-[13px]", unassigned ? "text-[#6e4a0c]/80" : cn(tone.text, "opacity-80"))}>{heading.secondary}</span> : null}
      {compact ? (
        b.startTime ? (
          <span className={cn("tabular truncate text-[11.5px] leading-[1.3] @max-[64px]:hidden", unassigned ? "text-[#6e4a0c]/75" : cn(tone.text, "opacity-70"), dense && "@max-[96px]:hidden")}>
            {time}
          </span>
        ) : null
      ) : (
        <span className="mt-1.5 flex min-w-0 items-center gap-1.5">
          {unassigned ? (
            <span className="min-w-0 truncate text-[12.5px] font-semibold text-[#8a5c0a]">Unassigned</span>
          ) : (
            <>
              <PeopleStack people={who} size={20} max={3} />
              <span className="min-w-0 truncate text-[12.5px] text-foreground/75 @max-[160px]:hidden">{who.map((p) => firstName(p.name)).join(", ")}</span>
            </>
          )}
          <span className="tabular ml-auto shrink-0 pl-1 text-[12.5px] font-semibold text-foreground/70 @max-[130px]:hidden">{time}</span>
        </span>
      )}
      {tip && typeof document !== "undefined" ? createPortal(
        <span role="tooltip" className="pointer-events-none fixed z-[60] w-[288px] rounded-lg bg-popover px-3 py-2.5 text-left text-[13.5px] leading-snug text-foreground shadow-[var(--shadow-lg)] ring-1 ring-line-strong" style={{ left: tip.x, top: tip.y, transform: tip.above ? "translateY(-100%)" : undefined }}>
          <span className="block font-semibold text-heading">{b.taskId ? `Task${taskDone ? " (done)" : ""}: ${label}` : entry ? label : logistics ? `${LOGISTICS_LABEL[logistics]} · ${job?.title ?? "Project"}` : job?.title ?? "Project"}</span>
          {job ? <span className="block text-muted-foreground">{[job.customerName, siteName(job, data.locations), job.siteAddress && job.siteAddress !== siteName(job, data.locations) ? job.siteAddress : ""].filter(Boolean).join(" · ")}</span> : null}
          <span className="mt-1 block tabular">
            {days.length > 1 ? `${formatDayShort(days[0])} – ${formatDayShort(days.at(-1)!)} · ` : `${formatDayShort(b.date)} · `}
            {time}
          </span>
          <span className="block">{unassigned ? "Unassigned" : who.length ? who.map((p) => p.name).join(", ") : "Everyone"}</span>
          {conflict ? <span className="mt-1 block font-semibold text-danger-fg">Clash: {conflict}</span> : null}
          {b.notes ? <span className="mt-1 block text-muted-foreground">{b.notes}</span> : null}
        </span>,
        document.body,
      ) : null}
    </button>
  );
}

export function absenceText(a: Absence, people: Map<string, Person>, withName = true) {
  const name = people.get(a.personId)?.name;
  const kind = a.kind === "unavailable" ? "Unavailable" : ABSENCE_LABEL[a.kind];
  return `${withName ? `${firstName(name)} · ` : ""}${kind}${a.part ? ` (${PART_LABEL[a.part].toLowerCase()})` : ""}${a.status === "pending" ? " — pending" : ""}`;
}

/** Holiday / unavailable: violet, hatched; pending requests dashed. */
export function LeaveBlock({ absence: a, people, withName = true, className, continuesBefore, continuesAfter }: { absence: Absence; people: Map<string, Person>; withName?: boolean; className?: string; continuesBefore?: boolean; continuesAfter?: boolean }) {
  const pending = a.status === "pending";
  return (
    <div
      title={`${people.get(a.personId)?.name ?? "Someone"}: ${absenceText(a, people, false)}`}
      className={cn(
        "flex h-full min-h-7 min-w-0 items-center gap-1.5 rounded-[5px] px-2 text-[12.5px] font-medium",
        pending ? "border border-dashed border-violet-300 bg-card text-violet-700" : "bg-[#f3f0fa] text-[#4f3a8c] ring-1 ring-inset ring-[#e0d9f3] [background-image:repeating-linear-gradient(135deg,transparent_0_6px,rgb(110_86_190/0.06)_6px_12px)]",
        continuesBefore && "rounded-l-none",
        continuesAfter && "rounded-r-none",
        className,
      )}
    >
      <CalendarOff aria-hidden className="size-3 shrink-0" />
      <span className="truncate">{absenceText(a, people, withName)}</span>
    </div>
  );
}

/* ------------------------- Move / reassign with clash check ------------------------- */

type Clash = { kind?: "booking" | "absence"; personName: string; jobTitle: string; when: string };
type Pending = { input: Record<string, unknown>; clashes: Clash[]; done: string };

/**
 * Moves and reassignments go through the same save as the booking form. If the
 * server finds a clash, nothing is saved: the planner sees who clashes and
 * chooses to go ahead or leave it.
 */
export function useBookingMover() {
  const { data, actions } = useStore();
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [busy, setBusy] = React.useState(false);

  const save = async (input: Record<string, unknown>, done: string, confirm = false) => {
    setBusy(true);
    const res = await actions.run("saveBooking", { input: { ...input, confirmOverlap: confirm } });
    setBusy(false);
    if (res.ok) {
      setPending(null);
      toast(done);
      return true;
    }
    if (res.clashes?.length) {
      setPending({ input, clashes: res.clashes, done });
      return false;
    }
    toast(res.errors._ || res.errors.date || "Couldn't change it — nothing was changed", "error");
    return false;
  };

  /** Shift a booking by whole days and/or swap one person for another (or add/remove). */
  const move = (bookingId: string, opts: { shift?: number; from?: string | null; to?: string | null }) => {
    const b = data.bookings.find((x) => x.id === bookingId);
    if (!b) return;
    const shift = opts.shift ?? 0;
    let personIds = b.personIds;
    const name = (id: string) => firstName(data.people.find((p) => p.id === id)?.name);
    let what = "";
    if (opts.to !== undefined && opts.to !== opts.from) {
      if (opts.to === null) {
        personIds = personIds.filter((p) => p !== opts.from);
        what = `${name(opts.from!)} taken off`;
      } else if (opts.from) {
        personIds = Array.from(new Set(personIds.map((p) => (p === opts.from ? opts.to! : p))));
        what = `${name(opts.to)} instead of ${name(opts.from)}`;
      } else {
        personIds = Array.from(new Set([...personIds, opts.to]));
        what = `${name(opts.to)} assigned`;
      }
    }
    if (!shift && personIds === b.personIds) return;
    const job = data.jobs.find((j) => j.id === b.jobId);
    const date = addDays(b.date, shift);
    const done = [b.title ?? job?.title ?? "Booking", shift ? `moved to ${formatDayShort(date)}` : "", what].filter(Boolean).join(" — ");
    void save(
      { id: b.id, jobId: b.jobId, ...(b.title ? { title: b.title } : {}), date, endDate: b.endDate ? addDays(b.endDate, shift) : "", allDay: !b.startTime, startTime: b.startTime ?? "", endTime: b.endTime ?? "", personIds, notes: b.notes ?? "" },
      done,
    );
  };

  const dialog = (
    <Sheet open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
      {pending ? (
        <DialogContent title="That would double-book someone" description="Nothing has been changed yet.">
          <ul className="space-y-2">
            {pending.clashes.map((c, i) => (
              <li key={i} className="flex gap-2.5 rounded-lg bg-destructive/[0.06] px-3 py-2.5 text-[14px] ring-1 ring-destructive/20">
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
                <span>
                  <strong className="font-semibold">{c.personName}</strong> {c.kind === "absence" ? `is on ${c.jobTitle}` : `is already on ${c.jobTitle}`} <span className="text-subtle">({c.when})</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setPending(null)}>
              Leave it as it was
            </Button>
            <Button disabled={busy} onClick={() => void save(pending.input, `${pending.done} (overlap confirmed)`, true)}>
              Book anyway
            </Button>
          </div>
        </DialogContent>
      ) : null}
    </Sheet>
  );
  return { move, dialog };
}

/** Which day of a multi-day block the pointer grabbed (so the drop keeps that day under the pointer). */
export function grabbedDay(e: React.DragEvent<HTMLElement>, startDay: string, span: number) {
  const r = e.currentTarget.getBoundingClientRect();
  const idx = Math.min(span - 1, Math.max(0, Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * span)));
  return addDays(startDay, idx);
}

export const shiftBetween = (from: string, to: string) => daysBetween(from, to);

/* -------------------------------- View switch -------------------------------- */

/** A compact segmented control (Calendar period and display). */
export function Segmented<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex h-[50px] items-center gap-0.5 rounded-md bg-surface-3 p-[3px] lg:h-9", className)}>
      {options.map((v) => (
        <button
          key={v.value}
          type="button"
          role="radio"
          aria-checked={value === v.value}
          onClick={() => onChange(v.value)}
          className={cn(
            "h-full flex-1 rounded-[3px] px-3 text-[14.5px] font-medium transition-colors lg:text-[13.5px]",
            value === v.value ? "bg-card text-heading shadow-[0_0_0_1px_rgb(37_38_34/0.08)]" : "text-muted-foreground hover:text-heading",
          )}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

/* -------------------------------- Date picker -------------------------------- */

const monthTitle = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

/** A proper month-grid date picker in a popover; picks a day (the Calendar shows its week or month). */
export function DatePicker({ value, today, label, mode, onPick }: { value: string; today: string; label: string; mode: DiaryView; onPick: (d: string) => void }) {
  const [open, setOpen] = React.useState(false);
  const [cursor, setCursor] = React.useState(value);
  const root = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => setCursor(value), [value, open]);
  React.useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const shiftMonth = (n: number) => {
    const d = new Date(`${cursor.slice(0, 7)}-01T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + n);
    setCursor(d.toISOString().slice(0, 10));
  };
  const weeks = monthWeeks(cursor);
  const selWeek = weekStart(value);
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="flex h-11 min-w-0 items-center gap-1.5 rounded-md px-2 text-[15.5px] font-semibold tracking-[-0.012em] text-heading transition-colors hover:bg-surface-3 lg:h-9 lg:px-2.5 lg:text-[15px]"
      >
        <CalendarDays aria-hidden className="hidden size-4 shrink-0 text-subtle sm:block" />
        <span className="tabular whitespace-nowrap" aria-live="polite">
          {label}
        </span>
      </button>
      {open ? (
        <div role="dialog" aria-label="Choose a date" className="absolute left-0 top-full z-40 mt-1.5 w-[296px] rounded-lg border border-line-strong bg-popover p-3 shadow-[var(--shadow-lg)]">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-surface-3">
              <ChevronLeft className="size-4" />
            </button>
            <span className="text-[14px] font-semibold text-heading">{monthTitle(cursor)}</span>
            <button type="button" aria-label="Next month" onClick={() => shiftMonth(1)} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-surface-3">
              <ChevronRight className="size-4" />
            </button>
          </div>
          <div className="grid grid-cols-7 text-center text-[11.5px] font-medium text-subtle">
            {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
              <span key={i} className="py-1">
                {d}
              </span>
            ))}
          </div>
          {weeks.map((w) => {
            const inSel = mode !== "month" && w[0] === selWeek;
            return (
              <div key={w[0]} className={cn("grid grid-cols-7 rounded-md", inSel && "bg-copper-500/10")}>
                {w.map((d) => {
                  const other = d.slice(0, 7) !== cursor.slice(0, 7);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        onPick(d);
                        setOpen(false);
                      }}
                      aria-label={new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                      aria-current={d === today ? "date" : undefined}
                      className={cn(
                        "tabular m-0.5 grid h-8 place-items-center rounded-md text-[13px] transition-colors hover:bg-surface-3",
                        other ? "text-subtle/60" : "text-foreground",
                        d === today && "font-semibold text-copper-600",
                        d === value && "bg-copper-500 font-semibold text-charcoal hover:bg-[#ee8f45]",
                      )}
                    >
                      {dayNum(d)}
                    </button>
                  );
                })}
              </div>
            );
          })}
          <div className="mt-2 flex justify-between border-t border-line pt-2">
            <button type="button" onClick={() => { onPick(today); setOpen(false); }} className="h-8 rounded-md px-2 text-[13px] font-medium text-accent-fg hover:bg-copper-500/10">
              Today
            </button>
            <button type="button" onClick={() => { onPick(addDays(today, 7)); setOpen(false); }} className="h-8 rounded-md px-2 text-[13px] font-medium text-muted-foreground hover:bg-surface-3">
              Next week
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A scheduled live project with nobody allocated, in the Team view's Unassigned row:
 * across its planned dates, in the project's colour (dashed, as a plan — not a
 * booking), clearly labelled Unassigned. Admins open Allocate Resource for it.
 */
export function UnassignedProjectBlock({
  project: p,
  dense,
  continuesBefore,
  continuesAfter,
  manage,
  onOpen,
}: {
  project: PlannedProject;
  dense?: boolean;
  continuesBefore?: boolean;
  continuesAfter?: boolean;
  manage: boolean;
  onOpen: () => void;
}) {
  const { data } = useStore();
  const tone = jobTone(p.job.id);
  const head = projectHeading(p.job, data.locations);
  const span = (a: string, b: string) => (a === b ? formatDayShort(a) : `${formatDayShort(a)} – ${formatDayShort(b)}`);
  const whole = !p.planned || (p.planned.start === p.start && p.planned.end === p.end);
  const label = `${p.job.title}, ${p.job.customerName}${head.primary ? `, ${head.primary}` : ""}. ${whole ? `Planned ${span(p.start, p.end)}. Unassigned — nobody allocated yet.` : `Unassigned ${span(p.start, p.end)} (project planned ${span(p.planned!.start, p.planned!.end)}).`}${manage ? " Edit team." : ""}`;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={label}
      aria-label={label}
      data-unassigned-project={p.job.id}
      className={cn(
        "@container relative flex h-full w-full min-w-0 flex-col justify-center overflow-hidden rounded-[5px] border border-dashed pl-3 pr-2 text-left transition-shadow hover:shadow-[0_1px_2px_rgb(17_17_17/0.06),0_2px_6px_-2px_rgb(17_17_17/0.08)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-copper-500",
        dense ? "py-1" : "py-1.5",
        tone.card,
        continuesBefore && "rounded-l-none border-l-0",
        continuesAfter && "rounded-r-none border-r-0",
      )}
      style={{ borderColor: "rgb(0 0 0 / 0.18)" }}
    >
      {continuesBefore ? null : <span aria-hidden className={cn("absolute inset-y-0 left-0 w-[3px]", tone.bar)} />}
      <span className="flex min-w-0 items-center gap-1.5">
        <span className={cn("min-w-0 flex-1 truncate font-semibold leading-[1.25] @max-[40px]:sr-only", dense ? "text-[12px]" : "text-[12.5px]", tone.text)}>{head.primary}</span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-white/90 px-1.5 py-px text-[11px] font-semibold text-warn-fg ring-1 ring-warning/40 @max-[110px]:px-1">
          <AlertTriangle className="size-3" aria-hidden />
          <span className="@max-[110px]:sr-only">Unassigned</span>
        </span>
      </span>
      {dense ? null : <span className={cn("block truncate text-[12px] leading-[1.3] opacity-80 @max-[60px]:sr-only", tone.text)}>{head.secondary ?? p.job.title}</span>}
    </button>
  );
}

export function useJobsAndPeople() {
  const { data } = useStore();
  const jobs = React.useMemo(() => new Map(data.jobs.map((j) => [j.id, j])), [data.jobs]);
  const people = React.useMemo(() => new Map(data.people.map((p) => [p.id, p])), [data.people]);
  return { jobs, people };
}

export { PeopleStack };

/* ------------------------------ Ask Bob from the Calendar ------------------------------ */

const DIARY_PROMPTS = ["Who's free next Wednesday?", "Have I double-booked anyone this week?", "Where is everyone working tomorrow?"];

/**
 * A slim assistant bar: Bob's microphone, a box to type in, and a few ideas
 * shown only once you start (not permanently). Typing and pressing Enter asks
 * Bob there and then; the mic opens Bob to talk. Changes still come back as
 * previews to approve, with the usual clash checks.
 */
export function AskBobDiaryBar({ compact, inline }: { compact?: boolean; /** Desktop: sits in the Calendar header, same height as the controls. */ inline?: boolean }) {
  const ui = useUI();
  const bob = useBob();
  const router = useRouter();
  const [text, setText] = React.useState("");
  const [focused, setFocused] = React.useState(false);
  const ask = (t: string) => {
    const q = t.trim();
    if (!q) return;
    ui.setAssistantOpen(true);
    void bob.send(q, "text");
    setText("");
  };
  const talk = () => {
    if (compact) router.push("/assistant?listen=1");
    else ui.setAssistantOpen(true);
  };
  return (
    <section aria-label="Ask Bob about the calendar" className="relative">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
        className={cn(
          "flex items-center gap-1 bg-card ring-1 transition-shadow focus-within:ring-copper-500/50",
          inline ? "h-9 rounded-md pl-[3px] pr-1 ring-inset ring-line-strong hover:ring-copper-500/40" : "h-[52px] rounded-md pl-1 pr-1.5 ring-inset ring-line-strong lg:h-11",
        )}
      >
        <button type="button" onClick={talk} aria-label="Talk to Bob" className={cn("grid shrink-0 place-items-center bg-copper-500 text-charcoal transition hover:bg-[#ee8f45]", inline ? "size-[30px] rounded-[3px]" : "size-11 rounded-[4px] lg:size-9")}>
          <Mic className={inline ? "size-4" : "size-[18px]"} strokeWidth={2.2} aria-hidden />
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          placeholder="Ask Bob about your calendar…"
          aria-label="Ask Bob about your calendar"
          className={cn("h-full min-w-0 flex-1 bg-transparent px-2 text-foreground outline-none placeholder:text-subtle", inline ? "text-[14px]" : "text-[15px]")}
        />
        {text.trim() ? (
          <button type="submit" className={cn("shrink-0 bg-copper-500 px-3 text-[13.5px] font-medium text-charcoal hover:bg-[#ee8f45]", inline ? "h-7 rounded-[3px]" : "h-8 rounded-[4px]")}>
            Ask
          </button>
        ) : null}
      </form>
      {focused && !text ? (
        <div className="absolute left-0 right-0 top-full z-30 mt-1.5 flex flex-wrap gap-1.5 rounded-lg bg-popover p-2 shadow-[var(--shadow-lg)] ring-1 ring-line">
          {DIARY_PROMPTS.map((t) => (
            <button key={t} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => ask(t)} className="h-8 rounded-md bg-surface-2 px-2.5 text-[13.5px] font-medium text-foreground ring-1 ring-inset ring-line hover:ring-copper-500/40">
              {t}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
