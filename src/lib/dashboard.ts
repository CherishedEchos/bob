/**
 * The Overview dashboard's figures and "Needs attention" list, built only from
 * records already in the workspace and the same rules the rest of Bob uses
 * (invoice balances, tender stages, enquiry replies, task due dates). Nothing
 * here is estimated: no trends, no completion guesses from elapsed time.
 *
 * Money is only included when the caller says the signed-in person can see it
 * (Admins). Staff payloads don't carry invoices anyway; this is belt and braces.
 */
import type { Booking, Job, Snapshot } from "@/lib/types";
import { invoiceBalance, isInvoiceOutstanding, isInvoiceOverdue, isOpenEnquiry, needsReply, todaysPriorities, type PriorityItem } from "@/lib/derive";
import { bookingEndDate } from "@/lib/schedule";
import { todayKey } from "@/lib/utils";
import { addDays } from "@/lib/dates";
import { onPricingStage, tenderStatusOf } from "@/components/pricing/stage";

/** A live project: won and not finished (the Live Projects list). Quoted projects sit in Tenders. */
export const isLiveJob = (j: Pick<Job, "status" | "archivedAt">) => !["completed", "lost", "quoted"].includes(j.status) && !j.archivedAt;

const onDay = (b: Pick<Booking, "date" | "endDate">, d: string) => b.date <= d && bookingEndDate(b) >= d;

export type GlanceData = Pick<Snapshot, "jobs" | "enquiries" | "quotes" | "tasks" | "materials" | "invoices" | "people" | "absences" | "bookings">;

export interface Glance {
  live: { total: number; inProgress: number; byStatus: { scheduled: number; awaitingDeposit: number; inProgress: number; snagging: number } };
  pipeline: { total: number; awaitingReply: number; enquiriesInProgress: number; toPrice: number; priced: number };
  /** Only when money can be shown. */
  money?: { owed: number; outstanding: number; overdue: number; overdueCount: number };
  tasks: { open: number; overdue: number; dueToday: number };
  materials: { toOrder: number; neededSoon: number; overdueDeliveries: number; ordered: number };
  team: { total: number; working: number; off: number; unallocated: number };
}

export function businessGlance(data: GlanceData, opts: { includeFinance: boolean; today?: string }): Glance {
  const today = opts.today ?? todayKey();
  const live = data.jobs.filter(isLiveJob);
  const n = (s: Job["status"]) => live.filter((j) => j.status === s).length;

  // Enquiries still with the customer-facing team, and tenders being priced or waiting on the customer.
  const openEnquiries = data.enquiries.filter((e) => isOpenEnquiry(e) && !e.jobId && !onPricingStage(e));
  const tenders = data.enquiries.filter(onPricingStage).map((e) => tenderStatusOf(e, data.quotes));
  const quotedProjects = data.jobs.filter((j) => j.status === "quoted" && !j.archivedAt && !j.deletedAt).length;
  const awaitingReply = openEnquiries.filter(needsReply).length;
  const toPrice = tenders.filter((s) => s === "to_visit" || s === "to_price").length;
  const priced = tenders.filter((s) => s === "priced").length + quotedProjects;

  const openTasks = data.tasks.filter((t) => !t.done);

  const mats = data.materials ?? [];
  const toOrder = mats.filter((m) => m.status === "to_order");
  const ordered = mats.filter((m) => m.status === "ordered");

  const team = data.people.filter((p) => !p.archivedAt);
  const ids = new Set(team.map((p) => p.id));
  const off = new Set(data.absences.filter((a) => a.status === "approved" && a.startDate <= today && a.endDate >= today && ids.has(a.personId)).map((a) => a.personId));
  const booked = new Set(data.bookings.filter((b) => onDay(b, today)).flatMap((b) => b.personIds).filter((id) => ids.has(id) && !off.has(id)));

  return {
    live: { total: live.length, inProgress: n("in_progress") + n("snagging"), byStatus: { scheduled: n("scheduled"), awaitingDeposit: n("awaiting_deposit"), inProgress: n("in_progress"), snagging: n("snagging") } },
    pipeline: { total: openEnquiries.length + toPrice + priced, awaitingReply, enquiriesInProgress: openEnquiries.length - awaitingReply, toPrice, priced },
    money: opts.includeFinance
      ? {
          owed: data.invoices.filter(isInvoiceOutstanding).reduce((s, i) => s + invoiceBalance(i), 0),
          outstanding: data.invoices.filter(isInvoiceOutstanding).length,
          overdue: data.invoices.filter(isInvoiceOverdue).reduce((s, i) => s + invoiceBalance(i), 0),
          overdueCount: data.invoices.filter(isInvoiceOverdue).length,
        }
      : undefined,
    tasks: { open: openTasks.length, overdue: openTasks.filter((t) => t.dueDate && t.dueDate < today).length, dueToday: openTasks.filter((t) => t.dueDate === today).length },
    materials: {
      toOrder: toOrder.length,
      neededSoon: toOrder.filter((m) => m.neededBy && m.neededBy <= addDays(today, 3)).length,
      overdueDeliveries: ordered.filter((m) => m.expectedDelivery && m.expectedDelivery < today).length,
      ordered: ordered.length,
    },
    team: { total: team.length, working: booked.size, off: off.size, unallocated: Math.max(0, team.length - booked.size - off.size) },
  };
}

