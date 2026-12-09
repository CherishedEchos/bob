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
import { addDays, rangeKeys } from "./dates";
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

/** The project's planned days, start to completion (none without a start date). */
export function projectDays(job: Pick<Job, "startDate" | "endDate">): string[] {
  if (!job.startDate) return [];
  const end = job.endDate && job.endDate >= job.startDate ? job.endDate : job.startDate;
  return rangeKeys(job.startDate, end);
}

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
export function projectTeam(job: Pick<Job, "id" | "startDate" | "endDate">, bookings: Booking[]): TeamMember[] {
  const range = projectDays(job);
  const inRange = new Set(range);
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
    const days = all.filter((d) => inRange.has(d));
    return { personId, mode: range.length && days.length === range.length ? "full" : "days", days, outside: all.filter((d) => !inRange.has(d)), bookings: m.bookings } satisfies TeamMember;
  });
}

/** The days a draft member should end up allocated (within the project dates). */
export function draftDays(m: Pick<TeamMemberDraft, "mode" | "days">, job: Pick<Job, "startDate" | "endDate">): string[] {
  const range = projectDays(job);
  if (m.mode === "full") return range;
  const inRange = new Set(range);
  return [...new Set(m.days)].filter((d) => inRange.has(d)).sort();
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
export function uncoveredRuns(job: Pick<Job, "id" | "startDate" | "endDate">, bookings: Booking[], from: string, to: string): [string, string][] {
  const covered = new Set<string>();
  for (const b of bookings) {
    if (b.jobId !== job.id || !isAllocation(b) || !b.personIds.length) continue;
    if (b.date > to || bookingEndDate(b) < from) continue;
    for (const d of rangeKeys(b.date, bookingEndDate(b))) covered.add(d);
  }
  return dayRuns(projectDays(job).filter((d) => d >= from && d <= to && !covered.has(d)));
}
