import "server-only";
/**
 * Deleting projects and tenders — safely (Admins only).
 *
 *  - Soft delete: the record is marked deleted (who, when) and disappears from
 *    every list, the Diary, calendar feeds and Ask Bob. Nothing is erased:
 *    tasks, materials, documents, photos and past allocations stay stored, and
 *    an Admin can restore it from Settings → Recently deleted.
 *  - Future allocations are released (taken off the diary, so people are free
 *    again) but remembered on the project; restoring puts back those that don't
 *    clash now, and says which were left off.
 *  - A project with money records (invoices, payments, costs or supplier bills)
 *    can't be deleted — those records must never be silently removed or
 *    altered. It can be archived instead: off the live lists and the Diary,
 *    still in Money, and restorable.
 *  - A tender that has already been won is a project — delete the project instead.
 *  - Every delete, archive and restore is recorded in the activity history.
 */
import type { Booking, Enquiry, Job } from "@/lib/types";
import { todayKey } from "@/lib/utils";
import { bookingEndDate } from "@/lib/schedule";
import { scoped, tx } from "@/server/db";
import { denied, fail, ok, type Ctx, type Result } from "@/server/context";
import { audit } from "./records";
import { findClashes } from "./team";

const now = () => new Date().toISOString();
const count = (ctx: Ctx, table: "invoices" | "payments" | "expenses" | "bills" | "materials" | "job_files" | "bookings", jobId: string, extra = "") =>
  scoped(ctx).list<{ id: string }>(table, { where: `job_id = ?${extra}`, params: [jobId] }).length;

export interface DeletionImpact {
  tasks: number;
  futureAllocations: number;
  pastAllocations: number;
  materials: number;
  files: number;
  invoices: number;
  payments: number;
  costs: number;
  bills: number;
  /** Money records exist, so the project can be archived but not deleted. */
  financial: boolean;
}

function rawJob(ctx: Ctx, id: string): Job | undefined {
  return scoped(ctx).get<Job>("jobs", id);
}

/** What deleting this project would affect (shown before anything happens). */
export function projectDeletionImpact(ctx: Ctx, jobId: string): Result<DeletionImpact> {
  const no = denied(ctx, "data.delete");
  if (no) return no;
  const j = rawJob(ctx, jobId);
  if (!j || j.deletedAt) return fail("not_found", "Project not found");
  const today = todayKey();
  const bookings = scoped(ctx).list<Booking>("bookings", { where: "job_id = ?", params: [jobId] });
  const impact: DeletionImpact = {
    tasks: scoped(ctx).list<{ id: string }>("tasks", { where: "related_type = 'job' AND related_id = ? AND (done IS NULL OR done = 0)", params: [jobId] }).length,
    futureAllocations: bookings.filter((b) => bookingEndDate(b) >= today).length,
    pastAllocations: bookings.filter((b) => bookingEndDate(b) < today).length,
    materials: count(ctx, "materials", jobId),
    files: count(ctx, "job_files", jobId, " AND deleted_at IS NULL"),
    invoices: count(ctx, "invoices", jobId),
    payments: count(ctx, "payments", jobId),
    costs: count(ctx, "expenses", jobId),
    bills: count(ctx, "bills", jobId),
    financial: false,
  };
  impact.financial = impact.invoices + impact.payments + impact.costs + impact.bills > 0;
  return ok(impact);
}

export function deleteProject(ctx: Ctx, jobId: string): Result<{ releasedAllocations: number }> {
  const impact = projectDeletionImpact(ctx, jobId);
  if (!impact.ok) return impact;
  const j = rawJob(ctx, jobId)!;
  if (impact.value.financial)
    return fail("conflict", `${j.title} has money records (invoices, payments, costs or bills), so it can't be deleted — those must stay intact. Archive it instead: it leaves the live lists and the Diary, and stays in Money.`);
  return tx(() => {
    const db = scoped(ctx);
    const future = releaseFuture(ctx, jobId);
    db.update<Job & { releasedBookings: Booking[] }>("jobs", jobId, { deletedAt: now(), deletedBy: ctx.userName, releasedBookings: future });
    audit(ctx, "job.deleted", `Deleted ${j.title}${future.length ? ` — ${future.length} future allocation${future.length === 1 ? "" : "s"} released` : ""} (restorable from Recently deleted)`, "job", jobId);
    return ok({ releasedAllocations: future.length });
  });
}

/** Take a project's future allocations off the diary, remembering them on the project for a later restore. */
function releaseFuture(ctx: Ctx, jobId: string): Booking[] {
  const db = scoped(ctx);
  const today = todayKey();
  const future = db.list<Booking>("bookings", { where: "job_id = ?", params: [jobId] }).filter((b) => bookingEndDate(b) >= today);
  for (const b of future) db.remove("bookings", b.id);
  return future;
}

/** Put remembered allocations back where nobody now clashes; returns [restored, left off]. */
function putBack(ctx: Ctx, released: Booking[] | undefined): [number, number] {
  const db = scoped(ctx);
  let restored = 0;
  let leftOff = 0;
  for (const b of released ?? []) {
    if (db.get<Booking>("bookings", b.id) || findClashes(ctx, b).length) {
      leftOff++;
      continue;
    }
    db.insert("bookings", b);
    restored++;
  }
  return [restored, leftOff];
}

