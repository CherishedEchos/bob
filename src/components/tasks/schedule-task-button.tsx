"use client";

/** "Schedule in diary" on a task: opens the task scheduling form; once scheduled it shows the day and moves it. */
import { CalendarPlus } from "lucide-react";
import type { Task } from "@/lib/types";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import { formatDayShort } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function ScheduleTaskButton({ task, className }: { task: Task; className?: string }) {
  const { data, can } = useStore();
  const ui = useUI();
  if (!can("schedule.manage") || !can("tasks.write")) return null;
  const slot = data.bookings.find((b) => b.taskId === task.id);
  return (
    <button
      type="button"
      onClick={() => ui.openForm({ form: "task-slot", taskId: task.id })}
      className={cn("relative z-[1] flex h-10 items-center gap-1.5 font-medium text-accent-fg", className)}
      aria-label={slot ? `In the diary ${formatDayShort(slot.date)} — move: ${task.title}` : `Schedule in diary: ${task.title}`}
    >
      <CalendarPlus className="size-4" aria-hidden /> {slot ? `In diary · ${formatDayShort(slot.date)}` : "Schedule in diary"}
    </button>
  );
}
