"use client";

/**
 * Tasks & materials on the project page: two aligned, table-like lists with
 * compact status indicators and a ⋯ menu per row. Same records, forms and
 * permissions as before — nothing new is stored.
 *
 *  - Tasks: tick, name, assignee, due date, status, actions (reopen, schedule
 *    in the calendar, delete — each only for people allowed). Done tasks fold away.
 *  - Materials: name × quantity, supplier, needed by, order status, actions
 *    (edit, change status). Deleting materials isn't offered here (as before).
 */
import * as React from "react";
import { CalendarPlus, Check, ChevronDown, ListChecks, MoreHorizontal, Package, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { Job, Material, MaterialStatus, Task } from "@/lib/types";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { formatDayShort } from "@/lib/dates";
import { addDaysKey, cn, daysFromToday } from "@/lib/utils";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { toast } from "@/components/ui/toaster";
import { Avatar } from "@/components/layout/app-shell";
import { MATERIAL_STATUS_LABEL } from "@/components/forms/team-forms";
import { BTN_SECONDARY, EmptyLine } from "./project-page";

const PILL = "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2 text-[12.5px] font-semibold whitespace-nowrap";
const TONE = {
  red: "bg-red-500/10 text-danger-fg",
  amber: "bg-amber-500/12 text-warn-fg",
  blue: "bg-sky-500/12 text-info-fg",
  green: "bg-emerald-500/12 text-good-fg",
  grey: "bg-surface-3 text-muted-foreground",
} as const;
const DOT = { red: "bg-status-red", amber: "bg-status-amber", blue: "bg-status-blue", green: "bg-status-green", grey: "bg-status-grey" } as const;

function Pill({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) {
  return (
    <span className={cn(PILL, TONE[tone])}>
      <span aria-hidden className={cn("size-1.5 rounded-full", DOT[tone])} />
      {children}
    </span>
  );
}

function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  if (!items.length) return <span className="size-9 shrink-0" aria-hidden />;
  return (
    <Menu
      label={label}
      items={items}
      triggerClassName="grid size-9 shrink-0 place-items-center rounded-md text-subtle transition-colors hover:bg-surface-3 hover:text-heading"
      trigger={<MoreHorizontal className="size-[18px]" aria-hidden />}
    />
  );
}

function ListPanel({ title, summary, action, head, children, label }: { title: string; summary?: string; action?: React.ReactNode; head?: React.ReactNode; children: React.ReactNode; label: string }) {
  return (
    <section aria-label={label} className="min-w-0 overflow-hidden rounded-lg bg-card ring-1 ring-line">
      <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-heading">{title}</h2>
          {summary ? <p className="text-[13.5px] text-muted-foreground">{summary}</p> : null}
        </div>
        {action}
      </div>
      {head}
      {children}
    </section>
  );
}

/* ---------------------------------- Tasks ---------------------------------- */

const TASK_COLS = "sm:grid sm:grid-cols-[36px_minmax(0,1fr)_150px_96px_104px_36px] sm:items-center sm:gap-3";

function taskStatus(t: Task): { tone: keyof typeof TONE; label: string } {
  if (t.done) return { tone: "green", label: "Done" };
  const d = daysFromToday(t.dueDate);
  if (d < 0) return { tone: "red", label: "Overdue" };
  if (d === 0) return { tone: "amber", label: "Due today" };
  return { tone: "grey", label: "To do" };
}

export function ProjectTasks({ job: j }: { job: Job }) {
  const { data, actions, can } = useStore();
  const ui = useUI();
  const [showDone, setShowDone] = React.useState(false);
  const write = can("tasks.write");
  const all = data.tasks.filter((t) => t.relatedType === "job" && t.relatedId === j.id);
  const open = all.filter((t) => !t.done).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const done = all.filter((t) => t.done).sort((a, b) => (b.completedAt ?? b.dueDate).localeCompare(a.completedAt ?? a.dueDate));
  const overdue = open.filter((t) => daysFromToday(t.dueDate) < 0).length;
  const people = new Map(data.people.map((p) => [p.id, p]));
  const members = new Map(data.members.map((m) => [m.id, m]));
  const add = () => ui.openForm({ form: "reminder", title: "", dueDate: addDaysKey(1), customerId: j.customerId, relatedType: "job", relatedId: j.id });

  const toggle = async (t: Task) => {
    const r = await actions.setTaskDone(t.id, !t.done);
    if (!r.ok) return toast("Couldn't update the task", "error");
    if (!t.done) toast(`Done: ${t.title}`, "success", { action: { label: "Undo", run: () => void actions.setTaskDone(t.id, false) } });
  };

  const row = (t: Task) => {
    const st = taskStatus(t);
    const who = t.assignedPersonId ? people.get(t.assignedPersonId)?.name : t.assignedUserId ? members.get(t.assignedUserId)?.name : undefined;
    const slot = data.bookings.find((b) => b.taskId === t.id);
    const items: MenuItem[] = write
      ? [
          { label: t.done ? "Reopen task" : "Mark as done", icon: t.done ? RotateCcw : Check, onSelect: () => void toggle(t) },
          ...(!t.done && can("schedule.manage") ? [{ label: slot ? `Move in calendar (${formatDayShort(slot.date)})` : "Schedule in calendar", icon: CalendarPlus, onSelect: () => ui.openForm({ form: "task-slot", taskId: t.id }) }] : []),
          {
            label: "Delete task",
            icon: Trash2,
            destructive: true,
            onSelect: async () => {
              const r = await actions.deleteTask(t.id);
              toast(r.ok ? "Task deleted" : "Couldn't delete", r.ok ? "success" : "error");
            },
          },
        ]
      : [];
    return (
      <li key={t.id} className={cn("flex items-start gap-2 px-4 py-2 sm:px-5", TASK_COLS)} data-testid="task-row">
        <button
          type="button"
          aria-label={t.done ? `Reopen: ${t.title}` : `Complete: ${t.title}`}
          aria-pressed={t.done}
          disabled={!write}
          onClick={() => void toggle(t)}
          className="-my-1 grid size-11 shrink-0 place-items-center sm:my-0 sm:size-9"
        >
          <span className={cn("grid size-[18px] place-items-center rounded-[5px] ring-1 ring-inset transition-colors", t.done ? "bg-charcoal text-white ring-charcoal" : "bg-card text-transparent ring-[#b9bfc6] hover:ring-heading")}>
            <Check className="size-3" strokeWidth={3.5} aria-hidden />
          </span>
        </button>
        <span className="min-w-0 flex-1 py-1.5 sm:py-0">
          <span className={cn("block text-[15px] font-medium leading-snug text-heading", t.done && "font-normal text-subtle line-through")}>{t.title}</span>
          {/* Phones: the columns fold into one quiet line. */}
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-muted-foreground sm:hidden">
            <Pill tone={st.tone}>{st.label}</Pill>
            <span>{formatDayShort(t.dueDate)}</span>
            <span>· {who ?? "Unassigned"}</span>
            {slot && !t.done ? <span>· In calendar {formatDayShort(slot.date)}</span> : null}
          </span>
        </span>
        <span className="hidden min-w-0 items-center gap-2 text-[14px] sm:flex">
          {who ? <Avatar name={who} size={22} /> : null}
          <span className={cn("truncate", who ? "text-foreground" : "text-subtle")}>{who ?? "Unassigned"}</span>
        </span>
        <span className={cn("hidden text-[14px] tabular sm:block", st.tone === "red" ? "font-medium text-danger-fg" : "text-foreground")}>{formatDayShort(t.dueDate)}</span>
        <span className="hidden sm:block">
          <Pill tone={st.tone}>{st.label}</Pill>
        </span>
        <span className="py-1 sm:py-0">
          <RowMenu label={`Actions for ${t.title}`} items={items} />
        </span>
      </li>
    );
  };

  return (
    <ListPanel
      label="Tasks"
      title="Tasks"
      summary={all.length ? [`${open.length} open`, overdue ? `${overdue} overdue` : null, done.length ? `${done.length} done` : null].filter(Boolean).join(" · ") : undefined}
      action={write && all.length ? (
        <button type="button" onClick={add} className={cn(BTN_SECONDARY, "h-9 px-3 text-[14px]")}>
          <Plus className="size-4" aria-hidden /> Add task
        </button>
      ) : null}
      head={open.length ? (
        <div className={cn("hidden border-y border-line bg-surface-2 px-5 py-2 text-[12.5px] font-medium text-subtle", TASK_COLS)} aria-hidden>
          <span />
          <span>Task</span>
          <span>Assignee</span>
          <span>Due</span>
          <span>Status</span>
          <span />
        </div>
      ) : null}
    >
      {all.length ? (
        <>
          {open.length ? (
            <ul className="divide-y divide-line border-t border-line sm:border-t-0">{open.map(row)}</ul>
          ) : (
            <p className="flex items-center gap-2 border-t border-line px-4 py-3.5 text-[14.5px] text-muted-foreground sm:px-5">
              <Check className="size-4 text-good-fg" aria-hidden /> All tasks are done.
            </p>
          )}
          {done.length ? (
            <>
              <button
                type="button"
                onClick={() => setShowDone((v) => !v)}
                aria-expanded={showDone}
                className="flex h-11 w-full items-center gap-1.5 border-t border-line px-4 text-left text-[13.5px] font-medium text-muted-foreground hover:bg-raised-hover hover:text-heading sm:px-5"
              >
                <ChevronDown className={cn("size-4 transition-transform", !showDone && "-rotate-90")} aria-hidden /> {done.length} completed
              </button>
              {showDone ? <ul className="divide-y divide-line border-t border-line">{done.map(row)}</ul> : null}
            </>
          ) : null}
        </>
      ) : (
        <div className="border-t border-line px-4 py-5 sm:px-5">
          <EmptyLine
            icon={ListChecks}
            text="No tasks yet. Add things to do or check on this project, with who's doing them and when."
            action={write ? (
              <button type="button" onClick={add} className={BTN_SECONDARY}>
                <Plus className="size-4" aria-hidden /> Add task
              </button>
            ) : null}
          />
        </div>
      )}
    </ListPanel>
  );
}

/* -------------------------------- Materials -------------------------------- */

const MAT_COLS = "sm:grid sm:grid-cols-[minmax(0,1fr)_150px_96px_118px_36px] sm:items-center sm:gap-3";
const MAT_TONE: Record<MaterialStatus, keyof typeof TONE> = { to_order: "amber", ordered: "blue", on_site: "green" };

export function ProjectMaterials({ job: j }: { job: Job }) {
  const { data, actions, can } = useStore();
  const ui = useUI();
  const write = can("materials.write");
  const order: MaterialStatus[] = Object.keys(MATERIAL_STATUS_LABEL) as MaterialStatus[];
  const items = data.materials
    .filter((m) => m.jobId === j.id)
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || (a.neededBy ?? "9999").localeCompare(b.neededBy ?? "9999") || a.item.localeCompare(b.item));
  const counts = order.map((s) => [s, items.filter((m) => m.status === s).length] as const).filter(([, n]) => n);
  const add = () => ui.openForm({ form: "material", jobId: j.id });
  const setStatus = async (m: Material, status: MaterialStatus) => {
    const r = await actions.run("setMaterialStatus", { id: m.id, status });
    toast(r.ok ? `${m.item}: ${MATERIAL_STATUS_LABEL[status].toLowerCase()}` : r.errors._ || "Couldn't update", r.ok ? "success" : "error");
  };

  const row = (m: Material) => {
    const supplier = data.merchants.find((x) => x.id === m.merchantId)?.name ?? m.supplier;
    const due = m.neededBy ? daysFromToday(m.neededBy) : null;
    const late = m.status === "to_order" && due !== null && due <= 2;
    const tone = MAT_TONE[m.status] ?? "grey";
    const qty = `${m.quantity}${m.unit ? ` ${m.unit}` : ""}`;
    const menu: MenuItem[] = write
      ? [
          { label: "Edit material", icon: Pencil, onSelect: () => ui.openForm({ form: "material", materialId: m.id }) },
          ...order.filter((s) => s !== m.status).map((s) => ({ label: `Mark as ${MATERIAL_STATUS_LABEL[s].toLowerCase()}`, icon: Package, onSelect: () => void setStatus(m, s) })),
        ]
      : [];
    return (
      <li key={m.id} className={cn("flex items-start gap-3 px-4 py-2.5 sm:px-5", MAT_COLS)} data-testid="material-row">
        <span className="min-w-0 flex-1">
          {write ? (
            <button type="button" onClick={() => ui.openForm({ form: "material", materialId: m.id })} className="text-left text-[15px] font-medium leading-snug text-heading hover:underline hover:underline-offset-4">
              {m.item}
            </button>
          ) : (
            <span className="text-[15px] font-medium leading-snug text-heading">{m.item}</span>
          )}
          <span className="ml-2 text-[14px] tabular text-muted-foreground">× {qty}</span>
          {m.orderRef || (m.status === "ordered" && m.expectedDelivery) ? (
            <span className="mt-0.5 block text-[13px] text-subtle">
              {[m.orderRef ? `Ref ${m.orderRef}` : null, m.status === "ordered" && m.expectedDelivery ? `Delivery ${formatDayShort(m.expectedDelivery)}` : null].filter(Boolean).join(" · ")}
            </span>
          ) : null}
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-muted-foreground sm:hidden">
            <Pill tone={tone}>{MATERIAL_STATUS_LABEL[m.status]}</Pill>
            {supplier ? <span>{supplier}</span> : null}
            {m.neededBy ? <span className={cn(late && "font-semibold text-danger-fg")}>· Needed {formatDayShort(m.neededBy)}</span> : null}
          </span>
        </span>
        <span className={cn("hidden truncate text-[14px] sm:block", supplier ? "text-foreground" : "text-subtle")}>{supplier ?? "—"}</span>
        <span className={cn("hidden text-[14px] tabular sm:block", late ? "font-semibold text-danger-fg" : m.neededBy ? "text-foreground" : "text-subtle")}>{m.neededBy ? formatDayShort(m.neededBy) : "—"}</span>
        <span className="hidden sm:block">
          {write ? (
            <label className="relative inline-flex">
              <span className="sr-only">Order status for {m.item}</span>
              <select
                value={m.status}
                onChange={(e) => void setStatus(m, e.target.value as MaterialStatus)}
                className={cn(PILL, TONE[tone], "cursor-pointer appearance-none pl-5 pr-6 outline-none focus-visible:ring-2 focus-visible:ring-ring")}
              >
                {order.map((s) => (
                  <option key={s} value={s}>
                    {MATERIAL_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
              <span aria-hidden className={cn("pointer-events-none absolute left-2 top-1/2 size-1.5 -translate-y-1/2 rounded-full", DOT[tone])} />
              <ChevronDown aria-hidden className="pointer-events-none absolute right-1.5 top-1/2 size-3.5 -translate-y-1/2 opacity-70" />
            </label>
          ) : (
            <Pill tone={tone}>{MATERIAL_STATUS_LABEL[m.status]}</Pill>
          )}
        </span>
        <RowMenu label={`Actions for ${m.item}`} items={menu} />
      </li>
    );
  };

  return (
    <ListPanel
      label="Materials"
      title="Materials"
      summary={counts.length ? counts.map(([s, n]) => `${n} ${MATERIAL_STATUS_LABEL[s].toLowerCase()}`).join(" · ") : undefined}
      action={write && items.length ? (
        <button type="button" onClick={add} className={cn(BTN_SECONDARY, "h-9 px-3 text-[14px]")}>
          <Plus className="size-4" aria-hidden /> Add material
        </button>
      ) : null}
      head={items.length ? (
        <div className={cn("hidden border-y border-line bg-surface-2 px-5 py-2 text-[12.5px] font-medium text-subtle", MAT_COLS)} aria-hidden>
          <span>Material</span>
          <span>Supplier</span>
          <span>Needed by</span>
          <span>Status</span>
          <span />
        </div>
      ) : null}
    >
      {items.length ? (
        <ul className="divide-y divide-line border-t border-line sm:border-t-0">{items.map(row)}</ul>
      ) : (
        <div className="border-t border-line px-4 py-5 sm:px-5">
          <EmptyLine
            icon={Package}
            text="Nothing on the order list. Add the flooring, underlay and trims this project needs, and track them from to order to delivered."
            action={write ? (
              <button type="button" onClick={add} className={BTN_SECONDARY}>
                <Plus className="size-4" aria-hidden /> Add material
              </button>
            ) : null}
          />
        </div>
      )}
    </ListPanel>
  );
}
