/**
 * Extend project: original plan kept, structured history, several extensions,
 * invalid dates refused, allocations never extended, corrections recorded as
 * corrections, actual completion kept apart from the planned finish, and the
 * additive upgrade leaves older projects alone. Fictional demo data.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { ctxFor, freshDb, N93_OFFICE, N93_OWNER, N93_STAFF, RDG_OWNER } from "./helpers";
import { getDb, initDb } from "@/server/db";
import * as R from "@/server/services/records";
import * as Ext from "@/server/services/extensions";
import * as Team from "@/server/services/team";
import { buildSnapshot } from "@/server/services/snapshot";
import { projectSchedule } from "@/lib/extensions";
import { plannedProjects } from "@/lib/diary";
import { approveAction, requestAction } from "@/server/bob/actions";
import { runReadTool } from "@/server/bob/tools";

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
type Ctx = ReturnType<typeof ctxFor>;
const newProject = (ctx: Ctx, title = "Barn conversion") => {
  const c = R.listCustomers(ctx)[0];
  return ok(R.createJob(ctx, { customerId: c.id, title, location: "Copthorne", quotedValue: 0, status: "scheduled", startDate: "2027-05-03", endDate: "2027-05-28" }));
};
const activity = (ctx: Ctx, action: string, id: string) => (getDb().prepare("SELECT COUNT(*) AS n FROM activity WHERE org_id = ? AND action = ? AND entity_id = ?").get(ctx.orgId, action, id) as { n: number }).n;

beforeEach(() => freshDb());

describe("Extend project", () => {
  it("keeps the original plan, records each extension, and supports several", () => {
    const luke = ctxFor(N93_OWNER);
    const j = newProject(luke);
    const first = ok(Ext.extendProject(luke, j.id, { newEnd: "2027-06-04", reason: "material_delays", notes: "Worktops late" }));
    expect(first.extension).toMatchObject({ previousEnd: "2027-05-28", newEnd: "2027-06-04", days: 7, reason: "material_delays", notes: "Worktops late", createdBy: luke.userName });
    ok(Ext.extendProject(luke, j.id, { newEnd: "2027-06-11", reason: "weather" }));
    const job = R.getJob(luke, j.id)!;
    expect(job).toMatchObject({ startDate: "2027-05-03", endDate: "2027-06-11", plannedStartDate: "2027-05-03", plannedEndDate: "2027-05-28" }); // baseline captured once
    const s = projectSchedule(job, buildSnapshot(luke).projectExtensions);
    expect(s).toMatchObject({ extended: true, originalEnd: "2027-05-28", currentEnd: "2027-06-11", extensionDays: 14, originalDuration: 26, currentDuration: 40 });
    expect(s.extensions.map((e) => e.days)).toEqual([7, 7]);
    expect(activity(luke, "job.extended", j.id)).toBe(2);
    // The Diary draws the original plan plus the extension — one project, not two.
    const planned = plannedProjects(buildSnapshot(luke).jobs, "2027-05-01", "2027-06-30").filter((p) => p.job.id === j.id);
    expect(planned).toEqual([expect.objectContaining({ start: "2027-05-03", end: "2027-06-11", originalEnd: "2027-05-28" })]);
  });

  it("refuses a finish that isn't later, a project without dates, a finished project, and a missing reason", () => {
    const luke = ctxFor(N93_OWNER);
    const j = newProject(luke);
    expect(Ext.extendProject(luke, j.id, { newEnd: "2027-05-28", reason: "weather" })).toMatchObject({ ok: false, fieldErrors: { newEnd: expect.any(String) } });
    expect(Ext.extendProject(luke, j.id, { newEnd: "2027-05-20", reason: "weather" })).toMatchObject({ ok: false });
    expect(Ext.extendProject(luke, j.id, { newEnd: "2027-06-20" })).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(String) } });
    const c = R.listCustomers(luke)[0];
    const undated = ok(R.createJob(luke, { customerId: c.id, title: "No dates", location: "Horley", quotedValue: 0, status: "scheduled" }));
    expect(Ext.extendProject(luke, undated.id, { newEnd: "2027-06-20", reason: "weather" })).toMatchObject({ ok: false });
    ok(R.setJobStatus(luke, j.id, "completed"));
    expect(Ext.extendProject(luke, j.id, { newEnd: "2027-07-01", reason: "weather" })).toMatchObject({ ok: false, code: "conflict" });
    expect(buildSnapshot(luke).projectExtensions.filter((e) => e.jobId === j.id)).toHaveLength(0);
  });

  it("never extends allocations; it says whose allocations stop before the new finish", () => {
    const ryan = ctxFor(N93_OFFICE);
    const j = newProject(ryan);
    const person = buildSnapshot(ryan).people.find((p) => !p.archivedAt)!;
    const b = ok(Team.saveBooking(ryan, { jobId: j.id, date: "2027-05-24", endDate: "2027-05-28", allDay: true, personIds: [person.id], confirmOverlap: true }));
    const out = ok(Ext.extendProject(ryan, j.id, { newEnd: "2027-06-04", reason: "scope_change" }));
    expect(out.allocationsEndBefore).toEqual([{ personId: person.id, lastDay: "2027-05-28" }]);
    expect(buildSnapshot(ryan).bookings.find((x) => x.id === b.id)).toMatchObject({ date: "2027-05-24", endDate: "2027-05-28" });
  });

  it("editing dates is recorded as a correction, not an extension", () => {
    const luke = ctxFor(N93_OWNER);
    const j = newProject(luke);
    ok(R.updateJob(luke, j.id, { endDate: "2027-05-30" }));
    expect(activity(luke, "job.dates_corrected", j.id)).toBe(1);
    expect(activity(luke, "job.extended", j.id)).toBe(0);
    expect(projectSchedule(R.getJob(luke, j.id)!, buildSnapshot(luke).projectExtensions).extended).toBe(false);
  });

  it("actual completion is kept separately, so an overrun isn't an extension", () => {
    const luke = ctxFor(N93_OWNER);
    const j = newProject(luke);
    ok(R.setJobStatus(luke, j.id, "completed"));
    const done = R.getJob(luke, j.id)!;
    expect(done.completedOn).toBe(new Date().toISOString().slice(0, 10));
    expect(done.endDate).toBe("2027-05-28"); // planned finish untouched
  });

  it("same permission as editing dates (Admin and Staff), and never across businesses", () => {
    const j = newProject(ctxFor(N93_OWNER));
    expect(Ext.extendProject(ctxFor(N93_STAFF), j.id, { newEnd: "2027-06-01", reason: "labour_availability" }).ok).toBe(true);
    expect(Ext.extendProject(ctxFor(RDG_OWNER), j.id, { newEnd: "2027-06-08", reason: "weather" })).toMatchObject({ ok: false, code: "not_found" });
    expect(buildSnapshot(ctxFor(RDG_OWNER)).projectExtensions).toEqual([]);
  });

  it("upgrade: existing projects get empty new fields and no made-up history", () => {
    const luke = ctxFor(N93_OWNER);
    const before = R.listJobs(luke).map((j) => ({ id: j.id, startDate: j.startDate, endDate: j.endDate }));
    const db = getDb();
    db.exec("DROP TABLE project_extensions; ALTER TABLE jobs DROP COLUMN planned_start_date; ALTER TABLE jobs DROP COLUMN planned_end_date; ALTER TABLE jobs DROP COLUMN completed_on;");
    initDb(db); // what happens on the next start-up
    const after = R.listJobs(luke);
    expect(after.map((j) => ({ id: j.id, startDate: j.startDate, endDate: j.endDate }))).toEqual(before);
    expect(after.every((j) => !j.plannedEndDate && !j.completedOn)).toBe(true);
    expect(Ext.listProjectExtensions(luke)).toEqual([]);
  });
});

describe("Ask Bob", () => {
  it("extend_project needs approval and uses the same service; list_project_extensions explains why", async () => {
    const luke = ctxFor(N93_OWNER);
    const j = newProject(luke, "Copthorne kitchen");
    const out = await requestAction(luke, "extend_project", { jobId: j.id, newEnd: "2027-06-07", reason: "customer_requirements", notes: "Added a pantry" }, { origin: "bob" });
    if (out.kind !== "action") throw new Error(out.message);
    expect(out.view.status).toBe("pending");
    expect(R.getJob(luke, j.id)!.endDate).toBe("2027-05-28");
    expect((await approveAction(luke, out.view.id)).status).toBe("executed");
    expect(R.getJob(luke, j.id)!.endDate).toBe("2027-06-07");
    const r = runReadTool(luke, "list_project_extensions", {});
    const data = r.data as { totals: { extendedProjects: number; averageExtensionDays: number; reasons: { reason: string }[] }; projects: { project: string; extensions: { reason: string; notes?: string }[] }[] };
    expect(data.totals.extendedProjects).toBe(1);
    expect(data.totals.averageExtensionDays).toBe(10);
    const p = data.projects.find((x) => x.project === "Copthorne kitchen")!;
    expect(p.extensions[0]).toMatchObject({ reason: "Additional customer requirements", notes: "Added a pantry" });
  });
});
