"use client";

/**
 * Commercial & extras (Admin only — finance.read; the server strips these records for everyone else).
 *
 * One hierarchy: the contract position → extras → invoices and payments → costs. Every figure comes from
 * commercialPosition (src/lib/job-financials.ts), the same calculation the Overview, Money, project lists and
 * Ask Bob use. Outstanding invoices and the remaining contract balance are shown as two different things.
 * A missing original value is "Not recorded", the total "Not confirmed" — never £0, never just the extras —
 * with one action to record it.
 */
import * as React from "react";
import Link from "next/link";
import { Check, Hammer, Plus, PoundSterling, ReceiptText } from "lucide-react";
import type { Invoice, Job } from "@/lib/types";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { EXPENSE_CATEGORY_LABEL, PAYMENT_METHOD_LABEL, PAYMENT_TYPE_LABEL, invoiceBalance, invoiceStatusLabel, isInvoiceOverdue, jobDeposit, paymentsForJob } from "@/lib/derive";
import { commercialPosition, type CommercialPosition } from "@/lib/job-financials";
import { cn, formatDateKey, gbp } from "@/lib/utils";
import { Dialog, DialogContent } from "@/components/ui/sheet";
import { Field, Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { ExtrasPanel } from "./variations";
import { BTN_DARK, BTN_QUIET, CARD, Empty, GoLink, Line, SectionHead } from "./project-ui";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Figure sizes step down with the longest amount and the card's own width. */
const SIZE = ["text-[22px] @[24rem]:text-[28px]", "text-[20px] @[28rem]:text-[28px]", "text-[17px] @[26rem]:text-[22px] @[34rem]:text-[28px]"];

function Figure({ label, value, size, tone, testId, note }: { label: React.ReactNode; value: React.ReactNode; size: string; tone?: "paid" | "muted"; testId?: string; note?: React.ReactNode }) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-subtle">{label}</div>
      <div className={cn("mt-1 truncate font-semibold leading-tight tracking-[-0.025em] tabular-nums", size, tone === "paid" ? "text-paid" : tone === "muted" ? "text-[17px] font-medium tracking-normal text-warn-fg" : "text-heading")}>{value}</div>
      {note ? <div className="mt-1 text-[12px] text-subtle">{note}</div> : null}
    </div>
  );
}

const vatNote = (c: CommercialPosition) => (c.vat === "inc_vat" ? `Inc. VAT at ${c.vatRate}%` : c.vat === "no_vat" ? "No VAT" : "VAT not set up");

/* --------------------------------- Contract -------------------------------- */

