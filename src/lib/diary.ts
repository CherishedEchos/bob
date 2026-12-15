/**
 * Diary layout and planning helpers — pure functions shared by the Week, Team
 * and Month views (and their tests). No React, no storage.
 */
import type { Absence, Booking, Job, Person } from "@/lib/types";
import { addDays, rangeKeys, timeToMinutes, weekStart } from "@/lib/dates";
import { bookingEndDate } from "@/lib/schedule";
import { projectDays, uncoveredRuns } from "@/lib/project-team";

/** Legacy single view (before period × display); still read from old links and saved preferences. */
export type DiaryView = "week" | "month" | "team";
export const isDiaryView = (v: unknown): v is DiaryView => v === "week" || v === "month" || v === "team";

/** Two independent controls: the calendar period, and what is shown in it. */
export type DiaryPeriod = "week" | "month";
export type DiaryDisplay = "projects" | "team" | "combined";
export const DIARY_PERIODS: { value: DiaryPeriod; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];
export const DIARY_DISPLAYS: { value: DiaryDisplay; label: string }[] = [
  { value: "team", label: "Team" },
  { value: "projects", label: "Projects" },
  { value: "combined", label: "Combined" },
];
export const isDiaryPeriod = (v: unknown): v is DiaryPeriod => v === "week" || v === "month";
export const isDiaryDisplay = (v: unknown): v is DiaryDisplay => v === "projects" || v === "team" || v === "combined";
/** An old link or saved choice ("week"/"month"/"team") mapped onto the two controls. */
export function fromLegacyView(v: DiaryView): { period: DiaryPeriod; display?: DiaryDisplay } {
  return v === "month" ? { period: "month" } : v === "team" ? { period: "week", display: "team" } : { period: "week" };
}

