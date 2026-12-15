/**
 * Project team (fictional Oakline Flooring data only): each person on a project is allocated for
 * the full project or specific days (any days, not necessarily consecutive). Allocating, changing
 * or removing anyone never changes the project's dates; nothing is duplicated; clashes need
 * confirming; tenders/lost/completed projects can't take a team; Staff keep schedule access.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ctxFor, freshDb } from "./helpers";
import { dayRuns, draftDays, projectTeam, uncoveredRuns } from "@/lib/project-team";
import { projectCoverage, unassignedProjects } from "@/lib/diary";
import { peopleFor } from "@/lib/logistics";
import type { Booking, Job, Person } from "@/lib/types";
import { listBookings, listPeople, saveBooking } from "@/server/services/team";
import { createJob, getJob, setJobStatus } from "@/server/services/records";
import { checkProjectTeam, saveProjectTeam } from "@/server/services/project-team";
import { buildSnapshot } from "@/server/services/snapshot";

const OWNER = "matt@oakline.example";
const job = (id: string, startDate: string, endDate: string) => ({ id, status: "scheduled", startDate, endDate, title: id, customerName: "Imaginary", location: "Godalming" }) as unknown as Job;

describe("rules", () => {
  it("splits days into consecutive runs and reads each person's setting back", () => {
    expect(dayRuns(["2027-05-05", "2027-05-03", "2027-05-04", "2027-05-07"])).toEqual([["2027-05-03", "2027-05-05"], ["2027-05-07", "2027-05-07"]]);
    const j = job("j", "2027-05-03", "2027-05-07");
    expect(draftDays({ mode: "full", days: [] }, j)).toHaveLength(5);
    expect(draftDays({ mode: "days", days: ["2027-05-09", "2027-05-04", "2027-05-04"] }, j)).toEqual(["2027-05-04"]);
    const b = (id: string, date: string, endDate: string | undefined, personIds: string[], extra: Partial<Booking> = {}) => ({ id, jobId: "j", date, endDate, personIds, ...extra }) as Booking;
    const team = projectTeam(j, [b("1", "2027-05-03", "2027-05-07", ["a"]), b("2", "2027-05-04", undefined, ["b"]), b("3", "2027-05-06", undefined, ["b"]), b("4", "2027-05-05", undefined, ["c"], { kind: "delivery" })]);
    expect(team.map((t) => [t.personId, t.mode, t.days.length])).toEqual([["a", "full", 5], ["b", "days", 2]]);
  });

  it("the calendar's unassigned parts are exactly the project days nobody is on", () => {
    const j = job("j", "2027-05-03", "2027-05-07");
    const bookings = [{ id: "1", jobId: "j", date: "2027-05-04", personIds: ["a"] }, { id: "2", jobId: "j", date: "2027-05-06", personIds: [] }] as Booking[];
    expect(uncoveredRuns(j, bookings, "2027-05-01", "2027-05-31")).toEqual([["2027-05-03", "2027-05-03"], ["2027-05-05", "2027-05-07"]]);
    expect(projectCoverage(j, bookings, "2027-05-01", "2027-05-31")).toEqual({ days: 5, unassigned: 4 });
    expect(unassignedProjects([j], bookings, "2027-05-01", "2027-05-31")).toHaveLength(2);
  });

  it("delivery and collection pickers only offer people with that responsibility (several = in each)", () => {
    const people = [
      { id: "a", name: "A", responsibilities: ["fitter", "delivery"] },
      { id: "b", name: "B", responsibilities: ["waste"] },
      { id: "c", name: "C" },
      { id: "d", name: "D", responsibilities: ["delivery"], archivedAt: "2026-01-01" },
    ] as Person[];
    expect(peopleFor(people, "delivery").map((p) => p.id)).toEqual(["a"]);
    expect(peopleFor(people, "waste").map((p) => p.id)).toEqual(["b"]);
    // Someone already on the booking stays listed so they can be taken off.
    expect(peopleFor(people, "delivery", ["c"]).map((p) => p.id)).toEqual(["a", "c"]);
  });
});

describe("live data (Oakline)", () => {
  beforeEach(() => {
    process.env.BOB_DEMO_ORGS = "oakline";
    freshDb();
  });
  afterAll(() => {
    delete process.env.BOB_DEMO_ORGS;
    freshDb();
  });
  const setup = () => {
    const ctx = ctxFor(OWNER);
    const made = createJob(ctx, { customerName: "Imaginary Customer", title: "Herringbone — hall", location: "Farnham", quotedValue: 2400, status: "scheduled", startDate: "2027-06-07", endDate: "2027-06-11" });
    if (!made.ok) throw new Error(made.error);
    const people = listPeople(ctx);
    const pid = (n: string) => people.find((p) => p.name.startsWith(n))!.id;
    const mine = () => listBookings(ctx).filter((b) => b.jobId === made.value.id && !b.kind && !b.title);
    return { ctx, id: made.value.id, pid, mine };
  };

  it("one person for one day leaves the project's five days exactly as planned (database and calendar)", () => {
    const { ctx, id, pid } = setup();
    expect(saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "days", days: ["2027-06-09"] }] }).ok).toBe(true);
    expect(getJob(ctx, id)).toMatchObject({ startDate: "2027-06-07", endDate: "2027-06-11" });
    const snap = buildSnapshot(ctx);
    expect(unassignedProjects(snap.jobs, snap.bookings, "2027-06-07", "2027-06-13").filter((p) => p.job.id === id).map((p) => [p.start, p.end])).toEqual([["2027-06-07", "2027-06-08"], ["2027-06-10", "2027-06-11"]]);
  });

  it("an allocation before the start (or on an undated project) never moves the project's dates", () => {
    const { ctx, id, pid } = setup();
    expect(saveBooking(ctx, { jobId: id, date: "2027-06-02", allDay: true, personIds: [pid("Ryo")], confirmOverlap: true }).ok).toBe(true);
    expect(getJob(ctx, id)!.startDate).toBe("2027-06-07");
    const undated = createJob(ctx, { customerName: "Imaginary Two", title: "Carpet — stairs", location: "Farnham", quotedValue: 900, status: "scheduled" });
    if (!undated.ok) throw new Error(undated.error);
    expect(saveBooking(ctx, { jobId: undated.value.id, date: "2027-06-02", allDay: true, personIds: [pid("Ryo")], confirmOverlap: true }).ok).toBe(true);
    expect(getJob(ctx, undated.value.id)!.startDate).toBeUndefined();
  });

  it("full project and non-consecutive specific days per person; edits replace without duplicates; removal leaves dates alone", () => {
    const { ctx, id, pid, mine } = setup();
    const r = saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "full", days: [] }, { personId: pid("Jade"), mode: "days", days: ["2027-06-07", "2027-06-09", "2027-06-10"] }], confirmOverlap: true });
    expect(r.ok).toBe(true);
    const job = getJob(ctx, id)!;
    let team = projectTeam(job, mine());
    expect(team.find((t) => t.personId === pid("Ryo"))).toMatchObject({ mode: "full" });
    expect(team.find((t) => t.personId === pid("Jade"))!.days).toEqual(["2027-06-07", "2027-06-09", "2027-06-10"]);
    expect(mine()).toHaveLength(3); // Ryo 7–11, Jade 7, Jade 9–10
    // Saving the same again changes nothing (no duplicates, Ryo's booking untouched).
    const ryoBooking = mine().find((b) => b.personIds.includes(pid("Ryo")))!;
    expect(saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "full", days: [] }, { personId: pid("Jade"), mode: "days", days: ["2027-06-10", "2027-06-07", "2027-06-09"] }] })).toMatchObject({ ok: true, value: { changed: 0 } });
    expect(mine()).toHaveLength(3);
    // Switch Jade to the full project, take Ryo off.
    expect(saveProjectTeam(ctx, id, { members: [{ personId: pid("Jade"), mode: "full", days: [] }], confirmOverlap: true }).ok).toBe(true);
    team = projectTeam(job, mine());
    expect(team.map((t) => [t.personId, t.mode])).toEqual([[pid("Jade"), "full"]]);
    expect(listBookings(ctx).some((b) => b.id === ryoBooking.id)).toBe(false);
    expect(getJob(ctx, id)).toMatchObject({ startDate: "2027-06-07", endDate: "2027-06-11" });
    // Removing everyone: the project stays scheduled across its dates, unassigned.
    expect(saveProjectTeam(ctx, id, { members: [] }).ok).toBe(true);
    expect(mine()).toHaveLength(0);
    expect(getJob(ctx, id)).toMatchObject({ startDate: "2027-06-07", endDate: "2027-06-11" });
  });

  it("a person on a shared allocation is taken off it without touching the others", () => {
    const { ctx, id, pid, mine } = setup();
    expect(saveBooking(ctx, { jobId: id, date: "2027-06-07", endDate: "2027-06-11", startTime: "08:00", endTime: "16:30", personIds: [pid("Ryo"), pid("Jade")], confirmOverlap: true }).ok).toBe(true);
    expect(saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "full", days: [] }, { personId: pid("Jade"), mode: "days", days: ["2027-06-08"] }], confirmOverlap: true }).ok).toBe(true);
    const all = mine();
    expect(all).toHaveLength(2);
    expect(all.find((b) => b.personIds.includes(pid("Ryo")))).toMatchObject({ personIds: [pid("Ryo")], date: "2027-06-07", endDate: "2027-06-11", startTime: "08:00" });
    expect(all.find((b) => b.personIds.includes(pid("Jade")))).toMatchObject({ date: "2027-06-08", startTime: "08:00", endTime: "16:30" });
  });

  it("double bookings and leave need confirming — before and after the project exists", () => {
    const { ctx, id, pid, mine } = setup();
    const other = createJob(ctx, { customerName: "Imaginary Three", title: "LVT — kitchen", location: "Farnham", quotedValue: 1800, status: "scheduled", startDate: "2027-06-09", endDate: "2027-06-09" });
    if (!other.ok) throw new Error(other.error);
    expect(saveProjectTeam(ctx, other.value.id, { members: [{ personId: pid("Ryo"), mode: "full", days: [] }] }).ok).toBe(true);
    const clash = saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "full", days: [] }] });
    expect(clash.ok).toBe(false);
    expect(clash.clashes?.[0]).toMatchObject({ personName: expect.stringContaining("Ryo") });
    expect(mine()).toHaveLength(0); // nothing saved until confirmed
    const pre = checkProjectTeam(ctx, { startDate: "2027-06-07", endDate: "2027-06-11", members: [{ personId: pid("Ryo"), mode: "days", days: ["2027-06-09"] }] });
    expect(pre.ok && pre.value.clashes.length).toBeTruthy();
    expect(saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "full", days: [] }], confirmOverlap: true }).ok).toBe(true);
  });

  it("refuses tenders, completed projects, undated projects, empty day choices and duplicates", () => {
    const { ctx, id, pid } = setup();
    expect(saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "days", days: [] }] }).ok).toBe(false);
    expect(saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "full", days: [] }, { personId: pid("Ryo"), mode: "full", days: [] }] }).ok).toBe(false);
    expect(setJobStatus(ctx, id, "completed").ok).toBe(true);
    expect(saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "full", days: [] }] }).ok).toBe(false);
    const tender = createJob(ctx, { customerName: "Imaginary Four", title: "Parquet — study", location: "Farnham", quotedValue: 3000, status: "quoted", startDate: "2027-06-07", endDate: "2027-06-08" });
    if (!tender.ok) throw new Error(tender.error);
    expect(saveProjectTeam(ctx, tender.value.id, { members: [{ personId: pid("Ryo"), mode: "full", days: [] }] }).ok).toBe(false);
  });

  it("Staff can manage the team (existing schedule permission); the audit trail records it", () => {
    const { ctx, id, pid } = setup();
    const staff = ctxFor("ryo@oakline.example");
    const r = saveProjectTeam(staff, id, { members: [{ personId: pid("Noah"), mode: "full", days: [] }], confirmOverlap: true });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(buildSnapshot(ctx).activity)).toContain("Team updated on Herringbone");
  });
});
