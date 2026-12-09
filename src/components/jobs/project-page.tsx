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
import { useRouter } from "next/navigation";
import {
  AlertTriangle, CalendarDays, Camera, ChevronDown, ChevronRight, FileText, Hammer, Mail, MapPin, MoreHorizontal, NotebookPen, Package, PackageCheck, Pencil, Phone, Plus, PoundSterling, SquareCheck, UsersRound,
  Inbox, Truck,
} from "lucide-react";
import type { Booking, FileCategory, Job, Person } from "@/lib/types";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { JOB_STATUSES, JOB_STATUS_LABEL, canAllocateTo } from "@/lib/derive";
import { JOB_TONE, STATUS_DOT } from "@/components/common/status";
import { cn, firstName, todayKey, addDaysKey } from "@/lib/utils";
import { formatDayShort, formatTimeRange, relativeDay } from "@/lib/dates";
import { projectTeam, allocationSummary, dayRuns } from "@/lib/project-team";
import { attentionItems, progressLabel, upcomingDays, type AttentionItem } from "@/lib/project-overview";
import { logisticsBlockedReason, logisticsEnabled, logisticsFor, RESPONSIBILITY_LABEL } from "@/lib/logistics";
import { ACCEPT } from "@/lib/files/upload";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { Avatar } from "@/components/layout/app-shell";
import { UploadQueue } from "@/components/files/upload-queue";
import { AddUpdateDialog } from "@/components/updates/add-update";
import { UpdatesTimeline } from "@/components/updates/updates-timeline";
import { EditDatesDialog, ExtendDialog } from "./extend-project";
import { EditLogisticsDialog, LOGISTICS_ICON } from "./logistics";
import { ProjectActionsMenu } from "./project-actions";
import { projectSchedule } from "@/lib/extensions";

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
        triggerClassName={className ?? "inline-flex h-11 items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-[15px] font-semibold text-charcoal shadow-[0_1px_2px_rgb(16_24_40/0.12)] transition-colors hover:bg-[#ee8f45] lg:h-9 lg:text-[14px]"}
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
      {update ? <AddUpdateDialog jobId={j.id} jobTitle={j.title} onClose={() => setUpdate(false)} onSaved={refresh} /> : null}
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
  const { data, can, user } = useStore();
  const ui = useUI();
  const router = useRouter();
  const today = todayKey();
  const team = useTeam(j);
  const [extending, setExtending] = React.useState(false);
  const s = projectSchedule(j, data.projectExtensions ?? []);
  const range = dateRange(j);
  const progress = progressLabel(j, today);
  const address = j.siteAddress || j.location;
  const me = data.people.filter((p) => p.userId === user.id).map((p) => p.id);
  const mine = team.find((t) => me.includes(t.personId));
  const myNext = mine ? [...mine.days, ...mine.outside].filter((d) => d >= today).sort()[0] : undefined;
  const extra: MenuItem[] = [
    ...(handover ? [{ label: handover.label, icon: PackageCheck, onSelect: () => router.push(handover.href) }] : []),
    ...(j.enquiryId ? [{ label: "Original enquiry", icon: Inbox, onSelect: () => ui.openEnquiry(j.enquiryId!) }] : []),
  ];
  const names = team.map((t) => t.person.name);
  const canDates = can("jobs.write");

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
          <h1 className="mt-2 text-[23px] font-semibold leading-tight tracking-[-0.022em] text-heading sm:text-[26px]">{j.title}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {names.length ? (
            <button type="button" onClick={() => onSection("schedule")} className="hidden rounded-full p-0.5 sm:block" aria-label={`Team: ${names.join(", ")}`}>
              <AvatarStack names={names} />
            </button>
          ) : null}
          <AddMenu job={j} onSection={onSection} onAddExtra={onAddExtra} className="hidden h-9 items-center justify-center gap-1.5 rounded-md bg-primary px-3.5 text-[14px] font-semibold text-charcoal shadow-[0_1px_2px_rgb(16_24_40/0.12)] transition-colors hover:bg-[#ee8f45] sm:inline-flex" />
          <ProjectActionsMenu
            job={j}
            onPage
            extra={extra}
            label="Project actions"
            className="grid size-11 place-items-center rounded-md text-subtle ring-1 ring-inset ring-line-strong transition-colors hover:bg-surface-3 hover:text-heading sm:size-9"
            trigger={<MoreHorizontal className="size-[18px]" aria-hidden />}
          />
        </div>
      </div>

      {/* Who, where, when — each one tap away from what you'd do with it. */}
      <div className="mt-3 flex flex-col gap-2 text-[15px] sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-1.5 lg:text-[14.5px]">
        <span className="flex min-w-0 items-center gap-2">
          <button type="button" className="truncate font-medium text-heading underline-offset-4 hover:underline" onClick={() => ui.openCustomer(j.customerId)}>
            {j.customerName}
          </button>
          {j.customerPhone ? (
            <a href={tel(j.customerPhone)} className="inline-flex h-8 items-center gap-1 rounded-md px-1.5 text-[14px] font-medium text-accent-fg hover:bg-surface-2" aria-label={`Call ${j.customerName}`}>
              <Phone className="size-3.5" aria-hidden /> <span className="sm:hidden">Call {firstName(j.customerName)}</span>
            </a>
          ) : null}
        </span>
        <a
          href={mapsDir(j)}
          target="_blank"
          rel="noopener noreferrer"
          className="group flex min-w-0 items-center gap-2 rounded-md bg-surface-2 px-3 py-2.5 text-foreground sm:bg-transparent sm:p-0"
          aria-label={`Directions to ${address}`}
        >
          <MapPin className="size-4 shrink-0 text-subtle" aria-hidden />
          <span className="min-w-0 flex-1 truncate group-hover:underline group-hover:underline-offset-4">{address}</span>
          <span className="text-[14px] font-semibold text-accent-fg sm:hidden">Directions</span>
        </a>
        <span className="flex items-center gap-2">
          <CalendarDays className="size-4 shrink-0 text-subtle" aria-hidden />
          {range ? <span className="font-medium text-heading">{range}</span> : <span className="text-subtle">No dates yet</span>}
          {progress ? <span className="text-subtle">· {progress}</span> : null}
          {canDates ? (
            <button type="button" onClick={() => setDates(true)} className="grid size-8 place-items-center rounded-md text-subtle hover:bg-surface-2 hover:text-heading" aria-label={range ? "Edit dates" : "Add dates"}>
              <Pencil className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </span>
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
        <AddMenu job={j} onSection={onSection} onAddExtra={onAddExtra} />
      </div>

      {mine ? (
        <p className="mt-3 flex items-center gap-2 rounded-md bg-selected px-3 py-2 text-[14.5px] text-heading" data-testid="my-days">
          <UsersRound className="size-4 shrink-0 text-accent-fg" aria-hidden />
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
              value === t.value ? "bg-charcoal text-white" : "bg-surface-2 text-foreground",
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
              value === t.value ? "text-heading after:absolute after:inset-x-3 after:bottom-[-1px] after:h-[2px] after:bg-charcoal" : "text-subtle hover:text-foreground",
            )}
          >
            {t.label}
            {t.count ? <span className="rounded-full bg-amber-500/15 px-1.5 text-[12.5px] font-semibold tabular text-warn-fg">{t.count}</span> : null}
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
        <h2 className="text-[13.5px] font-semibold uppercase tracking-[0.04em] text-subtle">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function LinkButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-8 items-center gap-1 rounded-md px-1.5 text-[14px] font-semibold text-accent-fg hover:bg-surface-2">
      {children}
    </button>
  );
}

