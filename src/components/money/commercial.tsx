"use client";

/**
 * Money → Commercial overview: one row per project with its agreed value,
 * recorded costs, invoices and payments; and a project's commercial profile
 * (/invoices?project=ID) — price, extras, costs, invoices, payments,
 * outstanding and activity. Internal only; Staff never see it (finance.read).
 *
 * Wording rule: "Actual gross profit" and margin only for completed projects.
 * Live projects show "remaining contract value after recorded costs". Missing
 * costs are shown as "Not recorded", never as £0.
 */
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { jobFinancials, projectValue, valueLabel, type JobFinancials } from "@/lib/job-financials";
import { JobStatusBadge } from "@/components/common/status";
import { JOB_STATUS_LABEL, invoiceStatusLabel } from "@/lib/derive";
import { cn, formatDateKey, gbp } from "@/lib/utils";
import { EmptyState, Tabs } from "@/components/common/bits";
import { Input } from "@/components/ui/input";
import { ProjectFinancePanel } from "@/components/jobs/job-sheet";
import { ExtrasPanel } from "@/components/jobs/variations";
import { ReceivedAndGlance } from "@/components/money/received-glance";
import type { Job } from "@/lib/types";
import { PoundSterling } from "lucide-react";

type Scope = "all" | "live" | "completed";

/** A one-line note on how amounts are quoted, from Settings. */
export function VatNote() {
  const { org } = useStore();
  const f = org.finance;
  const text =
    f.vatRegistered === false
      ? "Not VAT registered — amounts have no VAT."
      : f.vatRegistered && f.vatRate && f.pricesAre
        ? `Contract values, payments and invoices include VAT at ${f.vatRate ?? 0}% — each extra uses its own VAT treatment. Costs are as recorded; figures after costs are ex VAT.`
        : "VAT unconfirmed — Settings doesn't yet say whether you're VAT registered or how prices are quoted, so nothing is assumed: contract values and balances are as entered with no VAT added. Payments and invoices are as recorded; each extra shows its own VAT treatment.";
  return <p className="text-[13.5px] text-subtle">{text}</p>;
}

function useProjectRows() {
  const { data, org } = useStore();
  return React.useMemo(
    () =>
      data.jobs
        .filter((j) => !j.deletedAt && j.status !== "lost" && j.status !== "quoted")
        .map((j) => {
          const fin = jobFinancials(j, { ...data, finance: org.finance });
          // Read from the one commercial calculation, so Money agrees with the project page and Ask Bob.
          return { job: j, fin, invoiced: fin.position.invoiced, owed: fin.position.invoicesOutstanding };
        }),
    [data, org.finance],
  );
}

