"use client";

/* eslint-disable @next/next/no-img-element -- private thumbnails from our own API */

/**
 * The project Overview — the same for every Bob business; optional features (delivery and collection)
 * appear only where the workspace has them switched on. It answers, at a glance: when it starts and
 * finishes, what it's worth, what's been paid, who's on it, how it's going, and whether anything needs you.
 *
 *  - Schedule (charcoal, the centrepiece): start and planned finish, scheduled working days (or weeks, on
 *    longer projects) with today in orange, "Day 4 of 5" / "Week 6 of 13", a countdown, and the
 *    team-confirmed progress with its Update action.
 *  - Commercial (Admin only, finance.read): contract value, received, remaining, with the payment bar.
 *  - Team: names only, today's team first; scales from two people to twenty.
 *  - Needs attention: only what needs action, one action each.
 *  - Latest from site: the most recent update, with its photo.
 *
 * Read from existing records only. Progress is what the team confirmed in a project update (never inferred
 * from dates); the timeline shows scheduled time, never completion. Figures come from commercialPosition.
 *
 * Spacing: a 4px grid; cards are 12px radius with a hairline ring and 20px padding; 16px between cards.
 * Motion: 150ms ease-out, none when the person prefers reduced motion.
 */
import * as React from "react";
import { Camera, Check, ChevronDown, Pencil, Plus } from "lucide-react";
import type { Booking, Job, JobFile, JobUpdate } from "@/lib/types";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { canAllocateTo } from "@/lib/derive";
import { cn, firstName, gbp, todayKey } from "@/lib/utils";
import { formatDayShort, formatTimeRange, relativeDay, relativeDayInline } from "@/lib/dates";
import { compactDays, projectDays, projectTeam } from "@/lib/project-team";
import { attentionItems, scheduleFacts, type AttentionItem } from "@/lib/project-overview";
import { logisticsBlockedReason, logisticsEnabled, logisticsFor } from "@/lib/logistics";
import { commercialPosition } from "@/lib/job-financials";
import { currentProgress, PROGRESS_DOT, PROGRESS_LABEL } from "@/lib/project-progress";
import { projectSchedule } from "@/lib/extensions";
import { fileUrl } from "@/lib/files/upload";
import { byEntryDateDesc, entryDateOf } from "@/lib/diary-date";
import { AddUpdateDialog } from "@/components/updates/add-update";
import { EditLogisticsDialog } from "./logistics";
import { CallButton, CARD, EASE, FOCUS, FOCUS_DARK, GoLink, RowAction, SectionHead } from "./project-ui";
import { type ProjectSection } from "./project-page";

const LIVE = (j: Pick<Job, "status">) => !["completed", "lost", "quoted"].includes(j.status);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/* --------------------------------- system --------------------------------- */

/* -------------------------------- Schedule -------------------------------- */

type Seg = "past" | "today" | "future";

const addDays = (key: string, n: number) => new Date(Date.parse(key) + n * 864e5).toISOString().slice(0, 10);

/**
 * Scheduled working days (or weeks, for longer projects) and where today sits. Time, never work done.
 * Each segment carries the dates it stands for: one working day, or a week's first to last scheduled working
 * day (Saturdays / weekends only where the project works them).
 */
function timeline(j: Job, today: string): { segs: Seg[]; spans: [string, string][]; unit: "day" | "week"; index?: number; total: number } | null {
  if (!j.startDate) return null;
  const end = j.endDate && j.endDate >= j.startDate ? j.endDate : j.startDate;
  const days = projectDays(j);
  if (days.length <= 15) {
    const i = days.indexOf(today);
    return { unit: "day", total: days.length, index: i >= 0 ? i + 1 : undefined, spans: days.map((d) => [d, d]), segs: days.map((d) => (d === today ? "today" : d < today ? "past" : "future")) };
  }
  const weeks = Math.floor(dayDiff(j.startDate, end) / 7) + 1;
  const inside = today >= j.startDate && today <= end;
  const w = inside ? Math.floor(dayDiff(j.startDate, today) / 7) + 1 : undefined;
  const cur = today < j.startDate ? 0 : today > end ? weeks + 1 : (w ?? 0);
  const spans = Array.from({ length: weeks }, (_, k): [string, string] => {
    const from = addDays(j.startDate!, k * 7);
    const to = addDays(j.startDate!, k * 7 + 6) > end ? end : addDays(j.startDate!, k * 7 + 6);
    const worked = days.filter((d) => d >= from && d <= to);
    return worked.length ? [worked[0], worked[worked.length - 1]] : [from, to];
  });
  return { unit: "week", total: weeks, index: w, spans, segs: Array.from({ length: weeks }, (_, k) => (k + 1 === cur ? "today" : k + 1 < cur ? "past" : "future")) };
}

