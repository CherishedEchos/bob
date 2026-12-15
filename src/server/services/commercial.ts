import "server-only";
/**
 * The commercial figures Ask Bob reports — the same rows and the same calculation as Money →
 * Commercial overview (jobFinancials with the workspace's VAT basis), so the two always agree.
 *
 * Wording (agreed): base contract value + approved extras = total agreed value. Live projects never
 * show a profit — "remaining contract value after recorded costs". "Actual gross profit" only for a
 * completed project with costs recorded of every type; with any type missing it's "provisional".
 * Finance only: anyone without finance.read gets nothing.
 */
import type { Job } from "@/lib/types";
import { can } from "@/lib/auth/permissions";
import { JOB_STATUS_LABEL, invoiceBalance, isInvoiceOutstanding, round2 } from "@/lib/derive";
import { jobFinancials, projectValue, type JobFinancials } from "@/lib/job-financials";
import type { Ctx } from "@/server/context";
import { listExpenses, listJobs } from "./records";
import { listInvoices, listPayments } from "./finance";
import { listBills } from "./team";
import { listVariations } from "./variations";

export interface CommercialRow {
  job: Job;
  fin: JobFinancials;
  invoiced: number;
  owed: number;
}

/** Money's project rows: every project that isn't lost, still quoted or deleted. */
export function commercialRows(ctx: Ctx): CommercialRow[] {
  if (!can(ctx.role, "finance.read")) return [];
  const invoices = listInvoices(ctx);
  const data = { variations: listVariations(ctx), payments: listPayments(ctx), expenses: listExpenses(ctx), bills: listBills(ctx), invoices, finance: ctx.org.finance };
  return listJobs(ctx)
    .filter((j) => !j.deletedAt && j.status !== "lost" && j.status !== "quoted")
    .map((job) => {
      const mine = invoices.filter((i) => i.jobId === job.id && i.status !== "void");
      return {
        job,
        fin: jobFinancials(job, data),
        invoiced: round2(mine.filter((i) => i.status !== "draft").reduce((s, i) => s + i.total, 0)),
        owed: round2(mine.filter(isInvoiceOutstanding).reduce((s, i) => s + invoiceBalance(i), 0)),
      };
    });
}

const MISSING: Record<string, string> = { labour: "labour", materials: "materials", subcontractors: "subcontractor" };

/** The position in the agreed wording. */
export function position(job: Pick<Job, "status">, fin: JobFinancials) {
  if (projectValue(fin) === null) return { label: "No value recorded", amount: null as number | null, margin: null as number | null };
  if (fin.costs.total === 0) return { label: "No costs recorded", amount: null, margin: null };
  if (job.status === "completed")
    return fin.missing.length
      ? { label: "Provisional gross profit", amount: fin.profit, margin: fin.margin, note: `Not confirmed — no ${fin.missing.map((m) => MISSING[m]).join(" or ")} costs recorded, so the real figure is likely lower.` }
      : { label: "Actual gross profit", amount: fin.profit, margin: fin.margin };
  if (fin.contractNet === null) return { label: "No value recorded", amount: null, margin: null };
  return { label: "Remaining contract value after recorded costs (ex VAT)", amount: round2(fin.contractNet - fin.costs.total), margin: null, note: "Live project — not a profit figure." };
}

/** One project's figures for Ask Bob, labelled exactly as on screen. */
export function commercialFigures(r: CommercialRow) {
  const { job, fin } = r;
  return {
    job_id: job.id,
    project: job.title,
    customer: job.customerName,
    status: JOB_STATUS_LABEL[job.status],
    vat_basis: fin.position.vat === "inc_vat" ? `Figures include VAT at ${fin.position.vatRate}%` : fin.position.vat === "no_vat" ? "No VAT" : "VAT unconfirmed — the business hasn't said whether it's VAT registered or how its prices are quoted, so amounts are exactly as entered with no VAT added. Say the contract value and remaining balance are VAT unconfirmed; payments and invoice totals are as recorded. Never assume VAT is or isn't included.",
    original_contract_value: fin.priceRecorded ? fin.price : "Not recorded",
    approved_extras: fin.approvedVariations,
    approved_extras_count: fin.position.extrasCount,
    pending_extras: fin.position.pending.count ? { count: fin.position.pending.count, amount: fin.position.pending.amount, note: "Not included until approved" } : "None",
    total_contract_value: projectValue(fin) ?? "Not confirmed — the original contract value isn't recorded",
    total_contract_value_ex_vat: fin.contractNet ?? "Not confirmed",
    recorded_costs: {
      total: fin.costs.total,
      labour: fin.missing.includes("labour") ? "Not recorded" : fin.costs.labour,
      materials: fin.costs.materials,
      supplier_bills: fin.costs.bills,
      subcontractors: fin.missing.includes("subcontractors") ? "Not recorded" : fin.costs.subcontractors,
      other: fin.costs.other,
      missing_types: fin.missing.map((m) => MISSING[m]),
    },
    amount_invoiced: r.invoiced,
    payments_received: fin.received,
    deposits_received: fin.position.deposits,
    remaining_contract_balance: fin.outstandingKnown ? fin.outstanding : "Cannot be calculated — the original contract value isn't recorded",
    not_yet_invoiced: fin.position.uninvoiced ?? "Cannot be calculated",
    outstanding_on_sent_invoices: r.owed,
    position: position(job, fin),
  };
}

export const COMMERCIAL_WORDING =
  "Use these labels exactly: Original contract value, Approved extras, Total contract value, Remaining contract balance, Outstanding on sent invoices, Recorded costs, Amount invoiced. Say whether figures include VAT (vat_basis). The remaining contract balance and money outstanding on sent invoices are different things — never present one as the other. Missing values are 'Not recorded' (never £0); when the original contract value isn't recorded the total is 'Not confirmed' and approved extras must never be presented as the whole contract. Never call a live project's figure profit — say 'remaining contract value after recorded costs'. A completed project with any cost type missing has a provisional gross profit, never a confirmed one. Figures match Money → Commercial overview.";
