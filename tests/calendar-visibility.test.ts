/**
 * Calendar visibility (fictional Oakline Flooring data): every confirmed live project
 * with dates is on the calendar whether or not anyone is allocated; nobody allocated
 * reads as Unassigned; tenders and lost projects stay off the operational calendar
 * (with any allocations left on them); dates changing never moves anyone's booking.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ctxFor, freshDb } from "./helpers";
import { allocatedIn, diarySummary, isOperationalBooking, plannedProjects, unassignedProjects, undatedLiveProjects } from "@/lib/diary";
import type { Booking, Job } from "@/lib/types";
import { listBookings, listPeople, saveBooking } from "@/server/services/team";
import { createJob, setJobStatus, updateJob } from "@/server/services/records";
import { buildSnapshot } from "@/server/services/snapshot";

const job = (id: string, status: Job["status"], startDate?: string, endDate?: string) => ({ id, status, startDate, endDate, title: id, customerName: "Imaginary", location: "Godalming" }) as unknown as Job;
const bk = (id: string, jobId: string, date: string, extra: Partial<Booking> = {}) => ({ id, jobId, date, personIds: ["p1"], ...extra }) as unknown as Booking;
const W = ["2027-03-01", "2027-03-07"] as const;

describe("visibility never depends on allocation", () => {
  const jobs = [job("open", "scheduled", "2027-03-02", "2027-03-05"), job("staffed", "in_progress", "2027-03-01", "2027-03-03"), job("deposit", "awaiting_deposit", "2027-03-04", "2027-03-04"), job("tender", "quoted", "2027-03-02", "2027-03-03"), job("lost", "lost", "2027-03-02"), job("done", "completed", "2027-03-01"), job("undated", "scheduled")];
  const bookings = [bk("a", "staffed", "2027-03-01"), bk("d", "open", "2027-03-01", { kind: "delivery" }), bk("e", "open", "2027-03-03", { title: "Site meeting" })];

  it("every confirmed live project with dates is planned, once, across its full duration", () => {
    const p = plannedProjects(jobs, ...W);
    expect(p.map((x) => x.job.id).sort()).toEqual(["deposit", "open", "staffed"]);
    expect(p.find((x) => x.job.id === "open")).toMatchObject({ start: "2027-03-02", end: "2027-03-05" });
    expect(new Set(p.map((x) => x.job.id)).size).toBe(p.length);
    expect(undatedLiveProjects(jobs).map((j) => j.id)).toEqual(["undated"]);
  });

  it("projects with nobody allocated are Unassigned — a delivery or calendar entry doesn't count as allocation", () => {
    expect(allocatedIn("open", bookings, ...W)).toBe(false);
    expect(allocatedIn("staffed", bookings, ...W)).toBe(true);
    // "staffed" (1–3 Mar) has someone on 1 Mar only: its other two days still show as Unassigned, so it stays visible end to end.
    const parts = unassignedProjects(jobs, bookings, ...W);
    expect(parts.map((p) => `${p.job.id} ${p.start}–${p.end}`).sort()).toEqual(["deposit 2027-03-04–2027-03-04", "open 2027-03-02–2027-03-05", "staffed 2027-03-02–2027-03-03"]);
    expect(parts.find((p) => p.job.id === "staffed")!.planned).toEqual({ start: "2027-03-01", end: "2027-03-03" });
  });

  it("allocations, deliveries and collections for tenders or lost projects stay off; calendar entries always show", () => {
    const map = new Map(jobs.map((j) => [j.id, j]));
    expect(isOperationalBooking(bk("x", "tender", "2027-03-02"), map)).toBe(false);
    expect(isOperationalBooking(bk("y", "lost", "2027-03-02", { kind: "delivery" }), map)).toBe(false);
    expect(isOperationalBooking(bk("z", "tender", "2027-03-02", { title: "Survey visit" }), map)).toBe(true);
    expect(isOperationalBooking(bk("w", "open", "2027-03-02"), map)).toBe(true);
    expect(isOperationalBooking({ title: undefined, jobId: "" }, map)).toBe(true);
  });

  it("the header summary counts scheduled projects as sites and unassigned ones as unassigned", () => {
    const map = new Map(jobs.map((j) => [j.id, j]));
    const s = diarySummary(bookings, [], map, ...W, { scheduledJobs: plannedProjects(jobs, ...W).map((p) => p.job), unassignedProjects: 2 });
    expect(s.unassigned).toBe(2);
    expect(s.sites).toBe(1); // all three fictional projects share one town ("Godalming")
  });
});

describe("live data (Oakline)", () => {
  const OWNER = "matt@oakline.example";
  beforeEach(() => {
    process.env.BOB_DEMO_ORGS = "oakline";
    freshDb();
  });
  afterAll(() => {
    delete process.env.BOB_DEMO_ORGS;
    freshDb();
  });

  it("a new project with nobody on it is on the calendar as Unassigned, and booking someone makes it allocated", () => {
    const ctx = ctxFor(OWNER);
    const made = createJob(ctx, { customerName: "Imaginary Customer", title: "Oak strip — snug", location: "Haslemere", quotedValue: 1500, status: "scheduled", startDate: "2027-04-05", endDate: "2027-04-08" });
    if (!made.ok) throw new Error(made.error);
    const id = made.value.id;
    const snap = () => buildSnapshot(ctx);
    expect(unassignedProjects(snap().jobs, snap().bookings, "2027-04-05", "2027-04-11").map((p) => p.job.id)).toContain(id);
    const ryo = listPeople(ctx).find((p) => p.name.startsWith("Ryo"))!;
    const b = saveBooking(ctx, { jobId: id, date: "2027-04-05", endDate: "2027-04-08", startTime: "08:00", endTime: "16:30", personIds: [ryo.id], confirmOverlap: true });
    if (!b.ok) throw new Error(`${b.error} ${JSON.stringify((b as { fieldErrors?: unknown }).fieldErrors)}`);
    expect(unassignedProjects(snap().jobs, snap().bookings, "2027-04-05", "2027-04-11").map((p) => p.job.id)).not.toContain(id);
    expect(plannedProjects(snap().jobs, "2027-04-05", "2027-04-11").filter((p) => p.job.id === id)).toHaveLength(1);

    // Changing the project's dates moves its timeline only — Ryo's booking is untouched.
    expect(updateJob(ctx, id, { startDate: "2027-04-12", endDate: "2027-04-15" }).ok).toBe(true);
    expect(plannedProjects(snap().jobs, "2027-04-12", "2027-04-18").map((p) => p.job.id)).toContain(id);
    const after = listBookings(ctx).find((x) => x.id === b.value.id)!;
    expect([after.date, after.endDate, after.personIds]).toEqual(["2027-04-05", "2027-04-08", [ryo.id]]);

    // Marked lost: off the operational calendar, and so is the allocation left on it.
    expect(setJobStatus(ctx, id, "lost").ok).toBe(true);
    const jobs = new Map(snap().jobs.map((j) => [j.id, j]));
    expect(plannedProjects(snap().jobs, "2027-04-01", "2027-04-30").map((p) => p.job.id)).not.toContain(id);
    expect(isOperationalBooking(after, jobs)).toBe(false);
  });
});
