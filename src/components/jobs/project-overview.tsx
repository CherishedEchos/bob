"use client";

/* eslint-disable @next/next/no-img-element -- private thumbnails from our own API */

/**
 * The project Overview: five sections, the same layout at every stage (booked, in progress,
 * snagging, completed), only the content adapts.
 *
 *  1. Header (ProjectHeader, in project-page.tsx): name, status, customer and site with call,
 *     email and directions.
 *  2. Schedule and Commercial panels. Commercial is Admin only (finance.read); for Staff, On site
 *     sits beside Schedule instead.
 *  3. On site today (or next on site), with the upcoming delivery and collection where the
 *     workspace uses them (org.features.projectLogistics).
 *  4. Needs attention: short, each item with the one action that resolves it.
 *  5. Latest from site: the most recent update, with its photo.
 *
 * Read from existing records only. Progress is what the team confirmed in a project update (never
 * inferred from dates); the schedule bar shows scheduled time, never completion.
 */
import * as React from "react";
import Link from "next/link";
import { Camera, Check, ChevronRight, NotebookPen, Pencil, Phone, Plus, Recycle, Truck, UsersRound } from "lucide-react";
import type { Booking, Job, JobFile, JobUpdate } from "@/lib/types";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { canAllocateTo } from "@/lib/derive";
import { cn, firstName, gbp, todayKey } from "@/lib/utils";
import { formatDayShort, formatTimeRange, relativeDay, relativeDayInline } from "@/lib/dates";
import { allocationSummary, projectTeam } from "@/lib/project-team";
import { attentionItems, scheduleFacts, upcomingDays, type AttentionItem } from "@/lib/project-overview";
import { logisticsBlockedReason, logisticsEnabled, logisticsFor } from "@/lib/logistics";
import { commercialPosition } from "@/lib/job-financials";
import { currentProgress, PROGRESS_DOT, PROGRESS_LABEL } from "@/lib/project-progress";
import { projectSchedule } from "@/lib/extensions";
import { fileUrl } from "@/lib/files/upload";
import { byEntryDateDesc, entryDateOf } from "@/lib/diary-date";
import { Avatar } from "@/components/layout/app-shell";
import { AddUpdateDialog } from "@/components/updates/add-update";
import { EditLogisticsDialog } from "./logistics";
import { BTN_SECONDARY, type ProjectSection } from "./project-page";