export function CommercialOverview() {
  const { org } = useStore();
  const rows = useProjectRows();
  const [scope, setScope] = React.useState<Scope>("live");
  const [q, setQ] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const isLive = (j: Job) => j.status !== "completed";
  const query = q.trim().toLowerCase();
  // Date range: projects that overlap it (start → finish/completion).
  const inRange = (j: Job) => {
    const s = j.startDate ?? j.createdAt.slice(0, 10);
    const e = j.completedOn ?? j.endDate ?? s;
    return (!from || e >= from) && (!to || s <= to);
  };
  const list = rows
    .filter((r) => (scope === "all" ? true : scope === "live" ? isLive(r.job) : !isLive(r.job)))
    .filter((r) => inRange(r.job))
    .filter((r) => !query || [r.job.title, r.job.customerName, r.job.location, r.job.siteAddress].some((s) => s?.toLowerCase().includes(query)))
    .sort((a, b) => (b.job.startDate ?? "").localeCompare(a.job.startDate ?? ""));
  const sum = (f: (r: (typeof rows)[number]) => number) => list.reduce((s, r) => s + f(r), 0);
  const noCosts = list.filter((r) => r.fin.costs.total === 0).length;
  const unpriced = list.filter((r) => projectValue(r.fin) === null).length;

  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Commercial summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label="Total contract value" value={gbp(sum((r) => r.fin.contractValue))} sub={`${org.finance.vatRegistered && org.finance.vatRate && org.finance.pricesAre ? "Inc. VAT · " : org.finance.vatRegistered === false ? "" : "VAT unconfirmed · "}original + approved extras${unpriced ? ` · ${unpriced} not confirmed` : ""}`} />
        <Figure label="Recorded costs" value={gbp(sum((r) => r.fin.costs.total))} sub={noCosts ? `${noCosts} project${noCosts === 1 ? "" : "s"} with no costs recorded` : "Costs and supplier bills"} />
        <Figure label="Outstanding invoices" value={gbp(sum((r) => r.owed))} sub="Sent and not yet paid" />
        <Figure label="Payments received" value={gbp(sum((r) => r.fin.received))} tone="good" sub="Against these projects" />
      </section>
      <ReceivedAndGlance />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <Tabs
          label="Projects to show"
          variant="segmented"
          className="self-start"
          value={scope}
          onChange={setScope}
          options={[
            { value: "live", label: "Live", count: rows.filter((r) => isLive(r.job)).length },
            { value: "completed", label: "Completed", count: rows.filter((r) => !isLive(r.job)).length },
            { value: "all", label: "All" },
          ]}
        />
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[13px] text-subtle">
            From
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" className="mt-0.5 w-[150px]" />
          </label>
          <label className="text-[13px] text-subtle">
            To
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" className="mt-0.5 w-[150px]" />
          </label>
          <div className="relative w-full sm:w-64">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search project or customer" aria-label="Search projects" className="h-10 pl-9" />
          </div>
        </div>
      </div>

      {list.length ? (
        <div className="panel overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,2fr)_148px_130px_120px_115px_100px_96px_minmax(0,1.2fr)] gap-3 border-b border-line px-5 py-2.5 text-[12.5px] font-medium text-subtle lg:grid">
            <span>Project</span>
            <span>Status</span>
            <span className="text-right">Total agreed value</span>
            <span className="text-right">Recorded costs</span>
            <span className="text-right">Amount invoiced</span>
            <span className="text-right">Received</span>
            <span className="text-right">Owed</span>
            <span className="text-right">Position</span>
          </div>
          <ul aria-label="Project commercial table" className="divide-y divide-line">
            {list.map(({ job, fin, owed, invoiced }) => (
              <li key={job.id}>
                <Link
                  href={`/invoices?project=${encodeURIComponent(job.id)}`}
                  aria-label={`Open commercial profile: ${job.title}`}
                  className="grid grid-cols-2 gap-x-3 gap-y-1 px-5 py-3 hover:bg-surface-2 lg:grid-cols-[minmax(0,2fr)_148px_130px_120px_115px_100px_96px_minmax(0,1.2fr)] lg:items-center"
                >
                  <span className="col-span-2 min-w-0 lg:col-span-1">
                    <span className="block truncate text-[15px] font-medium text-heading">{job.title}</span>
                    <span className="block truncate text-[13.5px] text-subtle">{job.customerName}</span>
                  </span>
                  <JobStatusBadge status={job.status} />
                  <Cell
                    label="Total agreed value"
                    value={
                      projectValue(fin) === null ? (
                        <span className="text-warn-fg">Not recorded</span>
                      ) : (
                        <>
                          {valueLabel(projectValue(fin))}
                          {fin.approvedVariations ? (
                            <span className="block text-[12.5px] text-subtle">{fin.priceRecorded ? `${gbp(fin.price)} base + ${gbp(fin.approvedVariations)} extras` : `base price not recorded + ${gbp(fin.approvedVariations)} extras`}</span>
                          ) : null}
                        </>
                      )
                    }
                  />
                  <Cell label="Recorded costs" value={fin.costs.total ? gbp(fin.costs.total) : <span className="text-warn-fg">Not recorded</span>} />
                  <Cell label="Amount invoiced" value={invoiced ? gbp(invoiced) : "—"} />
                  <Cell label="Received" value={gbp(fin.received)} />
                  <Cell label="Owed" value={owed ? gbp(owed) : "—"} />
                  <span className="col-span-2 text-[14px] lg:col-span-1 lg:text-right">
                    <Position job={job} fin={fin} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <EmptyState icon={PoundSterling} title="No projects" body={query || from || to ? "Nothing matches these filters." : "Projects appear here once they're won."} />
      )}
      <VatNote />
    </div>
  );
}

/** The agreed wording: actual gross profit only for completed projects. */
function Position({ job, fin }: { job: Job; fin: JobFinancials }) {
  if (projectValue(fin) === null) return <span className="text-subtle">No value recorded</span>;
  if (fin.costs.total === 0) return <span className="text-subtle">No costs recorded</span>;
  if (job.status === "completed")
    return (
      <span className={cn(fin.profit! < 0 && "text-danger-fg")}>
        <span className="lg:hidden text-subtle">{fin.missing.length ? "Provisional gross profit " : "Actual gross profit "}</span>
        {gbp(fin.profit!)} · {fin.margin}% margin{fin.missing.length ? " · provisional, costs incomplete" : ""}
      </span>
    );
  if (fin.contractNet === null) return <span className="text-subtle">No value recorded</span>;
  const left = fin.contractNet - fin.costs.total;
  return (
    <span className={cn(left < 0 && "text-danger-fg")}>
      {gbp(left)} <span className="text-subtle">left after recorded costs (ex VAT)</span>
    </span>
  );
}

function Cell({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <span className="tabular text-[14px] lg:text-right">
      <span className="text-subtle lg:hidden">{label}: </span>
      {value}
    </span>
  );
}

function Figure({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" }) {
  return (
    <div className="panel px-4 py-3.5 sm:px-5">
      <div className="text-[13.5px] font-medium text-subtle">{label}</div>
      <div className={cn("t-figure-sm mt-1 tabular", tone === "good" && "text-good-fg")}>{value}</div>
      {sub ? <div className="mt-0.5 text-[13px] text-subtle">{sub}</div> : null}
    </div>
  );
}

/** /invoices?project=ID — one project's full commercial picture. */
export function ProjectCommercialProfile({ jobId, openExtras }: { jobId: string; openExtras?: boolean }) {
  const { data } = useStore();
  const job = data.jobs.find((j) => j.id === jobId);
  const [extras, setExtras] = React.useState(!!openExtras);
  if (!job) return <EmptyState icon={PoundSterling} title="Project not found" body={<Link className="underline" href="/invoices">Back to Money</Link>} />;
  const activity = [
    ...data.payments.filter((p) => p.jobId === job.id).map((p) => ({ at: p.receivedAt, text: `Payment received ${gbp(p.amount)}` })),
    ...data.invoices.filter((i) => i.jobId === job.id).map((i) => ({ at: (i.sentAt ?? i.issueDate ?? i.createdAt).slice(0, 10), text: `Invoice ${i.number ?? i.draftRef} ${invoiceStatusLabel(i).toLowerCase()} · ${gbp(i.total)}` })),
    ...data.expenses.filter((e) => e.jobId === job.id).map((e) => ({ at: e.incurredOn, text: `Cost recorded: ${e.description} ${gbp(e.amount)}` })),
    ...data.bills.filter((b) => b.jobId === job.id).map((b) => ({ at: b.createdAt.slice(0, 10), text: `Supplier bill: ${b.supplier} ${gbp(b.amount)}` })),
    ...data.variations.filter((v) => v.jobId === job.id && !v.deletedAt).map((v) => ({ at: (v.decidedAt ?? v.approvedAt ?? v.createdAt).slice(0, 10), text: `Extra ${v.status}: ${v.description} ${gbp(v.amount)}` })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 15);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/invoices" className="inline-flex items-center gap-1.5 text-[14px] text-subtle hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden /> Commercial overview
          </Link>
          <h1 className="t-page mt-1 truncate">{job.title}</h1>
          <p className="t-meta mt-0.5">
            {job.customerName} · {JOB_STATUS_LABEL[job.status]}
          </p>
        </div>
        <Link href={`/jobs/${encodeURIComponent(job.id)}`} className="rounded-lg px-3 py-2 text-[15px] font-medium ring-1 ring-line-strong hover:bg-surface-2">
          Open project
        </Link>
      </div>
      <ProjectFinancePanel job={job} onOpenExtras={() => setExtras((v) => !v)} />
      {extras ? <ExtrasPanel job={job} /> : null}
      <section aria-labelledby="activity-h" className="panel px-5 py-4 sm:px-6">
        <h2 id="activity-h" className="text-[15px] font-semibold text-heading">
          Activity
        </h2>
        {activity.length ? (
          <ul className="mt-2 divide-y divide-line">
            {activity.map((a, i) => (
              <li key={i} className="flex justify-between gap-3 py-2 text-[14.5px]">
                <span className="min-w-0">{a.text}</span>
                <span className="shrink-0 text-subtle">{formatDateKey(a.at)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[15px] text-subtle">Nothing recorded yet.</p>
        )}
      </section>
      <VatNote />
    </div>
  );
}
