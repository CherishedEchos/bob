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
 *    installation / delivery / collection kinds visually distinct.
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
import { projectTeam, allocationSummary, dayRuns } from "@/lib/project-team";
import { attentionItems } from "@/lib/project-overview";
import { logisticsBlockedReason, logisticsEnabled, RESPONSIBILITY_LABEL } from "@/lib/logistics";
import { ACCEPT } from "@/lib/files/upload";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { Avatar } from "@/components/layout/app-shell";
import { UploadQueue } from "@/components/files/upload-queue";
import { AddUpdateDialog } from "@/components/updates/add-update";
import { EditDatesDialog, ExtendDialog } from "./extend-project";
import { EditLogisticsDialog } from "./logistics";
import { ProjectActionsMenu } from "./project-actions";
import { projectSchedule } from "@/lib/extensions";

/** One button hierarchy across the workspace: charcoal primary, white secondary, quiet ghost. */
export const BTN_PRIMARY = "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-md bg-charcoal px-4 text-[15px] font-semibold text-white transition-colors hover:bg-charcoal-hover active:bg-charcoal-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:h-9 sm:px-3.5 sm:text-[14px]";
export const BTN_SECONDARY = "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-md bg-card px-4 text-[15px] font-semibold text-heading ring-1 ring-inset ring-line-strong transition-colors hover:bg-raised-hover hover:ring-[#b9bfc6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:px-3.5 sm:text-[14px]";
export const BTN_GHOST = "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-[14px] font-medium text-muted-foreground transition-colors hover:bg-surface-3 hover:text-heading";

export type ProjectSection = "overview" | "updates" | "schedule" | "materials" | "documents" | "extras";

