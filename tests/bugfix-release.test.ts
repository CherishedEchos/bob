/**
 * The consolidated bug-fix release: project values, quoted projects, project diary dates, saved
 * locations on enquiries, diary task scheduling, diary entries in My Work and Ask Bob's commercial
 * answers. Fictional demo data only.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { approvedExtras, extraOnBasis, jobFinancials, liveWorkValue, projectValue, valueLabel } from "@/lib/job-financials";
import { byEntryDateDesc, checkEntryDate, entryDateOf } from "@/lib/diary-date";
import { blocksTime, findConflicts } from "@/lib/diary";
import { receivedBuckets } from "@/components/money/received-glance";
import { extrasSummary } from "@/components/jobs/variations";
import type { Booking, Job, Variation } from "@/lib/types";
import { Chat, ctxFor, freshDb, N93_OFFICE, N93_OWNER, N93_STAFF } from "./helpers";
import * as R from "@/server/services/records";
import * as Team from "@/server/services/team";
import * as U from "@/server/services/updates";
import { commercialRows, commercialFigures } from "@/server/services/commercial";
import { buildSnapshot } from "@/server/services/snapshot";
import { runReadTool } from "@/server/bob/tools";

const v = (o: Partial<Variation>) => ({ id: Math.random().toString(36), jobId: "j1", description: "x", amount: 100, amountsAre: "exclusive", status: "approved", createdAt: "2026-12-01", ...o }) as Variation;
const empty = { payments: [], expenses: [], bills: [] };

describe("project values", () => {
  const job = { id: "j1", quotedValue: 0, status: "scheduled" } as Job;
  it("approved extras without an original value are never presented as the whole contract", () => {
    const vars = [v({ amount: 2448 }), v({ amount: 500, deletedAt: "2026-12-02" }), v({ amount: 300, status: "proposed" })];
    const f = jobFinancials(job, { variations: vars, ...empty });
    expect(f.approvedVariations).toBe(2448);
    expect(f.priceRecorded).toBe(false);
    expect(projectValue(f)).toBeNull(); // "Not confirmed" — not £2,448
    expect(f.outstandingKnown).toBe(false);
    expect(extrasSummary(job, vars)).toMatchObject({ original: 0, approved: 2448, revised: null, proposed: 300 });
    const priced = jobFinancials({ ...job, quotedValue: 10000 }, { variations: vars, ...empty });
    expect(projectValue(priced)).toBe(12448);
  });
  it("nothing priced reads Not recorded, never £0; the live work total counts the unpriced", () => {
    const f = jobFinancials(job, { variations: [], ...empty });
    expect(valueLabel(projectValue(f))).toBe("Not confirmed");
    const w = liveWorkValue([{ ...job, id: "a", quotedValue: 1000 }, { ...job, id: "b" }], { variations: [], ...empty });
    expect(w).toEqual({ total: 1000, unpriced: 1 });
  });
  it("one VAT basis: an extra entered the other way is converted to how prices are quoted", () => {
    const ex = { vatRegistered: true, vatRate: 20, pricesAre: "exclusive" as const, defaultPaymentTermsDays: 14 };
    expect(extraOnBasis(v({ amount: 120, amountsAre: "inclusive" }), ex)).toBe(100);
    expect(extraOnBasis(v({ amount: 100, amountsAre: "exclusive" }), { ...ex, pricesAre: "inclusive" })).toBe(120);
    expect(extraOnBasis(v({ amount: 100, amountsAre: "no_vat" }), ex)).toBe(100);
    expect(extraOnBasis(v({ amount: 120, amountsAre: "inclusive" }), undefined)).toBe(120); // VAT not set up: as entered
    expect(approvedExtras("j1", [v({ amount: 120, amountsAre: "inclusive" }), v({ amount: 50 })], ex)).toBe(150);
  });
});

describe("project diary dates", () => {
  it("today by default, past allowed, future refused; older entries keep their written date", () => {
    expect(checkEntryDate("2026-12-01", "2026-12-03")).toEqual({ ok: true, date: "2026-12-01" });
    expect(checkEntryDate("2026-12-04", "2026-12-03")).toMatchObject({ ok: false });
    expect(checkEntryDate("2026-02-30", "2026-12-03")).toMatchObject({ ok: false });
    expect(entryDateOf({ createdAt: "2026-11-20T10:00:00Z" })).toBe("2026-11-20");
    const list = [{ entryDate: "2026-11-01", createdAt: "2026-12-03T09:00:00Z" }, { createdAt: "2026-11-20T09:00:00Z" }];
    expect(list.sort(byEntryDateDesc).map(entryDateOf)).toEqual(["2026-11-20", "2026-11-01"]);
  });
});

describe("money received chart", () => {
  it("buckets match the period and the total matches the payments in it", () => {
    const pays = [{ amount: 100, receivedAt: "2026-12-03" }, { amount: 50, receivedAt: "2026-11-28" }, { amount: 999, receivedAt: "2026-01-01" }];
    const week = receivedBuckets(pays, "7", "2026-12-03");
    expect(week).toHaveLength(7);
    expect(week.reduce((s, b) => s + b.total, 0)).toBe(150);
    expect(receivedBuckets(pays, "6m", "2026-12-03")).toHaveLength(6);
    expect(receivedBuckets(pays, "month", "2026-12-03").reduce((s, b) => s + b.total, 0)).toBe(100);
  });
});

describe("tasks without a set time don't block the day", () => {
  it("an untimed task slot isn't a clash; a timed one is", () => {
    const b = (o: Partial<Booking>) => ({ id: Math.random().toString(36), jobId: "j", date: "2027-01-04", personIds: ["p1"], ...o }) as Booking;
    expect(blocksTime({ taskId: "t", startTime: undefined })).toBe(false);
    expect(blocksTime({ taskId: "t", startTime: "09:00" })).toBe(true);
    expect(blocksTime({ startTime: undefined })).toBe(true);
    const allDayWork = b({});
    expect(findConflicts([allDayWork, b({ taskId: "t1" })], [], "2027-01-04", "2027-01-04")).toHaveLength(0);
    expect(findConflicts([allDayWork, b({ taskId: "t2", startTime: "09:00", endTime: "10:00" })], [], "2027-01-04", "2027-01-04")).toHaveLength(1);
  });
});

describe("live data", () => {
  beforeEach(() => freshDb());

  it("quoted projects: won moves the same record to Live Projects (deposit-aware), idempotent and recorded; lost goes to Lost", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[0];
    const mk = (title: string, deposit: number) => {
      const r = R.createJob(ryan, { customerId: c.id, title, location: "Lingfield", quotedValue: 5000, depositRequired: deposit, status: "quoted" });
      if (!r.ok) throw new Error(r.error);
      return r.value;
    };
    const a = mk("Fictional porch", 500);
    const b = mk("Fictional shed", 0);
    const before = buildSnapshot(ryan).jobs.length;
    expect(R.decideQuotedProject(ryan, a.id, "won")).toMatchObject({ ok: true, value: { id: a.id, status: "awaiting_deposit" } });
    expect(R.decideQuotedProject(ryan, a.id, "won")).toMatchObject({ ok: true, value: { status: "awaiting_deposit" } }); // idempotent
    expect(R.decideQuotedProject(ryan, b.id, "won")).toMatchObject({ ok: true, value: { status: "scheduled" } });
    const lost = mk("Fictional gate", 0);
    expect(R.decideQuotedProject(ryan, lost.id, "lost")).toMatchObject({ ok: true, value: { status: "lost" } });
    const snap = buildSnapshot(ryan);
    expect(snap.jobs.length).toBe(before + 1); // only the new "lost" one added; nothing duplicated
    expect(snap.activity.filter((x) => x.entityId === a.id && x.action === "job.quote_won")).toHaveLength(1);
    expect(R.decideQuotedProject(ryan, "no_such_project", "won")).toMatchObject({ ok: false, code: "not_found" });
    // Won/lost is Admin-only; Staff keep their existing project status changes.
    const staff = ctxFor(N93_STAFF);
    const q = mk("Fictional loft hatch", 0);
    expect(R.decideQuotedProject(staff, q.id, "won")).toMatchObject({ ok: false });
    expect(R.decideQuotedProject(staff, q.id, "lost")).toMatchObject({ ok: false });
    expect(R.getJob(ryan, q.id)?.status).toBe("quoted");
    const live = R.listJobs(ryan).find((x) => x.status === "scheduled")!;
    expect(R.setJobStatus(staff, live.id, "in_progress")).toMatchObject({ ok: true, value: { status: "in_progress" } });
  });

  it("project diary: the date is stored, validated and used for ordering; existing entries keep their date", () => {
    const ryan = ctxFor(N93_OFFICE);
    const j = R.listJobs(ryan).find((x) => x.status === "in_progress")!;
    const r = U.createUpdate(ryan, { jobId: j.id, note: "Fictional: first fix done", entryDate: "2026-11-02" });
    expect(r).toMatchObject({ ok: true, value: { entryDate: "2026-11-02" } });
    expect(U.createUpdate(ryan, { jobId: j.id, note: "x", entryDate: "2099-01-01" })).toMatchObject({ ok: false });
    const today = U.createUpdate(ryan, { jobId: j.id, note: "Fictional: today" });
    expect(today.ok && today.value.entryDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const list = U.listUpdates(ryan).filter((u) => u.jobId === j.id);
    expect(list.every((u) => !!u.entryDate)).toBe(true);
    expect(list.map((u) => u.entryDate)).toEqual([...list.map((u) => u.entryDate!)].sort().reverse());
  });

  it("enquiry: a chosen customer's saved location fills the site and carries to the project; never the contact address", () => {
    const ryan = ctxFor(N93_OFFICE);
    const loc = buildSnapshot(ryan).locations[0];
    const cust = R.getCustomer(ryan, loc.customerId)!;
    const e = R.createEnquiry(ryan, { customerName: cust.name, customerId: cust.id, source: "phone", title: "Fictional alcove units", location: "Somewhere", locationId: loc.id });
    if (!e.ok) throw new Error(e.error);
    expect(e.value).toMatchObject({ locationId: loc.id, siteAddress: loc.address });
    const j = R.convertToJob(ryan, { enquiryId: e.value.id });
    if (!j.ok) throw new Error(j.error);
    expect(j.value).toMatchObject({ locationId: loc.id, siteAddress: loc.address });
    if (loc.what3words) expect(j.value.what3words).toBe(loc.what3words);
    // Another customer's location is refused.
    const other = R.listCustomers(ryan).find((c) => c.id !== cust.id)!;
    expect(R.createEnquiry(ryan, { customerName: other.name, customerId: other.id, source: "phone", title: "Fictional", location: "Somewhere", locationId: loc.id })).toMatchObject({ ok: false });
  });

  it("task scheduling: one slot per task, rescheduling moves it, removing the slot keeps the task, completion is shared", () => {
    const ryan = ctxFor(N93_OFFICE);
    const t = R.createTask(ryan, { title: "Fictional: order worktops", dueDate: "2027-01-05" });
    if (!t.ok) throw new Error(t.error);
    const s1 = Team.saveBooking(ryan, { taskId: t.value.id, date: "2027-01-05", allDay: true, personIds: [] });
    if (!s1.ok) throw new Error(s1.error);
    expect(s1.value).toMatchObject({ taskId: t.value.id, title: "Fictional: order worktops" });
    const s2 = Team.saveBooking(ryan, { taskId: t.value.id, date: "2027-01-07", allDay: true, personIds: [] });
    expect(s2).toMatchObject({ ok: true, value: { id: s1.value.id, date: "2027-01-07" } });
    expect(buildSnapshot(ryan).bookings.filter((b) => b.taskId === t.value.id)).toHaveLength(1);
    R.setTaskDone(ryan, t.value.id, true);
    expect(buildSnapshot(ryan).tasks.find((x) => x.id === t.value.id)?.done).toBe(true);
    expect(Team.deleteBooking(ryan, s1.value.id)).toMatchObject({ ok: true });
    expect(buildSnapshot(ryan).tasks.some((x) => x.id === t.value.id)).toBe(true);
  });

  it("an untimed task never clashes with someone's all-day work; a timed one does", () => {
    const ryan = ctxFor(N93_OFFICE);
    const snap = buildSnapshot(ryan);
    const work = snap.bookings.find((b) => !b.title && b.personIds.length && !b.startTime) ?? snap.bookings.find((b) => !b.title && b.personIds.length)!;
    const t = R.createTask(ryan, { title: "Fictional: chase building control", dueDate: work.date });
    if (!t.ok) throw new Error(t.error);
    expect(Team.saveBooking(ryan, { taskId: t.value.id, date: work.date, allDay: true, personIds: [work.personIds[0]] })).toMatchObject({ ok: true });
    const t2 = R.createTask(ryan, { title: "Fictional: timed call", dueDate: work.date });
    if (!t2.ok) throw new Error(t2.error);
    const timed = Team.saveBooking(ryan, { taskId: t2.value.id, date: work.date, startTime: work.startTime ?? "09:00", endTime: work.endTime ?? "10:00", personIds: [work.personIds[0]] });
    expect(timed).toMatchObject({ ok: false, code: "conflict" });
  });

  it("My Work: diary entries for them or everyone, never entries only for others", () => {
    const ryan = ctxFor(N93_OFFICE);
    const staff = ctxFor("sam@so-plastering.example"); // a worker linked to a team member
    const me = Team.myWork(staff);
    if (!me.ok || !me.value.person) throw new Error("site user has no person");
    const pid = me.value.person.id;
    const other = buildSnapshot(ryan).people.find((p) => p.id !== pid && !p.archivedAt)!;
    const day = "2099-06-01";
    for (const [title, personIds] of [["Fictional: mine", [pid]], ["Fictional: everyone", []], ["Fictional: not mine", [other.id]]] as const)
      expect(Team.saveBooking(ryan, { title, date: day, allDay: true, personIds: [...personIds], confirmOverlap: true })).toMatchObject({ ok: true });
    const r = Team.myWork(staff);
    if (!r.ok) throw new Error(r.error);
    const titles = r.value.entries.map((e) => e.title);
    expect(titles).toContain("Fictional: mine");
    expect(titles).toContain("Fictional: everyone");
    expect(titles).not.toContain("Fictional: not mine");
    expect(r.value.entries.find((e) => e.title === "Fictional: everyone")?.everyone).toBe(true);
  });

  it("Ask Bob commercial figures match Money's rows; Staff get nothing", async () => {
    const luke = ctxFor(N93_OWNER);
    const rows = commercialRows(luke);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((r) => r.job.status === "quoted" || r.job.status === "lost")).toBe(false);
    const snap = buildSnapshot(luke);
    for (const r of rows) {
      const f = jobFinancials(r.job, { ...snap, finance: luke.org.finance });
      expect(commercialFigures(r).total_contract_value).toEqual(projectValue(f) ?? "Not confirmed — the original contract value isn't recorded");
    }
    const tool = await runReadTool(luke, "get_commercial_overview", { sort_by: "costs" });
    expect(JSON.stringify(tool)).toMatch(/total_contract_value/);
    expect(commercialRows(ctxFor(N93_STAFF))).toEqual([]);
    const staffChat = await new Chat(ctxFor(N93_STAFF)).say("what's costing us the most?");
    expect(staffChat.text).toMatch(/doesn't have access to money/);
    const c = await new Chat(luke).say("which project is costing us the most?");
    expect(c.text).toMatch(/By recorded costs/);
    const p = await new Chat(luke).say("what are our most profitable completed projects?");
    expect(p.text).toMatch(/gross profit|No completed project/);
    expect(p.text).not.toMatch(/Remaining contract value/);
  });
});
