import "server-only";
/**
 * Project logistics: a project's material delivery and waste collection, saved as
 * calendar bookings with a kind (src/lib/logistics.ts has the shared rules).
 *
 *  - Only when the workspace has the feature on, for people who manage the schedule.
 *  - Only for confirmed projects (never a tender still being quoted, or lost).
 *  - One delivery and one collection per project: saving again updates them, never duplicates.
 *  - Clashes (double bookings, leave) are found with the calendar's own check and need
 *    the planner's confirmation, exactly like any other booking.
 *  - A collection can't be before the expected completion date.
 *  - Dates are never moved silently: changes to the project's dates are flagged and the
 *    planner confirms (resolveLogisticsFlag).
 */
import { z } from "zod";
import type { Booking, Job, LogisticsKind, Person } from "@/lib/types";
import { LOGISTICS_KINDS, LOGISTICS_LABEL, anchorFor, earliestDate, logisticsBlockedReason, logisticsEnabled, logisticsFlags, suggestedDate } from "@/lib/logistics";
import { formatDayShort, formatTimeRange } from "@/lib/dates";
import { uid } from "@/lib/utils";
import { scoped, tx } from "@/server/db";
import { denied, fail, ok, type Ctx, type Result } from "@/server/context";
import { audit, getJob } from "./records";
import { clashMessage, findClashes, type Clash } from "./team";

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 08:00");
const part = z
  .object({
    required: z.boolean().default(false),
    date: dateKey.optional().or(z.literal("")).transform((v) => v || undefined),
    startTime: time.optional().or(z.literal("")).transform((v) => v || undefined),
    endTime: time.optional().or(z.literal("")).transform((v) => v || undefined),
    personIds: z.array(z.string().min(1).max(80)).max(30).default([]),
    notes: z.string().trim().max(1000).optional().transform((v) => v || undefined),
  })
  .refine((v) => !v.required || !!v.date, { message: "Choose a date", path: ["date"] })
  .refine((v) => !v.startTime || !v.endTime || v.endTime > v.startTime, { message: "The end time must be after the start", path: ["endTime"] });
export const logisticsInputSchema = z.object({
  delivery: part.optional(),
  waste: part.optional(),
  /** The planner saw the clash warning and chose to book anyway. */
  confirmOverlap: z.boolean().default(false),
});
export type LogisticsInput = z.infer<typeof logisticsInputSchema>;
type Part = NonNullable<LogisticsInput["delivery"]>;

export type LogisticsClash = Clash & { logistics: LogisticsKind };

const now = () => new Date().toISOString();

function featureDenied(ctx: Ctx): Result<never> | null {
  const no = denied(ctx, "schedule.manage");
  if (no) return no;
  if (!logisticsEnabled(ctx.org)) return fail("forbidden", "Project logistics isn't switched on for this business.");
  return null;
}

function checkPeople(ctx: Ctx, ids: string[]): Result<never> | null {
  for (const pid of ids) {
    const p = scoped(ctx).get<Person>("people", pid);
    if (!p) return fail("not_found", "One of the people isn't in your team any more.", { personIds: "Choose people from your team" });
    if (p.archivedAt) return fail("invalid", `${p.name} is archived. Restore them before booking.`, { personIds: `${p.name} is archived` });
  }
  return null;
}

const slot = (p: Part, id?: string) => ({ id, date: p.date!, startTime: p.startTime, endTime: p.startTime ? p.endTime : undefined, personIds: [...new Set(p.personIds)] });

/**
 * Clash check before a project exists (the New project form): who would be double-booked
 * or on leave. Saves nothing.
 */
export function checkLogistics(ctx: Ctx, input: unknown): Result<{ clashes: LogisticsClash[] }> {
  const no = featureDenied(ctx);
  if (no) return no;
  const parsed = logisticsInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the delivery and collection details.");
  const clashes: LogisticsClash[] = [];
  for (const kind of LOGISTICS_KINDS) {
    const p = parsed.data[kind];
    if (p?.required && p.date) clashes.push(...findClashes(ctx, slot(p)).map((c) => ({ ...c, logistics: kind })));
  }
  return ok({ clashes });
}

/**
 * Save a project's delivery and collection. Ticked: created or updated (one of each, never
 * duplicated). Unticked: an existing one is cancelled. Clashes need confirmOverlap.
 */
