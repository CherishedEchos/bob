/**
 * Financial reconciliation: one commercial calculation, the same figures everywhere.
 *
 * Every surface that shows a project's money — the project Overview (commercialPosition), Commercial & extras,
 * Money and project lists (jobFinancials / projectValue), the payment check and deposit logic (jobFinance), Ask Bob
 * and invoicing (billing, commercialFigures) and the customer handover (reportCostSummary) — must agree.
 * Fictional data only.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Invoice, Job, OrgConfig, Payment, Variation } from "@/lib/types";
import { commercialPosition, jobFinancials, projectValue, liveWorkValue } from "@/lib/job-financials";
import { jobFinance } from "@/lib/derive";
import { reportCostSummary } from "@/lib/report-costs";
import { ctxFor, freshDb, N93_OWNER, N93_STAFF } from "./helpers";
import { scoped } from "@/server/db";
import * as R from "@/server/services/records";
import * as V from "@/server/services/variations";
import * as Fin from "@/server/services/finance";
import { jobBilling } from "@/server/services/billing";
import { commercialFigures, commercialRows } from "@/server/services/commercial";
import { buildSnapshot } from "@/server/services/snapshot";

type Fin = OrgConfig["finance"];
const VAT_EX: Fin = { vatRegistered: true, vatRate: 20, pricesAre: "exclusive", defaultPaymentTermsDays: 14 };
const VAT_INC: Fin = { ...VAT_EX, pricesAre: "inclusive" };
const NO_VAT: Fin = { vatRegistered: false, vatRate: null, pricesAre: null, defaultPaymentTermsDays: 14 };

const job = (o: Partial<Job> = {}) => ({ id: "j1", quotedValue: 4860, status: "in_progress", depositRequired: 0, customerId: "c1", ...o }) as Job;
const pay = (amount: number, o: Partial<Payment> = {}) => ({ id: `p${amount}${Math.random()}`, jobId: "j1", amount, type: "stage", method: "bank_transfer", receivedAt: "2026-12-01", recordedBy: "Test", recordedAt: "2026-12-01", ...o }) as Payment;
const extra = (amount: number, amountsAre: Variation["amountsAre"], o: Partial<Variation> = {}) => ({ id: `v${amount}${amountsAre}${Math.random()}`, jobId: "j1", description: "Extra", amount, amountsAre, status: "approved", createdAt: "2026-12-01", createdBy: "Test", ...o }) as Variation;
const inv = (total: number, amountPaid: number, status: Invoice["status"] = "sent") => ({ id: `i${total}${Math.random()}`, customerId: "c1", jobId: "j1", draftRef: "DRAFT-1", status, lines: [], amountsAre: "exclusive", vatRate: 20, subtotal: total / 1.2, vat: total - total / 1.2, total, amountPaid, createdAt: "2026-12-01", createdBy: "Test" }) as Invoice;
const data = (o: { variations?: Variation[]; payments?: Payment[]; invoices?: Invoice[]; finance?: Fin } = {}) => ({ variations: [], payments: [], invoices: [], expenses: [], bills: [], ...o });

/** Every surface's view of one project. */
function surfaces(j: Job, d: ReturnType<typeof data>) {
  const c = commercialPosition(j, d);
  const f = jobFinancials(j, d);
  const jf = jobFinance(j, d);
  const report = reportCostSummary(j, d);
  return {
    overviewContract: c.contract,
    overviewRemaining: c.remaining,
    listValue: projectValue(f),
    moneyRemaining: f.outstandingKnown ? f.outstanding : null,
    paymentCheckBalance: jf.balance,
    handoverTotal: report.reliable ? (report.lines.find((l) => l.key === "total") ?? report.lines.find((l) => l.key === "agreed"))!.amount : null,
    handoverLeft: report.reliable ? report.lines.find((l) => l.key === "balance")!.amount : null,
  };
}

