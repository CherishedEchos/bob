"use client";

/**
 * Schedule a task in the diary — from a task ("Schedule in diary") or from the diary
 * ("Add to diary" → Task, picking an existing task or typing a new one).
 *
 *  - The task stays the record: its title and done state show on the diary, and ticking it
 *    off in either place is the same tick.
 *  - At most one slot per task: scheduling it again moves the slot (the server enforces this).
 *  - Without a specific time it doesn't block anyone's day; a timed slot counts in clash checks.
 *  - Taking it out of the diary keeps the task.
 */
import * as React from "react";
import { AlertTriangle, Check, Trash2 } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useUI, type FormPrefill } from "@/lib/store/ui";
import type { Booking, Task } from "@/lib/types";
import { cn, todayKey } from "@/lib/utils";
import { formatDayShort } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { BookingForm } from "./team-forms";

type Clash = { kind?: "booking" | "absence"; personName: string; jobTitle: string; when: string };

/** The diary opens slots with the booking form; a task's slot opens this form instead. */
export function BookingOrTaskForm({ prefill, entry, startTime }: { prefill: Extract<FormPrefill, { form: "booking" }>; entry?: boolean; startTime?: string }) {
  const { data } = useStore();
  const b = prefill.bookingId ? data.bookings.find((x) => x.id === prefill.bookingId) : undefined;
  if (b?.taskId) return <TaskSlotForm prefill={{ form: "task-slot", taskId: b.taskId, date: prefill.date }} />;
  return <BookingForm prefill={prefill} entry={entry} startTime={startTime} />;
}

