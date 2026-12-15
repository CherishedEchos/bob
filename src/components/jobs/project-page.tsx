"use client";

/**
 * The project page's building blocks (redesign concept):
 *
 *  - ProjectHeader: name, status, customer, site address (tap for directions),
 *    dates with a quiet edit, the team as avatars, one "+ Add" and one "⋯" menu.
 *  - AddMenu: every "add something to this project" action in one place.
 *  - ProjectOverview: only what's relevant now — what needs attention, the next
 *    few days on site, recent activity, and a quiet details column.
 *  - TeamList: each person's days (full project or specific days), with the
 *    the work / delivery / collection kinds visually distinct.
 *
 * Everything here reuses the existing forms, dialogs, checks and records — no new data.
 */
import * as React from "react";
import Link from "next/link";
import {
  Camera, ChevronDown, ChevronRight, FileText, Mail, Navigation, MoreHorizontal, NotebookPen, Package, PackageCheck, Phone, Plus, PoundSterling, SquareCheck, UsersRound,
  Inbox, Truck,
} from "lucide-react";
import type { Booking, FileCategory, Job, Person } from "@/lib/types";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { JOB_STATUSES, JOB_STATUS_LABEL, canAllocateTo } from "@/lib/derive";
import { JOB_TONE, STATUS_DOT } from "@/components/common/status";
import { cn, firstName, todayKey, addDaysKey } from "@/lib/utils";
import { formatDayShort, relativeDay } from "@/lib/dates";
import { projectTeam, compactDays, dayRuns } from "@/lib/project-team";
import { attentionItems } from "@/lib/project-overview";
import { logisticsBlockedReason, logisticsEnabled, RESPONSIBILITY_LABEL } from "@/lib/logistics";
import { ACCEPT } from "@/lib/files/upload";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { toast } from "@/components/ui/toaster";
import { BTN_QUIET, CallButton, CARD, EASE, FOCUS, SectionHead } from "./project-ui";
import { UploadQueue } from "@/components/files/upload-queue";
import { AddUpdateDialog } from "@/components/updates/add-update";
import { EditDatesDialog, ExtendDialog } from "./extend-project";
import { EditLogisticsDialog } from "./logistics";
import { ProjectActionsMenu } from "./project-actions";
import { projectSchedule } from "@/lib/extensions";

/** One button hierarchy across the workspace: charcoal primary, white secondary, quiet ghost. */
const PRESS = "transition-[background-color,color,box-shadow,transform] duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100";
export const BTN_PRIMARY = `inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-charcoal px-4 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgb(0_0_0/0.12)] hover:bg-charcoal-hover active:bg-charcoal-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:h-9 sm:px-3.5 sm:text-[14px] ${PRESS}`;
export const BTN_SECONDARY = `inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-card px-4 text-[15px] font-semibold text-heading shadow-[0_1px_2px_rgb(16_24_40/0.05)] ring-1 ring-inset ring-line-strong hover:bg-raised-hover hover:ring-[#b9bfc6] active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:px-3.5 sm:text-[14px] ${PRESS}`;
export const BTN_GHOST = `inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[14px] font-medium text-muted-foreground hover:bg-surface-3 hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${PRESS}`;

export type ProjectSection = "overview" | "updates" | "schedule" | "materials" | "documents" | "extras";

const mapsDir = (j: Pick<Job, "siteAddress" | "location">) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(j.siteAddress || j.location)}`;
const tel = (n: string) => `tel:${n.replace(/\s/g, "")}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const LIVE = (j: Pick<Job, "status">) => !["completed", "lost", "quoted"].includes(j.status);

export function dateRange(j: Pick<Job, "startDate" | "endDate">): string | null {
  if (!j.startDate) return null;
  const end = j.endDate ?? j.startDate;
  return end === j.startDate ? formatDayShort(j.startDate) : `${formatDayShort(j.startDate)} – ${formatDayShort(end)}`;
}

