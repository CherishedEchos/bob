"use client";

/**
 * Commercial overview → one compact row: money received over a chosen period (chart) and
 * "At a glance" — the same figures the Invoices and Bills & costs tabs show, each linking there.
 */
import * as React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { invoiceBalance, isInvoiceOutstanding, isInvoiceOverdue, jobsAwaitingDeposit } from "@/lib/derive";
import { cn, gbp, todayKey } from "@/lib/utils";

type Period = "7" | "30" | "month" | "90" | "6m";
type Bucket = { key: string; label: string; from: string; to: string; total: number };

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return dayKey(d);
};

/** Buckets for a period ending today: days for a week or this month, weeks for 30/90 days, months for 6 months. Pure. */
export function receivedBuckets(payments: { amount: number; receivedAt: string }[], period: Period, today = todayKey()): Bucket[] {
  const sum = (from: string, to: string) => payments.filter((p) => p.receivedAt.slice(0, 10) >= from && p.receivedAt.slice(0, 10) <= to).reduce((s, p) => s + p.amount, 0);
  const short = (k: string) => new Date(`${k}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  if (period === "6m") {
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - (5 - i));
      const from = dayKey(d);
      const end = new Date(d);
      end.setUTCMonth(end.getUTCMonth() + 1);
      end.setUTCDate(0);
      const to = dayKey(end) > today ? today : dayKey(end);
      return { key: from, label: d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }), from, to, total: sum(from, to) };
    });
  }
  if (period === "7" || period === "month") {
    const start = period === "7" ? addDays(today, -6) : `${today.slice(0, 8)}01`;
    const out: Bucket[] = [];
    for (let k = start; k <= today; k = addDays(k, 1)) out.push({ key: k, label: period === "7" ? new Date(`${k}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }) : String(Number(k.slice(8))), from: k, to: k, total: sum(k, k) });
    return out;
  }
  const days = period === "30" ? 30 : 90;
  const start = addDays(today, -(days - 1));
  const out: Bucket[] = [];
  for (let from = start; from <= today; from = addDays(from, 7)) {
    const to = addDays(from, 6) > today ? today : addDays(from, 6);
    out.push({ key: from, label: short(from), from, to, total: sum(from, to) });
  }
  return out;
}

const PERIODS: { value: Period; label: string }[] = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "month", label: "This month" },
  { value: "90", label: "90 days" },
  { value: "6m", label: "6 months" },
];

export function ReceivedAndGlance() {
  const { data } = useStore();
  const [period, setPeriod] = React.useState<Period>("6m");
  const buckets = receivedBuckets(data.payments, period);
  const max = Math.max(1, ...buckets.map((b) => b.total));
  const total = buckets.reduce((s, b) => s + b.total, 0);
  const many = buckets.length > 14;

  const owed = data.invoices.filter(isInvoiceOutstanding).reduce((s, i) => s + invoiceBalance(i), 0);
  const overdue = data.invoices.filter(isInvoiceOverdue).reduce((s, i) => s + invoiceBalance(i), 0);
  const drafts = data.invoices.filter((i) => i.status === "draft");
  const deposits = jobsAwaitingDeposit(data);
  const dueBills = data.bills.filter((b) => b.status === "due");
  const lines: { label: string; value: number; href: string; tone?: string }[] = [
    { label: "Owed on sent invoices", value: owed, href: "/invoices?filter=outstanding" },
    { label: "Overdue (part of that)", value: overdue, href: "/invoices?filter=overdue", tone: overdue ? "text-danger-fg" : undefined },
    { label: `Drafts not sent yet (${drafts.length})`, value: drafts.reduce((s, i) => s + i.total, 0), href: "/invoices?filter=draft" },
    { label: `Deposits due (${deposits.length})`, value: deposits.reduce((s, d) => s + d.finance.depositOutstanding, 0), href: "/invoices?view=deposits#deposits" },
    { label: `Bills to pay (${dueBills.length})`, value: dueBills.reduce((s, b) => s + b.amount, 0), href: "/invoices?view=bills" },
  ];

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <section className="panel px-4 py-3.5 sm:px-5" aria-label="Money received">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[13.5px] font-medium text-subtle">Money received</h2>
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-semibold tabular text-heading" data-testid="received-total">{gbp(total)}</span>
            <label>
              <span className="sr-only">Received period</span>
              <select value={period} onChange={(e) => setPeriod(e.target.value as Period)} aria-label="Received period" className="h-11 rounded-md bg-card px-1.5 lg:h-7 text-[13.5px] font-medium text-foreground ring-1 ring-line-strong outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className={cn("mt-3 flex h-[84px] items-end", many ? "gap-[2px]" : "gap-2")}>
          {buckets.map((b, i) => (
            <div key={b.key} className="flex min-w-0 flex-1 flex-col items-center gap-1.5" title={`${b.label}: ${gbp(b.total)}`}>
              <div className="flex h-[64px] w-full items-end">
                <div className={cn("w-full rounded-[4px]", i === buckets.length - 1 ? "bg-copper-500" : "bg-[#e7e4de]")} style={{ height: `${Math.max(4, (b.total / max) * 100)}%` }} />
              </div>
              <span className={cn("truncate text-[11.5px] text-subtle", many && i % 5 !== 0 && i !== buckets.length - 1 && "invisible")}>{b.label}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="panel px-4 py-2.5 sm:px-5" aria-label="At a glance">
        <h2 className="pb-1 pt-1 text-[13.5px] font-medium text-subtle">At a glance</h2>
        <ul className="divide-y divide-line">
          {lines.map((l) => (
            <li key={l.label}>
              <Link href={l.href} className="flex min-h-11 items-center justify-between gap-3 py-1.5 text-[14.5px] hover:text-heading lg:min-h-0">
                <span className="min-w-0 truncate">{l.label}</span>
                <span className={cn("flex shrink-0 items-center gap-1 tabular font-medium", l.tone)}>
                  {gbp(l.value)}
                  <ChevronRight className="size-4 text-subtle" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
