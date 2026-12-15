import { describe, expect, it } from "vitest";
import { commercialPosition, jobFinancials } from "@/lib/job-financials";
import { currentProgress } from "@/lib/project-progress";
import { isWorkingDay, projectDays, projectTeam, uncoveredRuns } from "@/lib/project-team";
import { attentionItems } from "@/lib/project-overview";

const job = { id: "j1", quotedValue: 1000, status: "in_progress" as const };
const base = { variations: [] as never[], payments: [] as never[], expenses: [], bills: [] };
const ext = (o: object) => ({ id: Math.random().toString(36), jobId: "j1", description: "x", createdAt: "", createdBy: "", ...o }) as never;
const pay = (amount: number, type = "stage") => ({ id: Math.random().toString(36), jobId: "j1", amount, type, method: "bank_transfer", receivedAt: "", recordedBy: "", recordedAt: "" }) as never;
const VAT_EX = { vatRegistered: true, vatRate: 20, defaultPaymentTermsDays: 14, pricesAre: "exclusive" as const };
const VAT_IN = { ...VAT_EX, pricesAre: "inclusive" as const };

describe("commercial position (inc VAT)", () => {
  it("VAT registered, prices + VAT: agreed and extras grossed up; payments as received", () => {
    const c = commercialPosition(job, { ...base, finance: VAT_EX, variations: [ext({ amount: 100, amountsAre: "exclusive", status: "approved" })], payments: [pay(300, "deposit"), pay(200)] });
    expect(c.vatLabel).toBe("inc VAT");
    expect(c.agreed).toBe(1200);
    expect(c.extras).toBe(120);
    expect(c.contract).toBe(1320);
    expect(c.received).toBe(500);
    expect(c.deposits).toBe(300);
    expect(c.remaining).toBe(820);
    expect(c.paidInFull).toBe(false);
  });

  it("prices include VAT: agreed as entered; an ex-VAT extra is grossed up; a no-VAT extra stays as entered (mixed rates)", () => {
    const c = commercialPosition(job, {
      ...base,
      finance: VAT_IN,
      variations: [ext({ amount: 100, amountsAre: "exclusive", status: "approved" }), ext({ amount: 50, amountsAre: "no_vat", status: "approved" }), ext({ amount: 60, amountsAre: "inclusive", status: "approved" })],
    });
    expect(c.agreed).toBe(1000);
    expect(c.extras).toBe(230);
    expect(c.contract).toBe(1230);
  });

  it("a no-VAT extra on a + VAT business is not grossed up", () => {
    const c = commercialPosition(job, { ...base, finance: VAT_EX, variations: [ext({ amount: 50, amountsAre: "no_vat", status: "approved" })] });
    expect(c.extras).toBe(50);
    expect(c.contract).toBe(1250);
  });

  it("pending and declined extras are never in the agreed or contract value", () => {
    const c = commercialPosition(job, { ...base, finance: VAT_EX, variations: [ext({ amount: 100, amountsAre: "exclusive", status: "proposed" }), ext({ amount: 999, amountsAre: "exclusive", status: "declined" }), ext({ amount: 70, amountsAre: "exclusive", status: "approved", deletedAt: "x" })] });
    expect(c.agreed).toBe(1200);
    expect(c.extras).toBe(0);
    expect(c.extrasCount).toBe(0);
    expect(c.contract).toBe(1200);
    expect(c.pending).toEqual({ count: 1, amount: 120 });
  });

  it("not VAT registered: figures as entered, labelled No VAT", () => {
    const c = commercialPosition(job, { ...base, finance: { vatRegistered: false, vatRate: null, defaultPaymentTermsDays: 14 }, variations: [ext({ amount: 100, amountsAre: "exclusive", status: "approved" })], payments: [pay(400)] });
    expect(c.vatLabel).toBe("No VAT");
    expect(c.contract).toBe(1100);
    expect(c.remaining).toBe(700);
  });

  it("VAT unconfirmed: as entered and labelled so", () => {
    const c = commercialPosition(job, { ...base, finance: { vatRegistered: null, vatRate: null, defaultPaymentTermsDays: 14 } });
    expect(c.vat).toBe("unconfirmed");
    expect(c.contract).toBe(1000);
  });

  it("paid in full and overpaid; every screen's contract value is the same VAT-inclusive figure", () => {
    const paid = commercialPosition(job, { ...base, finance: VAT_EX, payments: [pay(1200)] });
    expect(paid.paidInFull).toBe(true);
    expect(paid.remaining).toBe(0);
    const over = commercialPosition(job, { ...base, finance: VAT_EX, payments: [pay(1250)] });
    expect(over.overpaid).toBe(50);
    expect(over.remaining).toBe(0);
    expect(jobFinancials(job, { ...base, finance: VAT_EX }).contractValue).toBe(1200);
    expect(jobFinancials(job, { ...base, finance: VAT_EX }).contractNet).toBe(1000);
  });

  it("no price recorded: agreed is null (Not recorded), never £0; nothing paid isn't 'paid in full'", () => {
    const c = commercialPosition({ ...job, quotedValue: 0 }, { ...base, finance: VAT_EX });
    expect(c.agreed).toBeNull();
    expect(c.contract).toBeNull();
    expect(c.remaining).toBeNull();
    expect(c.paidInFull).toBe(false);
  });
});