/** The project's status as a small pill: tap to change it (if you can). */
export function StatusControl({ job: j }: { job: Job }) {
  const { actions, can } = useStore();
  const editable = can("jobs.write");
  return (
    <label className="relative inline-flex">
      <span className="sr-only">Project status</span>
      <select
        value={j.status}
        disabled={!editable}
        onChange={async (e) => {
          const st = e.target.value as (typeof JOB_STATUSES)[number];
          const res = await actions.setJobStatus(j.id, st);
          toast(res.ok ? `Status: ${JOB_STATUS_LABEL[st]}` : Object.values(res.errors)[0] ?? "Couldn't update", res.ok ? "success" : "error");
        }}
        className={cn(
          "h-8 cursor-pointer appearance-none rounded-full bg-card pl-6 text-[13.5px] font-semibold text-heading shadow-[0_1px_2px_rgb(16_24_40/0.05)] outline-none ring-1 ring-inset ring-line transition-[background-color,box-shadow] duration-150 hover:bg-surface-2 hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-card",
          editable ? "pr-7" : "pr-3",
        )}
      >
        {JOB_STATUSES.map((st) => (
          <option key={st} value={st}>
            {JOB_STATUS_LABEL[st]}
          </option>
        ))}
      </select>
      <span aria-hidden className={cn("pointer-events-none absolute left-2.5 top-1/2 size-[7px] -translate-y-1/2 rounded-full", STATUS_DOT[JOB_TONE[j.status]])} />
      {editable ? <ChevronDown aria-hidden className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-subtle" /> : null}
    </label>
  );
}

/** The people allocated to this project (any day), in the order of their first day. */
function useTeam(j: Job) {
  const { data } = useStore();
  const team = projectTeam(j, data.bookings as Booking[]).filter((t) => t.days.length || t.outside.length);
  const people = new Map(data.people.map((p) => [p.id, p]));
  return team.map((t) => ({ ...t, person: people.get(t.personId) })).filter((t): t is typeof t & { person: Person } => !!t.person);
}

/* ---------------------------------- + Add ---------------------------------- */

type Picked = { files: File[]; category: FileCategory };

/** One "+ Add" for the project: update, photo, team, task, material, document, extra (each only for people allowed). */
export function AddMenu({ job: j, onSection, onAddExtra, className, label = "Add" }: { job: Job; onSection: (s: ProjectSection) => void; onAddExtra: () => void; className?: string; label?: string }) {
  const { can, org, refresh } = useStore();
  const ui = useUI();
  const id = React.useId();
  const [update, setUpdate] = React.useState(false);
  const [picked, setPicked] = React.useState<Picked | null>(null);
  const [logistics, setLogistics] = React.useState(false);
  const pick = (category: FileCategory) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (files.length) setPicked({ files, category });
  };
  const notes = can("notes.write");
  const items: MenuItem[] = [
    ...(notes ? [{ label: "Project update", icon: NotebookPen, hint: "What's been done, with photos", onSelect: () => setUpdate(true) }] : []),
    ...(notes ? [{ label: "Photo", icon: Camera, htmlFor: `${id}-photo` }] : []),
    ...(can("schedule.manage") && canAllocateTo(j) ? [{ label: "Team allocation", icon: UsersRound, onSelect: () => ui.openForm({ form: "team", jobId: j.id }) }] : []),
    ...(logisticsEnabled(org) && can("schedule.manage") && !logisticsBlockedReason(j) ? [{ label: "Delivery or collection", icon: Truck, onSelect: () => setLogistics(true) }] : []),
    ...(can("tasks.write") ? [{ label: "Task", icon: SquareCheck, onSelect: () => ui.openForm({ form: "reminder", title: "", dueDate: addDaysKey(1), customerId: j.customerId, relatedType: "job", relatedId: j.id }) }] : []),
    ...(can("materials.write") ? [{ label: "Material", icon: Package, onSelect: () => ui.openForm({ form: "material", jobId: j.id }) }] : []),
    ...(notes ? [{ label: "Document", icon: FileText, htmlFor: `${id}-doc` }] : []),
    ...(can("finance.read") && can("quotes.write") ? [{ label: "Extra", icon: PoundSterling, hint: "Extra work for the customer to approve", onSelect: onAddExtra }] : []),
  ];
  if (!items.length) return null;
  return (
    <>
      <Menu
        label={`Add to ${j.title}`}
        items={items}
        triggerClassName={className ?? BTN_PRIMARY}
        trigger={
          <>
            <Plus className="size-4" aria-hidden /> {label}
          </>
        }
      />
      {notes ? (
        <>
          <input id={`${id}-photo`} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={pick("progress")} />
          <input id={`${id}-doc`} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1} aria-hidden onChange={pick("other")} />
        </>
      ) : null}
      {update ? <AddUpdateDialog jobId={j.id} jobTitle={j.title} showProgress={!["completed", "lost", "quoted"].includes(j.status)} onClose={() => setUpdate(false)} onSaved={refresh} /> : null}
      {logistics ? <EditLogisticsDialog job={j} onClose={() => setLogistics(false)} /> : null}
      {picked ? (
        <UploadQueue
          target={{ jobId: j.id }}
          files={picked.files}
          defaultCategory={picked.category}
          onClose={() => setPicked(null)}
          onSaved={async () => {
            await refresh();
            onSection(picked.category === "progress" ? "updates" : "documents");
          }}
        />
      ) : null}
    </>
  );
}

