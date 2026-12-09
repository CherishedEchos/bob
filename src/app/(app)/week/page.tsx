"use client";

/**
 * Calendar — the business's operational planner: what projects are running,
 * who is working on them, who is free, and where more resources are needed.
 * (Called the Diary before Dec 2026; the /week address is unchanged so old
 * links keep working. A project's "Project diary" of site notes is separate.)
 *
 * Two independent controls. The Calendar always opens on Team · Week · this
 * week (Admins see everyone; Staff see their own calendar first):
 *   Period:  Week · Month
 *   Display: Team (people and their allocations) · Projects (planned project
 *            dates) · Combined (both, stacked on one aligned timeline)
 * Project dates and allocations stay separate records: a project appearing in
 * the calendar never books anyone. Every scheduled live project appears whether
 * or not anyone is allocated (Team view: in the Unassigned row); tenders and lost
 * projects never do, nor do allocations left on them. Phones get their own layout (MobilePlanner).
 * Old links (?view=week|month|team) still work.
 */
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarOff, CalendarPlus, ChevronLeft, ChevronRight, ListChecks, NotebookPen, Plus, Settings2, Users } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { addDays, formatWeekRange, isDateKey, weekStart } from "@/lib/dates";
import { DIARY_DISPLAYS, DIARY_PERIODS, diarySummary, findConflicts, fromLegacyView, isDiaryDisplay, isDiaryPeriod, isDiaryView, isOperationalBooking, monthDays, monthWeeks, plannedProjects, summaryParts, unassignedProjects, weekDays, type DiaryDisplay, type DiaryPeriod } from "@/lib/diary";
import { Menu } from "@/components/ui/menu";
import { bookingEndDate } from "@/lib/schedule";
import type { Booking } from "@/lib/types";
import { cn, todayKey } from "@/lib/utils";
import { pageActionClass } from "@/components/common/bits";
import { NativeSelect } from "@/components/ui/input";
import { Onboarding } from "@/components/common/onboarding";
import { AskBobDiaryBar, DatePicker, Segmented, useBookingMover, useJobsAndPeople } from "@/components/diary/shared";
import { PlanningTimeline } from "@/components/diary/planning-timeline";
import { MobilePlanner } from "@/components/diary/mobile-planner";

export default function CalendarPage() {
  return (
    <React.Suspense>
      <Diary />
    </React.Suspense>
  );
}