/** Every day of the month containing anyDay (the month timeline's columns). */
export function monthDays(anyDay: string): string[] {
  const first = `${anyDay.slice(0, 7)}-01`;
  const next = new Date(`${first}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return rangeKeys(first, addDays(next.toISOString().slice(0, 10), -1));
}

/**
 * Planned project schedule, straight from each project's own dates (the single
 * source of truth — nothing is copied into the diary, so nothing can duplicate).
 * Only live projects with a start date; completed, lost and not-yet-won records
 * never appear. A planned duration never reserves anyone's time: allocations
 * (bookings) are separate.
 */
export interface PlannedProject {
  job: Job;
  start: string;
  end: string;
  /** Original planned finish when the project has been extended (the extension runs from the day after). */
  originalEnd?: string;
  /** For an unassigned part of a project: the project's own full planned dates (start/end are then just the unassigned days). */
  planned?: { start: string; end: string };
}
const NOT_LIVE = new Set(["quoted", "completed", "lost"]);
export function plannedProjects(jobs: Iterable<Job>, from: string, to: string): PlannedProject[] {
  const out: PlannedProject[] = [];
  for (const j of jobs) {
    if (NOT_LIVE.has(j.status) || !j.startDate) continue;
    const end = j.endDate && j.endDate >= j.startDate ? j.endDate : j.startDate;
    if (end < from || j.startDate > to) continue;
    out.push({ job: j, start: j.startDate, end, originalEnd: j.plannedEndDate && j.plannedEndDate < end ? j.plannedEndDate : undefined });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.job.title.localeCompare(b.job.title));
}
/** Live projects with no planned dates yet (they can't be drawn on the calendar). */
export const undatedLiveProjects = (jobs: Iterable<Job>) => [...jobs].filter((j) => !NOT_LIVE.has(j.status) && !j.startDate);
/**
 * Is anyone allocated to work on this project on any day in [from, to]? Only real
 * resource allocations count: a calendar entry (title) or a delivery / waste
 * collection (kind) puts nobody on the installation itself.
 */
export const allocatedIn = (jobId: string, bookings: Booking[], from: string, to: string) =>
  bookings.some((b) => b.jobId === jobId && !b.title && !b.kind && b.personIds.length > 0 && b.date <= to && bookingEndDate(b) >= from);
/**
 * The unassigned parts of scheduled live projects in [from, to]: each run of project days that
 * nobody is allocated to. The Team view draws them in its Unassigned row, so a project stays
 * visible across its whole duration — allocated days on people's rows, the rest here, labelled
 * Unassigned. Read from the project, so nothing is copied or duplicated.
 */
export const unassignedProjects = (jobs: Iterable<Job>, bookings: Booking[], from: string, to: string): PlannedProject[] =>
  plannedProjects(jobs, from, to).flatMap((p) => uncoveredRuns(p.job, bookings, from, to).map(([start, end]) => ({ job: p.job, start, end, planned: { start: p.start, end: p.end } })));

/** How much of a project's planned time in [from, to] has someone on it: every day, some days, or none. */
export function projectCoverage(job: Job, bookings: Booking[], from: string, to: string): { days: number; unassigned: number } {
  const days = projectDays(job).filter((d) => d >= from && d <= to).length;
  const unassigned = uncoveredRuns(job, bookings, from, to).reduce((n, [a, b]) => n + rangeKeys(a, b).length, 0);
  return { days, unassigned };
}

/**
 * Does this booking belong on the operational calendar? A resource allocation,
 * delivery or collection (no title) for a project that is only a tender or was lost
 * is not operational work, so it stays off — e.g. a project moved back to quoted or
 * marked lost after people were allocated. Calendar entries (with a title) always show.
 */
export const isOperationalBooking = (b: Pick<Booking, "title" | "jobId">, jobs: Map<string, Pick<Job, "status">>) =>
  !!b.title || !b.jobId || !["quoted", "lost"].includes(jobs.get(b.jobId)?.status ?? "");

/** Leave that actually takes someone out (not declined or cancelled). */
export const liveAbsence = (a: Pick<Absence, "status">) => a.status !== "declined" && a.status !== "cancelled";

/**
 * Does this slot take up someone's time? A task scheduled without specific times doesn't block
 * the working day (it isn't a clash for anyone); a timed task, an entry or an allocation does.
 */
export const blocksTime = (b: Pick<Booking, "taskId" | "startTime">) => !(b.taskId && !b.startTime);

/** Two bookings clash if their days overlap and their hours overlap (all day overlaps everything). */
export function bookingsOverlap(
  a: Pick<Booking, "date" | "endDate" | "startTime" | "endTime">,
  b: Pick<Booking, "date" | "endDate" | "startTime" | "endTime">,
): boolean {
  if (bookingEndDate(a) < b.date || bookingEndDate(b) < a.date) return false;
  if (!a.startTime || !a.endTime || !b.startTime || !b.endTime) return true;
  return timeToMinutes(a.startTime) < timeToMinutes(b.endTime) && timeToMinutes(b.startTime) < timeToMinutes(a.endTime);
}

/** Does a part-day absence (am/pm) actually overlap a booking's hours? Full days always do. */
export function absenceOverlapsBooking(a: Pick<Absence, "part">, b: Pick<Booking, "startTime" | "endTime">): boolean {
  if (!a.part || !b.startTime || !b.endTime) return true;
  const noon = 12 * 60;
  return a.part === "am" ? timeToMinutes(b.startTime) < noon : timeToMinutes(b.endTime) > noon;
}

export interface Conflict {
  personId: string;
  day: string;
  kind: "double" | "absence";
  /** The bookings involved (two for a double booking, one for leave). */
  bookingIds: string[];
  absenceId?: string;
}

/**
 * Every clash in [from, to]: one person on two overlapping bookings, or booked
 * while on approved leave / unavailable. One entry per person, day and pair.
 */
export function findConflicts(bookings: Booking[], absences: Absence[], from: string, to: string): Conflict[] {
  const out: Conflict[] = [];
  const seen = new Set<string>();
  const inRange = bookings.filter((b) => b.date <= to && bookingEndDate(b) >= from && blocksTime(b));
  for (const day of rangeKeys(from, to)) {
    const today = inRange.filter((b) => b.date <= day && bookingEndDate(b) >= day);
    for (let i = 0; i < today.length; i++)
      for (let j = i + 1; j < today.length; j++) {
        const [a, b] = [today[i], today[j]];
        if (!bookingsOverlap({ ...a, date: day, endDate: day }, { ...b, date: day, endDate: day })) continue;
        for (const pid of a.personIds) {
          if (!b.personIds.includes(pid)) continue;
          const key = `d|${pid}|${day}|${[a.id, b.id].sort().join("|")}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ personId: pid, day, kind: "double", bookingIds: [a.id, b.id] });
        }
      }
    for (const abs of absences) {
      if (abs.status !== "approved" || abs.startDate > day || abs.endDate < day) continue;
      for (const b of today) {
        if (!b.personIds.includes(abs.personId) || !absenceOverlapsBooking(abs, b)) continue;
        out.push({ personId: abs.personId, day, kind: "absence", bookingIds: [b.id], absenceId: abs.id });
      }
    }
  }
  return out;
}