export function TaskSlotForm({ prefill }: { prefill: Extract<FormPrefill, { form: "task-slot" }> }) {
  const { data, actions } = useStore();
  const ui = useUI();
  const open = data.tasks.filter((t) => !t.done || t.id === prefill.taskId);
  const [mode, setMode] = React.useState<"existing" | "new">(prefill.taskId || open.length ? "existing" : "new");
  const [taskId, setTaskId] = React.useState(prefill.taskId ?? "");
  const task: Task | undefined = data.tasks.find((t) => t.id === taskId);
  const slot: Booking | undefined = task ? data.bookings.find((b) => b.taskId === task.id) : undefined;
  const [title, setTitle] = React.useState("");
  const [jobId, setJobId] = React.useState(prefill.jobId ?? "");
  const [date, setDate] = React.useState(prefill.date ?? slot?.date ?? task?.dueDate ?? todayKey());
  const [timed, setTimed] = React.useState(!!slot?.startTime);
  const [startTime, setStartTime] = React.useState(slot?.startTime ?? "09:00");
  const [endTime, setEndTime] = React.useState(slot?.endTime ?? "10:00");
  const [who, setWho] = React.useState<string[]>(slot?.personIds ?? (task?.assignedPersonId ? [task.assignedPersonId] : prefill.personIds ?? []));
  const [notes, setNotes] = React.useState(slot?.notes ?? "");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [clashes, setClashes] = React.useState<Clash[] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const people = data.people.filter((p) => !p.archivedAt);

  // Picking a different existing task: start from its slot (if any) or its due date and assignee.
  const pick = (id: string) => {
    setTaskId(id);
    const t = data.tasks.find((x) => x.id === id);
    const s = t ? data.bookings.find((b) => b.taskId === t.id) : undefined;
    if (s) {
      setDate(prefill.date ?? s.date);
      setTimed(!!s.startTime);
      if (s.startTime) setStartTime(s.startTime);
      if (s.endTime) setEndTime(s.endTime);
      setWho(s.personIds);
      setNotes(s.notes ?? "");
    } else if (t) {
      if (!prefill.date) setDate(t.dueDate);
      setWho(t.assignedPersonId ? [t.assignedPersonId] : prefill.personIds ?? []);
    }
  };

  const save = async (confirmOverlap: boolean) => {
    setErrors({});
    setBusy(true);
    let id = taskId;
    let linkedJob = task?.relatedType === "job" ? task.relatedId ?? "" : "";
    if (mode === "new") {
      const r = await actions.run<Task>("createTask", {
        input: { title: title.trim(), dueDate: date, ...(jobId ? { relatedType: "job", relatedId: jobId } : {}), ...(who.length === 1 && data.people.some((p) => p.id === who[0]) ? { assignedPersonId: who[0] } : {}) },
      });
      if (!r.ok) {
        setBusy(false);
        return setErrors(r.errors as Record<string, string>);
      }
      id = r.value.id;
      linkedJob = jobId;
      setMode("existing");
      setTaskId(id);
    } else if (!id) {
      setBusy(false);
      return setErrors({ taskId: "Choose a task" });
    }
    const res = await actions.run<Booking>("saveBooking", {
      input: { taskId: id, jobId: linkedJob, date, allDay: !timed, startTime: timed ? startTime : "", endTime: timed ? endTime : "", personIds: who, notes, confirmOverlap },
    });
    setBusy(false);
    if (!res.ok) {
      if (res.clashes?.length) return setClashes(res.clashes);
      return setErrors(res.errors as Record<string, string>);
    }
    toast(slot ? `Task moved to ${formatDayShort(date)}` : `Task scheduled for ${formatDayShort(date)}`);
    ui.closeForm();
  };

  const unschedule = async () => {
    if (!slot) return;
    setBusy(true);
    const r = await actions.run("deleteBooking", { id: slot.id });
    setBusy(false);
    if (!r.ok) return setErrors(r.errors as Record<string, string>);
    toast("Taken out of the calendar — the task is kept");
    ui.closeForm();
  };

  const toggleDone = async () => {
    if (!task) return;
    const r = await actions.setTaskDone(task.id, !task.done);
    if (!r.ok) return toast("Couldn't update the task", "error");
    toast(task.done ? "Task reopened" : `Done: ${task.title}`);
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
      {errors._ ? <p role="alert" className="text-[15px] text-danger-fg">{errors._}</p> : null}
      {!prefill.taskId ? (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Which task">
          {(["existing", "new"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={cn("h-11 rounded-xl text-[15px] font-semibold ring-1", mode === m ? "bg-selected text-accent-fg ring-copper-500/50" : "bg-card ring-line-strong hover:bg-surface-2")}>
              {m === "existing" ? "Existing task" : "New task"}
            </button>
          ))}
        </div>
      ) : null}
      {mode === "existing" ? (
        prefill.taskId && task ? (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3.5 py-3">
            <p className={cn("text-[16px] font-semibold", task.done && "font-normal text-muted-foreground line-through")}>{task.title}</p>
            <Button type="button" size="sm" variant="secondary" onClick={() => void toggleDone()} aria-pressed={task.done}>
              <Check /> {task.done ? "Reopen" : "Mark done"}
            </Button>
          </div>
        ) : (
          <Field label="Task" htmlFor="ts-task" error={errors.taskId}>
            <NativeSelect id="ts-task" value={taskId} onChange={(e) => pick(e.target.value)}>
              <option value="">Choose a task…</option>
              {open.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                  {data.bookings.some((b) => b.taskId === t.id) ? " (in the calendar — will move)" : ""}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )
      ) : (
        <>
          <Field label="New task" htmlFor="ts-title" error={errors.title}>
            <Input id="ts-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Order worktops, Chase building control" autoFocus />
          </Field>
          <Field label="Linked project (optional)" htmlFor="ts-job">
            <NativeSelect id="ts-job" value={jobId} onChange={(e) => setJobId(e.target.value)}>
              <option value="">No project</option>
              {data.jobs.filter((j) => !j.archivedAt && !j.deletedAt).map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title} · {j.customerName}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </>
      )}
      {slot ? <p className="text-[14.5px] text-muted-foreground">In the calendar on {formatDayShort(slot.date)}. Saving moves it — a task only has one slot.</p> : null}
      <Field label="Day" htmlFor="ts-date" error={errors.date}>
        <Input id="ts-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-[200px]" />
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-[15px] font-medium text-foreground/90">Time</legend>
        <label className="flex h-12 w-fit items-center gap-2 rounded-xl px-3 text-[15px] ring-1 ring-line-strong">
          <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} className="size-4 accent-[#d4621a]" /> At a specific time
        </label>
        {timed ? (
          <div className="mt-2 flex items-end gap-3">
            <Input aria-label="Start time" type="time" step={900} value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-32" />
            <span className="pb-3 text-muted-foreground">to</span>
            <Input aria-label="End time" type="time" step={900} value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-32" />
          </div>
        ) : (
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">No set time — it shows on the day but doesn&apos;t block anyone&apos;s working day.</p>
        )}
        {errors.startTime || errors.endTime ? <p role="alert" className="mt-1.5 text-[15px] text-danger-fg">{errors.startTime ?? errors.endTime}</p> : null}
      </fieldset>
      <fieldset>
        <legend className="mb-1.5 text-[15px] font-medium text-foreground/90">Who</legend>
        <div className="flex flex-wrap gap-2">
          {people.map((p) => {
            const on = who.includes(p.id);
            return (
              <button key={p.id} type="button" aria-pressed={on} onClick={() => setWho((w) => (on ? w.filter((x) => x !== p.id) : [...w, p.id]))} className={cn("min-h-11 rounded-xl px-3 text-[15px] ring-1", on ? "bg-selected font-semibold text-accent-fg ring-copper-500/50" : "bg-card ring-line-strong hover:bg-surface-2")}>
                {p.name}
              </button>
            );
          })}
        </div>
        {!who.length ? <p className="mt-1.5 text-[14.5px] text-muted-foreground">Leave empty if it&apos;s for everyone.</p> : null}
      </fieldset>
      <Field label="Notes (optional)" htmlFor="ts-notes">
        <Textarea id="ts-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-16" />
      </Field>
      {clashes ? (
        <div role="alert" className="rounded-2xl bg-amber-500/10 p-3.5 ring-1 ring-amber-500/30">
          <p className="flex items-start gap-2 text-[15px] font-semibold text-warn-fg">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> That time clashes
          </p>
          <ul className="mt-1 space-y-1 pl-6 text-[15px]">
            {clashes.map((c, i) => (
              <li key={i}>
                <strong>{c.personName}</strong> {c.kind === "absence" ? `is on approved ${c.jobTitle}` : `is already on ${c.jobTitle}`} ({c.when}).
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2 pl-6">
            <Button type="button" size="sm" variant="secondary" onClick={() => setClashes(null)}>Change it</Button>
            <Button type="button" size="sm" disabled={busy} onClick={() => void save(true)}>Book anyway</Button>
          </div>
        </div>
      ) : null}
      <div className="sticky bottom-0 -mx-5 mt-6 flex flex-wrap gap-2 border-t border-line bg-card px-5 pb-1 pt-3 sm:-mx-6 sm:px-6">
        {slot ? (
          <Button type="button" variant="ghost" className="w-full sm:w-auto" disabled={busy} onClick={() => void unschedule()}>
            <Trash2 /> Take out of calendar
          </Button>
        ) : null}
        <Button type="button" variant="secondary" className="flex-1" onClick={ui.closeForm}>Cancel</Button>
        <Button type="submit" className="flex-1" disabled={busy}>
          <Check /> {busy ? "Saving…" : slot ? "Move it" : "Schedule"}
        </Button>
      </div>
    </form>
  );
}