function usePref<T extends string>(key: string, fallback: T, valid: (v: string) => boolean): [T, (v: T) => void] {
  const [value, setValue] = React.useState<T>(fallback);
  React.useEffect(() => {
    try {
      const v = localStorage.getItem(key);
      if (v && valid(v)) setValue(v as T);
    } catch {
      /* private mode */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per key
  }, [key]);
  const set = (v: T) => {
    setValue(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      /* private mode */
    }
  };
  return [value, set];
}

/**
 * Desktop: size the calendar to the space left under the header, so the page
 * never scrolls as well as the calendar (one scroll area, not two).
 */
function useFitHeight(ref: React.RefObject<HTMLElement | null>) {
  const [h, setH] = React.useState<number>();
  React.useLayoutEffect(() => {
    const el = ref.current;
    const main = el?.closest("main");
    if (!el || !main) return;
    const fit = () => {
      if (window.innerWidth < 1024) return setH(undefined);
      const top = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
      setH(Math.max(420, Math.floor(main.clientHeight - top - 16)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(main);
    if (el.parentElement) ro.observe(el.parentElement);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [ref]);
  return h;
}

const monthLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

function Diary() {
  const { data, can, user } = useStore();
  const ui = useUI();
  const router = useRouter();
  const params = useSearchParams();
  const today = todayKey();
  const { jobs, people } = useJobsAndPeople();
  const { move, dialog } = useBookingMover();
  const fitRef = React.useRef<HTMLDivElement>(null);
  const fitHeight = useFitHeight(fitRef);
  const manage = can("schedule.manage");

  // Opens on Team · Week · this week every time; Week/Month and Team/Projects/Combined switch from there (kept in the address, so links work).
  const [weekendsPref, saveWeekends] = usePref<"show" | "hide">(`bob.diary.weekends.${user.id}`, "show", (v) => v === "show" || v === "hide");
  // Month view: scroll sideways (default) or fit the whole month on screen. Remembered on this device.
  const [monthFit, saveMonthFit] = usePref<"scroll" | "fit">(`bob.calendar.monthFit.${user.id}`, "scroll", (v) => v === "scroll" || v === "fit");
  const urlView = params.get("view");
  const fromUrl = isDiaryView(urlView) ? fromLegacyView(urlView) : undefined;
  const period: DiaryPeriod = isDiaryPeriod(params.get("period")) ? (params.get("period") as DiaryPeriod) : fromUrl?.period ?? "week";
  const display: DiaryDisplay = isDiaryDisplay(params.get("display")) ? (params.get("display") as DiaryDisplay) : fromUrl?.display ?? "team";
  const anchorParam = params.get("d") ?? params.get("w");
  const anchor = isDateKey(anchorParam) ? anchorParam! : today;
  // Admins start with everyone; Staff start with their own calendar (they can still choose Everyone).
  const me = data.people.find((p) => p.userId === user.id && !p.archivedAt);
  const personParam = params.get("person");
  const personFilter = personParam === "all" ? "" : personParam ?? (!can("team.manage") && me ? me.id : "");
  const choosePerson = (v: string) => setParams({ person: v || (!can("team.manage") && me ? "all" : null) });

  const setParams = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    q.delete("w");
    q.delete("view");
    for (const [k, v] of Object.entries(patch)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    router.replace(`/week${q.toString() ? `?${q}` : ""}`, { scroll: false });
  };
  // Switching keeps the selected date and filters; only the control that changed moves.
  const choosePeriod = (v: DiaryPeriod) => setParams({ period: v === "week" ? null : v, display: display === "team" ? null : display });
  const chooseDisplay = (v: DiaryDisplay) => setParams({ display: v === "team" ? null : v, period: period === "week" ? null : period });

  const goTo = (d: string | null) => setParams({ d: d && d !== today ? d : null });
  const step = (n: number) => {
    if (period === "month") {
      const m = new Date(`${anchor.slice(0, 7)}-01T12:00:00Z`);
      m.setUTCMonth(m.getUTCMonth() + n);
      goTo(m.toISOString().slice(0, 10));
    } else goTo(addDays(anchor, 7 * n));
  };

  // Weekends: hidden only by choice, and never when today is one of them.
  const todayInWeek = weekStart(today) === weekStart(anchor);
  const todayIsWeekend = [0, 6].includes(new Date(`${today}T12:00:00Z`).getUTCDay());
  const showWeekends = weekendsPref === "show" || (todayInWeek && todayIsWeekend && period !== "month");
  const isWeekendDay = (d: string) => [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
  const days = period === "month" ? monthDays(anchor).filter((d) => weekendsPref === "show" || !isWeekendDay(d) || d === today) : weekDays(anchor, showWeekends);
  const allWeek = weekDays(anchor, true);
  const weeks = monthWeeks(anchor);
  const [from, to] = [days[0], days.at(-1)!];

  const active = data.people.filter((p) => !p.archivedAt);
  // The operational calendar: everything except allocations / logistics for projects that are only tenders or were lost.
  const calBookings = React.useMemo(() => data.bookings.filter((b) => isOperationalBooking(b, jobs)), [data.bookings, jobs]);
  const filtered = (b: Booking) => (personFilter === "unassigned" ? !b.personIds.length : !personFilter || b.personIds.includes(personFilter));
  const inRange = (b: Booking, a: string, z: string) => b.date <= z && bookingEndDate(b) >= a;
  const visible = calBookings.filter((b) => inRange(b, from, to) && filtered(b));
  const teamShown = personFilter === "unassigned" ? [] : personFilter ? active.filter((p) => p.id === personFilter) : active;
  const leave = data.absences.filter((a) => !personFilter || personFilter === "unassigned" || a.personId === personFilter);
  const conflicts = React.useMemo(() => findConflicts(calBookings, data.absences, period === "month" ? from : allWeek[0], period === "month" ? to : allWeek[6]), [calBookings, data.absences, from, to, allWeek, period]);
  const monthEnd = weeks.at(-1)!.filter((d) => d.slice(0, 7) === anchor.slice(0, 7)).at(-1)!;
  const [sumFrom, sumTo] = period === "month" ? [`${anchor.slice(0, 7)}-01`, monthEnd] : [allWeek[0], allWeek[6]];
  // Scheduled projects count as sites and, with nobody on them, as unassigned (not when looking at one person's calendar).
  const wholeTeam = !personFilter || personFilter === "unassigned";
  const summary = diarySummary(calBookings.filter(filtered), leave, jobs, sumFrom, sumTo, {
    scheduledJobs: wholeTeam ? plannedProjects(jobs.values(), sumFrom, sumTo).map((p) => p.job) : [],
    unassignedProjects: wholeTeam ? new Set(unassignedProjects(jobs.values(), calBookings, sumFrom, sumTo).map((p) => p.job.id)).size : 0,
  });
  const label = period === "month" ? monthLabel(anchor) : formatWeekRange(weekStart(anchor));
  const isCurrent = period === "month" ? anchor.slice(0, 7) === today.slice(0, 7) : todayInWeek;

  // Calendar entries (free-text title) open the entry form; project allocations open Allocate Resource.
  const openBooking = (b: Booking) =>
    manage
      ? ui.openForm(b.title ? { form: "entry", bookingId: b.id } : { form: "booking", bookingId: b.id, focus: b.personIds.length ? undefined : "people" })
      : b.jobId
        ? ui.openJob(b.jobId, { tab: "schedule" })
        : undefined;
  const defaultDay = todayInWeek ? today : weekStart(anchor);
  const forPerson = (personId?: string) => (personId ? [personId] : personFilter && personFilter !== "unassigned" ? [personFilter] : undefined);
  /** Allocate Resource: people on a live project. */
  const add = (day?: string, personId?: string) => ui.openForm({ form: "booking", date: day ?? defaultDay, personIds: forPerson(personId) });
  /** An unassigned project: Admins allocate people to it (from its first day in view); others open the project. */
  // An unassigned project chosen in the calendar: Admins go straight to Edit team (full project or specific days).
  const allocateTo = (jobId: string, _day: string) => (manage ? ui.openForm({ form: "team", jobId }) : ui.openJob(jobId));
  /** + Add entry: anything else on the calendar (also what a tap on an empty slot opens). */
  const addEntry = (day?: string, personId?: string) => ui.openForm({ form: "entry", date: day ?? defaultDay, personIds: forPerson(personId) });

  const pending = data.absences.filter((a) => a.status === "pending").length;
  // One button, three choices — each opens the same form (and validation) as before.
  const addItems = [
    ...(manage ? [{ label: "Add entry", icon: NotebookPen, hint: "Anything else on the calendar", onSelect: () => addEntry() }] : []),
    ...(manage ? [{ label: "Allocate resource", icon: CalendarPlus, hint: "People on a live project", onSelect: () => add() }] : []),
    ...(manage && can("tasks.write") ? [{ label: "Task", icon: ListChecks, hint: "Schedule a new or existing task", onSelect: () => ui.openForm({ form: "task-slot", date: anchor > today ? anchor : today }) }] : []),
    ...(can("schedule.read") ? [{ label: "Time off", icon: CalendarOff, hint: pending ? `${pending} waiting for approval` : "Holiday or unavailable", onSelect: () => router.push("/team?view=holidays&add=1") }] : []),
  ];
  const filterOptions = (
    <>
      <option value="">Everyone</option>
      <option value="unassigned">Unassigned</option>
      {active.filter((p) => p.kind === "employee").length ? (
        <optgroup label="Staff">
          {active.filter((p) => p.kind === "employee").map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </optgroup>
      ) : null}
      {active.filter((p) => p.kind === "subcontractor").length ? (
        <optgroup label="Subcontractors">
          {active.filter((p) => p.kind === "subcontractor").map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.trade ? ` · ${p.trade}` : ""}
            </option>
          ))}
        </optgroup>
      ) : null}
    </>
  );

  const addMenu = (cls: string, short?: boolean) =>
    addItems.length ? (
      <Menu
        label="Add to calendar"
        items={addItems}
        triggerClassName={cls}
        trigger={
          <>
            {short ? <span className="sm:hidden">Add</span> : null}
            <span className={short ? "hidden sm:inline" : undefined}>Add to calendar</span>
            <Plus aria-hidden strokeWidth={2} className="-mr-0.5 opacity-70" />
          </>
        }
      />
    ) : null;
  const summaryLine = (
    <span className="tabular">
      {summaryParts(summary).join(" · ")}
      {summary.unassigned ? <span className="text-warn-fg"> · {summary.unassigned} unassigned</span> : null}
      {summary.conflicts ? <span className="font-medium text-danger-fg"> · {summary.conflicts} {summary.conflicts === 1 ? "clash" : "clashes"}</span> : null}
    </span>
  );
  const personSelect = (cls: string, iconCls: string) => (
    <label className="block min-w-0">
      <span className="sr-only">Show work for</span>
      <span className="relative block">
        <Users className={cn("pointer-events-none absolute top-1/2 z-10 -translate-y-1/2 text-subtle", iconCls)} aria-hidden />
        <NativeSelect value={personFilter} onChange={(e) => choosePerson(e.target.value)} className={cls}>
          {filterOptions}
        </NativeSelect>
      </span>
    </label>
  );
  const navButtons = (
    <div className="flex h-11 shrink-0 items-center rounded-md bg-card ring-1 ring-inset ring-line-strong lg:h-9">
      <button type="button" aria-label={period === "month" ? "Previous month" : "Previous week"} onClick={() => step(-1)} className="grid h-full w-11 place-items-center rounded-l-md text-muted-foreground hover:bg-surface-2 hover:text-foreground lg:w-9">
        <ChevronLeft className="size-[18px]" strokeWidth={1.8} aria-hidden />
      </button>
      <button type="button" onClick={() => goTo(null)} aria-pressed={isCurrent} className={cn("h-full border-x border-line px-3 text-[14.5px] font-medium sm:px-3.5 lg:px-3 lg:text-[13.5px]", isCurrent ? "text-copper-700" : "text-foreground hover:bg-surface-2")}>
        Today
      </button>
      <button type="button" aria-label={period === "month" ? "Next month" : "Next week"} onClick={() => step(1)} className="grid h-full w-11 place-items-center rounded-r-md text-muted-foreground hover:bg-surface-2 hover:text-foreground lg:w-9">
        <ChevronRight className="size-[18px]" strokeWidth={1.8} aria-hidden />
      </button>
    </div>
  );

  return (
    <div className="flex flex-col gap-3 lg:-mb-8 lg:-mt-2">
      {/* Header: title and today's picture on the left; Ask Bob and Add on the right (desktop). */}
      <header className="flex items-center gap-3 lg:items-end lg:gap-5">
        <div className="min-w-0 flex-1">
          <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.02em] text-heading lg:text-[22px]">Calendar</h1>
          <p className="mt-0.5 hidden truncate text-[13.5px] text-subtle sm:block">{summaryLine}</p>
        </div>
        <div className="hidden w-[min(360px,32vw)] lg:block">
          <AskBobDiaryBar inline />
        </div>
        {addMenu(cn(pageActionClass, "h-11 px-3.5 lg:h-9 lg:px-3.5 lg:text-[14px]"), true)}
      </header>
      <p className="-mt-2 text-[13.5px] text-subtle sm:hidden">{summaryLine}</p>

      <Onboarding />

      {/* Toolbar: where you are in time on the left; what you're looking at on the right. */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-3" role="toolbar" aria-label="Calendar controls">
        <div className="flex min-w-0 items-center gap-1.5">
          {navButtons}
          <DatePicker value={anchor} today={today} label={label} mode={period === "month" ? "month" : "week"} onPick={(d) => goTo(d)} />
        </div>

        {/* Phones: Team/Projects/Combined across the full width, then Week/Month; desktop: one row. */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 sm:flex lg:ml-auto">
          {display !== "projects" ? <div className="hidden w-[188px] lg:block">{personSelect("h-9 pl-8 text-[13.5px] lg:h-9", "left-2.5 size-4")}</div> : null}
          <Segmented label="Calendar period" value={period} options={DIARY_PERIODS} onChange={choosePeriod} className="row-start-2 w-[136px] shrink-0 sm:row-start-auto lg:w-auto" />
          <Segmented label="Calendar display" value={display} options={DIARY_DISPLAYS} onChange={chooseDisplay} className="col-span-2 min-w-0 sm:col-span-1 sm:flex-1 lg:flex-none" />
          {display !== "projects" ? <div className="row-start-2 min-w-0 sm:row-start-auto sm:min-w-[200px] sm:flex-1 lg:hidden">{personSelect("h-11 pl-10 text-[15px] font-medium", "left-3.5 size-[18px]")}</div> : null}
          <div className="hidden lg:block">
            <Menu
              label="View settings"
              triggerClassName="grid size-9 place-items-center rounded-md bg-card text-subtle ring-1 ring-inset ring-line-strong transition-colors hover:bg-raised-hover hover:text-foreground"
              trigger={<Settings2 className="size-4" aria-hidden />}
              items={[
                ...(period === "month" ? [{ label: monthFit === "fit" ? "Scroll month" : "Fit month", hint: monthFit === "fit" ? "The whole month fits on screen" : "Show the whole month at once", onSelect: () => saveMonthFit(monthFit === "fit" ? "scroll" : "fit") }] : []),
                { label: weekendsPref === "show" ? "Hide weekends" : "Show weekends", hint: weekendsPref === "show" ? "Weekends are shown" : "Weekends are hidden", onSelect: () => saveWeekends(weekendsPref === "show" ? "hide" : "show") },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Desktop and tablet: one aligned planning timeline, sized to the screen. */}
      <div ref={fitRef} className="hidden lg:block">
        <PlanningTimeline
          height={fitHeight}
          fit={monthFit === "fit"}
          period={period}
          display={display}
          days={days}
          today={today}
          bookings={visible}
          allBookings={calBookings}
          absences={data.absences}
          jobs={jobs}
          people={people}
          team={teamShown}
          conflicts={conflicts}
          manage={manage}
          showUnassigned={!personFilter || personFilter === "unassigned"}
          onOpen={openBooking}
          onOpenProject={(id) => ui.openJob(id)}
          onAllocate={allocateTo}
          onAdd={addEntry}
          onMove={(id, o) => move(id, o)}
          onDay={(d) => (period === "month" ? setParams({ d: d === today ? null : d, period: "week" }) : goTo(d))}
        />
      </div>

      {/* Phone and installed app: its own layout, not a shrunken grid. */}
      <div className="lg:hidden">
        <MobilePlanner
          period={period}
          display={display}
          anchor={anchor}
          today={today}
          weekDays={allWeek}
          bookings={calBookings.filter(filtered)}
          allBookings={calBookings}
          showUnassigned={!personFilter || personFilter === "unassigned"}
          absences={leave}
          jobs={jobs}
          team={teamShown}
          manage={manage}
          onDay={(d) => goTo(d)}
          onOpen={openBooking}
          onJob={(id) => ui.openJob(id)}
          onAllocate={allocateTo}
          onAdd={(d, personId) => addEntry(d, personId)}
        />
        <div className="mt-4">
          <AskBobDiaryBar compact />
        </div>
      </div>
      {dialog}
    </div>
  );
}
