/**
 * A job's internal financial position, from Bob's records only. Pure, so the
 * job profile, tests and (later) reports all agree.
 *
 *  - Contract value: agreed price + approved variations.
 *  - Received: payments recorded against the job.
 *  - Outstanding: contract value − received (never negative).
 *  - Costs: recorded job costs by type, plus supplier bills linked to the job.
 *  - Profit and margin: contract value − recorded costs. "Estimated" while the
 *    job is open, "actual" once it's completed. Not shown when no costs are
 *    recorded (a 100% margin would be misleading).
 *
 * Internal only: never used for anything a customer sees.
 */
import type { Bill, Expense, Job, OrgConfig as Org, Payment, Variation } from "@/lib/types";
import { round2 } from "@/lib/derive";
import { gbp } from "@/lib/utils";

export interface JobFinancials {
  price: number;
  approvedVariations: number;
  contractValue: number;
  received: number;
  outstanding: number;
  paidPercent: number;
  costs: { labour: number; materials: number; subcontractors: number; other: number; bills: number; total: number };
  /** Which cost types have nothing recorded (shown so gaps are obvious). */
  missing: ("labour" | "materials" | "subcontractors")[];
  profit: number | null;
  margin: number | null;
  /** False when no base price has been entered (quotedValue 0): show "Not recorded", never £0. */
  priceRecorded: boolean;
  basis: "estimated" | "actual" | "none";
}

/**
 * One VAT basis: an extra is put on the same basis as project prices (Settings → "prices are"), so an
 * extra entered "incl. VAT" on a business quoting "+ VAT" doesn't inflate the total. Without VAT set up,
 * amounts are taken as entered (as before).
 */
export function extraOnBasis(v: Pick<Variation, "amount" | "amountsAre">, finance?: Org["finance"]): number {
  const rate = finance?.vatRegistered ? (finance.vatRate ?? 0) : 0;
  if (!rate || v.amountsAre === "no_vat") return v.amount;
  const basis = finance?.pricesAre === "inclusive" ? "inclusive" : "exclusive";
  if (v.amountsAre === basis) return v.amount;
  return round2(basis === "exclusive" ? v.amount / (1 + rate / 100) : v.amount * (1 + rate / 100));
}

/** Approved extras that haven't been removed, on the project's VAT basis. */
export function approvedExtras(jobId: string, variations: Variation[], finance?: Org["finance"]): number {
  return round2(variations.filter((v) => v.jobId === jobId && v.status === "approved" && !v.deletedAt).reduce((s, v) => s + extraOnBasis(v, finance), 0));
}

export type FinancialData = { variations: Variation[]; payments: Payment[]; expenses: Expense[]; bills: Bill[]; finance?: Org["finance"] };

export function jobFinancials(job: Pick<Job, "id" | "quotedValue" | "status">, data: FinancialData): JobFinancials {
  const approvedVariations = approvedExtras(job.id, data.variations, data.finance);
  const contractValue = round2(job.quotedValue + approvedVariations);
  const received = round2(data.payments.filter((p) => p.jobId === job.id).reduce((s, p) => s + p.amount, 0));
  const exp = data.expenses.filter((e) => e.jobId === job.id);
  const sum = (f: (e: Expense) => boolean) => round2(exp.filter(f).reduce((s, e) => s + e.amount, 0));
  const labour = sum((e) => e.category === "labour");
  const materials = sum((e) => e.category === "materials");
  const subcontractors = sum((e) => e.category === "subcontractor");
  const other = sum((e) => !["labour", "materials", "subcontractor"].includes(e.category));
  const bills = round2(data.bills.filter((b) => b.jobId === job.id).reduce((s, b) => s + b.amount, 0));
  const total = round2(labour + materials + subcontractors + other + bills);
  const missing = ([["labour", labour], ["materials", materials + bills], ["subcontractors", subcontractors]] as const).filter(([, v]) => v === 0).map(([k]) => k);
  const hasCosts = total > 0;
  const profit = hasCosts ? round2(contractValue - total) : null;
  return {
    price: round2(job.quotedValue),
    approvedVariations,
    contractValue,
    received,
    outstanding: Math.max(0, round2(contractValue - received)),
    paidPercent: contractValue > 0 ? Math.min(100, Math.round((received / contractValue) * 100)) : 0,
    costs: { labour, materials, subcontractors, other, bills, total },
    missing: [...missing],
    profit,
    margin: profit !== null && contractValue > 0 ? Math.round((profit / contractValue) * 1000) / 10 : null,
    basis: !hasCosts ? "none" : job.status === "completed" ? "actual" : "estimated",
    priceRecorded: job.quotedValue > 0,
  };
}

/**
 * The one project value every screen shows (Live Projects, project page, Money, customer profile, Ask Bob):
 * agreed price + approved extras. null when nothing has been priced, so screens say "Not recorded".
 */
export function projectValue(f: Pick<JobFinancials, "contractValue">): number | null {
  return f.contractValue > 0 ? f.contractValue : null;
}

/** How a project value reads on screen: the amount, or "Not recorded" — never a misleading £0. */
export function valueLabel(v: number | null): string {
  return v === null ? "Not recorded" : gbp(v);
}

/** Total value of live work and how many of those projects have no value recorded. */
export function liveWorkValue(jobs: Pick<Job, "id" | "quotedValue" | "status">[], data: FinancialData) {
  let total = 0;
  let unpriced = 0;
  for (const j of jobs) {
    const v = projectValue(jobFinancials(j, data));
    if (v === null) unpriced++;
    else total += v;
  }
  return { total: round2(total), unpriced };
}
