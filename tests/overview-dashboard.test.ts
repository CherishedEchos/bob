/**
 * Overview dashboard: the six figures and "Needs attention" come only from
 * workspace records, with the same rules as the rest of Bob. Money only for
 * Admins (and Staff payloads carry none to begin with). No guesses from time.
 */
import { afterEach, describe, expect, it } from "vitest";
import { freshDb, ctxFor } from "./helpers";
import { buildSnapshot } from "@/server/services/snapshot";
import { businessGlance, isLiveJob, needsAttention, type GlanceData } from "@/lib/dashboard";
import type { Job, Material, Snapshot, Task } from "@/lib/types";

afterEach(() => {
  delete process.env.BOB_DEMO_ORGS;
  freshDb();
});

const T = "2026-12-10";
const empty = (): GlanceData => ({ jobs: [], enquiries: [], quotes: [], tasks: [], materials: [], invoices: [], people: [], absences: [], bookings: [] });
const job = (p: Partial<Job>): Job => ({ id: "j1", title: "Hall LVT", customerName: "Fictional Customer", status: "scheduled", location: "Guildford", createdAt: T, ...p }) as Job;
const task = (p: Partial<Task>): Task => ({ id: "t1", title: "Check levels", dueDate: T, done: false, createdAt: T, createdBy: "u", ...p }) as Task;
const mat = (p: Partial<Material>): Material => ({ id: "m1", jobId: "j1", item: "Adhesive", quantity: "4", status: "to_order", createdAt: T, updatedAt: T, ...p }) as Material;

describe("Overview dashboard figures", () => {
  it("an empty workspace shows zeros and nothing needing attention", () => {
    const g = businessGlance(empty(), { includeFinance: true, today: T });
    expect(g).toMatchObject({ live: { total: 0 }, pipeline: { total: 0 }, money: { owed: 0, overdue: 0 }, tasks: { open: 0 }, materials: { toOrder: 0 }, team: { total: 0, working: 0 } });
    expect(needsAttention(empty(), { includeFinance: true, today: T })).toEqual([]);
  });

  it("leaves money out entirely when it can't be shown", () => {
    expect(businessGlance(empty(), { includeFinance: false, today: T }).money).toBeUndefined();
  });

  it("counts live projects like the Live Projects list (quoted, completed, lost and archived are not live)", () => {
    const jobs = [job({ id: "a", status: "in_progress" }), job({ id: "b", status: "snagging" }), job({ id: "c", status: "scheduled" }), job({ id: "d", status: "quoted" }), job({ id: "e", status: "completed" }), job({ id: "f", status: "scheduled", archivedAt: T })];
    const g = businessGlance({ ...empty(), jobs }, { includeFinance: false, today: T });
    expect(g.live).toEqual({ total: 3, inProgress: 2, byStatus: { scheduled: 1, awaitingDeposit: 0, inProgress: 1, snagging: 1 } });
    expect(jobs.filter(isLiveJob).map((j) => j.id)).toEqual(["a", "b", "c"]);
    // A quoted project is in the pipeline as priced.
    expect(g.pipeline.priced).toBe(1);
  });

  it("team today: booked, off and unallocated add up, and someone off isn't also counted as working", () => {
    const people = ["p1", "p2", "p3", "p4"].map((id) => ({ id, name: id, kind: "employee" })) as Snapshot["people"];
    const bookings = [{ id: "b1", date: T, personIds: ["p1", "p2"], jobId: "j1" }, { id: "b2", date: "2026-12-09", endDate: "2026-12-11", personIds: ["p3"], jobId: "j1" }] as Snapshot["bookings"];
    const absences = [{ id: "a1", personId: "p2", startDate: T, endDate: T, status: "approved" }] as Snapshot["absences"];
    const g = businessGlance({ ...empty(), people, bookings, absences }, { includeFinance: false, today: T });
    expect(g.team).toEqual({ total: 4, working: 2, off: 1, unallocated: 1 });
  });

  it("materials: to order, needed within 3 days, and deliveries past their expected date", () => {
    const materials = [mat({ id: "1", neededBy: "2026-12-12" }), mat({ id: "2", neededBy: "2026-12-30" }), mat({ id: "3", status: "ordered", expectedDelivery: "2026-12-08" }), mat({ id: "4", status: "ordered", expectedDelivery: "2026-12-11" })];
    expect(businessGlance({ ...empty(), materials }, { includeFinance: false, today: T }).materials).toEqual({ toOrder: 2, neededSoon: 1, overdueDeliveries: 1, ordered: 2 });
  });

  it("flags a live project near its scheduled finish only when it still has open work, and never infers completion", () => {
    const jobs = [job({ id: "near", endDate: "2026-12-14" }), job({ id: "clear", endDate: "2026-12-14" }), job({ id: "far", endDate: "2027-02-01" }), job({ id: "past", endDate: "2026-12-01", status: "in_progress" })];
    const tasks = [task({ id: "t1", relatedType: "job", relatedId: "near", dueDate: "2026-12-20" }), task({ id: "t2", relatedType: "job", relatedId: "far", dueDate: "2026-12-20" })];
    const materials = [mat({ jobId: "past", status: "ordered" })];
    const items = needsAttention({ ...empty(), jobs, tasks, materials }, { includeFinance: false, today: T });
    const finishing = items.filter((i) => i.kind === "finishing");
    expect(finishing.map((i) => i.id).sort()).toEqual(["finish_near", "finish_past"]);
    // Past its finish date comes first (it's later than planned), then the one finishing soon.
    expect(finishing[0].id).toBe("finish_past");
    expect(finishing.find((i) => i.id === "finish_near")!.kind === "finishing" && (finishing.find((i) => i.id === "finish_near") as { detail: string }).detail).toContain("1 open task");
  });
});

describe("Overview dashboard on the preview workspaces", () => {
  it.each([
    ["matt@oakline.example", "org_oakline_demo", true],
    ["ryo@oakline.example", "org_oakline_demo", false],
    ["hannah@kestrel-build.example", "org_kestrel_demo", true],
    ["tom@kestrel-build.example", "org_kestrel_demo", false],
  ])("%s: figures add up, and Staff get no money anywhere", (email, org, admin) => {
    process.env.BOB_DEMO_ORGS = "oakline";
    freshDb();
    const snap = buildSnapshot(ctxFor(email, org));
    const g = businessGlance(snap, { includeFinance: admin, today: T });
    const items = needsAttention(snap, { includeFinance: admin, today: T });
    expect(g.live.total).toBe(snap.jobs.filter(isLiveJob).length);
    expect(g.team.working + g.team.off + g.team.unallocated).toBe(g.team.total);
    if (admin) {
      expect(g.money).toBeDefined();
      expect(Number.isFinite(g.money!.owed)).toBe(true);
    } else {
      expect(g.money).toBeUndefined();
      expect(snap.invoices).toHaveLength(0);
      expect(items.some((i) => i.kind === "priority" && ["invoice", "deposit", "bill"].includes(i.item.kind))).toBe(false);
      expect(JSON.stringify(items)).not.toMatch(/£/);
    }
  });
});
