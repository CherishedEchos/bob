/**
 * Editing extras safely: proposed extras edit freely; changing an approved
 * extra's description, price or VAT puts it back to proposed (out of the agreed
 * total) with the old values kept in the activity history; extras on issued
 * invoices are locked; a draft invoice is adjusted to match; removal is a
 * restorable soft delete; all enforced on the server (Staff and Ask Bob too).
 * Fictional demo data.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { ctxFor, freshDb, N93_OFFICE, N93_OWNER, N93_STAFF, RDG_OWNER } from "./helpers";
import { getDb } from "@/server/db";
import * as R from "@/server/services/records";
import * as V from "@/server/services/variations";
import * as Fin from "@/server/services/finance";
import { jobBilling } from "@/server/services/billing";
import { buildSnapshot } from "@/server/services/snapshot";
import { extrasSummary } from "@/components/jobs/variations";
import { getTool } from "@/server/bob/tools";

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
type Ctx = ReturnType<typeof ctxFor>;
const jobOf = (ctx: Ctx) => R.listJobs(ctx).find((j) => j.quotedValue > 0 && j.status !== "completed")!;
const log = (ctx: Ctx, action: string) => (getDb().prepare("SELECT summary FROM activity WHERE org_id = ? AND action = ? ORDER BY rowid").all(ctx.orgId, action) as { summary: string }[]).map((r) => r.summary);
const base = (jobId: string) => ({ jobId, description: "Additional oak shelving", amount: 450, amountsAre: "no_vat" as const });

beforeEach(() => freshDb());

describe("Editing extras", () => {
  it("a proposed extra edits straight away and the proposed total follows", () => {
    const ryan = ctxFor(N93_OFFICE);
    const job = jobOf(ryan);
    const x = ok(V.saveVariation(ryan, { ...base(job.id), status: "proposed" }));
    const before = extrasSummary(job, buildSnapshot(ryan).variations).proposed;
    const e = ok(V.saveVariation(ryan, { ...base(job.id), id: x.id, description: "Oak shelving (5 shelves)", amount: 600, note: "Two more shelves", status: "proposed" }));
    expect(e).toMatchObject({ status: "proposed", amount: 600, description: "Oak shelving (5 shelves)", note: "Two more shelves" });
    expect(e.needsReapproval).toBeUndefined();
    expect(extrasSummary(job, buildSnapshot(ryan).variations).proposed).toBe(before + 150);
    expect(log(ryan, "variation.edited").at(-1)).toMatch(/was “Additional oak shelving” £450.*now “Oak shelving \(5 shelves\)” £600/);
  });

  it("changing an approved extra's price puts it back to proposed, out of the agreed total, and keeps the old approval in the history", () => {
    const luke = ctxFor(N93_OWNER);
    const job = jobOf(luke);
    const contract0 = ok(jobBilling(luke, job.id)).contractValue;
    const x = ok(V.saveVariation(luke, { ...base(job.id), status: "approved", approvalVia: "phone", decisionNote: "Agreed with Sophie" }));
    expect(ok(jobBilling(luke, job.id)).contractValue).toBe(contract0! + 450);

    const e = ok(V.saveVariation(luke, { ...base(job.id), id: x.id, amount: 520, status: "approved", approvalVia: "phone" }));
    expect(e).toMatchObject({ status: "proposed", needsReapproval: true, amount: 520 });
    expect(e.decidedBy).toBeUndefined();
    expect(ok(jobBilling(luke, job.id)).contractValue).toBe(contract0); // not agreed any more
    const s = extrasSummary(job, buildSnapshot(luke).variations);
    expect(s.revised).toBe(contract0);
    const entry = log(luke, "variation.edited").at(-1)!;
    expect(entry).toMatch(/was “Additional oak shelving” £450 no VAT, now “Additional oak shelving” £520 no VAT/);
    expect(entry).toMatch(/had been approved \(recorded by .*Agreed with Sophie/);

    // Re-approval brings the new amount into the total.
    ok(V.decideVariation(luke, x.id, { status: "approved", approvalVia: "email" }));
    expect(ok(jobBilling(luke, job.id)).contractValue).toBe(contract0! + 520);
  });

  it("changing only the notes keeps the approval; VAT treatment or wording changes need re-approval", () => {
    const luke = ctxFor(N93_OWNER);
    const job = jobOf(luke);
    const x = ok(V.saveVariation(luke, { ...base(job.id), status: "approved", approvalVia: "phone" }));
    expect(ok(V.saveVariation(luke, { ...base(job.id), id: x.id, note: "Oiled to match", status: "approved" }))).toMatchObject({ status: "approved", note: "Oiled to match" });
    expect(ok(V.saveVariation(luke, { ...base(job.id), id: x.id, amountsAre: "exclusive", status: "approved" }))).toMatchObject({ status: "proposed", needsReapproval: true });
    ok(V.decideVariation(luke, x.id, { status: "approved", approvalVia: "phone" }));
    expect(ok(V.saveVariation(luke, { ...base(job.id), id: x.id, amountsAre: "exclusive", description: "Walnut shelving", status: "approved" }))).toMatchObject({ status: "proposed" });
  });

  it("an extra on an issued invoice is locked (description, price, VAT, approval); notes can change; the invoice is never touched", () => {
    const luke = ctxFor(N93_OWNER);
    const job = jobOf(luke);
    const inv = ok(Fin.createInvoiceDraft(luke, { customerId: job.customerId, jobId: job.id, description: "Extras", amount: 450, amountsAre: "no_vat", dueDate: "2027-01-31" }, { allowDuplicate: true }));
    ok(Fin.markInvoiceSentManually(luke, inv.id));
    const x = ok(V.saveVariation(luke, { ...base(job.id), status: "approved", approvalVia: "phone", invoiceId: inv.id }));
    const total = Fin.getInvoice(luke, inv.id)!.total;
    for (const change of [{ amount: 500 }, { description: "Something else" }, { amountsAre: "inclusive" as const }])
      expect(V.saveVariation(luke, { ...base(job.id), ...change, id: x.id, invoiceId: inv.id, status: "approved" })).toMatchObject({ ok: false, code: "conflict" });
    expect(V.decideVariation(luke, x.id, { status: "proposed" })).toMatchObject({ ok: false, code: "conflict" });
    expect(ok(V.saveVariation(luke, { ...base(job.id), id: x.id, invoiceId: inv.id, note: "Fitted 3 Dec", status: "approved" })).note).toBe("Fitted 3 Dec");
    expect(V.deleteVariation(luke, x.id)).toMatchObject({ ok: false, code: "conflict" });
    expect(Fin.getInvoice(luke, inv.id)!.total).toBe(total);
  });

  it("an extra on a draft invoice can be corrected, and the draft is adjusted to match (or the extra comes off it when it needs re-approval)", () => {
    const luke = ctxFor(N93_OWNER);
    const job = jobOf(luke);
    const draft = ok(Fin.createInvoiceDraft(luke, { customerId: job.customerId, jobId: job.id, description: "Balance and extras", amount: 1450, amountsAre: "no_vat", dueDate: "2027-01-31" }, { allowDuplicate: true }));
    const x = ok(V.saveVariation(luke, { ...base(job.id), status: "proposed", invoiceId: draft.id }));
    ok(V.saveVariation(luke, { ...base(job.id), id: x.id, amount: 500, status: "proposed", invoiceId: draft.id }));
    expect(Fin.getInvoice(luke, draft.id)!.lines[0].unitAmount).toBe(1500);
    // Approved, then re-priced: needs re-approval, so it leaves the draft.
    ok(V.decideVariation(luke, x.id, { status: "approved", approvalVia: "phone" }));
    const e = ok(V.saveVariation(luke, { ...base(job.id), id: x.id, amount: 550, status: "approved", invoiceId: draft.id }));
    expect(e).toMatchObject({ status: "proposed", needsReapproval: true, invoiceId: undefined });
    expect(Fin.getInvoice(luke, draft.id)!.lines[0].unitAmount).toBe(1000);
    expect(log(luke, "invoice.adjusted")).toHaveLength(2);
  });
});

describe("Removing extras", () => {
  it("is a restorable soft delete: off the totals and lists, history kept, and restored exactly", () => {
    const luke = ctxFor(N93_OWNER);
    const job = jobOf(luke);
    const contract0 = ok(jobBilling(luke, job.id)).contractValue;
    const x = ok(V.saveVariation(luke, { ...base(job.id), status: "approved", approvalVia: "phone", decisionNote: "On site" }));
    ok(V.deleteVariation(luke, x.id));
    expect(V.listVariations(luke).some((v) => v.id === x.id)).toBe(false);
    expect(ok(jobBilling(luke, job.id)).contractValue).toBe(contract0);
    expect(V.saveVariation(luke, { ...base(job.id), id: x.id, status: "proposed" })).toMatchObject({ ok: false, code: "not_found" });
    expect(V.removedVariations(luke, job.id).map((v) => v.id)).toEqual([x.id]);
    expect(log(luke, "variation.removed").at(-1)).toMatch(/£450 no VAT, approved \(recorded by/);
    expect(getDb().prepare("SELECT COUNT(*) n FROM variations WHERE id = ?").get(x.id)).toEqual({ n: 1 }); // still stored
    const back = ok(V.restoreVariation(luke, x.id));
    expect(back).toMatchObject({ status: "approved", decisionNote: "On site" });
    expect(ok(jobBilling(luke, job.id)).contractValue).toBe(contract0! + 450);
  });
});

describe("Permissions", () => {
  it("Staff can't edit, remove or restore extras; another business can't touch them; Ask Bob's undo goes through the same rules", () => {
    const luke = ctxFor(N93_OWNER);
    const staff = ctxFor(N93_STAFF);
    const job = jobOf(luke);
    const x = ok(V.saveVariation(luke, { ...base(job.id), status: "proposed" }));
    expect(V.saveVariation(staff, { ...base(job.id), id: x.id, amount: 1, status: "proposed" })).toMatchObject({ ok: false, code: "forbidden" });
    expect(V.deleteVariation(staff, x.id)).toMatchObject({ ok: false, code: "forbidden" });
    expect(V.restoreVariation(staff, x.id)).toMatchObject({ ok: false, code: "forbidden" });
    expect(V.removedVariations(staff, job.id)).toEqual([]);
    expect(V.deleteVariation(ctxFor(RDG_OWNER), x.id)).toMatchObject({ ok: false, code: "not_found" });
    // Ask Bob's "add an extra" undo removes through deleteVariation, so a billed extra can't be removed that way either.
    const inv = ok(Fin.createInvoiceDraft(luke, { customerId: job.customerId, jobId: job.id, description: "Extras invoice", amount: 450, amountsAre: "no_vat", dueDate: "2027-01-31" }, { allowDuplicate: true }));
    ok(Fin.markInvoiceSentManually(luke, inv.id));
    const billed = ok(V.saveVariation(luke, { ...base(job.id), status: "approved", invoiceId: inv.id }));
    const tool = getTool("record_variation") as unknown as { undo: (c: Ctx, u: unknown) => { ok: boolean } } | undefined;
    if (tool?.undo) expect(tool.undo(luke, { variationId: billed.id }).ok).toBe(false);
  });
});
