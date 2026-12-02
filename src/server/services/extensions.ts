import "server-only";
/**
 * "Extend project": move a live project's planned finish LATER, with a reason,
 * keeping the original plan and a structured history (project_extensions).
 *
 *  - The first extension records the original planned start/finish on the
 *    project (plannedStartDate/plannedEndDate). Older projects are never given
 *    made-up history: without extensions, the current dates are the plan.
 *  - Allocations (bookings) are NOT extended: the result lists who is
 *    allocated and where their allocations stop, so the extra days can be
 *    resourced deliberately.
 *  - Genuine date mistakes are fixed with the normal date edit, which is
 *    recorded as a correction (records.updateJob), never as an extension.
 *  - Same permission as editing a project's dates (jobs.write).
 */
import { z } from "zod";
import type { Booking, ExtensionReason, Job, ProjectExtension } from "@/lib/types";
import { uid } from "@/lib/utils";
import { formatDayShort } from "@/lib/dates";
import { bookingEndDate } from "@/lib/schedule";
import { EXTENSION_REASONS, REASON_LABEL, calendarDays } from "@/lib/extensions";
import { scoped, tx } from "@/server/db";
import { denied, fail, ok, type Ctx, type Result } from "@/server/context";
import { audit, getJob } from "./records";

const REASONS = EXTENSION_REASONS.map((r) => r.value) as [ExtensionReason, ...ExtensionReason[]];
const input = z.object({
  newEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the new finish date"),
  reason: z.enum(REASONS, { message: "Choose a reason" }),
  notes: z.string().trim().max(2000).optional(),
});

export function listProjectExtensions(ctx: Ctx): ProjectExtension[] {
  return scoped(ctx).list<ProjectExtension>("project_extensions", { order: "created_at" });
}

export interface ExtendOutcome {
  job: Job;
  extension: ProjectExtension;
  /** People allocated to the project whose allocations end before the new finish (resource the extra days). */
  allocationsEndBefore: { personId: string; lastDay: string }[];
}

export function extendProject(ctx: Ctx, jobId: string, raw: unknown): Result<ExtendOutcome> {
  const no = denied(ctx, "jobs.write");
  if (no) return no;
  const j = getJob(ctx, jobId);
  if (!j) return fail("not_found", "Project not found");
  if (j.status === "completed" || j.status === "lost" || j.status === "quoted") return fail("conflict", "Only live projects can be extended.");
  const currentEnd = j.endDate ?? j.startDate;
  if (!currentEnd) return fail("invalid", "Set the project's planned dates first, then extend it.", { newEnd: "This project has no planned finish yet" });
  const p = input.safeParse(raw);
  if (!p.success) {
    const fe: Record<string, string> = {};
    for (const i of p.error.issues) fe[String(i.path[0])] ??= i.message;
    return fail("invalid", "Check the extension.", fe);
  }
  const v = p.data;
  if (v.newEnd <= currentEnd) return fail("invalid", `The new finish must be after ${formatDayShort(currentEnd)}.`, { newEnd: `Must be after ${formatDayShort(currentEnd)}` });
  const days = calendarDays(currentEnd, v.newEnd);
  const now = new Date().toISOString();
  const ext: ProjectExtension = { id: uid("ext"), jobId: j.id, previousEnd: currentEnd, newEnd: v.newEnd, days, reason: v.reason, notes: v.notes || undefined, createdBy: ctx.userName, createdByUserId: ctx.userId, createdAt: now };
  const job = tx(() => {
    const db = scoped(ctx);
    // The original plan is captured once, at the first extension.
    const baseline = j.plannedEndDate ? {} : { plannedStartDate: j.startDate, plannedEndDate: currentEnd };
    db.update<Job>("jobs", j.id, { ...baseline, endDate: v.newEnd });
    db.insert("project_extensions", ext);
    audit(ctx, "job.extended", `${j.customerName}'s ${j.title.toLowerCase()} extended by ${days} day${days === 1 ? "" : "s"} to ${formatDayShort(v.newEnd)} (${REASON_LABEL[v.reason]})`, "job", j.id);
    return getJob(ctx, j.id)!;
  });
  const bookings = scoped(ctx).list<Booking>("bookings", { where: "job_id = ?", params: [j.id] });
  const last = new Map<string, string>();
  for (const b of bookings) for (const pid of b.personIds) if (bookingEndDate(b) > (last.get(pid) ?? "")) last.set(pid, bookingEndDate(b));
  const allocationsEndBefore = [...last].filter(([, d]) => d < v.newEnd).map(([personId, lastDay]) => ({ personId, lastDay }));
  return ok({ job, extension: ext, allocationsEndBefore });
}

/** Reporting figures (no dashboard yet): extended projects, share, average extension, reasons, original vs revised duration. */
export function extensionStats(jobs: Job[], extensions: ProjectExtension[]) {
  const live = jobs.filter((j) => !["quoted", "lost"].includes(j.status) && j.startDate);
  const extendedIds = new Set(extensions.map((e) => e.jobId));
  const extended = live.filter((j) => extendedIds.has(j.id));
  const totals = extended.map((j) => extensions.filter((e) => e.jobId === j.id).reduce((s, e) => s + e.days, 0));
  const reasons = new Map<ExtensionReason, number>();
  for (const e of extensions) reasons.set(e.reason, (reasons.get(e.reason) ?? 0) + 1);
  const overran = jobs.filter((j) => j.status === "completed" && j.completedOn && (j.endDate ?? j.startDate) && j.completedOn > (j.endDate ?? j.startDate)!);
  return {
    projectsWithDates: live.length,
    extendedProjects: extended.length,
    percentExtended: live.length ? Math.round((extended.length / live.length) * 1000) / 10 : 0,
    averageExtensionDays: totals.length ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 10) / 10 : 0,
    reasons: [...reasons].sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason: REASON_LABEL[reason], count })),
    completedOverran: overran.length,
  };
}