const mapsDir = (j: Pick<Job, "siteAddress" | "location">) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(j.siteAddress || j.location)}`;
const tel = (n: string) => `tel:${n.replace(/\s/g, "")}`;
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
          "h-8 cursor-pointer appearance-none rounded-full bg-surface-2 pl-6 text-[13.5px] font-medium text-foreground outline-none transition-colors hover:bg-surface-3 focus-visible:ring-2 focus-visible:ring-copper-500/70 disabled:cursor-default disabled:hover:bg-surface-2",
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

function AvatarStack({ names, max = 4, size = 30 }: { names: string[]; max?: number; size?: number }) {
  const shown = names.slice(0, max);
  return (
    <span className="flex items-center">
      {shown.map((n, i) => (
        <span key={n + i} className={cn("rounded-full ring-2 ring-background", i && "-ml-1")} title={n}>
          <Avatar name={n} size={size} />
        </span>
      ))}
      {names.length > max ? (
        <span className="-ml-1 grid place-items-center rounded-full bg-surface-3 text-[12px] font-semibold text-muted-foreground ring-2 ring-background" style={{ width: size, height: size }}>
          +{names.length - max}
        </span>
      ) : null}
    </span>
  );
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
  const me = data.people.filter((p) => p.userId === user.id).map((p) => p.id);
  const mine = team.find((t) => me.includes(t.personId));
  const myNext = mine ? [...mine.days, ...mine.outside].filter((d) => d >= today).sort()[0] : undefined;
  const extra: MenuItem[] = [
    ...(j.enquiryId ? [{ label: "Original enquiry", icon: Inbox, onSelect: () => ui.openEnquiry(j.enquiryId!) }] : []),
  ];
  const names = team.map((t) => t.person.name);
  const email = data.customers.find((c) => c.id === j.customerId)?.email;

  return (
    <header aria-label="Project">
      <Link href="/jobs" className="mb-2 hidden h-8 items-center gap-1 rounded-md pr-2 text-[14px] font-medium text-subtle hover:text-foreground lg:inline-flex">
        <ChevronRight className="size-4 rotate-180" aria-hidden /> Projects
      </Link>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusControl job={j} />
            {s.extended ? (
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[13px] font-medium text-amber-800">
                Extended +{s.extensionDays} day{s.extensionDays === 1 ? "" : "s"}
              </span>
            ) : null}
          </div>
          <h1 className="mt-2.5 text-[24px] font-semibold leading-[1.15] tracking-[-0.026em] text-heading sm:text-[30px]">{j.title}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {names.length ? (
            <button type="button" onClick={() => onSection("schedule")} className="hidden rounded-full p-0.5 sm:block" aria-label={`Team: ${names.join(", ")}`}>
              <AvatarStack names={names} />
            </button>
          ) : null}
          {handover ? (
            <Link href={handover.href} className={cn(BTN_SECONDARY, "hidden sm:inline-flex")} data-testid="handover-button">
              <PackageCheck className="size-4" aria-hidden /> {handover.label}
            </Link>
          ) : null}
          <AddMenu job={j} onSection={onSection} onAddExtra={onAddExtra} className={cn(BTN_PRIMARY, "hidden sm:inline-flex")} />
          <ProjectActionsMenu
            job={j}
            onPage
            extra={extra}
            label="Project actions"
            className="grid size-11 place-items-center rounded-md bg-card text-muted-foreground ring-1 ring-inset ring-line-strong transition-colors hover:bg-raised-hover hover:text-heading sm:size-9"
            trigger={<MoreHorizontal className="size-[18px]" aria-hidden />}
          />
        </div>
      </div>

      {/* Who and where: each one tap away from what you'd do with it (call, email, directions). */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-stretch sm:gap-0 sm:divide-x sm:divide-line" data-testid="header-facts">
        <div className="flex min-w-0 items-center justify-between gap-3 sm:justify-start sm:pr-6">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium text-subtle">Customer</div>
            <button type="button" className="block max-w-full truncate text-left text-[15px] font-semibold text-heading underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm" onClick={() => ui.openCustomer(j.customerId)}>
              {j.customerName}
            </button>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {j.customerPhone ? <IconAction href={tel(j.customerPhone)} label={`Call ${firstName(j.customerName)}`} icon={Phone} /> : null}
            {email ? <IconAction href={`mailto:${email}`} label={`Email ${firstName(j.customerName)}`} icon={Mail} /> : null}
          </div>
        </div>
        <div className="flex min-w-0 items-center justify-between gap-3 border-t border-line pt-3 sm:justify-start sm:border-t-0 sm:pl-6 sm:pt-0">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium text-subtle">Site</div>
            <div className="truncate text-[15px] text-heading" title={address}>{address}</div>
          </div>
          <IconAction href={mapsDir(j)} external label="Directions" icon={Navigation} edge />
        </div>
      </div>

      {/* Phones: the team and the one add button, big enough to hit on site. */}
      <div className="mt-3 flex items-center gap-3 sm:hidden">
        <button type="button" onClick={() => onSection("schedule")} className="flex min-w-0 flex-1 items-center gap-2 text-left text-[14.5px]">
          {names.length ? (
            <>
              <AvatarStack names={names} max={3} size={28} />
              <span className="truncate text-muted-foreground">{names.map((n) => firstName(n)).join(", ")}</span>
            </>
          ) : (
            <span className="font-semibold text-warn-fg">Unassigned</span>
          )}
        </button>
        {handover ? (
          <Link href={handover.href} className={cn(BTN_SECONDARY, "px-3")} aria-label={handover.label} data-testid="handover-button-phone">
            <PackageCheck className="size-4" aria-hidden /> Handover
          </Link>
        ) : null}
        <AddMenu job={j} onSection={onSection} onAddExtra={onAddExtra} />
      </div>

      {mine ? (
        <p className="mt-4 flex items-center gap-2.5 rounded-md bg-card px-3.5 py-2.5 text-[14.5px] text-heading ring-1 ring-inset ring-line" data-testid="my-days">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-primary" />
          <span>
            {myNext === today ? <strong className="font-semibold">You&apos;re on site today.</strong> : myNext ? <strong className="font-semibold">You&apos;re next on site {relativeDay(myNext, today).toLowerCase().startsWith("tomorrow") ? "tomorrow" : formatDayShort(myNext)}.</strong> : <strong className="font-semibold">You&apos;re on this project.</strong>}{" "}
            <span className="text-muted-foreground">Your days: {allocationSummary(mine, formatDayShort).replace(/^\d+ days?: /, "")}</span>
          </span>
        </p>
      ) : null}

      {dates ? <EditDatesDialog job={j} onClose={() => setDates(false)} onExtend={s.currentEnd && LIVE(j) ? () => (setDates(false), setExtending(true)) : undefined} /> : null}
      {extending && s.currentEnd ? <ExtendDialog job={j} currentEnd={s.currentEnd} onClose={() => setExtending(false)} /> : null}
    </header>
  );
}

/** A 36px bordered icon button with a tooltip (hover and keyboard focus); opens leftwards at the right edge. */
function IconAction({ href, label, icon: Icon, external, edge }: { href: string; label: string; icon: React.ComponentType<{ className?: string }>; external?: boolean; edge?: boolean }) {
  return (
    <a
      href={href}
      aria-label={label}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="group relative grid size-10 shrink-0 place-items-center rounded-md bg-card text-muted-foreground ring-1 ring-inset ring-line-strong transition-colors duration-150 hover:bg-surface-2 hover:text-heading active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:size-9"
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
      {/* Phones: short names in a tidy grid — no sideways scrolling. */}
      <nav aria-label="Project sections" className="mt-5 grid grid-cols-6 gap-1.5 sm:hidden">
        {sections.map((t, i) => (
          <button
            key={t.value}
            type="button"
            aria-current={value === t.value ? "page" : undefined}
            onClick={() => onChange(t.value)}
            className={cn(
              "flex h-11 items-center justify-center gap-1.5 rounded-md px-2 text-[14.5px] font-medium transition-colors",
              sections.length === 6 || (sections.length === 5 && i < 3) ? "col-span-2" : "col-span-3",
              value === t.value ? "bg-charcoal text-white" : "bg-card text-foreground ring-1 ring-inset ring-line",
            )}
          >
            <span className="truncate">{t.short}</span>
            {t.count ? <span className={cn("tabular text-[12.5px]", value === t.value ? "text-white/70" : "text-subtle")}>{t.count}</span> : null}
          </button>
        ))}
      </nav>
      <div role="tablist" aria-label="Project sections" className="sticky top-0 z-10 -mx-4 mt-6 hidden gap-1 border-b border-line bg-background/95 px-4 backdrop-blur-xl sm:-mx-6 sm:flex sm:px-6 lg:mx-0 lg:px-0">
        {sections.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            id={`tab-${t.value}`}
            aria-selected={value === t.value}
            aria-controls="job-tabpanel"
            onClick={() => onChange(t.value)}
            className={cn(
              "relative flex h-11 shrink-0 items-center gap-1.5 px-3 text-[14.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              value === t.value ? "font-semibold text-heading after:absolute after:inset-x-3 after:bottom-[-1px] after:h-[2px] after:rounded-full after:bg-charcoal" : "text-subtle hover:text-heading",
            )}
          >
            {t.label}
            {t.count ? <span className={cn("min-w-5 rounded-full px-1.5 text-center text-[12px] font-semibold leading-5 tabular", value === t.value ? "bg-charcoal text-white" : "bg-surface-3 text-heading")}>{t.count}</span> : null}
          </button>
        ))}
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

/** Everyone on the project: their days, what they do, how to reach them. */
export function TeamList({ job: j }: { job: Job }) {
  const { data, can } = useStore();
  const ui = useUI();
  const team = useTeam(j);
  const manage = can("schedule.manage") && canAllocateTo(j);
  const today = todayKey();
  const end = j.endDate ?? j.startDate;
  const from = j.startDate && j.startDate > today ? j.startDate : today;
  const gaps = LIVE(j) && j.startDate && end && from <= end ? attentionItems({ job: j, bookings: data.bookings as Booking[], tasks: [], materials: [], variations: [], today, logistics: false, money: false, manager: false, handoverStarted: true, fmt: formatDayShort }).find((i) => i.kind === "unassigned") : undefined;
  return (
    <Block title="Installation team" label="Project team" action={manage ? <Button size="sm" variant="secondary" onClick={() => ui.openForm({ form: "team", jobId: j.id })}><UsersRound /> {team.length ? "Edit team" : "Allocate team"}</Button> : null}>
      {team.length ? (
        <ul className="divide-y divide-line" data-testid="team-list">
          {team.map((t) => (
            <li key={t.personId} className="flex items-center gap-3 py-3">
              <Avatar name={t.person.name} size={36} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[15.5px] font-semibold text-heading">{t.person.name}</span>
                  {(t.person.responsibilities ?? []).map((r) => (
                    <span key={r} className="rounded bg-surface-2 px-1.5 text-[12.5px] font-medium text-muted-foreground">{RESPONSIBILITY_LABEL[r]}</span>
                  ))}
                </span>
                <span className="mt-0.5 block text-[14.5px] text-foreground">
                  {t.mode === "full" ? <span className="font-medium">Full project</span> : <span className="font-medium">Specific days</span>}
                  <span className="text-muted-foreground"> · {t.mode === "full" ? dateRange(j) : allocationSummary(t, formatDayShort).replace(/^\d+ days?: /, "")}</span>
                </span>
                {t.outside.length ? (
                  <span className="mt-0.5 block text-[13.5px] font-medium text-warn-fg">
                    Also booked outside the project dates: {dayRuns(t.outside).map(([a, b]) => (a === b ? formatDayShort(a) : `${formatDayShort(a)}–${formatDayShort(b)}`)).join(", ")}
                  </span>
                ) : null}
              </span>
              {t.person.phone ? (
                <Button asChild size="sm" variant="ghost">
                  <a href={tel(t.person.phone)} aria-label={`Call ${t.person.name}`}>
                    <Phone /> <span className="hidden sm:inline">Call</span>
                  </a>
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-2 text-[15px] font-semibold text-warn-fg">Unassigned</p>
      )}
      {gaps && team.length ? <p className="mt-1 text-[14.5px] text-warn-fg">{gaps.text}</p> : null}
    </Block>
  );
}

