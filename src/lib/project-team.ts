/**
 * A project's team: who is allocated to the installation, and on which days.
 * Shared by the server (saveProjectTeam) and the screens (New project, Edit team,
 * the calendar) so they agree.
 *
 * Rules:
 *  - Project dates and allocations are independent. Allocating, changing or removing
 *    anyone never changes the project's start or completion date.
 *  - Each person has their own setting: the full project duration, or specific days
 *    within it (any days, not necessarily consecutive).
 *  - Underneath, an allocation is an ordinary booking (no title, no delivery/collection
 *    kind, not a task) — one per run of consecutive days, so the calendar, clash checks,
 *    My work and Ask Bob all keep working unchanged.
 *  - "Full project" is saved as the project's dates at the time. If the project is later
 *    extended, nobody's allocation moves silently: they show as specific days until
 *    someone changes it.
 */
import type { Booking, Job } from "./types";
import { addDays, formatDayShort, rangeKeys, weekday } from "./dates";
import { bookingEndDate } from "./schedule";

export type AllocationMode = "full" | "days";
export interface TeamMemberDraft {
  personId: string;
  mode: AllocationMode;
  /** Specific days (only used when mode is "days"). */
  days: string[];
}

/** An installation allocation (not a calendar entry, delivery/collection or task). */
export const isAllocation = (b: Pick<Booking, "title" | "kind" | "taskId">) => !b.title && !b.kind && !b.taskId;

/**
 * Whether a date is a working day on this project: Monday to Friday, plus Saturday (or the whole weekend)
 * only when the project designates them. Weekend days that aren't working days are never "unassigned".
 */
export function isWorkingDay(job: Pick<Job, "weekendWork">, d: string): boolean {
  const w = weekday(d); // Mon 0 … Sun 6
  if (w < 5) return true;
  if (w === 5) return job.weekendWork === "saturday" || job.weekendWork === "weekend";
  return job.weekendWork === "weekend";
}

/** The project's planned working days, start to completion (none without a start date). */
export function projectDays(job: Pick<Job, "startDate" | "endDate" | "weekendWork">): string[] {
  if (!job.startDate) return [];
  const end = job.endDate && job.endDate >= job.startDate ? job.endDate : job.startDate;
  const all = rangeKeys(job.startDate, end);
  const working = all.filter((d) => isWorkingDay(job, d));
  // A project booked entirely on non-working days (e.g. a one-off Saturday job) still has its own dates.
  return working.length ? working : all;
}

/** Inside the project's dates (start to completion, weekends included). */
const inDates = (job: Pick<Job, "startDate" | "endDate">, d: string) =>
  !!job.startDate && d >= job.startDate && d <= (job.endDate && job.endDate >= job.startDate ? job.endDate : job.startDate);

/** Consecutive runs in a set of days: ["14","15","17"] → [["14","15"],["17","17"]]. */
export function dayRuns(days: Iterable<string>): [string, string][] {
  const sorted = [...new Set(days)].sort();
  const out: [string, string][] = [];
  for (const d of sorted) {
    const last = out[out.length - 1];
    if (last && addDays(last[1], 1) === d) last[1] = d;
    else out.push([d, d]);
  }
  return out;
}

export interface TeamMember {
  personId: string;
  mode: AllocationMode;
  /** Every day they're allocated on this project (within the project dates). */
  days: string[];
  /** Days allocated outside the project dates (kept, shown for review). */
  outside: string[];
  bookings: Booking[];
}

/** The project's current team, one entry per person, read from its allocations. */
export function projectTeam(job: Pick<Job, "id" | "startDate" | "endDate" | "weekendWork">, bookings: Booking[]): TeamMember[] {
  const range = projectDays(job);
  const byPerson = new Map<string, { days: Set<string>; bookings: Booking[] }>();
  for (const b of bookings) {
    if (b.jobId !== job.id || !isAllocation(b)) continue;
    for (const pid of b.personIds) {
      const m = byPerson.get(pid) ?? { days: new Set<string>(), bookings: [] };
      for (const d of rangeKeys(b.date, bookingEndDate(b))) m.days.add(d);
      m.bookings.push(b);
      byPerson.set(pid, m);
    }
  }
  return [...byPerson].map(([personId, m]) => {
    const all = [...m.days].sort();
    // Every booked day inside the dates counts, including a weekend day that isn't a designated working day:
    // an existing booking is never dropped just because of the working-days setting.
    const days = all.filter((d) => inDates(job, d));
    const full = range.length > 0 && range.every((d) => m.days.has(d));
    return { personId, mode: full ? "full" : "days", days, outside: all.filter((d) => !inDates(job, d)), bookings: m.bookings } satisfies TeamMember;
  });
}

