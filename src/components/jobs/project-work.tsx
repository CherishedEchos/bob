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
import { CalendarPlus, Check, ChevronDown, MoreHorizontal, Package, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { Job, Material, MaterialStatus, Task } from "@/lib/types";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { formatDayShort } from "@/lib/dates";
import { addDaysKey, cn, daysFromToday } from "@/lib/utils";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { toast } from "@/components/ui/toaster";
import { MATERIAL_STATUS_LABEL } from "@/components/forms/team-forms";
import { BTN_QUIET, EASE, Empty, FOCUS } from "./project-ui";

/** Status is a dot and a word — colour is a hint, never a block. Only "Overdue" uses a coloured word. */
const PILL = "inline-flex h-6 shrink-0 items-center gap-1.5 text-[13px] font-medium whitespace-nowrap";
const TONE = {
  red: "text-danger-fg",
  amber: "text-foreground",
  blue: "text-foreground",
  green: "text-muted-foreground",
  grey: "text-muted-foreground",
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
      triggerClassName={cn("grid size-9 shrink-0 place-items-center rounded-md text-subtle hover:bg-surface-3 hover:text-heading", EASE, FOCUS)}
      trigger={<MoreHorizontal className="size-[18px]" aria-hidden />}
    />
  );
}

function ListPanel({ title, summary, action, head, children, label }: { title: string; summary?: string; action?: React.ReactNode; head?: React.ReactNode; children: React.ReactNode; label: string }) {
  return (
    <section aria-label={label} className="min-w-0 overflow-hidden rounded-xl bg-card ring-1 ring-line">
      <div className="flex min-h-[60px] items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <h2 className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[14px] font-semibold tracking-[-0.006em] text-heading">
          {title}
          {summary ? <span className="text-[13px] font-normal text-subtle">{summary}</span> : null}
        </h2>
        {action}
      </div>
      {head}
      {children}
    </section>
  );
}

/* ---------------------------------- Tasks ---------------------------------- */

const TASK_COLS = "sm:grid sm:grid-cols-[36px_minmax(0,1fr)_minmax(120px,170px)_96px_104px_36px] sm:items-center sm:gap-3";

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
      <li key={t.id} className={cn("flex min-h-[52px] items-start gap-2 px-4 py-2 sm:px-5", TASK_COLS)} data-testid="task-row">
        <button
          type="button"
          aria-label={t.done ? `Reopen: ${t.title}` : `Complete: ${t.title}`}
          aria-pressed={t.done}
          disabled={!write}
          onClick={() => void toggle(t)}
          className={cn("group -my-1 grid size-11 shrink-0 place-items-center rounded-md sm:my-0 sm:size-9", FOCUS)}
        >
          <span className={cn("grid size-[18px] place-items-center rounded-[5px] ring-1 ring-inset transition-colors", t.done ? "bg-charcoal text-white ring-charcoal" : "bg-card text-transparent ring-[#b9bfc6] group-hover:text-subtle group-hover:ring-heading")}>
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
        <span className={cn("hidden min-w-0 text-[14px] sm:block", who ? "text-foreground" : "text-subtle")}>{who ?? "Unassigned"}</span>
        <span className="hidden text-[14px] tabular text-foreground sm:block">{formatDayShort(t.dueDate)}</span>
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
        <button type="button" onClick={add} className={BTN_QUIET} data-testid="add-task">
          <Plus className="size-3.5" aria-hidden /> Add task
        </button>
      ) : null}
      head={open.length ? (
        <div className={cn("hidden border-y border-line bg-surface-2/60 px-5 py-2 text-[12px] font-medium text-subtle", TASK_COLS)} aria-hidden>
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
                className={cn("flex h-11 w-full items-center gap-1.5 border-t border-line px-4 text-left text-[13px] font-medium text-muted-foreground hover:bg-surface-2 hover:text-heading sm:px-5", EASE, FOCUS)}
              >
                <ChevronDown className={cn("size-4 transition-transform", !showDone && "-rotate-90")} aria-hidden /> {done.length} completed
              </button>
              {showDone ? <ul className="divide-y divide-line border-t border-line">{done.map(row)}</ul> : null}
            </>
          ) : null}
        </>
      ) : (
        <div className="border-t border-line px-4 py-3 sm:px-5">
          <Empty
            action={write ? (
              <button type="button" onClick={add} className={BTN_QUIET} data-testid="add-task">
                <Plus className="size-3.5" aria-hidden /> Add task
              </button>
            ) : null}
          >
            No tasks yet.
          </Empty>
        </div>
      )}
    </ListPanel>
  );
}

/* -------------------------------- Materials -------------------------------- */

const MAT_COLS = "sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(140px,0.45fr)_96px_124px_36px] sm:items-center sm:gap-3";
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
      <li key={m.id} className={cn("flex min-h-[52px] items-start gap-3 px-4 py-2 sm:px-5", MAT_COLS)} data-testid="material-row">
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
            {m.neededBy ? <span className={cn(late && "font-medium text-danger-fg")}>· Needed {formatDayShort(m.neededBy)}</span> : null}
          </span>
        </span>
        <span className={cn("hidden min-w-0 text-[14px] leading-snug sm:block", supplier ? "text-foreground" : "text-subtle")}>{supplier ?? "—"}</span>
        <span className={cn("hidden text-[14px] tabular sm:block", late ? "font-medium text-danger-fg" : m.neededBy ? "text-foreground" : "text-subtle")}>{m.neededBy ? formatDayShort(m.neededBy) : "—"}</span>
        <span className="hidden sm:block">
          {write ? (
            <label className="relative inline-flex">
              <span className="sr-only">Order status for {m.item}</span>
              <select
                value={m.status}
                onChange={(e) => void setStatus(m, e.target.value as MaterialStatus)}
                className={cn(PILL, "h-8 cursor-pointer appearance-none rounded-md pl-6 pr-7 text-foreground ring-1 ring-inset ring-line outline-none hover:bg-surface-2 hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-ring", EASE)}
              >
                {order.map((s) => (
                  <option key={s} value={s}>
                    {MATERIAL_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
              <span aria-hidden className={cn("pointer-events-none absolute left-2.5 top-1/2 size-1.5 -translate-y-1/2 rounded-full", DOT[tone])} />
              <ChevronDown aria-hidden className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-subtle" />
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
        <button type="button" onClick={add} className={BTN_QUIET} data-testid="add-material">
          <Plus className="size-3.5" aria-hidden /> Add material
        </button>
      ) : null}
      head={items.length ? (
        <div className={cn("hidden border-y border-line bg-surface-2/60 px-5 py-2 text-[12px] font-medium text-subtle", MAT_COLS)} aria-hidden>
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
        <div className="border-t border-line px-4 py-3 sm:px-5">
          <Empty
            action={write ? (
              <button type="button" onClick={add} className={BTN_QUIET} data-testid="add-material">
                <Plus className="size-3.5" aria-hidden /> Add material
              </button>
            ) : null}
          >
            Nothing on the order list yet.
          </Empty>
        </div>
      )}
    </ListPanel>
  );
}
