/**
 * Deleting projects and tenders safely: Admins only (enforced on the server),
 * soft delete with restore, future allocations released and put back when
 * they don't clash, money records never touched (archive instead), activity
 * recorded, other businesses unaffected. Fictional demo data.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { ctxFor, freshDb, N93_OFFICE, N93_OWNER, N93_STAFF, RDG_OWNER } from "./helpers";
import { getDb } from "@/server/db";
import * as R from "@/server/services/records";
import * as Team from "@/server/services/team";
import * as Del from "@/server/services/deletion";
import * as Pr from "@/server/services/pricing";
import { buildSnapshot } from "@/server/services/snapshot";
import { getTool } from "@/server/bob/tools";

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
type Ctx = ReturnType<typeof ctxFor>;
const future = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const project = (ctx: Ctx, title: string) => {
  const c = R.listCustomers(ctx)[0];
  return ok(R.createJob(ctx, { customerId: c.id, title, location: "Crawley", quotedValue: 0, status: "scheduled" }));
};
const acts = (ctx: Ctx, action: string, id: string) => (getDb().prepare("SELECT actor FROM activity WHERE org_id = ? AND action = ? AND entity_id = ?").all(ctx.orgId, action, id) as { actor: string }[]);

beforeEach(() => freshDb());

describe("Delete project", () => {
  it("an accidental duplicate disappears from lists and the Diary, and can be restored", () => {
    const luke = ctxFor(N93_OWNER);
    const dup = project(luke, "Duplicate kitchen");
    const r = ok(Del.deleteProject(luke, dup.id));
    expect(r.releasedAllocations).toBe(0);
    expect(R.listJobs(luke).some((j) => j.id === dup.id)).toBe(false);
    expect(R.getJob(luke, dup.id)).toBeUndefined();
    expect(buildSnapshot(luke).recentlyDeleted?.projects.map((p) => p.id)).toContain(dup.id);
    expect(acts(luke, "job.deleted", dup.id)).toHaveLength(1);
    ok(Del.restoreProject(luke, dup.id));
    expect(R.getJob(luke, dup.id)?.title).toBe("Duplicate kitchen");
    expect(acts(luke, "job.restored", dup.id)).toHaveLength(1);
  });

  it("releases future allocations, keeps past ones, and restores them only if nobody now clashes", () => {
    const ryan = ctxFor(N93_OFFICE);
    const luke = ctxFor(N93_OWNER);
    const people = buildSnapshot(ryan).people.filter((p) => !p.archivedAt);
    const [a, b] = people;
    const j = project(ryan, "Barn conversion");
    const other = project(ryan, "Other job");
    ok(Team.saveBooking(ryan, { jobId: j.id, date: future(10), allDay: true, personIds: [a.id], confirmOverlap: true }));
    ok(Team.saveBooking(ryan, { jobId: j.id, date: future(11), allDay: true, personIds: [b.id], confirmOverlap: true }));
    expect(ok(Del.projectDeletionImpact(luke, j.id)).futureAllocations).toBe(2);
    expect(ok(Del.deleteProject(luke, j.id)).releasedAllocations).toBe(2);
    expect(Team.listBookings(ryan).some((x) => x.jobId === j.id)).toBe(false); // people are free again
    // Meanwhile someone books person A elsewhere on the same day.
    ok(Team.saveBooking(ryan, { jobId: other.id, date: future(10), allDay: true, personIds: [a.id], confirmOverlap: true }));
    const back = ok(Del.restoreProject(luke, j.id));
    expect(back).toEqual({ restoredAllocations: 1, leftOff: 1 });
    expect(Team.listBookings(ryan).filter((x) => x.jobId === j.id).map((x) => x.personIds)).toEqual([[b.id]]);
  });

  it("refuses to delete a project with money records and offers archive; money is untouched", () => {
    const luke = ctxFor(N93_OWNER);
    const j = R.listJobs(luke).find((x) => buildSnapshot(luke).payments.some((p) => p.jobId === x.id))!;
    const paymentsBefore = buildSnapshot(luke).payments.filter((p) => p.jobId === j.id).length;
    const impact = ok(Del.projectDeletionImpact(luke, j.id));
    expect(impact.financial).toBe(true);
    expect(Del.deleteProject(luke, j.id)).toMatchObject({ ok: false, code: "conflict", error: expect.stringMatching(/money records/) });
    ok(Del.archiveProject(luke, j.id));
    const job = getDb().prepare("SELECT archived_at, deleted_at FROM jobs WHERE id = ?").get(j.id) as { archived_at: string | null; deleted_at: string | null };
    expect(job.archived_at).toBeTruthy();
    expect(job.deleted_at).toBeNull();
    expect(buildSnapshot(luke).payments.filter((p) => p.jobId === j.id)).toHaveLength(paymentsBefore); // still in Money
    expect(Team.listBookings(luke).some((b) => b.jobId === j.id)).toBe(false); // off the Diary
    ok(Del.archiveProject(luke, j.id, false));
    expect(acts(luke, "job.unarchived", j.id)).toHaveLength(1);
  });

  it("Staff can't delete, archive or restore — not through the API either — and Ask Bob has no delete tool", () => {
    const luke = ctxFor(N93_OWNER);
    const staff = ctxFor(N93_STAFF);
    const j = project(luke, "Staff test");
    expect(Del.deleteProject(staff, j.id)).toMatchObject({ ok: false, code: "forbidden" });
    expect(Del.archiveProject(staff, j.id)).toMatchObject({ ok: false, code: "forbidden" });
    ok(Del.deleteProject(luke, j.id));
    expect(Del.restoreProject(staff, j.id)).toMatchObject({ ok: false, code: "forbidden" });
    expect(buildSnapshot(staff).recentlyDeleted).toEqual({ projects: [], archived: [], tenders: [] });
    for (const name of ["delete_project", "delete_job", "archive_project", "delete_tender"]) expect(getTool(name)).toBeUndefined();
  });

  it("other businesses can't see or touch it, and unrelated customer records are kept", () => {
    const luke = ctxFor(N93_OWNER);
    const j = project(luke, "Isolation test");
    const customersBefore = R.listCustomers(luke).length;
    expect(Del.deleteProject(ctxFor(RDG_OWNER), j.id)).toMatchObject({ ok: false, code: "not_found" });
    ok(Del.deleteProject(luke, j.id));
    expect(R.listCustomers(luke)).toHaveLength(customersBefore);
    expect(Del.restoreProject(ctxFor(RDG_OWNER), j.id)).toMatchObject({ ok: false });
  });
});

describe("Delete tender", () => {
  it("removes an accidental tender from Tenders and restores it; a won tender must be deleted as a project", () => {
    const luke = ctxFor(N93_OWNER);
    const t = ok(Pr.createPricing(luke, { customerName: "Dup Fictional", phone: "07700 900401", title: "Wardrobes" }));
    ok(Del.deleteTender(luke, t.id));
    expect(R.listEnquiries(luke).some((e) => e.id === t.id)).toBe(false);
    expect(buildSnapshot(luke).recentlyDeleted?.tenders.map((x) => x.id)).toContain(t.id);
    expect(Del.deleteTender(ctxFor(N93_STAFF), t.id)).toMatchObject({ ok: false });
    ok(Del.restoreTender(luke, t.id));
    expect(R.getEnquiry(luke, t.id)?.title).toBe("Wardrobes");
    const won = ok(Pr.createPricing(luke, { customerName: "Won Fictional", phone: "07700 900402", title: "Shelves" }));
    ok(Pr.acceptPricing(luke, won.id));
    expect(Del.deleteTender(luke, won.id)).toMatchObject({ ok: false, error: expect.stringMatching(/delete the project instead/) });
  });
});