/** The days a draft member should end up allocated (within the project dates). */
export function draftDays(m: Pick<TeamMemberDraft, "mode" | "days">, job: Pick<Job, "startDate" | "endDate" | "weekendWork">): string[] {
  const range = projectDays(job);
  const working = new Set(range);
  // Days already chosen inside the dates stay chosen, working day or not (e.g. a Saturday booked before
  // the project's working days were set). "Full project" adds every working day to them.
  const kept = [...new Set(m.days)].filter((d) => inDates(job, d));
  if (m.mode === "full") return [...new Set([...range, ...kept.filter((d) => !working.has(d))])].sort();
  return kept.sort();
}

/** The days to offer in the day picker: the working days, plus any non-working day this person already has. */
export function pickerDays(m: Pick<TeamMemberDraft, "days"> | undefined, job: Pick<Job, "startDate" | "endDate" | "weekendWork">): string[] {
  const range = projectDays(job);
  const extra = (m?.days ?? []).filter((d) => inDates(job, d) && !range.includes(d));
  return extra.length ? [...new Set([...range, ...extra])].sort() : range;
}

/** Drafts from the current team, for the Edit team dialog. */
export const draftsFrom = (team: TeamMember[]): TeamMemberDraft[] => team.map((t) => ({ personId: t.personId, mode: t.mode, days: t.days }));

/** "Full project" or "3 days: Mon 14, Tue 15, Thu 17" style summary for a member. */
export function allocationSummary(m: Pick<TeamMember, "mode" | "days">, fmt: (d: string) => string): string {
  if (m.mode === "full") return "Full project";
  if (!m.days.length) return "No days in the project dates";
  const runs = dayRuns(m.days).map(([a, b]) => (a === b ? fmt(a) : `${fmt(a)}–${fmt(b)}`));
  return `${m.days.length} day${m.days.length === 1 ? "" : "s"}: ${runs.join(", ")}`;
}

/**
 * The project's days in [from, to] with nobody allocated, as runs. The calendar draws
 * these in the Team view's Unassigned row, so the project stays visible across its whole
 * duration: allocated days on people's rows, the rest under Unassigned.
 */
export function uncoveredRuns(job: Pick<Job, "id" | "startDate" | "endDate" | "weekendWork">, bookings: Booking[], from: string, to: string): [string, string][] {
  const covered = new Set<string>();
  for (const b of bookings) {
    if (b.jobId !== job.id || !isAllocation(b) || !b.personIds.length) continue;
    if (b.date > to || bookingEndDate(b) < from) continue;
    for (const d of rangeKeys(b.date, bookingEndDate(b))) covered.add(d);
  }
  return dayRuns(projectDays(job).filter((d) => d >= from && d <= to && !covered.has(d)));
}

/**
 * A person's days, as briefly as they can be said. Runs separated only by non-working days (a weekend on a
 * Mon–Fri project) read as one. "Full project"; "Wed–Fri" when the whole project sits in one week;
 * "Wed 9–Fri 11 Dec" for a short project; "16 Nov – 18 Dec" on a long one; "+N more" after two runs.
 */
export function compactDays(m: Pick<TeamMember, "mode" | "days">, job: Pick<Job, "startDate" | "endDate" | "weekendWork">): string {
  if (m.mode === "full") return "Full project";
  if (!m.days.length) return "No days in the project dates";
  const monday = (d: string) => addDays(d, -weekday(d));
  const end = job.endDate ?? job.startDate;
  const oneWeek = !!job.startDate && !!end && monday(job.startDate) === monday(end);
  const long = projectDays(job).length > 15;
  const parts = (d: string) => formatDayShort(d).split(" "); // ["Wed", "9", "Dec"]
  const name = (d: string) => parts(d)[0];
  const dm = (d: string) => `${parts(d)[1]} ${parts(d)[2]}`;
  // Merge runs that are only split by non-working days.
  const runs: [string, string][] = [];
  for (const [a, b] of dayRuns(m.days)) {
    const last = runs[runs.length - 1];
    if (last) {
      let bridge = true;
      for (let d = addDays(last[1], 1); d < a; d = addDays(d, 1)) if (isWorkingDay(job, d)) { bridge = false; break; }
      if (bridge) { last[1] = b; continue; }
    }
    runs.push([a, b]);
  }
  const run = ([a, b]: [string, string]) => {
    if (oneWeek) return a === b ? name(a) : `${name(a)}–${name(b)}`;
    if (long) return a === b ? dm(a) : parts(a)[2] === parts(b)[2] ? `${parts(a)[1]}–${dm(b)}` : `${dm(a)} – ${dm(b)}`;
    if (a === b) return formatDayShort(a);
    return parts(a)[2] === parts(b)[2] ? `${name(a)} ${parts(a)[1]}–${formatDayShort(b)}` : `${formatDayShort(a)}–${formatDayShort(b)}`;
  };
  const shown = runs.slice(0, 2).map(run).join(", ");
  return runs.length > 2 ? `${shown} +${runs.length - 2} more` : shown;
}