function ContractPanel({ job: j, c, onRecordValue }: { job: Job; c: CommercialPosition; onRecordValue?: () => void }) {
  const longest = Math.max(...[c.contract, c.received, c.remaining].map((v) => (v === null ? 0 : gbp(v).length)));
  const size = SIZE[longest <= 8 ? 0 : longest <= 10 ? 1 : 2];
  const pct = c.paidPercent ?? 0;
  return (
    <section className={CARD} aria-label="Contract" data-testid="contract-panel">
      <SectionHead title="Contract" meta={<span data-testid="vat-basis">{vatNote(c)}</span>} action={!c.contractConfirmed && onRecordValue ? <button type="button" className={BTN_DARK} onClick={onRecordValue} data-testid="record-value"><Plus className="size-3.5" aria-hidden /> Record original value</button> : null} />
      <div className="@container">
        <div className="grid grid-cols-3 gap-3 @[24rem]:gap-5">
          <Figure size={size} label="Contract value" testId="contract" tone={c.contract === null ? "muted" : undefined} value={c.contract === null ? "Not confirmed" : gbp(c.contract)} />
          <Figure size={size} label={<><span aria-hidden className="size-1.5 rounded-full bg-paid" />Received</>} testId="received" tone={c.paymentsCount ? "paid" : undefined} value={c.paymentsCount ? gbp(c.received) : <span className="text-subtle">£0</span>} />
          {c.paidInFull ? (
            <Figure size={size} label="Remaining balance" testId="paid-in-full" value={<span className="inline-flex items-center gap-1 text-paid"><Check className="size-[0.85em]" aria-hidden />£0</span>} />
          ) : (
            <Figure size={size} label="Remaining balance" testId="remaining" tone={c.remaining === null ? "muted" : undefined} value={c.remaining === null ? "Can't be calculated" : gbp(c.remaining)} />
          )}
        </div>
      </div>
      {c.contract ? (
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-3" role="img" aria-label={`${gbp(c.received)} of ${gbp(c.contract)} received`}>
          <div className="h-full rounded-full bg-paid transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${pct}%` }} />
        </div>
      ) : null}

      <dl className="mt-4 grid gap-x-8 border-t border-line pt-2.5 sm:grid-cols-2" data-testid="contract-breakdown">
        <div>
          <Line label="Original agreed value" testId="original-value" value={c.agreed === null ? <span className="font-medium text-warn-fg">Not recorded</span> : gbp(c.agreed)} />
          <Line label={c.extrasCount ? `Approved extras (${c.extrasCount})` : "Approved extras"} value={c.extras ? `+ ${gbp(c.extras)}` : "None"} />
          <Line label="Total contract value" strong value={c.contract === null ? <span className="font-medium text-warn-fg">Not confirmed</span> : gbp(c.contract)} />
          {c.contractVat !== null && c.contractNet !== null ? <Line muted label="Of which VAT" value={`${gbp(c.contractVat)} · ${gbp(c.contractNet)} ex VAT`} /> : null}
        </div>
        <div>
          <Line label="Deposits received" value={gbp(c.deposits)} />
          <Line label="Stage and final payments" value={gbp(c.staged)} />
          <Line label="Invoiced" value={c.invoicesCount ? `${gbp(c.invoiced)} · ${plural(c.invoicesCount, "invoice")}` : "Nothing yet"} />
          <Line label="Not yet invoiced" value={c.uninvoiced === null ? <span className="text-subtle">Can&apos;t be calculated</span> : gbp(c.uninvoiced)} />
        </div>
      </dl>

      {!c.contractConfirmed || c.pending.count || c.overpaid || c.vat === "not_set_up" ? (
        <div className="mt-3 flex flex-col gap-1.5 border-t border-line pt-3 text-[13px] leading-snug text-muted-foreground">
          {!c.contractConfirmed ? (
            <p data-testid="value-missing">
              <span className="font-medium text-heading">The original contract value isn&apos;t recorded.</span>{" "}
              {c.extras ? `Approved extras of ${gbp(c.extras)} are recorded, but they aren't the whole contract, so the total and remaining balance can't be confirmed.` : "Record it to see the total and the remaining balance."}
            </p>
          ) : null}
          {c.pending.count ? (
            <p>
              <span className="font-medium text-heading">{plural(c.pending.count, "extra")} awaiting approval</span> · {gbp(c.pending.amount)}, not included
            </p>
          ) : null}
          {c.overpaid ? <p className="font-medium text-warn-fg">{gbp(c.overpaid)} more received than the contract value</p> : null}
          {c.vat === "not_set_up" ? <p className="text-subtle">VAT isn&apos;t set up in Settings, so figures are as entered.</p> : null}
        </div>
      ) : null}
      {j.depositRequired > 0 ? <DepositLine job={j} /> : null}
    </section>
  );
}

function DepositLine({ job: j }: { job: Job }) {
  const { data } = useStore();
  const d = jobDeposit(j, data.payments);
  return (
    <p className="mt-3 flex items-center gap-2 border-t border-line pt-3 text-[13px] text-muted-foreground" data-testid="deposit-line">
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", d.depositOutstanding === 0 ? "bg-paid" : d.depositOverdue ? "bg-status-red" : "bg-copper-500")} />
      {d.depositOutstanding === 0
        ? `Deposit of ${gbp(j.depositRequired)} received`
        : `${gbp(d.depositOutstanding)} of the ${gbp(j.depositRequired)} deposit ${d.depositOverdue ? "is overdue" : j.depositDueDate ? `due ${formatDateKey(j.depositDueDate)}` : "still to come"}`}
    </p>
  );
}

