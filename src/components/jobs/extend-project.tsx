"use client";

/**
 * Project schedule on the project page, and the "Extend project" dialog.
 *
 *  - No extensions: just Start and Finish (nothing duplicated).
 *  - Extended: original start and finish, current finish, total extension and
 *    how many times, with the history (who, when, why) a tap away.
 *  - "Edit dates" stays for genuine mistakes (recorded as a correction).
 *  - Extending never moves anyone's allocations; afterwards Bob says who is
 *    allocated and where their allocations stop, so the extra days can be resourced.
 */
import * as React from "react";
import { CalendarClock, CalendarPlus, Check, ChevronDown, History, Pencil } from "lucide-react";
import { projectDays } from "@/lib/project-team";
import { BTN_QUIET, EASE, FOCUS, Line } from "./project-ui";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import type { ExtensionReason, Job, WeekendWork } from "@/lib/types";
import { EXTENSION_REASONS, REASON_LABEL, calendarDays, projectSchedule } from "@/lib/extensions";
import { addDays } from "@/lib/dates";
import { cn, timeAgo } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/sheet";
import { toast } from "@/components/ui/toaster";

const show = (d?: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "Not set");
const LIVE = (j: Job) => !["completed", "lost", "quoted"].includes(j.status);

export function ProjectSchedulePanel({ job: j }: { job: Job }) {
  const { data, actions, can } = useStore();
  const s = projectSchedule(j, data.projectExtensions ?? []);
  const [editing, setEditing] = React.useState(false);
  const [extending, setExtending] = React.useState(false);
  const [history, setHistory] = React.useState(false);
  const [start, setStart] = React.useState(j.startDate ?? "");
  const [end, setEnd] = React.useState(j.endDate ?? "");
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setStart(j.startDate ?? "");
    setEnd(j.endDate ?? "");
  }, [j.startDate, j.endDate]);
  const save = async () => {
    if (start && end && end < start) return setError("The finish date can't be before the start.");
    const res = await actions.updateJob(j.id, { startDate: start || null, endDate: end || null });
    if (!res.ok) return setError(Object.values(res.errors)[0] ?? "Couldn't save the dates");
    toast("Dates corrected", "success");
    setError(null);
    setEditing(false);
  };
  const write = can("jobs.write");
  const canExtend = write && LIVE(j) && !!s.currentEnd;

  if (editing)
    return (
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="block">
          <span className="mb-1 block text-[13.5px] font-medium text-subtle">Start</span>
          <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="w-[170px]" aria-label="Start date" />
        </label>
        <label className="block">
          <span className="mb-1 block text-[13.5px] font-medium text-subtle">Finish</span>
          <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="w-[170px]" aria-label="Finish date" />
        </label>
        <Button type="submit">
          <Check /> Save dates
        </Button>
        <Button variant="ghost" onClick={() => setEditing(false)}>
          Cancel
        </Button>
        {error ? (
          <p role="alert" className="w-full text-[14px] text-danger-fg">{error}</p>
        ) : (
          <p className="w-full text-[13.5px] text-subtle">For correcting a mistake. If the work is taking longer, use Extend project instead so the original plan is kept.</p>
        )}
      </form>
    );

  const working = j.startDate ? projectDays(j).length : 0;
  const weeks = s.currentDuration && s.currentDuration > 21 ? ` · ${Math.round(s.currentDuration / 7)} weeks` : "";
  return (
    <div data-testid="project-dates">
      <dl className="divide-y divide-line">
        {s.extended ? (
          <>
            <Line label="Original dates" value={`${show(s.originalStart)} – ${show(s.originalEnd)}`} muted />
            <Line label="Revised finish" value={show(s.currentEnd)} strong testId="revised-finish" />
            <div className="flex items-baseline justify-between gap-4 py-1.5">
              <dt className="text-[13.5px] text-muted-foreground">Extended</dt>
              <dd>
                <button type="button" onClick={() => setHistory((h) => !h)} aria-expanded={history} data-testid="extension-history-toggle" className={cn("-mr-2 inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[14px] font-semibold text-heading hover:bg-surface-2", EASE, FOCUS)}>
                  <CalendarClock className="size-3.5 text-warn-fg" aria-hidden /> +{s.extensionDays} day{s.extensionDays === 1 ? "" : "s"} · {s.extensions.length} extension{s.extensions.length === 1 ? "" : "s"}
                  <ChevronDown className={cn("size-3.5 text-subtle transition-transform duration-150 motion-reduce:transition-none", history && "rotate-180")} aria-hidden />
                </button>
              </dd>
            </div>
          </>
        ) : (
          <>
            <Line label="Start" value={j.startDate ? show(j.startDate) : <span className="text-subtle">Not set</span>} strong={!!j.startDate} />
            <Line label="Finish" value={j.endDate ? show(j.endDate) : <span className="text-subtle">Not set</span>} strong={!!j.endDate} />
          </>
        )}
        {working ? <Line label="Working days" value={`${working}${weeks}${j.weekendWork === "saturday" ? " · includes Saturdays" : j.weekendWork === "weekend" ? " · includes weekends" : ""}`} /> : null}
        {j.completedOn ? <Line label="Completed" value={<>{show(j.completedOn)}{s.overrunDays ? <span className="text-warn-fg"> · {s.overrunDays} days late</span> : null}</>} /> : null}
      </dl>
      {canExtend || write ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {canExtend ? (
            <button type="button" onClick={() => setExtending(true)} className={BTN_QUIET} data-testid="extend-project">
              <CalendarPlus className="size-3.5" aria-hidden /> Extend project
            </button>
          ) : null}
          {write ? (
            <button type="button" onClick={() => setEditing(true)} className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-muted-foreground hover:bg-surface-3 hover:text-heading", EASE, FOCUS)}>
              <Pencil className="size-3.5" aria-hidden /> Edit dates
            </button>
          ) : null}
        </div>
      ) : null}
      {history && s.extended ? (
        <ol className="mt-2 divide-y divide-line rounded-lg bg-surface-2/60 ring-1 ring-inset ring-line" aria-label="Extension history">
          {[...s.extensions].reverse().map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3.5 py-2.5 text-[14.5px]">
              <History className="size-3.5 shrink-0 self-center text-subtle" aria-hidden />
              <span className="font-semibold text-heading">
                +{e.days} day{e.days === 1 ? "" : "s"}: {show(e.previousEnd)} → {show(e.newEnd)}
              </span>
              <span className="text-muted-foreground">{REASON_LABEL[e.reason]}</span>
              <span className="ml-auto text-[13px] text-subtle">
                {e.createdBy} · {timeAgo(e.createdAt)}
              </span>
              {e.notes ? <p className="w-full pl-6 text-[14px] text-muted-foreground">{e.notes}</p> : null}
            </li>
          ))}
        </ol>
      ) : null}
      {extending ? <ExtendDialog job={j} currentEnd={s.currentEnd!} onClose={() => setExtending(false)} /> : null}
    </div>
  );
}

