"use client";

/**
 * "Delete project?" / "Delete tender?" — the confirmation for Admins.
 * Shows what will be affected first. A project with money records can't be
 * deleted; the dialog explains why and offers Archive instead. Everything is
 * restorable from Settings → Recently deleted.
 */
import * as React from "react";
import { useRouter } from "next/navigation";
import { Archive, Trash2 } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/sheet";
import { toast } from "@/components/ui/toaster";

interface Impact {
  tasks: number;
  futureAllocations: number;
  pastAllocations: number;
  materials: number;
  files: number;
  invoices: number;
  payments: number;
  costs: number;
  bills: number;
  financial: boolean;
}

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

export function DeleteProjectDialog({ jobId, title, onClose }: { jobId: string; title: string; onClose: () => void }) {
  const { actions } = useStore();
  const router = useRouter();
  const [impact, setImpact] = React.useState<Impact | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    void actions.run<Impact>("projectDeletionImpact", { id: jobId }).then((r) => (r.ok ? setImpact(r.value) : setError(r.errors._ ?? "Couldn't check this project")));
  }, [jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  const affected = impact
    ? [
        impact.futureAllocations && `${n(impact.futureAllocations, "future allocation")} will be released, so those people are free again`,
        impact.tasks && `${n(impact.tasks, "open task")} will be hidden with it`,
        impact.materials && `${n(impact.materials, "material")} on its order list will be hidden with it`,
        impact.files && `${n(impact.files, "document or photo", "documents and photos")} will be kept, but hidden`,
        impact.pastAllocations && `${n(impact.pastAllocations, "past allocation")} will leave the Calendar`,
      ].filter(Boolean)
    : [];
  const money = impact ? [impact.invoices && n(impact.invoices, "invoice"), impact.payments && n(impact.payments, "payment"), impact.costs && n(impact.costs, "recorded cost"), impact.bills && n(impact.bills, "supplier bill")].filter(Boolean) : [];

  const run = async (op: "deleteProject" | "archiveProject") => {
    setBusy(true);
    const r = await actions.run(op, { id: jobId });
    setBusy(false);
    if (!r.ok) return setError(r.errors._ ?? "Couldn't do that");
    toast(op === "deleteProject" ? `Deleted ${title} — an Admin can restore it from Settings → Recently deleted` : `Archived ${title} — it's still in Money, and can be restored from Settings → Recently deleted`, "success");
    onClose();
    router.push("/jobs");
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={impact?.financial ? "This project can't be deleted" : "Delete project?"}>
        {!impact && !error ? <p className="text-[15px] text-muted-foreground">Checking what this would affect…</p> : null}
        {impact && !impact.financial ? (
          <div className="flex flex-col gap-3 text-[15px]">
            <p>
              Are you sure you want to delete &ldquo;{title}&rdquo;? This will remove the project from your workspace and Calendar.
            </p>
            {affected.length ? (
              <ul className="list-disc space-y-1 rounded-xl bg-surface-2 py-3 pl-8 pr-4 text-[14.5px]">
                {affected.map((a) => (
                  <li key={a as string}>{a}</li>
                ))}
              </ul>
            ) : null}
            <p className="text-[13.5px] text-subtle">Nothing is erased: an Admin can restore it from Settings → Recently deleted.</p>
          </div>
        ) : null}
        {impact?.financial ? (
          <div className="flex flex-col gap-3 text-[15px]">
            <p>
              &ldquo;{title}&rdquo; has money records ({money.join(", ")}). Those must stay intact, so the project can&apos;t be deleted.
            </p>
            <p>You can archive it instead: it leaves the live lists and the Calendar (future allocations are released), and stays in Money. It can be restored later.</p>
          </div>
        ) : null}
        {error ? <p role="alert" className="mt-3 text-[14.5px] text-danger-fg">{error}</p> : null}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" className="h-12 sm:h-11" onClick={onClose}>
            Cancel
          </Button>
          {impact && !impact.financial ? (
            <Button className="h-12 bg-destructive text-white hover:bg-destructive/90 sm:h-11" disabled={busy} onClick={() => void run("deleteProject")}>
              <Trash2 /> {busy ? "Deleting…" : "Delete project"}
            </Button>
          ) : null}
          {impact?.financial ? (
            <Button className="h-12 sm:h-11" disabled={busy} onClick={() => void run("archiveProject")}>
              <Archive /> {busy ? "Archiving…" : "Archive project"}
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteTenderDialog({ enquiryId, title, onClose, onDeleted }: { enquiryId: string; title: string; onClose: () => void; onDeleted: () => void }) {
  const { actions } = useStore();
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Delete tender?">
        <div className="flex flex-col gap-3 text-[15px]">
          <p>
            Are you sure you want to delete &ldquo;{title}&rdquo;? This will remove the tender from your workspace.
          </p>
          <p className="text-[13.5px] text-subtle">Its notes, photos and any quote drafts are kept. An Admin can restore it from Settings → Recently deleted.</p>
        </div>
        {error ? <p role="alert" className="mt-3 text-[14.5px] text-danger-fg">{error}</p> : null}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" className="h-12 sm:h-11" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="h-12 bg-destructive text-white hover:bg-destructive/90 sm:h-11"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await actions.run("deleteTender", { id: enquiryId });
              setBusy(false);
              if (!r.ok) return setError(r.errors._ ?? "Couldn't delete it");
              toast(`Deleted ${title} — an Admin can restore it from Settings → Recently deleted`, "success");
              onDeleted();
            }}
          >
            <Trash2 /> {busy ? "Deleting…" : "Delete tender"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
