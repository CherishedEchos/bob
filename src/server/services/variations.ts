import "server-only";
/**
 * Extras on a job (stored as "variations": changes to the agreed work and price).
 * Owners/admins only — never visible to subcontractors or the site team.
 *
 *  - proposed: logged, not agreed. Never counted in the agreed total.
 *  - approved / declined: someone in the business RECORDED the customer's answer
 *    (by phone, email, text, in person or in writing). Bob stores who recorded
 *    it, when, how the customer said so and any note. It never claims the
 *    customer approved anything in Bob.
 *  - An approved extra counts exactly once: agreed price + approved extras =
 *    revised agreed total (job financials, billing and the handover report all
 *    use that). Adding or approving an extra never creates an invoice or email.
 *  - Editing, re-approval and removal rules live here, so they apply to the
 *    screen and to Ask Bob alike (see saveVariation / deleteVariation).
 *  - Removing an extra is a soft delete (restorable); the row and its history stay.
 */
import { z } from "zod";
import type { Invoice, Job, Variation } from "@/lib/types";
import { can } from "@/lib/auth/permissions";
import { gbp, uid } from "@/lib/utils";
import { scoped, tx } from "@/server/db";
import { denied, fail, ok, type Ctx, type Result } from "@/server/context";
import { audit } from "./records";
import { getInvoice, updateInvoiceDraft } from "./finance";

const input = z.object({
  id: z.string().max(80).optional(),
  jobId: z.string().min(3).max(80),
  description: z.string().trim().min(3, "Say what changed").max(200),
  amount: z.coerce.number().positive("Enter the amount").max(1_000_000),
  amountsAre: z.enum(["inclusive", "exclusive", "no_vat"], { error: "Say whether the amount is plus VAT, including VAT, or no VAT" }),
  status: z.enum(["proposed", "approved", "declined"]).default("approved"),
  invoiceId: z.string().max(80).optional().or(z.literal("")).transform((v) => v || undefined),
  note: z.string().trim().max(1000).optional().or(z.literal("")).transform((v) => v || undefined),
  fileId: z.string().max(80).optional().or(z.literal("")).transform((v) => v || undefined),
  approvalVia: z.enum(["phone", "email", "text", "in_person", "written", "other"]).optional(),
  decisionNote: z.string().trim().max(500).optional().or(z.literal("")).transform((v) => v || undefined),
});

export const APPROVAL_VIA_LABEL: Record<NonNullable<Variation["approvalVia"]>, string> = { phone: "by phone", email: "by email", text: "by text", in_person: "in person", written: "in writing", other: "" };

export function listVariations(ctx: Ctx): Variation[] {
  if (!can(ctx.role, "finance.read")) return [];
  return scoped(ctx).list<Variation>("variations", { where: "deleted_at IS NULL", order: "created_at" });
}

const VAT_WORDS: Record<Variation["amountsAre"], string> = { inclusive: "incl. VAT", exclusive: "+ VAT", no_vat: "no VAT" };
const describe = (x: Pick<Variation, "description" | "amount" | "amountsAre">) => `“${x.description}” ${gbp(x.amount)} ${VAT_WORDS[x.amountsAre]}`;

/**
 * Add or edit an extra.
 *  - Editing the description, price or VAT treatment of an APPROVED extra puts it
 *    back to proposed: the customer's approval was for the original details, so it
 *    leaves the agreed total until a new approval is recorded. A notes-only edit
 *    keeps the approval.
 *  - An extra already billed on an invoice keeps its price and VAT treatment
 *    (the invoice is never silently changed).
 *  - The activity history keeps the previous values and the previous approval.
 */
