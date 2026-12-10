"use client";

/**
 * A project's team (src/lib/project-team.ts has the rules).
 *
 *  - <TeamAllocator>: pick people (with their availability across the project's dates)
 *    and, for each, Full project (default) or Specific days. Used in New project and Edit team.
 *  - <EditTeamForm>: the "Edit team" dialog (opened from the project page, the Live Projects
 *    menu and the calendar). Saving never changes the project's dates.
 *  - <ProjectTeamPanel>: under the project's dates on the project page — who's on it and Edit team.
 */
import * as React from "react";
import { AlertTriangle, Check, UsersRound } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useRouter } from "next/navigation";
import { useUI } from "@/lib/store/ui";
import type { Booking, Job, Person } from "@/lib/types";
import { availability as dayAvailability, blocksTime } from "@/lib/diary";
import { canAllocateTo } from "@/lib/derive";
import { logisticsEnabled } from "@/lib/logistics";
import { allocationSummary, draftDays, draftsFrom, isAllocation, pickerDays, projectDays, projectTeam, type TeamMemberDraft } from "@/lib/project-team";
import { bookingEndDate } from "@/lib/schedule";
import { formatDayShort } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { ClashList } from "./logistics";

type Clash = { kind?: "booking" | "absence"; personName: string; jobTitle: string; when: string };
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });
const dayTitle = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/**
 * Who can go on the installation: people with the Fitter responsibility when the workspace
 * uses responsibilities (Project logistics), otherwise everyone. Anyone already on the team stays listed.
 */
export function installers(people: Person[], useResponsibilities: boolean, keep: string[] = []): Person[] {
  const live = people.filter((p) => !p.archivedAt || keep.includes(p.id));
  return useResponsibilities ? live.filter((p) => p.responsibilities?.includes("fitter") || keep.includes(p.id)) : live;
}

type DayState = { state: "free" | "busy" | "off"; detail?: string };

/** Each person's state on each project day, ignoring this project's own allocations (they're what's being edited). */
function useDayStates(people: Person[], days: string[], jobId?: string) {
  const { data } = useStore();
  return React.useMemo(() => {
    const jobs = new Map(data.jobs.map((j) => [j.id, j]));
    const others = data.bookings.filter((b) => blocksTime(b) && !(jobId && b.jobId === jobId && isAllocation(b)));
    const out = new Map<string, Map<string, DayState>>();
    for (const p of people) {
      const m = new Map<string, DayState>();
      for (const d of days) {
        const a = dayAvailability(p.id, d, others, data.absences);
        if (a === "off") {
          const leave = data.absences.find((x) => x.personId === p.id && x.status === "approved" && x.startDate <= d && x.endDate >= d);
          m.set(d, { state: "off", detail: leave?.kind === "holiday" ? "Holiday" : leave?.kind === "sick" ? "Off sick" : "Unavailable" });
        } else if (a === "free") m.set(d, { state: "free" });
        else {
          const on = others.find((b) => b.personIds.includes(p.id) && b.date <= d && bookingEndDate(b) >= d);
          const what = on ? on.title || `${on.kind ? (on.kind === "delivery" ? "Delivery · " : "Collection · ") : ""}${jobs.get(on.jobId)?.title ?? "another booking"}` : "another booking";
          m.set(d, { state: "busy", detail: a === "busy" ? what : `${what} (${a === "free_am" ? "free morning" : "free afternoon"})` });
        }
      }
      out.set(p.id, m);
    }
    return out;
  }, [people, days, jobId, data.bookings, data.absences, data.jobs]);
}

function summaryLine(states: Map<string, DayState> | undefined, days: string[]): { tone: "free" | "busy" | "off"; text: string } {
  if (!states || !days.length) return { tone: "free", text: "" };
  const busy = days.filter((d) => states.get(d)?.state === "busy");
  const off = days.filter((d) => states.get(d)?.state === "off");
  if (!busy.length && !off.length) return { tone: "free", text: days.length === 1 ? "Free that day" : `Free all ${days.length} days` };
  const parts: string[] = [];
  if (busy.length) parts.push(`Busy ${busy.length === 1 ? formatDayShort(busy[0]) : `${busy.length} days`}: ${[...new Set(busy.map((d) => states.get(d)!.detail))].join("; ")}`);
  if (off.length) parts.push(`${states.get(off[0])!.detail} ${off.length === 1 ? formatDayShort(off[0]) : `${off.length} days`}`);
  return { tone: off.length && !busy.length ? "off" : "busy", text: parts.join(" · ") };
}

