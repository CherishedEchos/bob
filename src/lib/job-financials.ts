/**
 * The one commercial calculation in Bob. Every screen and answer that shows a project's money — the project
 * Overview, Commercial & extras, Money, project lists, customer profiles, invoicing, payment checks and Ask Bob —
 * reads it from here, so the figures always agree.
 *
 * Customer-facing figures (contract value, extras, received, remaining, invoiced) are VAT-inclusive when the
 * business is VAT registered, because payments and invoice totals are what the customer actually pays:
 *
 *  - Original agreed value: the project price as entered, put onto a VAT-inclusive footing using the workspace's
 *    basis (Settings → "prices are": + VAT or incl. VAT).
 *  - Approved extras: each extra keeps its OWN stored VAT treatment (+ VAT, incl. VAT or no VAT), so a no-VAT extra
 *    is never grossed up and an incl.-VAT extra is never double-counted.
 *  - Pending (proposed) extras are never in the contract value; they're reported separately.
 *  - Contract value = original agreed value + approved extras — ONLY when the original value is recorded. With no
 *    original value it is "Not confirmed" (null): approved extras alone are never presented as the whole contract.
 *  - Remaining contract balance = contract value − received (null when the contract value isn't confirmed).
 *  - Outstanding invoices = unpaid balances on sent invoices. A different thing from the remaining balance.
 *  - Costs to date are recorded costs (expenses + supplier bills) as entered; profit is measured against the
 *    ex-VAT contract value, since VAT isn't the business's income.
 *
 * Not VAT registered (or 0%): figures as entered, labelled "No VAT".
 * VAT unconfirmed — "VAT registered?" is Not set, or registered without a rate or without saying whether prices
 * are plus VAT or including VAT: nothing is assumed either way. Amounts are shown exactly as entered, VAT is never
 * added, and figures that depend on the contract's VAT treatment (contract value, remaining balance, not yet
 * invoiced, extras) are marked "VAT unconfirmed". Payments received and invoice totals are confirmed amounts as
 * recorded. Each extra's own recorded VAT treatment is kept and shown beside it.
 * Missing information is never treated as zero. Stored invoice and payment amounts are never altered.
 * Internal only: never used for anything a customer sees. Finance permission is enforced by the callers.
 */
import type { Bill, Expense, Invoice, Job, OrgConfig as Org, Payment, Variation } from "@/lib/types";
import { gbp } from "@/lib/utils";

const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = <T,>(xs: T[], f: (x: T) => number) => r2(xs.reduce((s, x) => s + f(x), 0));

export type FinancialData = { variations: Variation[]; payments: Payment[]; expenses: Expense[]; bills: Bill[]; invoices?: Invoice[]; finance?: Org["finance"] };

/* ----------------------------------- VAT ----------------------------------- */

/**
 * VAT is applied only when the workspace has confirmed all three: it's registered, the rate, and whether its prices
 * are plus VAT or including VAT. Anything less is "unconfirmed" and amounts are taken exactly as entered.
 */
const vatRate = (finance?: Org["finance"]) => (finance?.vatRegistered && finance.vatRate && finance.pricesAre ? finance.vatRate : 0);

/** How a workspace's figures stand on VAT: included, not applicable, or not confirmed (nothing assumed). */
export function vatBasis(finance?: Org["finance"]): VatBasis {
  if (vatRate(finance) > 0) return "inc_vat";
  if (finance?.vatRegistered === false || (finance?.vatRegistered && finance.vatRate === 0)) return "no_vat";
  return "unconfirmed";
}

/**
 * An extra on the same basis as project prices (Settings → "prices are"), so an extra entered "incl. VAT" on a
 * business quoting "+ VAT" doesn't inflate an ex-VAT total. Without VAT set up, amounts are taken as entered.
 */
export function extraOnBasis(v: Pick<Variation, "amount" | "amountsAre">, finance?: Org["finance"]): number {
  const rate = vatRate(finance);
  if (!rate || v.amountsAre === "no_vat") return v.amount;
  const basis = finance!.pricesAre === "inclusive" ? "inclusive" : "exclusive";
  if (v.amountsAre === basis) return v.amount;
  return r2(basis === "exclusive" ? v.amount / (1 + rate / 100) : v.amount * (1 + rate / 100));
}

/** An extra as the customer pays it (VAT-inclusive where VAT applies), from its own stored treatment. */
export function extraGross(v: Pick<Variation, "amount" | "amountsAre">, finance?: Org["finance"]): number {
  const rate = vatRate(finance);
  if (!rate || v.amountsAre !== "exclusive") return r2(v.amount);
  return r2(v.amount * (1 + rate / 100));
}

