/**
 * Project logistics (an optional feature, Settings → Pilot features): a material
 * delivery before a project starts and a waste collection when it finishes, kept
 * as ordinary calendar bookings with a kind. Shared by the server and the app so
 * both suggest the same dates and agree on what needs attention.
 *
 * Rules:
 *  - Delivery: suggested the calendar day before the project starts; any date may be chosen.
 *  - Waste collection: defaults to the expected completion date and can't be earlier.
 *  - At most one delivery and one collection per project.
 *  - Only for confirmed projects (never a tender still being quoted, or lost).
 *  - When the project's dates change, bookings are flagged with a suggested new date —
 *    never moved without someone confirming.
 */
import type { Absence, Booking, Job, LogisticsKind, OrgConfig, Person, Responsibility } from "./types";
import { addDays, daysBetween, formatTimeRange } from "./dates";
import { blocksTime, bookingsOverlap } from "./diary";

export const LOGISTICS_KINDS: LogisticsKind[] = ["delivery", "waste"];
export const LOGISTICS_LABEL: Record<LogisticsKind, string> = { delivery: "Material delivery", waste: "Waste collection" };
/** Short label for calendar blocks and lists. */
export const LOGISTICS_SHORT: Record<LogisticsKind, string> = { delivery: "Delivery", waste: "Collection" };
export const RESPONSIBILITIES: Responsibility[] = ["fitter", "delivery", "waste"];
export const RESPONSIBILITY_LABEL: Record<Responsibility, string> = { fitter: "Fitter", delivery: "Delivery", waste: "Waste collection" };
/** The responsibility someone needs to be picked for each kind. */
export const RESPONSIBILITY_FOR: Record<LogisticsKind, Responsibility> = { delivery: "delivery", waste: "waste" };

export const logisticsEnabled = (org: Pick<OrgConfig, "features">) => !!org.features?.projectLogistics;
export const isLogistics = (b: Pick<Booking, "kind">): b is Booking & { kind: LogisticsKind } => b.kind === "delivery" || b.kind === "waste";

/** Logistics bookings are only made for confirmed projects. */
export function logisticsBlockedReason(j: Pick<Job, "status" | "title">): string | undefined {
  if (j.status === "quoted") return "This is still a tender. Deliveries and collections are booked once it's won.";
  if (j.status === "lost") return "This project didn't go ahead, so nothing is booked for it.";
  return undefined;
}

/** The project date a kind is planned against: the start for a delivery, the expected completion for a collection. */
export function anchorFor(job: Pick<Job, "startDate" | "endDate">, kind: LogisticsKind): string | undefined {
  return kind === "delivery" ? job.startDate : job.endDate ?? job.startDate;
}

/** Bob's suggested date for a kind, from the project's current dates. */
export function suggestedDate(job: Pick<Job, "startDate" | "endDate">, kind: LogisticsKind): string | undefined {
  const a = anchorFor(job, kind);
  if (!a) return undefined;
  return kind === "delivery" ? addDays(a, -1) : a;
}

/** The earliest a collection can be: the expected completion date (none for deliveries). */
export function earliestDate(job: Pick<Job, "startDate" | "endDate">, kind: LogisticsKind): string | undefined {
  return kind === "waste" ? job.endDate ?? job.startDate : undefined;
}

export const logisticsFor = (bookings: Booking[], jobId: string) => ({
  delivery: bookings.find((b) => b.jobId === jobId && b.kind === "delivery"),
  waste: bookings.find((b) => b.jobId === jobId && b.kind === "waste"),
});

export interface LogisticsFlag {
  booking: Booking & { kind: LogisticsKind };
  kind: LogisticsKind;
  /** The project date it was planned against, and the project's date now. */
  was?: string;
  now?: string;
  /** Suggested new date: the same gap to the project date as before (or the rule date when it was a suggestion). */
  suggested?: string;
  reason: "moved" | "before_completion";
}

