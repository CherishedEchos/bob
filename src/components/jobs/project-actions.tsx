"use client";

/**
 * The discreet "⋯" menu beside each project in Live Projects: the everyday management
 * actions without opening the project. Each action reuses the project page's own dialog
 * and checks (permissions, deletion safeguards, confirmations) — nothing is duplicated.
 */
import * as React from "react";
import { CalendarDays, CalendarPlus, CheckCircle2, Eye, MoreHorizontal, Pencil, Trash2, Truck, UsersRound } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useUI } from "@/lib/store/ui";
import type { Job } from "@/lib/types";
import { canAllocateTo } from "@/lib/derive";
import { logisticsBlockedReason, logisticsEnabled } from "@/lib/logistics";
import { projectSchedule } from "@/lib/extensions";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/sheet";
import { toast } from "@/components/ui/toaster";
import { DeleteProjectDialog } from "@/components/common/delete-record";
import { EditLogisticsDialog } from "./logistics";
import { EditDatesDialog, ExtendDialog } from "./extend-project";

type Open = null | "logistics" | "extend" | "complete" | "delete" | "dates";

/**
 * `onPage`: the project page's own actions menu — no "View project", plus Edit dates and
 * any page-only items (`extra`, e.g. handover, original enquiry) before Complete and Delete.
 */
export function ProjectActionsMenu({ job: j, className, onPage = false, extra = [], trigger, label }: { job: Job; className?: string; onPage?: boolean; extra?: MenuItem[]; trigger?: React.ReactNode; label?: string }) {
  const { data, org, can, actions } = useStore();
  const ui = useUI();
  const [open, setOpen] = React.useState<Open>(null);
  const [busy, setBusy] = React.useState(false);
  const live = !["completed", "lost", "quoted"].includes(j.status);
  const s = projectSchedule(j, data.projectExtensions ?? []);
  const items: MenuItem[] = [
    ...(onPage ? [] : [{ label: "View project", icon: Eye, onSelect: () => ui.openJob(j.id) }]),
    ...(can("jobs.write") ? [{ label: "Edit project details", icon: Pencil, onSelect: () => ui.openForm({ form: "project", jobId: j.id }) }] : []),
    ...(onPage && can("jobs.write") ? [{ label: j.startDate ? "Edit dates" : "Add dates", icon: CalendarDays, onSelect: () => setOpen("dates") }] : []),
    ...(can("schedule.manage") && canAllocateTo(j) ? [{ label: "Edit team", icon: UsersRound, onSelect: () => ui.openForm({ form: "team", jobId: j.id }) }] : []),
    ...(logisticsEnabled(org) && can("schedule.manage") && !logisticsBlockedReason(j) ? [{ label: "Edit logistics", icon: Truck, onSelect: () => setOpen("logistics") }] : []),
    ...(can("jobs.write") && live && s.currentEnd ? [{ label: "Extend project", icon: CalendarPlus, onSelect: () => setOpen("extend") }] : []),
    ...extra,
    ...(can("jobs.write") && live ? [{ label: "Mark as complete", icon: CheckCircle2, onSelect: () => setOpen("complete") }] : []),
    ...(can("data.delete") ? [{ label: "Delete project", icon: Trash2, destructive: true, onSelect: () => setOpen("delete") }] : []),
  ];
  const complete = async () => {
    setBusy(true);
    const res = await actions.setJobStatus(j.id, "completed");
    setBusy(false);
    if (!res.ok) return toast(Object.values(res.errors)[0] ?? "Couldn't mark it complete — nothing was changed", "error");
    toast(`${j.title} marked as complete — it's under Completed now`, "success");
    setOpen(null);
  };
  return (
    <>
      <Menu
        label={label ?? `Actions for ${j.title}`}
        items={items}
        triggerClassName={className ?? "grid size-9 place-items-center rounded-md text-subtle transition-colors hover:bg-surface-3 hover:text-heading"}
        trigger={trigger ?? <MoreHorizontal className="size-[18px]" aria-hidden />}
      />
      {open === "logistics" ? <EditLogisticsDialog job={j} onClose={() => setOpen(null)} /> : null}
      {open === "extend" && s.currentEnd ? <ExtendDialog job={j} currentEnd={s.currentEnd} onClose={() => setOpen(null)} /> : null}
      {open === "dates" ? <EditDatesDialog job={j} onClose={() => setOpen(null)} onExtend={s.currentEnd && live ? () => setOpen("extend") : undefined} /> : null}
      {open === "delete" ? <DeleteProjectDialog jobId={j.id} title={j.title} onClose={() => setOpen(null)} /> : null}
      {open === "complete" ? (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent title="Mark as complete?" description={`${j.title} · ${j.customerName}`}>
            <p className="text-[15px] text-foreground">It moves from Live Projects to Completed, and today is recorded as the completion date. Its planned dates, team and bookings are kept as they are. You can reopen it by changing its status.</p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="ghost" onClick={() => setOpen(null)}>
                Cancel
              </Button>
              <Button type="button" disabled={busy} onClick={() => void complete()}>
                <CheckCircle2 /> {busy ? "Saving…" : "Mark as complete"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
