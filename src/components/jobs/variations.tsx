"use client";

/**
 * Extras on a job (stored as variations). The figures read plainly:
 * base contract value + approved extras = total agreed value, with
 * proposed extras shown separately and never counted. Recording an approval
 * says who logged it, when and how the customer said so — it never implies the
 * customer approved in Bob. Nothing here invoices or emails anyone.
 */
import * as React from "react";
import { AlertTriangle, Camera, Check, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import type { ApprovalVia, Job, OrgConfig as Org, Variation } from "@/lib/types";
import { approvedExtras, extraOnBasis } from "@/lib/job-financials";
import { useStore } from "@/lib/store/store";
import { gbp } from "@/lib/utils";
import { newClientRef, uploadFile } from "@/lib/files/upload";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { StatusText } from "@/components/common/bits";
import { toast } from "@/components/ui/toaster";
import { Thumb } from "@/components/files/files-panel";
import { Dialog, DialogContent } from "@/components/ui/sheet";

const VAT: Record<Variation["amountsAre"], string> = { inclusive: "incl. VAT", exclusive: "+ VAT", no_vat: "no VAT" };
const VIA: Record<ApprovalVia, string> = { phone: "by phone", email: "by email", text: "by text", in_person: "in person", written: "in writing", other: "" };
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

/** Original price, approved extras and the revised total (proposed kept apart). Pure, for tests and the screen. */
export function extrasSummary(job: Pick<Job, "id" | "quotedValue">, variations: Variation[], finance?: Org["finance"]) {
  const mine = variations.filter((v) => v.jobId === job.id && !v.deletedAt);
  const approved = approvedExtras(job.id, mine, finance);
  const proposed = mine.filter((v) => v.status === "proposed").reduce((s, v) => s + extraOnBasis(v, finance), 0);
  const r = (n: number) => Math.round(n * 100) / 100;
  return { original: r(job.quotedValue), approved: r(approved), revised: r(job.quotedValue + approved), proposed: r(proposed), count: mine.length };
}

export function ExtrasPanel({ job, startAdding }: { job: Job; startAdding?: number }) {
  const { data, can, org } = useStore();
  const list = data.variations.filter((v) => v.jobId === job.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const sum = extrasSummary(job, data.variations, org.finance);
  const defaultVat: Variation["amountsAre"] = org.finance.vatRegistered === false ? "no_vat" : org.finance.pricesAre === "inclusive" ? "inclusive" : org.finance.vatRegistered ? "exclusive" : "no_vat";
  const [adding, setAdding] = React.useState(false);
  const write = can("quotes.write");
  // "+ Add → Extra" on the project page opens the form straight away.
  React.useEffect(() => {
    if (startAdding && write) setAdding(true);
  }, [startAdding, write]);

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Agreed price with extras" className="panel grid grid-cols-1 overflow-hidden sm:grid-cols-3">
        {[
          { label: "Original agreed value", value: sum.original, cls: "text-heading", empty: !sum.original },
          { label: "Approved extras", value: sum.approved, cls: "text-heading", prefix: "+ " },
          { label: "Total agreed value", value: sum.revised, cls: "text-heading font-semibold", strong: true, empty: !sum.revised },
        ].map((c, i) => (
          <div key={c.label} className={i ? "border-t border-line px-5 py-4 sm:border-l sm:border-t-0" : "px-5 py-4"}>
            <div className="text-[13.5px] font-medium text-muted-foreground">{c.label}</div>
            <div className={`mt-0.5 tabular ${c.strong ? "text-[30px]" : "text-[24px]"} font-semibold leading-tight ${c.cls}`} data-testid={c.strong ? "revised-total" : undefined}>
              {c.empty ? <span className="text-[20px] text-warn-fg">Not recorded</span> : c.prefix && !c.value ? <span className="text-[20px] font-medium text-subtle">No extras</span> : <>{c.prefix ?? ""}{gbp(c.value)}</>}
            </div>
            {c.label === "Original agreed value" && c.empty && sum.approved ? <div className="mt-0.5 text-[13px] text-warn-fg">Base price not recorded</div> : null}
          </div>
        ))}
      </section>
      {sum.proposed ? (
        <p className="-mt-2 flex items-center gap-2 px-1 text-[14.5px] text-warn-fg" data-testid="proposed-total">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-amber-500" />
          {gbp(sum.proposed)} proposed and waiting for the customer — not in the total until you record their approval.
        </p>
      ) : null}

      <section className="panel overflow-hidden" aria-labelledby={`extras-${job.id}`}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id={`extras-${job.id}`} className="t-section flex items-center gap-2">
              Extras
              {list.length ? <span className="min-w-5 rounded-full bg-surface-3 px-1.5 text-center text-[12px] font-semibold leading-5 tabular text-heading">{list.length}</span> : null}
            </h2>
            <p className="mt-0.5 text-[14px] text-muted-foreground">
              {list.length
                ? [
                    list.filter((x) => x.status === "approved").length ? `${list.filter((x) => x.status === "approved").length} approved` : null,
                    list.filter((x) => x.status === "proposed").length ? `${list.filter((x) => x.status === "proposed").length} awaiting approval` : null,
                    list.filter((x) => x.status === "declined").length ? `${list.filter((x) => x.status === "declined").length} declined` : null,
                  ].filter(Boolean).join(" · ")
                : "Extra work agreed with the customer on top of the original price."}
            </p>
          </div>
          {write && !adding ? (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus /> Add an extra
            </Button>
          ) : null}
        </div>
        {adding ? <AddExtra job={job} defaultVat={defaultVat} onDone={() => setAdding(false)} /> : null}
        {list.length ? (
          <ul className="divide-y divide-line">
            {list.map((x) => (
              <ExtraRow key={x.id} extra={x} write={write} />
            ))}
          </ul>
        ) : !adding ? (
          <p className="px-5 py-5 text-[14.5px] text-muted-foreground sm:px-6">No extras yet. Add one when extra work comes up, e.g. &ldquo;Additional threshold strips, £45&rdquo;. Proposed extras stay out of the total until the customer approves.</p>
        ) : null}
        {write ? <RemovedExtras jobId={job.id} count={list.length} /> : null}
        <p className="border-t border-line px-5 py-3 text-[13.5px] text-subtle sm:px-6">
          Adding or approving an extra doesn&apos;t send an invoice or an email. Subcontractors never see extras or prices.
        </p>
      </section>
    </div>
  );
}

function AddExtra({ job, defaultVat, onDone }: { job: Job; defaultVat: Variation["amountsAre"]; onDone: () => void }) {
  const { actions, refresh } = useStore();
  const [v, setV] = React.useState({ description: "", amount: "", amountsAre: defaultVat, note: "", status: "proposed" as Variation["status"], approvalVia: "phone" as ApprovalVia, decisionNote: "" });
  const [photo, setPhoto] = React.useState<File | null>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const save = async () => {
    setErrors({});
    let fileId: string | undefined;
    if (photo) {
      setProgress(0);
      const up = await uploadFile(photo, { jobId: job.id, category: "progress", title: `Extra: ${v.description || "photo"}`, visibility: "office", clientRef: newClientRef() }, (f) => setProgress(f));
      setProgress(null);
      if (!up.ok) return setErrors({ photo: `${up.error} Your extra hasn't been saved yet — try again or remove the photo.` });
      fileId = up.file.id;
      await refresh();
    }
    const r = await actions.run("saveVariation", {
      input: { jobId: job.id, description: v.description, amount: v.amount, amountsAre: v.amountsAre, note: v.note, fileId, status: v.status, approvalVia: v.status === "proposed" ? undefined : v.approvalVia, decisionNote: v.status === "proposed" ? undefined : v.decisionNote },
    });
    if (!r.ok) return setErrors(r.errors as Record<string, string>);
    toast(v.status === "approved" ? "Extra added and approval recorded" : v.status === "declined" ? "Extra added as declined" : "Extra added as proposed");
    onDone();
  };
  return (
    <form
      className="grid gap-3 border-b border-line bg-surface-2/50 px-5 py-4 sm:grid-cols-2 sm:px-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field label="Extra work" htmlFor="ex-desc" error={errors.description} className="sm:col-span-2">
        <Input id="ex-desc" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} placeholder="e.g. Additional oak shelving" />
      </Field>
      <Field label="Amount (£)" htmlFor="ex-amt" error={errors.amount}>
        <Input id="ex-amt" inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} placeholder="450" />
      </Field>
      <Field label="VAT" htmlFor="ex-vat">
        <NativeSelect id="ex-vat" value={v.amountsAre} onChange={(e) => setV({ ...v, amountsAre: e.target.value as Variation["amountsAre"] })}>
          <option value="no_vat">No VAT</option>
          <option value="inclusive">Including VAT</option>
          <option value="exclusive">Plus VAT</option>
        </NativeSelect>
      </Field>
      <Field label="Short description (optional)" htmlFor="ex-note" className="sm:col-span-2">
        <Textarea id="ex-note" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} className="min-h-16" placeholder="Three extra shelves in the left alcove, oiled to match" />
      </Field>
      <div className="sm:col-span-2">
        <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-card px-4 text-[15px] font-semibold ring-1 ring-line-strong">
          <Camera className="size-[18px] text-subtle" aria-hidden /> {photo ? photo.name : "Add a photo (optional)"}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        </label>
        {photo ? (
          <button type="button" className="ml-2 text-[14.5px] font-medium text-muted-foreground" onClick={() => setPhoto(null)}>
            Remove
          </button>
        ) : null}
        {progress !== null ? <p className="mt-1 text-[14px] text-muted-foreground">Uploading… {Math.round(progress * 100)}%</p> : null}
        {errors.photo ? <p role="alert" className="mt-1 text-[14px] text-danger-fg">{errors.photo}</p> : null}
      </div>
      <fieldset className="sm:col-span-2">
        <legend className="text-[15px] font-semibold">Customer&apos;s answer</legend>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {(["proposed", "approved", "declined"] as const).map((s) => (
            <label key={s} className={`flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl text-[15px] font-medium ring-1 ${v.status === s ? "bg-selected ring-accent/40" : "bg-card ring-line"}`}>
              <input type="radio" name="ex-status" className="sr-only" checked={v.status === s} onChange={() => setV({ ...v, status: s })} />
              {s === "proposed" ? "Not yet" : s === "approved" ? "Approved" : "Declined"}
            </label>
          ))}
        </div>
      </fieldset>
      {v.status !== "proposed" ? <Decision v={v} setV={(p) => setV({ ...v, ...p })} /> : null}
      {errors._ ? <p role="alert" className="text-[15px] text-danger-fg sm:col-span-2">{errors._}</p> : null}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={progress !== null}>
          Save extra
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Decision({ v, setV }: { v: { status: Variation["status"]; approvalVia: ApprovalVia; decisionNote: string }; setV: (p: Partial<{ approvalVia: ApprovalVia; decisionNote: string }>) => void }) {
  return (
    <>
      <Field label={`How did the customer ${v.status === "approved" ? "agree" : "say no"}?`} htmlFor="ex-via">
        <NativeSelect id="ex-via" value={v.approvalVia} onChange={(e) => setV({ approvalVia: e.target.value as ApprovalVia })}>
          <option value="phone">By phone</option>
          <option value="email">By email</option>
          <option value="text">By text or WhatsApp</option>
          <option value="in_person">In person</option>
          <option value="written">In writing</option>
          <option value="other">Other</option>
        </NativeSelect>
      </Field>
      <Field label="Note (optional)" htmlFor="ex-dnote">
        <Input id="ex-dnote" value={v.decisionNote} onChange={(e) => setV({ decisionNote: e.target.value })} placeholder="e.g. Agreed with Sophie on site" />
      </Field>
      <p className="-mt-1 text-[13.5px] text-subtle sm:col-span-2">Bob records that you logged this — not that the customer approved it in Bob.</p>
    </>
  );
}

