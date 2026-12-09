"use client";

/**
 * Project logistics (optional feature): the material delivery and waste collection
 * for a project.
 *
 *  - <LogisticsFields>: the "Project logistics" section, used in New project and in
 *    the project page's Edit logistics dialog. Suggested dates follow the project's
 *    dates until someone picks a date; people pickers show who's free, busy or off.
 *  - <ProjectLogisticsPanel>: under the project's dates on the project page — what's
 *    booked, anything flagged after the dates changed (with a suggested date to
 *    confirm), and Edit.
 */
import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Check, Pencil, Recycle, Truck } from "lucide-react";
import { useStore } from "@/lib/store/store";
import type { Booking, Job, LogisticsKind, Person } from "@/lib/types";
import {
  LOGISTICS_KINDS, LOGISTICS_LABEL, RESPONSIBILITY_LABEL, RESPONSIBILITY_FOR, availabilityOn, earliestDate, logisticsBlockedReason, logisticsEnabled, logisticsFlags, logisticsFor, peopleFor, suggestedDate,
} from "@/lib/logistics";
import { formatDayShort, formatTimeRange } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/sheet";
import { toast } from "@/components/ui/toaster";

export const LOGISTICS_ICON: Record<LogisticsKind, typeof Truck> = { delivery: Truck, waste: Recycle };

export interface PartDraft {
  required: boolean;
  date: string;
  /** Someone chose the date: it no longer follows the project's dates. */
  touched: boolean;
  startTime: string;
  endTime: string;
  personIds: string[];
  notes: string;
}
export type LogisticsDraft = Record<LogisticsKind, PartDraft>;

const blank = (): PartDraft => ({ required: false, date: "", touched: false, startTime: "", endTime: "", personIds: [], notes: "" });

export function draftFrom(bookings: { delivery?: Booking; waste?: Booking }): LogisticsDraft {
  const one = (b?: Booking): PartDraft =>
    b ? { required: true, date: b.date, touched: true, startTime: b.startTime ?? "", endTime: b.endTime ?? "", personIds: b.personIds, notes: b.notes ?? "" } : blank();
  return { delivery: one(bookings.delivery), waste: one(bookings.waste) };
}
export const emptyDraft = (): LogisticsDraft => ({ delivery: blank(), waste: blank() });

/** What goes to the server: only the parts that are ticked (or were, to cancel them). */
export function draftInput(d: LogisticsDraft, dates: Pick<Job, "startDate" | "endDate">) {
  const part = (k: LogisticsKind) => {
    const p = d[k];
    const date = p.touched ? p.date : suggestedDate(dates, k) ?? p.date;
    return { required: p.required, date, startTime: p.startTime, endTime: p.startTime ? p.endTime : "", personIds: p.personIds, notes: p.notes };
  };
  return { delivery: part("delivery"), waste: part("waste") };
}

type Clash = { kind?: "booking" | "absence"; personName: string; jobTitle: string; when: string; logistics?: LogisticsKind };