/**
 * Logistics bookings affected by a change to the project's dates. A booking planned
 * against an older start/finish date is flagged with a suggested new date that keeps
 * the same gap (a suggested date follows the rule). A collection earlier than the
 * completion date is flagged too. Nothing is changed here — the user confirms.
 */
export function logisticsFlags(job: Pick<Job, "id" | "startDate" | "endDate">, bookings: Booking[]): LogisticsFlag[] {
  const out: LogisticsFlag[] = [];
  for (const b of bookings) {
    if (b.jobId !== job.id || !isLogistics(b)) continue;
    const now = anchorFor(job, b.kind);
    const earliest = earliestDate(job, b.kind);
    if (b.anchorDate && now && b.anchorDate !== now) {
      const keepGap = b.dateMode === "agreed" ? addDays(b.date, daysBetween(b.anchorDate, now)) : suggestedDate(job, b.kind)!;
      const suggested = earliest && keepGap < earliest ? earliest : keepGap;
      if (suggested !== b.date) {
        out.push({ booking: b, kind: b.kind, was: b.anchorDate, now, suggested, reason: "moved" });
        continue;
      }
    }
    if (earliest && b.date < earliest) out.push({ booking: b, kind: b.kind, now, suggested: earliest, reason: "before_completion" });
  }
  return out;
}

export interface Availability {
  person: Person;
  state: "free" | "busy" | "off";
  /** e.g. "Herringbone LVT · 07:30–16:30" or "Holiday" */
  detail?: string;
  /** Their other bookings that day that don't clash with this slot. */
  also?: string[];
}

/**
 * What each person already has on a day/time, for the people pickers: on leave, already
 * booked (and on what), or free. Bookings that don't block time (all-day tasks) are ignored.
 */
export function availabilityOn(
  people: Person[],
  slot: Pick<Booking, "date" | "endDate" | "startTime" | "endTime"> & { id?: string },
  bookings: Booking[],
  absences: Absence[],
  jobs: Map<string, Pick<Job, "title">>,
): Availability[] {
  const end = slot.endDate ?? slot.date;
  return people.map((p) => {
    const leave = absences.find((a) => a.personId === p.id && a.status !== "declined" && a.status !== "cancelled" && a.startDate <= end && a.endDate >= slot.date);
    if (leave) return { person: p, state: "off" as const, detail: `${leave.kind === "holiday" ? "Holiday" : leave.kind === "sick" ? "Off sick" : "Unavailable"}${leave.status === "pending" ? " (requested)" : ""}` };
    const draft = { ...slot, personIds: [p.id] } as Booking;
    const label = (x: Booking) => `${x.title || (x.kind ? `${LOGISTICS_SHORT[x.kind]} · ${jobs.get(x.jobId)?.title ?? "project"}` : jobs.get(x.jobId)?.title ?? "another booking")} · ${formatTimeRange(x.startTime, x.endTime)}`;
    // Everything they're already doing that day, so existing commitments are visible even when they don't clash.
    const sameDay = bookings.filter((x) => x.id !== slot.id && x.personIds.includes(p.id) && x.date <= end && (x.endDate ?? x.date) >= slot.date && (blocksTime(x) || !x.title));
    const clashing = blocksTime(draft) ? sameDay.filter((x) => blocksTime(x) && bookingsOverlap(draft, x)) : [];
    if (clashing.length) return { person: p, state: "busy" as const, detail: clashing.map(label).join("; "), also: sameDay.filter((x) => !clashing.includes(x)).map(label) };
    return { person: p, state: "free" as const, also: sameDay.map(label) };
  });
}

/**
 * Who can be put on a delivery / collection: only people with that responsibility (several
 * responsibilities = in each list). Anyone already on the booking stays listed so they can be
 * taken off. Archived people are left out. Responsibilities never affect Admin/Staff access.
 */
export function peopleFor(people: Person[], kind: LogisticsKind, keep: string[] = []): Person[] {
  const want = RESPONSIBILITY_FOR[kind];
  return people.filter((p) => (!p.archivedAt && p.responsibilities?.includes(want)) || keep.includes(p.id));
}