export function TeamAllocator({
  value,
  onChange,
  dates,
  jobId,
  compact = false,
}: {
  value: TeamMemberDraft[];
  onChange: (v: TeamMemberDraft[]) => void;
  dates: Pick<Job, "startDate" | "endDate" | "weekendWork">;
  /** The project being edited (its own allocations don't count as clashes). */
  jobId?: string;
  /** In New project: a little tighter. */
  compact?: boolean;
}) {
  const { data, org } = useStore();
  const ui = useUI();
  const router = useRouter();
  const useResp = logisticsEnabled(org);
  const days = React.useMemo(() => projectDays(dates), [dates]);
  const chosen = value.map((m) => m.personId);
  const people = React.useMemo(() => installers(data.people, useResp, chosen), [data.people, useResp, chosen.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const states = useDayStates(people, days, jobId);
  const set = (personId: string, patch: Partial<TeamMemberDraft>) => onChange(value.map((m) => (m.personId === personId ? { ...m, ...patch } : m)));

  if (!days.length) return <p className="text-[14.5px] text-muted-foreground">Add the start and completion dates to allocate the team.</p>;
  if (!people.length)
    return (
      <p className="rounded-md bg-surface-2 px-3.5 py-3 text-[14.5px] text-muted-foreground ring-1 ring-line">
        {useResp ? "Nobody has the Fitter responsibility yet." : "No one in your team yet."} {useResp ? "Responsibilities are set for each person in " : ""}
        <button type="button" className="font-semibold text-accent-fg" onClick={() => { ui.closeForm(); router.push("/team"); }}>
          Team
        </button>
        {useResp ? " (edit a person → What they do)." : "."}
      </p>
    );

  return (
    <ul className={cn("grid grid-cols-[minmax(0,1fr)]", compact ? "gap-1.5" : "gap-2")} aria-label="Project team">
      {people.map((p) => {
        const m = value.find((x) => x.personId === p.id);
        const on = !!m;
        const sum = summaryLine(states.get(p.id), m?.mode === "days" ? draftDays(m, dates) : days);
        return (
          <li key={p.id} className={cn("min-w-0 rounded-md bg-card ring-1 transition-colors", on ? "ring-copper-500/50" : "ring-line-strong")} data-team-person={p.name}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((x) => x.personId !== p.id) : [...value, { personId: p.id, mode: "full", days: [] }])}
              className={cn("flex min-h-12 w-full items-start gap-2.5 rounded-md px-3 py-2 text-left", on ? "bg-selected" : "hover:bg-surface-2")}
            >
              <span className={cn("mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-[4px] ring-1", on ? "bg-charcoal text-white ring-charcoal" : "bg-card ring-line-strong")}>{on ? <Check className="size-3" aria-hidden /> : null}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className={cn("text-[14.5px]", on ? "font-semibold text-heading" : "font-medium text-foreground")}>{p.name}</span>
                  <span className="text-[13px] text-subtle">{p.kind === "subcontractor" ? `Sub · ${p.trade ?? p.company ?? ""}` : p.trade ?? "Employee"}</span>
                </span>
                {sum.text ? (
                  <span className="mt-0.5 flex items-center gap-1.5 text-[13px] leading-snug">
                    <span aria-hidden className={cn("size-2 shrink-0 rounded-full", sum.tone === "free" ? "bg-good-fg" : sum.tone === "busy" ? "bg-warning" : "bg-violet-500")} />
                    <span className={cn("min-w-0 truncate", sum.tone === "free" ? "text-good-fg" : sum.tone === "busy" ? "text-warn-fg" : "text-violet-700")} title={sum.text}>{sum.text}</span>
                  </span>
                ) : null}
              </span>
            </button>
            {m ? (
              <div className="border-t border-line px-3 pb-3 pt-2.5">
                <div role="radiogroup" aria-label={`${p.name}: when`} className="inline-flex rounded-md bg-surface-2 p-0.5 ring-1 ring-line">
                  {(["full", "days"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={m.mode === mode}
                      onClick={() => set(p.id, { mode, days: mode === "days" && !m.days.length ? days : m.days })}
                      className={cn("h-8 rounded-[5px] px-3 text-[13.5px] font-medium transition-colors", m.mode === mode ? "bg-card text-heading shadow-[0_1px_2px_rgb(17_17_17/0.08)] ring-1 ring-line" : "text-subtle hover:text-foreground")}
                    >
                      {mode === "full" ? `Full project (${days.length} day${days.length === 1 ? "" : "s"})` : "Specific days"}
                    </button>
                  ))}
                </div>
                {m.mode === "days" ? (
                  <div className="mt-2.5">
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${p.name}: days`}>
                      {pickerDays(m, dates).map((d) => {
                        const picked = m.days.includes(d);
                        const st = states.get(p.id)?.get(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            aria-pressed={picked}
                            title={`${dayTitle(d)}${st && st.state !== "free" ? ` — ${st.state === "off" ? st.detail : `busy: ${st.detail}`}` : " — free"}`}
                            onClick={() => set(p.id, { days: picked ? m.days.filter((x) => x !== d) : [...m.days, d].sort() })}
                            className={cn(
                              "relative flex h-9 min-w-[64px] items-center justify-center gap-1.5 rounded-md px-2 text-[13px] ring-1 transition-colors",
                              picked ? "bg-charcoal font-semibold text-white ring-charcoal" : "bg-card text-foreground ring-line-strong hover:bg-surface-2",
                            )}
                          >
                            {st && st.state !== "free" ? <span aria-hidden className={cn("size-1.5 rounded-full", st.state === "busy" ? "bg-warning" : "bg-violet-500")} /> : null}
                            {dayLabel(d)}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-1.5 text-[12.5px] text-subtle">
                      {m.days.length ? `${draftDays(m, dates).length} of ${pickerDays(m, dates).length} days` : <span className="font-semibold text-warn-fg">Choose at least one day</span>} · <span className="inline-block size-1.5 rounded-full bg-warning align-middle" /> busy · <span className="inline-block size-1.5 rounded-full bg-violet-500 align-middle" /> off
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Same rules as the server: each picked person needs at least one day. */
export const teamDraftError = (v: TeamMemberDraft[], dates: Pick<Job, "startDate" | "endDate" | "weekendWork">, people: Person[]) => {
  const empty = v.find((m) => m.mode === "days" && !draftDays(m, dates).length);
  return empty ? `Choose at least one day for ${people.find((p) => p.id === empty.personId)?.name ?? "each person"}, or take them off the team.` : null;
};

/* ------------------------------ Edit team dialog ------------------------------ */

export function EditTeamForm({ jobId }: { jobId: string }) {
  const { data, actions } = useStore();
  const ui = useUI();
  const j = data.jobs.find((x) => x.id === jobId);
  const team = React.useMemo(() => (j ? projectTeam(j, data.bookings) : []), [j, data.bookings]);
  const [draft, setDraft] = React.useState<TeamMemberDraft[]>(() => draftsFrom(team));
  const [clashes, setClashes] = React.useState<Clash[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (!j) return <p className="text-[15px] text-muted-foreground">This project no longer exists.</p>;
  const outside = team.filter((t) => t.outside.length);
  const save = async (confirmOverlap: boolean) => {
    const bad = teamDraftError(draft, j, data.people);
    if (bad) return setError(bad);
    setBusy(true);
    setError(null);
    const res = await actions.run<{ changed: number }>("saveProjectTeam", { jobId: j.id, input: { members: draft, confirmOverlap } });
    setBusy(false);
    if (!res.ok) {
      if (res.clashes?.length) return setClashes(res.clashes);
      return setError(Object.values(res.errors)[0] ?? "Couldn't save the team — nothing was changed.");
    }
    toast(res.value.changed ? `Team saved for ${j.title} — the calendar is updated` : "No changes to the team");
    ui.closeForm();
  };
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setClashes(null);
        void save(false);
      }}
    >
      <div className="rounded-lg bg-surface-2 px-3.5 py-3 ring-1 ring-line">
        <p className="truncate text-[15.5px] font-semibold text-heading">{j.title}</p>
        <p className="text-[14px] text-muted-foreground">
          {j.customerName} · {j.startDate ? `${formatDayShort(j.startDate)} – ${formatDayShort(j.endDate ?? j.startDate)}` : "No dates yet"}
        </p>
      </div>
      {error ? (
        <p role="alert" className="rounded-md bg-red-500/[0.06] px-3 py-2 text-[14.5px] text-danger-fg ring-1 ring-red-500/25">{error}</p>
      ) : null}
      {!canAllocateTo(j) ? (
        <p className="text-[14.5px] text-muted-foreground">{j.status === "completed" ? "This project is completed. Reopen it to change the team." : "People are allocated once the project is won and live."}</p>
      ) : (
        <TeamAllocator value={draft} onChange={(v) => { setClashes(null); setError(null); setDraft(v); }} dates={j} jobId={j.id} />
      )}
      {outside.length ? (
        <p className="text-[13.5px] text-subtle">
          Also booked outside the project dates (kept as they are): {outside.map((t) => `${data.people.find((p) => p.id === t.personId)?.name.split(" ")[0] ?? "Someone"} ${t.outside.map(formatDayShort).join(", ")}`).join("; ")}.
        </p>
      ) : null}
      {clashes ? (
        <div role="alert" className="rounded-lg bg-amber-500/10 p-3.5 ring-1 ring-amber-500/30">
          <p className="flex items-start gap-2 text-[15px] font-semibold text-warn-fg">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> Scheduling conflict
          </p>
          <ClashList clashes={clashes} />
          <div className="mt-3 flex flex-wrap gap-2 pl-6">
            <Button type="button" size="sm" variant="secondary" onClick={() => setClashes(null)}>
              Change it
            </Button>
            <Button type="button" size="sm" disabled={busy} onClick={() => void save(true)}>
              Book anyway
            </Button>
          </div>
        </div>
      ) : null}
      <p className="text-[13.5px] text-subtle">The project&apos;s dates don&apos;t change. Nobody is notified automatically — people see it next time they open My work.</p>
      <div className="sticky bottom-0 -mx-5 flex gap-2 border-t border-line bg-card px-5 pb-1 pt-3 sm:-mx-6 sm:px-6">
        <Button type="button" variant="secondary" className="flex-1" onClick={ui.closeForm}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" disabled={busy || !canAllocateTo(j)}>
          <Check /> {busy ? "Saving…" : "Save team"}
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------ Project page line ------------------------------ */

export function ProjectTeamPanel({ job: j }: { job: Job }) {
  const { data, can } = useStore();
  const ui = useUI();
  const team = projectTeam(j, data.bookings as Booking[]).filter((t) => t.days.length || t.outside.length);
  const manage = can("schedule.manage") && canAllocateTo(j);
  if (!team.length && !manage) return null;
  const name = (id: string) => data.people.find((p) => p.id === id)?.name ?? "Someone";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-3 text-[14.5px]" aria-label="Project team">
      <span className="flex items-center gap-2 font-medium text-subtle">
        <UsersRound className="size-4" aria-hidden /> Team
      </span>
      {team.length ? (
        team.map((t) => (
          <span key={t.personId} className="min-w-0 text-foreground">
            <span className="font-semibold text-heading">{name(t.personId)}</span> <span className="text-subtle">· {allocationSummary(t, formatDayShort)}</span>
          </span>
        ))
      ) : (
        <span className="font-semibold text-warn-fg">Unassigned</span>
      )}
      {manage ? (
        <button type="button" onClick={() => ui.openForm({ form: "team", jobId: j.id })} className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-[14px] font-semibold text-accent-fg hover:bg-surface-2">
          <UsersRound className="size-3.5" aria-hidden /> {team.length ? "Edit team" : "Allocate team"}
        </button>
      ) : null}
    </div>
  );
}