describe("team-confirmed progress", () => {
  const u = (o: object) => ({ id: Math.random().toString(36), jobId: "j1", authorName: "Matt", createdAt: "2026-12-08T10:00:00Z", ...o }) as never;
  it("is null until someone records it — never inferred from dates", () => {
    expect(currentProgress([u({})], "j1")).toBeNull();
  });
  it("the latest update that set one wins, with who and when; Not confirmed resets it", () => {
    const list = [u({ progress: "on_track", createdAt: "2026-12-07T09:00:00Z" }), u({ progress: "at_risk", progressReason: "Screed still damp", authorName: "Ryo", createdAt: "2026-12-08T16:00:00Z" }), u({ createdAt: "2026-12-09T09:00:00Z" })];
    expect(currentProgress(list, "j1")).toMatchObject({ status: "at_risk", reason: "Screed still damp", by: "Ryo", at: "2026-12-08T16:00:00Z" });
    expect(currentProgress([...list, u({ progress: "not_confirmed", createdAt: "2026-12-10T08:00:00Z" })], "j1")?.status).toBe("not_confirmed");
    expect(currentProgress(list, "other")).toBeNull();
  });
});

describe("weekend working days", () => {
  // Thu 10 Dec 2026 → Tue 15 Dec 2026 spans Sat 12 and Sun 13.
  const j = { id: "j1", startDate: "2026-12-10", endDate: "2026-12-15", status: "in_progress" as const };
  it("Mon–Fri by default; Saturday or the whole weekend only when designated", () => {
    expect(projectDays(j)).toEqual(["2026-12-10", "2026-12-11", "2026-12-14", "2026-12-15"]);
    expect(projectDays({ ...j, weekendWork: "saturday" })).toContain("2026-12-12");
    expect(projectDays({ ...j, weekendWork: "saturday" })).not.toContain("2026-12-13");
    expect(projectDays({ ...j, weekendWork: "weekend" })).toHaveLength(6);
    expect(isWorkingDay({}, "2026-12-13")).toBe(false);
  });
  it("a weekend-only job keeps its own dates", () => {
    expect(projectDays({ startDate: "2026-12-12", endDate: "2026-12-13" })).toEqual(["2026-12-12", "2026-12-13"]);
  });
  it("weekend days aren't unassigned unless they're working days", () => {
    expect(uncoveredRuns(j, [], "2026-12-10", "2026-12-15")).toEqual([["2026-12-10", "2026-12-11"], ["2026-12-14", "2026-12-15"]]);
    expect(uncoveredRuns({ ...j, weekendWork: "weekend" }, [], "2026-12-10", "2026-12-15")).toEqual([["2026-12-10", "2026-12-15"]]);
    const weekdaysOnly = [{ id: "b1", jobId: "j1", date: "2026-12-10", endDate: "2026-12-11", personIds: ["p1"] }, { id: "b2", jobId: "j1", date: "2026-12-14", endDate: "2026-12-15", personIds: ["p1"] }] as never[];
    expect(uncoveredRuns(j, weekdaysOnly, "2026-12-10", "2026-12-15")).toEqual([]);
    const items = attentionItems({ job: { ...j, title: "t", customerName: "c" } as never, today: "2026-12-10", fmt: (d: string) => d, bookings: weekdaysOnly, tasks: [], materials: [], variations: [], logistics: false } as never);
    expect(items.find((i) => i.kind === "unassigned")).toBeUndefined();
  });
  it("an older full-project booking over a weekend is still 'full', and its weekend isn't 'outside'", () => {
    const t = projectTeam(j, [{ id: "b1", jobId: "j1", date: "2026-12-10", endDate: "2026-12-15", personIds: ["p1"] }] as never);
    expect(t[0]).toMatchObject({ mode: "full", outside: [] });
  });
});

describe("needs attention: delivery/collection with nobody assigned", () => {
  const j = { id: "j1", title: "t", customerName: "c", startDate: "2026-12-07", endDate: "2026-12-11", status: "in_progress", siteAddress: "x" } as never;
  const waste = { id: "w", jobId: "j1", date: "2026-12-11", kind: "waste", personIds: [] } as never;
  const base = { job: j, today: "2026-12-10", fmt: (d: string) => d, tasks: [], materials: [], variations: [], money: false, manager: false, handoverStarted: true } as const;
  const crew = { id: "b", jobId: "j1", date: "2026-12-07", endDate: "2026-12-11", personIds: ["p"] } as never;
  it("is flagged where the workspace uses deliveries and collections", () => {
    const items = attentionItems({ ...base, bookings: [crew, waste], logistics: true } as never);
    expect(items.find((i) => i.kind === "logistics_unassigned")?.text).toBe("Nobody assigned to the waste collection: 2026-12-11");
  });
  it("never appears for a workspace without them, or once someone is assigned", () => {
    expect(attentionItems({ ...base, bookings: [crew, waste], logistics: false } as never).find((i) => i.kind === "logistics_unassigned")).toBeUndefined();
    expect(attentionItems({ ...base, bookings: [crew, { ...(waste as object), personIds: ["p"] } as never], logistics: true } as never).find((i) => i.kind === "logistics_unassigned")).toBeUndefined();
  });
});