/** A booking (or absence) cut to the visible columns: start column, span, and the lane it sits in. */
export interface Segment<T> {
  item: T;
  col: number;
  span: number;
  lane: number;
  /** The booking carries on before / after the visible range. */
  continuesBefore: boolean;
  continuesAfter: boolean;
  /** The first visible day of this segment. */
  startDay: string;
}

/**
 * Lay items out as horizontal blocks over the visible days. Hidden days (e.g.
 * weekends) split a booking into separate segments. Items are packed into the
 * fewest lanes, longest first, so multi-day work reads as one continuous bar.
 */
export function layoutSegments<T>(items: T[], days: string[], range: (t: T) => [string, string], order: (a: T, b: T) => number = () => 0): { segments: Segment<T>[]; lanes: number } {
  const raw: Omit<Segment<T>, "lane">[] = [];
  for (const item of items) {
    const [start, end] = range(item);
    if (end < days[0] || start > days[days.length - 1]) continue;
    let run: number[] = [];
    const flush = () => {
      if (!run.length) return;
      const first = days[run[0]];
      const last = days[run[run.length - 1]];
      raw.push({ item, col: run[0], span: run.length, continuesBefore: first > start, continuesAfter: last < end, startDay: first });
      run = [];
    };
    for (let i = 0; i < days.length; i++) {
      const d = days[i];
      if (d < start || d > end) {
        flush();
        continue;
      }
      // A gap between consecutive visible columns (a hidden weekend) breaks the run.
      if (run.length && i - run[run.length - 1] !== 1) flush();
      run.push(i);
    }
    flush();
  }
  raw.sort((a, b) => a.col - b.col || b.span - a.span || order(a.item, b.item));
  const laneEnds: number[] = [];
  const segments = raw.map((s) => {
    let lane = laneEnds.findIndex((end) => end < s.col);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(-1);
    }
    laneEnds[lane] = s.col + s.span - 1;
    return { ...s, lane };
  });
  return { segments, lanes: laneEnds.length };
}

export const byStartTime = (a: Pick<Booking, "startTime">, b: Pick<Booking, "startTime">) => (a.startTime ?? "00:00").localeCompare(b.startTime ?? "00:00");

/** The visible days of a week, optionally without Saturday and Sunday. */
export function weekDays(anyDay: string, showWeekends: boolean): string[] {
  const start = weekStart(anyDay);
  return rangeKeys(start, addDays(start, showWeekends ? 6 : 4));
}

