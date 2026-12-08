"use client";

/**
 * The Diary on a phone (and the installed app): the same Week/Month and
 * Projects/Team/Combined choices, laid out for a small screen rather than a
 * shrunken desktop grid.
 *
 *  - Week · Team: "Who's where" — one day at a time (the existing phone view).
 *  - Week · Projects: the live projects running this week, as cards with their
 *    planned dates and whether anyone is allocated.
 *  - Week · Combined: both, as two collapsible sections.
 *  - Month: a compact calendar (project-colour marks per day, with a count) and
 *    the selected day's projects and/or team underneath.
 */
import { useStore } from "@/lib/store/store";
import * as React from "react";
import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import { formatDayLong, formatDayShort, weekStart } from "@/lib/dates";
import { allocatedIn, monthWeeks, plannedProjects, type DiaryDisplay, type DiaryPeriod, type PlannedProject } from "@/lib/diary";
import { bookingEndDate } from "@/lib/schedule";
import type { Absence, Booking, Job, Person } from "@/lib/types";
import { cn } from "@/lib/utils";
import { jobTone } from "@/components/common/people";
import { WhoWhere } from "./who-where";
import { dayNum, projectHeading } from "./shared";

export function MobilePlanner({
  period,
  display,
  anchor,
  today,
  weekDays,
  bookings,
  absences,
  jobs,
  team,
  manage,
  onDay,
  onOpen,
  onJob,
  onAdd,
}: {
  period: DiaryPeriod;
  display: DiaryDisplay;
  /** The selected day. */
  anchor: string;
  today: string;
  /** Mon–Sun of the selected day's week. */
  weekDays: string[];
  bookings: Booking[];
  absences: Absence[];
  jobs: Map<string, Job>;
  team: Person[];
  manage: boolean;
  onDay: (d: string) => void;
  onOpen: (b: Booking) => void;
  onJob: (jobId: string) => void;
  onAdd: (day: string, personId?: string) => void;
}) {
  const day = weekDays.includes(anchor) ? anchor : weekDays.includes(today) ? today : weekDays[0];
  const weekBookings = bookings.filter((b) => b.date <= weekDays[6] && bookingEndDate(b) >= weekDays[0]);
  const showProjects = display !== "team";
  const showTeam = display !== "projects";
  const [from, to] = period === "month" ? [day, day] : [weekDays[0], weekDays[6]];
  const projects = plannedProjects(jobs.values(), from, to);

  const projectList = (
    <ProjectCards
      projects={projects}
      bookings={bookings}
      from={from}
      to={to}
      empty={period === "month" ? `No live projects planned on ${formatDayLong(day)}.` : "No live projects planned this week."}
      onJob={onJob}
    />
  );
  const teamList = (
    <WhoWhere days={weekDays} today={today} day={day} onDay={onDay} bookings={weekBookings} absences={absences} jobs={jobs} team={team} manage={manage} onOpen={onOpen} onJob={onJob} onAdd={onAdd} />
  );

  return (
    <div className="flex flex-col gap-3">
      {period === "month" ? <MonthGrid anchor={anchor} today={today} selected={day} display={display} jobs={jobs} bookings={bookings} onDay={onDay} /> : null}
      {display === "combined" ? (
        <>
          <Collapsible title="Project schedule" count={projects.length} defaultOpen>
            {projectList}
          </Collapsible>
          <Collapsible title="Team allocation" defaultOpen>
            {teamList}
          </Collapsible>
        </>
      ) : showProjects ? (
        <section aria-label="Project schedule">
          <h2 className="mb-2 text-[15px] font-semibold text-heading">{period === "month" ? `Projects on ${formatDayLong(day)}` : "Projects this week"}</h2>
          {projectList}
        </section>
      ) : showTeam ? (
        teamList
      ) : null}
    </div>
  );
}