export function saveVariation(ctx: Ctx, raw: unknown): Result<Variation & { needsReapproval?: boolean }> {
  const no = denied(ctx, "quotes.write");
  if (no) return no;
  const p = input.safeParse(raw);
  if (!p.success) {
    const fe: Record<string, string> = {};
    for (const i of p.error.issues) fe[String(i.path[0])] ??= i.message;
    return fail("invalid", "Check the extra.", fe);
  }
  const v = p.data;
  const db = scoped(ctx);
  const job = db.get<Job>("jobs", v.jobId);
  if (!job) return fail("not_found", "Project not found");
  if (v.invoiceId && db.get<Invoice>("invoices", v.invoiceId)?.jobId !== job.id) return fail("invalid", "That invoice isn't on this project.", { invoiceId: "Choose an invoice for this project" });
  const found = v.id ? db.get<Variation>("variations", v.id) : undefined;
  const existing = found && !found.deletedAt ? found : undefined;
  if (v.id && !existing) return fail("not_found", "Extra not found");
  if (existing && existing.jobId !== job.id) return fail("invalid", "An extra can't be moved to another project.");
  if (v.fileId && db.get<{ jobId?: string }>("job_files", v.fileId)?.jobId !== job.id) return fail("invalid", "That photo isn't on this project.");
  const scopeChanged = !!existing && (v.description !== existing.description || v.amount !== existing.amount || v.amountsAre !== existing.amountsAre);
  const needsReapproval = !!existing && existing.status === "approved" && scopeChanged;
  // Already billed: an issued invoice locks the extra; a draft can be corrected, and the draft is adjusted to match.
  const billedOn = existing?.invoiceId ? getInvoice(ctx, existing.invoiceId) : undefined;
  let draftFix: { invoice: Invoice; amount: number; unlink: boolean } | undefined;
  if (existing && billedOn) {
    const ref = billedOn.number ?? billedOn.draftRef;
    if (billedOn.status !== "draft") {
      if (scopeChanged) return fail("conflict", `This extra is on invoice ${ref}, which has been ${billedOn.status === "void" ? "voided" : "issued"}, so its description, price and VAT can't be changed. Raise a credit note or add a new extra for the difference.`, { amount: `On invoice ${ref}` });
      if (v.status !== existing.status) return fail("conflict", `This extra is on invoice ${ref}, which has been issued, so its approval can't be changed.`);
      if ((v.invoiceId ?? "") !== existing.invoiceId) return fail("conflict", `This extra is on issued invoice ${ref} and stays linked to it.`);
    } else if (scopeChanged || (existing.status === "approved" && v.status !== "approved")) {
      const line = billedOn.lines[0]?.unitAmount ?? 0;
      const leaving = existing.status === "approved" && (needsReapproval || v.status !== "approved"); // no longer agreed → off the draft until re-approved
      if (billedOn.lines.length !== 1 || (billedOn.amountsAre !== existing.amountsAre && billedOn.amountsAre !== "no_vat") || (!leaving && billedOn.amountsAre !== v.amountsAre && billedOn.amountsAre !== "no_vat"))
        return fail("conflict", `Draft invoice ${ref} can't be adjusted automatically for this change. Update or delete the draft first, then edit the extra.`);
      const amount = Math.round((leaving ? line - existing.amount : line - existing.amount + v.amount) * 100) / 100;
      if (amount <= 0) return fail("conflict", `That would leave draft invoice ${ref} at ${gbp(amount)}. Delete the draft first, then edit the extra.`);
      draftFix = { invoice: billedOn, amount, unlink: leaving };
      if (leaving) v.invoiceId = undefined;
    }
  }
  if (needsReapproval) {
    v.status = "proposed";
    v.approvalVia = undefined;
    v.decisionNote = undefined;
  }
  const at = new Date().toISOString();
  // A decision (approved/declined) records who logged it and when; changing the decision re-records it.
  const decided = v.status !== "proposed";
  const sameDecision = existing && existing.status === v.status;
  const row: Variation = {
    id: existing?.id ?? uid("var"),
    jobId: job.id,
    description: v.description,
    amount: v.amount,
    amountsAre: v.amountsAre,
    status: v.status,
    invoiceId: v.invoiceId,
    approvedAt: v.status === "approved" ? (sameDecision ? existing!.approvedAt ?? at : at) : undefined,
    createdAt: existing?.createdAt ?? at,
    createdBy: existing?.createdBy ?? ctx.userName,
    note: v.note,
    fileId: v.fileId,
    decidedBy: decided ? (sameDecision ? existing!.decidedBy ?? ctx.userName : ctx.userName) : undefined,
    decidedAt: decided ? (sameDecision ? existing!.decidedAt ?? at : at) : undefined,
    approvalVia: decided ? v.approvalVia ?? (sameDecision ? existing!.approvalVia : undefined) : undefined,
    decisionNote: decided ? v.decisionNote ?? (sameDecision ? existing!.decisionNote : undefined) : undefined,
  };
  try {
  let draftResult: Result<Invoice> | undefined;
  tx(() => {
    if (draftFix) {
      const d = draftFix.invoice;
      draftResult = updateInvoiceDraft(ctx, d.id, { customerId: d.customerId, jobId: d.jobId, description: d.lines[0].description, amount: draftFix.amount, amountsAre: d.amountsAre, vatRate: d.vatRate, dueDate: d.dueDate });
      if (!draftResult.ok) throw new Error(`draft:${draftResult.error}`);
      audit(ctx, "invoice.adjusted", `Draft ${d.draftRef ?? d.number} adjusted from ${gbp(d.lines[0].unitAmount)} to ${gbp(draftFix.amount)} because an extra changed${draftFix.unlink ? " and needs re-approval (taken off the draft)" : ""}`, "job", job.id);
    }
    const nul = null as unknown as undefined;
    if (existing)
      db.update<Variation>("variations", row.id, {
        ...row,
        invoiceId: row.invoiceId ?? nul, approvedAt: row.approvedAt ?? nul, note: row.note ?? nul, fileId: row.fileId ?? nul,
        decidedBy: row.decidedBy ?? nul, decidedAt: row.decidedAt ?? nul, approvalVia: row.approvalVia ?? nul, decisionNote: row.decisionNote ?? nul,
      });
    else db.insert("variations", row);
    const how = row.approvalVia ? ` ${APPROVAL_VIA_LABEL[row.approvalVia]}`.trimEnd() : "";
    const what = row.status === "proposed" ? "proposed" : `${row.status === "approved" ? "approval" : "decline"} recorded by ${ctx.userName}${how ? ` (customer said so${how})` : ""}`;
    if (existing && scopeChanged) {
      const was = existing.status === "approved" ? ` It had been approved (recorded by ${existing.decidedBy ?? existing.createdBy}${existing.decidedAt ? ` on ${existing.decidedAt.slice(0, 10)}` : ""}${existing.approvalVia ? `, ${APPROVAL_VIA_LABEL[existing.approvalVia]}`.trimEnd() : ""}${existing.decisionNote ? `, “${existing.decisionNote}”` : ""}) — back to proposed until the customer approves the new details.` : "";
      audit(ctx, "variation.edited", `Extra on ${job.title} changed by ${ctx.userName}: was ${describe(existing)}, now ${describe(row)}.${was}`, "job", job.id);
    } else if (existing && (existing.note ?? "") !== (row.note ?? "") && existing.status === row.status) {
      audit(ctx, "variation.edited", `Extra on ${job.title}: notes changed by ${ctx.userName} on ${row.description}`, "job", job.id);
    } else audit(ctx, existing ? "variation.updated" : "variation.added", `Extra on ${job.title}: ${row.description} (${gbp(row.amount)}) — ${what}`, "job", job.id);
  });
  return ok(needsReapproval ? { ...row, needsReapproval } : row);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("draft:")) return fail("conflict", `The draft invoice couldn't be adjusted: ${e.message.slice(6)}. Nothing was changed.`);
    throw e;
  }
}

