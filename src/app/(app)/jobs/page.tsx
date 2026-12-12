"use client";

/**
 * Live Projects (internally "jobs"; the URL stays /jobs): everything on the go,
 * and everything finished. One list (or photo cards), search across every
 * project and a person filter. Work still being priced lives in Tenders; a won
 * tender lands here. Completed projects stay under Completed, and lost or
 * not-yet-won records are never shown as live (search still finds them).
 */
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { HardHat, LayoutGrid, List, MapPin, Search, User } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import type { Job, JobFile } from "@/lib/types";
import { JobStatusBadge, shortDate } from "@/components/jobs/job-status";
import { cn, gbp, todayKey } from "@/lib/utils";
import { jobFinancials, liveWorkValue, projectValue, valueLabel } from "@/lib/job-financials";

/** Same value as the project page and Money: price + approved extras, or "Not recorded". */
function useValueOf() {
  const { data, org } = useStore();
  return (j: Job) => valueLabel(projectValue(jobFinancials(j, { ...data, finance: org.finance })));
}
import { EmptyState, NewLabel, PageHeader, pageActionClass, tableHeadCellClass, tableHeadRowClass } from "@/components/common/bits";
import { IconToggle, PageTabs } from "@/components/ui/tabs";
import { JobCover, useJobCovers } from "@/components/jobs/job-cover";
import { Input, NativeSelect } from "@/components/ui/input";
import { ProjectActionsMenu } from "@/components/jobs/project-actions";
// Live projects: shared with the Overview dashboard so the counts always match.
import { isLiveJob } from "@/lib/dashboard";

/** Two filters only: work on the go, and work that's finished. Quotes live in Enquiries. */
type View = "active" | "completed";
const VIEWS: View[] = ["active", "completed"];
const VIEW_LABEL: Record<View, string> = { active: "Live projects", completed: "Completed" };
const VIEW_KEY = "bob.jobs.layout";

/** Live: won work that isn't finished or lost. Projects still marked Quoted are listed under Tenders, not here. */
// Archived projects (kept for their money records) are off both lists; search still finds them.
const isCompletedJob = (j: Job) => j.status === "completed" && !j.archivedAt;

const town = (j: Job) => (j.siteAddress ? j.siteAddress.split(",").map((x) => x.trim()).filter((x) => !/^[A-Z]{1,2}\d/.test(x)).at(-1) : "") || j.location;

export default function JobsPage() {
  return (
    <React.Suspense>
      <Jobs />
    </React.Suspense>
  );
}