/** An extra excluding VAT, from its own stored treatment. */
export function extraNet(v: Pick<Variation, "amount" | "amountsAre">, finance?: Org["finance"]): number {
  const rate = vatRate(finance);
  if (!rate || v.amountsAre !== "inclusive") return r2(v.amount);
  return r2(v.amount / (1 + rate / 100));
}

/** Approved extras that haven't been removed, on the workspace's price basis. */
export function approvedExtras(jobId: string, variations: Variation[], finance?: Org["finance"]): number {
  return sum(variations.filter((v) => v.jobId === jobId && v.status === "approved" && !v.deletedAt), (v) => extraOnBasis(v, finance));
}

/* ---------------------------- Commercial position --------------------------- */

export type VatBasis = "inc_vat" | "no_vat" | "unconfirmed";
export interface CommercialPosition {
  vat: VatBasis;
  /** "inc VAT", "No VAT" or "VAT unconfirmed": shown beside the figures. */
  vatLabel: string;
  vatRate: number | null;
  /** Original agreed value (customer-facing), or null when it was never recorded. */
  agreed: number | null;
  agreedNet: number | null;
  /** Approved extras (customer-facing) and excluding VAT. */
  extras: number;
  extrasNet: number;
  extrasCount: number;
  /** Original + approved extras; null ("Not confirmed") when the original value isn't recorded. */
  contract: number | null;
  contractNet: number | null;
  /** The VAT inside the contract value (null when the contract isn't confirmed or VAT doesn't apply). */
  contractVat: number | null;
  contractConfirmed: boolean;
  received: number;
  /** Of which deposits, and stage/final payments. */
  deposits: number;
  staged: number;
  paymentsCount: number;
  /** Contract value − received, never negative; null when the contract value isn't confirmed. */
  remaining: number | null;
  overpaid: number;
  paidInFull: boolean;
  /** Received as a share of the contract value; null when it can't be worked out. */
  paidPercent: number | null;
  pending: { count: number; amount: number };
  /** Sent and paid invoices (totals as issued). */
  invoiced: number;
  invoicesCount: number;
  /** Unpaid balances on sent invoices — not the same as the remaining contract balance. */
  invoicesOutstanding: number;
  invoicesOutstandingCount: number;
  draftInvoices: number;
  paymentsWithoutInvoice: number;
  /** Contract value not yet invoiced or paid; null when the contract value isn't confirmed. */
  uninvoiced: number | null;
  costs: { labour: number; materials: number; subcontractors: number; other: number; bills: number; total: number };
  /** Cost types with nothing recorded (shown so gaps are obvious, never read as £0). */
  missingCosts: ("labour" | "materials" | "subcontractors")[];
}

export function commercialPosition(job: Pick<Job, "id" | "quotedValue" | "status">, data: FinancialData): CommercialPosition {
  const fin = data.finance;
  const rate = vatRate(fin);
  const vat = vatBasis(fin);
  const inclusive = fin?.pricesAre === "inclusive";
  const priceRecorded = job.quotedValue > 0;
  const agreed = !priceRecorded ? null : rate && !inclusive ? r2(job.quotedValue * (1 + rate / 100)) : r2(job.quotedValue);
  const agreedNet = !priceRecorded ? null : rate && inclusive ? r2(job.quotedValue / (1 + rate / 100)) : r2(job.quotedValue);

  const mine = data.variations.filter((v) => v.jobId === job.id && !v.deletedAt);
  const approved = mine.filter((v) => v.status === "approved");
  const proposed = mine.filter((v) => v.status === "proposed");
  const extras = sum(approved, (v) => extraGross(v, fin));
  const extrasNet = sum(approved, (v) => extraNet(v, fin));
  const contract = agreed === null ? null : r2(agreed + extras);
  const contractNet = agreedNet === null ? null : r2(agreedNet + extrasNet);

  const pays = data.payments.filter((p) => p.jobId === job.id);
  const received = sum(pays, (p) => p.amount);
  const diff = contract === null ? null : r2(contract - received);

  const invoices = (data.invoices ?? []).filter((i) => i.jobId === job.id && i.status !== "void");
  const issued = invoices.filter((i) => i.status === "sent" || i.status === "paid");
  const open = invoices.filter((i) => i.status === "sent" && r2(i.total - i.amountPaid) > 0);
  const invoiced = sum(issued, (i) => i.total);
  const paymentsWithoutInvoice = sum(pays.filter((p) => !p.invoiceId), (p) => p.amount);

  const exp = data.expenses.filter((e) => e.jobId === job.id);
  const cost = (f: (e: Expense) => boolean) => sum(exp.filter(f), (e) => e.amount);
  const labour = cost((e) => e.category === "labour");
  const materials = cost((e) => e.category === "materials");
  const subcontractors = cost((e) => e.category === "subcontractor");
  const other = cost((e) => !["labour", "materials", "subcontractor"].includes(e.category));
  const bills = sum(data.bills.filter((b) => b.jobId === job.id), (b) => b.amount);

  return {
    vat,
    vatLabel: vat === "inc_vat" ? "inc VAT" : vat === "no_vat" ? "No VAT" : "VAT unconfirmed",
    vatRate: rate || null,
    agreed,
    agreedNet,
    extras,
    extrasNet,
    extrasCount: approved.length,
    contract,
    contractNet,
    contractVat: contract !== null && contractNet !== null && rate ? r2(contract - contractNet) : null,
    contractConfirmed: contract !== null,
    received,
    deposits: sum(pays.filter((p) => p.type === "deposit"), (p) => p.amount),
    staged: sum(pays.filter((p) => p.type !== "deposit"), (p) => p.amount),
    paymentsCount: pays.length,
    remaining: diff === null ? null : Math.max(0, diff),
    overpaid: diff !== null && diff < 0 ? -diff : 0,
    paidInFull: contract !== null && contract > 0 && diff !== null && diff <= 0,
    paidPercent: contract !== null && contract > 0 ? Math.min(100, Math.round((received / contract) * 100)) : null,
    pending: { count: proposed.length, amount: sum(proposed, (v) => extraGross(v, fin)) },
    invoiced,
    invoicesCount: issued.length,
    invoicesOutstanding: sum(open, (i) => i.total - i.amountPaid),
    invoicesOutstandingCount: open.length,
    draftInvoices: invoices.filter((i) => i.status === "draft").length,
    paymentsWithoutInvoice,
    uninvoiced: contract === null ? null : Math.max(0, r2(contract - invoiced - paymentsWithoutInvoice)),
    costs: { labour, materials, subcontractors, other, bills, total: r2(labour + materials + subcontractors + other + bills) },
    missingCosts: ([["labour", labour], ["materials", materials + bills], ["subcontractors", subcontractors]] as const).filter(([, v]) => v === 0).map(([k]) => k),
  };
}

