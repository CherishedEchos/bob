import "server-only";
/**
 * Ask Bob: project schedules and extensions.
 *  - list_project_extensions: which projects were extended, why, by how much,
 *    original vs revised planned duration, and overall figures (share extended,
 *    average extension, common reasons, completed projects that overran).
 *  - extend_project: the same validated service as the project page; needs approval.
 */
import { z } from "zod";
import { formatDayShort } from "@/lib/dates";
import { REASON_LABEL, projectSchedule } from "@/lib/extensions";
import type { Ctx } from "@/server/context";
import * as R from "@/server/services/records";
import * as Ext from "@/server/services/extensions";
import type { ActionTool, PrepareResult, ReadTool } from "./tools";

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const scheduleReadTools: ReadTool<unknown>[] = [
  {
    kind: "read",
    name: "list_project_extensions",
    description:
      "Project extensions and overruns: per project the original and current planned finish, days extended, each extension's reason and notes; plus totals (extended projects, % of projects extended, average extension in days, most common reasons, completed projects that finished after their planned finish = overran). job_id narrows to one project. An extension (planned finish moved) is different from an overrun (actually finished late).",
    permission: "records.read",
    schema: z.object({ job_id: z.string().max(80).optional(), completed_from: dateKey.optional(), completed_to: dateKey.optional() }),
    run(ctx: Ctx, a: { job_id?: string; completed_from?: string; completed_to?: string }) {
      const jobs = R.listJobs(ctx);
      const exts = Ext.listProjectExtensions(ctx);
      const pick = a.job_id ? jobs.filter((j) => j.id === a.job_id) : jobs;
      const projects = pick
        .map((j) => ({ j, s: projectSchedule(j, exts) }))
        .filter((x) => a.job_id || x.s.extended || x.s.overrunDays)
        .map(({ j, s }) => ({
          job_id: j.id,
          project: j.title,
          customer: j.customerName,
          status: j.status,
          original_planned: s.originalStart && s.originalEnd ? `${s.originalStart} to ${s.originalEnd} (${s.originalDuration} days)` : "no planned dates",
          current_planned_finish: s.currentEnd,
          current_planned_duration_days: s.currentDuration,
          days_extended: s.extensionDays,
          extensions: s.extensions.map((e) => ({ added_days: e.days, from: e.previousEnd, to: e.newEnd, reason: REASON_LABEL[e.reason], notes: e.notes, by: e.createdBy, on: e.createdAt.slice(0, 10) })),
          completed_on: j.completedOn,
          overran_days: s.overrunDays,
        }));
      const inRange = (d?: string) => !!d && (!a.completed_from || d >= a.completed_from) && (!a.completed_to || d <= a.completed_to);
      const overranInRange = jobs.filter((j) => j.status === "completed" && inRange(j.completedOn) && (j.endDate ?? j.startDate) && j.completedOn! > (j.endDate ?? j.startDate)!).length;
      const unknownCompletion = jobs.filter((j) => j.status === "completed" && !j.completedOn).length;
      return {
        data: {
          totals: { ...Ext.extensionStats(jobs, exts), ...(a.completed_from || a.completed_to ? { overran_in_range: overranInRange } : {}) },
          projects: projects.slice(0, 30),
          ...(unknownCompletion ? { note: `${unknownCompletion} completed project(s) have no recorded completion date (completed before Bob started recording it), so overruns can't be measured for them.` } : {}),
        },
      };
    },
  } as ReadTool<{ job_id?: string; completed_from?: string; completed_to?: string }> as ReadTool<unknown>,
];

const extendProjectTool: ActionTool<{ jobId: string; newEnd: string; reason: keyof typeof REASON_LABEL; notes?: string }> = {
  kind: "action",
  name: "extend_project",
  description:
    "Extend a live project: move its planned finish LATER, with a reason (customer_requirements, scope_change, material_delays, labour_availability, weather, subcontractor_delays, site_issues, other). Keeps the original plan; does NOT extend anyone's allocations. For fixing a wrongly entered date use update_job instead.",
  category: "internal",
  permission: "jobs.write",
  confirmation: "always",
  schema: z.object({
    jobId: z.string().min(1).max(80),
    newEnd: dateKey,
    reason: z.enum(["customer_requirements", "scope_change", "material_delays", "labour_availability", "weather", "subcontractor_delays", "site_issues", "other"]),
    notes: z.string().trim().max(2000).optional(),
  }),
  prepare(ctx, a): PrepareResult<typeof a> {
    const j = R.getJob(ctx, a.jobId);
    if (!j) return { ok: false, code: "not_found", message: "I couldn't find that project." };
    const current = j.endDate ?? j.startDate;
    if (!current) return { ok: false, code: "blocked", message: "That project has no planned dates yet — set them first." };
    if (a.newEnd <= current) return { ok: false, code: "clarify", message: `The new finish needs to be after ${formatDayShort(current)}. Which date?` };
    return {
      ok: true,
      value: {
        payload: a,
        title: "Extend project",
        lines: [
          { label: "Project", value: `${j.customerName} — ${j.title}`, emphasis: true },
          { label: "Finish", value: `${formatDayShort(current)} → ${formatDayShort(a.newEnd)}`, emphasis: true },
          { label: "Reason", value: REASON_LABEL[a.reason] },
          ...(a.notes ? [{ label: "Notes", value: a.notes }] : []),
        ],
        notices: [{ tone: "info", text: "Team allocations aren't extended — allocate people for the extra days separately." }],
        approveLabel: "Extend project",
      },
    };
  },
  execute(ctx, a) {
    const r = Ext.extendProject(ctx, a.jobId, { newEnd: a.newEnd, reason: a.reason, notes: a.notes });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: `Extended by ${r.value.extension.days} days to ${formatDayShort(a.newEnd)}. ${r.value.allocationsEndBefore.length ? "Some allocations stop before the new finish — allocate people for the extra days." : "No one is allocated for the extra days yet."}`, links: [{ label: "Open project", kind: "job", id: a.jobId }] };
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const scheduleActionTools: ActionTool<any, any>[] = [extendProjectTool];
