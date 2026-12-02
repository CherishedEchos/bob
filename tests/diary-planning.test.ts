/**
 * Diary planning: project schedule from project dates (no diary records),
 * period × display controls, and allocations kept separate. Pure logic, with
 * one end-to-end check that creating and editing a project updates its planned
 * span and never books anyone.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { allocatedIn, fromLegacyView, monthDays, plannedProjects, undatedLiveProjects } from "@/lib/diary";
import type { Booking, Job } from "@/lib/types";
import { ctxFor, freshDb, N93_OFFICE, N93_STAFF, RDG_OWNER } from "./helpers";
import * as R from "@/server/services/records";
import { buildSnapshot } from "@/server/services/snapshot";

const job = (id: string, status: Job["status"], startDate?: string, endDate?: string) => ({ id, status, startDate, endDate, title: id, customerName: "Fictional", location: "Town" }) as unknown as Job;
const booking = (id: string, jobId: string, date: string, endDate?: string, personIds = ["p1"]) => ({ id, jobId, date, endDate, personIds }) as unknown as Booking;

describe("project schedule from project dates", () => {
  it("shows live projects across their planned dates; never completed, lost or unwon ones", () => {
    const jobs = [job("live", "scheduled", "2027-03-01", "2027-03-19"), job("prog", "in_progress", "2027-02-20", "2027-03-03"), job("done", "completed", "2027-03-01", "2027-03-05"), job("lost", "lost", "2027-03-01"), job("quote", "quoted", "2027-03-02"), job("nodate", "scheduled")];
    const week = plannedProjects(jobs, "2027-03-01", "2027-03-07").map((p) => p.job.id);
    expect(week).toEqual(["prog", "live"]);
    expect(undatedLiveProjects(jobs).map((j) => j.id)).toEqual(["nodate"]);
  });

  it("spans multiple weeks and months; a single-day or bad finish date is one day", () => {
    const [p] = plannedProjects([job("long", "scheduled", "2027-01-25", "2027-04-02")], "2027-03-01", "2027-03-31");
    expect(p).toMatchObject({ start: "2027-01-25", end: "2027-04-02" });
    expect(plannedProjects([job("x", "scheduled", "2027-03-10", "2027-03-01")], "2027-03-01", "2027-03-31")[0]).toMatchObject({ start: "2027-03-10", end: "2027-03-10" });
  });

  it("a project's planned dates don't count as anyone being allocated", () => {
    const b = [booking("b1", "live", "2027-03-02"), booking("b2", "other", "2027-03-02", undefined, [])];
    expect(allocatedIn("live", b, "2027-03-01", "2027-03-07")).toBe(true);
    expect(allocatedIn("live", b, "2027-03-08", "2027-03-14")).toBe(false);
    expect(allocatedIn("other", b, "2027-03-01", "2027-03-07")).toBe(false); // a booking with nobody on it isn't an allocation
  });
});

describe("period × display", () => {
  it("month columns are every day of the month", () => {
    expect(monthDays("2027-02-14")).toHaveLength(28);
    expect(monthDays("2028-02-01")).toHaveLength(29);
    expect(monthDays("2027-03-31")[0]).toBe("2027-03-01");
  });
  it("old saved views and links map onto the two controls", () => {
    expect(fromLegacyView("month")).toEqual({ period: "month" });
    expect(fromLegacyView("team")).toEqual({ period: "week", display: "team" });
    expect(fromLegacyView("week")).toEqual({ period: "week" });
  });
});

describe("live data", () => {
  beforeEach(() => freshDb());
  it("creating or re-dating a project moves its planned span, adds no booking, and stays inside the business", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[0];
    const bookingsBefore = buildSnapshot(ryan).bookings.length;
    const j = R.createJob(ryan, { customerId: c.id, title: "Barn conversion", location: "Copthorne", quotedValue: 0, status: "scheduled", startDate: "2027-05-03", endDate: "2027-05-28" });
    if (!j.ok) throw new Error(j.error);
    const snap = () => buildSnapshot(ryan);
    expect(plannedProjects(snap().jobs, "2027-05-01", "2027-05-31").map((p) => p.job.id)).toContain(j.value.id);
    expect(snap().bookings).toHaveLength(bookingsBefore); // planned dates book nobody
    const moved = R.updateJob(ryan, j.value.id, { ...R.getJob(ryan, j.value.id)!, endDate: "2027-06-11" });
    if (!moved.ok) throw new Error(moved.error);
    expect(plannedProjects(snap().jobs, "2027-06-07", "2027-06-13").map((p) => p.job.id)).toContain(j.value.id);
    expect(plannedProjects(snap().jobs, "2027-05-01", "2027-06-30").filter((p) => p.job.id === j.value.id)).toHaveLength(1); // one entry, never duplicated
    expect(buildSnapshot(ctxFor(RDG_OWNER)).jobs.some((x) => x.id === j.value.id)).toBe(false);
    // Staff see the schedule but no money on it.
    const staffJob = buildSnapshot(ctxFor(N93_STAFF)).jobs.find((x) => x.id === j.value.id);
    expect(staffJob?.quotedValue ?? 0).toBe(0);
  });
});
