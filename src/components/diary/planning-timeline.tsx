"use client";

/**
 * The Calendar's planning timeline (desktop and tablet): one horizontally
 * aligned calendar with up to two stacked sections, in ONE scroll area (dates
 * stay pinned at the top, names pinned on the left).
 *
 *  - Project schedule: each live project across its PLANNED start → finish
 *    dates, read straight from the project (nothing is copied into the calendar,
 *    so nothing can be duplicated and no one's time is reserved). Dashed
 *    outline = planned; projects with nobody allocated in view say so in words.
 *  - Team allocation: the existing team rows (people down the side, their real
 *    allocations, leave, free days and clashes), unchanged.
 *
 * Display "projects", "team" or "combined" picks the sections; Week or Month
 * just changes the columns. Both sections share one column template and one
 * scroll container, so dates always line up.
 */
import { useStore } from "@/lib/store/store";
import * as React from "react";
import { AlertTriangle, CalendarRange, ChevronDown, Recycle, Truck, UsersRound } from "lucide-react";
import { logisticsEnabled } from "@/lib/logistics";
import { addDays, formatDayLong, formatDayShort } from "@/lib/dates";
import { calendarDays } from "@/lib/extensions";
import { allocatedIn, layoutSegments, plannedProjects, undatedLiveProjects, type Conflict, type DiaryDisplay, type DiaryPeriod, type PlannedProject } from "@/lib/diary";
import type { Absence, Booking, Job, Person } from "@/lib/types";
import { cn } from "@/lib/utils";
import { jobTone } from "@/components/common/people";
import { TeamView } from "./team-view";
import { LABEL_W, dayCols, dayColsMinWidth, dayNum, dayShade, dow, projectHeading } from "./shared";