function Collapsible({ title, count, defaultOpen, children }: { title: string; count?: number; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(!!defaultOpen);
  return (
    <section aria-label={title}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex h-11 w-full items-center gap-2 rounded-lg px-1 text-left">
        <ChevronDown className={cn("size-4 text-subtle transition-transform", !open && "-rotate-90")} aria-hidden />
        <span className="text-[15.5px] font-semibold text-heading">{title}</span>
        {count !== undefined ? <span className="tabular text-[14px] text-subtle">{count}</span> : null}
      </button>
      {open ? <div className="mt-1">{children}</div> : null}
    </section>
  );
}

/** Planned projects as cards: name first (never colour alone), customer, planned dates, allocation status. */
function ProjectCards({ projects, bookings, from, to, empty, onJob }: { projects: PlannedProject[]; bookings: Booking[]; from: string; to: string; empty: string; onJob: (id: string) => void }) {
  const { data } = useStore();
  if (!projects.length) return <p className="rounded-xl bg-card px-4 py-3 text-[15px] text-muted-foreground ring-1 ring-line">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {projects.map((p) => {
        const tone = jobTone(p.job.id);
        const allocated = allocatedIn(p.job.id, bookings, from, to);
        return (
          <li key={p.job.id}>
            <button type="button" onClick={() => onJob(p.job.id)} className={cn("relative flex w-full items-center gap-3 overflow-hidden rounded-xl border border-dashed border-black/15 py-3 pl-4 pr-3 text-left", tone.card)}>
              <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", tone.bar)} />
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate text-[16px] font-semibold leading-snug", tone.text)}>{projectHeading(p.job, data.locations).primary}</span>
                <span className="block truncate text-[14px] text-muted-foreground">{[projectHeading(p.job, data.locations).secondary, p.job.customerName].filter(Boolean).join(" · ")}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13.5px] text-subtle">
                  <span>Planned {p.start === p.end ? formatDayShort(p.start) : `${formatDayShort(p.start)} – ${formatDayShort(p.end)}`}</span>
                  {p.originalEnd ? <span className="font-semibold text-amber-800">Extended (was {formatDayShort(p.originalEnd)})</span> : null}
                  {allocated ? null : (
                    <span className="inline-flex items-center gap-1 font-semibold text-warn-fg">
                      <AlertTriangle className="size-3.5" aria-hidden /> No one allocated
                    </span>
                  )}
                </span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-subtle" aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Compact month: a mark per project running that day (in its colour), allocations counted. Tap a day for detail below. */
function MonthGrid({ anchor, today, selected, display, jobs, bookings, onDay }: { anchor: string; today: string; selected: string; display: DiaryDisplay; jobs: Map<string, Job>; bookings: Booking[]; onDay: (d: string) => void }) {
  const month = anchor.slice(0, 7);
  const weeks = monthWeeks(anchor);
  const all = plannedProjects(jobs.values(), weeks[0][0], weeks.at(-1)![6]);
  return (
    <section aria-label="Month" className="rounded-xl bg-card p-2 ring-1 ring-line">
      <div className="grid grid-cols-7 text-center text-[11.5px] font-semibold uppercase tracking-[0.04em] text-subtle">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i} className="py-1">
            {d}
          </span>
        ))}
      </div>
      {weeks.map((w) => (
        <div key={w[0]} className="grid grid-cols-7">
          {w.map((d) => {
            const running = display !== "team" ? all.filter((p) => p.start <= d && p.end >= d) : [];
            const people = display !== "projects" ? new Set(bookings.filter((b) => b.date <= d && bookingEndDate(b) >= d).flatMap((b) => b.personIds)).size : 0;
            const inMonth = d.slice(0, 7) === month;
            const isSel = d === selected;
            return (
              <button
                key={d}
                type="button"
                onClick={() => onDay(d)}
                aria-pressed={isSel}
                aria-label={`${formatDayLong(d)}${running.length ? `, ${running.length} ${running.length === 1 ? "project" : "projects"}` : ""}${people ? `, ${people} ${people === 1 ? "person" : "people"} working` : ""}`}
                className={cn("flex h-[52px] flex-col items-center justify-start gap-1 rounded-lg pt-1.5", isSel ? "bg-copper-500/10 ring-1 ring-copper-500/50" : "active:bg-surface-2", !inMonth && "opacity-45")}
              >
                <span className={cn("tabular grid size-6 place-items-center rounded-full text-[13.5px] font-semibold", d === today ? "bg-copper-500 text-charcoal" : "text-heading")}>{dayNum(d)}</span>
                <span className="flex h-2 items-center gap-0.5">
                  {running.slice(0, 3).map((p) => (
                    <span key={p.job.id} className={cn("size-1.5 rounded-full", jobTone(p.job.id).dot)} />
                  ))}
                  {running.length > 3 ? <span className="text-[9px] font-bold leading-none text-subtle">+</span> : null}
                  {!running.length && people ? <span className="tabular text-[10.5px] font-semibold leading-none text-subtle">{people}</span> : null}
                </span>
              </button>
            );
          })}
        </div>
      ))}
      <p className="px-1 pt-1 text-[12.5px] text-subtle">Week of {formatDayShort(weekStart(selected))} · tap a day for detail</p>
    </section>
  );
}