export function saveProjectLogistics(ctx: Ctx, jobId: string, input: unknown): Result<{ delivery?: Booking; waste?: Booking }> & { clashes?: LogisticsClash[] } {
  const no = featureDenied(ctx);
  if (no) return no;
  const job = getJob(ctx, jobId);
  if (!job) return fail("not_found", "Project not found");
  const parsed = logisticsInputSchema.safeParse(input);
  if (!parsed.success) {
    const errs: Record<string, string> = {};
    for (const i of parsed.error.issues) errs[i.path.join(".")] ??= i.message;
    return fail("invalid", Object.values(errs)[0] ?? "Check the delivery and collection details.", errs);
  }
  const v = parsed.data;
  const wanted = LOGISTICS_KINDS.filter((k) => v[k]?.required);
  const blocked = logisticsBlockedReason(job);
  if (blocked && wanted.length) return fail("invalid", blocked, { status: blocked });

  const existing = Object.fromEntries(LOGISTICS_KINDS.map((k) => [k, scoped(ctx).list<Booking>("bookings", { where: "job_id = ? AND kind = ?", params: [jobId, k] })])) as Record<LogisticsKind, Booking[]>;
  const clashes: LogisticsClash[] = [];
  for (const kind of wanted) {
    const p = v[kind]!;
    const bad = checkPeople(ctx, p.personIds);
    if (bad) return bad;
    const earliest = earliestDate(job, kind);
    if (earliest && p.date! < earliest) return fail("invalid", `The collection can't be before the expected completion date (${formatDayShort(earliest)}).`, { [`${kind}.date`]: `Choose ${formatDayShort(earliest)} or later` });
    clashes.push(...findClashes(ctx, slot(p, existing[kind][0]?.id)).map((c) => ({ ...c, logistics: kind })));
  }
  if (clashes.length && !v.confirmOverlap) return { ...fail("conflict", clashMessage(clashes), { overlap: clashMessage(clashes) }), clashes };

  const saved: { delivery?: Booking; waste?: Booking } = {};
  tx(() => {
    for (const kind of LOGISTICS_KINDS) {
      const p = v[kind];
      if (!p) continue; // not part of this save: left exactly as it is
      const [current, ...dupes] = existing[kind];
      // Belt and braces: a project never ends up with two of the same kind.
      for (const d of dupes) scoped(ctx).remove("bookings", d.id);
      if (!p.required) {
        if (current) {
          scoped(ctx).remove("bookings", current.id);
          audit(ctx, "schedule.logistics_cancelled", `${LOGISTICS_LABEL[kind]} cancelled for ${job.title} (${job.customerName}) — was ${formatDayShort(current.date)}`, "job", job.id);
        }
        continue;
      }
      const s = slot(p, current?.id);
      const booking: Booking = {
        id: current?.id ?? uid("bk"),
        jobId: job.id,
        date: s.date,
        startTime: s.startTime,
        endTime: s.endTime,
        personIds: s.personIds,
        notes: p.notes,
        createdAt: current?.createdAt ?? now(),
        updatedAt: now(),
        createdBy: current?.createdBy ?? ctx.userName,
        kind,
        anchorDate: anchorFor(job, kind),
        // Bob's suggested date kept = "suggested"; any other date someone chose = "agreed".
        dateMode: s.date === suggestedDate(job, kind) ? "suggested" : "agreed",
      };
      if (current) {
        scoped(ctx).update<Booking>("bookings", booking.id, {
          ...booking,
          startTime: booking.startTime ?? (null as unknown as undefined),
          endTime: booking.endTime ?? (null as unknown as undefined),
          notes: booking.notes ?? (null as unknown as undefined),
        });
      } else scoped(ctx).insert("bookings", booking);
      const names = booking.personIds.map((id) => scoped(ctx).get<Person>("people", id)?.name ?? "someone");
      audit(
        ctx,
        current ? "schedule.logistics_updated" : "schedule.logistics_booked",
        `${LOGISTICS_LABEL[kind]} ${current ? "changed" : "booked"} for ${job.title} (${job.customerName}): ${formatDayShort(booking.date)} ${formatTimeRange(booking.startTime, booking.endTime)} — ${names.length ? names.join(", ") : "unassigned"}${clashes.some((c) => c.logistics === kind) ? " (overlap confirmed)" : ""}`,
        "job",
        job.id,
      );
      saved[kind] = scoped(ctx).get<Booking>("bookings", booking.id)!;
    }
  });
  return ok(saved);
}

/**
 * The project's dates changed and a delivery/collection was flagged: move it to the suggested
 * date ("move", with the usual clash check) or keep the agreed date ("keep"). Either way the
 * booking is then planned against the project's current dates, so the flag clears.
 */
export function resolveLogisticsFlag(ctx: Ctx, bookingId: string, action: unknown, confirmOverlap = false): Result<Booking> & { clashes?: Clash[] } {
  const no = featureDenied(ctx);
  if (no) return no;
  const b = scoped(ctx).get<Booking>("bookings", bookingId);
  if (!b || !b.kind) return fail("not_found", "That delivery or collection no longer exists.");
  const job = getJob(ctx, b.jobId) as Job | undefined;
  if (!job) return fail("not_found", "Project not found");
  if (action !== "move" && action !== "keep") return fail("invalid", "Choose move or keep");
  const flag = logisticsFlags(job, [b])[0];
  if (!flag) return ok(b);
  if (action === "keep" && flag.reason === "before_completion") return fail("invalid", "A collection can't stay before the expected completion date. Move it, or change the dates.");
  const patch: Partial<Booking> = { anchorDate: anchorFor(job, b.kind), dateMode: "agreed", updatedAt: now() };
  if (action === "move") {
    patch.date = flag.suggested!;
    const clashes = findClashes(ctx, { ...b, date: patch.date, endDate: undefined });
    if (clashes.length && !confirmOverlap) return { ...fail("conflict", clashMessage(clashes), { overlap: clashMessage(clashes) }), clashes };
    patch.dateMode = patch.date === suggestedDate(job, b.kind) ? "suggested" : "agreed";
  }
  tx(() => {
    scoped(ctx).update<Booking>("bookings", b.id, patch);
    audit(
      ctx,
      "schedule.logistics_date_confirmed",
      action === "move"
        ? `${LOGISTICS_LABEL[b.kind!]} for ${job.title} moved from ${formatDayShort(b.date)} to ${formatDayShort(patch.date!)} after the project dates changed`
        : `${LOGISTICS_LABEL[b.kind!]} for ${job.title} kept on ${formatDayShort(b.date)} after the project dates changed`,
      "job",
      job.id,
    );
  });
  return ok(scoped(ctx).get<Booking>("bookings", b.id)!);
}