const isWeekend = (d: string) => [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
const isMonday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() === 1;
const jobTown = (j: Job) => (j.siteAddress ? j.siteAddress.split(",").map((x) => x.trim()).filter((x) => !/^[A-Z]{1,2}\d/.test(x)).at(-1) : "") || j.location;

export function PlanningTimeline({
  period,
  display,
  days,
  today,
  bookings,
  allBookings,
  absences,
  jobs,
  people,
  team,
  conflicts,
  manage,
  showUnassigned,
  onOpen,
  onOpenProject,
  onAdd,
  onMove,
  onDay,
  height,
  fit = false,
}: {
  period: DiaryPeriod;
  display: DiaryDisplay;
  days: string[];
  today: string;
  /** Allocations shown in the team section (after the person filter). */
  bookings: Booking[];
  /** Every allocation, to tell whether a project has anyone on it. */
  allBookings: Booking[];
  absences: Absence[];
  jobs: Map<string, Job>;
  people: Map<string, Person>;
  team: Person[];
  conflicts: Conflict[];
  manage: boolean;
  showUnassigned: boolean;
  onOpen: (b: Booking) => void;
  onOpenProject: (jobId: string) => void;
  onAdd: (day: string, personId?: string) => void;
  onMove: (bookingId: string, opts: { shift: number; from: string | null; to: string | null }) => void;
  onDay: (day: string) => void;
  /** Fills the screen below the toolbar (desktop), so the page itself never scrolls as well. */
  height?: number;
  /** Month only: squeeze the whole month into the screen instead of scrolling sideways. */
  fit?: boolean;
}) {
  const month = period === "month";
  // Readable columns by default: a month scrolls sideways with the names fixed, unless "Fit month" is on.
  const fitMonth = month && fit;
  const cols = dayCols(days, month, fitMonth);
  const minWidth = LABEL_W + dayColsMinWidth(days, month, fitMonth);
  const [open, setOpen] = React.useState({ projects: true, team: true });
  const showProjects = display !== "team";
  const showTeam = display !== "projects";
  const projects = plannedProjects(jobs.values(), days[0], days[days.length - 1]);
  const undated = showProjects ? undatedLiveProjects(jobs.values()) : [];

  return (
    <section aria-label="Calendar" data-calendar-scroll className="flex min-h-[420px] flex-col overflow-hidden rounded-lg bg-card ring-1 ring-line" style={height ? { height } : { maxHeight: "calc(100dvh - 190px)" }}>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain [scrollbar-gutter:stable]">
      <div style={{ minWidth }} className="relative">
        <Header days={days} today={today} cols={cols} month={month} fit={fitMonth} onDay={onDay} label={display === "projects" ? `${projects.length} ${projects.length === 1 ? "project" : "projects"}` : `${team.length} people`} />

        {showProjects ? (
          <>
            {display === "combined" ? <SectionLabel icon={CalendarRange} title="Project schedule" hint="Planned dates — not a booking" open={open.projects} count={projects.length} onToggle={() => setOpen((o) => ({ ...o, projects: !o.projects }))} /> : null}
            {display === "combined" && !open.projects ? null : projects.length ? (
              projects.map((p) => <ProjectRow key={p.job.id} p={p} days={days} today={today} cols={cols} month={month} allocated={allocatedIn(p.job.id, allBookings, days[0], days[days.length - 1])} onOpen={() => onOpenProject(p.job.id)} />)
            ) : (
              <p className="sticky left-0 w-max border-b border-grid px-4 py-3.5 text-[14px] text-muted-foreground">No live projects planned {month ? "this month" : "this week"}. Projects appear here from their start and finish dates.</p>
            )}
            {undated.length && !(display === "combined" && !open.projects) ? (
              <p className="sticky left-0 w-max max-w-[min(100%,900px)] border-b border-grid px-4 py-2 text-[13px] text-subtle">
                {undated.length} live {undated.length === 1 ? "project has" : "projects have"} no planned dates yet:{" "}
                {undated.slice(0, 4).map((j, i) => (
                  <React.Fragment key={j.id}>
                    {i ? ", " : ""}
                    <button type="button" onClick={() => onOpenProject(j.id)} className="font-medium text-foreground underline-offset-2 hover:underline">
                      {j.title}
                    </button>
                  </React.Fragment>
                ))}
                {undated.length > 4 ? ` and ${undated.length - 4} more` : ""}
              </p>
            ) : null}
          </>
        ) : null}

        {showTeam ? (
          <>
            {display === "combined" ? <SectionLabel icon={UsersRound} title="Team allocation" hint="Who is working where" open={open.team} count={team.length} onToggle={() => setOpen((o) => ({ ...o, team: !o.team }))} /> : null}
            {display === "combined" && !open.team ? null : <TeamView
              embedded
              cols={cols}
              days={days}
              today={today}
              bookings={bookings}
              absences={absences}
              jobs={jobs}
              people={people}
              team={team}
              conflicts={conflicts}
              manage={manage}
              showUnassigned={showUnassigned}
              onOpen={onOpen}
              onAdd={onAdd}
              onMove={onMove}
              dense={month}
            />}
          </>
        ) : null}
      </div>
      </div>
      <Key display={display} />
    </section>
  );
}

function Header({ days, today, cols, month, fit, label, onDay }: { days: string[]; today: string; cols: string; month: boolean; fit: boolean; label: string; onDay: (d: string) => void }) {
  return (
    <div className="sticky top-0 z-30 grid border-b border-line bg-card" style={{ gridTemplateColumns: `${LABEL_W}px ${cols}` }}>
      <div className="sticky left-0 z-10 flex items-end border-r border-line bg-card px-4 pb-2 text-[12px] font-medium text-subtle">{label}</div>
      {days.map((d) => {
        const isToday = d === today;
        const weekend = isWeekend(d);
        return (
          <h2 key={d} title={formatDayLong(d)} className={cn("relative border-l border-grid first:border-l-0", month && isMonday(d) && "border-l-line", dayShade(d, today))}>
            <button
              type="button"
              onClick={() => onDay(d)}
              aria-label={month ? `Open the week of ${formatDayLong(d)}` : formatDayLong(d)}
              className={cn("flex w-full transition-colors hover:bg-surface-3", month ? "h-[46px] flex-col items-center justify-center gap-0.5" : "h-[46px] items-center gap-2 px-3")}
            >
              <span className={cn("font-medium uppercase tracking-[0.06em]", month ? "text-[10.5px]" : "text-[11.5px]", isToday ? "text-copper-700" : weekend ? "text-subtle/80" : "text-subtle")}>{fit ? dow(d, "narrow") : month ? dow(d).slice(0, 2) : dow(d)}</span>
              <span className={cn("tabular grid place-items-center rounded-md font-semibold", fit ? "h-[22px] min-w-[20px] px-0.5 text-[12.5px]" : month ? "h-[22px] min-w-[22px] px-1 text-[13px]" : "h-6 min-w-6 px-1 text-[15px]", isToday ? "bg-copper-500 text-charcoal" : weekend ? "text-muted-foreground" : "text-heading")}>{dayNum(d)}</span>
              {isToday ? <span className="sr-only">(today)</span> : null}
            </button>
            {isToday ? <span aria-hidden className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-copper-500" /> : null}
          </h2>
        );
      })}
    </div>
  );
}

function SectionLabel({ title, hint, icon: Icon, open, count, onToggle }: { title: string; hint: string; icon?: React.ComponentType<{ className?: string }>; open: boolean; count: number; onToggle: () => void }) {
  return (
    <div className="border-b border-line bg-surface-2">
      <button type="button" onClick={onToggle} aria-expanded={open} className="sticky left-0 flex h-9 items-center gap-2 px-4 text-left hover:text-heading">
        <ChevronDown className={cn("size-3.5 text-subtle transition-transform", !open && "-rotate-90")} aria-hidden />
        {Icon ? <Icon className="size-3.5 text-subtle" /> : null}
        <span className="text-[12.5px] font-semibold text-heading">{title}</span>
        <span className="tabular rounded bg-surface-3 px-1.5 text-[11.5px] font-medium leading-[18px] text-muted-foreground">{count}</span>
        <span className="text-[12.5px] text-subtle">{hint}</span>
      </button>
    </div>
  );
}

/** One project across its planned dates. The name is written on the bar — colour is only a second cue. */
function ProjectRow({ p, days, today, cols, month, allocated, onOpen }: { p: PlannedProject; days: string[]; today: string; cols: string; month: boolean; allocated: boolean; onOpen: () => void }) {
  const { data } = useStore();
  const tone = jobTone(p.job.id);
  // An extended project is drawn as its original plan plus a hatched extension (from the day after the original finish).
  type Part = { kind: "plan" | "ext"; start: string; end: string };
  const parts: Part[] = p.originalEnd ? [{ kind: "plan", start: p.start, end: p.originalEnd }, { kind: "ext", start: addDays(p.originalEnd, 1), end: p.end }] : [{ kind: "plan", start: p.start, end: p.end }];
  const seg = layoutSegments(parts, days, (x) => [x.start, x.end]).segments.map((s) => ({ ...s, lane: 0 }));
  const extDays = p.originalEnd ? calendarDays(p.originalEnd, p.end) : 0;
  const dates = p.start === p.end ? formatDayShort(p.start) : `${formatDayShort(p.start)} – ${formatDayShort(p.end)}`;
  const town = jobTown(p.job);
  const head = projectHeading(p.job, data.locations);
  const label = `${town ? `${town}: ` : ""}${p.job.title}, ${p.job.customerName}. Planned ${dates}${p.originalEnd ? ` (extended from ${formatDayShort(p.originalEnd)})` : ""}.${allocated ? "" : " No one allocated in this period."}`;
  return (
    <div className="group/row grid border-b border-grid" style={{ gridTemplateColumns: `${LABEL_W}px ${cols}` }}>
      <button type="button" onClick={onOpen} title={`${head.primary}${head.secondary ? ` · ${head.secondary}` : ""} · ${p.job.customerName}`} className="sticky left-0 z-20 flex min-w-0 items-center gap-2.5 border-r border-line bg-card px-4 py-1.5 text-left transition-colors hover:bg-[color-mix(in_srgb,var(--color-card),black_2%)]" aria-label={`Open ${p.job.title}`}>
        <span aria-hidden className={cn("h-6 w-[3px] shrink-0 rounded-full", tone.dot)} />
        <span className="min-w-0">
          <span className="block truncate text-[13.5px] font-semibold leading-tight text-heading">{head.primary}</span>
          <span className="block truncate text-[12px] leading-tight text-subtle">{head.secondary ? `${head.secondary} · ${p.job.customerName}` : p.job.customerName}</span>
        </span>
      </button>
      <div className="relative grid" style={{ gridColumn: `2 / span ${days.length}`, gridTemplateColumns: cols, gridTemplateRows: month ? "minmax(38px, auto)" : "minmax(42px, auto)" }}>
        {days.map((d, i) => (
          <div key={d} style={{ gridColumn: i + 1, gridRow: 1 }} className={cn("border-l border-grid first:border-l-0", month && isMonday(d) && "border-l-line", dayShade(d, today))} />
        ))}
        {seg.map((s) =>
          s.item.kind === "ext" ? (
            <div key={`x${s.col}`} className="relative z-10 py-[5px] pr-[3px]" style={{ gridColumn: `${s.col + 1} / span ${s.span}`, gridRow: 1 }}>
              <button
                type="button"
                onClick={onOpen}
                title={`${p.job.title}: extended by ${extDays} day${extDays === 1 ? "" : "s"} (originally finishing ${formatDayShort(p.originalEnd!)})`}
                aria-label={`${p.job.title} extension, ${extDays} days, originally finishing ${formatDayShort(p.originalEnd!)}`}
                className={cn("@container relative flex h-full w-full min-w-0 items-center overflow-hidden rounded-r-[5px] border border-dashed border-l-0 px-2 text-left [background-image:repeating-linear-gradient(135deg,transparent_0_6px,rgb(0_0_0/0.06)_6px_12px)]", tone.card, s.continuesAfter && "rounded-r-none border-r-0")}
                style={{ borderColor: "rgb(0 0 0 / 0.16)" }}
              >
                <span className={cn("truncate text-[12px] font-semibold @max-[44px]:sr-only", tone.text)}>+{extDays}d extension</span>
              </button>
            </div>
          ) : (
          <div key={s.col} className={cn("relative z-10 py-[5px]", p.originalEnd && !s.continuesAfter ? "pl-[3px]" : "px-[3px]")} style={{ gridColumn: `${s.col + 1} / span ${s.span}`, gridRow: 1 }}>
            <button
              type="button"
              onClick={onOpen}
              title={label}
              aria-label={label}
              className={cn(
                "@container relative flex h-full w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-[5px] border border-dashed pl-3 pr-2 text-left transition-shadow hover:shadow-[0_1px_2px_rgb(17_17_17/0.06),0_2px_6px_-2px_rgb(17_17_17/0.08)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-copper-500",
                tone.card,
                s.continuesBefore && "rounded-l-none border-l-0",
                (s.continuesAfter || p.originalEnd) && "rounded-r-none border-r-0",
              )}
              style={{ borderColor: "rgb(0 0 0 / 0.16)" }}
            >
              {s.continuesBefore ? null : <span aria-hidden className={cn("absolute inset-y-0 left-0 w-[3px]", tone.bar)} />}
              <span className={cn("min-w-0 flex-1 truncate leading-tight", month ? "text-[12px]" : "text-[12.5px]", tone.text)}>
                <span className="font-semibold">{head.primary}</span>
                {head.secondary ? <span className="font-normal opacity-80"> · {head.secondary}</span> : null}
              </span>
              {allocated ? null : (
                <span className="inline-flex shrink-0 items-center gap-1 rounded bg-white/85 px-1.5 py-px text-[11px] font-semibold text-warn-fg ring-1 ring-warning/40 @max-[150px]:px-1">
                  <AlertTriangle className="size-3" aria-hidden />
                  <span className="@max-[150px]:sr-only">No one allocated</span>
                </span>
              )}
            </button>
          </div>
          ),
        )}
      </div>
    </div>
  );
}

function Key({ display }: { display: DiaryDisplay }) {
  const sw = "inline-block h-2.5 w-4 shrink-0 rounded-[3px]";
  const { org } = useStore();
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-card px-4 py-1.5 text-[12px] text-subtle">
      {display !== "team" ? (
        <>
          <span className="inline-flex items-center gap-1.5">
            <span className={cn(sw, "border border-dashed border-black/25 bg-surface-3")} /> Planned project dates
          </span>
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="size-3 text-warn-fg" /> No one allocated
          </span>
        </>
      ) : null}
      {display !== "projects" ? (
        <>
          <span className="inline-flex items-center gap-1.5">
            <span className={cn(sw, "relative overflow-hidden bg-surface-3")}><span className="absolute inset-y-0 left-0 w-[3px] bg-subtle" /></span> {logisticsEnabled(org) ? "Installation" : "Allocation"}, in its project&apos;s colour
          </span>
          {logisticsEnabled(org) ? (
            <span className="inline-flex items-center gap-1.5">
              <span className={cn(sw, "relative overflow-hidden bg-card ring-1 ring-inset ring-line-strong")}><span className="absolute inset-y-0 left-0 w-[3px] bg-subtle" /></span>
              <Truck className="size-3" aria-hidden /> Delivery · <Recycle className="size-3" aria-hidden /> Waste collection (white, same project colour)
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5">
            <span className={cn(sw, "bg-[#f3f0fa] ring-1 ring-inset ring-[#e0d9f3]")} /> Holiday or unavailable
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className={cn(sw, "bg-card ring-2 ring-inset ring-destructive/70")} /> Clash
          </span>
          <span className="ml-auto hidden xl:inline">Drag along a row to move · onto another person to reassign</span>
        </>
      ) : null}
    </div>
  );
}