/* --------------------------------- Header --------------------------------- */

export function ProjectHeader({ job: j, onSection, onAddExtra, handover, dates, setDates }: { job: Job; onSection: (s: ProjectSection) => void; onAddExtra: () => void; handover?: { label: string; href: string }; dates: boolean; setDates: (open: boolean) => void }) {
  const { data, user } = useStore();
  const ui = useUI();
  const today = todayKey();
  const team = useTeam(j);
  const [extending, setExtending] = React.useState(false);
  const s = projectSchedule(j, data.projectExtensions ?? []);
  const address = j.siteAddress || j.location;
  const admin = user.role === "owner" || user.role === "office";
  const me = data.people.filter((p) => p.userId === user.id).map((p) => p.id);
  // Staff only: a quiet line about their own days. Admins see who's on site in the Team section.
  const mine = admin ? undefined : team.find((t) => me.includes(t.personId));
  const myNext = mine ? [...mine.days, ...mine.outside].filter((d) => d >= today).sort()[0] : undefined;
  const extra: MenuItem[] = [
    ...(j.enquiryId ? [{ label: "Original enquiry", icon: Inbox, onSelect: () => ui.openEnquiry(j.enquiryId!) }] : []),
  ];
  const email = data.customers.find((c) => c.id === j.customerId)?.email;

  return (
    <header aria-label="Project">
      <Link href="/jobs" className="group -ml-1.5 mb-2 hidden h-7 items-center gap-0.5 rounded-md pl-0.5 pr-2 text-[13px] font-medium text-subtle transition-[background-color,color] duration-150 hover:bg-surface-3 hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none lg:inline-flex">
        <ChevronRight className="size-4 rotate-180 transition-transform duration-150 group-hover:-translate-x-0.5 motion-reduce:transition-none" aria-hidden /> Projects
      </Link>
      <div className="flex items-start gap-3">
        <h1 className="min-w-0 flex-1 text-balance text-[26px] font-semibold leading-[1.12] tracking-[-0.03em] text-heading sm:text-[32px]">{j.title}</h1>
        <div className="flex shrink-0 items-center gap-2 sm:pt-0.5">
          {handover ? (
            <Link href={handover.href} className={cn(BTN_SECONDARY, "hidden sm:inline-flex")} data-testid="handover-button">
              <PackageCheck className="size-4 text-muted-foreground" aria-hidden /> {handover.label}
            </Link>
          ) : null}
          <AddMenu job={j} onSection={onSection} onAddExtra={onAddExtra} className={cn(BTN_PRIMARY, "hidden sm:inline-flex")} />
          <ProjectActionsMenu
            job={j}
            onPage
            extra={extra}
            label="Project actions"
            className="grid size-10 place-items-center rounded-lg bg-card text-muted-foreground shadow-[0_1px_2px_rgb(16_24_40/0.05)] ring-1 ring-inset ring-line-strong transition-[background-color,color,transform] duration-150 hover:bg-raised-hover hover:text-heading active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:size-9"
            trigger={<MoreHorizontal className="size-[18px]" aria-hidden />}
          />
        </div>
      </div>

      {/* Status, who and where on one line, each with its one quiet action. */}
      <div className="mt-2.5 flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-1" data-testid="header-facts">
        <div className="flex items-center gap-2">
          <StatusControl job={j} />
          {s.extended ? (
            <span className="text-[13px] font-medium text-muted-foreground">
              Extended +{s.extensionDays} day{s.extensionDays === 1 ? "" : "s"}
            </span>
          ) : null}
        </div>
        <span aria-hidden className="hidden h-4 w-px bg-line-strong sm:block" />
        <div className="flex min-w-0 items-center gap-0.5">
          <button type="button" className="min-w-0 truncate rounded-md px-1 py-0.5 text-left text-[14.5px] font-semibold text-heading transition-colors duration-150 hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:-ml-1" onClick={() => ui.openCustomer(j.customerId)}>
            {j.customerName}
          </button>
          {j.customerPhone ? <IconAction href={tel(j.customerPhone)} label={`Call ${firstName(j.customerName)}`} icon={Phone} /> : null}
          {email ? <IconAction href={`mailto:${email}`} label={`Email ${firstName(j.customerName)}`} icon={Mail} /> : null}
        </div>
        {address ? (
          <>
            <span aria-hidden className="hidden h-4 w-px bg-line-strong sm:block" />
            <div className="flex min-w-0 items-center gap-0.5">
              <span className="min-w-0 truncate pl-1 text-[14.5px] text-muted-foreground sm:pl-0" title={address}>{address}</span>
              <IconAction href={mapsDir(j)} external label="Directions" icon={Navigation} edge />
            </div>
          </>
        ) : null}
      </div>

      {/* Phones: the two actions, big enough to hit on site. */}
      <div className="mt-3.5 flex items-center gap-2 sm:hidden">
        {handover ? (
          <Link href={handover.href} className={cn(BTN_SECONDARY, "flex-1 px-3")} aria-label={handover.label} data-testid="handover-button-phone">
            <PackageCheck className="size-4 text-muted-foreground" aria-hidden /> {handover.label}
          </Link>
        ) : null}
        <AddMenu job={j} onSection={onSection} onAddExtra={onAddExtra} className={cn(BTN_PRIMARY, handover ? "flex-1" : "w-full")} />
      </div>

      {mine ? (
        <p className="mt-3 flex items-center gap-2 text-[14px] text-muted-foreground" data-testid="my-days">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-status-green" />
          <span>
            <span className="font-semibold text-heading">{myNext === today ? "You're on site today" : myNext ? `You're next on site ${relativeDay(myNext, today) === "Tomorrow" ? "tomorrow" : formatDayShort(myNext)}` : "You're on this project"}</span>
            {" · "}Your days: {compactDays(mine, j)}
          </span>
        </p>
      ) : null}

      {dates ? <EditDatesDialog job={j} onClose={() => setDates(false)} onExtend={s.currentEnd && LIVE(j) ? () => (setDates(false), setExtending(true)) : undefined} /> : null}
      {extending && s.currentEnd ? <ExtendDialog job={j} currentEnd={s.currentEnd} onClose={() => setExtending(false)} /> : null}
    </header>
  );
}