/** Monday-start weeks covering a whole month (5 or 6 rows). */
export function monthWeeks(anyDay: string): string[][] {
  const first = `${anyDay.slice(0, 7)}-01`;
  const start = weekStart(first);
  const next = new Date(`${first}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const lastDay = addDays(next.toISOString().slice(0, 10), -1);
  const weeks: string[][] = [];
  for (let w = start; w <= lastDay; w = addDays(w, 7)) weeks.push(rangeKeys(w, addDays(w, 6)));
  return weeks;
}

export interface DiarySummary {
  sites: number;
  scheduled: number;
  off: number;
  unassigned: number;
  conflicts: number;
}

/** "5 active sites · 6 people scheduled · 1 person off" for the visible range. */
export function diarySummary(bookings: Booking[], absences: Absence[], jobs: Map<string, Job>, from: string, to: string, opts: { unassignedProjects?: number; scheduledJobs?: Job[] } = {}): DiarySummary {
  const inRange = bookings.filter((b) => b.date <= to && bookingEndDate(b) >= from);
  // Sites: projects with allocations plus scheduled live projects (a planned project is an active site even
  // before anyone is on it). Unassigned: allocations with nobody on them (an entry with nobody is company-wide)
  // plus scheduled projects with nobody allocated.
  const site = (j: Job | undefined, id: string) => j?.siteAddress || j?.location || id;
  const sites = new Set([...inRange.filter((b) => !b.title && b.jobId).map((b) => site(jobs.get(b.jobId), b.jobId)), ...(opts.scheduledJobs ?? []).map((j) => site(j, j.id))]);
  const scheduled = new Set(inRange.flatMap((b) => b.personIds));
  const off = new Set(absences.filter((a) => liveAbsence(a) && a.startDate <= to && a.endDate >= from).map((a) => a.personId));
  const conflicts = new Set(findConflicts(bookings, absences, from, to).map((c) => `${c.personId}|${c.day}`));
  return { sites: sites.size, scheduled: scheduled.size, off: off.size, unassigned: inRange.filter((b) => !b.personIds.length && !b.title).length + (opts.unassignedProjects ?? 0), conflicts: conflicts.size };
}

export function summaryParts(s: DiarySummary): string[] {
  const parts = [`${s.sites} active ${s.sites === 1 ? "site" : "sites"}`, `${s.scheduled} ${s.scheduled === 1 ? "person" : "people"} scheduled`];
  if (s.off) parts.push(`${s.off} ${s.off === 1 ? "person" : "people"} off`);
  return parts;
}

/** Town for a booking card: the job's location, or the town in the site address. */
/** Where a project is, as the diary names it: its saved location's name, falling back to the town. */
export function siteName(job: Pick<Job, "location" | "siteAddress" | "locationId"> | undefined, locations?: { id: string; name: string }[]): string {
  if (!job) return "";
  const l = job.locationId ? locations?.find((x) => x.id === job.locationId) : undefined;
  return l?.name?.trim() || jobTown(job);
}

export function jobTown(job?: Pick<Job, "location" | "siteAddress">): string {
  if (!job) return "";
  if (job.location) return job.location.split(",").map((s) => s.trim()).filter((s) => !/^[A-Z]{1,2}\d/.test(s)).at(-1) ?? job.location;
  const parts = (job.siteAddress ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return parts.filter((s) => !/^[A-Z]{1,2}\d/.test(s)).at(-1) ?? "";
}

export type Availability = "free" | "free_am" | "free_pm" | "busy" | "off";

/** Is a person free on a day? Whole day, morning only, afternoon only, booked, or off. */
export function availability(personId: string, day: string, bookings: Booking[], absences: Absence[]): Availability {
  const leave = absences.find((a) => a.personId === personId && liveAbsence(a) && a.status === "approved" && a.startDate <= day && a.endDate >= day);
  if (leave && !leave.part) return "off";
  let am = leave?.part === "am";
  let pm = leave?.part === "pm";
  for (const b of bookings) {
    if (!b.personIds.includes(personId) || b.date > day || bookingEndDate(b) < day) continue;
    if (!b.startTime || !b.endTime) return "busy";
    if (timeToMinutes(b.startTime) < 12 * 60) am = true;
    if (timeToMinutes(b.endTime) > 12 * 60) pm = true;
  }
  if (am && pm) return leave ? "off" : "busy";
  if (am) return "free_pm";
  if (pm) return "free_am";
  return "free";
}

export const personLabel = (p: Pick<Person, "name" | "trade" | "kind">) => p.trade || (p.kind === "subcontractor" ? "Subcontractor" : "Team");
