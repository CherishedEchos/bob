"use client";

import { todayKey } from "@/lib/utils";

/** The shared status label (dot + word), so a project reads the same everywhere. */
export { JobStatusBadge } from "@/components/common/status";

/** "30 Nov" this year, "30 Nov 2027" otherwise; "—" when not set. */
export function shortDate(d?: string, today = todayKey()) {
  if (!d) return "—";
  const dt = new Date(`${d}T12:00:00`);
  return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(d.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}) });
}