describe("the reported inconsistency (£5,832 vs £4,860)", () => {
  it("£4,860 + VAT with £1,460 received reads £5,832 contract and £4,372 remaining on every surface", () => {
    const s = surfaces(job(), data({ finance: VAT_EX, payments: [pay(1460)] }));
    expect(s).toEqual({ overviewContract: 5832, overviewRemaining: 4372, listValue: 5832, moneyRemaining: 4372, paymentCheckBalance: 4372, handoverTotal: 5832, handoverLeft: 4372 });
    // The ex-VAT breakdown is still available, and nothing deducts a VAT-inclusive payment from an ex-VAT price.
    const c = commercialPosition(job(), data({ finance: VAT_EX, payments: [pay(1460)] }));
    expect(c).toMatchObject({ agreed: 5832, agreedNet: 4860, contractNet: 4860, contractVat: 972 });
    expect(c.remaining).not.toBe(3400);
  });
});

describe("VAT treatment", () => {
  it("each extra keeps its own stored treatment: + VAT grossed up, incl. VAT as entered, no VAT never grossed up", () => {
    const d = data({ finance: VAT_EX, variations: [extra(1000, "exclusive"), extra(600, "inclusive"), extra(300, "no_vat")] });
    const c = commercialPosition(job({ quotedValue: 10000 }), d);
    expect(c.agreed).toBe(12000);
    expect(c.extras).toBe(1200 + 600 + 300);
    expect(c.extrasNet).toBe(1000 + 500 + 300);
    expect(c.contract).toBe(14100);
    expect(c.contractNet).toBe(11800);
    expect(c.contractVat).toBe(2300);
    expect(surfaces(job({ quotedValue: 10000 }), d).handoverTotal).toBe(14100);
  });

  it("a business that quotes prices including VAT isn't grossed up twice", () => {
    const c = commercialPosition(job({ quotedValue: 12000 }), data({ finance: VAT_INC, variations: [extra(100, "exclusive")] }));
    expect(c).toMatchObject({ agreed: 12000, agreedNet: 10000, extras: 120, contract: 12120 });
  });

  it("not VAT registered: figures as entered, labelled No VAT", () => {
    const c = commercialPosition(job({ quotedValue: 8000 }), data({ finance: NO_VAT, variations: [extra(500, "exclusive")], payments: [pay(2000)] }));
    expect(c).toMatchObject({ vat: "no_vat", agreed: 8000, extras: 500, contract: 8500, remaining: 6500, contractVat: null });
  });

  it("VAT unconfirmed: as entered, labelled so", () => {
    expect(commercialPosition(job(), data()).vatLabel).toBe("VAT unconfirmed");
  });
});

describe("missing original contract value (a Ninety3-style project, fictional)", () => {
  const d = data({ finance: VAT_EX, variations: [extra(2040, "exclusive")] }); // £2,448 inc VAT
  const j = job({ quotedValue: 0 });

  it("original Not recorded, extras £2,448, total Not confirmed, remaining can't be calculated — never the extras alone", () => {
    const c = commercialPosition(j, d);
    expect(c.agreed).toBeNull();
    expect(c.extras).toBe(2448);
    expect(c.contract).toBeNull();
    expect(c.contractConfirmed).toBe(false);
    expect(c.remaining).toBeNull();
    expect(c.paidPercent).toBeNull();
    expect(c.uninvoiced).toBeNull();
    expect(c.paidInFull).toBe(false);
    expect(surfaces(j, d)).toEqual({ overviewContract: null, overviewRemaining: null, listValue: null, moneyRemaining: null, paymentCheckBalance: null, handoverTotal: null, handoverLeft: null });
  });

  it("isn't added to the live work total as £2,448; it's counted as not confirmed", () => {
    expect(liveWorkValue([j, job({ id: "j2", quotedValue: 1000 })], d)).toEqual({ total: 1200, unpriced: 1 });
  });

  it("recording the original value then gives the full position", () => {
    const c = commercialPosition({ ...j, quotedValue: 10000 }, d);
    expect(c).toMatchObject({ agreed: 12000, extras: 2448, contract: 14448, remaining: 14448 });
  });
});

