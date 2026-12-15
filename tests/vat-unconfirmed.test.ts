/**
 * Ninety3's live invoicing settings (as reported by Josh, 15 Dec): "VAT registered?" = Not set — ask me each time,
 * default payment terms unset. With that exact configuration Bob must assume nothing about VAT:
 * amounts stay exactly as entered, VAT is never added, each extra keeps its own recorded treatment, totals that
 * depend on VAT are marked "VAT unconfirmed", and invoicing / Ask Bob still ask. Fictional data only.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Invoice, Job, OrgConfig, Payment, Variation } from "@/lib/types";
import { commercialPosition, jobFinancials, vatBasis } from "@/lib/job-financials";
import { ctxFor, freshDb, N93_OWNER } from "./helpers";
import { getDb, scoped } from "@/server/db";
import * as R from "@/server/services/records";
import * as V from "@/server/services/variations";
import * as Fin from "@/server/services/finance";
import { jobBilling, planDraft } from "@/server/services/billing";
import { commercialFigures, commercialRows } from "@/server/services/commercial";

type Finance = OrgConfig["finance"];
/** Exactly Ninety3's live settings. */
const NINETY3: Finance = { vatRegistered: null, vatRate: null, defaultPaymentTermsDays: null, pricesAre: null };

const job = (o: Partial<Job> = {}) => ({ id: "j1", quotedValue: 10000, status: "in_progress", depositRequired: 0, customerId: "c1", ...o }) as Job;
const extra = (amount: number, amountsAre: Variation["amountsAre"], o: Partial<Variation> = {}) =>
  ({ id: `v${amount}${amountsAre}${Math.random()}`, jobId: "j1", description: "Extra", amount, amountsAre, status: "approved", createdAt: "2026-12-01", createdBy: "Test", ...o }) as Variation;
const pay = (amount: number) => ({ id: `p${amount}${Math.random()}`, jobId: "j1", amount, type: "stage", method: "bank_transfer", receivedAt: "2026-12-01", recordedBy: "Test", recordedAt: "2026-12-01" }) as Payment;
const data = (finance: Finance, o: { variations?: Variation[]; payments?: Payment[]; invoices?: Invoice[] } = {}) => ({ variations: [], payments: [], invoices: [], expenses: [], bills: [], finance, ...o });

describe("VAT not set (Ninety3's live configuration)", () => {
  it("adds no VAT: original value and every extra exactly as entered, marked VAT unconfirmed", () => {
    const variations = [extra(500, "exclusive"), extra(600, "inclusive"), extra(100, "no_vat"), extra(250, "exclusive", { status: "proposed" })];
    const c = commercialPosition(job(), data(NINETY3, { variations, payments: [pay(3000)] }));
    expect(c.vat).toBe("unconfirmed");
    expect(c.vatLabel).toBe("VAT unconfirmed");
    expect(c.vatRate).toBeNull();
    expect(c.agreed).toBe(10000);
    expect(c.extras).toBe(1200); // 500 + 600 + 100, none grossed up or stripped
    expect(c.contract).toBe(11200);
    expect(c.contractNet).toBe(11200);
    expect(c.contractVat).toBeNull(); // no VAT figure is invented
    expect(c.pending).toEqual({ count: 1, amount: 250 }); // kept separate, as entered
    expect(c.received).toBe(3000);
    expect(c.remaining).toBe(8200);
  });

  it("never treats a missing original value as zero, even with approved extras", () => {
    const c = commercialPosition(job({ quotedValue: 0 }), data(NINETY3, { variations: [extra(400, "exclusive")] }));
    expect(c.agreed).toBeNull();
    expect(c.contract).toBeNull();
    expect(c.remaining).toBeNull();
    expect(c.extras).toBe(400);
  });

  it("registered but the rate or 'prices are' is still Not set: still nothing assumed", () => {
    for (const f of [
      { vatRegistered: true, vatRate: 20, defaultPaymentTermsDays: null, pricesAre: null },
      { vatRegistered: true, vatRate: null, defaultPaymentTermsDays: null, pricesAre: "exclusive" },
    ] as Finance[]) {
      expect(vatBasis(f)).toBe("unconfirmed");
      const c = commercialPosition(job(), data(f, { variations: [extra(500, "exclusive")] }));
      expect(c.contract).toBe(10500);
      expect(c.contractVat).toBeNull();
    }
  });

  it("once VAT is fully confirmed, figures include VAT and each extra uses its own treatment (unchanged)", () => {
    const f: Finance = { vatRegistered: true, vatRate: 20, defaultPaymentTermsDays: 14, pricesAre: "exclusive" };
    const c = commercialPosition(job(), data(f, { variations: [extra(500, "exclusive"), extra(600, "inclusive"), extra(100, "no_vat")] }));
    expect(c.vat).toBe("inc_vat");
    expect(c.contract).toBe(12000 + 600 + 600 + 100);
  });

  it("not registered: No VAT, as entered (unchanged)", () => {
    expect(vatBasis({ vatRegistered: false, vatRate: null, defaultPaymentTermsDays: null, pricesAre: null })).toBe("no_vat");
  });
});

