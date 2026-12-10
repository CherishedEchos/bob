"use client";

import { ProjectLogisticsPanel } from "./logistics";
import { ProjectSite } from "@/components/locations/locations";
import { logisticsEnabled } from "@/lib/logistics";
import { Block, ProjectHeader, SectionNav, TeamList, type ProjectSection } from "./project-page";
import { ProjectOverview } from "./project-overview";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Job } from "@/lib/types";
import { FilesPanel } from "@/components/files/files-panel";
import { AddUpdateButton, UpdatesTimeline } from "@/components/updates/updates-timeline";
import { HANDOVER_STATUS_LABEL, downloadFile, handoverStatus, isFinished, longDate, publishedVersion, type HandoverStatus } from "@/components/reports/handover-wizard";
import { fileUrl } from "@/lib/files/upload";
import { FollowUpTrail, SendToCustomer } from "@/components/reports/send-to-customer";
import { ExtrasPanel } from "@/components/jobs/variations";

import * as React from "react";
import { PackageCheck } from "lucide-react";
import { ChevronRight, Download, FileArchive, Hammer, Loader2, Lock, Mail, Pencil, PoundSterling, ReceiptText, Trash2 } from "lucide-react";
import type { JobTab } from "@/lib/store/ui";
import { jobFinancials, projectValue, valueLabel, type JobFinancials } from "@/lib/job-financials";
import { JobSchedule, SharedInstructions } from "./job-parts";
import { ProjectMaterials, ProjectTasks } from "./project-work";
import { ProjectSchedulePanel } from "./extend-project";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import {
  EXPENSE_CATEGORY_LABEL, PAYMENT_METHOD_LABEL, PAYMENT_TYPE_LABEL, invoiceStatusLabel, jobFinance, paymentsForJob,
} from "@/lib/derive";
import { cn, formatDateKey, gbp, timeAgo, todayKey } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { Badge } from "@/components/ui/badge";
import { MoneyRow } from "@/components/common/bits";
import { NotesPanel } from "@/components/common/notes";

/** A folded section inside a record: title + one-line summary, tap to open. */
export function Fold({ title, summary, children, defaultOpen = false, last = false }: { title: string; summary?: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean; last?: boolean }) {
  const [open, setOpen] = React.useState(defaultOpen);
  const id = React.useId();
  return (
    <section className={cn("border-t border-line", last && "pb-8")}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="flex min-h-14 w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-surface-2 sm:px-6">
        <span className="min-w-0 flex-1">
          <span className="block text-[15.5px] font-semibold">{title}</span>
          {summary && !open ? <span className="mt-0.5 block truncate text-[15px] text-muted-foreground">{summary}</span> : null}
        </span>
        <ChevronRight className={cn("size-5 shrink-0 text-subtle transition-transform", open && "rotate-90")} />
      </button>
      {open ? (
        <div id={id} className="px-5 pb-5 sm:px-6">
          {children}
        </div>
      ) : null}
    </section>
  );
}

export function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("border-t border-line px-5 py-5 sm:px-6", className)}>
      <h3 className="mb-3 text-[15px] font-semibold tracking-[-0.01em] text-heading">{title}</h3>
      {children}
    </section>
  );
}

/**
 * The project page (/jobs/[id]).
 *
 * A compact header (name, status, customer, site address → directions, dates,
 * team, one "+ Add" and one actions menu), then six sections:
 *   Overview · Activity · Team & schedule · Tasks & materials · Files · Commercial
 * Commercial is for people who can see money; office-only parts (internal notes,
 * the customer handover) only show for the office. Older ?tab= links still land
 * in the right section.
 */
