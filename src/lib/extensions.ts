/**
 * Project schedule and extensions — pure helpers shared by the project page,
 * the Diary, Ask Bob and tests.
 *
 *  - Original planned dates: the baseline recorded at the first extension;
 *    without extensions, the current dates ARE the original plan.
 *  - Current planned finish: the project's finish date.
 *  - Extension days: calendar days between the original and current finish
 *    (the sum of the recorded extensions).
 *  - Actual completion (completedOn) is separate, so an overrun (finished after
 *    the current planned finish) is never confused with an extension.
 */
import type { ExtensionReason, Job, ProjectExtension } from "@/lib/types";

export const EXTENSION_REASONS: { value: ExtensionReason; label: string }[] = [
  { value: "customer_requirements", label: "Additional customer requirements" },
  { value: "scope_change", label: "Scope change" },
  { value: "material_delays", label: "Material delays" },
  { value: "labour_availability", label: "Labour availability" },
  { value: "weather", label: "Weather" },
  { value: "subcontractor_delays", label: "Subcontractor delays" },
  { value: "site_issues", label: "Unexpected site issues" },
  { value: "other", label: "Other" },
];
export const REASON_LABEL = Object.fromEntries(EXTENSION_REASONS.map((r) => [r.value, r.label])) as Record<ExtensionReason, string>;

/** Calendar days from a to b (b later = positive). */
export function calendarDays(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

export interface ProjectSchedule {
  originalStart?: string;
  originalEnd?: string;
  currentStart?: string;
  currentEnd?: string;
  extensions: ProjectExtension[];
  extensionDays: number;
  extended: boolean;
  /** Planned duration in calendar days (inclusive), original and current. */
  originalDuration?: number;
  currentDuration?: number;
  /** Finished after the current planned finish (only known once completed). */
  overrunDays?: number;
}

export function projectSchedule(job: Pick<Job, "id" | "startDate" | "endDate" | "plannedStartDate" | "plannedEndDate" | "completedOn">, all: ProjectExtension[]): ProjectSchedule {
  const extensions = all.filter((e) => e.jobId === job.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const extended = extensions.length > 0 && !!job.plannedEndDate;
  const currentEnd = job.endDate ?? job.startDate;
  const originalStart = extended ? job.plannedStartDate ?? job.startDate : job.startDate;
  const originalEnd = extended ? job.plannedEndDate : currentEnd;
  const dur = (s?: string, e?: string) => (s && e ? calendarDays(s, e) + 1 : undefined);
  const extensionDays = extended && originalEnd && currentEnd ? Math.max(0, calendarDays(originalEnd, currentEnd)) : 0;
  const overrun = job.completedOn && currentEnd ? calendarDays(currentEnd, job.completedOn) : undefined;
  return {
    originalStart,
    originalEnd,
    currentStart: job.startDate,
    currentEnd,
    extensions,
    extensionDays,
    extended,
    originalDuration: dur(originalStart, originalEnd),
    currentDuration: dur(job.startDate, currentEnd),
    overrunDays: overrun !== undefined && overrun > 0 ? overrun : undefined,
  };
}