const KIND_STYLE = {
  installation: { icon: Hammer, cls: "bg-copper-500/12 text-[#8a4a12]", label: "Installation" },
  delivery: { icon: LOGISTICS_ICON.delivery, cls: "bg-sky-500/12 text-info-fg", label: "Delivery" },
  waste: { icon: LOGISTICS_ICON.waste, cls: "bg-emerald-500/12 text-good-fg", label: "Collection" },
} as const;

function KindBadge({ kind }: { kind: keyof typeof KIND_STYLE }) {
  const k = KIND_STYLE[kind];
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[12.5px] font-semibold", k.cls)}>
      <k.icon className="size-3.5" aria-hidden /> {k.label}
    </span>
  );
}

export function ProjectOverview({ job: j, onSection, handoverStarted, handover, onEditDates }: { job: Job; onSection: (s: ProjectSection) => void; handoverStarted: boolean; handover?: { label: string; href: string }; onEditDates: () => void }) {
  const { data, can, org, user } = useStore();
  const ui = useUI();
  const today = todayKey();
  const money = can("finance.read");
  const manager = user.role === "owner" || user.role === "office";
  const logisticsOn = logisticsEnabled(org);
  const team = useTeam(j);
  const people = new Map(data.people.map((p) => [p.id, p]));
  const items = attentionItems({
    job: j, bookings: data.bookings as Booking[], tasks: data.tasks, materials: data.materials, variations: data.variations, today,
    logistics: logisticsOn, money, manager, handoverStarted, fmt: formatDayShort,
  });
  const days = LIVE(j) ? upcomingDays(j, data.bookings as Booking[], today, { limit: 5 }) : [];
  const activity = data.updates.some((u) => u.jobId === j.id) || data.files.some((f) => f.jobId === j.id && !f.deletedAt && !f.updateId && (f.category === "progress" || f.category === "completion"));
  const openTasks = data.tasks.filter((t) => t.relatedType === "job" && t.relatedId === j.id && !t.done);
  const toOrder = data.materials.filter((m) => m.jobId === j.id && m.status === "to_order");
  const customer = data.customers.find((c) => c.id === j.customerId);
  const logistics = logisticsFor(data.bookings as Booking[], j.id);
  const manage = can("schedule.manage") && canAllocateTo(j);
  const writeNotes = can("notes.write");
  const firstNames = (ids: string[]) => ids.map((id) => firstName(people.get(id)?.name ?? "Someone")).join(", ");

  const act = (it: AttentionItem): React.ReactNode => {
    switch (it.kind) {
      case "unassigned":
        return manage ? <LinkButton onClick={() => ui.openForm({ form: "team", jobId: j.id })}>Edit team</LinkButton> : null;
      case "no_dates":
        return can("jobs.write") ? <LinkButton onClick={onEditDates}>Add dates</LinkButton> : null;
      case "logistics":
        return <LinkButton onClick={() => onSection("schedule")}>Check</LinkButton>;
      case "overdue_tasks":
      case "materials":
        return <LinkButton onClick={() => onSection("materials")}>View</LinkButton>;
      case "extras":
        return <LinkButton onClick={() => onSection("extras")}>View</LinkButton>;
      case "handover":
        return handover ? (
          <Link href={handover.href} className="inline-flex h-8 items-center rounded-md px-1.5 text-[14px] font-semibold text-accent-fg hover:bg-surface-2">
            Start
          </Link>
        ) : null;
      case "site":
        return can("jobs.write") ? <LinkButton onClick={() => ui.openForm({ form: "project", jobId: j.id })}>Add</LinkButton> : null;
    }
  };

  return (
    <div className="grid gap-x-12 gap-y-9 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-9">
        {items.length ? (
          <Block title="Needs attention">
            <ul className="divide-y divide-line rounded-lg bg-amber-500/[0.06] ring-1 ring-amber-500/20" data-testid="attention">
              {items.map((it) => (
                <li key={it.kind} className="flex items-center gap-3 px-3.5 py-2">
                  <AlertTriangle className="size-4 shrink-0 text-warn-fg" aria-hidden />
                  <span className="min-w-0 flex-1 text-[15px] text-foreground">{it.text}</span>
                  {act(it)}
                </li>
              ))}
            </ul>
          </Block>
        ) : null}

        {days.length ? (
          <Block title="Coming up" action={<LinkButton onClick={() => onSection("schedule")}>Full schedule <ChevronRight className="size-4" aria-hidden /></LinkButton>}>
            <ol className="divide-y divide-line" data-testid="coming-up">
              {days.map((d) => (
                <li key={d.date} className="flex gap-4 py-2.5">
                  <span className={cn("w-[92px] shrink-0 pt-0.5 text-[14.5px] font-semibold", d.date === today ? "text-accent-fg" : "text-heading")}>{relativeDay(d.date, today)}</span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    {d.personIds.length ? (
                      <span className="flex min-w-0 items-center gap-2">
                        <KindBadge kind="installation" />
                        <span className="truncate text-[15px] text-foreground">{firstNames(d.personIds)}</span>
                      </span>
                    ) : d.unassigned ? (
                      <span className="flex items-center gap-2">
                        <KindBadge kind="installation" />
                        <span className="text-[15px] font-semibold text-warn-fg">Unassigned</span>
                      </span>
                    ) : null}
                    {d.logistics.map((b) => (
                      <span key={b.id} className="flex min-w-0 items-center gap-2">
                        <KindBadge kind={b.kind === "waste" ? "waste" : "delivery"} />
                        <span className="truncate text-[15px] text-foreground">
                          {b.startTime ? <span className="tabular">{formatTimeRange(b.startTime, b.endTime)} · </span> : null}
                          {b.personIds.length ? firstNames(b.personIds) : <span className="font-semibold text-warn-fg">Unassigned</span>}
                        </span>
                      </span>
                    ))}
                    {d.entries.map((b) => (
                      <span key={b.id} className="flex min-w-0 items-center gap-2 text-[15px]">
                        <CalendarDays className="size-4 shrink-0 text-subtle" aria-hidden />
                        <span className="truncate">
                          {b.title}
                          {b.personIds.length ? <span className="text-muted-foreground"> · {firstNames(b.personIds)}</span> : null}
                        </span>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ol>
          </Block>
        ) : null}

        <Block
          title="Recent activity"
          action={activity ? <LinkButton onClick={() => onSection("updates")}>View all <ChevronRight className="size-4" aria-hidden /></LinkButton> : null}
        >
          {activity ? (
            <UpdatesTimeline job={j} limit={3} withPhotos />
          ) : (
            <p className="text-[15px] text-muted-foreground">
              Nothing yet.{writeNotes ? " Use + Add for the first update or photo from site." : ""}
            </p>
          )}
        </Block>
      </div>

      {/* The quiet details column: who, contact, site, what's outstanding, value. */}
      <aside className="flex min-w-0 flex-col gap-8 lg:border-l lg:border-line lg:pl-8">
        <Block title="Team" action={manage ? <LinkButton onClick={() => ui.openForm({ form: "team", jobId: j.id })}>{team.length ? "Edit team" : "Allocate team"}</LinkButton> : null}>
          {team.length ? (
            <ul className="flex flex-col gap-2.5" data-testid="overview-team">
              {team.map((t) => (
                <li key={t.personId} className="flex items-center gap-3">
                  <Avatar name={t.person.name} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium text-heading">{t.person.name}</span>
                    <span className="block truncate text-[13.5px] text-subtle">{allocationSummary(t, formatDayShort)}</span>
                  </span>
                  {t.person.phone ? (
                    <a href={tel(t.person.phone)} className="grid size-10 place-items-center rounded-md text-subtle hover:bg-surface-2 hover:text-heading" aria-label={`Call ${t.person.name}`}>
                      <Phone className="size-4" aria-hidden />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[15px] font-semibold text-warn-fg">Unassigned</p>
          )}
        </Block>

        {logisticsOn && (logistics.delivery || logistics.waste || (can("schedule.manage") && !logisticsBlockedReason(j))) ? (
          <Block title="Delivery & collection" action={<LinkButton onClick={() => onSection("schedule")}>Details</LinkButton>}>
            <ul className="flex flex-col gap-2">
              {(["delivery", "waste"] as const).map((k) => {
                const b = logistics[k];
                return (
                  <li key={k} className="flex min-w-0 items-center gap-2 text-[14.5px]">
                    <KindBadge kind={k} />
                    {b ? (
                      <span className="truncate">
                        <span className="font-medium text-heading">{formatDayShort(b.date)}</span>
                        {b.personIds.length ? <span className="text-muted-foreground"> · {firstNames(b.personIds)}</span> : <span className="font-semibold text-warn-fg"> · Unassigned</span>}
                      </span>
                    ) : (
                      <span className="text-subtle">Not booked</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Block>
        ) : null}

        {j.accessNote || j.sharedNotes || j.what3words ? (
          <Block title="Site & access" action={<LinkButton onClick={() => onSection("schedule")}>Details</LinkButton>}>
            {j.accessNote ? <p className="whitespace-pre-wrap text-[15px] leading-snug text-foreground">{j.accessNote}</p> : null}
            {j.sharedNotes ? <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-[14.5px] leading-snug text-muted-foreground">{j.sharedNotes}</p> : null}
            {j.what3words ? (
              <a href={`https://what3words.com/${encodeURIComponent(j.what3words)}`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[14.5px] font-semibold text-[#c8161d] hover:underline">
                {"///"}
                {j.what3words}
              </a>
            ) : null}
          </Block>
        ) : null}

        {openTasks.length || toOrder.length ? (
          <Block title="Tasks & materials" action={<LinkButton onClick={() => onSection("materials")}>Open</LinkButton>}>
            <p className="text-[15px] text-foreground">
              {[openTasks.length ? `${openTasks.length} open task${openTasks.length === 1 ? "" : "s"}` : null, toOrder.length ? `${toOrder.length} material${toOrder.length === 1 ? "" : "s"} to order` : null].filter(Boolean).join(" · ")}
            </p>
          </Block>
        ) : null}

        {customer?.email || j.customerPhone ? (
          <Block title="Customer">
            <p className="text-[15px] font-medium text-heading">{j.customerName}</p>
            <div className="mt-1 flex flex-col gap-0.5 text-[14.5px]">
              {j.customerPhone ? (
                <a href={tel(j.customerPhone)} className="inline-flex items-center gap-2 text-foreground hover:text-accent-fg">
                  <Phone className="size-3.5 text-subtle" aria-hidden /> {j.customerPhone}
                </a>
              ) : null}
              {customer?.email ? (
                <a href={`mailto:${customer.email}`} className="inline-flex min-w-0 items-center gap-2 text-foreground hover:text-accent-fg">
                  <Mail className="size-3.5 shrink-0 text-subtle" aria-hidden /> <span className="truncate">{customer.email}</span>
                </a>
              ) : null}
            </div>
          </Block>
        ) : null}
      </aside>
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

