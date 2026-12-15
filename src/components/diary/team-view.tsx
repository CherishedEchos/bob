"use client";

/**
 * Team: one row per person, one column per day. Shows where everyone is, who's
 * free (and for which half of the day), leave, clashes, and work still needing
 * someone. Drag a block along a row to move it, or to another row to hand it
 * over; nothing is saved until the clash check passes or the planner confirms.
 *
 * The Unassigned row also shows scheduled live projects that nobody is allocated
 * to (read from the project's own dates, labelled Unassigned), so a project is on
 * the calendar whether or not anyone has been booked on it. Choosing one opens
 * Allocate Resource for that project; it is never itself a booking.
 */
import * as React from "react";
import { AlertTriangle, Plus, UsersRound } from "lucide-react";
import { formatDayLong } from "@/lib/dates";
import { availability, byStartTime, layoutSegments, liveAbsence, personLabel, type Conflict, type PlannedProject } from "@/lib/diary";
import { LABEL_W, dayShade } from "./shared";
import { bookingEndDate } from "@/lib/schedule";
import type { Absence, Booking, Job, Person } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "@/components/common/people";
import { BookingBlock, LeaveBlock, UnassignedProjectBlock, dayNum, dow, firstName, grabbedDay, shiftBetween } from "./shared";

type Item = { kind: "booking"; b: Booking } | { kind: "leave"; a: Absence } | { kind: "project"; p: PlannedProject };
type Drag = { id: string; from: string | null; grabbed: string };
const UNASSIGNED = "__unassigned";
const EVERYONE = "__everyone";

export function TeamView({
  days,
  today,
  bookings,
  absences,
  jobs,
  people,
  team,
  conflicts,
  manage,
  onOpen,
  onAdd,
  onMove,
  embedded,
  cols: colsIn,
  showUnassigned = true,
  unassignedProjects = [],
  onProject,
  dense,
}: {
  days: string[];
  today: string;
  bookings: Booking[];
  absences: Absence[];
  jobs: Map<string, Job>;
  people: Map<string, Person>;
  team: Person[];
  conflicts: Conflict[];
  manage: boolean;
  onOpen: (b: Booking) => void;
  onAdd: (day: string, personId?: string) => void;
  onMove: (bookingId: string, opts: { shift: number; from: string | null; to: string | null }) => void;
  /** Inside the Calendar's shared planning timeline: rows only (the timeline draws the header, scroll and key). */
  embedded?: boolean;
  /** Column template shared with the project schedule, so both sections line up. */
  cols?: string;
  showUnassigned?: boolean;
  /** Month: narrower columns, so blocks show one line. */
  dense?: boolean;
  /** Scheduled live projects with nobody allocated in view (shown in the Unassigned row). */
  unassignedProjects?: PlannedProject[];
  /** Choosing an unassigned project (Allocate Resource for Admins, otherwise the project). */
  onProject?: (p: PlannedProject, day: string) => void;
}) {
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const [over, setOver] = React.useState<string | null>(null);
  const cols = colsIn ?? days.map((d) => (isWeekend(d) ? "minmax(0,0.72fr)" : "minmax(0,1fr)")).join(" ");
  // A project allocation with nobody on it is unassigned; a calendar entry with nobody on it is for everyone.
  const unassigned = showUnassigned ? bookings.filter((b) => !b.personIds.length && !b.title) : [];
  const openProjects = showUnassigned ? unassignedProjects : [];
  const everyone = showUnassigned ? bookings.filter((b) => !b.personIds.length && !!b.title) : [];
  const staff = team.filter((p) => p.kind === "employee");
  const subs = team.filter((p) => p.kind === "subcontractor");

  const rowProps = { days, today, cols, jobs, people, bookings, absences, conflicts, manage, onOpen, onAdd, onMove, drag, setDrag, over, setOver, dense };
  const rows = (
    <>
      {everyone.length ? <Row {...rowProps} rowId={EVERYONE} items={everyone.map((b) => ({ kind: "booking", b }))} label={<EveryoneLabel n={everyone.length} />} /> : null}
      {unassigned.length || openProjects.length ? (
        <Row
          {...rowProps}
          rowId={UNASSIGNED}
          items={[...openProjects.map((p): Item => ({ kind: "project", p })), ...unassigned.map((b): Item => ({ kind: "booking", b }))]}
          label={<UnassignedLabel n={unassigned.length} projects={new Set(openProjects.map((p) => p.job.id)).size} />}
          tone="unassigned"
          onProject={onProject}
        />
      ) : null}
      {staff.length ? <GroupLabel count={staff.length}>Staff</GroupLabel> : null}
      {staff.map((p) => (
        <Row key={p.id} {...rowProps} rowId={p.id} person={p} items={itemsFor(p.id, bookings, absences)} label={<PersonLabel person={p} />} />
      ))}
      {subs.length ? <GroupLabel count={subs.length}>Subcontractors</GroupLabel> : null}
      {subs.map((p) => (
        <Row key={p.id} {...rowProps} rowId={p.id} person={p} items={itemsFor(p.id, bookings, absences)} label={<PersonLabel person={p} />} />
      ))}
    </>
  );
  if (embedded) return rows;
  return (
    <section aria-label="Team schedule" className="panel overflow-x-auto">
      <div className="min-w-[920px]">
        <div className="sticky top-0 z-20 grid border-b border-line bg-card" style={{ gridTemplateColumns: `224px ${cols}` }}>
          <div className="px-4 py-2.5 text-[13px] font-medium text-subtle">{team.length} people</div>
          {days.map((d) => (
            <h2 key={d} title={formatDayLong(d)} className={cn("flex items-baseline gap-1.5 border-l border-line px-3 py-2.5", d === today && "bg-copper-50/70")}>
              <span className={cn("text-[13px] font-semibold uppercase tracking-[0.04em]", d === today ? "text-copper-600" : "text-subtle")}>{dow(d)}</span>
              <span className={cn("tabular grid h-7 min-w-7 place-items-center rounded-full px-1 text-[17px] font-bold", d === today ? "bg-copper-500 text-charcoal" : "text-heading")}>{dayNum(d)}</span>
            </h2>
          ))}
        </div>

        {rows}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-[13px] text-subtle">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-sm bg-violet-50 ring-1 ring-violet-200" /> Holiday or unavailable
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-sm bg-white ring-2 ring-destructive/70" /> Clash
        </span>
        <span className="hidden lg:inline">· Drag along a row to move, or onto another person to reassign</span>
      </div>
    </section>
  );
}