const LIVE = (j: Pick<Job, "status">) => !["completed", "lost", "quoted"].includes(j.status);
const tel = (n: string) => `tel:${n.replace(/\s/g, "")}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/* --------------------------------- pieces --------------------------------- */

const PANEL = "min-w-0 rounded-xl bg-card px-5 py-5 ring-1 ring-line sm:px-7 sm:py-6";

function Eyebrow({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-subtle">{children}</h2>
      {action}
    </div>
  );
}

/** A quiet "Go somewhere ›" link-button with clear hover, pressed and focus states. */
function GoLink({ onClick, children, testId }: { onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="-mr-2 inline-flex h-9 shrink-0 items-center gap-0.5 rounded-md px-2 text-[13.5px] font-semibold text-muted-foreground transition-colors duration-150 hover:bg-surface-3 hover:text-heading active:bg-surface-3/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
    >
      {children}
      <ChevronRight className="size-4" aria-hidden />
    </button>
  );
}

const ROW_ACTION = "inline-flex h-9 shrink-0 items-center gap-0.5 rounded-md px-2.5 text-[13.5px] font-semibold text-heading ring-1 ring-inset ring-line transition-colors duration-150 hover:bg-surface-2 hover:ring-line-strong active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none";

function RowAction({ onClick, href, children }: { onClick?: () => void; href?: string; children: React.ReactNode }) {
  const body = (
    <>
      {children}
      <ChevronRight className="size-3.5" aria-hidden />
    </>
  );
  return href ? (
    <Link href={href} className={ROW_ACTION}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={ROW_ACTION}>
      {body}
    </button>
  );
}

function Dl({ children }: { children: React.ReactNode }) {
  return <dl className="mt-5 divide-y divide-line border-t border-line">{children}</dl>;
}
function DlRow({ label, children, testId }: { label: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[132px_minmax(0,1fr)] sm:gap-4" data-testid={testId}>
      <dt className="text-[14px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-[14.5px] text-heading">{children}</dd>
    </div>
  );
}

/* -------------------------------- Schedule -------------------------------- */

function SchedulePanel({ job: j, onSection, onEditDates, onUpdate, mayUpdate }: { job: Job; onSection: (s: ProjectSection) => void; onEditDates: () => void; onUpdate: () => void; mayUpdate: boolean }) {
  const { data, can } = useStore();
  const today = todayKey();
  const live = LIVE(j);
  const s = projectSchedule(j, data.projectExtensions ?? []);
  const facts = scheduleFacts(j, today);
  const progress = currentProgress(data.updates, j.id);
  const end = j.endDate ?? j.startDate;
  const started = !!j.startDate && today >= j.startDate;
  const canDates = can("jobs.write");

  const sub: string[] = [];
  if (facts) {
    sub.push(plural(facts.workingDays, "working day"));
    if (j.status === "completed") {
      if (j.completedOn) sub.push(`Completed ${formatDayShort(j.completedOn)}`);
    } else if (facts.startsIn !== undefined) sub.push(facts.startsIn === 0 ? "Starts today" : facts.startsIn === 1 ? "Starts tomorrow" : `Starts in ${facts.startsIn} days`);
    else if (facts.pastBy !== undefined) sub.push(`${plural(facts.pastBy, "day")} past the planned finish`);
    else if (facts.day) sub.push(`Day ${facts.day} today`);
    else sub.push("Not a working day today");
  }
  if (j.weekendWork) sub.push(j.weekendWork === "saturday" ? "Saturdays worked" : "Weekends worked");

  // Scheduled time only: where today sits between the planned dates. Never a completion bar.
  const span = j.startDate && end ? Math.max(1, (Date.parse(end) - Date.parse(j.startDate)) / 864e5) : 1;
  const at = j.startDate && live && started && end && today <= end ? Math.min(1, (Date.parse(today) - Date.parse(j.startDate)) / 864e5 / span) : null;

  const progressRow = (() => {
    if (progress && (live || j.status === "snagging")) {
      return (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="inline-flex items-center gap-2 whitespace-nowrap font-semibold">
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", PROGRESS_DOT[progress.status])} />
              {PROGRESS_LABEL[progress.status]}
            </span>
            <span className="text-[13.5px] text-subtle">
              {firstName(progress.by)}, {relativeDayInline(progress.at.slice(0, 10), today)}
            </span>
          </span>
          {progress.reason ? <span className="text-[14px] text-foreground">{progress.reason}</span> : null}
        </span>
      );
    }
    if (j.status === "completed") return <span className="inline-flex items-center gap-2 font-semibold"><Check className="size-4 text-good-fg" aria-hidden /> Completed</span>;
    if (!started || !j.startDate) return <span className="text-muted-foreground">Not started</span>;
    return <span className="text-muted-foreground">Not confirmed by the team</span>;
  })();

  const plannedRow = (() => {
    if (!j.startDate) return <span className="text-muted-foreground">Not set</span>;
    if (s.extended && s.originalEnd) {
      const last = s.extensions[s.extensions.length - 1];
      return (
        <span>
          Moved from {formatDayShort(s.originalEnd)} to {end ? formatDayShort(end) : "—"}
          {last ? <span className="text-subtle"> · agreed {formatDayShort(last.createdAt.slice(0, 10))}</span> : null}
        </span>
      );
    }
    return <span>{end ? formatDayShort(end) : "—"}<span className="text-subtle"> · unchanged since booking</span></span>;
  })();

  return (
    <section className={PANEL} aria-label="Schedule" data-testid="overview-schedule">
      <Eyebrow action={<GoLink onClick={() => onSection("schedule")}>Team &amp; schedule</GoLink>}>Schedule</Eyebrow>
      {j.startDate ? (
        <>
          <div className="flex items-start justify-between gap-3">
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 whitespace-nowrap text-[23px] font-semibold leading-tight tracking-[-0.03em] text-heading sm:gap-x-3 sm:text-[32px]" data-testid="overview-dates">
              <span>{formatDayShort(j.startDate)}</span>
              {end && end !== j.startDate ? (
                <>
                  <ChevronRight className="size-4 self-center text-subtle sm:size-6" aria-label="to" />
                  <span>{formatDayShort(end)}</span>
                </>
              ) : null}
            </p>
            {canDates ? (
              <button type="button" onClick={onEditDates} aria-label="Edit dates" title="Edit dates" className="grid size-9 shrink-0 place-items-center rounded-md text-subtle transition-colors duration-150 hover:bg-surface-3 hover:text-heading active:bg-surface-3/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Pencil className="size-4" aria-hidden />
              </button>
            ) : null}
          </div>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{sub.join(" · ")}</p>
          {live ? (
            <div className={at !== null ? "mt-9" : "mt-5"}>
              <div className="relative h-1.5 rounded-full bg-surface-3" role="img" aria-label={at === null ? "Scheduled time" : `Scheduled time: today is ${Math.round(at * 100)}% of the way between the planned dates`}>
                {at !== null ? (
                  <span className="absolute -top-1.5 h-[18px] w-0.5 -translate-x-1/2 rounded-full bg-charcoal" style={{ left: `${at * 100}%` }} aria-hidden>
                    <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11.5px] font-semibold text-heading">Today</span>
                  </span>
                ) : null}
              </div>
              <div className="mt-2 flex justify-between text-[12.5px] text-subtle">
                <span>Scheduled time</span>
                <span>{end ? formatDayShort(end) : ""}</span>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-[26px] font-semibold tracking-[-0.03em] text-heading sm:text-[32px]">Dates not set</p>
          <p className="text-[14.5px] text-muted-foreground">Add the start and completion dates so the team can be planned.</p>
          {canDates ? (
            <button type="button" onClick={onEditDates} className={BTN_SECONDARY}>
              <Plus className="size-4" aria-hidden /> Add dates
            </button>
          ) : null}
        </div>
      )}
      <Dl>
        <DlRow label="Progress" testId="overview-progress">
          <span className="flex items-start justify-between gap-3">
            {progressRow}
            {mayUpdate && (live || j.status === "snagging") && started ? (
              <button type="button" onClick={onUpdate} className="-my-1 inline-flex h-8 shrink-0 items-center rounded-md px-2 text-[13.5px] font-semibold text-muted-foreground transition-colors duration-150 hover:bg-surface-3 hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Update
              </button>
            ) : null}
          </span>
        </DlRow>
        <DlRow label="Planned finish">{plannedRow}</DlRow>
      </Dl>
    </section>
  );
}

/* ------------------------------- Commercial ------------------------------- */

function CommercialPanel({ job: j, onSection }: { job: Job; onSection: (s: ProjectSection) => void }) {
  const { data, org } = useStore();
  const c = commercialPosition(j, { ...data, finance: org.finance });
  const notRecorded = <span className="font-medium text-warn-fg">Not recorded</span>;
  const pct = c.contract && c.contract > 0 ? Math.min(100, (c.received / c.contract) * 100) : 0;
  const line = "flex items-baseline justify-between gap-4 py-2";
  return (
    <section className={PANEL} aria-label="Commercial" data-testid="commercial-summary">
      <Eyebrow action={<GoLink onClick={() => onSection("extras")}><span className="sm:hidden">Details</span><span className="hidden sm:inline">Commercial &amp; extras</span></GoLink>}>
        Commercial
        <span className="whitespace-nowrap rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px] font-semibold normal-case tracking-normal text-muted-foreground ring-1 ring-inset ring-line" data-testid="vat-basis">
          {c.vatLabel}
        </span>
      </Eyebrow>
      <dl className="text-[14.5px] tabular">
        <div className={line}>
          <dt className="text-muted-foreground">Agreed value</dt>
          <dd className="font-medium text-heading">{c.agreed === null ? notRecorded : gbp(c.agreed)}</dd>
        </div>
        <div className={line}>
          <dt className="text-muted-foreground">Approved extras{c.extrasCount > 1 ? <span className="text-subtle"> · {c.extrasCount}</span> : null}</dt>
          <dd className={c.extras ? "font-medium text-heading" : "text-subtle"}>{c.extras ? `+ ${gbp(c.extras)}` : "No extras"}</dd>
        </div>
        <div className={cn(line, "border-t border-line pt-3")}>
          <dt className="font-semibold text-heading">Contract value</dt>
          <dd className="text-[16px] font-semibold text-heading">{c.contract === null ? notRecorded : gbp(c.contract)}</dd>
        </div>
        <div className={line}>
          <dt className="text-muted-foreground">
            Received
            {c.deposits && c.deposits !== c.received ? <span className="text-subtle"> · incl. {gbp(c.deposits)} deposit</span> : c.deposits ? <span className="text-subtle"> · deposit</span> : null}
          </dt>
          <dd className={c.paymentsCount ? "font-medium text-heading" : "text-subtle"}>{c.paymentsCount ? `− ${gbp(c.received)}` : "None yet"}</dd>
        </div>
      </dl>
      <div className="mt-2 border-t border-line pt-4">
        <div className="flex items-end justify-between gap-4">
          <span className="pb-1 text-[14px] font-medium text-muted-foreground">Remaining balance</span>
          {c.paidInFull ? (
            <span className="inline-flex items-center gap-1.5 text-[20px] font-semibold text-good-fg" data-testid="paid-in-full">
              <Check className="size-5" aria-hidden /> Paid in full
            </span>
          ) : (
            <span className="text-[26px] font-semibold leading-none tracking-[-0.02em] text-heading tabular" data-testid="remaining">
              {c.remaining === null ? <span className="text-[16px] font-medium text-warn-fg">Not recorded</span> : gbp(c.remaining)}
            </span>
          )}
        </div>
        {c.contract ? (
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-surface-3" role="img" aria-label={`${gbp(c.received)} of ${gbp(c.contract)} received`}>
            <div className="h-full rounded-full bg-status-green transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
          </div>
        ) : null}
        {c.overpaid ? <p className="mt-2 text-[13.5px] font-medium text-warn-fg">{gbp(c.overpaid)} more received than the contract value</p> : null}
        {c.pending.count ? (
          <p className="mt-3 text-[13.5px] text-muted-foreground">
            <span className="font-semibold text-warn-fg">{plural(c.pending.count, "extra")} awaiting approval</span> · {gbp(c.pending.amount)}, not included above
          </p>
        ) : null}
        {c.vat === "not_set_up" ? <p className="mt-3 text-[13px] text-subtle">VAT isn&apos;t set up in Settings, so figures are shown as entered.</p> : null}
      </div>
    </section>
  );
}

/* --------------------------------- On site -------------------------------- */

function OnSite({ job: j, onSection, wide }: { job: Job; onSection: (s: ProjectSection) => void; wide: boolean }) {
  const { data, can, org } = useStore();
  const ui = useUI();
  const today = todayKey();
  const people = new Map(data.people.map((p) => [p.id, p]));
  const bookings = data.bookings as Booking[];
  const team = projectTeam(j, bookings);
  const days = LIVE(j) ? upcomingDays(j, bookings, today, { limit: 8, horizon: 60 }) : [];
  const onDay = days.find((d) => d.personIds.length);
  const isToday = onDay?.date === today;
  const logisticsOn = logisticsEnabled(org);
  const logistics = logisticsFor(bookings, j.id);
  const manage = can("schedule.manage") && canAllocateTo(j);
  const [assign, setAssign] = React.useState(false);
  const firstNames = (ids: string[]) => ids.map((id) => firstName(people.get(id)?.name ?? "Someone")).join(", ");
  const coming = logisticsOn ? (["delivery", "waste"] as const).map((k) => ({ k, b: logistics[k] })).filter((x) => x.b && x.b.date >= today) : [];
  const showLogisticsCol = logisticsOn && LIVE(j) && (coming.length > 0 || (can("schedule.manage") && !logisticsBlockedReason(j)));

  const title = !LIVE(j) || (!onDay && team.length) ? "Team" : isToday ? "On site today" : onDay ? `Next on site · ${relativeDay(onDay.date, today)}` : "On site";
  // Nobody booked ahead (e.g. snagging after the fit): show the team who worked on it instead of "nobody".
  const who = onDay ? onDay.personIds : team.map((t) => t.personId);

  return (
    <section className={PANEL} aria-label="On site" data-testid="overview-team">
      <Eyebrow action={manage ? <GoLink onClick={() => ui.openForm({ form: "team", jobId: j.id })}>{team.length ? "Edit team" : "Allocate team"}</GoLink> : null}>{title}</Eyebrow>
      <div className={cn("grid gap-6", showLogisticsCol && wide && "md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] md:gap-10")}>
        <div className="min-w-0">
          {who.length ? (
            <ul className="flex flex-col gap-1">
              {who.map((pid) => {
                const p = people.get(pid);
                const t = team.find((x) => x.personId === pid);
                const b = onDay ? bookings.find((x) => x.jobId === j.id && x.personIds.includes(pid) && x.date <= onDay.date && (x.endDate ?? x.date) >= onDay.date) : undefined;
                return (
                  <li key={pid} className="flex items-center gap-3 py-1.5">
                    <Avatar name={p?.name ?? "Someone"} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-heading">{p?.name ?? "Someone"}</span>
                      <span className="block truncate text-[13.5px] text-subtle">
                        {[b?.startTime ? `From ${b.startTime}` : null, t ? (t.mode === "full" ? "Full project" : allocationSummary(t, formatDayShort)) : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {p?.phone ? (
                      <a href={tel(p.phone)} aria-label={`Call ${p.name}`} title={`Call ${p.name}`} className="grid size-10 shrink-0 place-items-center rounded-md text-subtle ring-1 ring-inset ring-line transition-colors duration-150 hover:bg-surface-2 hover:text-heading active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-9">
                        <Phone className="size-4" aria-hidden />
                      </a>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-col items-start gap-3">
              <p className="flex items-center gap-2 text-[15px] font-semibold text-warn-fg">
                <UsersRound className="size-4" aria-hidden /> {LIVE(j) && j.startDate ? "Nobody allocated yet" : "Unassigned"}
              </p>
              {manage && j.startDate ? (
                <button type="button" onClick={() => ui.openForm({ form: "team", jobId: j.id })} className={BTN_SECONDARY}>
                  <UsersRound className="size-4" aria-hidden /> Allocate team
                </button>
              ) : null}
            </div>
          )}
        </div>
        {showLogisticsCol ? (
          <div className={cn("min-w-0", !wide && "border-t border-line pt-5", wide && "border-t border-line pt-5 md:border-l md:border-t-0 md:pl-10 md:pt-0")}>
            <h3 className="mb-2 text-[13px] font-semibold text-muted-foreground">Coming up</h3>
            {coming.length ? (
              <ul className="flex flex-col gap-2.5" data-testid="coming-up">
                {coming.map(({ k, b }) => {
                  const Icon = k === "delivery" ? Truck : Recycle;
                  return (
                    <li key={k} className="flex items-start gap-3 text-[14.5px]">
                      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-md bg-surface-2 text-muted-foreground ring-1 ring-inset ring-line">
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block font-medium text-heading">
                          {k === "delivery" ? "Delivery" : "Waste collection"} · {relativeDay(b!.date, today)}
                          {b!.startTime ? <span className="font-normal text-muted-foreground"> · {formatTimeRange(b!.startTime, b!.endTime)}</span> : null}
                        </span>
                        {b!.personIds.length ? <span className="block text-muted-foreground">{firstNames(b!.personIds)}</span> : <span className="block font-semibold text-warn-fg">Unassigned</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-[14.5px] text-subtle">No delivery or collection booked.</p>
            )}
            {can("schedule.manage") && !logisticsBlockedReason(j) ? (
              <button type="button" onClick={() => setAssign(true)} className="mt-3 inline-flex h-9 items-center rounded-md px-2 -ml-2 text-[13.5px] font-semibold text-muted-foreground transition-colors duration-150 hover:bg-surface-3 hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {coming.length ? "Change" : "Book delivery or collection"}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {assign ? <EditLogisticsDialog job={j} onClose={() => setAssign(false)} /> : null}
      {LIVE(j) && team.length && !onDay ? <p className="mt-3 text-[13.5px] text-subtle">Nobody is booked on site in the coming weeks. <button type="button" className="font-semibold text-heading hover:underline" onClick={() => onSection("schedule")}>See the schedule</button></p> : null}
    </section>
  );
}

/* ----------------------------- Needs attention ----------------------------- */

const DOT: Record<AttentionItem["kind"], string> = {
  no_dates: "bg-status-amber",
  unassigned: "bg-status-amber",
  logistics: "bg-status-amber",
  logistics_unassigned: "bg-status-amber",
  overdue_tasks: "bg-status-red",
  materials: "bg-status-amber",
  extras: "bg-status-blue",
  handover: "bg-status-blue",
  site: "bg-status-grey",
};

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
    <section className={PANEL} aria-label="Needs attention">
      <Eyebrow>
        Needs attention
        {items.length ? <span className="min-w-5 rounded-full bg-surface-3 px-1.5 text-center text-[12px] font-semibold normal-case leading-5 tracking-normal text-heading tabular">{items.length}</span> : null}
      </Eyebrow>
      {items.length ? (
        <ul className="-my-1 divide-y divide-line" data-testid="attention">
          {items.map((it) => {
            const [head, ...tail] = it.text.split(/ — |: /);
            return (
              <li key={it.kind} className="flex items-center gap-3 py-3">
                <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[it.kind])} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-heading">{head}</span>
                  {tail.length ? <span className="block text-[13.5px] text-muted-foreground">{tail.join(" · ")}</span> : null}
                </span>
                {action(it)}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex items-center gap-2.5 text-[15px] text-muted-foreground" data-testid="all-clear">
          <span aria-hidden className="grid size-6 place-items-center rounded-full bg-emerald-500/12">
            <Check className="size-3.5 text-good-fg" />
          </span>
          Nothing needs attention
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
  return (
    <section className={PANEL} aria-label="Latest from site" data-testid="latest-from-site">
      <Eyebrow action={u ? <GoLink onClick={() => onSection("updates")}>All activity</GoLink> : null}>Latest from site</Eyebrow>
      {u ? (
        <div className="flex flex-col gap-4 sm:flex-row">
          {photo ? (
            <button type="button" onClick={() => onSection("updates")} className="group relative block aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-surface-2 ring-1 ring-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:aspect-auto sm:h-[148px] sm:w-[148px]" aria-label="Open the photos in Activity">
              <img src={fileUrl(photo.id, { thumb: photo.hasThumb })} alt={photo.description || "Photo from site"} className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02] motion-reduce:transition-none" />
              {photos.length > 1 ? (
                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[12px] font-semibold text-white">
                  <Camera className="size-3" aria-hidden /> {photos.length}
                </span>
              ) : null}
            </button>
          ) : null}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <Avatar name={u.authorName} size={28} />
              <span className="min-w-0 text-[14px]">
                <span className="font-semibold text-heading">{u.authorName}</span>
                <span className="text-subtle"> · {relativeDay(entryDateOf(u), today)}</span>
              </span>
            </div>
            {u.note ? <p className="mt-2.5 line-clamp-5 whitespace-pre-wrap text-[15px] leading-relaxed text-heading">{u.note}</p> : null}
            {u.progress ? (
              <p className="mt-2 inline-flex items-center gap-2 text-[13.5px] text-muted-foreground">
                <span aria-hidden className={cn("size-2 rounded-full", PROGRESS_DOT[u.progress])} /> Progress: {PROGRESS_LABEL[u.progress]}
              </p>
            ) : null}
            {!u.note && !u.progress && photos.length ? <p className="mt-2.5 text-[14.5px] text-muted-foreground">{plural(photos.length, "photo")}</p> : null}
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="flex items-center gap-2.5 text-[15px] text-muted-foreground">
            <NotebookPen className="size-4 text-subtle" aria-hidden /> No updates from site yet
          </p>
          {mayAdd ? (
            <button type="button" onClick={onAdd} className={BTN_SECONDARY}>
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
  const live = LIVE(j) || j.status === "snagging";

  return (
    <div className="flex flex-col gap-5 lg:gap-6">
      <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-6">
        <SchedulePanel job={j} onSection={onSection} onEditDates={onEditDates} onUpdate={() => setUpdate(true)} mayUpdate={notes} />
        {money ? <CommercialPanel job={j} onSection={onSection} /> : <OnSite job={j} onSection={onSection} wide={false} />}
      </div>
      {money ? <OnSite job={j} onSection={onSection} wide /> : null}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-6">
        <NeedsAttention job={j} onSection={onSection} onEditDates={onEditDates} handover={handover} handoverStarted={handoverStarted} />
        <LatestFromSite job={j} onSection={onSection} onAdd={() => setUpdate(true)} mayAdd={notes} />
      </div>
      {update ? <AddUpdateDialog jobId={j.id} jobTitle={j.title} showProgress={live} onClose={() => setUpdate(false)} onSaved={refresh} /> : null}
    </div>
  );
}