/* --------------------------- Summary for lists etc. -------------------------- */

/**
 * A project's figures in the shape lists, Money and Ask Bob use — read from commercialPosition, never
 * calculated separately. Amounts are customer-facing (VAT-inclusive where VAT applies); profit is ex VAT.
 */
export interface JobFinancials {
  /** Original agreed value (0 when not recorded — check priceRecorded). */
  price: number;
  approvedVariations: number;
  /** Total contract value (0 when not confirmed — check priceRecorded / projectValue). */
  contractValue: number;
  contractNet: number | null;
  received: number;
  /** Remaining contract balance (0 when it can't be worked out — check outstandingKnown). */
  outstanding: number;
  outstandingKnown: boolean;
  paidPercent: number;
  costs: CommercialPosition["costs"];
  missing: CommercialPosition["missingCosts"];
  profit: number | null;
  margin: number | null;
  /** False when no original value has been entered: show "Not recorded", never £0. */
  priceRecorded: boolean;
  basis: "estimated" | "actual" | "none";
  position: CommercialPosition;
}

export function jobFinancials(job: Pick<Job, "id" | "quotedValue" | "status">, data: FinancialData): JobFinancials {
  const c = commercialPosition(job, data);
  const hasCosts = c.costs.total > 0;
  const profit = hasCosts && c.contractNet !== null ? r2(c.contractNet - c.costs.total) : null;
  return {
    price: c.agreed ?? 0,
    approvedVariations: c.extras,
    contractValue: c.contract ?? 0,
    contractNet: c.contractNet,
    received: c.received,
    outstanding: c.remaining ?? 0,
    outstandingKnown: c.remaining !== null,
    paidPercent: c.paidPercent ?? 0,
    costs: c.costs,
    missing: c.missingCosts,
    profit,
    margin: profit !== null && c.contractNet ? Math.round((profit / c.contractNet) * 1000) / 10 : null,
    basis: !hasCosts ? "none" : job.status === "completed" ? "actual" : "estimated",
    priceRecorded: c.contractConfirmed,
    position: c,
  };
}

/** The one project value every screen shows; null when it isn't confirmed, so screens say "Not recorded". */
export function projectValue(f: Pick<JobFinancials, "contractValue" | "priceRecorded">): number | null {
  return f.priceRecorded && f.contractValue > 0 ? f.contractValue : null;
}

/** How a project value reads on screen: the amount, or "Not recorded" — never a misleading £0. */
export function valueLabel(v: number | null): string {
  return v === null ? "Not confirmed" : gbp(v);
}

/** Total value of live work and how many of those projects have no confirmed value. */
export function liveWorkValue(jobs: Pick<Job, "id" | "quotedValue" | "status">[], data: FinancialData) {
  let total = 0;
  let unpriced = 0;
  for (const j of jobs) {
    const v = projectValue(jobFinancials(j, data));
    if (v === null) unpriced++;
    else total += v;
  }
  return { total: r2(total), unpriced };
}