/**
 * The scheduled timeline strip. Hover (mouse), tap (touch) or focus a segment to see the date it stands for;
 * arrow keys move along it, Escape closes. One quiet tooltip, no legend. Colours unchanged: elapsed light grey,
 * today / this week orange, upcoming dark grey.
 */
function ScheduledTimeline({ t, done, thisYear, label }: { t: NonNullable<ReturnType<typeof timeline>>; done: boolean; thisYear: string; label: string }) {
  const [active, setActive] = React.useState<number | null>(null);
  const [focusIdx, setFocusIdx] = React.useState(() => Math.max(0, t.segs.indexOf("today")));
  const wrap = React.useRef<HTMLDivElement>(null);
  const btns = React.useRef<(HTMLButtonElement | null)[]>([]);
  // How the current press started: a tap toggles its tooltip; focus from a press must not open-then-close it.
  const press = React.useRef<string | null>(null);
  // A tap elsewhere closes a tapped-open tooltip.
  React.useEffect(() => {
    if (active === null) return;
    const close = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setActive(null); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [active]);
  const day = (k: string) => `${formatDayShort(k)}${k.slice(0, 4) !== thisYear ? ` ${k.slice(0, 4)}` : ""}`;
  const describe = (i: number) => {
    const [a, b] = t.spans[i];
    const when = a === b ? day(a) : `${formatDayShort(a)} – ${day(b)}`;
    const now = !done && t.segs[i] === "today";
    const note = now ? (t.unit === "day" ? "Today" : "This week") : `Scheduled ${t.unit} ${i + 1} of ${t.total}`;
    return { when, note, now };
  };
  const move = (i: number) => {
    const n = Math.min(t.segs.length - 1, Math.max(0, i));
    setFocusIdx(n);
    setActive(n);
    btns.current[n]?.focus();
  };
  const tip = active !== null ? describe(active) : null;
  const pos = active !== null ? (active + 0.5) / t.segs.length : 0;
  return (
    <div className="mt-4" ref={wrap}>
      <div className="mb-1.5 text-[11.5px] font-medium text-white/40" id="sched-timeline-label">Scheduled timeline</div>
      <div className="relative" role="group" aria-labelledby="sched-timeline-label" aria-describedby="sched-timeline-desc">
        <span id="sched-timeline-desc" className="sr-only">{label}. Scheduled time, not work completed.</span>
        {tip ? (
          <div
            role="tooltip"
            id="sched-timeline-tip"
            className={cn(
              "pointer-events-none absolute bottom-full z-10 mb-2 whitespace-nowrap rounded-md bg-[#0f1012] px-2.5 py-1.5 text-left shadow-[0_6px_20px_rgba(0,0,0,0.35)] ring-1 ring-white/10",
              pos < 0.2 ? "left-0" : pos > 0.8 ? "right-0" : "-translate-x-1/2",
            )}
            style={pos >= 0.2 && pos <= 0.8 ? { left: `${pos * 100}%` } : undefined}
          >
            <div className="text-[12.5px] font-semibold text-white tabular-nums">{tip.when}</div>
            <div className={cn("text-[11.5px]", tip.now ? "font-medium text-copper-300" : "text-white/55")}>{tip.note}</div>
          </div>
        ) : null}
        <div className="flex gap-[3px]">
          {t.segs.map((g, i) => {
            const d = describe(i);
            return (
              <button
                key={i}
                ref={(el) => { btns.current[i] = el; }}
                type="button"
                tabIndex={i === focusIdx ? 0 : -1}
                aria-label={`${d.when}, ${d.note}`}
                aria-describedby={active === i ? "sched-timeline-tip" : undefined}
                className="group -my-[7px] min-w-0 flex-1 cursor-default rounded-full py-[7px] focus-visible:outline-none"
                onPointerEnter={(e) => { if (e.pointerType === "mouse") setActive(i); }}
                onPointerLeave={(e) => { if (e.pointerType === "mouse") setActive(null); }}
                onPointerDown={(e) => { press.current = e.pointerType; }}
                onClick={() => {
                  const touch = press.current !== null && press.current !== "mouse";
                  press.current = null;
                  setFocusIdx(i);
                  setActive((a) => (touch && a === i ? null : i));
                }}
                onFocus={() => { setFocusIdx(i); if (press.current === null) setActive(i); }}
                onBlur={() => setActive((a) => (a === i ? null : a))}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); move(i + 1); }
                  else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); move(i - 1); }
                  else if (e.key === "Home") { e.preventDefault(); move(0); }
                  else if (e.key === "End") { e.preventDefault(); move(t.segs.length - 1); }
                  else if (e.key === "Escape") setActive(null);
                }}
              >
                <span
                  className={cn(
                    "block h-[5px] rounded-full transition-[filter,box-shadow] duration-150 group-hover:brightness-125 group-focus-visible:ring-2 group-focus-visible:ring-white/70 group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-charcoal motion-reduce:transition-none",
                    done ? "bg-white/45" : g === "today" ? "bg-copper-500" : g === "past" ? "bg-white/55" : "bg-white/[0.11]",
                    active === i && "brightness-125",
                  )}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SchedulePanel({ job: j, onSection, onEditDates, onUpdate, mayUpdate }: { job: Job; onSection: (s: ProjectSection) => void; onEditDates: () => void; onUpdate: () => void; mayUpdate: boolean }) {
  const { data, can } = useStore();
  const today = todayKey();
  const live = LIVE(j);
  const done = j.status === "completed";
  const s = projectSchedule(j, data.projectExtensions ?? []);
  const facts = scheduleFacts(j, today);
  const progress = currentProgress(data.updates, j.id);
  const end = j.endDate ?? j.startDate;
  const started = !!j.startDate && today >= j.startDate;
  const canDates = can("jobs.write");
  const t = timeline(j, today);
  const single = !!j.startDate && end === j.startDate;
  const thisYear = today.slice(0, 4);

  // Where we are and how long to go — never a percentage of work done.
  let position: string | null = null;
  let countdown: { text: string; late?: boolean } | null = null;
  if (facts && t) {
    if (done) countdown = j.completedOn ? { text: `Completed ${formatDayShort(j.completedOn)}` } : null;
    else if (facts.startsIn !== undefined) countdown = { text: facts.startsIn === 0 ? "Starts today" : facts.startsIn === 1 ? "Starts tomorrow" : facts.startsIn > 21 ? `Starts in ${Math.round(facts.startsIn / 7)} weeks` : `Starts in ${facts.startsIn} days` };
    else if (facts.pastBy !== undefined) countdown = { text: `${plural(facts.pastBy, "day")} past planned finish`, late: live };
    else if (end) {
      const n = dayDiff(today, end);
      countdown = { text: n === 0 ? "Finishes today" : n === 1 ? "Finishes tomorrow" : n > 21 ? `Finishes in ${Math.round(n / 7)} weeks` : `Finishes in ${n} days` };
    }
    if (live && facts.startsIn === undefined && facts.pastBy === undefined) {
      if (t.unit === "day" && t.index) position = `Day ${t.index} of ${t.total}`;
      else if (t.unit === "week" && t.index) position = `Week ${t.index} of ${t.total}`;
    }
    if (!position) position = t.unit === "day" ? plural(t.total, "working day") : plural(t.total, "week");
  }
  const workingWeek = j.weekendWork === "saturday" ? "Mon–Sat" : j.weekendWork === "weekend" ? "7 days a week" : null;

  const dateBlock = (label: string, key: string, sub?: string) => (
    <div className="min-w-0">
      <div className="text-[12px] font-medium text-white/50">
        {label}
        {key.slice(0, 4) !== thisYear ? <span className="text-white/35"> · {key.slice(0, 4)}</span> : null}
      </div>
      <div className="mt-1.5 whitespace-nowrap text-[23px] font-semibold leading-none tracking-[-0.03em] text-white tabular-nums @[38rem]:text-[28px]">{formatDayShort(key)}</div>
      {sub ? <div className="mt-1.5 text-[12px] text-white/45">{sub}</div> : null}
    </div>
  );

  const showProgress = live || done;
  return (
    <section
      className="@container relative min-w-0 overflow-hidden rounded-xl bg-charcoal bg-[linear-gradient(165deg,#2b2d31_0%,#212225_46%,#1b1c1f_100%)] p-4 text-white ring-1 ring-black/30 sm:p-5"
      aria-label="Project duration"
      data-testid="overview-schedule"
    >
      <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-[14px] font-semibold tracking-[-0.006em] text-white/90">Project duration</h2>
        <div className="flex items-center gap-0.5">
          {canDates && j.startDate ? (
            <button type="button" onClick={onEditDates} aria-label="Edit dates" title="Edit dates" className={cn("grid size-8 place-items-center rounded-md text-white/55 hover:bg-white/[0.08] hover:text-white active:scale-95 active:bg-white/[0.12]", EASE, FOCUS_DARK)}>
              <Pencil className="size-[15px]" aria-hidden />
            </button>
          ) : null}
          <GoLink dark onClick={() => onSection("schedule")}>
            <span className="sm:hidden">Team</span>
            <span className="hidden sm:inline">Team &amp; project dates</span>
          </GoLink>
        </div>
      </div>

      {j.startDate && t ? (
        <>
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="flex min-w-0 items-end gap-4 sm:gap-5" data-testid="overview-dates">
              {single ? (
                dateBlock("Scheduled", j.startDate)
              ) : (
                <>
                  {dateBlock("Start", j.startDate)}
                  <span aria-label="to" role="img" className="mb-3 h-px w-4 shrink-0 bg-white/25 @[38rem]:mb-3.5 @[38rem]:w-6" />
                  {dateBlock("Planned finish", end!, s.extended && s.originalEnd ? `Moved from ${formatDayShort(s.originalEnd)}` : undefined)}
                </>
              )}
            </div>
            <div className="@[30rem]:ml-auto @[30rem]:text-right" data-testid="overview-position">
              <div className="text-[15px] font-semibold tracking-[-0.01em] text-white tabular-nums">{position}</div>
              {countdown ? <div className={cn("mt-0.5 text-[13px]", countdown.late ? "font-medium text-copper-300" : "text-white/55")}>{countdown.text}</div> : null}
            </div>
          </div>

          {/* Scheduled time: elapsed segments light, future ones faint, today the only orange. */}
          <ScheduledTimeline t={t} done={done} thisYear={thisYear} label={`${position ?? ""}${countdown ? `, ${countdown.text.toLowerCase()}` : ""}`} />
          {workingWeek ? <div className="mt-2 text-[12px] text-white/45">Working {workingWeek}</div> : null}
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[23px] font-semibold leading-tight tracking-[-0.03em] text-white sm:text-[26px]">Dates not set</p>
            <p className="mt-1 text-[13px] text-white/55">Add the start and planned finish to plan the team.</p>
          </div>
          {canDates ? (
            <button type="button" onClick={onEditDates} className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3.5 text-[13.5px] font-semibold text-charcoal hover:bg-white/90 active:scale-[0.98]", EASE, FOCUS_DARK)}>
              <Plus className="size-4" aria-hidden /> Add dates
            </button>
          ) : null}
        </div>
      )}

      {showProgress ? (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-white/[0.05] px-3 py-2.5 ring-1 ring-inset ring-white/[0.06] sm:px-3.5" data-testid="overview-progress">
          <div className="min-w-0">
            {progress && live ? (
              <>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span aria-hidden className={cn("size-2 shrink-0 rounded-full", PROGRESS_DOT[progress.status])} />
                  <span className="text-[14px] font-semibold text-white">{PROGRESS_LABEL[progress.status]}</span>
                  <span className="text-[12.5px] text-white/45">
                    {firstName(progress.by)}, {relativeDayInline(progress.at.slice(0, 10), today)}
                  </span>
                </div>
                {progress.reason ? <p className="mt-1 pl-4 text-[13px] leading-snug text-white/70">{progress.reason}</p> : null}
              </>
            ) : done ? (
              <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-white">
                <Check className="size-4" aria-hidden /> Completed
              </span>
            ) : (
              <span className="text-[13.5px] text-white/55">{started ? "Progress not confirmed by the team" : "Not started"}</span>
            )}
          </div>
          {mayUpdate && live && started ? (
            <button type="button" onClick={onUpdate} className={cn("inline-flex h-8 shrink-0 items-center rounded-md bg-white/[0.1] px-3 text-[13px] font-semibold text-white hover:bg-white/[0.16] active:scale-[0.98] active:bg-white/[0.2]", EASE, FOCUS_DARK)}>
              Update
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------- Commercial ------------------------------- */

/** Figure sizes step down with the longest amount and the card's own width, so £1,250,000 never truncates. */
const FIGURE_SIZE = ["text-[20px] @[19rem]:text-[24px]", "text-[18px] @[24rem]:text-[24px]", "text-[16px] @[22rem]:text-[19px] @[30rem]:text-[24px]"];

function Figure({ label, value, testId, tone, size }: { label: React.ReactNode; value: React.ReactNode; testId?: string; tone?: "paid"; size: string }) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-subtle">{label}</div>
      <div className={cn("mt-1 truncate font-semibold leading-tight tracking-[-0.02em] tabular-nums", size, tone === "paid" ? "text-paid" : "text-heading")}>{value}</div>
    </div>
  );
}

function CommercialPanel({ job: j, onSection }: { job: Job; onSection: (s: ProjectSection) => void }) {
  const { data, org } = useStore();
  const c = commercialPosition(j, { ...data, finance: org.finance });
  const notRecorded = <span className="text-[15px] font-medium tracking-normal text-warn-fg">Not recorded</span>;
  const pct = c.contract && c.contract > 0 ? Math.min(100, (c.received / c.contract) * 100) : 0;
  const longest = Math.max(...[c.contract, c.received, c.remaining].map((v) => (v === null ? 0 : gbp(v).length)));
  const size = FIGURE_SIZE[longest <= 7 ? 0 : longest <= 8 ? 1 : 2];
  const vatNote = c.vat === "inc_vat" ? "Inc. VAT" : c.vat === "no_vat" ? "No VAT" : <span className="font-medium text-warn-fg">VAT unconfirmed</span>;
  return (
    <section className={CARD} aria-label="Commercial" data-testid="commercial-summary">
      <SectionHead
        title="Commercial"
        meta={<span data-testid="vat-basis" title={c.vat === "inc_vat" && c.vatRate ? `All figures include VAT at ${c.vatRate}%` : undefined}>{vatNote}</span>}
        action={<GoLink onClick={() => onSection("extras")}><span className="sm:hidden">Details</span><span className="hidden sm:inline">Commercial &amp; extras</span></GoLink>}
      />
      <div className="@container"><div className="grid grid-cols-3 gap-3 @[22rem]:gap-4">
        <Figure size={size} label="Contract value" testId="contract" value={c.contract === null ? notRecorded : gbp(c.contract)} />
        <Figure
          size={size}
          label={<><span aria-hidden className="size-1.5 rounded-full bg-paid" />Received</>}
          testId="received"
          tone={c.paymentsCount ? "paid" : undefined}
          value={c.paymentsCount ? gbp(c.received) : <span className="text-subtle">£0</span>}
        />
        {c.paidInFull ? (
          <Figure size={size} label="Remaining" testId="paid-in-full" value={<span className="inline-flex items-center gap-1 text-paid"><Check className="size-[0.85em]" aria-hidden />£0</span>} />
        ) : (
          <Figure size={size} label="Remaining" testId="remaining" value={c.remaining === null ? notRecorded : gbp(c.remaining)} />
        )}
      </div></div>
      {c.contract ? (
        <div className="mt-3.5 h-1.5 overflow-hidden rounded-full bg-surface-3" role="img" aria-label={`${gbp(c.received)} of ${gbp(c.contract)} received`}>
          <div className="h-full rounded-full bg-paid transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground tabular-nums">
        <span>{c.extras ? `Includes ${plural(c.extrasCount, "approved extra")} · ${gbp(c.extras)}` : c.contract !== null ? "No extras" : "Add the agreed value in Commercial & extras"}</span>
        <span>{c.paidInFull ? <span className="font-medium text-paid">Paid in full</span> : c.paymentsCount ? `${plural(c.paymentsCount, "payment")} · ${Math.round(pct)}%` : "No payments yet"}</span>
      </div>
      {c.overpaid || c.pending.count || c.vat === "unconfirmed" ? (
        <div className="mt-3 flex flex-col gap-1 border-t border-line pt-3 text-[12.5px] text-muted-foreground">
          {c.overpaid ? <p className="font-medium text-warn-fg">{gbp(c.overpaid)} more received than the contract value</p> : null}
          {c.pending.count ? (
            <p>
              <span className="font-medium text-heading">{plural(c.pending.count, "extra")} awaiting approval</span> · {gbp(c.pending.amount)}, not included
            </p>
          ) : null}
          {c.vat === "unconfirmed" ? <p className="text-subtle" data-testid="vat-unconfirmed">VAT isn&apos;t confirmed in Settings, so nothing is assumed: amounts are as entered with no VAT added. Contract value and remaining balance are <span className="font-medium text-warn-fg">VAT unconfirmed</span>; payments received and invoices are as recorded.</p> : null}
        </div>
      ) : null}
    </section>
  );
}

/* ---------------------------------- Team ---------------------------------- */

const TEAM_PREVIEW = 6;

function TeamPanel({ job: j }: { job: Job }) {
  const { data, can, org } = useStore();
  const ui = useUI();
  const today = todayKey();
  const live = LIVE(j);
  const people = new Map(data.people.map((p) => [p.id, p]));
  const bookings = data.bookings as Booking[];
  const team = projectTeam(j, bookings).filter((t) => people.has(t.personId) && (t.days.length || t.outside.length));
  type Member = (typeof team)[number];
  const onToday = (t: Member) => live && (t.days.includes(today) || t.outside.includes(today));
  const first = (t: Member) => [...t.days, ...t.outside].find((d) => d >= today) ?? t.days[0] ?? "";
  const sorted = [...team].sort((a, b) => Number(onToday(b)) - Number(onToday(a)) || Number(b.mode === "full") - Number(a.mode === "full") || first(a).localeCompare(first(b)));
  const here = sorted.filter(onToday).length;
  const [all, setAll] = React.useState(false);
  const collapsible = sorted.length > TEAM_PREVIEW + 1;
  const shown = collapsible && !all ? sorted.slice(0, TEAM_PREVIEW) : sorted;
  const manage = can("schedule.manage") && canAllocateTo(j);
  const [assign, setAssign] = React.useState(false);
  const logisticsOn = logisticsEnabled(org) && live;
  const logistics = logisticsFor(bookings, j.id);
  const coming = logisticsOn ? (["delivery", "waste"] as const).map((k) => ({ k, b: logistics[k] })).filter((x) => x.b && x.b.date >= today) : [];
  const mayBook = can("schedule.manage") && !logisticsBlockedReason(j);
  const firstNames = (ids: string[]) => ids.map((id) => firstName(people.get(id)?.name ?? "Someone")).join(", ");

  const row = (t: Member) => {
    const p = people.get(t.personId)!;
    const on = onToday(t);
    const next = shown[shown.indexOf(t) + 1];
    return (
      <li key={t.personId} className={cn("flex min-h-9 items-center gap-2.5", on && next && !onToday(next) && "mb-1.5 border-b border-line pb-1.5")}>
        <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", on ? "bg-status-green" : "bg-line-strong")} />
        <span className={cn("min-w-0 flex-1 truncate text-[14px]", on ? "font-semibold text-heading" : "text-foreground")}>
          {p.name}
          {on ? <span className="sr-only"> (on site today)</span> : null}
        </span>
        <span className="shrink-0 text-right text-[13px] text-muted-foreground tabular-nums">{compactDays(t, j)}</span>
        {p.phone ? <CallButton phone={p.phone} name={p.name} /> : <span aria-hidden className="size-8 shrink-0" />}
      </li>
    );
  };

  return (
    <section className={CARD} aria-label="Team" data-testid="overview-team">
      <SectionHead
        title="Team"
        meta={sorted.length ? [`${sorted.length} ${sorted.length === 1 ? "person" : "people"}`, here ? `${here} on site today` : null].filter(Boolean).join(" · ") : null}
        action={manage ? <GoLink onClick={() => ui.openForm({ form: "team", jobId: j.id })}>{team.length ? "Edit team" : "Allocate"}</GoLink> : null}
      />
      {sorted.length ? (
        <div data-testid="team-rows">
          <ul className="-my-0.5">{shown.map(row)}</ul>
          {collapsible ? (
            <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className={cn("-ml-2 mt-1 inline-flex h-8 items-center gap-1 rounded-md px-2 text-[13px] font-medium text-muted-foreground hover:bg-surface-3 hover:text-heading active:scale-[0.98]", EASE, FOCUS)}>
              {all ? "Show fewer" : `Show all ${sorted.length}`}
              <ChevronDown className={cn("size-3.5 transition-transform duration-150 motion-reduce:transition-none", all && "rotate-180")} aria-hidden />
            </button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[14px] text-muted-foreground">{live && j.startDate ? "Nobody allocated yet" : "Unassigned"}</p>
          {manage && j.startDate ? (
            <button type="button" onClick={() => ui.openForm({ form: "team", jobId: j.id })} className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold text-heading ring-1 ring-inset ring-line-strong hover:bg-surface-2 active:scale-[0.98]", EASE, FOCUS)}>
              <Plus className="size-3.5" aria-hidden /> Allocate team
            </button>
          ) : null}
        </div>
      )}

      {logisticsOn && (coming.length || mayBook) ? (
        <div className="mt-3 border-t border-line pt-2" data-testid="coming-up">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <h3 className="text-[12px] font-medium text-subtle">Deliveries &amp; collections</h3>
            {mayBook ? <GoLink onClick={() => setAssign(true)}>{coming.length ? "Change" : "Book"}</GoLink> : null}
          </div>
          {coming.length ? (
            <ul>
              {coming.map(({ k, b }) => (
                <li key={k} className="flex min-h-9 items-center gap-2.5 text-[14px]">
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-line-strong" />
                  <span className="min-w-0 flex-1 truncate text-foreground">
                    {k === "delivery" ? "Delivery" : "Waste collection"}
                    <span className="text-muted-foreground"> · {relativeDay(b!.date, today)}{b!.startTime ? `, ${formatTimeRange(b!.startTime, b!.endTime)}` : ""}</span>
                  </span>
                  {b!.personIds.length ? <span className="shrink-0 text-[13px] text-muted-foreground">{firstNames(b!.personIds)}</span> : <span className="shrink-0 text-[13px] font-medium text-warn-fg">Unassigned</span>}
                  <span aria-hidden className="size-8 shrink-0" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-1.5 text-[13px] text-subtle">Nothing booked</p>
          )}
        </div>
      ) : null}
      {assign ? <EditLogisticsDialog job={j} onClose={() => setAssign(false)} /> : null}
    </section>
  );
}

/* ----------------------------- Needs attention ----------------------------- */

function NeedsAttention({ job: j, onSection, onEditDates, handover, handoverStarted }: { job: Job; onSection: (s: ProjectSection) => void; onEditDates: () => void; handover?: { label: string; href: string }; handoverStarted: boolean }) {
  const { data, can, org, user } = useStore();
  const ui = useUI();
  const [logistics, setLogistics] = React.useState(false);
  const today = todayKey();
  const manage = can("schedule.manage") && canAllocateTo(j);
  const items = attentionItems({
    job: j, bookings: data.bookings as Booking[], tasks: data.tasks, materials: data.materials, variations: data.variations, today,
    logistics: logisticsEnabled(org), money: can("finance.read"), manager: user.role === "owner" || user.role === "office", handoverStarted, fmt: formatDayShort,
  });
  const action = (it: AttentionItem): React.ReactNode => {
    switch (it.kind) {
      case "unassigned":
        return manage ? <RowAction onClick={() => ui.openForm({ form: "team", jobId: j.id })}>Assign</RowAction> : null;
      case "no_dates":
        return can("jobs.write") ? <RowAction onClick={onEditDates}>Add dates</RowAction> : null;
      case "logistics_unassigned":
        return can("schedule.manage") ? <RowAction onClick={() => setLogistics(true)}>Assign</RowAction> : null;
      case "logistics":
        return can("schedule.manage") ? <RowAction onClick={() => setLogistics(true)}>Review</RowAction> : <RowAction onClick={() => onSection("schedule")}>View</RowAction>;
      case "overdue_tasks":
        return <RowAction onClick={() => onSection("materials")}>Open</RowAction>;
      case "materials":
        return <RowAction onClick={() => onSection("materials")}>Review</RowAction>;
      case "extras":
        return <RowAction onClick={() => onSection("extras")}>Review</RowAction>;
      case "handover":
        return handover ? <RowAction href={handover.href}>Start</RowAction> : null;
      case "site":
        return can("jobs.write") ? <RowAction onClick={() => ui.openForm({ form: "project", jobId: j.id })}>Add</RowAction> : null;
    }
  };
  return (
    <section className={CARD} aria-label="Needs attention">
      <SectionHead title="Needs attention" meta={items.length ? String(items.length) : null} />
      {items.length ? (
        <ul className="-my-1 divide-y divide-line" data-testid="attention">
          {items.map((it) => {
            const [head, ...tail] = it.text.split(/ — |: /);
            return (
              <li key={it.kind} className="flex items-center gap-3 py-2.5">
                <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", it.kind === "overdue_tasks" ? "bg-status-red" : "bg-copper-500")} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium leading-snug text-heading">{head}</span>
                  {tail.length ? <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{tail.join(" · ")}</span> : null}
                </span>
                {action(it)}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex items-center gap-2 text-[14px] text-muted-foreground" data-testid="all-clear">
          <Check className="size-4 text-subtle" aria-hidden /> Nothing needs your attention
        </p>
      )}
      {logistics ? <EditLogisticsDialog job={j} onClose={() => setLogistics(false)} /> : null}
    </section>
  );
}

/* ----------------------------- Latest from site ---------------------------- */

function LatestFromSite({ job: j, onSection, onAdd, mayAdd }: { job: Job; onSection: (s: ProjectSection) => void; onAdd: () => void; mayAdd: boolean }) {
  const { data } = useStore();
  const today = todayKey();
  const updates = (data.updates as JobUpdate[]).filter((u) => u.jobId === j.id).sort(byEntryDateDesc);
  const u = updates[0];
  const photos = u ? (data.files as JobFile[]).filter((f) => f.updateId === u.id && !f.deletedAt && f.mimeType.startsWith("image/") && f.previewable) : [];
  const photo = photos[0];
  const when = u ? entryDateOf(u) : "";
  const rel = u ? relativeDay(when, today) : "";
  return (
    <section className={CARD} aria-label="Latest from site" data-testid="latest-from-site">
      <SectionHead title="Latest from site" meta={updates.length > 1 ? plural(updates.length, "update") : null} action={u ? <GoLink onClick={() => onSection("updates")}>Project diary</GoLink> : null} />
      {u ? (
        <article className="flex flex-col gap-3.5 sm:flex-row sm:gap-5">
          {photo ? (
            <button
              type="button"
              onClick={() => onSection("updates")}
              className={cn("group relative block aspect-[16/10] w-full shrink-0 overflow-hidden rounded-lg bg-surface-2 sm:aspect-[4/3] sm:w-[200px]", FOCUS)}
              aria-label="Open the photos in Activity"
            >
              <img src={fileUrl(photo.id, { thumb: photo.hasThumb })} alt={photo.description || "Photo from site"} className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:transition-none" />
              {photos.length > 1 ? (
                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[12px] font-semibold text-white backdrop-blur-sm">
                  <Camera className="size-3" aria-hidden /> {photos.length}
                </span>
              ) : null}
            </button>
          ) : null}
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] text-subtle">
              <time dateTime={when} className="font-semibold text-heading">
                {/^(Today|Tomorrow|Yesterday)$/.test(rel) ? `${rel}, ${formatDayShort(when)}` : rel}
              </time>
              <span> · {u.authorName}</span>
            </div>
            {u.note ? <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap text-[14.5px] leading-relaxed text-heading">{u.note}</p> : null}
            {u.progress ? (
              <p className="mt-2.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">
                <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", PROGRESS_DOT[u.progress])} />
                <span className="shrink-0 font-medium text-heading">{PROGRESS_LABEL[u.progress]}</span>
                {u.progressReason ? <span className="truncate">· {u.progressReason}</span> : null}
              </p>
            ) : null}
            {!u.note && !u.progress && photos.length ? <p className="mt-1.5 text-[14px] text-muted-foreground">{plural(photos.length, "photo")}</p> : null}
          </div>
        </article>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[14px] text-muted-foreground">No updates from site yet</p>
          {mayAdd ? (
            <button type="button" onClick={onAdd} className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold text-heading ring-1 ring-inset ring-line-strong hover:bg-surface-2 active:scale-[0.98]", EASE, FOCUS)}>
              <Plus className="size-3.5" aria-hidden /> Add update
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}

/* --------------------------------- layout --------------------------------- */

/**
 * Two columns on large screens (each stacks its own cards, so no card is stretched to match another);
 * one column on phones, in order of importance.
 */
export function ProjectOverview({ job: j, onSection, handoverStarted, handover, onEditDates }: { job: Job; onSection: (s: ProjectSection) => void; handoverStarted: boolean; handover?: { label: string; href: string }; onEditDates: () => void }) {
  const { can, refresh } = useStore();
  const money = can("finance.read");
  const notes = can("notes.write");
  const [update, setUpdate] = React.useState(false);
  const live = LIVE(j);
  const col = "contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4";
  const ORDER = ["order-1", "order-2", "order-3", "order-4", "order-5"];
  const at = (n: number) => cn("min-w-0", ORDER[n - 1], "lg:order-none");

  const schedule = <SchedulePanel job={j} onSection={onSection} onEditDates={onEditDates} onUpdate={() => setUpdate(true)} mayUpdate={notes} />;
  const team = <TeamPanel job={j} />;
  const attention = <NeedsAttention job={j} onSection={onSection} onEditDates={onEditDates} handover={handover} handoverStarted={handoverStarted} />;
  const latest = <LatestFromSite job={j} onSection={onSection} onAdd={() => setUpdate(true)} mayAdd={notes} />;

  return (
    <div className="flex flex-col gap-3 sm:gap-4 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
      {money ? (
        <>
          <div className={col}>
            <div className={at(1)}>{schedule}</div>
            <div className={at(3)}>{team}</div>
            <div className={at(5)}>{latest}</div>
          </div>
          <div className={col}>
            <div className={at(2)}>
              <CommercialPanel job={j} onSection={onSection} />
            </div>
            <div className={at(4)}>{attention}</div>
          </div>
        </>
      ) : (
        <>
          <div className={col}>
            <div className={at(1)}>{schedule}</div>
            <div className={at(4)}>{latest}</div>
          </div>
          <div className={col}>
            <div className={at(2)}>{team}</div>
            <div className={at(3)}>{attention}</div>
          </div>
        </>
      )}
      {update ? <AddUpdateDialog jobId={j.id} jobTitle={j.title} showProgress={live} onClose={() => setUpdate(false)} onSaved={refresh} /> : null}
    </div>
  );
}
