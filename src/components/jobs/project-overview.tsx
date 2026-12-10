"use client";

/* eslint-disable @next/next/no-img-element -- private thumbnails from our own API */

/**
 * The project Overview. Answers six questions at a glance: when it starts and finishes, what it's worth,
 * what's been paid, who's on it, how it's going, and whether anything needs you.
 *
 *  - Schedule (charcoal, the centrepiece): start and planned finish, a timeline of scheduled working days
 *    with today's position, "Day 4 of 5" / "Week 3 of 8", a countdown, and the team-confirmed progress.
 *  - Commercial (Admin only, finance.read): contract value, received, remaining balance.
 *  - Team: one line per person, who's on site today, contact; deliveries/collections where the workspace uses them.
 *  - Needs attention: only what needs action, one action each.
 *  - Latest from site: the most recent update, with its photo.
 *
 * Read from existing records only. Progress is what the team confirmed in a project update (never inferred
 * from dates); the timeline shows scheduled time, never completion.
 */
import * as React from "react";
import Link from "next/link";
import { ArrowRight, Camera, Check, ChevronRight, Pencil, Phone, Plus } from "lucide-react";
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
import { type ProjectSection } from "./project-page";

const LIVE = (j: Pick<Job, "status">) => !["completed", "lost", "quoted"].includes(j.status);
const tel = (n: string) => `tel:${n.replace(/\s/g, "")}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/* --------------------------------- pieces --------------------------------- */

/** A white surface: no hard border, a hairline ring and the faintest lift. */
const CARD = "min-w-0 rounded-2xl bg-card p-5 ring-1 ring-line/70 shadow-[0_1px_2px_rgb(16_24_40/0.04)] sm:p-6";
const EASE = "transition-[background-color,color,box-shadow,transform,opacity] duration-150 ease-out motion-reduce:transition-none";
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

function SectionHead({ title, meta, action }: { title: string; meta?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
      <h2 className="flex min-w-0 items-baseline gap-2 text-[15px] font-semibold tracking-[-0.01em] text-heading">
        {title}
        {meta ? <span className="truncate text-[13.5px] font-normal text-subtle">{meta}</span> : null}
      </h2>
      {action}
    </div>
  );
}

/** Quiet "Go somewhere ›": clear hover, pressed and focus states, generous hit area. */
function GoLink({ onClick, children, dark, testId }: { onClick: () => void; children: React.ReactNode; dark?: boolean; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "group -mr-2 inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[13.5px] font-medium active:scale-[0.98]",
        EASE,
        dark
          ? "text-white/65 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          : cn("text-muted-foreground hover:bg-surface-3 hover:text-heading", FOCUS),
      )}
    >
      {children}
      <ChevronRight className="size-4 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden />
    </button>
  );
}

/** One action on a list row. */
function RowAction({ onClick, href, children }: { onClick?: () => void; href?: string; children: React.ReactNode }) {
  const cls = cn("group inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg px-2.5 text-[13.5px] font-semibold text-heading hover:bg-surface-3 active:scale-[0.98] active:bg-surface-3", EASE, FOCUS);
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

function IconLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} aria-label={label} title={label} className={cn("grid size-9 shrink-0 place-items-center rounded-lg text-subtle hover:bg-surface-3 hover:text-heading active:scale-95", EASE, FOCUS)}>
      <Phone className="size-4" aria-hidden />
    </a>
  );
}

/* -------------------------------- Schedule -------------------------------- */

type Seg = { state: "past" | "today" | "future" };

/** Scheduled working days (or weeks, for longer projects) with today's position. Time, not work done. */
function timeline(j: Job, today: string): { segs: Seg[]; unit: "day" | "week"; index?: number; total: number } | null {
  if (!j.startDate) return null;
  const end = j.endDate && j.endDate >= j.startDate ? j.endDate : j.startDate;
  const days = projectDays(j);
  if (days.length <= 15) {
    const i = days.indexOf(today);
    return {
      unit: "day",
      total: days.length,
      index: i >= 0 ? i + 1 : undefined,
      segs: days.map((d) => ({ state: d === today ? "today" : d < today ? "past" : "future" })),
    };
  }
  const weeks = Math.floor(dayDiff(j.startDate, end) / 7) + 1;
  const w = today >= j.startDate && today <= end ? Math.floor(dayDiff(j.startDate, today) / 7) + 1 : undefined;
  const cur = today < j.startDate ? 0 : today > end ? weeks + 1 : (w ?? 0);
  return {
    unit: "week",
    total: weeks,
    index: w,
    segs: Array.from({ length: weeks }, (_, k) => ({ state: k + 1 === cur ? "today" : k + 1 < cur ? "past" : "future" })),
  };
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

  // Where we are, and how long to go. Never a percentage of work done.
  let position: string | null = null;
  let countdown: { text: string; late?: boolean } | null = null;
  if (facts && t) {
    if (done) countdown = j.completedOn ? { text: `Completed ${formatDayShort(j.completedOn)}` } : null;
    else if (facts.startsIn !== undefined) countdown = { text: facts.startsIn === 0 ? "Starts today" : facts.startsIn === 1 ? "Starts tomorrow" : `Starts in ${facts.startsIn} days` };
    else if (facts.pastBy !== undefined) countdown = { text: `${plural(facts.pastBy, "day")} past planned finish`, late: live };
    else if (end) {
      const n = dayDiff(today, end);
      countdown = { text: n === 0 ? "Finishes today" : n === 1 ? "Finishes tomorrow" : `Finishes in ${n} days` };
    }
    if (live && facts.startsIn === undefined && facts.pastBy === undefined) {
      if (t.unit === "day") position = t.index ? `Day ${t.index} of ${t.total}` : `${plural(t.total, "working day")}`;
      else if (t.index) position = `Week ${t.index} of ${t.total}`;
    }
    if (!position) position = t.unit === "day" ? plural(t.total, "working day") : plural(t.total, "week");
  }
  const workingWeek = j.weekendWork === "saturday" ? "Mon–Sat" : j.weekendWork === "weekend" ? "7 days a week" : null;

  const progressBody = (() => {
    if (progress && live) {
      return (
        <span className="flex min-w-0 flex-col gap-1">
          <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="inline-flex items-center gap-2 whitespace-nowrap text-[15px] font-semibold text-white">
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", PROGRESS_DOT[progress.status])} />
              {PROGRESS_LABEL[progress.status]}
            </span>
            <span className="text-[13px] text-white/55">
              {firstName(progress.by)}, {relativeDayInline(progress.at.slice(0, 10), today)}
            </span>
          </span>
          {progress.reason ? <span className="text-[14px] leading-snug text-white/80">{progress.reason}</span> : null}
        </span>
      );
    }
    if (done) return <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-white"><Check className="size-4" aria-hidden /> Completed</span>;
    if (!started) return <span className="text-[14.5px] text-white/60">Not started</span>;
    return <span className="text-[14.5px] text-white/60">Not confirmed by the team</span>;
  })();

  const dateBlock = (label: string, key: string, sub?: string, testId?: string) => (
    <div className="min-w-0" data-testid={testId}>
      <div className="text-[12.5px] font-medium text-white/50">{label}</div>
      <div className="mt-1 whitespace-nowrap text-[24px] font-semibold leading-none tracking-[-0.03em] text-white tabular sm:text-[30px]">{formatDayShort(key)}</div>
      {sub ? <div className="mt-1.5 text-[12.5px] text-white/50">{sub}</div> : null}
    </div>
  );

  return (
    <section className="relative min-w-0 overflow-hidden rounded-2xl bg-charcoal p-5 text-white shadow-[0_1px_2px_rgb(0_0_0/0.12),0_8px_24px_-12px_rgb(0_0_0/0.35)] sm:p-6" aria-label="Schedule" data-testid="overview-schedule">
      <div className="mb-5 flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-white">Schedule</h2>
        <div className="flex items-center gap-1">
          {canDates && j.startDate ? (
            <button type="button" onClick={onEditDates} aria-label="Edit dates" title="Edit dates" className={cn("grid size-9 place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60", EASE)}>
              <Pencil className="size-4" aria-hidden />
            </button>
          ) : null}
          <GoLink dark onClick={() => onSection("schedule")}>
            <span className="sm:hidden">Team</span>
            <span className="hidden sm:inline">Team &amp; schedule</span>
          </GoLink>
        </div>
      </div>

      {j.startDate && t ? (
        <>
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div className="flex min-w-0 items-end gap-4 sm:gap-6" data-testid="overview-dates">
              {single ? (
                dateBlock("Scheduled", j.startDate)
              ) : (
                <>
                  {dateBlock("Start", j.startDate)}
                  <ArrowRight className="mb-1 size-5 shrink-0 text-white/35 sm:mb-1.5" aria-label="to" />
                  {dateBlock("Planned finish", end!, s.extended && s.originalEnd ? `Moved from ${formatDayShort(s.originalEnd)}` : undefined)}
                </>
              )}
            </div>
            <div className="text-left sm:text-right" data-testid="overview-position">
              <div className="text-[17px] font-semibold tracking-[-0.01em] text-white tabular">{position}</div>
              {countdown ? <div className={cn("mt-0.5 text-[13.5px]", countdown.late ? "font-medium text-copper-300" : "text-white/60")}>{countdown.text}</div> : null}
            </div>
          </div>

          {/* Scheduled time: one segment per working day (or week). Today is the only orange. */}
          <div className="mt-5" role="img" aria-label={`Scheduled time: ${position ?? ""}${countdown ? `, ${countdown.text.toLowerCase()}` : ""}`}>
            <div className="flex gap-[3px]">
              {t.segs.map((g, i) => (
                <span
                  key={i}
                  className={cn(
                    "h-1.5 min-w-0 flex-1 rounded-full",
                    done ? "bg-white/35" : g.state === "today" ? "bg-copper-500" : g.state === "past" ? "bg-white/40" : "bg-white/12",
                  )}
                />
              ))}
            </div>
            {workingWeek ? <div className="mt-2 text-[12.5px] text-white/45">Working {workingWeek}</div> : null}
          </div>
        </>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-[26px] font-semibold tracking-[-0.03em] text-white sm:text-[30px]">Dates not set</p>
          {canDates ? (
            <button type="button" onClick={onEditDates} className={cn("inline-flex h-10 items-center gap-1.5 rounded-lg bg-white px-3.5 text-[14px] font-semibold text-charcoal hover:bg-white/90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-offset-2 focus-visible:ring-offset-charcoal", EASE)}>
              <Plus className="size-4" aria-hidden /> Add dates
            </button>
          ) : null}
        </div>
      )}

      <div className="mt-5 flex items-start justify-between gap-4 border-t border-white/10 pt-4" data-testid="overview-progress">
        <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-5">
          <span className="shrink-0 text-[12.5px] font-medium text-white/50">Progress</span>
          {progressBody}
        </div>
        {mayUpdate && live && started ? (
          <button type="button" onClick={onUpdate} className={cn("-my-1 inline-flex h-9 shrink-0 items-center rounded-lg bg-white/10 px-3 text-[13.5px] font-semibold text-white hover:bg-white/15 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60", EASE)}>
            Update
          </button>
        ) : null}
      </div>
    </section>
  );
}

/* ------------------------------- Commercial ------------------------------- */

function Figure({ label, value, sub, testId }: { label: string; value: React.ReactNode; sub?: React.ReactNode; testId?: string }) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <div className="text-[12.5px] font-medium text-subtle">{label}</div>
      <div className={cn("mt-1 truncate font-semibold leading-tight tracking-[-0.025em] tabular", "text-heading text-[20px] sm:text-[24px]")}>{value}</div>
      {sub ? <div className="mt-1 text-[12.5px] leading-snug text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function CommercialPanel({ job: j, onSection }: { job: Job; onSection: (s: ProjectSection) => void }) {
  const { data, org } = useStore();
  const c = commercialPosition(j, { ...data, finance: org.finance });
  const notRecorded = <span className="text-[15px] font-medium tracking-normal text-warn-fg">Not recorded</span>;
  const pct = c.contract && c.contract > 0 ? Math.min(100, (c.received / c.contract) * 100) : 0;
  const contractSub = c.agreed !== null && c.extras ? `${gbp(c.agreed)} + ${gbp(c.extras)} extras` : c.contract !== null ? "No extras" : undefined;
  const receivedSub = !c.paymentsCount ? "None yet" : c.deposits && c.deposits === c.received ? "Deposit" : c.deposits ? `Incl. ${gbp(c.deposits)} deposit` : plural(c.paymentsCount, "payment");
  return (
    <section className={cn(CARD, "flex flex-col lg:self-stretch")} aria-label="Commercial" data-testid="commercial-summary">
      <SectionHead
        title="Commercial"
        meta={<span data-testid="vat-basis">{c.vatLabel}</span>}
        action={<GoLink onClick={() => onSection("extras")}><span className="sm:hidden">Details</span><span className="hidden sm:inline">Commercial &amp; extras</span></GoLink>}
      />
      <div className="mb-5 grid grid-cols-3 gap-3 sm:gap-5">
        <Figure label="Contract value" testId="contract" value={c.contract === null ? notRecorded : gbp(c.contract)} sub={contractSub} />
        <Figure label="Received" testId="received" value={c.paymentsCount ? gbp(c.received) : <span className="text-subtle">£0</span>} sub={receivedSub} />
        {c.paidInFull ? (
          <Figure label="Remaining" testId="paid-in-full" value={<span className="inline-flex items-center gap-1.5 text-good-fg"><Check className="size-5" aria-hidden />£0</span>} sub="Paid in full" />
        ) : (
          <Figure label="Remaining" testId="remaining" value={c.remaining === null ? notRecorded : gbp(c.remaining)} sub={c.contract ? `${Math.round(pct)}% received` : undefined} />
        )}
      </div>
      {c.contract ? (
        <div className="h-1 shrink-0 overflow-hidden rounded-full bg-surface-3 lg:mt-auto" role="img" aria-label={`${gbp(c.received)} of ${gbp(c.contract)} received`}>
          <div className={cn("h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none", c.paidInFull ? "bg-status-green" : "bg-charcoal")} style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {c.overpaid || c.pending.count || c.vat === "not_set_up" ? (
        <div className="mt-4 flex flex-col gap-1 text-[13px] text-muted-foreground">
          {c.overpaid ? <p className="font-medium text-warn-fg">{gbp(c.overpaid)} more received than the contract value</p> : null}
          {c.pending.count ? (
            <p>
              <span className="font-medium text-heading">{plural(c.pending.count, "extra")} awaiting approval</span> · {gbp(c.pending.amount)}, not included
            </p>
          ) : null}
          {c.vat === "not_set_up" ? <p className="text-subtle">VAT isn&apos;t set up in Settings, so figures are as entered.</p> : null}
        </div>
      ) : null}
    </section>
  );
}

/* ---------------------------------- Team ---------------------------------- */

function TeamPanel({ job: j }: { job: Job }) {
  const { data, can, org } = useStore();
  const ui = useUI();
  const today = todayKey();
  const live = LIVE(j);
  const people = new Map(data.people.map((p) => [p.id, p]));
  const bookings = data.bookings as Booking[];
  const team = projectTeam(j, bookings).filter((t) => people.has(t.personId) && (t.days.length || t.outside.length));
  const onToday = (t: (typeof team)[number]) => live && (t.days.includes(today) || t.outside.includes(today));
  const sorted = [...team].sort((a, b) => Number(onToday(b)) - Number(onToday(a)) || (a.days[0] ?? a.outside[0] ?? "").localeCompare(b.days[0] ?? b.outside[0] ?? ""));
  const here = sorted.filter(onToday).length;
  const manage = can("schedule.manage") && canAllocateTo(j);
  const [assign, setAssign] = React.useState(false);
  const logisticsOn = logisticsEnabled(org) && live;
  const logistics = logisticsFor(bookings, j.id);
  const coming = logisticsOn ? (["delivery", "waste"] as const).map((k) => ({ k, b: logistics[k] })).filter((x) => x.b && x.b.date >= today) : [];
  const mayBook = can("schedule.manage") && !logisticsBlockedReason(j);
  const firstNames = (ids: string[]) => ids.map((id) => firstName(people.get(id)?.name ?? "Someone")).join(", ");

  return (
    <section className={CARD} aria-label="Team" data-testid="overview-team">
      <SectionHead
        title="Team"
        meta={here ? <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-1.5 rounded-full bg-status-green" />{here} on site today</span> : null}
        action={manage ? <GoLink onClick={() => ui.openForm({ form: "team", jobId: j.id })}>{team.length ? "Edit team" : "Allocate"}</GoLink> : null}
      />
      {sorted.length ? (
        <ul className="-my-1" data-testid="team-rows">
          {sorted.map((t) => {
            const p = people.get(t.personId)!;
            const on = onToday(t);
            return (
              <li key={t.personId} className="flex min-h-11 items-center gap-3">
                <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", on ? "bg-status-green" : "bg-transparent")} />
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                  <span className={cn("truncate text-[15px] text-heading", on ? "font-semibold" : "font-medium")}>{p.name}</span>
                  <span className="text-[14px] text-muted-foreground">
                    <span aria-hidden className="text-subtle">— </span>
                    {compactDays(t, j)}
                    {on ? <span className="sr-only"> (on site today)</span> : null}
                  </span>
                </span>
                {p.phone ? <IconLink href={tel(p.phone)} label={`Call ${p.name}`} /> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[15px] text-muted-foreground">{live && j.startDate ? "Nobody allocated yet" : "Unassigned"}</p>
          {manage && j.startDate ? (
            <button type="button" onClick={() => ui.openForm({ form: "team", jobId: j.id })} className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[14px] font-semibold text-heading ring-1 ring-inset ring-line-strong hover:bg-surface-2 active:scale-[0.98]", EASE, FOCUS)}>
              <Plus className="size-4" aria-hidden /> Allocate team
            </button>
          ) : null}
        </div>
      )}

      {logisticsOn && (coming.length || mayBook) ? (
        <div className="mt-5" data-testid="coming-up">
          <div className="mb-1 flex min-h-8 items-center justify-between gap-3">
            <h3 className="text-[12.5px] font-medium text-subtle">Deliveries &amp; collections</h3>
            {mayBook ? (
              <GoLink onClick={() => setAssign(true)}>{coming.length ? "Change" : "Book"}</GoLink>
            ) : null}
          </div>
          {coming.length ? (
            <ul className="flex flex-col gap-1.5">
              {coming.map(({ k, b }) => (
                <li key={k} className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14px]">
                  <span className="min-w-0">
                    <span className="font-medium text-heading">{k === "delivery" ? "Delivery" : "Waste collection"}</span>
                    <span className="text-muted-foreground"> · {relativeDay(b!.date, today)}{b!.startTime ? `, ${formatTimeRange(b!.startTime, b!.endTime)}` : ""}</span>
                  </span>
                  {b!.personIds.length ? <span className="text-muted-foreground">{firstNames(b!.personIds)}</span> : <span className="font-medium text-warn-fg">Unassigned</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[14px] text-subtle">Nothing booked.</p>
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
        return <RowAction onClick={() => onSection("materials")}>Open task{it.count && it.count > 1 ? "s" : ""}</RowAction>;
      case "materials":
        return <RowAction onClick={() => onSection("materials")}>Review</RowAction>;
      case "extras":
        return <RowAction onClick={() => onSection("extras")}>Review</RowAction>;
      case "handover":
        return handover ? <RowAction href={handover.href}>Start</RowAction> : null;
      case "site":
        return can("jobs.write") ? <RowAction onClick={() => ui.openForm({ form: "project", jobId: j.id })}>Add address</RowAction> : null;
    }
  };
  return (
    <section className={CARD} aria-label="Needs attention">
      <SectionHead title="Needs attention" meta={items.length ? String(items.length) : null} />
      {items.length ? (
        <ul className="-my-2" data-testid="attention">
          {items.map((it) => {
            const [head, ...tail] = it.text.split(/ — |: /);
            return (
              <li key={it.kind} className="flex items-center gap-3 py-2">
                <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", it.kind === "overdue_tasks" ? "bg-status-red" : "bg-copper-500")} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14.5px] font-medium leading-snug text-heading">{head}</span>
                  {tail.length ? <span className="block text-[13px] leading-snug text-muted-foreground">{tail.join(" · ")}</span> : null}
                </span>
                {action(it)}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex items-center gap-2 text-[14.5px] text-muted-foreground" data-testid="all-clear">
          <Check className="size-4 text-subtle" aria-hidden /> Nothing needs your attention
        </p>
      )}
      {logistics ? <EditLogisticsDialog job={j} onClose={() => setLogistics(false)} /> : null}
    </section>
  );
}

/* ----------------------------- Latest from site ---------------------------- */

function LatestFromSite({ job: j, onSection, onAdd, mayAdd, wide }: { job: Job; onSection: (s: ProjectSection) => void; onAdd: () => void; mayAdd: boolean; wide: boolean }) {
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
      <SectionHead title="Latest from site" action={u ? <GoLink onClick={() => onSection("updates")}>All activity</GoLink> : null} />
      {u ? (
        <article className={cn("flex flex-col gap-4", wide && "sm:flex-row sm:gap-6")}>
          {photo ? (
            <button
              type="button"
              onClick={() => onSection("updates")}
              className={cn("group relative block aspect-[16/10] w-full shrink-0 overflow-hidden rounded-xl bg-surface-2", wide && "sm:aspect-[4/3] sm:w-[240px]", FOCUS)}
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
            <div className="text-[13px] text-subtle">
              <time dateTime={when} className="font-medium text-heading">
                {/^(Today|Tomorrow|Yesterday)$/.test(rel) ? `${rel}, ${formatDayShort(when)}` : rel}
              </time>
              <span> · {u.authorName}</span>
            </div>
            {u.note ? <p className="mt-2 line-clamp-5 whitespace-pre-wrap text-[15.5px] leading-relaxed text-heading">{u.note}</p> : null}
            {u.progress ? (
              <p className="mt-3 inline-flex items-center gap-2 text-[13.5px] text-muted-foreground">
                <span aria-hidden className={cn("size-2 rounded-full", PROGRESS_DOT[u.progress])} /> {PROGRESS_LABEL[u.progress]}
                {u.progressReason ? <span className="text-subtle">· {u.progressReason}</span> : null}
              </p>
            ) : null}
            {!u.note && !u.progress && photos.length ? <p className="mt-2 text-[14.5px] text-muted-foreground">{plural(photos.length, "photo")}</p> : null}
          </div>
        </article>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[14.5px] text-muted-foreground">No updates from site yet</p>
          {mayAdd ? (
            <button type="button" onClick={onAdd} className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[14px] font-semibold text-heading ring-1 ring-inset ring-line-strong hover:bg-surface-2 active:scale-[0.98]", EASE, FOCUS)}>
              <Plus className="size-4" aria-hidden /> Add update
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}

/* --------------------------------- layout --------------------------------- */

export function ProjectOverview({ job: j, onSection, handoverStarted, handover, onEditDates }: { job: Job; onSection: (s: ProjectSection) => void; handoverStarted: boolean; handover?: { label: string; href: string }; onEditDates: () => void }) {
  const { can, refresh } = useStore();
  const money = can("finance.read");
  const notes = can("notes.write");
  const [update, setUpdate] = React.useState(false);
  const live = LIVE(j);
  const schedule = <SchedulePanel job={j} onSection={onSection} onEditDates={onEditDates} onUpdate={() => setUpdate(true)} mayUpdate={notes} />;
  const attention = <NeedsAttention job={j} onSection={onSection} onEditDates={onEditDates} handover={handover} handoverStarted={handoverStarted} />;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-5">
      {money ? (
        <>
          {schedule}
          <CommercialPanel job={j} onSection={onSection} />
          <TeamPanel job={j} />
          {attention}
          <div className="lg:col-span-2">
            <LatestFromSite job={j} onSection={onSection} onAdd={() => setUpdate(true)} mayAdd={notes} wide />
          </div>
        </>
      ) : (
        <>
          {schedule}
          <TeamPanel job={j} />
          <LatestFromSite job={j} onSection={onSection} onAdd={() => setUpdate(true)} mayAdd={notes} wide />
          {attention}
        </>
      )}
      {update ? <AddUpdateDialog jobId={j.id} jobTitle={j.title} showProgress={live} onClose={() => setUpdate(false)} onSaved={refresh} /> : null}
    </div>
  );
}
