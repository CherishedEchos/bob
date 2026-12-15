"use client";

/**
 * Overview — the owner's command centre. In order of importance:
 *  1. Your business at a glance: six figures, each opening the list behind it.
 *  2. Needs attention: real issues only (replies, overdue tasks and invoices,
 *     late deliveries, projects near their scheduled finish with open work).
 *  3. Today's work and Coming up, side by side on a wide screen.
 * Everything comes from the same records, calculations and permissions as the
 * rest of the workspace (see src/lib/dashboard.ts). Money only for Admins.
 */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight, ArrowUpRight, CalendarClock, CalendarDays, CalendarOff, Check, CheckCircle2, CheckSquare, ChevronRight, HardHat, Package, Play, PoundSterling, TrendingUp, Truck, UsersRound,
  type LucideIcon,
} from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { useBob } from "@/lib/bob/provider";
import { prime, stopSpeaking } from "@/lib/voice/speech-output";
import { addDays, formatTimeRange } from "@/lib/dates";
import { byStartTime, jobTown, liveAbsence } from "@/lib/diary";
import { bookingEndDate } from "@/lib/schedule";
import { businessGlance, needsAttention, type AttentionItem } from "@/lib/dashboard";
import type { Booking, Task } from "@/lib/types";
import { cn, daysFromToday, gbp, todayKey } from "@/lib/utils";
import { toast } from "@/components/ui/toaster";
import { PeopleStack, jobTone } from "@/components/common/people";
import { usePriorityAction } from "@/components/common/priority-card";
import { firstName } from "@/components/diary/shared";
import { bookingLabel } from "@/lib/schedule";
import { LOGISTICS_ICON } from "@/components/jobs/logistics";
import { LOGISTICS_SHORT, logisticsEnabled } from "@/lib/logistics";

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};
const longDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const dayName = (d: string, today: string) => (d === addDays(today, 1) ? "Tomorrow" : new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long" }));
const onDay = (b: Pick<Booking, "date" | "endDate">, d: string) => b.date <= d && bookingEndDate(b) >= d;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/**
 * One row per piece of work: a project booked for several people at the same
 * time (one allocation each) shows once, with everyone on it.
 */
function groupWork(list: Booking[]): Booking[] {
  const out = new Map<string, Booking>();
  for (const b of list) {
    const k = b.jobId ? [b.jobId, b.kind ?? "", b.taskId ?? "", b.title ?? "", b.startTime ?? "", b.endTime ?? ""].join("|") : b.id;
    const prev = out.get(k);
    out.set(k, prev ? { ...prev, personIds: [...new Set([...prev.personIds, ...b.personIds])] } : b);
  }
  return [...out.values()];
}
const HEAD_LINK = "inline-flex h-9 items-center gap-1 rounded-md px-2 text-[14px] font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-heading";

export default function HomePage() {
  const { data, can, user, org } = useStore();
  const ui = useUI();
  const bob = useBob();
  const router = useRouter();
  const today = todayKey();
  const jobs = new Map(data.jobs.map((j) => [j.id, j]));
  const people = new Map(data.people.map((p) => [p.id, p]));
  const manage = can("schedule.manage");
  const finance = can("finance.read");
  const schedule = can("schedule.read");
  const name = /^(owner|office|site team)$/i.test(user.name) ? "" : `, ${firstName(user.name)}`;

  const g = businessGlance(data, { includeFinance: finance, today });
  const attention = needsAttention(data, { includeFinance: finance, today });

  // Today's work (or, on a quiet day, the next day with work booked).
  const todays = data.bookings.filter((b) => onDay(b, today)).sort(byStartTime);
  const nextDay = todays.length ? null : [1, 2, 3, 4, 5, 6, 7].map((n) => addDays(today, n)).find((d) => data.bookings.some((b) => onDay(b, d)));
  const shownDay = todays.length ? today : nextDay;
  const shown = shownDay ? groupWork(data.bookings.filter((b) => onDay(b, shownDay)).sort(byStartTime)) : [];

  // Coming up: the next few days (not today) and holidays.
  const nextDays = [1, 2, 3].map((n) => addDays(today, n)).map((d) => ({ d, list: groupWork(data.bookings.filter((b) => onDay(b, d)).sort(byStartTime)) }));
  const holidays = data.absences.filter((a) => liveAbsence(a) && a.endDate >= today && a.startDate <= addDays(today, 21)).sort((a, b) => a.startDate.localeCompare(b.startDate)).slice(0, 4);

  // A project's work opens its project page (the same /jobs/[id] route as everywhere else) — never an editor.
  // Diary entries that aren't on a project keep their own detail: the entry for Admins, that day's diary for Staff.
  const openItem = (b: Booking) => {
    if (b.jobId && jobs.has(b.jobId)) return ui.openJob(b.jobId);
    if (b.title && manage) return ui.openForm({ form: "entry", bookingId: b.id });
    router.push(b.date === today ? "/week" : `/week?d=${b.date}`);
  };
  const itemLabel = (b: Booking) => {
    const job = b.jobId ? jobs.get(b.jobId) : undefined;
    return `${job ? "Open project" : "Open calendar entry"}: ${bookingLabel(b, job)}`;
  };
  const hearBriefing = () => {
    prime();
    stopSpeaking();
    ui.setAssistantOpen(true);
    void bob.send("Hear today's briefing", "text", { speak: true });
  };

  const { live, pipeline, money, tasks, materials, team } = g;
  const cards: MetricProps[] = [
    {
      id: "live",
      icon: HardHat,
      label: "Live projects",
      value: String(live.total),
      sub: live.total ? `${live.inProgress} in progress` : "No live projects",
      href: "/jobs",
      bar: [
        { label: "in progress", n: live.byStatus.inProgress, tone: "bg-charcoal" },
        { label: "snagging", n: live.byStatus.snagging, tone: "bg-copper-500" },
        { label: "scheduled", n: live.byStatus.scheduled, tone: "bg-[#9aa0a6]" },
        { label: "awaiting deposit", n: live.byStatus.awaitingDeposit, tone: "bg-[#d4d6d9]" },
      ],
    },
    {
      id: "pipeline",
      icon: TrendingUp,
      label: "Sales pipeline",
      value: String(pipeline.total),
      sub: pipeline.total ? "open enquiries and tenders" : "No open enquiries or tenders",
      status: pipeline.awaitingReply ? { tone: "warn", text: `${pipeline.awaitingReply} awaiting reply` } : undefined,
      href: pipeline.awaitingReply ? "/enquiries?tab=inbox" : pipeline.toPrice ? "/pricing?tab=to_price" : "/pricing",
      bar: [
        { label: "enquiries", n: pipeline.awaitingReply + pipeline.enquiriesInProgress, tone: "bg-[#9aa0a6]" },
        { label: "to price", n: pipeline.toPrice, tone: "bg-copper-500" },
        { label: "priced", n: pipeline.priced, tone: "bg-charcoal" },
      ],
    },
    ...(money
      ? [
          {
            id: "money",
            icon: PoundSterling,
            label: "Money owed",
            value: gbp(money.owed),
            sub: money.outstanding ? `across ${plural(money.outstanding, "invoice")}` : "No invoices outstanding",
            status: money.overdue ? { tone: "danger", text: `${gbp(money.overdue)} overdue` } : money.outstanding ? { tone: "ok", text: "Nothing overdue" } : undefined,
            href: money.overdue ? "/invoices?filter=overdue" : "/invoices?filter=outstanding",
            bar: [
              { label: "overdue", n: money.overdue, tone: "bg-[color:var(--color-danger-fg)]", text: gbp(money.overdue) },
              { label: "not yet due", n: money.owed - money.overdue, tone: "bg-charcoal", text: gbp(money.owed - money.overdue) },
            ],
          } satisfies MetricProps,
        ]
      : []),
    {
      id: "tasks",
      icon: CheckSquare,
      label: "Tasks",
      value: String(tasks.open),
      sub: tasks.open ? (tasks.dueToday ? `outstanding · ${tasks.dueToday} due today` : "outstanding") : "Nothing outstanding",
      status: tasks.overdue ? { tone: "danger", text: `${tasks.overdue} overdue` } : tasks.open ? { tone: "ok", text: "None overdue" } : undefined,
      href: "/tasks",
      bar: [
        { label: "overdue", n: tasks.overdue, tone: "bg-[color:var(--color-danger-fg)]" },
        { label: "due today", n: tasks.dueToday, tone: "bg-copper-500" },
        { label: "later", n: tasks.open - tasks.overdue - tasks.dueToday, tone: "bg-[#d4d6d9]" },
      ],
    },
    {
      id: "materials",
      icon: Package,
      label: "Materials",
      value: String(materials.toOrder),
      sub: materials.toOrder ? `to order${materials.ordered ? ` · ${materials.ordered} on order` : ""}` : materials.ordered ? `Nothing to order · ${materials.ordered} on order` : "Nothing to order",
      status: materials.overdueDeliveries
        ? { tone: "danger", text: `${plural(materials.overdueDeliveries, "delivery", "deliveries")} late` }
        : materials.neededSoon
          ? { tone: "warn", text: `${materials.neededSoon} needed within 3 days` }
          : undefined,
      href: materials.toOrder || !materials.ordered ? "/materials?status=to_order" : "/materials?status=ordered",
      bar: [
        { label: "to order", n: materials.toOrder, tone: "bg-copper-500" },
        { label: "on order", n: materials.ordered - materials.overdueDeliveries, tone: "bg-[#9aa0a6]" },
        { label: "late", n: materials.overdueDeliveries, tone: "bg-[color:var(--color-danger-fg)]" },
      ],
    },
    ...(schedule
      ? [
          {
            id: "team",
            icon: UsersRound,
            label: "Team today",
            value: String(team.working),
            of: team.total ? `of ${team.total}` : undefined,
            sub: team.total ? "working today" : "No team members yet",
            status: team.off ? { tone: "neutral", text: `${team.off} off` } : undefined,
            href: "/week",
            bar: [
              { label: "working", n: team.working, tone: "bg-charcoal" },
              { label: "off", n: team.off, tone: "bg-violet-400" },
              { label: "unallocated", n: team.unallocated, tone: "bg-[#d4d6d9]" },
            ],
          } satisfies MetricProps,
        ]
      : []),
  ];

  const summary = [
    todays.length ? `${plural(groupWork(todays).length, "job")} on today` : "Nothing booked today",
    attention.length ? `${plural(attention.length, "thing")} ${attention.length === 1 ? "needs" : "need"} attention` : "nothing needs your attention",
  ].join(", ");

  return (
    <div className="flex flex-col gap-7 lg:gap-8">
      {/* Greeting: who, what day, and the spoken briefing */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-[15px] font-medium text-subtle">{longDate(today)}</p>
          <h1 className="t-page mt-1">
            {greeting()}
            {name}.
          </h1>
          <p className="mt-1.5 text-[16px] text-muted-foreground">{summary}.</p>
        </div>
        {/* Desktop only: on phones the orange microphone in the bottom bar is the way to Bob. */}
        <button type="button" onClick={hearBriefing} className="hidden h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-card px-3.5 text-[14.5px] font-medium text-foreground ring-1 ring-inset ring-line-strong transition-colors hover:bg-raised-hover hover:ring-[#b9bfc6] lg:flex">
          <Play className="size-4 text-copper-500" strokeWidth={2} aria-hidden /> Hear today&apos;s briefing
        </button>
      </header>

      {/* 1. Your business at a glance */}
      <section aria-labelledby="glance-h">
        <h2 id="glance-h" className="t-section mb-3">
          Your business at a glance
        </h2>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-6" data-testid="glance">
          {cards.map((c, i) => (
            <MetricCard key={c.id} {...c} span={spanFor(i, cards.length)} />
          ))}
        </div>
      </section>

      {/* 2. Needs attention */}
      <NeedsAttention items={attention} />

      {/* 3. Today's work and Coming up */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section aria-labelledby="today-h" className="panel overflow-hidden" data-testid="today">
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 sm:px-6">
            <h2 id="today-h" className="t-section">
              {shownDay === today ? "Today's work" : shownDay ? `Next up: ${dayName(shownDay, today)}` : "Today's work"}
            </h2>
            <Link href="/week" className={HEAD_LINK}>
              View calendar <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          {shown.length ? (
            <ul className="divide-y divide-line">
              {shown.map((b) => {
                const job = jobs.get(b.jobId);
                const who = b.personIds.map((id) => people.get(id)).filter(Boolean) as NonNullable<ReturnType<typeof people.get>>[];
                const tone = jobTone(b.jobId);
                return (
                  <li key={b.id}>
                    <button type="button" onClick={() => openItem(b)} aria-label={itemLabel(b)} className="group flex w-full items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-surface-2 sm:px-6">
                      <span aria-hidden className={cn("h-11 w-1 shrink-0 rounded-full", who.length ? tone.bar : "bg-warning")} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold tabular text-subtle">{formatTimeRange(b.startTime, b.endTime)}</span>
                        <span className="block truncate text-[16px] font-semibold leading-snug text-heading">{bookingLabel(b, job)}</span>
                        <span className="block truncate text-[14px] text-muted-foreground">
                          {job?.customerName}
                          {jobTown(job) ? ` · ${jobTown(job)}` : ""}
                          <span className="sm:hidden"> · {who.length ? who.map((p) => firstName(p.name)).join(", ") : <span className="font-medium text-warn-fg">Unassigned</span>}</span>
                        </span>
                      </span>
                      <span className="hidden min-w-0 shrink-0 items-center gap-2 sm:flex">
                        {who.length ? (
                          <>
                            <PeopleStack people={who} size={28} max={3} />
                            <span className="max-w-[120px] truncate text-[14px] text-foreground/80">{who.map((p) => firstName(p.name)).join(", ")}</span>
                          </>
                        ) : (
                          <span className="rounded-md bg-warning/15 px-2 py-1 text-[13px] font-semibold text-warn-fg">Unassigned</span>
                        )}
                      </span>
                      <ChevronRight className="size-5 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex items-center gap-3 px-5 py-4 sm:px-6">
              <CalendarDays className="size-5 shrink-0 text-subtle" aria-hidden />
              <p className="min-w-0 flex-1 text-[15px] text-muted-foreground">Nothing booked this week.</p>
            </div>
          )}
        </section>

        <div className="flex min-w-0 flex-col gap-6">
          {/* Your to-do list: your own overdue / due-today tasks, ticked off in one tap (hidden when nothing is due) */}
          <YourTodos />

          {/* Coming up: the next few days and holidays */}
          <section aria-labelledby="coming-h" className="panel overflow-hidden" data-testid="coming-up">
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 sm:px-6">
              <h2 id="coming-h" className="t-section">
                Coming up
              </h2>
              <Link href="/week" className={HEAD_LINK}>
                Open calendar <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
            <dl className="divide-y divide-line">
              {nextDays.map(({ d, list }) => (
                <div key={d} className="flex gap-4 px-5 py-3 sm:px-6">
                  <dt className="w-[84px] shrink-0 pt-px text-[12px] font-semibold uppercase tracking-[0.08em] text-subtle">{dayName(d, today)}</dt>
                  <dd className="min-w-0 flex-1">
                    {list.length ? (
                      <ul className="space-y-1.5">
                        {list.slice(0, 3).map((b) => (
                          <li key={b.id}>
                            <button type="button" onClick={() => openItem(b)} aria-label={itemLabel(b)} className="flex w-full min-w-0 items-start gap-2 text-left">
                              {b.kind ? (
                                React.createElement(LOGISTICS_ICON[b.kind], { "aria-hidden": true, className: cn("mt-[3px] size-3.5 shrink-0", b.personIds.length ? jobTone(b.jobId).text : "text-warn-fg") })
                              ) : (
                                <span aria-hidden className={cn("mt-[6px] size-2 shrink-0 rounded-full", b.personIds.length ? jobTone(b.jobId).dot : "bg-warning")} />
                              )}
                              <span className="min-w-0 truncate text-[14.5px] font-medium leading-snug text-heading hover:text-accent-fg">{bookingLabel(b, jobs.get(b.jobId))}</span>
                            </button>
                          </li>
                        ))}
                        {list.length > 3 ? <li className="pl-4 text-[13.5px] text-subtle">+{list.length - 3} more</li> : null}
                      </ul>
                    ) : (
                      <p className="text-[14.5px] text-subtle">Nothing booked</p>
                    )}
                  </dd>
                </div>
              ))}
              <div className="flex gap-4 px-5 py-3 sm:px-6">
                <dt className="flex w-[84px] shrink-0 items-start gap-1.5 pt-px text-[12px] font-semibold uppercase tracking-[0.08em] text-subtle">
                  <CalendarOff className="size-3.5" aria-hidden /> Holidays
                </dt>
                <dd className="min-w-0 flex-1">
                  {holidays.length ? (
                    <ul className="space-y-1.5">
                      {holidays.map((a) => (
                        <li key={a.id} className="text-[14.5px] leading-snug">
                          <Link href="/team?view=holidays" className="hover:underline">
                            <span className="font-semibold text-violet-800">{firstName(people.get(a.personId)?.name)}</span>{" "}
                            <span className="text-muted-foreground">
                              {new Date(`${a.startDate}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                              {a.endDate !== a.startDate ? ` – ${new Date(`${a.endDate}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}
                              {a.status === "pending" ? " · requested" : ""}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[14.5px] text-subtle">Nobody off soon</p>
                  )}
                </dd>
              </div>
            </dl>
          </section>

          {/* Deliveries and waste collections for the next week (Project logistics, when switched on) */}
          {logisticsEnabled(org) && schedule ? <UpcomingLogistics /> : null}
        </div>
      </div>
      <p className="sr-only">{org.name}</p>
    </div>
  );
}

/* ----------------------------- Metric cards ----------------------------- */

type Tone = "danger" | "warn" | "ok" | "neutral";
interface MetricProps {
  id: string;
  icon: LucideIcon;
  label: string;
  value: string;
  of?: string;
  sub: string;
  status?: { tone: Tone; text: string };
  href: string;
  /** A small breakdown under the figure; `text` replaces the count in the legend (e.g. money). */
  bar?: { label: string; n: number; tone: string; text?: string }[];
}

/** Three across on a wide screen (two rows); a short last row fills the width. Two across on phones. */
function spanFor(i: number, total: number) {
  const lgRest = total % 3;
  const lgLastRow = i >= total - lgRest;
  const lg = lgRest === 0 || !lgLastRow ? "lg:col-span-2" : lgRest === 1 ? "lg:col-span-6" : "lg:col-span-3";
  const sm = total % 2 === 1 && i === total - 1 ? "col-span-2" : "col-span-1";
  return `${sm} ${lg}`;
}

const STATUS_TONE: Record<Tone, { dot: string; text: string }> = {
  danger: { dot: "bg-[color:var(--color-danger-fg)]", text: "text-danger-fg" },
  warn: { dot: "bg-warning", text: "text-warn-fg" },
  ok: { dot: "bg-success", text: "text-[color:var(--color-success)]" },
  neutral: { dot: "bg-violet-400", text: "text-muted-foreground" },
};

function MetricCard({ icon: Icon, label, value, of, sub, status, href, bar, span }: MetricProps & { span: string }) {
  const total = bar?.reduce((s, x) => s + x.n, 0) ?? 0;
  const parts = bar?.filter((x) => x.n > 0) ?? [];
  return (
    <Link
      href={href}
      aria-label={`${label}: ${value}${of ? ` ${of}` : ""}, ${sub}${status ? `, ${status.text}` : ""}`}
      className={cn("group relative flex min-h-[156px] flex-col bg-card px-4 pb-4 pt-4 outline-none transition-colors hover:bg-raised-hover focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-copper-500 sm:min-h-[172px] sm:px-6 sm:pb-5 sm:pt-5", span)}
      data-metric={label}
    >
      <span className="flex items-center gap-2 sm:gap-2.5">
        <span className="grid size-5 shrink-0 place-items-center text-heading transition-colors sm:size-8 sm:rounded-md sm:bg-surface-2 sm:ring-1 sm:ring-inset sm:ring-line sm:group-hover:bg-card">
          <Icon className="size-4" strokeWidth={1.8} aria-hidden />
        </span>
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-muted-foreground sm:text-[14px]">{label}</span>
        <ArrowUpRight className="hidden size-4 shrink-0 text-subtle opacity-0 sm:block transition-all group-hover:-translate-y-px group-hover:translate-x-px group-hover:opacity-100" aria-hidden />
      </span>
      <span className="mt-4 flex items-baseline gap-1.5">
        <span className="text-[30px] font-semibold leading-none tabular tracking-[-0.035em] text-heading sm:text-[38px]">{value}</span>
        {of ? <span className="text-[15px] font-medium tabular text-subtle">{of}</span> : null}
      </span>
      <span className="mt-1.5 line-clamp-2 text-[13.5px] leading-snug text-muted-foreground">{sub}</span>
      <span className="mt-auto flex flex-col gap-2 pt-3">
        {status ? (
          <span className={cn("flex items-center gap-1.5 text-[13px] font-medium", STATUS_TONE[status.tone].text)}>
            <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", STATUS_TONE[status.tone].dot)} />
            <span className="truncate">{status.text}</span>
          </span>
        ) : null}
        {bar && total > 0 ? (
          <span className="flex flex-col gap-1.5">
            <span aria-hidden className="flex h-1.5 w-full gap-[2px] overflow-hidden">
              {parts.map((x) => (
                <span key={x.label} className={cn("h-full", x.tone)} style={{ flexGrow: x.n, flexBasis: 0 }} />
              ))}
            </span>
            <span className="hidden flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-subtle sm:flex">
              {parts.map((x) => (
                <span key={x.label} className="inline-flex items-center gap-1">
                  <span aria-hidden className={cn("size-1.5", x.tone)} />
                  <span className="tabular">{x.text ?? x.n}</span> {x.label}
                </span>
              ))}
            </span>
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/* ----------------------------- Needs attention ----------------------------- */

const LIMIT = 5;

function NeedsAttention({ items }: { items: AttentionItem[] }) {
  const [all, setAll] = React.useState(false);
  if (!items.length)
    return (
      <section aria-label="Needs attention" className="panel flex items-center gap-3 px-5 py-3.5 sm:px-6" data-testid="attention">
        <CheckCircle2 className="size-5 shrink-0 text-[color:var(--color-success)]" aria-hidden />
        <p className="text-[15px] text-heading">
          <span className="font-semibold">All clear.</span> <span className="text-muted-foreground">Nothing needs your attention right now.</span>
        </p>
      </section>
    );
  const shown = all ? items : items.slice(0, LIMIT);
  return (
    <section aria-labelledby="attention-h" className="panel overflow-hidden" data-testid="attention">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 sm:px-6">
        <h2 id="attention-h" className="t-section flex items-center gap-2">
          Needs attention
          <span className="grid h-6 min-w-6 place-items-center rounded-md bg-surface-3 px-1.5 text-[13px] font-semibold tabular text-heading">{items.length}</span>
        </h2>
        {items.length > LIMIT ? (
          <button type="button" onClick={() => setAll((v) => !v)} className={HEAD_LINK} aria-expanded={all}>
            {all ? "Show fewer" : `Show all ${items.length}`}
          </button>
        ) : null}
      </div>
      <ul className="divide-y divide-line">
        {shown.map((it) => (
          <li key={it.id}>{it.kind === "priority" ? <PriorityLine item={it} /> : <JobLine item={it} />}</li>
        ))}
      </ul>
    </section>
  );
}

function AttentionLine({ icon: Icon, urgent, title, detail, onOpen }: { icon: LucideIcon; urgent: boolean; title: string; detail: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="group flex w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-surface-2 sm:px-6">
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-md ring-1 ring-inset", urgent ? "bg-red-500/[0.07] text-danger-fg ring-red-500/15" : "bg-surface-2 text-muted-foreground ring-line")}>
        <Icon className="size-4" strokeWidth={1.9} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold leading-snug text-heading">{title}</span>
        <span className="block truncate text-[13.5px] text-muted-foreground">{detail}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  );
}

function PriorityLine({ item: { item } }: { item: Extract<AttentionItem, { kind: "priority" }> }) {
  const ui = useUI();
  const { open, Icon } = usePriorityAction(item, () => ui.setAssistantOpen(true));
  const urgent = item.kind === "invoice" || (item.kind === "task" && item.detail === "Overdue") || (item.kind === "deposit" && item.title.includes("overdue"));
  return <AttentionLine icon={Icon} urgent={urgent} title={item.title} detail={item.detail} onOpen={open} />;
}

function JobLine({ item }: { item: Extract<AttentionItem, { kind: "delivery" | "finishing" }> }) {
  const ui = useUI();
  const late = item.urgency <= 8; // late deliveries, and projects already past their scheduled finish
  return (
    <AttentionLine
      icon={item.kind === "delivery" ? Truck : CalendarClock}
      urgent={late}
      title={item.kind === "delivery" ? `Chase deliveries for ${item.title}` : item.title}
      detail={item.detail}
      onOpen={() => ui.openJob(item.jobId, item.kind === "delivery" ? { tab: "materials" } : undefined)}
    />
  );
}

/**
 * Deliveries and waste collections in the next seven days: one calm list,
 * day first, then the project and who's doing it (or Unassigned). Opens the
 * booking for Admins, the project for everyone else.
 */
function UpcomingLogistics() {
  const { data, can } = useStore();
  const ui = useUI();
  const today = todayKey();
  const end = addDays(today, 6);
  const jobs = new Map(data.jobs.map((j) => [j.id, j]));
  const people = new Map(data.people.map((p) => [p.id, p]));
  const list = data.bookings.filter((b) => b.kind && b.date >= today && b.date <= end).sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
  const unassigned = list.filter((b) => !b.personIds.length).length;
  const deliveries = list.filter((b) => b.kind === "delivery").length;
  const day = (d: string) => (d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }));
  return (
    <section aria-labelledby="logistics-h" className="panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 sm:px-6">
        <div className="min-w-0">
          <h2 id="logistics-h" className="t-section">
            Deliveries &amp; collections
          </h2>
          <p className="text-[13.5px] text-subtle">
            Next 7 days · {deliveries} {deliveries === 1 ? "delivery" : "deliveries"}, {list.length - deliveries} {list.length - deliveries === 1 ? "collection" : "collections"}
            {unassigned ? <span className="font-medium text-warn-fg"> · {unassigned} unassigned</span> : null}
          </p>
        </div>
      </div>
      {list.length ? (
        <ul className="divide-y divide-line">
          {list.slice(0, 6).map((b) => {
            const job = jobs.get(b.jobId);
            const Icon = LOGISTICS_ICON[b.kind!];
            const who = b.personIds.map((id) => people.get(id)?.name).filter(Boolean) as string[];
            return (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => (can("schedule.manage") ? ui.openForm({ form: "booking", bookingId: b.id }) : job ? ui.openJob(job.id) : undefined)}
                  aria-label={`${LOGISTICS_SHORT[b.kind!]}, ${day(b.date)}: ${job?.title ?? "project"}, ${who.length ? who.join(", ") : "unassigned"}`}
                  className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-2 sm:px-6"
                >
                  <span className={cn("grid size-8 shrink-0 place-items-center rounded-md ring-1 ring-line", jobTone(b.jobId).card)}>
                    <Icon className={cn("size-4", jobTone(b.jobId).text)} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold leading-snug text-heading">
                      {LOGISTICS_SHORT[b.kind!]} · {job?.title ?? "Project"}
                    </span>
                    <span className="block truncate text-[13.5px] text-muted-foreground">
                      {day(b.date)}
                      {b.startTime ? ` · ${formatTimeRange(b.startTime, b.endTime)}` : ""}
                      {jobTown(job) ? ` · ${jobTown(job)}` : ""}
                    </span>
                  </span>
                  {who.length ? (
                    <span className="max-w-[110px] shrink-0 truncate text-[13.5px] text-foreground/80">{who.map((n) => firstName(n)).join(", ")}</span>
                  ) : (
                    <span className="shrink-0 rounded-md bg-warning/15 px-2 py-0.5 text-[12.5px] font-semibold text-warn-fg">Unassigned</span>
                  )}
                </button>
              </li>
            );
          })}
          {list.length > 6 ? (
            <li className="px-5 py-2.5 text-[13.5px] sm:px-6">
              <Link href="/week" className="font-medium text-muted-foreground hover:text-heading">
                +{list.length - 6} more in the calendar
              </Link>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="px-5 py-4 text-[14.5px] text-subtle sm:px-6">No deliveries or collections in the next 7 days.</p>
      )}
    </section>
  );
}

/** Tasks for the signed-in person: assigned to their login, or to their Team entry. */
function isMine(t: Task, userId: string, myPersonIds: Set<string>) {
  return t.assignedUserId === userId || (!!t.assignedPersonId && myPersonIds.has(t.assignedPersonId));
}

/**
 * "Your to-do list": up to three of the signed-in person's incomplete tasks that
 * are overdue (oldest first) or due today, each ticked off in one tap with the
 * same action as the Tasks page. Not shown at all when nothing is due.
 */
function YourTodos() {
  const { data, user, can, actions } = useStore();
  const [saving, setSaving] = React.useState<Set<string>>(() => new Set());
  const [failed, setFailed] = React.useState<Set<string>>(() => new Set());
  const myPersons = data.people.filter((p) => p.userId === user.id);
  const myPersonIds = new Set(myPersons.map((p) => p.id));
  const due = data.tasks
    .filter((t) => !t.done && isMine(t, user.id, myPersonIds) && daysFromToday(t.dueDate) <= 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt))
    .slice(0, 3);
  if (!due.length) return null;
  const write = can("tasks.write");
  const who = myPersons[0]?.id ?? user.id;
  const mark = (set: React.Dispatch<React.SetStateAction<Set<string>>>, id: string, on: boolean) =>
    set((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const complete = async (t: Task) => {
    mark(setFailed, t.id, false);
    mark(setSaving, t.id, true);
    const r = await actions.setTaskDone(t.id, true);
    mark(setSaving, t.id, false);
    // Once saved the store drops the task from the list and the next one moves up.
    if (r.ok) toast(`Done: ${t.title}`, "success");
    else mark(setFailed, t.id, true);
  };

  return (
    <section aria-labelledby="todo-h" className="panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3 sm:px-6">
        <h2 id="todo-h" className="t-section">
          Your to-do list
        </h2>
        <Link href={`/tasks?who=${encodeURIComponent(who)}`} className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-[15px] font-semibold text-subtle hover:bg-surface-2 hover:text-foreground">
          View all <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
      <ul className="divide-y divide-line">
        {due.map((t) => {
          const overdue = daysFromToday(t.dueDate) < 0;
          const busy = saving.has(t.id);
          const error = failed.has(t.id);
          return (
            <li key={t.id} className="flex items-start gap-3 px-5 py-1.5 sm:px-6">
              {write ? (
                <button
                  type="button"
                  aria-label={`Complete: ${t.title}`}
                  disabled={busy}
                  onClick={() => void complete(t)}
                  className="group -ml-2 grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-60"
                >
                  <span className={cn("grid size-6 place-items-center rounded-md ring-2 transition", busy ? "bg-emerald-600 text-white ring-emerald-600" : "bg-card text-transparent ring-[rgb(16_24_40/0.25)] group-hover:text-subtle group-hover:ring-emerald-600")}>
                    <Check className="size-4" strokeWidth={3} aria-hidden />
                  </span>
                </button>
              ) : null}
              <div className="min-w-0 flex-1 py-2.5">
                <p className="text-[16px] font-medium leading-snug text-heading">{t.title}</p>
                {/* On a phone the label sits under the title so the wording gets the full width. */}
                <p className={cn("mt-0.5 text-[14px] font-semibold sm:hidden", overdue ? "text-danger-fg" : "text-warn-fg")}>{overdue ? "Overdue" : "Due today"}</p>
                {error ? (
                  <p role="alert" className="mt-0.5 text-[14px] text-danger-fg">
                    Couldn&apos;t save.{" "}
                    <button type="button" onClick={() => void complete(t)} className="font-semibold underline underline-offset-2">
                      Try again
                    </button>
                  </p>
                ) : null}
              </div>
              <span className={cn("hidden shrink-0 py-2.5 text-[14px] font-semibold leading-snug sm:block", overdue ? "text-danger-fg" : "text-warn-fg")}>{overdue ? "Overdue" : "Due today"}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
