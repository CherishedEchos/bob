"use client";

/**
 * Diary — the business's operational planner: what projects are running, who
 * is working on them, who is free, and where more resources are needed.
 *
 * Two independent controls, remembered per person:
 *   Period:  Week · Month
 *   Display: Projects (planned project dates) · Team (people and their
 *            allocations) · Combined (both, stacked on one aligned timeline)
 * Project dates and allocations stay separate records: a project appearing in
 * the diary never books anyone. Phones get their own layout (MobilePlanner).
 * Old links (?view=week|month|team) still work.
 */
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { CalendarOff, CalendarPlus, ChevronLeft, ChevronRight, Plus, Users } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { addDays, formatWeekRange, isDateKey, weekStart } from "@/lib/dates";
import { DIARY_DISPLAYS, DIARY_PERIODS, diarySummary, findConflicts, fromLegacyView, isDiaryDisplay, isDiaryPeriod, isDiaryView, monthDays, monthWeeks, summaryParts, weekDays, type DiaryDisplay, type DiaryPeriod } from "@/lib/diary";
import { bookingEndDate } from "@/lib/schedule";
import type { Booking } from "@/lib/types";
import { cn, todayKey } from "@/lib/utils";
import { PageHeader, pageActionClass, pageSecondaryClass } from "@/components/common/bits";
import { NativeSelect } from "@/components/ui/input";
import { Onboarding } from "@/components/common/onboarding";
import { AskBobDiaryBar, DatePicker, Segmented, useBookingMover, useJobsAndPeople } from "@/components/diary/shared";
import { PlanningTimeline } from "@/components/diary/planning-timeline";
import { MobilePlanner } from "@/components/diary/mobile-planner";

