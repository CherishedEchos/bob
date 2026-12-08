"use client";

import type { JobStatus } from "@/lib/types";
import { todayKey } from "@/lib/utils";

/** Legacy status chip colours, still used by the project-profile status picker. */
export const JOB_STATUS_STYLE: Record<JobStatus, string> = {
  quoted: "bg-surface-3 text-muted-foreground",
  awaiting_deposit: "bg-[#fff1d6] text-[#8a5a00]",
  scheduled: "bg-[#e6eeff] text-[#2f4fa8]",
  in_progress: "bg-copper-500 text-white",
  snagging: "bg-[#efe9ff] text-[#5b3fc4]",
  completed: "bg-[#e3f3ea] text-[#1f6b45]",
  lost: "bg-surface-3 text-subtle",
};

/** The shared status label (dot + word), so a project reads the same everywhere. */
export { JobStatusBadge } from "@/components/common/status";

/** "30 Nov" this year, "30 Nov 2027" otherwise; "—" when not set. */
export function shortDate(d?: string, today = todayKey()) {
  if (!d) return "—";
  const dt = new Date(`${d}T12:00:00`);
  return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(d.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}) });
}