function ExtraRow({ extra: x, write }: { extra: Variation; write: boolean }) {
  const { data, actions } = useStore();
  const [deciding, setDeciding] = React.useState<"approved" | "declined" | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const [d, setD] = React.useState({ approvalVia: "phone" as ApprovalVia, decisionNote: "" });
  const photo = x.fileId ? data.files.find((f) => f.id === x.fileId && !f.deletedAt) : undefined;
  const invoice = x.invoiceId ? data.invoices.find((i) => i.id === x.invoiceId) : undefined;
  const decide = async (status: Variation["status"]) => {
    const r = await actions.run("decideVariation", { id: x.id, status, approvalVia: status === "proposed" ? undefined : d.approvalVia, decisionNote: status === "proposed" ? undefined : d.decisionNote });
    setDeciding(null);
    toast(r.ok ? (status === "approved" ? "Approval recorded" : status === "declined" ? "Decline recorded" : "Back to proposed") : r.errors._ ?? "Couldn't save", r.ok ? "success" : "error");
  };
  return (
    <li className="px-5 py-4 sm:px-6">
      <div className="flex items-start gap-3">
        {photo ? <Thumb file={photo} className="size-14 shrink-0 rounded-lg ring-1 ring-line" /> : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-[16px] font-semibold text-heading">{x.description}</span>
            <span className={`tabular text-[17px] font-semibold ${x.status === "declined" ? "text-muted-foreground line-through" : ""}`}>{gbp(x.amount)}</span>
          </div>
          {x.note ? <p className="mt-0.5 text-[15px] text-foreground/90">{x.note}</p> : null}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14.5px] text-muted-foreground">
            <StatusText tone={x.status === "approved" ? "green" : x.status === "proposed" ? "amber" : "neutral"}>{x.status === "approved" ? "Approved" : x.status === "proposed" ? "Proposed" : "Declined"}</StatusText>
            <span>{VAT[x.amountsAre]}</span>
            {invoice ? <span>Billed on {invoice.number ?? invoice.draftRef}</span> : null}
          </div>
          <p className="mt-1 text-[14px] text-subtle" data-testid="extra-record">
            {x.status === "proposed"
              ? `Added by ${x.createdBy}, ${day(x.createdAt)}. Waiting for the customer.`
              : `${x.status === "approved" ? "Approval" : "Decline"} recorded by ${x.decidedBy ?? x.createdBy}${x.decidedAt ? `, ${day(x.decidedAt)}` : ""}${x.approvalVia && VIA[x.approvalVia] ? ` · customer said so ${VIA[x.approvalVia]}` : ""}${x.decisionNote ? ` · “${x.decisionNote}”` : ""}`}
          </p>
        </div>
      </div>
      {write && editing ? <EditExtra extra={x} invoice={invoice} onDone={() => setEditing(false)} /> : null}
      {write && confirmRemove ? <RemoveExtraDialog extra={x} onClose={() => setConfirmRemove(false)} /> : null}
      {write && !editing ? (
        deciding ? (
          <div className="mt-3 grid gap-3 rounded-xl bg-surface-2 p-3 sm:grid-cols-2">
            <Decision v={{ status: deciding, ...d }} setV={(p) => setD({ ...d, ...p })} />
            <div className="flex gap-2 sm:col-span-2">
              <Button size="sm" onClick={() => void decide(deciding)}>
                {deciding === "approved" ? "Record approval" : "Record decline"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDeciding(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={`Edit ${x.description}`}>
              <Pencil /> Edit
            </Button>
            {x.status !== "approved" ? (
              <Button size="sm" variant="secondary" onClick={() => setDeciding("approved")}>
                <Check /> Record approval
              </Button>
            ) : null}
            {x.status !== "declined" ? (
              <Button size="sm" variant="ghost" onClick={() => setDeciding("declined")}>
                <X /> Record decline
              </Button>
            ) : null}
            {x.status !== "proposed" ? (
              <Button size="sm" variant="ghost" onClick={() => void decide("proposed")}>
                Back to proposed
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove ${x.description}`}
              onClick={() => setConfirmRemove(true)}
            >
              <Trash2 />
            </Button>
          </div>
        )
      ) : null}
    </li>
  );
}

/**
 * Edit an extra: description, price, VAT treatment and notes. The server applies
 * the rules (so Ask Bob can't get round them); this form explains them first:
 *  - approved + scope change → back to proposed, out of the agreed total until re-approved;
 *  - on an issued invoice → description, price and VAT are locked (notes can change);
 *  - on a draft invoice → the draft is adjusted to match.
 */
function EditExtra({ extra: x, invoice, onDone }: { extra: Variation; invoice?: { status: string; number?: string; draftRef?: string }; onDone: () => void }) {
  const { actions } = useStore();
  const [v, setV] = React.useState({ description: x.description, amount: String(x.amount), amountsAre: x.amountsAre, note: x.note ?? "" });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const locked = !!invoice && invoice.status !== "draft";
  const ref = invoice ? invoice.number ?? invoice.draftRef : "";
  const amount = Number(v.amount);
  const scopeChanged = v.description.trim() !== x.description || (Number.isFinite(amount) && Math.abs(amount - x.amount) > 0.001) || v.amountsAre !== x.amountsAre;
  const reapproval = x.status === "approved" && scopeChanged;
  const save = async () => {
    setBusy(true);
    setErrors({});
    const r = await actions.run<Variation & { needsReapproval?: boolean }>("saveVariation", {
      input: { id: x.id, jobId: x.jobId, description: v.description, amount: v.amount, amountsAre: v.amountsAre, note: v.note, status: x.status, invoiceId: x.invoiceId, fileId: x.fileId },
    });
    setBusy(false);
    if (!r.ok) return setErrors(r.errors as Record<string, string>);
    toast(r.value.needsReapproval ? "Extra changed — back to proposed until the customer approves the new details" : "Extra saved", "success");
    onDone();
  };
  return (
    <form
      className="mt-3 grid gap-3 rounded-xl bg-surface-2 p-3 sm:grid-cols-2 sm:p-4"
      noValidate
      aria-label={`Edit ${x.description}`}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {locked ? (
        <p className="flex gap-2 rounded-lg bg-card px-3 py-2.5 text-[14.5px] ring-1 ring-line sm:col-span-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn-fg" aria-hidden />
          <span>This extra is on invoice {ref}, which has been issued, so its description, price and VAT can&apos;t change. You can still edit the notes. For a different amount, raise a credit note or add a new extra.</span>
        </p>
      ) : null}
      <Field label="Extra work" htmlFor={`ee-desc-${x.id}`} error={errors.description} className="sm:col-span-2">
        <Input id={`ee-desc-${x.id}`} value={v.description} disabled={locked} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </Field>
      <Field label="Amount (£)" htmlFor={`ee-amt-${x.id}`} error={errors.amount}>
        <Input id={`ee-amt-${x.id}`} inputMode="decimal" value={v.amount} disabled={locked} onChange={(e) => setV({ ...v, amount: e.target.value })} />
      </Field>
      <Field label="VAT" htmlFor={`ee-vat-${x.id}`}>
        <NativeSelect id={`ee-vat-${x.id}`} value={v.amountsAre} disabled={locked} onChange={(e) => setV({ ...v, amountsAre: e.target.value as Variation["amountsAre"] })}>
          <option value="no_vat">No VAT</option>
          <option value="inclusive">Including VAT</option>
          <option value="exclusive">Plus VAT</option>
        </NativeSelect>
      </Field>
      <Field label="Notes (optional)" htmlFor={`ee-note-${x.id}`} className="sm:col-span-2">
        <Textarea id={`ee-note-${x.id}`} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} className="min-h-16" />
      </Field>
      {reapproval ? (
        <p role="note" className="flex gap-2 rounded-lg bg-amber-500/10 px-3 py-2.5 text-[14.5px] ring-1 ring-amber-500/30 sm:col-span-2" data-testid="reapproval-warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn-fg" aria-hidden />
          <span>
            The customer approved the original details ({gbp(x.amount)} {VAT[x.amountsAre]}
            {x.decidedBy ? `, recorded by ${x.decidedBy}${x.decidedAt ? ` on ${day(x.decidedAt)}` : ""}` : ""}). Saving moves this extra back to <strong>Proposed</strong>: it leaves the agreed total until you record their approval of the new details.
            {invoice && !locked ? ` It will also be taken off draft ${ref}.` : ""}
          </span>
        </p>
      ) : invoice && !locked && scopeChanged ? (
        <p className="rounded-lg bg-card px-3 py-2.5 text-[14.5px] ring-1 ring-line sm:col-span-2">Draft invoice {ref} will be adjusted to match.</p>
      ) : null}
      {errors._ ? <p role="alert" className="text-[15px] text-danger-fg sm:col-span-2">{errors._}</p> : null}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "Saving…" : reapproval ? "Save — needs re-approval" : "Save changes"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function RemoveExtraDialog({ extra: x, onClose }: { extra: Variation; onClose: () => void }) {
  const { actions } = useStore();
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Remove this extra?">
        <div className="flex flex-col gap-3 text-[15px]">
          <p>
            &ldquo;{x.description}&rdquo; ({gbp(x.amount)} {VAT[x.amountsAre]}, {x.status}) will be taken off this project
            {x.status === "approved" ? " and out of the revised agreed total" : ""}.
          </p>
          <p className="text-[13.5px] text-subtle">Its details and approval history are kept, and it can be restored from &ldquo;Removed extras&rdquo; on this project.</p>
        </div>
        {error ? <p role="alert" className="mt-3 text-[14.5px] text-danger-fg">{error}</p> : null}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" className="h-12 sm:h-10" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="h-12 bg-destructive text-white hover:bg-destructive/90 sm:h-11"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await actions.run("deleteVariation", { id: x.id });
              setBusy(false);
              if (!r.ok) return setError(r.errors._ ?? "Couldn't remove it");
              toast("Extra removed — restore it from Removed extras if needed", "success");
              onClose();
            }}
          >
            <Trash2 /> {busy ? "Removing…" : "Remove extra"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Removed extras on this project, with Restore (loaded on demand). */
function RemovedExtras({ jobId, count }: { jobId: string; count: number }) {
  const { actions } = useStore();
  const [list, setList] = React.useState<Variation[] | null>(null);
  const load = async () => {
    const r = await actions.run<Variation[]>("removedVariations", { jobId });
    setList(r.ok ? r.value : []);
  };
  React.useEffect(() => {
    if (list) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload after the visible list changes
  }, [count]);
  if (!list)
    return (
      <div className="border-t border-line px-5 py-2.5 sm:px-6">
        <button type="button" className="text-[14px] font-medium text-muted-foreground hover:text-foreground" onClick={() => void load()}>
          Show removed extras
        </button>
      </div>
    );
  return (
    <div className="border-t border-line px-5 py-3 sm:px-6">
      <h3 className="text-[14px] font-semibold text-heading">Removed extras</h3>
      {list.length ? (
        <ul className="mt-1 divide-y divide-line">
          {list.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 py-2 text-[14.5px]">
              <span className="min-w-0">
                <span className="block truncate">
                  {x.description} · {gbp(x.amount)} {VAT[x.amountsAre]} · {x.status}
                </span>
                <span className="block text-[13px] text-subtle">
                  Removed by {x.deletedBy}
                  {x.deletedAt ? `, ${day(x.deletedAt)}` : ""}
                </span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  const r = await actions.run("restoreVariation", { id: x.id });
                  toast(r.ok ? "Extra restored" : r.errors._ ?? "Couldn't restore", r.ok ? "success" : "error");
                  if (r.ok) void load();
                }}
              >
                <RotateCcw /> Restore
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[14px] text-muted-foreground">Nothing removed.</p>
      )}
    </div>
  );
}

/** Back-compat: older imports. */
export const VariationsPanel = ExtrasPanel;