describe("payments, deposits, staged payments and invoices", () => {
  it("deposits and staged payments; outstanding invoices are separate from the remaining balance", () => {
    const d = data({
      finance: VAT_EX,
      payments: [pay(1200, { type: "deposit" }), pay(3000, { type: "stage" }), pay(1000, { type: "stage", invoiceId: "x" })],
      invoices: [inv(6000, 1000), inv(500, 0, "draft"), inv(900, 0, "void")],
    });
    const c = commercialPosition(job({ quotedValue: 10000 }), d);
    expect(c).toMatchObject({ contract: 12000, received: 5200, deposits: 1200, staged: 4000, remaining: 6800, paidPercent: 43 });
    expect(c).toMatchObject({ invoiced: 6000, invoicesOutstanding: 5000, invoicesOutstandingCount: 1, draftInvoices: 1 });
    expect(c.uninvoiced).toBe(12000 - 6000 - 4200);
    expect(c.invoicesOutstanding).not.toBe(c.remaining);
  });

  it("pending and removed extras are never in the contract value", () => {
    const c = commercialPosition(job({ quotedValue: 1000 }), data({ finance: VAT_EX, variations: [extra(100, "exclusive", { status: "proposed" }), extra(200, "exclusive", { deletedAt: "2026-12-02" }), extra(50, "no_vat", { status: "declined" })] }));
    expect(c).toMatchObject({ contract: 1200, extras: 0, pending: { count: 1, amount: 120 } });
  });

  it("an overpayment is reported, never hidden as a negative balance", () => {
    const c = commercialPosition(job({ quotedValue: 1000 }), data({ finance: VAT_EX, payments: [pay(1250)] }));
    expect(c).toMatchObject({ remaining: 0, overpaid: 50, paidInFull: true });
  });

  it("stored invoice and payment amounts are never altered by the calculation", () => {
    const p = pay(1460);
    const i = inv(1752, 0);
    const before = JSON.stringify([p, i]);
    commercialPosition(job(), data({ finance: VAT_EX, payments: [p], invoices: [i] }));
    expect(JSON.stringify([p, i])).toBe(before);
  });
});