export function ClashList({ clashes }: { clashes: Clash[] }) {
  return (
    <ul className="mt-1 space-y-1 pl-6 text-[15px] text-foreground">
      {clashes.map((c, i) => (
        <li key={i}>
          {c.logistics ? <span className="font-medium text-subtle">{LOGISTICS_LABEL[c.logistics]}: </span> : null}
          <strong>{c.personName}</strong> {c.kind === "absence" ? `is on approved ${c.jobTitle}` : `is already on ${c.jobTitle}`} ({c.when}).
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------ The form section ------------------------------ */

export function LogisticsFields({
  value,
  onChange,
  dates,
  status,
  excludeIds = [],
  errors = {},
  inDialog = false,
}: {
  value: LogisticsDraft;
  onChange: (d: LogisticsDraft) => void;
  dates: Pick<Job, "startDate" | "endDate" | "title">;
  status: Job["status"];
  /** The bookings being edited (so they don't count as clashing with themselves). */
  excludeIds?: string[];
  errors?: Record<string, string>;
  /** Inside the Edit logistics dialog, whose title already says "Project logistics". */
  inDialog?: boolean;
}) {
  const blocked = logisticsBlockedReason({ status, title: dates.title });
  return (
    <section aria-labelledby={inDialog ? undefined : "logistics-h"} aria-label={inDialog ? "Project logistics" : undefined} className={inDialog ? "" : "rounded-lg bg-surface-2/60 p-4 ring-1 ring-line"}>
      {inDialog ? (
        !blocked ? <p className="text-[13.5px] text-subtle">Booked in the calendar when you save.</p> : null
      ) : (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 id="logistics-h" className="text-[16px] font-semibold text-heading">
            Project logistics <span className="text-[14px] font-normal text-subtle">(optional)</span>
          </h3>
          {!blocked ? <p className="text-[13.5px] text-subtle">Booked in the calendar when you save.</p> : null}
        </div>
      )}
      {blocked ? (
        <p className="mt-2 text-[14.5px] text-muted-foreground">{blocked}</p>
      ) : (
        <div className="mt-3 space-y-3">
          {LOGISTICS_KINDS.map((k) => (
            <LogisticsPart key={k} kind={k} part={value[k]} onChange={(p) => onChange({ ...value, [k]: p })} dates={dates} excludeIds={excludeIds} errors={errors} />
          ))}
        </div>
      )}
    </section>
  );
}

function LogisticsPart({ kind, part, onChange, dates, excludeIds, errors }: { kind: LogisticsKind; part: PartDraft; onChange: (p: PartDraft) => void; dates: Pick<Job, "startDate" | "endDate">; excludeIds: string[]; errors: Record<string, string> }) {
  const Icon = LOGISTICS_ICON[kind];
  const suggestion = suggestedDate(dates, kind);
  const earliest = earliestDate(dates, kind);
  const date = part.touched ? part.date : suggestion ?? part.date;
  const set = (patch: Partial<PartDraft>) => onChange({ ...part, ...patch });
  const id = `lg-${kind}`;
  const tooEarly = !!(earliest && date && date < earliest);
  return (
    <div className={cn("rounded-md bg-card ring-1 ring-line", part.required && "ring-line-strong")}>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3.5 py-2.5">
        <input type="checkbox" checked={part.required} onChange={(e) => set({ required: e.target.checked })} className="size-[18px] accent-[#d26f20]" />
        <Icon className="size-[18px] text-muted-foreground" aria-hidden />
        <span className="text-[15.5px] font-medium text-heading">{kind === "delivery" ? "Material delivery required" : "Waste collection required"}</span>
      </label>
      {part.required ? (
        <div className="space-y-3 border-t border-line px-3.5 pb-3.5 pt-3">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div>
              <label htmlFor={`${id}-date`} className="mb-1 block text-[14px] font-medium text-foreground/90">
                {kind === "delivery" ? "Delivery date" : "Collection date"}
              </label>
              <Input
                id={`${id}-date`}
                type="date"
                min={earliest}
                value={date}
                onChange={(e) => set({ date: e.target.value, touched: true })}
                aria-invalid={tooEarly || !!errors[`${kind}.date`]}
              />
              {tooEarly || errors[`${kind}.date`] ? (
                <p role="alert" className="mt-1 text-[13.5px] text-danger-fg">{errors[`${kind}.date`] ?? `Can't be before the expected completion (${formatDayShort(earliest!)}).`}</p>
              ) : !suggestion ? (
                <p className="mt-1 text-[13.5px] text-subtle">{kind === "delivery" ? "Add a start date to get a suggestion." : "Add a completion date to get a suggestion."}</p>
              ) : date === suggestion ? (
                <p className="mt-1 text-[13.5px] text-subtle">{kind === "delivery" ? "Suggested: the day before the start." : "The expected completion date."}</p>
              ) : (
                <p className="mt-1 text-[13.5px] text-subtle">
                  Suggested {formatDayShort(suggestion)}.{" "}
                  <button type="button" className="font-semibold text-accent-fg" onClick={() => set({ date: suggestion, touched: false })}>
                    Use it
                  </button>
                </p>
              )}
            </div>
            <div>
              <span className="mb-1 block text-[14px] font-medium text-foreground/90">Time (optional)</span>
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                <Input type="time" step={900} aria-label={`${LOGISTICS_LABEL[kind]} start time`} value={part.startTime} onChange={(e) => set({ startTime: e.target.value, endTime: part.endTime || (e.target.value ? addHour(e.target.value) : "") })} />
                <span className="text-muted-foreground">to</span>
                <Input type="time" step={900} aria-label={`${LOGISTICS_LABEL[kind]} end time`} value={part.endTime} disabled={!part.startTime} onChange={(e) => set({ endTime: e.target.value })} />
              </div>
              {!part.startTime ? <p className="mt-1 text-[13.5px] text-subtle">No time: it takes the whole day for whoever is on it.</p> : null}
              {errors[`${kind}.endTime`] ? <p role="alert" className="mt-1 text-[13.5px] text-danger-fg">{errors[`${kind}.endTime`]}</p> : null}
            </div>
          </div>
          <PeopleWithAvailability
            kind={kind}
            slot={{ date, startTime: part.startTime || undefined, endTime: part.startTime ? part.endTime || undefined : undefined }}
            selected={part.personIds}
            onChange={(personIds) => set({ personIds })}
            excludeIds={excludeIds}
          />
          <div>
            <label htmlFor={`${id}-notes`} className="mb-1 block text-[14px] font-medium text-foreground/90">
              Notes (optional)
            </label>
            <Textarea id={`${id}-notes`} value={part.notes} onChange={(e) => set({ notes: e.target.value })} className="min-h-16" placeholder={kind === "delivery" ? "e.g. Unload into the garage. Needs two people." : "e.g. About 12 bags of uplifted tiles."} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

const addHour = (t: string) => `${String(Math.min(23, parseInt(t, 10) + 1)).padStart(2, "0")}:${t.slice(3)}`;

/** People to put on a delivery/collection, with each person's commitments on that day. */
export function PeopleWithAvailability({
  kind,
  slot,
  selected,
  onChange,
  excludeIds = [],
}: {
  kind: LogisticsKind;
  slot: { date: string; startTime?: string; endTime?: string };
  selected: string[];
  onChange: (ids: string[]) => void;
  excludeIds?: string[];
}) {
  const { data } = useStore();
  const jobs = React.useMemo(() => new Map(data.jobs.map((j) => [j.id, j])), [data.jobs]);
  const list = peopleFor(data.people, kind, selected);
  const want = RESPONSIBILITY_FOR[kind];
  const others = data.bookings.filter((b) => !excludeIds.includes(b.id));
  const avail = slot.date ? availabilityOn(list, slot, others, data.absences, jobs) : list.map((person) => ({ person, state: "free" as const, detail: undefined, also: undefined as string[] | undefined }));
  const [showAll, setShowAll] = React.useState(false);
  const withRole = avail.filter((a) => a.person.responsibilities?.includes(want));
  const shown = showAll || !withRole.length ? avail : avail.filter((a) => a.person.responsibilities?.includes(want) || selected.includes(a.person.id));
  return (
    <fieldset>
      <legend className="mb-1 flex w-full items-baseline justify-between gap-2 text-[14px] font-medium text-foreground/90">
        <span>{kind === "delivery" ? "Delivery team" : "Collection team"}</span>
        {!selected.length ? <span className="text-[13.5px] font-semibold text-warn-fg">Unassigned</span> : null}
      </legend>
      <ul className="grid gap-1.5">
        {shown.map(({ person: p, state, detail, also }) => {
          const on = selected.includes(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onChange(on ? selected.filter((x) => x !== p.id) : [...selected, p.id])}
                className={cn(
                  "flex min-h-12 w-full items-start gap-2.5 rounded-md px-3 py-2 text-left ring-1 transition-colors",
                  on ? "bg-selected ring-copper-500/50" : "bg-card ring-line-strong hover:bg-surface-2",
                )}
              >
                <span className={cn("mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-[4px] ring-1", on ? "bg-charcoal text-white ring-charcoal" : "bg-card ring-line-strong")}>{on ? <Check className="size-3" aria-hidden /> : null}</span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-[14.5px]", on ? "font-semibold text-heading" : "font-medium text-foreground")}>{p.name}</span>
                  <AvailabilityLine state={state} detail={detail} person={p} />
                  {also?.length ? <span className="mt-0.5 block truncate text-[12.5px] text-subtle" title={also.join("; ")}>Also that day: {also.join("; ")}</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {withRole.length && withRole.length < avail.length ? (
        <button type="button" onClick={() => setShowAll((s) => !s)} className="mt-1.5 text-[14px] font-semibold text-accent-fg">
          {showAll ? `Only show ${RESPONSIBILITY_LABEL[want].toLowerCase()} team` : `Show everyone (${avail.length})`}
        </button>
      ) : null}
      {!selected.length ? <p className="mt-1.5 text-[13.5px] text-subtle">You can leave it unassigned and choose someone later.</p> : null}
    </fieldset>
  );
}

function AvailabilityLine({ state, detail, person }: { state: "free" | "busy" | "off"; detail?: string; person: Person }) {
  return (
    <span className="mt-0.5 flex items-center gap-1.5 text-[13px] leading-snug">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", state === "free" ? "bg-good-fg" : state === "busy" ? "bg-warning" : "bg-violet-500")} />
      <span title={detail} className={cn("min-w-0 truncate", state === "free" ? "text-good-fg" : state === "busy" ? "text-warn-fg" : "text-violet-700")}>
        {state === "free" ? `Free${person.kind === "subcontractor" ? ` · ${person.company ?? "Subcontractor"}` : ""}` : state === "busy" ? `Busy: ${detail}` : detail}
      </span>
    </span>
  );
}

/* ------------------------------ Project page panel ------------------------------ */

export function ProjectLogisticsPanel({ job: j }: { job: Job }) {
  const { data, org, can, actions } = useStore();
  const [editing, setEditing] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [flagClash, setFlagClash] = React.useState<{ bookingId: string; clashes: Clash[] } | null>(null);
  if (!logisticsEnabled(org)) return null;
  const current = logisticsFor(data.bookings, j.id);
  const flags = logisticsFlags(j, data.bookings);
  const manage = can("schedule.manage");
  const blocked = logisticsBlockedReason(j);
  if (!current.delivery && !current.waste && (blocked || !manage)) return null;
  const people = new Map(data.people.map((p) => [p.id, p]));
  const resolve = async (bookingId: string, action: "move" | "keep", confirmOverlap = false) => {
    setBusy(bookingId);
    const res = await actions.run("resolveLogisticsFlag", { bookingId, action, confirmOverlap });
    setBusy(null);
    if (!res.ok) {
      if (res.clashes?.length) return setFlagClash({ bookingId, clashes: res.clashes });
      return toast(Object.values(res.errors)[0] ?? "Couldn't change it — nothing was changed", "error");
    }
    setFlagClash(null);
    toast(action === "move" ? "Moved to the suggested date" : "Kept the agreed date");
  };
  return (
    <div className="mt-3 border-t border-line pt-3" aria-label="Project logistics">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {LOGISTICS_KINDS.map((k) => {
          const b = current[k];
          const Icon = LOGISTICS_ICON[k];
          return (
            <div key={k} className="flex min-w-0 items-center gap-2 text-[14.5px]">
              <Icon className="size-4 shrink-0 text-subtle" aria-hidden />
              <span className="font-medium text-subtle">{k === "delivery" ? "Delivery" : "Collection"}</span>
              {b ? (
                <span className="min-w-0 truncate text-foreground">
                  <span className="font-semibold text-heading">{formatDayShort(b.date)}</span>
                  {b.startTime ? <span className="tabular"> · {formatTimeRange(b.startTime, b.endTime)}</span> : null} ·{" "}
                  {b.personIds.length ? b.personIds.map((id) => people.get(id)?.name.split(" ")[0] ?? "Someone").join(", ") : <span className="font-semibold text-warn-fg">Unassigned</span>}
                </span>
              ) : (
                <span className="text-subtle">Not booked</span>
              )}
            </div>
          );
        })}
        {manage && !blocked ? (
          <button type="button" onClick={() => setEditing(true)} className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-[14px] font-semibold text-accent-fg hover:bg-surface-2">
            <Pencil className="size-3.5" aria-hidden /> {current.delivery || current.waste ? "Edit logistics" : "Add delivery or collection"}
          </button>
        ) : null}
      </div>
      {flags.length ? (
        <ul className="mt-3 space-y-2">
          {flags.map((f) => (
            <li key={f.booking.id} role="status" className="rounded-md bg-amber-500/[0.08] px-3.5 py-3 ring-1 ring-amber-500/30">
              <p className="flex items-start gap-2 text-[14.5px] text-foreground">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn-fg" aria-hidden />
                <span>
                  {f.reason === "moved" ? (
                    <>
                      The project&apos;s {f.kind === "delivery" ? "start" : "completion"} moved from {formatDayShort(f.was!)} to <strong>{formatDayShort(f.now!)}</strong>. The {LOGISTICS_LABEL[f.kind].toLowerCase()} is still on{" "}
                      <strong>{formatDayShort(f.booking.date)}</strong>
                      {f.booking.dateMode === "agreed" ? " (an agreed date)" : ""}. Suggested: <strong>{formatDayShort(f.suggested!)}</strong>.
                    </>
                  ) : (
                    <>
                      The collection on <strong>{formatDayShort(f.booking.date)}</strong> is before the expected completion ({formatDayShort(f.now!)}). Suggested: <strong>{formatDayShort(f.suggested!)}</strong>.
                    </>
                  )}
                </span>
              </p>
              {manage ? (
                <div className="mt-2 flex flex-wrap gap-2 pl-6">
                  <Button size="sm" disabled={busy === f.booking.id} onClick={() => void resolve(f.booking.id, "move")}>
                    Move to {formatDayShort(f.suggested!)}
                  </Button>
                  {f.reason === "moved" ? (
                    <Button size="sm" variant="secondary" disabled={busy === f.booking.id} onClick={() => void resolve(f.booking.id, "keep")}>
                      Keep {formatDayShort(f.booking.date)}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {flagClash?.bookingId === f.booking.id ? (
                <div className="mt-2 pl-6">
                  <p className="text-[14.5px] font-semibold text-warn-fg">That date clashes:</p>
                  <ClashList clashes={flagClash.clashes} />
                  <div className="mt-2 flex gap-2 pl-6">
                    <Button size="sm" variant="secondary" onClick={() => setFlagClash(null)}>
                      Leave it
                    </Button>
                    <Button size="sm" onClick={() => void resolve(f.booking.id, "move", true)}>
                      Move anyway
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {editing ? <EditLogisticsDialog job={j} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}

function EditLogisticsDialog({ job: j, onClose }: { job: Job; onClose: () => void }) {
  const { data, actions } = useStore();
  const current = logisticsFor(data.bookings, j.id);
  const [draft, setDraft] = React.useState<LogisticsDraft>(() => draftFrom(current));
  const [clashes, setClashes] = React.useState<Clash[] | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const save = async (confirmOverlap: boolean) => {
    setBusy(true);
    setErrors({});
    const res = await actions.run("saveProjectLogistics", { jobId: j.id, input: { ...draftInput(draft, j), confirmOverlap } });
    setBusy(false);
    if (!res.ok) {
      if (res.clashes?.length) return setClashes(res.clashes);
      return setErrors(res.errors);
    }
    const cancelled = LOGISTICS_KINDS.filter((k) => current[k] && !draft[k].required);
    toast(cancelled.length ? `Saved — ${cancelled.map((k) => LOGISTICS_LABEL[k].toLowerCase()).join(" and ")} cancelled` : "Delivery and collection saved in the calendar");
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Project logistics" description={`${j.title} · ${j.customerName}`} className="sm:w-[min(640px,calc(100vw-2rem))]">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setClashes(null);
            void save(false);
          }}
          className="space-y-4"
        >
          <p className="text-[14.5px] text-muted-foreground">
            Starts <strong className="text-heading">{j.startDate ? formatDayShort(j.startDate) : "not set"}</strong> · expected completion{" "}
            <strong className="text-heading">{j.endDate ? formatDayShort(j.endDate) : "not set"}</strong>
          </p>
          {Object.keys(errors).length ? (
            <p role="alert" className="rounded-md bg-red-500/[0.06] px-3 py-2 text-[14.5px] text-danger-fg ring-1 ring-red-500/25">
              {errors._ ?? Object.values(errors)[0]}
            </p>
          ) : null}
          <LogisticsFields value={draft} onChange={(d) => { setClashes(null); setDraft(d); }} dates={j} status={j.status} excludeIds={[current.delivery?.id, current.waste?.id].filter(Boolean) as string[]} errors={errors} inDialog />
          {LOGISTICS_KINDS.some((k) => current[k] && !draft[k].required) ? (
            <p className="text-[14.5px] text-warn-fg">Unticking cancels the booking and takes it off the calendar.</p>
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
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              <Check /> {busy ? "Saving…" : "Save logistics"}
            </Button>
          </div>
          <p className="text-[13.5px] text-subtle">
            Nobody is notified automatically. <Link href="/week" className="font-medium text-accent-fg">Open calendar</Link>
          </p>
        </form>
      </DialogContent>
    </Dialog>
  );
}