describe("server, with Ninety3's exact settings saved on the workspace", () => {
  beforeEach(() => freshDb());
  const setup = () => {
    const db = getDb();
    const row = db.prepare("SELECT id, config FROM orgs WHERE id = 'org_ninety3'").get() as { id: string; config: string };
    const cfg = JSON.parse(row.config);
    cfg.finance = { ...NINETY3 };
    db.prepare("UPDATE orgs SET config = ? WHERE id = ?").run(JSON.stringify(cfg), row.id);
    const ctx = ctxFor(N93_OWNER);
    const j = R.listJobs(ctx).find((x) => x.status === "in_progress" || x.status === "scheduled")!;
    scoped(ctx).update<Job>("jobs", j.id, { quotedValue: 10000, depositRequired: 0 });
    for (const t of ["payments", "variations", "invoices"] as const) for (const r of scoped(ctx).list<{ id: string }>(t, { where: "job_id = ?", params: [j.id] })) scoped(ctx).remove(t, r.id);
    return { ctx, j: R.getJob(ctx, j.id)! };
  };

  it("the settings are read exactly as saved: Not set stays Not set", () => {
    const { ctx } = setup();
    expect(ctx.org.finance).toMatchObject({ vatRegistered: null, vatRate: null, defaultPaymentTermsDays: null });
    expect(ctx.org.finance.pricesAre ?? null).toBeNull();
  });

  it("an extra must say its VAT treatment (nothing pre-assumed); a recorded treatment is stored and kept", () => {
    const { ctx, j } = setup();
    const missing = V.saveVariation(ctx, { jobId: j.id, description: "Extra shelving", amount: 500, status: "approved", approvalVia: "phone" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.fieldErrors?.amountsAre).toMatch(/VAT/);
    const saved = V.saveVariation(ctx, { jobId: j.id, description: "Extra shelving", amount: 500, amountsAre: "exclusive", status: "approved", approvalVia: "phone" });
    expect(saved.ok).toBe(true);
    const stored = scoped(ctx).list<Variation>("variations", { where: "job_id = ?", params: [j.id] });
    expect(stored.map((v) => [v.amount, v.amountsAre])).toEqual([[500, "exclusive"]]);
    // Reading figures never rewrites it.
    commercialRows(ctx);
    expect(scoped(ctx).list<Variation>("variations", { where: "job_id = ?", params: [j.id] })[0]).toMatchObject({ amount: 500, amountsAre: "exclusive" });
  });

  it("Money, billing, the payment check and Ask Bob all show the same as-entered figures, labelled VAT unconfirmed", () => {
    const { ctx, j } = setup();
    V.saveVariation(ctx, { jobId: j.id, description: "Extra shelving", amount: 500, amountsAre: "exclusive", status: "approved", approvalVia: "phone" });
    expect(Fin.recordPayment(ctx, { jobId: j.id, amount: 2000, type: "stage", method: "bank_transfer", receivedAt: "2026-12-01" }).ok).toBe(true);
    const row = commercialRows(ctx).find((r) => r.job.id === j.id)!;
    expect(jobFinancials(row.job, { ...row, variations: [], payments: [], expenses: [], bills: [], finance: ctx.org.finance }).position.vat).toBe("unconfirmed");
    expect(row.fin.contractValue).toBe(10500);
    expect(row.fin.outstanding).toBe(8500);
    const bill = jobBilling(ctx, j.id);
    if (!bill.ok) throw new Error(bill.error);
    expect(bill.value.contractValue).toBe(10500);
    expect(Fin.jobMoney(ctx, j).balance).toBe(8500);
    const ask = commercialFigures(row);
    expect(ask.total_contract_value).toBe(10500);
    expect(String(ask.vat_basis)).toMatch(/^VAT unconfirmed/);
  });

  it("invoicing still asks about VAT and the due date instead of assuming them", () => {
    const { ctx, j } = setup();
    const plan = planDraft(ctx, { jobId: j.id, basis: "final_balance" });
    expect(plan.ok).toBe(false);
    if (!plan.ok && plan.code === "missing") expect(plan.missing).toEqual(expect.arrayContaining(["vat", "due"]));
    else throw new Error(`expected a question, got ${JSON.stringify(plan)}`);
  });
});
