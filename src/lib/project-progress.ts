/**
 * Team-confirmed progress on a project. Optional: recorded with a normal project update when someone
 * chooses to, with an optional reason. The project's current progress is the most recent update that
 * set one; who and when come from that update. Never inferred from dates or elapsed time, and there is
 * no percentage complete.
 */
import type { JobUpdate, ProgressStatus } from "./types";

export const PROGRESS_VALUES: ProgressStatus[] = ["on_track", "at_risk", "delayed", "not_confirmed"];
export const PROGRESS_LABEL: Record<ProgressStatus, string> = { on_track: "On track", at_risk: "At risk", delayed: "Delayed", not_confirmed: "Not confirmed" };
/** The dot beside the label: restrained colour, never the only signal (the label is always shown). */
export const PROGRESS_TONE: Record<ProgressStatus, "success" | "warning" | "danger" | "neutral"> = { on_track: "success", at_risk: "warning", delayed: "danger", not_confirmed: "neutral" };

/** Tailwind classes for the status dot (design-system status tokens). */
export const PROGRESS_DOT: Record<ProgressStatus, string> = { on_track: "bg-status-green", at_risk: "bg-status-amber", delayed: "bg-status-red", not_confirmed: "bg-status-grey" };

export interface CurrentProgress {
  status: ProgressStatus;
  reason?: string;
  by: string;
  at: string;
  updateId: string;
}

/** The latest progress the team recorded on this project, or null if nobody has. */
export function currentProgress(updates: Pick<JobUpdate, "id" | "jobId" | "progress" | "progressReason" | "authorName" | "createdAt">[], jobId: string): CurrentProgress | null {
  let best: (typeof updates)[number] | undefined;
  for (const u of updates) if (u.jobId === jobId && u.progress && (!best || u.createdAt > best.createdAt)) best = u;
  if (!best?.progress) return null;
  return { status: best.progress, reason: best.progressReason || undefined, by: best.authorName, at: best.createdAt, updateId: best.id };
}