/** Record a missing original contract value (Admin: jobs.write + finance.read; audited on the server). */
function RecordValueDialog({ job: j, onClose }: { job: Job; onClose: () => void }) {
  const { actions, org, data } = useStore();
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const fin = org.finance;
  const basis = fin.vatRegistered === false ? "No VAT applies." : fin.vatRegistered && fin.vatRate ? (fin.pricesAre === "inclusive" ? `Enter it including VAT (${fin.vatRate}%), as your prices are quoted.` : `Enter it excluding VAT — Bob adds VAT at ${fin.vatRate}%, as your prices are quoted.`) : "VAT isn't set up in Settings, so it's taken as entered.";
  const amount = Number(value.replace(/[£,\s]/g, ""));
  const preview = Number.isFinite(amount) && amount > 0 ? commercialPosition({ ...j, quotedValue: amount }, { ...data, finance: fin }) : null;
  const save = async () => {
    if (!preview) return setError("Enter the original agreed value");
    setBusy(true);
    const r = await actions.updateJob(j.id, { quotedValue: amount });
    setBusy(false);
    if (!r.ok) return setError(Object.values(r.errors)[0] ?? "Couldn't save");
    toast("Original contract value recorded", "success");
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Record the original contract value">
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <p className="text-[14px] text-muted-foreground">The price agreed for {j.title.toLowerCase()} before any extras. {basis}</p>
          <Field label="Original agreed value (£)" htmlFor="rv-amount" error={error ?? undefined}>
            <Input id="rv-amount" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus placeholder="e.g. 12,500" />
          </Field>
          {preview ? (
            <dl className="rounded-lg bg-surface-2 px-3.5 py-2 ring-1 ring-inset ring-line">
              <Line label="Original agreed value" value={gbp(preview.agreed ?? 0)} />
              <Line label="Approved extras" value={`+ ${gbp(preview.extras)}`} />
              <Line label="Total contract value" strong value={gbp(preview.contract ?? 0)} />
              <Line label="Remaining balance" value={gbp(preview.remaining ?? 0)} />
            </dl>
          ) : null}
          <p className="text-[12.5px] text-subtle">Invoices and payments already recorded aren&apos;t changed. The change is kept in the activity log.</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save value"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------- Invoices & payments --------------------------- */

const INVOICE_DOT: Record<Invoice["status"], string> = { draft: "bg-line-strong", sent: "bg-copper-500", paid: "bg-paid", void: "bg-line-strong" };

function InvoicesPayments({ job: j, c }: { job: Job; c: CommercialPosition }) {
  const { data, can } = useStore();
  const ui = useUI();
  const invoices = data.invoices.filter((i) => i.jobId === j.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const payments = paymentsForJob(data.payments, j.id);
  const mayPay = can("payments.record") && j.status !== "quoted" && j.status !== "lost" && (c.remaining === null || c.remaining > 0);
  return (
    <section className={CARD} aria-label="Invoices and payments" data-testid="invoices-payments">
      <SectionHead
        title="Invoices & payments"
        action={
          <div className="flex items-center gap-1.5">
            {can("invoices.draft") ? (
              <button type="button" className={BTN_QUIET} onClick={() => ui.openForm({ form: "invoice", customerId: j.customerId, jobId: j.id })}>
                <ReceiptText className="size-3.5" aria-hidden /> <span className="hidden sm:inline">Invoice draft</span><span className="sm:hidden">Invoice</span>
              </button>
            ) : null}
            {mayPay ? (
              <button type="button" className={BTN_DARK} onClick={() => ui.openForm({ form: "payment", jobId: j.id })}>
                <PoundSterling className="size-3.5" aria-hidden /> <span className="hidden sm:inline">Record payment</span><span className="sm:hidden">Payment</span>
              </button>
            ) : null}
          </div>
        }
      />
      <h3 className="text-[12px] font-medium text-subtle">Invoices</h3>
      {invoices.length ? (
        <ul className="mt-1 divide-y divide-line" data-testid="invoice-rows">
          {invoices.map((i) => {
            const unpaid = i.status === "sent" ? invoiceBalance(i) : 0;
            return (
              <li key={i.id}>
                <Link href={`/invoices?open=${i.id}`} className="-mx-2 flex min-h-11 items-center gap-3 rounded-md px-2 py-2 transition-colors duration-150 hover:bg-surface-2 motion-reduce:transition-none">
                  <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", isInvoiceOverdue(i) ? "bg-status-red" : INVOICE_DOT[i.status])} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-heading">{i.number ?? i.draftRef}</span>
                    <span className="block truncate text-[12.5px] text-muted-foreground">
                      {invoiceStatusLabel(i)}
                      {i.dueDate && i.status === "sent" ? ` · due ${formatDateKey(i.dueDate)}` : ""}
                      {unpaid ? ` · ${gbp(unpaid)} unpaid` : ""}
                    </span>
                  </span>
                  <span className={cn("shrink-0 text-[14px] font-semibold tabular-nums", i.status === "void" ? "text-subtle line-through" : "text-heading")}>{gbp(i.total)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-2 text-[13.5px] text-muted-foreground">No invoices yet</p>
      )}
      {c.invoicesOutstandingCount ? (
        <p className="mt-1 text-[12.5px] text-muted-foreground" data-testid="invoices-outstanding">
          <span className="font-medium text-heading">{gbp(c.invoicesOutstanding)} outstanding on {plural(c.invoicesOutstandingCount, "invoice")}</span> — billed and not yet paid, separate from the remaining contract balance.
        </p>
      ) : null}

      <h3 className="mt-4 border-t border-line pt-3 text-[12px] font-medium text-subtle">Payments received</h3>
      {payments.length ? (
        <ul className="mt-1 divide-y divide-line" data-testid="payment-rows">
          {payments.map((p) => (
            <li key={p.id} className="flex min-h-11 items-center gap-3 py-2">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-paid" />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium text-heading">{PAYMENT_TYPE_LABEL[p.type]}</span>
                <span className="block truncate text-[12.5px] text-muted-foreground">
                  {formatDateKey(p.receivedAt)} · {PAYMENT_METHOD_LABEL[p.method]}
                  {p.reference ? ` · ${p.reference}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-[14px] font-semibold tabular-nums text-paid">{gbp(p.amount)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-2 text-[13.5px] text-muted-foreground">No payments yet</p>
      )}
    </section>
  );
}

/* ----------------------------------- Costs ---------------------------------- */

function CostsPanel({ job: j, c }: { job: Job; c: CommercialPosition }) {
  const { data, can } = useStore();
  const ui = useUI();
  const expenses = data.expenses.filter((e) => e.jobId === j.id).sort((a, b) => b.incurredOn.localeCompare(a.incurredOn));
  const rows: [string, number, boolean][] = [
    ["Labour", c.costs.labour, c.missingCosts.includes("labour")],
    ["Materials", c.costs.materials, c.missingCosts.includes("materials") && !c.costs.bills],
    ["Supplier bills", c.costs.bills, false],
    ["Subcontractors", c.costs.subcontractors, c.missingCosts.includes("subcontractors")],
    ["Other", c.costs.other, false],
  ];
  const after = c.contractNet !== null && c.costs.total > 0 ? c.contractNet - c.costs.total : null;
  return (
    <section className={CARD} aria-label="Costs" data-testid="costs-panel">
      <SectionHead
        title="Costs to date"
        meta={c.costs.total ? gbp(c.costs.total) : null}
        action={can("expenses.write") ? <button type="button" className={BTN_QUIET} onClick={() => ui.openForm({ form: "expense", jobId: j.id })}><Hammer className="size-3.5" aria-hidden /> Add cost</button> : null}
      />
      {c.costs.total ? (
        <>
          <dl className="-mt-1">
            {rows.filter(([, v, gap]) => v || gap).map(([label, v, gap]) => (
              <Line key={label} label={label} value={gap ? <span className="text-[13px] text-subtle">Not recorded</span> : gbp(v)} />
            ))}
          </dl>
          {after !== null ? (
            <p className="mt-2 border-t border-line pt-3 text-[13px] text-muted-foreground" data-testid="after-costs">
              <span className="font-semibold text-heading tabular-nums">{gbp(after)}</span> {j.status === "completed" ? (c.missingCosts.length ? "provisional gross profit" : "gross profit") : "contract value left after costs"} <span className="text-subtle">(ex VAT{c.missingCosts.length ? `; no ${c.missingCosts.map((m) => (m === "subcontractors" ? "subcontractor" : m)).join(" or ")} costs recorded` : ""})</span>
            </p>
          ) : null}
          {expenses.length ? <p className="mt-2 text-[12.5px] text-subtle">{plural(expenses.length, "cost")} recorded · latest {formatDateKey(expenses[0].incurredOn)}, {EXPENSE_CATEGORY_LABEL[expenses[0].category].toLowerCase()}</p> : null}
        </>
      ) : (
        <Empty>No costs recorded yet</Empty>
      )}
      <div className="mt-3 border-t border-line pt-2">
        <GoLink onClick={() => (window.location.href = `/invoices?project=${encodeURIComponent(j.id)}`)}>Project finances in Money</GoLink>
      </div>
    </section>
  );
}

/* ----------------------------------- Layout --------------------------------- */

export function ProjectCommercial({ job: j, startAdding }: { job: Job; startAdding?: number }) {
  const { data, org, can } = useStore();
  const [recording, setRecording] = React.useState(false);
  const c = commercialPosition(j, { ...data, finance: org.finance });
  const mayRecord = can("jobs.write") && can("finance.read");
  return (
    <div className="flex flex-col gap-3 sm:gap-4 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
      <div className="flex min-w-0 flex-col gap-3 sm:gap-4">
        <ContractPanel job={j} c={c} onRecordValue={mayRecord ? () => setRecording(true) : undefined} />
        <ExtrasPanel job={j} startAdding={startAdding} />
      </div>
      <div className="flex min-w-0 flex-col gap-3 sm:gap-4">
        <InvoicesPayments job={j} c={c} />
        <CostsPanel job={j} c={c} />
      </div>
      {recording ? <RecordValueDialog job={j} onClose={() => setRecording(false)} /> : null}
    </div>
  );
}