function itemsFor(personId: string, bookings: Booking[], absences: Absence[]): Item[] {
  return [
    ...absences.filter((a) => a.personId === personId && liveAbsence(a)).map((a) => ({ kind: "leave" as const, a })),
    ...bookings.filter((b) => b.personIds.includes(personId)).map((b) => ({ kind: "booking" as const, b })),
  ];
}

const range = (i: Item): [string, string] => (i.kind === "leave" ? [i.a.startDate, i.a.endDate] : i.kind === "project" ? [i.p.start, i.p.end] : [i.b.date, bookingEndDate(i.b)]);
// Leave first, then unassigned projects (by start), then bookings by time.
const rank = (i: Item) => (i.kind === "leave" ? 0 : i.kind === "project" ? 1 : 2);
const order = (x: Item, y: Item) =>
  rank(x) - rank(y) || (x.kind === "project" && y.kind === "project" ? x.p.start.localeCompare(y.p.start) : x.kind === "booking" && y.kind === "booking" ? byStartTime(x.b, y.b) : 0);
const isWeekend = (d: string) => [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());

function GroupLabel({ children, count }: { children: React.ReactNode; count?: number }) {
  return (
    <div className="border-b border-line bg-surface-2">
      <div className="sticky left-0 flex h-7 w-max items-center gap-2 px-4 text-[11px] font-semibold uppercase tracking-[0.07em] text-subtle">
        {children}
        {count !== undefined ? <span className="tabular font-medium normal-case tracking-normal text-subtle/80">{count}</span> : null}
      </div>
    </div>
  );
}

function PersonLabel({ person: p }: { person: Person }) {
  const role = personLabel(p);
  return (
    <span className="flex min-w-0 items-center gap-2.5" title={`${p.name}${role ? ` · ${role}` : ""}`}>
      <PersonAvatar person={p} size={28} className="ring-0" />
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] font-semibold leading-tight text-heading">{p.name}</span>
        {role ? <span className="block truncate text-[12px] leading-tight text-subtle">{role}</span> : null}
      </span>
    </span>
  );
}

function EveryoneLabel({ n }: { n: number }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-3 text-subtle">
        <UsersRound className="size-3.5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] font-semibold leading-tight text-heading">Everyone</span>
        <span className="block truncate text-[12px] leading-tight text-subtle">
          {n} {n === 1 ? "entry" : "entries"} · blocks no one
        </span>
      </span>
    </span>
  );
}

function UnassignedLabel({ n, projects = 0 }: { n: number; projects?: number }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-warning/15 text-warn-fg">
        <AlertTriangle className="size-3.5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] font-semibold leading-tight text-heading">Unassigned</span>
        <span className="block truncate text-[12px] leading-tight text-subtle">
          {[projects ? `${projects} ${projects === 1 ? "project" : "projects"}` : "", n ? `${n} ${n === 1 ? "booking" : "bookings"}` : ""].filter(Boolean).join(" · ")}
          {n ? " · drag to assign" : ""}
        </span>
      </span>
    </span>
  );
}