describe("server: payments, billing, Ask Bob and permissions agree", () => {
  beforeEach(() => freshDb());
  const setup = () => {
    const ctx = ctxFor(N93_OWNER);
    ctx.org.finance = VAT_EX;
    const j = R.listJobs(ctx).find((x) => x.status === "in_progress" || x.status === "scheduled")!;
    scoped(ctx).update<Job>("jobs", j.id, { quotedValue: 4860, depositRequired: 0 });
    for (const p of scoped(ctx).list<Payment>("payments", { where: "job_id = ?", params: [j.id] })) scoped(ctx).remove("payments", p.id);
    for (const v of scoped(ctx).list<Variation>("variations", { where: "job_id = ?", params: [j.id] })) scoped(ctx).remove("variations", v.id);
    for (const i of scoped(ctx).list<Invoice>("invoices", { where: "job_id = ?", params: [j.id] })) scoped(ctx).remove("invoices", i.id);
    return { ctx, j: R.getJob(ctx, j.id)! };
  };

  it("the payment check uses the VAT-inclusive remaining balance (a full VAT-inclusive payment isn't blocked)", () => {
    const { ctx, j } = setup();
    expect(Fin.recordPayment(ctx, { jobId: j.id, amount: 1460, type: "stage", method: "bank_transfer", receivedAt: "2026-12-01" }).ok).toBe(true);
    expect(Fin.jobMoney(ctx, j).balance).toBe(4372);
    expect(Fin.recordPayment(ctx, { jobId: j.id, amount: 4372.01, type: "final", method: "bank_transfer", receivedAt: "2026-12-02" }).ok).toBe(false);
    expect(Fin.recordPayment(ctx, { jobId: j.id, amount: 4372, type: "final", method: "bank_transfer", receivedAt: "2026-12-02" }).ok).toBe(true);
  });

  it("billing, Money rows and Ask Bob report the same contract value and balance as the project page", () => {
    const { ctx, j } = setup();
    Fin.recordPayment(ctx, { jobId: j.id, amount: 1460, type: "deposit", method: "bank_transfer", receivedAt: "2026-12-01" });
    const bill = jobBilling(ctx, j.id);
    if (!bill.ok) throw new Error(bill.error);
    expect(bill.value).toMatchObject({ contractValue: 5832, leftToPay: 4372, remainingToInvoice: 4372 });
    const row = commercialRows(ctx).find((r) => r.job.id === j.id)!;
    const figs = commercialFigures(row);
    expect(figs).toMatchObject({ original_contract_value: 5832, total_contract_value: 5832, remaining_contract_balance: 4372, payments_received: 1460 });
    const snap = buildSnapshot(ctx);
    expect(commercialPosition(j, { ...snap, finance: ctx.org.finance })).toMatchObject({ contract: 5832, remaining: 4372 });
  });

  it("with no original value: payments aren't blocked, billing and Ask Bob say Not confirmed, and recording the value is audited", () => {
    const { ctx, j } = setup();
    scoped(ctx).update<Job>("jobs", j.id, { quotedValue: 0 });
    const x = V.saveVariation(ctx, { jobId: j.id, description: "Extra tiling", amount: 2040, amountsAre: "exclusive", status: "approved", approvalVia: "phone" });
    expect(x.ok).toBe(true);
    expect(Fin.recordPayment(ctx, { jobId: j.id, amount: 1000, type: "stage", method: "bank_transfer", receivedAt: "2026-12-01" }).ok).toBe(true);
    const bill = jobBilling(ctx, j.id);
    if (!bill.ok) throw new Error(bill.error);
    expect(bill.value.contractValue).toBeNull();
    expect(bill.value.remainingToInvoice).toBeNull();
    const figs = commercialFigures(commercialRows(ctx).find((r) => r.job.id === j.id)!);
    expect(figs.total_contract_value).toMatch(/Not confirmed/);
    expect(figs.remaining_contract_balance).toMatch(/Cannot be calculated/);
    expect(figs.approved_extras).toBe(2448);

    const r = R.updateJob(ctx, j.id, { quotedValue: 9000 });
    expect(r.ok).toBe(true);
    const audit = scoped(ctx).list<{ action: string; summary: string }>("activity", { where: "action = 'job.value_changed'" });
    expect(audit.at(-1)?.summary).toMatch(/recorded as £9,000 \(previously not recorded\)/);
    expect(commercialPosition(R.getJob(ctx, j.id)!, { ...buildSnapshot(ctx), finance: ctx.org.finance })).toMatchObject({ contract: 10800 + 2448, remaining: 10800 + 2448 - 1000 });
  });

  it("Staff never receive commercial figures from the server and can't record a value", () => {
    const { j } = setup();
    const staff = ctxFor(N93_STAFF);
    expect(commercialRows(staff)).toEqual([]);
    expect(jobBilling(staff, j.id).ok).toBe(false);
    const snap = buildSnapshot(staff);
    expect(snap.payments).toEqual([]);
    expect(snap.variations).toEqual([]);
    expect(snap.invoices).toEqual([]);
    expect(snap.jobs.every((x) => !x.quotedValue)).toBe(true);
    R.updateJob(staff, j.id, { quotedValue: 1 });
    expect(R.getJob(ctxFor(N93_OWNER), j.id)!.quotedValue).toBe(4860);
  });
});

describe("preview scenario: a project with no original contract value (fictional Kestrel data)", () => {
  it("reads Not recorded / Not confirmed and keeps each extra's own VAT treatment", async () => {
    const { buildKestrelScenario, KESTREL_ORG } = await import("@/server/db/seed-kestrel");
    const s = buildKestrelScenario();
    const j = s.jobs.find((x) => x.id === s.job("ashby"))! as Job;
    const d = data({ finance: KESTREL_ORG.finance, variations: s.variations, payments: s.payments });
    const c = commercialPosition(j, d);
    expect(c.agreed).toBeNull();
    expect(c.extrasCount).toBe(3);
    expect(c.extras).toBe(640 * 1.2 + 380 * 1.2 + 260); // two + VAT, one no VAT
    expect(c.contract).toBeNull();
    expect(c.remaining).toBeNull();
    expect(s.bookings.some((b) => b.jobId === j.id)).toBe(false); // no team yet
    expect(s.tasks.filter((t) => t.relatedId === j.id).length).toBeGreaterThan(0);
    expect(s.materials.filter((m) => m.jobId === j.id).length).toBeGreaterThan(0);
  });
});