export function deleteVariation(ctx: Ctx, id: string): Result<true> {
  const no = denied(ctx, "quotes.write");
  if (no) return no;
  const v = scoped(ctx).get<Variation>("variations", id);
  if (!v || v.deletedAt) return fail("not_found", "Extra not found");
  if (v.invoiceId) return fail("conflict", `This extra is on invoice ${getInvoice(ctx, v.invoiceId)?.number ?? getInvoice(ctx, v.invoiceId)?.draftRef ?? ""}, so it can't be removed. ${getInvoice(ctx, v.invoiceId)?.status === "draft" ? "Take it off the draft first." : "Raise a credit note instead."}`.replace("  ", " "));
  tx(() => {
    scoped(ctx).update<Variation>("variations", id, { deletedAt: new Date().toISOString(), deletedBy: ctx.userName });
    const was = v.status === "approved" ? `approved (recorded by ${v.decidedBy ?? v.createdBy}${v.decidedAt ? ` on ${v.decidedAt.slice(0, 10)}` : ""})` : v.status;
    audit(ctx, "variation.removed", `Extra removed by ${ctx.userName}: ${describe(v)}, ${was}${v.note ? ` — notes: ${v.note}` : ""} (restorable)`, "job", v.jobId);
  });
  return ok(true);
}

/** Put a removed extra back exactly as it was (including its approval). */
export function restoreVariation(ctx: Ctx, id: string): Result<Variation> {
  const no = denied(ctx, "quotes.write");
  if (no) return no;
  const v = scoped(ctx).get<Variation>("variations", id);
  if (!v) return fail("not_found", "Extra not found");
  if (!v.deletedAt) return ok(v);
  tx(() => {
    scoped(ctx).update<Variation>("variations", id, { deletedAt: null, deletedBy: null } as unknown as Partial<Variation>);
    audit(ctx, "variation.restored", `Extra restored by ${ctx.userName}: ${describe(v)}, ${v.status}`, "job", v.jobId);
  });
  return ok({ ...v, deletedAt: undefined, deletedBy: undefined });
}

/** Removed extras on a project, newest first (Admins; for "Recently removed"). */
export function removedVariations(ctx: Ctx, jobId: string): Variation[] {
  if (!can(ctx.role, "finance.read")) return [];
  return scoped(ctx).list<Variation>("variations", { where: "job_id = ? AND deleted_at IS NOT NULL", params: [jobId], order: "deleted_at DESC" });
}

/** Record the customer's answer on an extra (approved or declined), how it reached you, and a note. */
export function decideVariation(ctx: Ctx, id: string, raw: { status?: unknown; approvalVia?: unknown; decisionNote?: unknown }): Result<Variation> {
  const v = scoped(ctx).get<Variation>("variations", id);
  if (!v || v.deletedAt) return fail("not_found", "Extra not found");
  if (raw.status !== "approved" && raw.status !== "declined" && raw.status !== "proposed") return fail("invalid", "Choose approved or declined.");
  return saveVariation(ctx, { id: v.id, jobId: v.jobId, description: v.description, amount: v.amount, amountsAre: v.amountsAre, status: raw.status, invoiceId: v.invoiceId, note: v.note, fileId: v.fileId, approvalVia: raw.approvalVia, decisionNote: raw.decisionNote });
}