export function ExtendDialog({ job: j, currentEnd, onClose }: { job: Job; currentEnd: string; onClose: () => void }) {
  const { actions, data } = useStore();
  const ui = useUI();
  const [newEnd, setNewEnd] = React.useState(addDays(currentEnd, 7));
  const [reason, setReason] = React.useState<ExtensionReason | "">("");
  const [notes, setNotes] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const days = newEnd ? calendarDays(currentEnd, newEnd) : 0;
  const submit = async () => {
    const fe: Record<string, string> = {};
    if (!newEnd || days <= 0) fe.newEnd = `Choose a date after ${show(currentEnd)}`;
    if (!reason) fe.reason = "Choose a reason";
    if (Object.keys(fe).length) return setErrors(fe);
    setBusy(true);
    const r = await actions.run<{ allocationsEndBefore: { personId: string; lastDay: string }[] }>("extendProject", { jobId: j.id, input: { newEnd, reason, notes: notes.trim() || undefined } });
    setBusy(false);
    if (!r.ok) return setErrors(r.errors);
    const people = new Map(data.people.map((p) => [p.id, p.name.split(" ")[0]]));
    const short = r.value.allocationsEndBefore.map((a) => people.get(a.personId) ?? "Someone");
    toast(`Extended by ${days} day${days === 1 ? "" : "s"}.${short.length ? ` ${short.join(", ")}'s allocations weren't extended — allocate resources for the extra days.` : " No one is allocated for the extra days yet."}`, "success", {
      action: { label: "Allocate", run: () => ui.openForm({ form: "booking", jobId: j.id, date: addDays(currentEnd, 1) }) },
    });
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Extend project" description={`${j.title} · ${j.customerName}`}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="rounded-xl bg-surface-2 px-4 py-3 text-[15px]">
            <span className="text-subtle">Current planned finish </span>
            <strong className="font-semibold text-heading">{show(currentEnd)}</strong>
          </div>
          <Field label="New finish date" htmlFor="ext-end" error={errors.newEnd} hint={days > 0 ? `+${days} calendar day${days === 1 ? "" : "s"}` : undefined}>
            <Input id="ext-end" type="date" min={addDays(currentEnd, 1)} value={newEnd} onChange={(e) => setNewEnd(e.target.value)} />
          </Field>
          <Field label="Reason" htmlFor="ext-reason" error={errors.reason}>
            <NativeSelect id="ext-reason" value={reason} onChange={(e) => setReason(e.target.value as ExtensionReason)}>
              <option value="" disabled>
                Choose a reason…
              </option>
              {EXTENSION_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Notes (optional)" htmlFor="ext-notes" error={errors.notes}>
            <Textarea id="ext-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-20" placeholder="e.g. Worktops delayed by the supplier" />
          </Field>
          <p className="text-[13.5px] text-subtle">The original plan is kept. Team allocations aren&apos;t extended — you allocate people for the extra days yourself.</p>
          {errors._ ? <p role="alert" className="text-[14.5px] text-danger-fg">{errors._}</p> : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} className="h-12 flex-1 lg:h-10">
              {busy ? "Saving…" : days > 0 ? `Confirm extension (+${days} day${days === 1 ? "" : "s"})` : "Confirm extension"}
            </Button>
            <Button type="button" variant="ghost" className="h-12 lg:h-10" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const WEEKEND_OPTIONS: { value: WeekendWork | null; label: string; short: string }[] = [
  { value: null, label: "Monday to Friday", short: "Mon–Fri" },
  { value: "saturday", label: "Monday to Saturday", short: "+ Saturday" },
  { value: "weekend", label: "Every day, weekends included", short: "+ Weekends" },
];

/**
 * Which days are working days on the project. Weekend days that aren't working days are never
 * flagged as unassigned, and "full project" allocations skip them.
 */
export function WeekendWorkPicker({ value, onChange, className }: { value: WeekendWork | null; onChange: (v: WeekendWork | null) => void; className?: string }) {
  return (
    <fieldset className={className}>
      <legend className="mb-1.5 text-[14px] font-medium text-heading">Working days</legend>
      <div role="radiogroup" aria-label="Working days" className="inline-flex rounded-lg bg-surface-2 p-1 ring-1 ring-line">
        {WEEKEND_OPTIONS.map((o) => {
          const on = (value ?? null) === o.value;
          return (
            <button
              key={o.short}
              type="button"
              role="radio"
              aria-checked={on}
              title={o.label}
              onClick={() => onChange(o.value)}
              className={cn(
                "min-h-10 rounded-md px-3 text-[14px] font-medium transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none lg:min-h-8",
                on ? "bg-card text-heading shadow-sm ring-1 ring-line" : "text-muted-foreground hover:text-heading active:bg-card/60",
              )}
            >
              {o.short}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * Correct the project's dates (for genuine mistakes). Same save and wording as the
 * schedule panel's Edit dates; extending the project has its own dialog so the original plan is kept.
 * Never changes anyone's allocations.
 */
export function EditDatesDialog({ job: j, onClose, onExtend }: { job: Job; onClose: () => void; onExtend?: () => void }) {
  const { actions } = useStore();
  const [start, setStart] = React.useState(j.startDate ?? "");
  const [end, setEnd] = React.useState(j.endDate ?? "");
  const [weekend, setWeekend] = React.useState<WeekendWork | null>(j.weekendWork ?? null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    if (start && end && end < start) return setError("The completion date can't be before the start.");
    setBusy(true);
    const res = await actions.updateJob(j.id, { startDate: start || null, endDate: end || null, weekendWork: start ? weekend : null });
    setBusy(false);
    if (!res.ok) return setError(Object.values(res.errors)[0] ?? "Couldn't save the dates");
    toast(j.startDate ? "Dates corrected" : "Dates saved", "success");
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={j.startDate ? "Edit dates" : "Add dates"} description={`${j.title} · ${j.customerName}`}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Start date" htmlFor="dates-start">
              <Input id="dates-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Completion date" htmlFor="dates-end">
              <Input id="dates-end" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          {start ? <WeekendWorkPicker value={weekend} onChange={setWeekend} /> : null}
          {j.startDate ? (
            <p className="text-[13.5px] text-subtle">
              For correcting a mistake. Team allocations stay as they are.
              {onExtend ? (
                <>
                  {" "}If the work is taking longer,{" "}
                  <button type="button" className="font-semibold text-accent-fg hover:underline" onClick={onExtend}>
                    extend the project
                  </button>{" "}
                  instead so the original plan is kept.
                </>
              ) : null}
            </p>
          ) : (
            <p className="text-[13.5px] text-subtle">The project shows on the calendar across these dates. Allocating people never changes them.</p>
          )}
          {error ? <p role="alert" className="text-[14.5px] text-danger-fg">{error}</p> : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} className="h-12 flex-1 lg:h-10">
              <Check /> {busy ? "Saving…" : "Save dates"}
            </Button>
            <Button type="button" variant="ghost" className="h-12 lg:h-10" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
