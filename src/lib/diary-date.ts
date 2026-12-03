/** Project diary dates: shared by the server, the project page, My Work and the handover report. */
import type { JobUpdate } from "@/lib/types";

/** The date an entry is about. Entries saved before diary dates existed keep their original (created) date. */
export const entryDateOf = (u: Pick<JobUpdate, "entryDate" | "createdAt">) => u.entryDate || u.createdAt.slice(0, 10);

/** Newest first by diary date, then by when it was written. */
export const byEntryDateDesc = (a: Pick<JobUpdate, "entryDate" | "createdAt">, b: Pick<JobUpdate, "entryDate" | "createdAt">) =>
  entryDateOf(b).localeCompare(entryDateOf(a)) || b.createdAt.localeCompare(a.createdAt);

/** Today in the UK (where the business works), YYYY-MM-DD. */
export function ukToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** A valid diary date: a real YYYY-MM-DD that isn't after today. Returns the date, or an error message. */
export function checkEntryDate(v: unknown, today = ukToday()): { ok: true; date: string } | { ok: false; error: string } {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T12:00:00Z`)) || new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) !== v) return { ok: false, error: "Choose a date" };
  if (v > today) return { ok: false, error: "The date can't be in the future" };
  return { ok: true, date: v };
}