export default function DiaryPage() {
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

const monthLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

function Diary() {
  const { data, can, user } = useStore();
  const ui = useUI();
  const router = useRouter();
  const params = useSearchParams();
  const today = todayKey();
  const { jobs, people } = useJobsAndPeople();
  const { move, dialog } = useBookingMover();
  const manage = can("schedule.manage");

  // Period and display are remembered per person. The first time, Admins get Combined (projects and team together); others the team.
  const [savedPeriod, savePeriod] = usePref<DiaryPeriod>(`bob.diary.period.${user.id}`, "week", isDiaryPeriod);
  const [savedDisplay, saveDisplay] = usePref<DiaryDisplay>(`bob.diary.display.${user.id}`, can("team.manage") ? "combined" : "team", isDiaryDisplay);
  // Carry over the choice saved before the two controls existed (Week/Month/Team), once.
  React.useEffect(() => {
    try {
      if (localStorage.getItem(`bob.diary.period.${user.id}`)) return;
      const old = localStorage.getItem(`bob.diary.view.${user.id}`);
      if (!isDiaryView(old)) return;
      const m = fromLegacyView(old);
      savePeriod(m.period);
      if (m.display) saveDisplay(m.display);
    } catch {
      /* private mode */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);
  const [weekendsPref, saveWeekends] = usePref<"show" | "hide">(`bob.diary.weekends.${user.id}`, "show", (v) => v === "show" || v === "hide");
  const urlView = params.get("view");
  const fromUrl = isDiaryView(urlView) ? fromLegacyView(urlView) : undefined;
  const period: DiaryPeriod = isDiaryPeriod(params.get("period")) ? (params.get("period") as DiaryPeriod) : fromUrl?.period ?? savedPeriod;
  const display: DiaryDisplay = isDiaryDisplay(params.get("display")) ? (params.get("display") as DiaryDisplay) : fromUrl?.display ?? savedDisplay;
  const anchorParam = params.get("d") ?? params.get("w");
  const anchor = isDateKey(anchorParam) ? anchorParam! : today;
  const personFilter = params.get("person") ?? "";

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
  const choosePeriod = (v: DiaryPeriod) => {
    savePeriod(v);
    setParams({ period: null });
  };
  const chooseDisplay = (v: DiaryDisplay) => {
    saveDisplay(v);
    setParams({ display: null });
  };
  // A choice in the URL (a shared link) becomes this person's choice too.
  React.useEffect(() => {
    const p = params.get("period"), d = params.get("display");
    if (isDiaryPeriod(p) && p !== savedPeriod) savePeriod(p);
    else if (fromUrl && fromUrl.period !== savedPeriod) savePeriod(fromUrl.period);
    if (isDiaryDisplay(d) && d !== savedDisplay) saveDisplay(d);
    else if (fromUrl?.display && fromUrl.display !== savedDisplay) saveDisplay(fromUrl.display);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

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
  const filtered = (b: Booking) => (personFilter === "unassigned" ? !b.personIds.length : !personFilter || b.personIds.includes(personFilter));
  const inRange = (b: Booking, a: string, z: string) => b.date <= z && bookingEndDate(b) >= a;
  const visible = data.bookings.filter((b) => inRange(b, from, to) && filtered(b));
  const teamShown = personFilter === "unassigned" ? [] : personFilter ? active.filter((p) => p.id === personFilter) : active;
  const leave = data.absences.filter((a) => !personFilter || personFilter === "unassigned" || a.personId === personFilter);
  const conflicts = React.useMemo(() => findConflicts(data.bookings, data.absences, period === "month" ? from : allWeek[0], period === "month" ? to : allWeek[6]), [data.bookings, data.absences, from, to, allWeek, period]);
  const monthEnd = weeks.at(-1)!.filter((d) => d.slice(0, 7) === anchor.slice(0, 7)).at(-1)!;
  const summary = diarySummary(data.bookings.filter(filtered), leave, jobs, period === "month" ? `${anchor.slice(0, 7)}-01` : allWeek[0], period === "month" ? monthEnd : allWeek[6]);
  const label = period === "month" ? monthLabel(anchor) : formatWeekRange(weekStart(anchor));
  const isCurrent = period === "month" ? anchor.slice(0, 7) === today.slice(0, 7) : todayInWeek;

  // Diary entries (free-text title) open the entry form; project allocations open Allocate Resource.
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
  /** + Add entry: anything else on the calendar (also what a tap on an empty slot opens). */
  const addEntry = (day?: string, personId?: string) => ui.openForm({ form: "entry", date: day ?? defaultDay, personIds: forPerson(personId) });

  const pending = data.absences.filter((a) => a.status === "pending").length;
  const filterOptions = (
    <>
      <option value="">Everyone</option>
      <option value="unassigned">Needs someone</option>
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

  return (
    <div className="flex flex-col gap-4 lg:gap-5">
      <PageHeader
        title="Diary"
        subtitle={
          <span className="tabular">
            {summaryParts(summary).join(" · ")}
            {summary.unassigned ? <span className="text-warn-fg"> · {summary.unassigned} needs someone</span> : null}
            {summary.conflicts ? <span className="font-medium text-danger-fg"> · {summary.conflicts} {summary.conflicts === 1 ? "clash" : "clashes"}</span> : null}
          </span>
        }
        actions={
          <>
            {can("schedule.read") ? (
              <Link href="/team?view=holidays" className={cn(pageSecondaryClass, "px-3")}>
                <CalendarOff className="size-4 text-subtle" aria-hidden /> <span className="hidden sm:inline">Time off</span>
                {pending ? <span className="tabular text-[13.5px] font-semibold text-warn-fg">{pending}</span> : null}
              </Link>
            ) : null}
            {manage ? (
              <button type="button" className={cn(pageSecondaryClass, "px-3")} onClick={() => addEntry()}>
                <Plus className="size-4 text-subtle" aria-hidden /> <span className="sm:hidden">Entry</span>
                <span className="hidden sm:inline">Add entry</span>
              </button>
            ) : null}
            {manage ? (
              <button type="button" className={pageActionClass} onClick={() => add()}>
                <CalendarPlus className="size-[17px]" aria-hidden /> <span className="sm:hidden">Allocate</span>
                <span className="hidden sm:inline">Allocate Resource</span>
              </button>
            ) : null}
          </>
        }
      />

      <Onboarding />

      {/* Controls: date navigation, then the two independent choices (period and display). */}
      <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center" role="toolbar" aria-label="Diary controls">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="flex h-11 items-center rounded-lg bg-card ring-1 ring-line-strong">
            <button type="button" aria-label={period === "month" ? "Previous month" : "Previous week"} onClick={() => step(-1)} className="grid h-full w-10 place-items-center rounded-l-lg text-muted-foreground hover:bg-surface-2 hover:text-foreground sm:w-11">
              <ChevronLeft className="size-5" aria-hidden />
            </button>
            <button type="button" onClick={() => goTo(null)} aria-pressed={isCurrent} className={cn("h-full border-x border-line px-3 text-[14.5px] font-medium", isCurrent ? "text-copper-600" : "text-foreground hover:bg-surface-2")}>
              Today
            </button>
            <button type="button" aria-label={period === "month" ? "Next month" : "Next week"} onClick={() => step(1)} className="grid h-full w-10 place-items-center rounded-r-lg text-muted-foreground hover:bg-surface-2 hover:text-foreground sm:w-11">
              <ChevronRight className="size-5" aria-hidden />
            </button>
          </div>
          <DatePicker value={anchor} today={today} label={label} mode={period === "month" ? "month" : "week"} onPick={(d) => goTo(d)} />
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:ml-auto">
          {display !== "projects" ? (
            <label className="hidden w-[190px] items-center xl:flex">
              <span className="sr-only">Show work for</span>
              <span className="relative w-full">
                <Users className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-subtle" aria-hidden />
                <NativeSelect value={personFilter} onChange={(e) => setParams({ person: e.target.value || null })} className="h-9 pl-8 text-[14.5px] lg:h-9">
                  {filterOptions}
                </NativeSelect>
              </span>
            </label>
          ) : null}
          <label className="hidden h-9 cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 text-[14.5px] font-medium text-muted-foreground hover:bg-surface-3 lg:flex">
            <input type="checkbox" checked={weekendsPref === "show"} onChange={(e) => saveWeekends(e.target.checked ? "show" : "hide")} className="size-4 accent-[#1a1a1a]" />
            Weekends
          </label>
          <Segmented label="Calendar period" value={period} options={DIARY_PERIODS} onChange={choosePeriod} className="w-full sm:w-auto" />
          <Segmented label="Calendar display" value={display} options={DIARY_DISPLAYS} onChange={chooseDisplay} className="w-full sm:w-auto" />
        </div>
      </div>

      {/* Desktop and tablet: one aligned planning timeline. */}
      <div className="hidden lg:block">
        <div className="mb-4">
          <AskBobDiaryBar />
        </div>
        <PlanningTimeline
          period={period}
          display={display}
          days={days}
          today={today}
          bookings={visible}
          allBookings={data.bookings}
          absences={data.absences}
          jobs={jobs}
          people={people}
          team={teamShown}
          conflicts={conflicts}
          manage={manage}
          showUnassigned={!personFilter || personFilter === "unassigned"}
          onOpen={openBooking}
          onOpenProject={(id) => ui.openJob(id)}
          onAdd={addEntry}
          onMove={(id, o) => move(id, o)}
          onDay={(d) => (period === "month" ? setParams({ d: d === today ? null : d, period: "week" }) : goTo(d))}
        />
      </div>

      {/* Phone and installed app: its own layout, not a shrunken grid. */}
      <div className="lg:hidden">
        {display !== "projects" ? (
          <label className="mb-3 block">
            <span className="sr-only">Show work for</span>
            <span className="relative block">
              <Users className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-[18px] -translate-y-1/2 text-subtle" aria-hidden />
              <NativeSelect value={personFilter} onChange={(e) => setParams({ person: e.target.value || null })} className="h-11 pl-11 text-[15.5px] font-medium">
                {filterOptions}
              </NativeSelect>
            </span>
          </label>
        ) : null}
        <MobilePlanner
          period={period}
          display={display}
          anchor={anchor}
          today={today}
          weekDays={allWeek}
          bookings={data.bookings.filter(filtered)}
          absences={leave}
          jobs={jobs}
          team={teamShown}
          manage={manage}
          onDay={(d) => goTo(d)}
          onOpen={openBooking}
          onJob={(id) => ui.openJob(id)}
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
