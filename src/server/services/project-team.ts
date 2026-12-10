import "server-only";
/**
 * A project's team (src/lib/project-team.ts has the shared rules): add, remove or change
 * who is allocated to the installation and on which days, in one save.
 *
 *  - Admins and Staff with schedule.manage only; live projects only (never a tender, lost or completed).
 *  - The project's own start and completion dates are never changed here.
 *  - People whose days don't change are left exactly as they are (their bookings untouched).
 *  - A changed person's allocations on this project are replaced by one booking per run of
 *    consecutive days — never duplicated. Their usual hours and instructions are kept.
 *  - Newly added days are checked for double bookings and leave with the calendar's own
 *    check; the planner confirms before anything is saved (confirmOverlap).
 */
import { z } from "zod";
import type { Booking, Job, Person } from "@/lib/types";
import { allocationBlockedReason } from "@/lib/derive";
import { formatDayShort } from "@/lib/dates";
import { uid } from "@/lib/utils";
import { dayRuns, draftDays, isAllocation, projectDays, projectTeam } from "@/lib/project-team";
import { scoped, tx } from "@/server/db";
import { denied, fail, ok, type Ctx, type Result } from "@/server/context";
import { audit, getJob } from "./records";
import { clashMessage, findClashes, type Clash } from "./team";

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const member = z.object({
  personId: z.string().min(1).max(80),
  mode: z.enum(["full", "days"]),
  days: z.array(dateKey).max(400).default([]),
});
export const projectTeamInputSchema = z.object({
  members: z.array(member).max(40).default([]),
  confirmOverlap: z.boolean().default(false),
});
const checkSchema = projectTeamInputSchema.extend({
  startDate: dateKey,
  endDate: dateKey.optional().or(z.literal("")).transform((v) => v || undefined),
  weekendWork: z.enum(["saturday", "weekend"]).optional().or(z.literal("")).transform((v) => v || undefined),
});

const now = () => new Date().toISOString();
const span = (runs: [string, string][]) => runs.map(([a, b]) => (a === b ? formatDayShort(a) : `${formatDayShort(a)}–${formatDayShort(b)}`)).join(", ");

function checkPeople(ctx: Ctx, ids: string[], keep: Set<string>): Result<never> | null {
  for (const pid of ids) {
    const p = scoped(ctx).get<Person>("people", pid);
    if (!p) return fail("not_found", "One of the people isn't in your team any more.", { members: "Choose people from your team" });
    if (p.archivedAt && !keep.has(pid)) return fail("invalid", `${p.name} is archived. Restore them before allocating.`, { members: `${p.name} is archived` });
  }
  return null;
}

/** Double bookings / leave for the days being added (whole runs, so the message reads naturally). */
function clashesFor(ctx: Ctx, added: Map<string, string[]>, ignore: Set<string>): Clash[] {
  const out: Clash[] = [];
  for (const [personId, days] of added)
    for (const [date, end] of dayRuns(days))
      out.push(...findClashes(ctx, { date, endDate: end !== date ? end : undefined, personIds: [personId] }).filter((c) => !ignore.has(c.bookingId)));
  return out;
}

/** Clash check before a project exists (New project): saves nothing. */
export function checkProjectTeam(ctx: Ctx, input: unknown): Result<{ clashes: Clash[] }> {
  const no = denied(ctx, "schedule.manage");
  if (no) return no;
  const parsed = checkSchema.safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the team and the project dates.");
  const v = parsed.data;
  const dates = { startDate: v.startDate, endDate: v.endDate, weekendWork: v.weekendWork };
  const added = new Map(v.members.map((m) => [m.personId, draftDays(m, dates)]));
  return ok({ clashes: clashesFor(ctx, added, new Set()) });
}