/* ----------------------------- Needs attention ----------------------------- */

export type AttentionItem =
  | { kind: "priority"; id: string; urgency: number; item: PriorityItem }
  | { kind: "delivery"; id: string; urgency: number; jobId: string; title: string; detail: string; count: number }
  | { kind: "finishing"; id: string; urgency: number; jobId: string; title: string; detail: string; endDate: string };

const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Real issues, most urgent first: everything on "What needs sorting today?"
 * (replies, follow-ups, overdue tasks, overdue invoices and deposits, bills,
 * materials needed this week), plus deliveries that are past their expected
 * date and live projects within a week of (or past) their scheduled finish
 * that still have open tasks or materials not on site.
 */
export function needsAttention(data: GlanceData & Partial<Pick<Snapshot, "payments" | "customers" | "bills">>, opts: { includeFinance: boolean; today?: string }): AttentionItem[] {
  const today = opts.today ?? todayKey();
  const out: AttentionItem[] = todaysPriorities(
    { enquiries: data.enquiries, jobs: data.jobs, payments: data.payments ?? [], tasks: data.tasks, invoices: data.invoices, quotes: data.quotes, customers: data.customers ?? [], bills: data.bills, materials: data.materials },
    { includeFinance: opts.includeFinance },
  ).map((item) => ({ kind: "priority", id: item.id, urgency: item.urgency, item }));

  const jobs = new Map(data.jobs.map((j) => [j.id, j]));
  const late = new Map<string, number>();
  for (const m of (data.materials ?? []).filter((x) => x.status === "ordered" && x.expectedDelivery && x.expectedDelivery < today)) late.set(m.jobId, (late.get(m.jobId) ?? 0) + 1);
  for (const [jobId, count] of late) {
    const j = jobs.get(jobId);
    if (!j || !isLiveJob(j)) continue;
    out.push({ kind: "delivery", id: `late_${jobId}`, urgency: 8, jobId, count, title: j.title, detail: `${plural(count, "delivery", "deliveries")} past the expected date · ${j.customerName}` });
  }

  for (const j of data.jobs.filter((x) => isLiveJob(x) && !x.deletedAt && x.endDate && x.endDate <= addDays(today, 7))) {
    const tasks = data.tasks.filter((t) => !t.done && t.relatedType === "job" && t.relatedId === j.id).length;
    const notOnSite = (data.materials ?? []).filter((m) => m.jobId === j.id && m.status !== "on_site").length;
    if (!tasks && !notOnSite) continue;
    const past = j.endDate! < today; // the workspace's today, not the server clock
    const when = past ? `Scheduled to finish ${shortDate(j.endDate!)}` : j.endDate === today ? "Scheduled to finish today" : `Finishes ${shortDate(j.endDate!)}`;
    const open = [tasks ? plural(tasks, "open task") : "", notOnSite ? `${plural(notOnSite, "material")} not on site` : ""].filter(Boolean).join(", ");
    out.push({ kind: "finishing", id: `finish_${j.id}`, urgency: past ? 7 : 11, jobId: j.id, endDate: j.endDate!, title: j.title, detail: `${when} · ${open}` });
  }

  return out.sort((a, b) => a.urgency - b.urgency);
}