/** A quiet icon button with a tooltip (hover and keyboard focus); opens leftwards at the right edge. */
function IconAction({ href, label, icon: Icon, external, edge }: { href: string; label: string; icon: React.ComponentType<{ className?: string }>; external?: boolean; edge?: boolean }) {
  return (
    <a
      href={href}
      aria-label={label}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="group relative grid size-10 shrink-0 place-items-center rounded-lg text-subtle transition-[background-color,color,transform] duration-150 hover:bg-surface-3 hover:text-heading active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:size-8"
    >
      <Icon className="size-4" aria-hidden />
      <span role="tooltip" className={cn("pointer-events-none absolute top-full z-20 mt-1.5 whitespace-nowrap rounded-md bg-charcoal px-2 py-1 text-[12.5px] font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none", edge ? "right-0" : "left-1/2 -translate-x-1/2")}>
        {label}
      </span>
    </a>
  );
}

/* ------------------------------- Section nav ------------------------------- */

export function SectionNav({ sections, value, onChange }: { sections: { value: ProjectSection; label: string; short: string; count?: number }[]; value: ProjectSection; onChange: (s: ProjectSection) => void }) {
  return (
    <>
      {/* Phones: a segmented control, every section visible, no sideways scrolling. */}
      <nav aria-label="Project sections" className="mt-5 grid grid-cols-3 gap-1 rounded-xl bg-surface-3 p-1 sm:hidden">
        {sections.map((t) => {
          const on = value === t.value;
          return (
            <button
              key={t.value}
              type="button"
              aria-current={on ? "page" : undefined}
              onClick={() => onChange(t.value)}
              className={cn(
                "flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-[14px] transition-[background-color,color,box-shadow,transform] duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:transform-none",
                on ? "bg-card font-semibold text-heading shadow-[0_1px_2px_rgb(16_24_40/0.08)] ring-1 ring-black/[0.04]" : "font-medium text-muted-foreground hover:bg-white/50 hover:text-heading active:bg-white/70",
              )}
            >
              <span className="truncate">{t.short}</span>
              {t.count ? <span className={cn("tabular-nums text-[12px] font-medium", on ? "text-muted-foreground" : "text-subtle")}>{t.count}</span> : null}
            </button>
          );
        })}
      </nav>
      {/* Larger screens: rounded tabs; the selected one is a raised white pill. */}
      <div role="tablist" aria-label="Project sections" className="sticky top-0 z-10 -mx-4 mt-5 hidden items-center gap-1 border-b border-line bg-background px-4 py-2 sm:-mx-6 sm:flex sm:px-6 lg:mx-0 lg:px-0">
        {sections.map((t) => {
          const on = value === t.value;
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              id={`tab-${t.value}`}
              aria-selected={on}
              aria-controls="job-tabpanel"
              onClick={() => onChange(t.value)}
              className={cn(
                "flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[14px] outline-none transition-[background-color,color,box-shadow,transform] duration-150 ease-out active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background motion-reduce:transition-none motion-reduce:transform-none",
                on
                  ? "bg-card font-semibold text-heading shadow-[0_1px_2px_rgb(16_24_40/0.06)] ring-1 ring-line-strong"
                  : "font-medium text-muted-foreground hover:bg-black/[0.045] hover:text-heading active:bg-black/[0.07] dark:hover:bg-white/[0.06]",
              )}
            >
              {t.label}
              {t.count ? <span className={cn("tabular-nums text-[12.5px] font-medium", on ? "text-subtle" : "text-subtle")}>{t.count}</span> : null}
            </button>
          );
        })}
      </div>
    </>
  );
}