export function saveProjectTeam(ctx: Ctx, jobId: string, input: unknown): Result<{ changed: number }> & { clashes?: Clash[] } {
  const no = denied(ctx, "schedule.manage");
  if (no) return no;
  const job = getJob(ctx, jobId) as Job | undefined;
  if (!job) return fail("not_found", "Project not found");
  const blocked = allocationBlockedReason(job);
  if (blocked) return fail("invalid", blocked, { jobId: blocked });
  if (!job.startDate) return fail("invalid", "Add the project's start and completion dates first, then allocate the team.", { startDate: "Add a start date" });
  const parsed = projectTeamInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the team.");
  const v = parsed.data;
  if (new Set(v.members.map((m) => m.personId)).size !== v.members.length) return fail("invalid", "Each person can only be on the team once.");

  const all = scoped(ctx).list<Booking>("bookings", { where: "job_id = ?", params: [job.id] }).filter(isAllocation);
  const current = new Map(projectTeam(job, all).map((t) => [t.personId, t]));
  const bad = checkPeople(ctx, v.members.map((m) => m.personId), new Set(current.keys()));
  if (bad) return bad;
  for (const m of v.members) if (m.mode === "days" && !draftDays(m, job).length) {
    const p = scoped(ctx).get<Person>("people", m.personId);
    return fail("invalid", `Choose at least one day for ${p?.name ?? "each person"}, or remove them.`, { members: "Choose at least one day" });
  }

  // What each person ends up with. Days outside the project dates are kept for people who stay.
  const wanted = new Map<string, string[]>();
  for (const m of v.members) wanted.set(m.personId, [...draftDays(m, job), ...(current.get(m.personId)?.outside ?? [])].sort());
  const people = new Set([...current.keys(), ...wanted.keys()]);
  const changes: { personId: string; before: string[]; after: string[] }[] = [];
  for (const pid of people) {
    const c = current.get(pid);
    const before = c ? [...c.days, ...c.outside].sort() : [];
    const after = wanted.get(pid) ?? [];
    if (before.join() !== after.join()) changes.push({ personId: pid, before, after });
  }
  if (!changes.length) return ok({ changed: 0 });

  const added = new Map(changes.map((c) => [c.personId, c.after.filter((d) => !c.before.includes(d))]).filter(([, d]) => d.length) as [string, string[]][]);
  const clashes = clashesFor(ctx, added, new Set(all.map((b) => b.id)));
  if (clashes.length && !v.confirmOverlap) return { ...fail("conflict", clashMessage(clashes), { overlap: clashMessage(clashes) }), clashes };

  const name = (pid: string) => scoped(ctx).get<Person>("people", pid)?.name ?? "Someone";
  const range = projectDays(job);
  tx(() => {
    for (const ch of changes) {
      const mine = all.filter((b) => b.personIds.includes(ch.personId));
      // Their usual hours and instructions carry over to the new days.
      const template = mine[0];
      for (const b of mine) {
        const rest = b.personIds.filter((p) => p !== ch.personId);
        // Shared allocation: just take this person off it (the others keep theirs).
        if (rest.length) scoped(ctx).update<Booking>("bookings", b.id, { personIds: rest, updatedAt: now() });
        else scoped(ctx).remove("bookings", b.id);
      }
      for (const [date, end] of dayRuns(ch.after)) {
        scoped(ctx).insert("bookings", {
          id: uid("bk"),
          jobId: job.id,
          date,
          endDate: end !== date ? end : undefined,
          startTime: template?.startTime,
          endTime: template?.startTime ? template.endTime : undefined,
          personIds: [ch.personId],
          notes: template?.notes,
          createdAt: now(),
          updatedAt: now(),
          createdBy: ctx.userName,
        } satisfies Booking);
      }
    }
    const lines = changes.map((ch) => {
      const inRange = ch.after.filter((d) => range.includes(d));
      if (!ch.after.length) return `${name(ch.personId)} removed`;
      return `${name(ch.personId)} ${ch.before.length ? "now" : "added"}: ${range.length && inRange.length === range.length ? "full project" : span(dayRuns(ch.after))}`;
    });
    audit(ctx, "schedule.team_updated", `Team updated on ${job.title} (${job.customerName}): ${lines.join("; ")}${clashes.length ? " (overlap confirmed)" : ""}`, "job", job.id);
  });
  return ok({ changed: changes.length });
}
