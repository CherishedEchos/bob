"use client";

import { ProjectLogisticsPanel } from "./logistics";
import { ProjectSite } from "@/components/locations/locations";
import { logisticsBlockedReason, logisticsEnabled, logisticsFor } from "@/lib/logistics";
import { ProjectHeader, SectionNav, TeamList, type ProjectSection } from "./project-page";
import { ProjectOverview } from "./project-overview";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Job } from "@/lib/types";
import { FilesPanel } from "@/components/files/files-panel";
import { HANDOVER_STATUS_LABEL, downloadFile, handoverStatus, isFinished, longDate, publishedVersion, type HandoverStatus } from "@/components/reports/handover-wizard";
import { fileUrl } from "@/lib/files/upload";
import { FollowUpTrail, SendToCustomer } from "@/components/reports/send-to-customer";
import { ProjectCommercial } from "./project-commercial";

import * as React from "react";
import { ChevronDown, ChevronRight, Download, FileArchive, Loader2, Mail, Pencil, PoundSterling, ReceiptText, Trash2 } from "lucide-react";
import { BTN_DARK, BTN_QUIET, CARD, EASE, FOCUS, SectionHead } from "./project-ui";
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
import { ProjectActivity } from "./project-activity";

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

/** A card that opens to show more (used for the full list of calendar bookings). */
function CardFold({ title, summary, children }: { title: string; summary?: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  return (
    <section className="min-w-0 overflow-hidden rounded-xl bg-card ring-1 ring-line" aria-label={title} data-testid="calendar-bookings">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={cn("flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2 sm:px-5", EASE, FOCUS)}>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-heading">{title}</span>
          {summary && !open ? <span className="mt-0.5 block truncate text-[13px] text-subtle">{summary}</span> : null}
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-subtle transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")} aria-hidden />
      </button>
      {open ? <div id={id} className="border-t border-line px-4 pb-4 pt-3 sm:px-5">{children}</div> : null}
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
  const { data, can, user, org } = useStore();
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
  // Switching tabs never moves the page: the header and tabs stay exactly where they are. The one exception is
  // when the reader has already scrolled past the start of the tab content (e.g. "All activity" at the foot of the
  // Overview) — then the new tab opens at its own top, just under the tab bar, instead of part-way down.
  const setTab = (t: ProjectSection) => {
    setTabState(t);
    router.replace(`/jobs/${encodeURIComponent(id)}${t === "overview" ? "" : `?tab=${t}`}`, { scroll: false });
    const panel = typeof document !== "undefined" ? document.getElementById("job-tabpanel") : null;
    if (panel && panel.getBoundingClientRect().top < 0) requestAnimationFrame(() => panel.scrollIntoView({ block: "start", behavior: "auto" }));
  };
  const onAddExtra = () => {
    setTab("extras");
    setAddExtra((n) => n + 1);
  };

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
  return (
    <div className="mx-auto w-full max-w-[1280px]">
      <ProjectHeader job={j} onSection={setTab} onAddExtra={onAddExtra} dates={dates} setDates={setDates} handover={handover} />
      <SectionNav sections={sections} value={tab} onChange={setTab} />

      <div id="job-tabpanel" role="tabpanel" style={{ scrollMarginTop: 72 }} aria-labelledby={`tab-${tab}`} className="mt-6 pb-10">
        {tab === "overview" ? <ProjectOverview job={j} onSection={setTab} handoverStarted={hStatus !== "not_started"} handover={handover} onEditDates={() => setDates(true)} /> : null}

        {tab === "updates" ? <ProjectActivity job={j} /> : null}

        {tab === "schedule" ? (
          <div className="flex flex-col gap-3 sm:gap-4 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start" data-testid="team-schedule">
            <div className="flex min-w-0 flex-col gap-3 sm:gap-4">
              <section className={CARD} aria-label="Project dates">
                <SectionHead title="Project dates" />
                <ProjectSchedulePanel job={j} />
              </section>
              <TeamList job={j} />
              {logisticsEnabled(org) && (logisticsFor(data.bookings, j.id).delivery || logisticsFor(data.bookings, j.id).waste || (can("schedule.manage") && !logisticsBlockedReason(j))) ? (
                <section className={CARD} aria-label="Delivery and collection" data-testid="schedule-logistics">
                  <SectionHead title="Delivery & collection" />
                  <div className="[&>div]:mt-0 [&>div]:border-t-0 [&>div]:pt-0">
                    <ProjectLogisticsPanel job={j} />
                  </div>
                </section>
              ) : null}
              <CardFold title="Calendar bookings" summary="Every booking with times, notes and past days">
                <JobSchedule job={j} hideAllocate />
              </CardFold>
            </div>
            <aside className="flex min-w-0 flex-col gap-3 sm:gap-4">
              <section className={CARD} aria-label="Site">
                <SectionHead title="Site" />
                <ProjectSite job={j} />
              </section>
              <SharedInstructions job={j} showAddress={false} card />
            </aside>
          </div>
        ) : null}

        {tab === "materials" ? (
          <div className="flex flex-col gap-3 sm:gap-4">
            <ProjectTasks job={j} />
            <ProjectMaterials job={j} />
          </div>
        ) : null}

        {tab === "documents" ? (
          <div className="flex flex-col gap-3 sm:gap-4" data-testid="project-files">
            {manager && hStatus !== "not_started" ? <HandoverSummary job={j} status={hStatus} /> : null}
            <FilesPanel jobId={j.id} library allowVideo />
          </div>
        ) : null}

        {tab === "extras" && money ? <ProjectCommercial job={j} startAdding={addExtra} /> : null}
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
        <h2 className="text-[13.5px] font-medium text-subtle">Total contract value <span className="font-normal">· {fin.position.vatLabel}</span></h2>
        <div className={cn("t-figure mt-1", projectValue(fin) === null && "text-warn-fg")}>{projectValue(fin) === null ? "Not confirmed" : valueLabel(projectValue(fin))}</div>
        <dl className="mt-4 space-y-2 text-[15px]">
          <div className="flex justify-between"><dt className="text-subtle">Original agreed value</dt><dd className="tabular">{fin.priceRecorded ? gbp(fin.price) : <span className="text-[14px] font-medium text-warn-fg">Not recorded</span>}</dd></div>
          <div className="flex justify-between"><dt className="text-subtle">Approved extras</dt><dd className="tabular">{gbp(fin.approvedVariations)}</dd></div>
          <div className="flex justify-between border-t border-line pt-2"><dt className="text-subtle">Payments received</dt><dd className="tabular font-medium text-good-fg">{gbp(fin.received)}</dd></div>
          <div className="flex justify-between"><dt className="font-medium">Remaining balance</dt><dd className="tabular font-semibold">{fin.outstandingKnown ? gbp(fin.outstanding) : <span className="text-[14px] font-medium text-warn-fg">Can&apos;t be calculated</span>}</dd></div>
          {fin.position.invoicesOutstandingCount ? <div className="flex justify-between"><dt className="text-subtle">Outstanding on invoices</dt><dd className="tabular">{gbp(fin.position.invoicesOutstanding)}</dd></div> : null}
        </dl>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-success" style={{ width: `${fin.paidPercent}%` }} /></div>
        <p className="mt-1.5 text-[13px] text-subtle">{fin.outstandingKnown ? `${fin.paidPercent}% of the contract value received` : "Record the original contract value to see what's left"}</p>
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
                  Contract value (ex VAT) less recorded costs.{" "}
                  {fin.missing.length ? `Not confirmed: no ${fin.missing.map((m) => (m === "subcontractors" ? "subcontractor" : m)).join(" or ")} costs recorded, so the real figure is likely lower.` : "Based on all costs recorded."}
                </p>
              </>
            )}
          </>
        ) : (
          <>
            <h2 className="text-[13.5px] font-medium text-subtle">Current commercial position</h2>
            <div className={cn("t-figure mt-1", fin.contractNet !== null && fin.contractNet - fin.costs.total < 0 && "text-danger-fg", fin.contractNet === null && "text-subtle")}>{fin.contractNet === null ? "—" : gbp(fin.contractNet - fin.costs.total)}</div>
            <p className="mt-1 text-[14px] text-subtle">Remaining contract value after recorded costs (ex VAT)</p>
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
  const dot = status === "completed" || status === "sent" || status === "changes" ? "bg-status-green" : status === "in_progress" ? "bg-copper-500" : "bg-status-grey";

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
    <section className={CARD} aria-label="Customer handover" data-testid="handover-summary">
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-[14px] font-semibold tracking-[-0.006em] text-heading">Customer handover</h2>
        <span data-testid="handover-status" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-foreground">
          <span aria-hidden className={cn("size-1.5 rounded-full", dot)} />
          {status === "changes" ? "Completed" : HANDOVER_STATUS_LABEL[status]}
        </span>
        {status === "changes" ? <span className="text-[13px] font-medium text-warn-fg">Unpublished changes</span> : null}
      </div>

      {finished && report ? (
        <dl className="mt-2 space-y-1 text-[14px]">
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
        <p className="mt-1 text-[14px] text-muted-foreground">
          {status === "not_started" ? `A branded report for ${job.customerName} with photos, what was done and the documents — Bob does most of the writing.` : `Last changed by ${report?.updatedBy} ${report ? timeAgo(report.updatedAt) : ""}. Pick up where you left off, then Finish handover.`}
        </p>
      )}

      {status === "changes" ? (
        <p role="status" className="mt-3 rounded-lg bg-amber-500/[0.07] px-3 py-2 text-[14px] text-warn-fg ring-1 ring-inset ring-amber-500/20">
          The report has been edited since version {pub?.version} was finished. Those changes aren&apos;t in the PDF yet — open the handover and Finish it again to publish them.
        </p>
      ) : null}

      {finished ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {status !== "changes" && !emailed ? (
            <button type="button" className={BTN_DARK} onClick={() => setSending((v) => !v)} aria-expanded={sending}>
              <Mail className="size-3.5" aria-hidden /> Send to customer
            </button>
          ) : null}
          <button type="button" className={BTN_QUIET} disabled={!!busy || !pub} onClick={() => void pdf()}>
            {busy === "pdf" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Download className="size-3.5" aria-hidden />} Download PDF
          </button>
          <button type="button" className={BTN_QUIET} disabled={!!busy} onClick={() => void pack()}>
            {busy === "pack" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <FileArchive className="size-3.5" aria-hidden />} Handover pack
          </button>
          <Link href={`${href}?step=3`} className={BTN_QUIET}>
            <Pencil className="size-3.5" aria-hidden /> Edit report
          </Link>
        </div>
      ) : null}
      {sending ? <SendToCustomer job={job} onClose={() => setSending(false)} /> : null}
      <FollowUpTrail job={job} />
      {versions.length > 1 ? <p className="mt-2 text-[13px] text-subtle">{versions.length} versions kept — all are listed in the handover.</p> : null}
    </section>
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
  const f = jobFinance(j, { ...data, finance: org.finance });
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
      : money && can("invoices.draft") && (fin.outstanding > 0 || !fin.outstandingKnown) && (j.status === "snagging" || j.status === "completed") && !invoices.some((i) => i.status !== "void")
        ? { label: "Create invoice draft", icon: ReceiptText, run: invoice }
        : money && can("payments.record") && (fin.outstanding > 0 || !fin.outstandingKnown) && j.status !== "quoted"
          ? { label: "Record payment", icon: PoundSterling, run: payment }
          : null;
  const paymentStatus = !money
    ? null
    : j.depositRequired > 0 && f.depositOutstanding > 0 && j.status !== "quoted"
      ? {
          tone: f.depositOverdue ? ("red" as const) : ("amber" as const),
          text: `${gbp(f.depositOutstanding)} deposit ${f.depositOverdue ? "overdue" : f.depositDaysUntilDue !== null ? (f.depositDaysUntilDue === 0 ? "due today" : `due in ${f.depositDaysUntilDue} day${f.depositDaysUntilDue === 1 ? "" : "s"}`) : "not yet paid"}`,
        }
      : !fin.outstandingKnown
        ? { tone: "amber" as const, text: "Original contract value not recorded" }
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
