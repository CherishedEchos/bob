/**
 * Project logistics (optional feature, on for the fictional Oakline Flooring preview):
 * a project's material delivery and waste collection are calendar bookings with a kind.
 * Saved with the project, never duplicated, refused for tenders, clash-checked, never
 * moved silently when the project's dates change, and understood by Ask Bob.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Chat, ctxFor, freshDb } from "./helpers";
import { addDays } from "@/lib/dates";
import { todayKey } from "@/lib/utils";
import { logisticsFlags, suggestedDate, earliestDate, availabilityOn, peopleFor } from "@/lib/logistics";
import type { Booking, Job } from "@/lib/types";
import { checkLogistics, resolveLogisticsFlag, saveProjectLogistics } from "@/server/services/logistics";
import { deleteBooking, listBookings, listPeople, saveBooking, updatePerson } from "@/server/services/team";
import { createJob, getJob, updateJob } from "@/server/services/records";
import { setPilotFeature } from "@/server/services/estimates";
import { runReadTool } from "@/server/bob/tools";
import { isLogisticsQuestion } from "@/server/bob/schedule-answers";
import { selectedDemoOrgs } from "@/server/db/seed";
import { getDb } from "@/server/db";

const OWNER = "matt@oakline.example";
const OFFICE = "grace@oakline.example";
const STAFF = "ryo@oakline.example";
const K = "okl";
const job = (k: string) => `${K}_job_${k}`;
const per = (k: string) => `${K}_per_${k}`;

beforeEach(() => {
  process.env.BOB_DEMO_ORGS = "oakline";
  freshDb();
});
afterAll(() => {
  delete process.env.BOB_DEMO_ORGS;
  freshDb();
});

const logistics = (jobId: string) => listBookings(ctxFor(OWNER)).filter((b) => b.jobId === jobId && b.kind);
const part = (date: string, personIds: string[] = [], extra: Record<string, unknown> = {}) => ({ required: true, date, personIds, ...extra });

describe("Project logistics — rules", () => {
  it("suggests delivery the day before the start and collection on the completion date (never earlier)", () => {
    const dates = { startDate: "2026-12-14", endDate: "2026-12-18" };
    expect(suggestedDate(dates, "delivery")).toBe("2026-12-13");
    expect(suggestedDate(dates, "waste")).toBe("2026-12-18");
    expect(earliestDate(dates, "waste")).toBe("2026-12-18");
    expect(earliestDate(dates, "delivery")).toBeUndefined();
  });

  it("puts people with the matching responsibility first and shows who is free, busy or off", () => {
    const ctx = ctxFor(OWNER);
    const people = listPeople(ctx);
    const forWaste = peopleFor(people, "waste", []);
    expect(forWaste[0].responsibilities).toContain("waste");
    const all = listBookings(ctx);
    const jobs = new Map(getDb().prepare("SELECT id FROM jobs").all().map((r) => [(r as { id: string }).id, getJob(ctx, (r as { id: string }).id)!]));
    const delivery = all.find((b) => b.id === `${K}_bk_delivery_oak_woking`)!;
    const avail = availabilityOn(people, { date: delivery.date, startTime: "08:30", endTime: "09:00" }, all, [], jobs);
    const noah = avail.find((a) => a.person.id === per("noah"))!;
    expect(noah.state).toBe("busy");
    expect(`${noah.detail} ${noah.also?.join(" ")}`).toMatch(/Delivery · Engineered oak/);
  });
});

describe("Project logistics — saving", () => {
  it("is on for Oakline and off for other workspaces unless switched on", () => {
    expect(ctxFor(OWNER).org.features?.projectLogistics).toBe(true);
    delete process.env.BOB_DEMO_ORGS;
    freshDb();
    expect(selectedDemoOrgs({} as NodeJS.ProcessEnv)).toEqual(["ninety3", "ridgeway"]);
    const n93 = ctxFor("owner@ninety3.example");
    expect(n93.org.features?.projectLogistics).toBeFalsy();
    const anyJob = (getDb().prepare("SELECT id, start_date AS s FROM jobs WHERE org_id = 'org_ninety3' AND status = 'scheduled' LIMIT 1").get() as { id: string; s: string });
    expect(saveProjectLogistics(n93, anyJob.id, { delivery: part(anyJob.s) }).ok).toBe(false);
    expect(listBookings(n93).some((b) => b.kind)).toBe(false);
  });

  it("creates one delivery and one collection with the project, and saving again never duplicates them", () => {
    const ctx = ctxFor(OFFICE);
    const start = addDays(todayKey(), 30);
    const created = createJob(ctx, { customerName: "Imaginary Customer", title: "Oak herringbone — hallway", location: "Woking", quotedValue: 1800, status: "scheduled", startDate: start, endDate: addDays(start, 2) });
    expect(created.ok).toBe(true);
    const id = created.ok ? created.value.id : "";
    const input = { delivery: part(addDays(start, -1), [per("ryo")], { startTime: "08:00", endTime: "09:00", notes: "Fictional delivery" }), waste: part(addDays(start, 2), []) };
    expect(saveProjectLogistics(ctx, id, input).ok).toBe(true);
    expect(saveProjectLogistics(ctx, id, input).ok).toBe(true);
    const list = logistics(id);
    expect(list.map((b) => b.kind).sort()).toEqual(["delivery", "waste"]);
    const d = list.find((b) => b.kind === "delivery")!;
    expect(d).toMatchObject({ date: addDays(start, -1), personIds: [per("ryo")], startTime: "08:00", dateMode: "suggested", anchorDate: start });
    expect(list.find((b) => b.kind === "waste")!.personIds).toEqual([]); // stays Unassigned
    // The project's own dates aren't changed by its delivery the day before.
    expect(getJob(ctx, id)!.startDate).toBe(start);
    // Unticking cancels it.
    expect(saveProjectLogistics(ctx, id, { delivery: { required: false }, waste: input.waste }).ok).toBe(true);
    expect(logistics(id).map((b) => b.kind)).toEqual(["waste"]);
  });

  it("refuses logistics for an unconfirmed tender", () => {
    const ctx = ctxFor(OWNER);
    const created = createJob(ctx, { customerName: "Imaginary Tender", title: "Carpet quote", location: "Farnham", quotedValue: 900, status: "quoted", startDate: addDays(todayKey(), 20) });
    const id = created.ok ? created.value.id : "";
    const r = saveProjectLogistics(ctx, id, { delivery: part(addDays(todayKey(), 19)) });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/tender/i);
    expect(logistics(id)).toHaveLength(0);
  });

  it("won't book a waste collection before the expected completion date (form or calendar)", () => {
    const ctx = ctxFor(OWNER);
    const j = getJob(ctx, job("oak_woking"))!;
    const end = j.endDate ?? j.startDate!;
    const r = saveProjectLogistics(ctx, j.id, { waste: part(addDays(end, -1)) });
    expect(r.ok).toBe(false);
    const waste = logistics(j.id).find((b) => b.kind === "waste")!;
    const moved = saveBooking(ctx, { id: waste.id, jobId: j.id, date: addDays(end, -1), personIds: waste.personIds, startTime: "15:00", endTime: "16:00" });
    expect(moved.ok).toBe(false);
  });

  it("warns about double bookings before anything is saved, and books only once confirmed", () => {
    const ctx = ctxFor(OWNER);
    const j = getJob(ctx, job("oak_woking"))!;
    const existing = logistics(j.id).find((b) => b.kind === "delivery")!;
    // Put Ryo on the delivery slot, where he is already busy if booked elsewhere: create a clash on purpose.
    const clashWith = saveBooking(ctx, { jobId: job("lvt_guildford"), date: existing.date, startTime: "07:00", endTime: "12:00", personIds: [per("ryo")], confirmOverlap: true });
    expect(clashWith.ok).toBe(true);
    const input = { delivery: part(existing.date, [per("ryo")], { startTime: "08:00", endTime: "09:30" }) };
    const dry = checkLogistics(ctx, input);
    expect(dry.ok && dry.value.clashes.length).toBeGreaterThan(0);
    const blocked = saveProjectLogistics(ctx, j.id, input);
    expect(blocked.ok).toBe(false);
    expect(blocked.clashes?.[0]).toMatchObject({ logistics: "delivery", personName: expect.stringMatching(/Ryo/) });
    expect(logistics(j.id).find((b) => b.kind === "delivery")!.personIds).toEqual([per("noah")]); // unchanged
    expect(saveProjectLogistics(ctx, j.id, { ...input, confirmOverlap: true }).ok).toBe(true);
    expect(logistics(j.id).find((b) => b.kind === "delivery")!.personIds).toEqual([per("ryo")]);
  });

  it("flags bookings when the project's dates change, suggests a date, and only moves on confirmation", () => {
    const ctx = ctxFor(OWNER);
    const j = getJob(ctx, job("oak_woking"))!;
    const before = logistics(j.id).find((b) => b.kind === "delivery")!;
    const newStart = addDays(j.startDate!, 7);
    expect(updateJob(ctx, j.id, { startDate: newStart, endDate: addDays(j.endDate ?? j.startDate!, 7) }).ok).toBe(true);
    // Nothing moved by itself.
    expect(logistics(j.id).find((b) => b.kind === "delivery")!.date).toBe(before.date);
    const flags = logisticsFlags(getJob(ctx, j.id)!, listBookings(ctx));
    const f = flags.find((x) => x.booking.id === before.id)!;
    expect(f).toMatchObject({ reason: "moved", suggested: addDays(newStart, -1) });
    // Keep: stays put and stops flagging.
    expect(resolveLogisticsFlag(ctx, before.id, "keep").ok).toBe(true);
    expect(logistics(j.id).find((b) => b.kind === "delivery")!.date).toBe(before.date);
    expect(logisticsFlags(getJob(ctx, j.id)!, listBookings(ctx)).some((x) => x.booking.id === before.id)).toBe(false);
    // The seeded Farnham delivery is already flagged; Move puts it on the suggested date.
    const farnham = getJob(ctx, job("carpet_farnham"))!;
    const ff = logisticsFlags(farnham, listBookings(ctx)).find((x) => x.booking.kind === "delivery")!;
    expect(ff.suggested).toBe(addDays(farnham.startDate!, -1));
    const moved = resolveLogisticsFlag(ctx, ff.booking.id, "move", true);
    expect(moved.ok).toBe(true);
    expect(logistics(farnham.id).find((b) => b.kind === "delivery")!.date).toBe(addDays(farnham.startDate!, -1));
  });

  it("supports reassigning and cancelling from the calendar, keeping the project fixed", () => {
    const ctx = ctxFor(OWNER);
    const waste = logistics(job("lvt_guildford")).find((b) => b.kind === "waste")!;
    expect(waste.personIds).toEqual([]);
    const r = saveBooking(ctx, { id: waste.id, jobId: waste.jobId, date: waste.date, startTime: waste.startTime, endTime: waste.endTime, personIds: [per("dan")], confirmOverlap: true });
    expect(r.ok).toBe(true);
    const after = listBookings(ctx).find((b) => b.id === waste.id)!;
    expect(after).toMatchObject({ kind: "waste", personIds: [per("dan")] });
    expect(saveBooking(ctx, { id: waste.id, jobId: job("oak_woking"), date: waste.date, personIds: [] }).ok).toBe(false);
    expect(deleteBooking(ctx, waste.id).ok).toBe(true);
    expect(logistics(job("lvt_guildford"))).toHaveLength(0);
  });

  it("keeps permissions: same as any booking (schedule.manage); only Admins switch the feature; categories don't change roles", () => {
    const staff = ctxFor(STAFF);
    const j = getJob(ctxFor(OWNER), job("oak_woking"))!;
    // Staff already manage the schedule in Bob, so they can book a delivery just as they can allocate people.
    expect(saveProjectLogistics(staff, j.id, { delivery: part(addDays(j.startDate!, -1), [per("ryo")], { startTime: "08:00", endTime: "09:30" }), confirmOverlap: true }).ok).toBe(true);
    // Anyone without schedule.manage can't (the server checks, not just the screen).
    expect(saveProjectLogistics({ ...staff, role: "worker" }, j.id, { delivery: part(j.startDate!) }).ok).toBe(false);
    expect(checkLogistics({ ...staff, role: "worker" }, { delivery: part(j.startDate!) }).ok).toBe(false);
    expect(setPilotFeature(staff, "projectLogistics", false).ok).toBe(false);
    const owner = ctxFor(OWNER);
    const ryo = listPeople(owner).find((p) => p.id === per("ryo"))!;
    const roleBefore = (getDb().prepare("SELECT role FROM memberships WHERE user_id = ?").get(ryo.userId!) as { role: string }).role;
    expect(updatePerson(owner, ryo.id, { name: ryo.name, kind: ryo.kind, trade: ryo.trade, responsibilities: ["fitter", "delivery", "waste"] }).ok).toBe(true);
    expect(listPeople(owner).find((p) => p.id === ryo.id)!.responsibilities).toEqual(["fitter", "delivery", "waste"]);
    expect((getDb().prepare("SELECT role FROM memberships WHERE user_id = ?").get(ryo.userId!) as { role: string }).role).toBe(roleBefore);
    // Editing a person without the categories (feature off in the form) keeps them.
    expect(updatePerson(owner, ryo.id, { name: ryo.name, kind: ryo.kind, trade: ryo.trade }).ok).toBe(true);
    expect(listPeople(owner).find((p) => p.id === ryo.id)!.responsibilities).toHaveLength(3);
  });

  it("switching the feature off hides it but keeps existing bookings", () => {
    const ctx = ctxFor(OWNER);
    expect(setPilotFeature(ctx, "projectLogistics", false).ok).toBe(true);
    const off = ctxFor(OWNER);
    expect(off.org.features?.projectLogistics).toBe(false);
    expect(listBookings(off).filter((b) => b.kind).length).toBeGreaterThan(0);
    expect(saveProjectLogistics(off, job("oak_woking"), { delivery: part(todayKey()) }).ok).toBe(false);
  });
});

describe("Project logistics — Ask Bob", () => {
  const tomorrowDelivery = () => {
    // Make sure something is delivered tomorrow, by a known person.
    const ctx = ctxFor(OWNER);
    const d = logistics(job("oak_woking")).find((b) => b.kind === "delivery")!;
    const tomorrow = addDays(todayKey(), 1);
    expect(saveBooking(ctx, { id: d.id, jobId: d.jobId, date: tomorrow, startTime: "08:00", endTime: "09:30", personIds: [per("ryo")], confirmOverlap: true }).ok).toBe(true);
    return tomorrow;
  };

  it("get_logistics returns deliveries and collections as their own types, with Unassigned ones", () => {
    const ctx = ctxFor(OWNER);
    const tomorrow = tomorrowDelivery();
    const del = runReadTool(ctx, "get_logistics", { from: tomorrow, to: tomorrow, type: "delivery" });
    expect(del.ok).toBe(true);
    const data = (del.ok ? del.data : {}) as { bookings: { type: string; people: string[]; job: string }[] };
    expect(data.bookings[0]).toMatchObject({ type: "delivery", people: ["Ryo Tanaka"] });
    const un = runReadTool(ctx, "get_logistics", { from: todayKey(), to: addDays(todayKey(), 30), type: "all", unassigned_only: true });
    const ud = (un.ok ? un.data : {}) as { bookings: { type: string; unassigned: boolean }[] };
    expect(ud.bookings.length).toBeGreaterThan(0);
    expect(ud.bookings.every((b) => b.unassigned && b.type === "waste_collection")).toBe(true);
    // Schedule results label installation vs logistics.
    const sched = runReadTool(ctx, "get_schedule", { from: tomorrow });
    const types = ((sched.ok ? sched.data : {}) as { days: { bookings: { type: string }[] }[] }).days[0].bookings.map((b) => b.type);
    expect(types).toContain("delivery");
  });

  it("answers 'who is delivering tomorrow?', 'collections this week' and 'unassigned' without the API", async () => {
    tomorrowDelivery();
    const chat = new Chat(ctxFor(OWNER));
    await chat.say("Who is delivering tomorrow?");
    expect(chat.text).toMatch(/Material delivery for Engineered oak/);
    expect(chat.text).toMatch(/Ryo Tanaka/);
    expect(chat.text).not.toMatch(/needs someone/i);
    await chat.say("Which collections are scheduled this week?");
    expect(chat.text).toMatch(/waste collection|No waste collections/i);
    await chat.say("Which logistics bookings are still unassigned?");
    expect(chat.text).toMatch(/Unassigned/);
    expect(chat.text).toMatch(/Waste collection/);
    expect(chat.text).not.toMatch(/Material delivery/); // every delivery has someone on it
  });

  it("recognises logistics questions but not ordering or booking requests", () => {
    expect(isLogisticsQuestion("who's delivering tomorrow?")).toBe(true);
    expect(isLogisticsQuestion("any skips being collected this week")).toBe(true);
    expect(isLogisticsQuestion("which deliveries are unassigned")).toBe(true);
    expect(isLogisticsQuestion("what materials still need ordering for delivery")).toBe(false);
    expect(isLogisticsQuestion("book a delivery for the Farnham job on Friday")).toBe(false);
  });

  it("anyone without the schedule permission gets nothing from get_logistics", () => {
    const worker = { ...ctxFor(STAFF), role: "worker" as const };
    expect(runReadTool(worker, "get_logistics", {}).ok).toBe(false);
  });
});

// Keep the type import used (Booking/Job shapes are what the services return).
export type _T = [Booking, Job];
