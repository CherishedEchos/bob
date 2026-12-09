/**
 * What the project page's Overview shows: only what's relevant now.
 *
 *  - `upcomingDays`: the next few working days on the project — who's on site,
 *    deliveries, collections and linked calendar entries — so anyone can see
 *    where to be and who they're with.
 *  - `attentionItems`: the short list of things that need someone to act
 *    (unassigned days, overdue tasks, late materials, unanswered extras…).
 *    Empty when nothing needs attention, so the page shows nothing.
 *
 * Pure functions over existing records — no new data is stored.
 */
import type { Booking, Job, Material, Task, Variation } from "./types";
import { addDays, rangeKeys } from "./dates";
import { isAllocation, uncoveredRuns } from "./project-team";
import { logisticsFlags, isLogistics } from "./logistics";

const endOf = (b: Pick<Booking, "date" | "endDate">) => b.endDate ?? b.date;

export interface UpcomingDay {
  date: string;
  /** People allocated that day (person ids), in the order first booked. */
  personIds: string[];
  /** Project days nobody is allocated to. */
  unassigned: boolean;
  logistics: Booking[];
  entries: Booking[];
}

/**
 * Up to `limit` days from `from` (today, or the project start if later) that have
 * something on: an allocation, a delivery/collection, an entry, or an unassigned project day.
 */
export function upcomingDays(job: Pick<Job, "id" | "startDate" | "endDate">, bookings: Booking[], from: string, opts: { horizon?: number; limit?: number } = {}): UpcomingDay[] {
  const horizon = opts.horizon ?? 21;
  const limit = opts.limit ?? 5;
  const start = job.startDate && job.startDate > from ? job.startDate : from;
  const mine = bookings.filter((b) => b.jobId === job.id);
  const allocs = mine.filter((b) => isAllocation(b) && b.personIds.length);
  const projectEnd = job.endDate ?? job.startDate;
  const out: UpcomingDay[] = [];
  for (const d of rangeKeys(start, addDays(start, horizon))) {
    const on = (b: Booking) => b.date <= d && endOf(b) >= d;
    const people = [...new Set(allocs.filter(on).flatMap((b) => b.personIds))];
    const inProject = !!job.startDate && d >= job.startDate && !!projectEnd && d <= projectEnd;
    const logistics = mine.filter((b) => isLogistics(b) && b.date === d);
    const entries = mine.filter((b) => !!b.title && on(b));
    const unassigned = inProject && !people.length;
    if (people.length || logistics.length || entries.length || unassigned) out.push({ date: d, personIds: people, unassigned, logistics, entries });
    if (out.length >= limit) break;
  }
  return out;
}

export type AttentionKind = "no_dates" | "unassigned" | "logistics" | "overdue_tasks" | "materials" | "extras" | "handover" | "site";

export interface AttentionItem {
  kind: AttentionKind;
  text: string;
  /** Unassigned runs, for the text and the Edit team action. */
  runs?: [string, string][];
  count?: number;
}

export interface AttentionInput {
  job: Job;
  bookings: Booking[];
  tasks: Task[];
  materials: Material[];
  variations: Variation[];
  today: string;
  /** Feature and permission switches — items only appear for people who can act or should know. */
  logistics: boolean;
  money: boolean;
  manager: boolean;
  handoverStarted: boolean;
  fmt: (d: string) => string;
}

const LIVE = (j: Pick<Job, "status">) => !["completed", "lost", "quoted"].includes(j.status);

export function attentionItems(i: AttentionInput): AttentionItem[] {
  const { job: j, today, fmt } = i;
  const out: AttentionItem[] = [];
  const live = LIVE(j);
  if (live && !j.startDate) out.push({ kind: "no_dates", text: "No start date yet — add the dates so the team can be planned" });
  if (live && j.startDate) {
    const end = j.endDate ?? j.startDate;
    const from = j.startDate > today ? j.startDate : today;
    if (from <= end) {
      const mine = i.bookings.filter((b) => b.jobId === j.id);
      const anyone = mine.some((b) => isAllocation(b) && b.personIds.length);
      const runs = uncoveredRuns(j, mine, from, end);
      if (runs.length) {
        const days = runs.reduce((n, [a, b]) => n + rangeKeys(a, b).length, 0);
        const shown = runs.slice(0, 3).map(([a, b]) => (a === b ? fmt(a) : `${fmt(a)}–${fmt(b)}`)).join(", ");
        out.push({ kind: "unassigned", runs, count: days, text: `${!anyone ? "Nobody allocated yet" : `${days} day${days === 1 ? "" : "s"} with nobody allocated`}: ${shown}${runs.length > 3 ? "…" : ""}` });
      }
    }
  }
  if (i.logistics && live) {
    const flags = logisticsFlags(j, i.bookings);
    if (flags.length) out.push({ kind: "logistics", count: flags.length, text: flags.length === 1 ? `The ${flags[0]!.kind === "delivery" ? "delivery" : "collection"} date needs checking` : "Delivery and collection dates need checking" });
  }
  const overdue = i.tasks.filter((t) => t.relatedType === "job" && t.relatedId === j.id && !t.done && t.dueDate < today);
  if (overdue.length) out.push({ kind: "overdue_tasks", count: overdue.length, text: overdue.length === 1 ? `Overdue task: ${overdue[0]!.title}` : `${overdue.length} overdue tasks` });
  const late = i.materials.filter((m) => m.jobId === j.id && m.status === "to_order" && !!m.neededBy && m.neededBy <= addDays(today, 2));
  if (late.length) out.push({ kind: "materials", count: late.length, text: late.length === 1 ? `${late[0]!.item} still to order — needed ${fmt(late[0]!.neededBy!)}` : `${late.length} materials still to order and needed soon` });
  if (i.money) {
    const waiting = i.variations.filter((v) => v.jobId === j.id && v.status === "proposed" && !v.deletedAt);
    if (waiting.length) out.push({ kind: "extras", count: waiting.length, text: `${waiting.length} extra${waiting.length === 1 ? "" : "s"} waiting for the customer's approval` });
  }
  if (i.manager && (j.status === "snagging" || j.status === "completed") && !i.handoverStarted) out.push({ kind: "handover", text: "Customer handover not started" });
  if (live && !j.siteAddress) out.push({ kind: "site", text: "Site address missing — only the town is recorded" });
  return out;
}

/** "Day 3 of 5", "Starts in 4 days", "Finished 2 days ago" — or nothing when it isn't useful. */
export function progressLabel(j: Pick<Job, "startDate" | "endDate" | "status">, today: string): string | undefined {
  if (!j.startDate || !LIVE(j)) return undefined;
  const end = j.endDate ?? j.startDate;
  const total = rangeKeys(j.startDate, end).length;
  if (today < j.startDate) {
    const n = rangeKeys(today, j.startDate).length - 1;
    return n === 1 ? "Starts tomorrow" : `Starts in ${n} days`;
  }
  if (today > end) {
    const n = rangeKeys(end, today).length - 1;
    return `${n} day${n === 1 ? "" : "s"} past the planned finish`;
  }
  return `Day ${rangeKeys(j.startDate, today).length} of ${total}`;
}

export { isAllocation };