function Jobs() {
  const { data, can, org } = useStore();
  const ui = useUI();
  const router = useRouter();
  const params = useSearchParams();
  const finance = can("finance.read");
  const today = todayKey();
  const covers = useJobCovers(data.files);
  const view: View = VIEWS.includes(params.get("view") as View) ? (params.get("view") as View) : "active";
  const [query, setQuery] = React.useState("");
  const [person, setPerson] = React.useState("");
  const [layout, setLayout] = React.useState<"grid" | "list">("list");
  React.useEffect(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === "list" || v === "grid") setLayout(v);
    } catch {
      /* private mode */
    }
  }, []);
  const chooseLayout = (l: "grid" | "list") => {
    setLayout(l);
    try {
      localStorage.setItem(VIEW_KEY, l);
    } catch {
      /* private mode */
    }
  };
  const q = query.trim().toLowerCase();
  const setView = (v: View) => router.replace(v === "active" ? "/jobs" : `/jobs?view=${v}`, { scroll: false });
  const test = view === "active" ? isLiveJob : isCompletedJob;
  const list = data.jobs
    .filter((j) => (q ? true : test(j)))
    .filter((j) => !q || [j.title, j.customerName, j.location, j.siteAddress, j.description].some((x) => x?.toLowerCase().includes(q)))
    .filter((j) => !person || data.bookings.some((b) => b.jobId === j.id && b.personIds.includes(person)))
    .sort((a, b) => (view === "completed" ? (b.endDate ?? b.createdAt).localeCompare(a.endDate ?? a.createdAt) : (a.startDate ?? "9999").localeCompare(b.startDate ?? "9999") || a.title.localeCompare(b.title)));
  const active = data.jobs.filter(isLiveJob);
  const quotedCount = data.jobs.filter((j) => j.status === "quoted").length;
  const inProgress = active.filter((j) => j.status === "in_progress" || j.status === "snagging").length;
  const count = (v: View) => data.jobs.filter(v === "active" ? isLiveJob : isCompletedJob).length;
  const work = liveWorkValue(active, { ...data, finance: org.finance });

  return (
    <div className="flex flex-col gap-5 lg:gap-6">
      <PageHeader
        title="Live Projects"
        subtitle={
          <span className="tabular">
            {active.length} live · {inProgress} in progress
            {quotedCount ? ` · ${quotedCount} quoted (in Tenders)` : ""}
            {finance ? ` · ${gbp(work.total)} of live work${work.unpriced ? ` · ${work.unpriced} with no value recorded` : ""}` : ""}
          </span>
        }
        actions={
          can("jobs.write") ? (
            <button type="button" onClick={() => ui.openForm({ form: "job" })} className={pageActionClass}>
              <NewLabel>New project</NewLabel>
            </button>
          ) : null
        }
      />

      <div className="flex flex-col gap-3">
        <PageTabs
          label="Projects"
          items={VIEWS.map((v) => ({ value: v, label: VIEW_LABEL[v], count: count(v) }))}
          value={q ? null : view}
          onChange={(v) => {
            setQuery("");
            setView(v);
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-[320px]">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" strokeWidth={1.8} />
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects, customers, towns" aria-label="Search projects" className="pl-9" />
          </div>
          {data.people.length ? (
            <label className="w-full sm:w-[180px]">
              <span className="sr-only">Person</span>
              <NativeSelect value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">Anyone</option>
                {data.people
                  .filter((p) => !p.archivedAt)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </NativeSelect>
            </label>
          ) : null}
          <IconToggle
            label="Layout"
            className="ml-auto hidden sm:flex"
            value={layout}
            onChange={chooseLayout}
            items={[
              { value: "list", label: "List", icon: List },
              { value: "grid", label: "Photo cards", icon: LayoutGrid },
            ]}
          />
        </div>
      </div>
      {q ? <p className="-mt-2 text-[14px] text-subtle">Searching every project, including completed ones.</p> : null}

      {list.length ? (
        layout === "grid" ? (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {list.map((j) => (
              <li key={j.id}>
                <JobCard job={j} cover={covers.get(j.id)} finance={finance} today={today} onOpen={() => ui.openJob(j.id)} />
              </li>
            ))}
          </ul>
        ) : (
          <JobList jobs={list} covers={covers} today={today} finance={finance} onOpen={(j) => ui.openJob(j.id)} />
        )
      ) : (
        <EmptyState
          icon={HardHat}
          title={q || person ? "No matches" : view === "completed" ? "No completed projects yet" : "No live projects"}
          body={q || person ? "Try a different search or person." : data.jobs.length ? undefined : "Add your first project, or turn a won enquiry into one."}
          action={
            !data.jobs.length && can("jobs.write") ? (
              <button type="button" onClick={() => ui.openForm({ form: "job" })} className={pageActionClass}>
                <NewLabel>New project</NewLabel>
              </button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}

function JobCard({ job: j, cover, finance, today, onOpen }: { job: Job; cover?: JobFile; finance: boolean; today: string; onOpen: () => void }) {
  const valueOf = useValueOf();
  return (
    <article className="group relative flex h-full flex-col rounded-lg bg-card ring-1 ring-line transition-[box-shadow] duration-150 hover:ring-line-strong">
      <JobCover job={j} file={cover} className="aspect-[16/10] w-full rounded-t-lg">
        <JobStatusBadge status={j.status} variant="chip" className="absolute left-3 top-3" />
      </JobCover>
      <div className="absolute right-2 top-2 z-10">
        <ProjectActionsMenu job={j} className="grid size-9 place-items-center rounded-md bg-card/90 text-heading shadow-sm ring-1 ring-line backdrop-blur hover:bg-card" />
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h2 className="text-[15.5px] font-semibold leading-snug tracking-[-0.01em] text-heading">
          <a
            href={`/jobs/${j.id}`}
            onClick={(e) => {
              e.preventDefault();
              onOpen();
            }}
            className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
          >
            {j.title}
          </a>
        </h2>
        <div className="mt-1.5 space-y-1 text-[14px] text-muted-foreground">
          <div className="flex items-center gap-1.5 truncate">
            <User className="size-[15px] shrink-0 text-subtle" strokeWidth={1.75} aria-hidden /> <span className="truncate">{j.customerName}</span>
          </div>
          <div className="flex items-center gap-1.5 truncate">
            <MapPin className="size-[15px] shrink-0 text-subtle" strokeWidth={1.75} aria-hidden /> <span className="truncate">{town(j)}</span>
          </div>
        </div>
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3" style={{ marginTop: 14 }}>
          <span className="tabular text-[13.5px] text-muted-foreground">
            {shortDate(j.startDate, today)} – {shortDate(j.endDate, today)}
          </span>
          {finance ? <span className="text-[14.5px] font-semibold tabular text-heading">{valueOf(j)}</span> : null}
        </div>
      </div>
    </article>
  );
}

/** The list: job, customer, location, status, start, finish and value. */
const LIST_COLS = "lg:grid-cols-[minmax(0,2.3fr)_minmax(0,1.4fr)_minmax(0,1fr)_150px_96px_96px_110px_36px] xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1.4fr)_minmax(0,1.1fr)_160px_104px_104px_120px_36px]";

function JobList({ jobs, covers, today, finance, onOpen }: { jobs: Job[]; covers: Map<string, JobFile>; today: string; finance: boolean; onOpen: (j: Job) => void }) {
  const valueOf = useValueOf();
  const head = tableHeadCellClass;
  return (
    // Not overflow-hidden: each row's ⋯ menu must be able to open past the list's edge.
    <div className="rounded-lg bg-card ring-1 ring-line [&>ul>li:last-child]:rounded-b-lg">
      <div role="row" className={cn("hidden rounded-t-lg lg:grid", tableHeadRowClass, LIST_COLS)}>
        <span className={head}>Project</span>
        <span className={head}>Customer</span>
        <span className={head}>Location</span>
        <span className={head}>Status</span>
        <span className={head}>Start</span>
        <span className={head}>Finish</span>
        <span className={cn(head, "text-right")}>{finance ? "Value" : ""}</span>
        <span className="sr-only">Actions</span>
      </div>
      <ul className="divide-y divide-line">
        {jobs.map((j) => (
          <li key={j.id} className={cn("row-open relative grid grid-cols-[48px_minmax(0,1fr)_36px] items-center gap-3 px-4 py-3 lg:min-h-[60px] lg:gap-4 lg:px-5 lg:py-2.5", LIST_COLS)}>
            <div className="contents lg:flex lg:min-w-0 lg:items-center lg:gap-3">
              <JobCover job={j} file={covers.get(j.id)} small className="h-9 w-12 shrink-0 rounded-[3px] lg:h-[30px] lg:w-10" />
              <div className="min-w-0">
                <button type="button" onClick={() => onOpen(j)} className="row-target block w-full text-left text-[15px] font-semibold leading-snug tracking-[-0.006em] text-heading lg:text-[14.5px] after:absolute after:inset-0 after:content-[''] lg:truncate">
                  {j.title}
                </button>
                <div className="truncate text-[13.5px] text-muted-foreground lg:hidden">
                  {j.customerName} · {town(j)}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 lg:hidden">
                  <JobStatusBadge status={j.status} />
                  <span className="tabular text-[13.5px] text-subtle">
                    {shortDate(j.startDate, today)} – {shortDate(j.endDate, today)}
                  </span>
                  {finance ? <span className="ml-auto text-[14.5px] font-semibold tabular text-heading">{valueOf(j)}</span> : null}
                </div>
              </div>
            </div>
            <div className="hidden min-w-0 truncate text-[14.5px] text-foreground lg:block">{j.customerName}</div>
            <div className="hidden min-w-0 truncate text-[14.5px] text-muted-foreground lg:block">{town(j)}</div>
            <div className="hidden lg:flex">
              <JobStatusBadge status={j.status} />
            </div>
            <div className="hidden text-[14px] tabular text-muted-foreground lg:block">{shortDate(j.startDate, today)}</div>
            <div className="hidden text-[14px] tabular text-muted-foreground lg:block">{shortDate(j.endDate, today)}</div>
            <div className="hidden text-right text-[14.5px] font-semibold tabular text-heading lg:block">{finance ? valueOf(j) : null}</div>
            <div className="relative z-10 col-start-3 row-start-1 self-start lg:col-start-auto lg:row-start-auto lg:self-center">
              <ProjectActionsMenu job={j} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