function Row({
  rowId,
  person,
  items,
  label,
  tone,
  onProject,
  days,
  today,
  cols,
  jobs,
  people,
  bookings,
  absences,
  conflicts,
  manage,
  onOpen,
  onAdd,
  onMove,
  drag,
  setDrag,
  over,
  setOver,
  dense,
}: {
  rowId: string;
  person?: Person;
  items: Item[];
  label: React.ReactNode;
  tone?: "unassigned";
  onProject?: (p: PlannedProject, day: string) => void;
  days: string[];
  today: string;
  cols: string;
  jobs: Map<string, Job>;
  people: Map<string, Person>;
  bookings: Booking[];
  absences: Absence[];
  conflicts: Conflict[];
  manage: boolean;
  onOpen: (b: Booking) => void;
  onAdd: (day: string, personId?: string) => void;
  onMove: (bookingId: string, opts: { shift: number; from: string | null; to: string | null }) => void;
  drag: Drag | null;
  setDrag: (d: Drag | null) => void;
  over: string | null;
  setOver: React.Dispatch<React.SetStateAction<string | null>>;
  dense?: boolean;
}) {
  const { segments, lanes } = layoutSegments(items, days, range, order);
  const target = rowId === UNASSIGNED || rowId === EVERYONE ? null : rowId;
  const conflictFor = (b: Booking) => {
    const c = conflicts.filter((x) => x.personId === rowId && x.bookingIds.includes(b.id));
    if (!c.length) return undefined;
    return c[0].kind === "absence" ? `${firstName(person?.name)} is off` : `${firstName(person?.name)} is double-booked`;
  };
  return (
    <div className={cn("grid border-b border-grid", tone === "unassigned" && "bg-[#fffcf5]")} style={{ gridTemplateColumns: `${LABEL_W}px ${cols}` }}>
      <div className={cn("sticky left-0 z-20 flex min-h-[46px] items-center border-r border-line px-4 py-1.5", tone === "unassigned" ? "bg-[#fffcf5]" : "bg-card")}>{label}</div>
      {/* Empty rows stay compact; each extra booking on a day adds one neat lane. */}
      <div className="relative grid py-[3px]" style={{ gridColumn: `2 / span ${days.length}`, gridTemplateColumns: cols, gridTemplateRows: lanes ? `repeat(${lanes}, ${dense ? "minmax(30px, auto)" : "minmax(50px, auto)"})` : "minmax(38px, auto)" }}>
        {days.map((d, i) => {
          const key = `${rowId}|${d}`;
          const state = person ? availability(person.id, d, bookings, absences) : null;
          return (
            <div
              key={d}
              style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
              className={cn("@container/cell group/cell relative -my-[3px] border-l border-grid first:border-l-0", dayShade(d, today), over === key && "bg-copper-500/[0.10] ring-1 ring-inset ring-copper-500/40")}
              onDragOver={
                manage
                  ? (e) => {
                      if (!drag) return;
                      e.preventDefault();
                      setOver(key);
                    }
                  : undefined
              }
              onDragLeave={() => setOver((o) => (o === key ? null : o))}
              onDrop={
                manage
                  ? (e) => {
                      e.preventDefault();
                      setOver(null);
                      if (drag) onMove(drag.id, { shift: shiftBetween(drag.grabbed, d), from: drag.from, to: target });
                      setDrag(null);
                    }
                  : undefined
              }
            >
              {manage && person && state !== "off" ? (
                <button
                  type="button"
                  onClick={() => onAdd(d, person.id)}
                  aria-label={`Book ${person.name} on ${formatDayLong(d)}`}
                  className="absolute bottom-1 right-1 z-[5] grid size-6 place-items-center rounded-md bg-card text-subtle opacity-0 ring-1 ring-line-strong transition hover:text-foreground focus-visible:opacity-100 group-hover/cell:opacity-100"
                >
                  <Plus className="size-3.5" aria-hidden />
                </button>
              ) : null}
            </div>
          );
        })}
        {segments.map((s) => {
          const it = s.item;
          const style = { gridColumn: `${s.col + 1} / span ${s.span}`, gridRow: s.lane + 1 };
          if (it.kind === "project")
            return (
              <div key={`p-${it.p.job.id}-${s.col}`} className={cn("relative z-10 px-[3px] py-[2px]", drag && "pointer-events-none")} style={style}>
                <UnassignedProjectBlock
                  project={it.p}
                  dense={dense}
                  continuesBefore={s.continuesBefore}
                  continuesAfter={s.continuesAfter}
                  manage={manage}
                  onOpen={() => onProject?.(it.p, s.startDay)}
                />
              </div>
            );
          if (it.kind === "leave")
            return (
              <div key={`l-${it.a.id}-${s.col}`} className="relative z-10 px-[3px] py-[2px]" style={style}>
                <LeaveBlock absence={it.a} people={people} withName={false} continuesBefore={s.continuesBefore} continuesAfter={s.continuesAfter} />
              </div>
            );
          return (
            <div key={`b-${it.b.id}-${s.col}`} className={cn("relative z-10 px-[3px] py-[2px]", drag && drag.id !== it.b.id && "pointer-events-none")} style={style}>
              <BookingBlock
                booking={it.b}
                job={jobs.get(it.b.jobId)}
                people={people}
                compact
                dense={dense}
                conflict={conflictFor(it.b)}
                continuesBefore={s.continuesBefore}
                continuesAfter={s.continuesAfter}
                draggable={manage}
                dimmed={drag?.id === it.b.id}
                onOpen={() => onOpen(it.b)}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/booking", it.b.id);
                  e.dataTransfer.effectAllowed = "move";
                  setDrag({ id: it.b.id, from: target, grabbed: grabbedDay(e, s.startDay, s.span) });
                }}
                onDragEnd={() => {
                  setDrag(null);
                  setOver(null);
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