/** Archive: for a project with money records — off the live lists and the Diary (future allocations released), still in Money. */
export function archiveProject(ctx: Ctx, jobId: string, archived = true): Result<{ allocations: number; leftOff: number }> {
  const no = denied(ctx, "data.delete");
  if (no) return no;
  const j = rawJob(ctx, jobId) as (Job & { releasedBookings?: Booking[] }) | undefined;
  if (!j || j.deletedAt) return fail("not_found", "Project not found");
  return tx(() => {
    const db = scoped(ctx);
    if (archived) {
      if (j.archivedAt) return ok({ allocations: 0, leftOff: 0 });
      const future = releaseFuture(ctx, jobId);
      db.update<Job & { releasedBookings: Booking[] }>("jobs", jobId, { archivedAt: now(), archivedBy: ctx.userName, releasedBookings: future });
      audit(ctx, "job.archived", `Archived ${j.title}${future.length ? ` — ${future.length} future allocation${future.length === 1 ? "" : "s"} released` : ""}`, "job", jobId);
      return ok({ allocations: future.length, leftOff: 0 });
    }
    if (!j.archivedAt) return ok({ allocations: 0, leftOff: 0 });
    db.update<Job>("jobs", jobId, { archivedAt: null, archivedBy: null, releasedBookings: null } as unknown as Partial<Job>);
    const [restored, leftOff] = putBack(ctx, j.releasedBookings);
    audit(ctx, "job.unarchived", `Restored ${j.title} from the archive${leftOff ? ` — ${leftOff} allocation${leftOff === 1 ? "" : "s"} left off because of clashes` : ""}`, "job", jobId);
    return ok({ allocations: restored, leftOff });
  });
}

export function restoreProject(ctx: Ctx, jobId: string): Result<{ restoredAllocations: number; leftOff: number }> {
  const no = denied(ctx, "data.delete");
  if (no) return no;
  const j = rawJob(ctx, jobId) as (Job & { releasedBookings?: Booking[] }) | undefined;
  if (!j) return fail("not_found", "Project not found");
  if (!j.deletedAt) return ok({ restoredAllocations: 0, leftOff: 0 });
  return tx(() => {
    const db = scoped(ctx);
    db.update<Job>("jobs", jobId, { deletedAt: null, deletedBy: null, releasedBookings: null } as unknown as Partial<Job>);
    const [restored, leftOff] = putBack(ctx, j.releasedBookings);
    audit(ctx, "job.restored", `Restored ${j.title}${restored ? ` with ${restored} allocation${restored === 1 ? "" : "s"}` : ""}${leftOff ? ` — ${leftOff} left off because of clashes` : ""}`, "job", jobId);
    return ok({ restoredAllocations: restored, leftOff });
  });
}

export function deleteTender(ctx: Ctx, enquiryId: string): Result<true> {
  const no = denied(ctx, "data.delete");
  if (no) return no;
  const e = scoped(ctx).get<Enquiry>("enquiries", enquiryId);
  if (!e || e.deletedAt) return fail("not_found", "Tender not found");
  if (e.jobId) return fail("conflict", "This tender was won and is now a project — delete the project instead.");
  return tx(() => {
    scoped(ctx).update<Enquiry>("enquiries", enquiryId, { deletedAt: now(), deletedBy: ctx.userName });
    audit(ctx, "enquiry.deleted", `Deleted ${e.customerName}'s ${e.title.toLowerCase()} (restorable from Recently deleted)`, "enquiry", enquiryId);
    return ok(true as const);
  });
}

export function restoreTender(ctx: Ctx, enquiryId: string): Result<true> {
  const no = denied(ctx, "data.delete");
  if (no) return no;
  const e = scoped(ctx).get<Enquiry>("enquiries", enquiryId);
  if (!e) return fail("not_found", "Tender not found");
  if (!e.deletedAt) return ok(true as const);
  return tx(() => {
    scoped(ctx).update<Enquiry>("enquiries", enquiryId, { deletedAt: null, deletedBy: null } as unknown as Partial<Enquiry>);
    audit(ctx, "enquiry.restored", `Restored ${e.customerName}'s ${e.title.toLowerCase()}`, "enquiry", enquiryId);
    return ok(true as const);
  });
}

export interface RecentlyDeleted {
  projects: { id: string; title: string; customerName: string; deletedAt: string; deletedBy?: string }[];
  archived: { id: string; title: string; customerName: string; archivedAt: string; archivedBy?: string }[];
  tenders: { id: string; title: string; customerName: string; deletedAt: string; deletedBy?: string }[];
}

/** For Settings → Recently deleted (Admins only; empty for everyone else). */
export function listRecentlyDeleted(ctx: Ctx): RecentlyDeleted {
  if (denied(ctx, "data.delete")) return { projects: [], archived: [], tenders: [] };
  const db = scoped(ctx);
  const customers = new Map(db.list<{ id: string; name: string }>("customers").map((c) => [c.id, c.name]));
  const jobs = db.list<Job>("jobs", { where: "deleted_at IS NOT NULL OR archived_at IS NOT NULL", order: "COALESCE(deleted_at, archived_at) DESC" });
  return {
    projects: jobs.filter((j) => j.deletedAt).map((j) => ({ id: j.id, title: j.title, customerName: customers.get(j.customerId) ?? "", deletedAt: j.deletedAt!, deletedBy: j.deletedBy })),
    archived: jobs.filter((j) => !j.deletedAt && j.archivedAt).map((j) => ({ id: j.id, title: j.title, customerName: customers.get(j.customerId) ?? "", archivedAt: j.archivedAt!, archivedBy: j.archivedBy })),
    tenders: db.list<Enquiry>("enquiries", { where: "deleted_at IS NOT NULL", order: "deleted_at DESC" }).map((e) => ({ id: e.id, title: e.title, customerName: e.customerName, deletedAt: e.deletedAt!, deletedBy: e.deletedBy })),
  };
}