export function JobWorkspace({ id, initialTab }: { id: string; initialTab?: JobTab }) {
  const { data, actions, can, user, org } = useStore();
  const ui = useUI();
  const j = data.jobs.find((x) => x.id === id)!;
  const money = can("finance.read");
  const router = useRouter();
  const manager = user.role === "owner" || user.role === "office";
  const allowed = (t?: JobTab): ProjectSection => {
    const v = (t === "photos" ? "updates" : t === "files" || t === "report" || t === "handover" ? "documents" : t === "tasks" ? "materials" : (t as string) === "variations" || t === "money" || t === "financials" ? "extras" : t) as ProjectSection | undefined;
    return !v || (v === "extras" && !money) ? "overview" : v;
  };
  const [tab, setTabState] = React.useState<ProjectSection>(allowed(initialTab));
  const [addExtra, setAddExtra] = React.useState(0);
  const [dates, setDates] = React.useState(false);
  // Detailed finances live in Money: old links (?tab=financials / money) open the project's commercial profile there.
  React.useEffect(() => {
    if (money && (initialTab === "financials" || initialTab === "money")) router.replace(`/invoices?project=${encodeURIComponent(id)}`);
  }, [initialTab, money, id]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => setTabState(allowed(initialTab)), [initialTab, id, money]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (!initialTab || initialTab === "overview") return;
    const t = setTimeout(() => document.getElementById("job-tabpanel")?.scrollIntoView({ block: "start", behavior: "smooth" }), 150);
    return () => clearTimeout(t);
  }, [initialTab, id]);
  const setTab = (t: ProjectSection) => {
    setTabState(t);
    router.replace(`/jobs/${encodeURIComponent(id)}${t === "overview" ? "" : `?tab=${t}`}`, { scroll: false });
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches) setTimeout(() => document.getElementById("job-tabpanel")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  const onAddExtra = () => {
    setTab("extras");
    setAddExtra((n) => n + 1);
  };

  const invoices = data.invoices.filter((i) => i.jobId === j.id);
  const fin = jobFinancials(j, { ...data, finance: org.finance });
  const f = jobFinance(j, data.payments, data.expenses, data.invoices);
  const hStatus = handoverStatus(data.reports.find((r) => r.jobId === j.id), data.reportVersions.filter((v) => v.jobId === j.id));
  const lateStage = j.status === "completed" || j.status === "snagging";
  const handover = manager && (lateStage || hStatus !== "not_started")
    ? { label: hStatus === "not_started" ? "Create handover" : isFinished(hStatus) ? "View handover" : "Continue handover", href: `/jobs/${encodeURIComponent(j.id)}/handover${isFinished(hStatus) ? "?step=5" : ""}` }
    : manager ? { label: "Create handover", href: `/jobs/${encodeURIComponent(j.id)}/handover` } : undefined;
  const openCount = data.materials.filter((m) => m.jobId === j.id && m.status === "to_order").length + data.tasks.filter((t) => !t.done && t.relatedType === "job" && t.relatedId === j.id && t.dueDate < todayKey()).length;
  const sections: { value: ProjectSection; label: string; short: string; count?: number }[] = [
    { value: "overview", label: "Overview", short: "Overview" },
    { value: "updates", label: "Activity", short: "Activity" },
    { value: "schedule", label: "Team & schedule", short: "Team" },
    { value: "materials", label: "Tasks & materials", short: "Tasks", count: openCount || undefined },
    { value: "documents", label: "Files", short: "Files" },
    ...(money ? [{ value: "extras" as const, label: "Commercial & extras", short: "Commercial", count: data.variations.filter((v) => v.jobId === j.id && v.status === "proposed" && !v.deletedAt).length || undefined }] : []),
  ];
  const invoice = () => ui.openForm({ form: "invoice", customerId: j.customerId, jobId: j.id });
  const payment = () => ui.openForm({ form: "payment", jobId: j.id });

  return (
    <div className="mx-auto w-full max-w-[1280px]">
      <ProjectHeader job={j} onSection={setTab} onAddExtra={onAddExtra} dates={dates} setDates={setDates} handover={handover} />
      <SectionNav sections={sections} value={tab} onChange={setTab} />

      <div id="job-tabpanel" role="tabpanel" style={{ scrollMarginTop: 72 }} aria-labelledby={`tab-${tab}`} className="mt-6 pb-10">
        {tab === "overview" ? <ProjectOverview job={j} onSection={setTab} handoverStarted={hStatus !== "not_started"} handover={handover} onEditDates={() => setDates(true)} /> : null}

        {tab === "updates" ? (
          <div className="max-w-3xl rounded-lg bg-card px-4 py-5 ring-1 ring-line sm:px-6">
            <Block title="Activity" action={<AddUpdateButton job={j} label="Add update" variant="secondary" size="sm" />}>
              <p className="mb-5 text-[14px] text-muted-foreground">Updates and photos from site, newest first. Dictate with the keyboard&apos;s microphone.</p>
              <UpdatesTimeline job={j} withPhotos />
            </Block>
          </div>
        ) : null}

        {tab === "schedule" ? (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
            <div className="min-w-0 divide-y divide-line rounded-lg bg-card ring-1 ring-line [&>section]:px-4 [&>section]:py-5 sm:[&>section]:px-6">
              <Block title="Project dates">
                <ProjectSchedulePanel job={j} />
              </Block>
              <TeamList job={j} />
              {logisticsEnabled(org) ? (
                <Block title="Delivery & collection" label="Delivery and collection">
                  <div className="-mt-3 [&>div]:border-t-0">
                    <ProjectLogisticsPanel job={j} />
                  </div>
                </Block>
              ) : null}
              <div className="[&>section]:border-t-0">
                <Fold title="All calendar bookings" summary="Times, notes, calendar entries and past days">
                  <JobSchedule job={j} hideAllocate />
                </Fold>
              </div>
            </div>
            <aside className="min-w-0 divide-y divide-line rounded-lg bg-card ring-1 ring-line">
              <Block title="Site" className="px-4 py-4 sm:px-5">
                <ProjectSite job={j} />
              </Block>
              <div className="[&>section]:border-t-0 [&>section]:px-4 sm:[&>section]:px-5">
                <SharedInstructions job={j} showAddress={false} />
              </div>
            </aside>
          </div>
        ) : null}

        {tab === "materials" ? (
          <div className="flex max-w-5xl flex-col gap-5">
            <ProjectTasks job={j} />
            <ProjectMaterials job={j} />
          </div>
        ) : null}

        {tab === "documents" ? (
          <div className="flex max-w-5xl flex-col gap-6">
            {manager && (lateStage || hStatus !== "not_started" || initialTab === "handover" || initialTab === "report") ? <HandoverSummary job={j} status={hStatus} /> : null}
            {manager && !(lateStage || hStatus !== "not_started" || initialTab === "handover" || initialTab === "report") ? (
              <section aria-label="Customer handover" className="flex flex-col gap-3 rounded-lg bg-card px-4 py-3.5 ring-1 ring-line sm:flex-row sm:items-center sm:px-5">
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-2 text-subtle ring-1 ring-inset ring-line">
                    <PackageCheck className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[14.5px] font-semibold text-heading">Customer handover</span>
                    <span className="block text-[13.5px] text-muted-foreground">A branded report for {j.customerName} with photos, the work done and documents. Usually made at snagging or completion.</span>
                  </span>
                </span>
                <Link href={`/jobs/${encodeURIComponent(j.id)}/handover`} className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-md bg-card px-3.5 text-[14px] font-semibold text-heading ring-1 ring-inset ring-line-strong hover:bg-raised-hover sm:h-9">
                  Create handover
                </Link>
              </section>
            ) : null}
            <FilesPanel jobId={j.id} library allowVideo />
            {manager ? (
              <section aria-label="Internal notes" className="rounded-lg bg-card px-4 py-4 ring-1 ring-line sm:px-5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-heading">Internal notes</h2>
                  <span className="inline-flex items-center gap-1 text-[13px] font-medium text-subtle"><Lock className="size-3.5" aria-hidden /> Office only</span>
                </div>
                <NotesPanel notes={j.notes} onAdd={(t) => actions.addJobNote(j.id, t)} />
              </section>
            ) : null}
          </div>
        ) : null}

        {tab === "extras" && money ? (
          <div className="flex max-w-5xl flex-col gap-6">
            {/* Agreed value, then Extras (add, edit, approve, remove), then invoices and payments. */}
            <ExtrasPanel job={j} startAdding={addExtra} />
            <section className="panel overflow-hidden" aria-label="Invoices and payments">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                <div className="min-w-0">
                  <h2 className="t-section">Invoices &amp; payments</h2>
                  <p className="mt-0.5 text-[14px] text-muted-foreground">
                    {fin.received ? `${gbp(fin.received)} received` : "No payments recorded yet"}
                    {fin.received && fin.outstanding > 0 && j.quotedValue > 0 ? ` · ${gbp(fin.outstanding)} still to come` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {can("invoices.draft") ? (
                    <Button size="sm" variant="secondary" onClick={invoice}>
                      <ReceiptText /> Create invoice draft
                    </Button>
                  ) : null}
                  {can("payments.record") && fin.outstanding > 0 && j.status !== "quoted" ? (
                    <Button size="sm" variant="secondary" onClick={payment}>
                      <PoundSterling /> {f.depositOutstanding > 0 ? "Record deposit" : "Record payment"}
                    </Button>
                  ) : null}
                  {can("expenses.write") ? (
                    <Button size="sm" variant="ghost" onClick={() => ui.openForm({ form: "expense", jobId: j.id })}>
                      <Hammer /> Add a cost
                    </Button>
                  ) : null}
                </div>
              </div>
              {invoices.length ? (
                <ul className="divide-y divide-line">
                  {invoices.map((i) => (
                    <li key={i.id}>
                      <Link href={`/invoices?open=${i.id}`} className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-raised-hover sm:px-6">
                        <span className="flex min-w-0 items-center gap-2.5 text-[15px] font-medium text-heading">
                          <ReceiptText className="size-4 shrink-0 text-subtle" aria-hidden />
                          <span className="truncate">{i.number ?? i.draftRef}</span>
                          <span className="shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-[12.5px] font-medium text-muted-foreground">{invoiceStatusLabel(i)}</span>
                        </span>
                        <span className="tabular text-[15px] font-semibold text-heading">{gbp(i.total)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-4 text-[14.5px] text-muted-foreground sm:px-6">No invoices on this project yet.</p>
              )}
              <div className="border-t border-line px-5 py-3 sm:px-6">
                <Link href={`/invoices?project=${encodeURIComponent(j.id)}`} className="inline-flex items-center gap-1 text-[14px] font-semibold text-heading hover:underline">
                  Payments, invoices &amp; costs in Money <ChevronRight className="size-4" aria-hidden />
                </Link>
              </div>
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function FinancialDetail({ fin, status }: { fin: JobFinancials; status: string }) {
  const costRows: [string, number, boolean][] = [
    ["Labour", fin.costs.labour, fin.missing.includes("labour")],
    ["Materials", fin.costs.materials, fin.missing.includes("materials") && !fin.costs.bills],
    ["Supplier bills", fin.costs.bills, false],
    ["Subcontractors", fin.costs.subcontractors, fin.missing.includes("subcontractors")],
    ["Other (plant, skips)", fin.costs.other, false],
  ];
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <section className="panel px-5 py-5 sm:px-6">
        <h2 className="text-[13.5px] font-medium text-subtle">Total agreed value</h2>
        <div className={cn("t-figure mt-1", projectValue(fin) === null && "text-subtle")}>{valueLabel(projectValue(fin))}</div>
        <dl className="mt-4 space-y-2 text-[15px]">
          <div className="flex justify-between"><dt className="text-subtle">Base contract value</dt><dd className="tabular">{fin.priceRecorded ? gbp(fin.price) : <span className="text-[14px] font-medium text-warn-fg">Not recorded</span>}</dd></div>
          <div className="flex justify-between"><dt className="text-subtle">Approved extras</dt><dd className="tabular">{gbp(fin.approvedVariations)}</dd></div>
          <div className="flex justify-between border-t border-line pt-2"><dt className="text-subtle">Payments received</dt><dd className="tabular font-medium text-good-fg">{gbp(fin.received)}</dd></div>
          <div className="flex justify-between"><dt className="font-medium">Outstanding balance</dt><dd className="tabular font-semibold">{gbp(fin.outstanding)}</dd></div>
        </dl>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-success" style={{ width: `${fin.paidPercent}%` }} /></div>
        <p className="mt-1.5 text-[13px] text-subtle">{fin.paidPercent}% of the contract value received</p>
      </section>
      <section className="panel px-5 py-5 sm:px-6">
        <h2 className="text-[13.5px] font-medium text-subtle">Recorded costs</h2>
        <div className="t-figure mt-1">{gbp(fin.costs.total)}</div>
        <dl className="mt-4 space-y-2 text-[15px]">
          {costRows.map(([label, v, gap]) => (
            <div key={label} className="flex items-center justify-between gap-2">
              <dt className="text-subtle">{label}</dt>
              <dd className="tabular">{gap ? <span className="text-[14px] font-medium text-warn-fg">Not recorded</span> : gbp(v)}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="panel px-5 py-5 sm:px-6">
        {status === "completed" ? (
          <>
            <h2 className="text-[13.5px] font-medium text-subtle">{fin.profit === null ? "Gross profit" : fin.missing.length ? "Provisional gross profit" : "Actual gross profit"}</h2>
            {fin.profit === null ? (
              <>
                <div className="t-figure mt-1 text-subtle">—</div>
                <p className="mt-3 text-[15px] text-subtle">No costs are recorded on this project, so Bob can&apos;t work out a profit. Missing costs are never counted as zero.</p>
              </>
            ) : (
              <>
                <div className={cn("t-figure mt-1", fin.profit < 0 && "text-danger-fg")}>{gbp(fin.profit)}</div>
                <div className="mt-4 flex items-baseline gap-2">
                  <span className={cn("t-figure-sm", fin.margin! < 0 ? "text-danger-fg" : fin.margin! < 15 || fin.missing.length ? "text-warn-fg" : "text-good-fg")}>{fin.margin}%</span>
                  <span className="text-[14px] text-subtle">gross margin</span>
                </div>
                <p className="mt-3 text-[14px] text-subtle">
                  Contract value less recorded costs.{" "}
                  {fin.missing.length ? `Not confirmed: no ${fin.missing.map((m) => (m === "subcontractors" ? "subcontractor" : m)).join(" or ")} costs recorded, so the real figure is likely lower.` : "Based on all costs recorded."}
                </p>
              </>
            )}
          </>
        ) : (
          <>
            <h2 className="text-[13.5px] font-medium text-subtle">Current commercial position</h2>
            <div className={cn("t-figure mt-1", fin.contractValue - fin.costs.total < 0 && "text-danger-fg")}>{gbp(fin.contractValue - fin.costs.total)}</div>
            <p className="mt-1 text-[14px] text-subtle">Remaining contract value after recorded costs</p>
            <p className="mt-3 text-[14px] text-subtle">
              This project is still live, so this isn&apos;t a profit figure — it changes as costs are recorded.{" "}
              {fin.costs.total === 0 ? "No costs are recorded yet." : fin.missing.length ? `No ${fin.missing.map((m) => (m === "subcontractors" ? "subcontractor" : m)).join(" or ")} costs recorded yet.` : ""}
            </p>
          </>
        )}
      </section>
    </div>
  );
}


/** The handover on the job page: its status, one main button, and — once finished — the PDF, the pack and Edit. */
function HandoverSummary({ job, status }: { job: Job; status: HandoverStatus }) {
  const { data, actions, refresh } = useStore();
  const [busy, setBusy] = React.useState<null | "pdf" | "pack">(null);
  const report = data.reports.find((r) => r.jobId === job.id);
  const versions = data.reportVersions.filter((v) => v.jobId === job.id).sort((a, b) => b.version - a.version);
  const pub = publishedVersion(report, versions);
  const href = `/jobs/${encodeURIComponent(job.id)}/handover`;
  const finished = isFinished(status);
  const tone = status === "completed" || status === "sent" || status === "changes" ? "bg-emerald-500/12 text-good-fg" : status === "in_progress" ? "bg-copper-500/12 text-accent-fg" : "bg-surface-3 text-muted-foreground";

  const pdf = async () => {
    if (!pub) return;
    setBusy("pdf");
    await downloadFile(fileUrl(pub.fileId, { download: true }), pub.filename).then(() => toast(`Version ${pub.version} downloaded`, "success"), (e) => toast(e.message, "error"));
    setBusy(null);
  };
  const pack = async () => {
    if (!report) return;
    setBusy("pack");
    const r = await actions.run<{ id: string }>("reportPack", { id: report.id });
    if (!r.ok) {
      toast(r.errors._ || "Couldn't make the handover pack", "error");
      return setBusy(null);
    }
    await downloadFile(`/api/handovers/${r.value.id}`, `${job.title} handover.zip`).then(() => toast("Handover pack downloaded", "success"), (e) => toast(e.message, "error"));
    void refresh();
    setBusy(null);
  };
  const [sending, setSending] = React.useState(false);
  const emailed = data.followUps.some((f) => f.jobId === job.id && f.status === "sent");

  return (
    <div className="panel max-w-2xl px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="t-section">Customer handover</h2>
        <span data-testid="handover-status" className={cn("rounded-full px-2.5 py-0.5 text-[13.5px] font-semibold", tone)}>{status === "changes" ? "Completed" : HANDOVER_STATUS_LABEL[status]}</span>
        {status === "changes" ? <span className="rounded-full bg-amber-500/12 px-2.5 py-0.5 text-[13.5px] font-semibold text-warn-fg">Unpublished changes</span> : null}
      </div>

      {finished && report ? (
        <dl className="mt-3 space-y-1.5 text-[15px]">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">Completed</dt>
            <dd className="font-medium text-heading">
              {longDate(report.completedAt)} by {report.completedBy}
              {pub ? <span className="font-normal text-muted-foreground"> · version {pub.version}</span> : null}
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">Customer</dt>
            <dd className="text-heading">
              {report.sentAt ? (
                <>
                  Sent {longDate(report.sentAt)} by {report.sentBy}
                  {report.sentVersion ? <span className="text-muted-foreground"> (version {report.sentVersion})</span> : null}
                </>
              ) : (
                <span className="text-muted-foreground">Not sent yet</span>
              )}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="mt-1.5 text-[15px] text-muted-foreground">
          {status === "not_started" ? `A branded report for ${job.customerName} with photos, what was done and the documents — Bob does most of the writing.` : `Last changed by ${report?.updatedBy} ${report ? timeAgo(report.updatedAt) : ""}. Pick up where you left off, then Finish handover.`}
        </p>
      )}

      {status === "changes" ? (
        <p role="status" className="mt-3 rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-[15px] text-warn-fg ring-1 ring-amber-500/25">
          The report has been edited since version {pub?.version} was finished. Those changes aren&apos;t in the PDF yet — open the handover and Finish it again to publish them.
        </p>
      ) : null}

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {finished && status !== "changes" && !emailed ? (
          <Button className="h-11 text-[15px] sm:px-5" variant={sending ? "secondary" : "default"} onClick={() => setSending((v) => !v)}>
            <Mail /> Send to customer
          </Button>
        ) : null}
        <Button asChild variant={finished ? "secondary" : "default"} className="h-11 text-[15px] sm:px-5">
          <Link href={finished ? `${href}?step=5` : href}>
            <PackageCheck /> {status === "not_started" ? "Create handover report" : finished ? "View handover" : "Continue handover"}
          </Link>
        </Button>
        {finished ? (
          <>
            <Button variant="secondary" className="h-11 text-[15px]" disabled={!!busy || !pub} onClick={() => void pdf()}>
              {busy === "pdf" ? <Loader2 className="animate-spin" /> : <Download />} Download PDF
            </Button>
            <Button variant="secondary" className="h-11 text-[15px]" disabled={!!busy} onClick={() => void pack()}>
              {busy === "pack" ? <Loader2 className="animate-spin" /> : <FileArchive />} Download handover pack
            </Button>
            <Button asChild variant="secondary" className="h-11 text-[15px]">
              <Link href={`${href}?step=3`}>
                <Pencil /> Edit report
              </Link>
            </Button>
          </>
        ) : null}
      </div>
      {sending ? <SendToCustomer job={job} onClose={() => setSending(false)} /> : null}
      <FollowUpTrail job={job} />
      {versions.length > 1 ? <p className="mt-2 text-[14px] text-subtle">{versions.length} versions kept — all are listed in the handover.</p> : null}
    </div>
  );
}

/**
 * A project's detailed finances (contract value, payments, invoices, recorded
 * costs) — shown in Money's project commercial profile, not on the operational
 * project page. Same records and calculations as before; nothing duplicated.
 */
export function ProjectFinancePanel({ job: j, onOpenExtras }: { job: Job; onOpenExtras: () => void }) {
  const { data, actions, can, org } = useStore();
  const ui = useUI();
  const money = can("finance.read");
  const f = jobFinance(j, data.payments, data.expenses, data.invoices);
  const payments = paymentsForJob(data.payments, j.id);
  const expenses = data.expenses.filter((e) => e.jobId === j.id);
  const invoices = data.invoices.filter((i) => i.jobId === j.id);
  const fin = jobFinancials(j, { ...data, finance: org.finance });
  const invoice = () => ui.openForm({ form: "invoice", customerId: j.customerId, jobId: j.id });
  const payment = () => ui.openForm({ form: "payment", jobId: j.id });
  // Money actions live with the payment status, not with the job's next step.
  const moneyAction =
    money && can("payments.record") && f.depositOutstanding > 0 && j.status !== "quoted"
      ? { label: "Record deposit", icon: PoundSterling, run: payment }
      : money && can("invoices.draft") && fin.outstanding > 0 && (j.status === "snagging" || j.status === "completed") && !invoices.some((i) => i.status !== "void")
        ? { label: "Create invoice draft", icon: ReceiptText, run: invoice }
        : money && can("payments.record") && fin.outstanding > 0 && j.status !== "quoted"
          ? { label: "Record payment", icon: PoundSterling, run: payment }
          : null;
  const paymentStatus = !money
    ? null
    : j.depositRequired > 0 && f.depositOutstanding > 0 && j.status !== "quoted"
      ? {
          tone: f.depositOverdue ? ("red" as const) : ("amber" as const),
          text: `${gbp(f.depositOutstanding)} deposit ${f.depositOverdue ? "overdue" : f.depositDaysUntilDue !== null ? (f.depositDaysUntilDue === 0 ? "due today" : `due in ${f.depositDaysUntilDue} day${f.depositDaysUntilDue === 1 ? "" : "s"}`) : "not yet paid"}`,
        }
      : fin.outstanding === 0 && fin.contractValue > 0
        ? { tone: "green" as const, text: "Paid in full" }
        : { tone: "neutral" as const, text: j.depositRequired > 0 ? `Deposit paid · ${gbp(fin.outstanding)} left to pay` : `${gbp(fin.outstanding)} left to pay` };
  if (!money) return null;
  return (
          <div className="flex flex-col gap-5">
            <FinancialDetail fin={fin} status={j.status} />
            <div className="panel overflow-hidden">
              <button type="button" onClick={onOpenExtras} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left hover:bg-surface-2 sm:px-6">
                <span className="text-[15px] font-semibold text-heading">Extras</span>
                <span className="text-[15px] text-muted-foreground">
                  {fin.approvedVariations ? `${gbp(fin.approvedVariations)} approved` : "None approved"} · open Extras
                </span>
              </button>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4 sm:px-6">
                <div className="flex items-center gap-3">
                  <span className="text-[15px] font-semibold text-heading">Payment</span>
                  {paymentStatus ? <Badge tone={paymentStatus.tone}>{paymentStatus.text}</Badge> : null}
                </div>
                {moneyAction ? (
                  <Button size="sm" onClick={moneyAction.run}>
                    <moneyAction.icon /> {moneyAction.label}
                  </Button>
                ) : null}
              </div>
              <Fold title="Payments received" summary={payments.length ? `${payments.length} · ${gbp(f.totalPaid)} received` : "None yet"}>
                <MoneyRow label="Deposit required" value={gbp(j.depositRequired)} />
                <MoneyRow label="Deposit received" value={gbp(Math.min(f.totalPaid, j.depositRequired))} tone={f.depositOutstanding === 0 && j.depositRequired > 0 ? "green" : f.depositOverdue ? "red" : "amber"} />
                {payments.length ? (
                  <ul className="mt-2 divide-y divide-line">
                    {payments.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <div className="text-[15px] font-medium">{PAYMENT_TYPE_LABEL[p.type]}</div>
                          <div className="text-[14px] text-subtle">
                            {formatDateKey(p.receivedAt)} · {PAYMENT_METHOD_LABEL[p.method]}
                            {p.reference ? ` · ${p.reference}` : ""} · by {p.recordedBy}
                          </div>
                        </div>
                        <div className="tabular text-[15px] font-semibold text-good-fg">{gbp(p.amount)}</div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[15px] text-subtle">No payments recorded yet.</p>
                )}
              </Fold>
              <Fold title="Invoices" summary={invoices.length ? invoices.map((i) => `${i.number ?? i.draftRef} ${invoiceStatusLabel(i).toLowerCase()}`).join(" · ") : "None yet"}>
                {invoices.length ? (
                  <ul className="divide-y divide-line">
                    {invoices.map((i) => (
                      <li key={i.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div>
                          <div className="text-[15px] font-medium">{i.number ?? i.draftRef}</div>
                          <div className="text-[14px] text-subtle">
                            {invoiceStatusLabel(i)}
                            {i.dueDate ? ` · due ${formatDateKey(i.dueDate)}` : ""}
                          </div>
                        </div>
                        <div className="tabular text-[15px] font-semibold">{gbp(i.total)}</div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[15px] text-subtle">No invoices for this project yet.</p>
                )}
              </Fold>
              <Fold title="Recorded costs" summary={expenses.length ? `${expenses.length} · ${gbp(f.expenses)}` : "None recorded"} last>
                {expenses.length ? (
                  <ul className="divide-y divide-line">
                    {expenses.map((e) => (
                      <li key={e.id} className="flex items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <div className="truncate text-[15px] font-medium">{e.description}</div>
                          <div className="text-[14px] text-subtle">
                            {EXPENSE_CATEGORY_LABEL[e.category]} · {formatDateKey(e.incurredOn)} · by {e.recordedBy}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="tabular text-[15px] font-semibold">{gbp(e.amount)}</span>
                          {can("expenses.write") ? (
                            <button
                              aria-label={`Remove ${e.description}`}
                              className="grid size-9 place-items-center rounded-lg text-subtle hover:bg-surface-3 hover:text-danger-fg"
                              onClick={async () => {
                                const r = await actions.removeExpense(e.id);
                                toast(r.ok ? "Cost removed" : "Couldn't remove", r.ok ? "success" : "error");
                              }}
                            >
                              <Trash2 className="size-4" />
                            </button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[15px] text-subtle">No costs recorded. Tell Bob “add £450 of materials to this project”, or use More → Add a cost.</p>
                )}
              </Fold>
            </div>
          </div>
  );
}