/* --------------------------------- Overview -------------------------------- */

/** A quiet section: small heading, optional link on the right, no box. */
export function Block({ title, action, children, className, label }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string; label?: string }) {
  return (
    <section className={cn("min-w-0", className)} aria-label={label ?? title}>
      <div className="mb-2 flex min-h-8 items-center justify-between gap-2">
        <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-heading">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function LinkButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[13.5px] font-semibold text-muted-foreground transition-colors hover:bg-surface-3 hover:text-heading">
      {children}
    </button>
  );
}

/** A titled section inside a white surface: sentence-case heading, optional action, consistent padding. */
export function PanelSection({ title, action, count, compact, children, label }: { title: string; action?: React.ReactNode; count?: number; compact?: boolean; children: React.ReactNode; label?: string }) {
  return (
    <section aria-label={label ?? title} className={compact ? "px-4 py-4 sm:px-5" : "px-5 py-5 sm:px-6"}>
      <div className={cn("flex min-h-8 items-center justify-between gap-2", compact ? "mb-2" : "mb-3")}>
        <h2 className={cn("flex items-center gap-2 font-semibold tracking-[-0.01em] text-heading", compact ? "text-[14px]" : "text-[15.5px]")}>
          {title}
          {count ? <span className="min-w-5 rounded-full bg-surface-3 px-1.5 text-center text-[12px] font-semibold leading-5 tabular text-heading">{count}</span> : null}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A compact empty state: one line of explanation and (at most) one action. */
export function EmptyLine({ icon: Icon, text, action }: { icon: React.ComponentType<{ className?: string }>; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
      <span className="flex min-w-0 flex-1 items-center gap-3">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-2 text-subtle ring-1 ring-inset ring-line">
          <Icon className="size-4" />
        </span>
        <span className="text-[14.5px] text-muted-foreground">{text}</span>
      </span>
      {action}
    </div>
  );
}

/* ---------------------------- Team & schedule ---------------------------- */

/** What someone does: trade, and whether they're a subcontractor (and with whom). */
function roleOf(p: Person): string {
  const bits = [p.trade, p.kind === "subcontractor" ? (p.company ? `Subcontractor, ${p.company}` : "Subcontractor") : null, ...(p.responsibilities ?? []).map((r) => RESPONSIBILITY_LABEL[r])].filter(Boolean);
  return bits.join(" · ");
}

/**
 * Everyone on the project, in two groups so it's obvious who's there throughout and who's in for particular days:
 * name, role, their dates and a call button. Today's people are marked. No avatars.
 */
export function TeamList({ job: j }: { job: Job }) {
  const { data, can } = useStore();
  const ui = useUI();
  const team = useTeam(j);
  const manage = can("schedule.manage") && canAllocateTo(j);
  const today = todayKey();
  const live = LIVE(j);
  const end = j.endDate ?? j.startDate;
  const from = j.startDate && j.startDate > today ? j.startDate : today;
  const gaps = live && j.startDate && end && from <= end ? attentionItems({ job: j, bookings: data.bookings as Booking[], tasks: [], materials: [], variations: [], today, logistics: false, money: false, manager: false, handoverStarted: true, fmt: formatDayShort }).find((i) => i.kind === "unassigned") : undefined;
  const [open, setOpen] = React.useState<string | null>(null);
  type M = (typeof team)[number];
  const onToday = (t: M) => live && (t.days.includes(today) || t.outside.includes(today));
  const firstDay = (t: M) => t.days[0] ?? t.outside[0] ?? "";
  const full = team.filter((t) => t.mode === "full").sort((a, b) => a.person.name.localeCompare(b.person.name));
  const days = team.filter((t) => t.mode !== "full").sort((a, b) => firstDay(a).localeCompare(firstDay(b)) || a.person.name.localeCompare(b.person.name));
  const here = team.filter(onToday).length;

  const row = (t: M) => {
    const on = onToday(t);
    const runs = dayRuns(t.days);
    const expanded = open === t.personId;
    const role = roleOf(t.person);
    return (
      <li key={t.personId} className="py-2.5" data-testid="team-member">
        <div className="flex items-start gap-3">
          <span aria-hidden className={cn("mt-[9px] size-1.5 shrink-0 rounded-full", on ? "bg-status-green" : "bg-line-strong")} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[14.5px] font-semibold text-heading">{t.person.name}</span>
              {role ? <span className="text-[13px] text-subtle">{role}</span> : null}
              {on ? <span className="text-[12.5px] font-medium text-good-fg">On site today</span> : null}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13.5px] text-muted-foreground tabular-nums">
              {t.mode === "full" ? (
                <span>{dateRange(j) ?? "Project dates not set"}</span>
              ) : (
                <>
                  <span>{plural(t.days.length, "day")}</span>
                  {t.days.length ? <span aria-hidden>·</span> : null}
                  {t.days.length ? <span>{compactDays(t, j)}</span> : null}
                  {runs.length > 1 ? (
                    <button type="button" onClick={() => setOpen(expanded ? null : t.personId)} aria-expanded={expanded} className={cn("-my-1 inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 text-[13px] font-medium text-muted-foreground hover:bg-surface-3 hover:text-heading", EASE, FOCUS)}>
                      {expanded ? "Hide days" : "Show days"}
                      <ChevronDown className={cn("size-3.5 transition-transform duration-150 motion-reduce:transition-none", expanded && "rotate-180")} aria-hidden />
                    </button>
                  ) : null}
                </>
              )}
            </div>
            {expanded ? (
              <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label={`${t.person.name}'s days`}>
                {runs.map(([a, b]) => (
                  <li key={a} className="rounded-md bg-surface-2 px-2 py-0.5 text-[12.5px] text-foreground ring-1 ring-inset ring-line tabular-nums">
                    {a === b ? formatDayShort(a) : `${formatDayShort(a)} – ${formatDayShort(b)}`}
                  </li>
                ))}
              </ul>
            ) : null}
            {t.outside.length ? (
              <p className="mt-1 text-[13px] text-warn-fg">
                Also booked outside the project dates: {dayRuns(t.outside).map(([a, b]) => (a === b ? formatDayShort(a) : `${formatDayShort(a)}–${formatDayShort(b)}`)).join(", ")}
              </p>
            ) : null}
          </div>
          {t.person.phone ? <CallButton phone={t.person.phone} name={t.person.name} /> : null}
        </div>
      </li>
    );
  };
  const group = (title: string, list: M[], id: string) =>
    list.length ? (
      <div data-testid={id}>
        <h3 className="mt-1 text-[12px] font-semibold uppercase tracking-[0.05em] text-subtle">
          {title} <span className="font-medium tabular-nums">{list.length}</span>
        </h3>
        <ul className="divide-y divide-line">{list.map(row)}</ul>
      </div>
    ) : null;

  return (
    <section className={CARD} aria-label="Project team" data-testid="team-list">
      <SectionHead
        title="Project team"
        meta={team.length ? [plural(team.length, "person").replace("persons", "people"), here ? `${here} on site today` : null].filter(Boolean).join(" · ") : null}
        action={manage ? (
          <button type="button" onClick={() => ui.openForm({ form: "team", jobId: j.id })} className={BTN_QUIET}>
            <UsersRound className="size-3.5" aria-hidden /> {team.length ? "Edit team" : "Allocate team"}
          </button>
        ) : null}
      />
      {team.length ? (
        <div className="flex flex-col gap-3">
          {group("Full project", full, "team-full")}
          {group("Specific days", days, "team-days")}
        </div>
      ) : (
        <p className="text-[14px] font-semibold text-warn-fg">Unassigned</p>
      )}
      {gaps && team.length ? <p className="mt-2 text-[13.5px] text-warn-fg">{gaps.text}</p> : null}
    </section>
  );
}
