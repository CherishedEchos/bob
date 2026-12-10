"use client";

/**
 * Dashboard forms — the manual, no-AI way to do everything Bob can do.
 * All validation and permission checks happen again on the server.
 */
import * as React from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { useStore } from "@/lib/store/store";
import { useUI, type FormPrefill } from "@/lib/store/ui";
import {
  ENQUIRY_SOURCES, EXPENSE_CATEGORY_LABEL, JOB_STATUSES, JOB_STATUS_LABEL, PAYMENT_METHOD_LABEL, PAYMENT_TYPE_LABEL, SOURCE_LABEL,
  computeInvoiceTotals, invoiceBalance, jobFinance,
} from "@/lib/derive";
import type { ExpenseCategory, PaymentMethod, PaymentType, VatTreatment, WeekendWork } from "@/lib/types";
import type { FieldErrors } from "@/lib/validation";
import { addDaysKey, cn, gbp, todayKey, formatDateInline } from "@/lib/utils";
import { Dialog, DialogContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { W3W_HELP, normaliseW3w } from "@/lib/validation";
import { MoneyRow } from "@/components/common/bits";
import { toast } from "@/components/ui/toaster";
import { BillForm, MaterialForm, MerchantForm, PersonForm } from "./team-forms";
import { BookingOrTaskForm, TaskSlotForm } from "./task-slot-form";
import { LocationForm, LocationPicker, type SiteChoice } from "@/components/locations/locations";
import { ClashList, LogisticsFields, draftInput, emptyDraft, type LogisticsDraft } from "@/components/jobs/logistics";
import { LOGISTICS_KINDS, LOGISTICS_LABEL, logisticsEnabled } from "@/lib/logistics";
import { AlertTriangle } from "lucide-react";
import { EditTeamForm, TeamAllocator, teamDraftError } from "@/components/jobs/project-team";
import { WeekendWorkPicker } from "@/components/jobs/extend-project";
import type { TeamMemberDraft } from "@/lib/project-team";

const TITLES: Record<FormPrefill["form"], [string, string]> = {
  job: ["New project", "Add the basics now — you can fill in the rest later."],
  payment: ["Record a payment", "Log money you've already received against a project."],
  reminder: ["Add task", "A to-do for you or someone in the team. Link it to a project to see it there."],
  enquiry: ["Add an enquiry", "A call, message, email or form that came in. Use made-up details in the demo."],
  customer: ["Customer details", "Only add details you actually have."],
  invoice: ["Invoice draft", "Saved as a draft. Nothing is sent from here."],
  expense: ["Add a cost", "Record materials, labour or hire against a project."],
  quote: ["Record a quote", "Log a quote you've sent so Bob can chase it."],
  booking: ["Allocate resource", "Pick the project, the days and times, and who's on it."],
  location: ["Location", "Where the work happens. A customer can have several."],
  entry: ["Calendar entry", "Type what's happening. Link a project only if it's relevant."],
  "task-slot": ["Schedule a task", "Put a task in the calendar. Without a set time it won't block anyone's day."],
  person: ["Add person", "Add them now and book them straight away. Invite them to Bob whenever you're ready."],
  material: ["Add to order list", "What the project needs, and where it's coming from."],
  merchant: ["Merchant", "A supplier you order from."],
  bill: ["Add a bill to pay", "A supplier or subcontractor bill. Bob never pays it — mark it paid once you have."],
  team: ["Edit team", "Who's on the installation, and on which days. The project's own dates don't change."],
  project: ["Edit project details", "The name and details. Dates are changed with Edit dates or Extend project."],
};

export function FormHost() {
  const ui = useUI();
  const { data } = useStore();
  const form = ui.form;
  // Opening a delivery or waste collection from the calendar: say so in the title.
  const logisticsKind = form?.form === "booking" && form.bookingId ? data.bookings.find((x) => x.id === form.bookingId)?.kind : undefined;
  const [title, description] = logisticsKind
    ? [LOGISTICS_LABEL[logisticsKind], "Change the day, time or who's doing it. The project's own dates aren't changed."]
    : form
      ? TITLES[form.form]
      : ["", ""];
  return (
    <Dialog open={!!form} onOpenChange={(o) => !o && ui.closeForm()}>
      {form ? (
        <DialogContent title={title} description={description}>
          {form.form === "job" ? <JobForm prefill={form} /> : null}
          {form.form === "payment" ? <PaymentForm prefill={form} /> : null}
          {form.form === "reminder" ? <ReminderForm prefill={form} /> : null}
          {form.form === "enquiry" ? <EnquiryForm /> : null}
          {form.form === "customer" ? <CustomerForm customerId={form.customerId} /> : null}
          {form.form === "invoice" ? <InvoiceForm prefill={form} /> : null}
          {form.form === "expense" ? <ExpenseForm prefill={form} /> : null}
          {form.form === "quote" ? <QuoteForm prefill={form} /> : null}
          {form.form === "booking" ? <BookingOrTaskForm prefill={form} /> : null}
          {form.form === "location" ? <LocationForm customerId={form.customerId} locationId={form.locationId} /> : null}
          {form.form === "entry" ? <BookingOrTaskForm prefill={{ ...form, form: "booking" }} entry startTime={form.startTime} /> : null}
          {form.form === "task-slot" ? <TaskSlotForm prefill={form} /> : null}
          {form.form === "person" ? <PersonForm prefill={form} /> : null}
          {form.form === "material" ? <MaterialForm prefill={form} /> : null}
          {form.form === "bill" ? <BillForm prefill={form} /> : null}
          {form.form === "merchant" ? <MerchantForm prefill={form} /> : null}
          {form.form === "team" ? <EditTeamForm jobId={form.jobId} /> : null}
          {form.form === "project" ? <ProjectDetailsForm jobId={form.jobId} /> : null}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function FormActions({ submitLabel, onCancel, busy }: { submitLabel: string; onCancel: () => void; busy?: boolean }) {
  return (
    <div className="mt-6 flex gap-2">
      <Button type="button" variant="secondary" className="flex-1" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" className="flex-1" disabled={busy}>
        <Check /> {busy ? "Saving…" : submitLabel}
      </Button>
    </div>
  );
}

function FormError({ errors }: { errors: FieldErrors }) {
  return errors._ ? (
    <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-[15px] text-danger-fg ring-1 ring-red-500/25">
      {errors._}
    </p>
  ) : null;
}

type Change = React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>;

function useFormState<T extends Record<string, string>>(initial: T) {
  const [values, setValues] = React.useState(initial);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof T) => (e: Change) => setValues((s) => ({ ...s, [k]: e.target.value }));
  return { values, setValues, errors, setErrors, busy, setBusy, set };
}

/* ---------------------------------- Job ---------------------------------- */

/** The town from an address like "7 High Street, Lingfield, RH7 6AA" (the part before a postcode). */
const townOf = (address: string) => {
  const parts = address.split(",").map((x) => x.trim()).filter(Boolean);
  const noPostcode = parts.filter((x) => !/^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(x));
  return noPostcode.length > 1 ? noPostcode[noPostcode.length - 1] : "";
};

function JobForm({ prefill }: { prefill: Extract<FormPrefill, { form: "job" }> }) {
  const { actions, data, org, can } = useStore();
  // Project logistics (optional feature): delivery + waste collection, booked when the project is saved.
  const logisticsOn = logisticsEnabled(org) && can("schedule.manage");
  const teamOn = can("schedule.manage");
  const [logistics, setLogistics] = React.useState<LogisticsDraft>(emptyDraft);
  // The project team (optional): booked in the calendar when the project is saved.
  const [allocate, setAllocate] = React.useState(false);
  const [team, setTeam] = React.useState<TeamMemberDraft[]>([]);
  const [clashes, setClashes] = React.useState<{ logistics?: "delivery" | "waste"; kind?: "booking" | "absence"; personName: string; jobTitle: string; when: string }[] | null>(null);
  const ui = useUI();
  const v = prefill.values ?? {};
  const f = useFormState({
    customerId: prefill.customerId ?? "",
    customerName: v.customerName ?? "",
    customerPhone: v.customerPhone ?? "",
    customerEmail: v.customerEmail ?? "",
    title: v.title ?? "",
    location: v.location ?? "",
    description: v.description ?? "",
    quotedValue: v.quotedValue ?? "",
    depositRequired: v.depositRequired ?? "",
    status: "scheduled",
    startDate: "",
    endDate: "",
    weekendWork: "",
    depositDueDate: "",
    siteAddress: v.siteAddress ?? "",
    what3words: v.what3words ?? "",
    accessNote: v.accessNote ?? "",
  });
  const { values, errors, set } = f;
  const quote = parseFloat(values.quotedValue || "0");
  // A saved location of this customer's (or a new one) fills the site details; they stay editable as this project's own copy.
  const [site, setSite] = React.useState<SiteChoice>(null);
  const addingSite = !!site && "newLocation" in site;
  const chooseSite = (c: SiteChoice) => {
    setSite(c);
    const l = c && "locationId" in c ? (data.locations ?? []).find((x) => x.id === c.locationId) : undefined;
    if (l) f.setValues((s) => ({ ...s, siteAddress: l.address, what3words: l.what3words ?? "", accessNote: l.accessNotes ?? s.accessNote, location: s.location || townOf(l.address) }));
  };
  React.useEffect(() => setSite(null), [values.customerId]);

  const dates = { startDate: values.startDate || undefined, endDate: values.endDate || values.startDate || undefined, weekendWork: (values.weekendWork || undefined) as WeekendWork | undefined };
  const live = values.status !== "quoted" && values.status !== "completed";
  const wantsTeam = teamOn && live && allocate && !!values.startDate && team.length > 0;
  const wantsLogistics = logisticsOn && values.status !== "quoted" && LOGISTICS_KINDS.some((k) => logistics[k].required);
  const logisticsInput = () => draftInput(logistics, dates);
  const submit = async (e: React.FormEvent | null, confirmOverlap = false) => {
    e?.preventDefault();
    if (values.startDate && values.endDate && values.endDate < values.startDate) return f.setErrors({ endDate: "The completion date can't be before the start" });
    if (wantsTeam) {
      const bad = teamDraftError(team, dates, data.people);
      if (bad) return f.setErrors({ _: bad });
    }
    f.setBusy(true);
    // Check the team and the delivery/collection for clashes before anything is saved.
    if (!confirmOverlap && (wantsTeam || wantsLogistics)) {
      const found: NonNullable<typeof clashes> = [];
      if (wantsTeam) {
        const t = await actions.run<{ clashes: NonNullable<typeof clashes> }>("checkProjectTeam", { input: { startDate: values.startDate, endDate: values.endDate, weekendWork: values.weekendWork, members: team } });
        if (t.ok) found.push(...t.value.clashes);
      }
      if (wantsLogistics) {
        const check = await actions.run<{ clashes: NonNullable<typeof clashes> }>("checkLogistics", { input: logisticsInput() });
        if (check.ok) found.push(...check.value.clashes);
      }
      if (found.length) {
        f.setBusy(false);
        return setClashes(found);
      }
    }
    const res = await actions.createJob({
      ...values,
      customerId: values.customerId || undefined,
      depositRequired: values.depositRequired || "0",
      enquiryId: prefill.enquiryId,
      ...(site && "locationId" in site ? { locationId: site.locationId } : {}),
      ...(site && "newLocation" in site ? { newLocation: site.newLocation, siteAddress: "", what3words: "" } : {}),
    });
    if (!res.ok) {
      f.setBusy(false);
      return f.setErrors(res.errors);
    }
    const booked: string[] = [];
    const failed: string[] = [];
    if (wantsTeam) {
      const saved = await actions.run("saveProjectTeam", { jobId: res.value.id, input: { members: team, confirmOverlap: true } });
      if (saved.ok) booked.push("team");
      else failed.push(`the team (${Object.values(saved.errors)[0] ?? "try Edit team on the project"})`);
    }
    if (wantsLogistics) {
      const saved = await actions.run("saveProjectLogistics", { jobId: res.value.id, input: { ...logisticsInput(), confirmOverlap: true } });
      if (saved.ok) booked.push("delivery and collection");
      else failed.push(`the delivery/collection (${Object.values(saved.errors)[0] ?? "try again from the project"})`);
    }
    f.setBusy(false);
    if (failed.length) toast(`Project added, but ${failed.join(" and ")} wasn't booked`, "error");
    else toast(booked.length ? `Project added for ${res.value.customerName}, with its ${booked.join(", ")} in the calendar` : `Project added for ${res.value.customerName}${live && teamOn ? " — allocate the team whenever you're ready" : ""}`);
    ui.closeForm();
    ui.openJob(res.value.id);
  };

  const sectionH = "text-[16px] font-semibold text-heading";
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <FormError errors={errors} />
      {/* 1. Project details */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Customer" htmlFor="jf-cust" className="sm:col-span-2">
          <NativeSelect id="jf-cust" value={values.customerId} onChange={set("customerId")}>
            <option value="">New customer…</option>
            {data.customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.town ? ` (${c.town})` : ""}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {!values.customerId ? (
          <>
            <Field label="Customer name" htmlFor="jf-name" error={errors.customerName} className="sm:col-span-2">
              <Input id="jf-name" value={values.customerName} onChange={set("customerName")} aria-invalid={!!errors.customerName} />
            </Field>
            <Field label="Phone (optional)" htmlFor="jf-phone" error={errors.customerPhone}>
              <Input id="jf-phone" type="tel" value={values.customerPhone} onChange={set("customerPhone")} />
            </Field>
            <Field label="Email (optional)" htmlFor="jf-email" error={errors.customerEmail}>
              <Input id="jf-email" type="email" value={values.customerEmail} onChange={set("customerEmail")} aria-invalid={!!errors.customerEmail} />
            </Field>
          </>
        ) : null}
        <Field label="Project" htmlFor="jf-title" error={errors.title}>
          <Input id="jf-title" value={values.title} onChange={set("title")} placeholder="e.g. Kitchen refit" aria-invalid={!!errors.title} />
        </Field>
        <Field label="Town" htmlFor="jf-loc" error={errors.location}>
          <Input id="jf-loc" value={values.location} onChange={set("location")} placeholder="e.g. Crawley" aria-invalid={!!errors.location} />
        </Field>
        {values.customerId ? (
          <div className="sm:col-span-2">
            <LocationPicker customerId={values.customerId} value={site} onChange={chooseSite} />
            {errors.locationId ? <p className="mt-1 text-[14px] text-danger-fg">{errors.locationId}</p> : null}
          </div>
        ) : null}
        {!addingSite ? (
        <Field label="Site address (optional)" htmlFor="jf-site" error={errors.siteAddress} hint="Where the work is. A customer's contact address is never assumed to be the site." className="sm:col-span-2">
          <Input id="jf-site" value={values.siteAddress} onChange={set("siteAddress")} placeholder="e.g. 7 High Street, Lingfield, RH7 6AA" autoComplete="street-address" />
        </Field>
        ) : null}
        {!addingSite ? (
        <Field
          label="what3words (optional)"
          htmlFor="jf-w3w"
          error={errors.what3words ?? (values.what3words.trim() && normaliseW3w(values.what3words) === null ? W3W_HELP : undefined)}
          hint="Three words with dots, with or without ///. Kept with the project for the record."
        >
          <Input id="jf-w3w" value={values.what3words} onChange={set("what3words")} placeholder="///filled.count.soap" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={!!errors.what3words} />
        </Field>
        ) : null}
        <Field label="Site access note (optional)" htmlFor="jf-access" error={errors.accessNote} hint="Side gate, where to park, which entrance.">
          <Input id="jf-access" value={values.accessNote} onChange={set("accessNote")} placeholder="e.g. Park on the road, use the side gate" />
        </Field>
        <Field label="Description (optional)" htmlFor="jf-desc" className="sm:col-span-2">
          <Textarea id="jf-desc" value={values.description} onChange={set("description")} className="min-h-20" />
        </Field>
        <Field label="Price (£)" htmlFor="jf-quote" error={errors.quotedValue}>
          <Input id="jf-quote" inputMode="decimal" value={values.quotedValue} onChange={set("quotedValue")} placeholder="0" aria-invalid={!!errors.quotedValue} />
        </Field>
        <Field label="Deposit required (£)" htmlFor="jf-dep" error={errors.depositRequired}>
          <Input id="jf-dep" inputMode="decimal" value={values.depositRequired} onChange={set("depositRequired")} placeholder="0" aria-invalid={!!errors.depositRequired} />
          {quote > 0 ? (
            <div className="mt-2 flex gap-1.5">
              {[20, 30, 40].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => f.setValues((s) => ({ ...s, depositRequired: String(Math.round((quote * pct) / 100)) }))}
                  className="rounded-full bg-surface-2 px-2.5 py-1 text-[14px] text-muted-foreground ring-1 ring-line hover:text-foreground"
                >
                  {pct}%
                </button>
              ))}
            </div>
          ) : null}
        </Field>
        {parseFloat(values.depositRequired || "0") > 0 ? (
          <Field label="Deposit due (optional)" htmlFor="jf-ddue" error={errors.depositDueDate}>
            <Input id="jf-ddue" type="date" value={values.depositDueDate} onChange={set("depositDueDate")} />
          </Field>
        ) : null}
        <Field label="Status" htmlFor="jf-status">
          <NativeSelect id="jf-status" value={values.status} onChange={set("status")}>
            {JOB_STATUSES.filter((s) => s !== "lost").map((s) => (
              <option key={s} value={s}>
                {JOB_STATUS_LABEL[s]}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      {/* 2. Start and completion dates */}
      <section aria-labelledby="jf-dates-h" className="border-t border-line pt-4">
        <h3 id="jf-dates-h" className={sectionH}>
          Dates <span className="text-[14px] font-normal text-subtle">(optional)</span>
        </h3>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Field label="Start date" htmlFor="jf-start" error={errors.startDate}>
            <Input id="jf-start" type="date" value={values.startDate} onChange={set("startDate")} />
          </Field>
          <Field label="Completion date" htmlFor="jf-end" error={errors.endDate}>
            <Input id="jf-end" type="date" min={values.startDate || undefined} value={values.endDate} onChange={set("endDate")} aria-invalid={!!errors.endDate} />
          </Field>
        </div>
        {values.startDate ? <WeekendWorkPicker value={(values.weekendWork || null) as WeekendWork | null} onChange={(w) => f.setValues((s) => ({ ...s, weekendWork: w ?? "" }))} className="mt-3" /> : null}
      </section>

      {/* 3. Allocate project team (optional) */}
      {teamOn && live ? (
        <section aria-labelledby="jf-team-h" className="rounded-lg bg-surface-2/60 p-4 ring-1 ring-line">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 id="jf-team-h" className={sectionH}>
              Project team <span className="text-[14px] font-normal text-subtle">(optional)</span>
            </h3>
            <p className="text-[13.5px] text-subtle">Booked in the calendar when you save.</p>
          </div>
          <label className="mt-3 flex min-h-12 cursor-pointer items-center gap-3 rounded-md bg-card px-3.5 py-2.5 ring-1 ring-line">
            <input type="checkbox" checked={allocate} onChange={(e) => { setClashes(null); setAllocate(e.target.checked); }} className="size-[18px] accent-[#d26f20]" />
            <span className="text-[15.5px] font-medium text-heading">Allocate the team now</span>
            {allocate && team.length ? <span className="ml-auto text-[13.5px] text-subtle">{team.length} selected</span> : null}
          </label>
          {allocate ? (
            <div className="mt-3">
              <TeamAllocator value={team} onChange={(t) => { setClashes(null); setTeam(t); }} dates={dates} compact />
            </div>
          ) : (
            <p className="mt-2 text-[13.5px] text-subtle">You can also leave it and use Edit team on the project later.</p>
          )}
        </section>
      ) : null}

      {/* 4–5. Material delivery, then waste collection */}
      {logisticsOn ? (
        <LogisticsFields
          value={logistics}
          onChange={(d) => {
            setClashes(null);
            setLogistics(d);
          }}
          dates={{ title: values.title || "This project", ...dates }}
          status={values.status as never}
        />
      ) : null}
      {clashes ? (
        <div role="alert" className="rounded-lg bg-amber-500/10 p-3.5 ring-1 ring-amber-500/30">
          <p className="flex items-start gap-2 text-[15px] font-semibold text-warn-fg">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> Scheduling conflict
          </p>
          <ClashList clashes={clashes} />
          <div className="mt-3 flex flex-wrap gap-2 pl-6">
            <Button type="button" size="sm" variant="secondary" onClick={() => setClashes(null)}>
              Change it
            </Button>
            <Button type="button" size="sm" disabled={f.busy} onClick={() => void submit(null, true)}>
              Save anyway
            </Button>
          </div>
        </div>
      ) : null}
      <FormActions submitLabel="Add project" onCancel={ui.closeForm} busy={f.busy} />
    </form>
  );
}

/* --------------------------- Edit project details --------------------------- */

function ProjectDetailsForm({ jobId }: { jobId: string }) {
  const { data, actions, can } = useStore();
  const ui = useUI();
  const j = data.jobs.find((x) => x.id === jobId);
  const money = can("finance.read");
  const f = useFormState({
    title: j?.title ?? "",
    location: j?.location ?? "",
    siteAddress: j?.siteAddress ?? "",
    accessNote: j?.accessNote ?? "",
    description: j?.description ?? "",
    quotedValue: j ? String(j.quotedValue ?? "") : "",
  });
  const { values, errors, set } = f;
  if (!j) return <p className="text-[15px] text-muted-foreground">This project no longer exists.</p>;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    f.setBusy(true);
    f.setErrors({});
    const patch: Record<string, unknown> = { title: values.title, location: values.location, siteAddress: values.siteAddress, accessNote: values.accessNote, description: values.description };
    if (money) patch.quotedValue = parseFloat(values.quotedValue || "0") || 0;
    const res = await actions.updateJob(j.id, patch);
    f.setBusy(false);
    if (!res.ok) return f.setErrors(res.errors);
    toast("Project details saved", "success");
    ui.closeForm();
  };
  return (
    <form onSubmit={save} noValidate className="space-y-4">
      <FormError errors={errors} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Project name" htmlFor="pd-title" error={errors.title} className="sm:col-span-2">
          <Input id="pd-title" value={values.title} onChange={set("title")} aria-invalid={!!errors.title} autoFocus />
        </Field>
        <Field label="Town" htmlFor="pd-loc" error={errors.location}>
          <Input id="pd-loc" value={values.location} onChange={set("location")} aria-invalid={!!errors.location} />
        </Field>
        {money ? (
          <Field label="Price (£)" htmlFor="pd-quote" error={errors.quotedValue}>
            <Input id="pd-quote" inputMode="decimal" value={values.quotedValue} onChange={set("quotedValue")} aria-invalid={!!errors.quotedValue} />
          </Field>
        ) : null}
        <Field label="Site address" htmlFor="pd-site" error={errors.siteAddress} className="sm:col-span-2">
          <Input id="pd-site" value={values.siteAddress} onChange={set("siteAddress")} autoComplete="street-address" />
        </Field>
        <Field label="Site access note" htmlFor="pd-access" error={errors.accessNote} className="sm:col-span-2">
          <Input id="pd-access" value={values.accessNote} onChange={set("accessNote")} />
        </Field>
        <Field label="Description" htmlFor="pd-desc" error={errors.description} className="sm:col-span-2">
          <Textarea id="pd-desc" value={values.description} onChange={set("description")} />
        </Field>
      </div>
      <FormActions submitLabel="Save details" onCancel={ui.closeForm} busy={f.busy} />
    </form>
  );
}

/* -------------------------------- Payment -------------------------------- */

function PaymentForm({ prefill }: { prefill: Extract<FormPrefill, { form: "payment" }> }) {
  const { actions, data, org } = useStore();
  const ui = useUI();
  const money = (j: (typeof data.jobs)[number]) => jobFinance(j, { ...data, finance: org.finance });
  // Projects with something left to pay — or, with no confirmed contract value, any live project (never assumed paid).
  const owing = data.jobs.filter((j) => {
    const b = money(j).balance;
    return b === null ? j.status !== "quoted" && j.status !== "lost" && !j.deletedAt : b > 0 || j.id === prefill.jobId;
  });
  const f = useFormState({
    jobId: prefill.jobId ?? owing[0]?.id ?? "",
    invoiceId: "",
    amount: prefill.amount ? String(prefill.amount) : "",
    type: "deposit",
    method: "bank_transfer",
    receivedAt: todayKey(),
    reference: "",
  });
  const { values, errors, set } = f;
  const [checking, setChecking] = React.useState(false);
  const job = data.jobs.find((j) => j.id === values.jobId);
  const fin = job ? money(job) : null;
  const openInvoices = data.invoices.filter((i) => i.jobId === values.jobId && i.status === "sent");

  React.useEffect(() => {
    if (fin && !values.amount) f.setValues((s) => ({ ...s, type: fin.depositOutstanding > 0 ? "deposit" : "stage" }));
  }, [values.jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checking) return setChecking(true); // explicit second step — payment records are financially significant
    f.setBusy(true);
    const res = await actions.recordPayment({ ...values, invoiceId: values.invoiceId || undefined });
    f.setBusy(false);
    if (!res.ok) {
      setChecking(false);
      return f.setErrors(res.errors);
    }
    toast(`${gbp(parseFloat(values.amount))} recorded${res.value.statusAdvanced ? " — deposit covered, project booked in" : ""}`);
    ui.closeForm();
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError errors={errors} />
      <Field label="Project" htmlFor="pf-job" error={errors.jobId}>
        <NativeSelect id="pf-job" value={values.jobId} onChange={set("jobId")} disabled={checking}>
          {owing.map((j) => (
            <option key={j.id} value={j.id}>
              {j.customerName} — {j.title}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {fin ? (
        <p className="text-[15px] text-muted-foreground">
          {fin.balance === null ? "Left to pay can't be worked out — the original contract value isn't recorded" : `${gbp(fin.balance)} left to pay`}{fin.depositOutstanding ? ` · deposit outstanding ${gbp(fin.depositOutstanding)}` : ""}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-4">
        <Field label="Amount (£)" htmlFor="pf-amt" error={errors.amount}>
          <Input id="pf-amt" inputMode="decimal" value={values.amount} onChange={set("amount")} aria-invalid={!!errors.amount} disabled={checking} />
        </Field>
        <Field label="Received" htmlFor="pf-date" error={errors.receivedAt}>
          <Input id="pf-date" type="date" value={values.receivedAt} onChange={set("receivedAt")} disabled={checking} />
        </Field>
        <Field label="Type" htmlFor="pf-type">
          <NativeSelect id="pf-type" value={values.type} onChange={set("type")} disabled={checking}>
            {(Object.keys(PAYMENT_TYPE_LABEL) as PaymentType[]).map((t) => (
              <option key={t} value={t}>
                {PAYMENT_TYPE_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Method" htmlFor="pf-method">
          <NativeSelect id="pf-method" value={values.method} onChange={set("method")} disabled={checking}>
            {(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABEL[m]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {openInvoices.length ? (
          <Field label="Against invoice (optional)" htmlFor="pf-inv" className="col-span-2">
            <NativeSelect id="pf-inv" value={values.invoiceId} onChange={set("invoiceId")} disabled={checking}>
              <option value="">Not linked to an invoice</option>
              {openInvoices.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.number ?? i.draftRef} — {gbp(invoiceBalance(i))} left
                </option>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
      </div>
      {checking ? (
        <div className="rounded-2xl bg-copper-500/10 p-3.5 text-[15px] ring-1 ring-copper-500/35">
          Record <strong>{gbp(parseFloat(values.amount || "0"))}</strong> from {job?.customerName} received {formatDateInline(values.receivedAt)}? Only do this once the money is in
          your account.
        </div>
      ) : null}
      <FormActions submitLabel={checking ? "Yes, record it" : "Check payment"} onCancel={checking ? () => setChecking(false) : ui.closeForm} busy={f.busy} />
    </form>
  );
}

/* -------------------------------- Reminder -------------------------------- */

function ReminderForm({ prefill }: { prefill: Extract<FormPrefill, { form: "reminder" }> }) {
  const { actions, data } = useStore();
  const ui = useUI();
  const f = useFormState({ title: prefill.title ?? "", dueDate: prefill.dueDate ?? addDaysKey(1), assignedUserId: "", assignedPersonId: prefill.assignedPersonId ?? "" });
  const { values, errors, set } = f;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    f.setBusy(true);
    const res = await actions.createTask({
      title: values.title,
      dueDate: values.dueDate,
      customerId: prefill.customerId,
      relatedType: prefill.relatedType,
      relatedId: prefill.relatedId,
      assignedUserId: values.assignedUserId || undefined,
      assignedPersonId: values.assignedPersonId || undefined,
    });
    f.setBusy(false);
    if (!res.ok) return f.setErrors(res.errors);
    const person = data.people.find((p) => p.id === values.assignedPersonId);
    toast(`${person ? `Task for ${person.name}` : "Reminder set"} — due ${formatDateInline(values.dueDate)}`);
    ui.closeForm();
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError errors={errors} />
      <Field label="What do you need reminding about?" htmlFor="rf-title" error={errors.title}>
        <Input id="rf-title" value={values.title} onChange={set("title")} autoFocus aria-invalid={!!errors.title} />
      </Field>
      <Field label="When" htmlFor="rf-date" error={errors.dueDate}>
        <Input id="rf-date" type="date" value={values.dueDate} onChange={set("dueDate")} />
        <div className="mt-2 flex gap-1.5">
          {[
            ["Today", 0],
            ["Tomorrow", 1],
            ["Next week", 7],
          ].map(([l, d]) => (
            <button key={l} type="button" onClick={() => f.setValues((s) => ({ ...s, dueDate: addDaysKey(d as number) }))} className="rounded-full bg-surface-2 px-2.5 py-1 text-[14px] text-muted-foreground ring-1 ring-line hover:text-foreground">
              {l}
            </button>
          ))}
        </div>
      </Field>
      {data.people.some((p) => !p.archivedAt) ? (
        <Field label="Assign to (optional)" htmlFor="rf-person" hint={values.assignedPersonId ? "They'll see it in My work if they're booked on this project or it isn't linked to a project." : undefined}>
          <NativeSelect id="rf-person" value={values.assignedPersonId} onChange={set("assignedPersonId")}>
            <option value="">Nobody — it&apos;s for the office</option>
            {data.people
              .filter((p) => !p.archivedAt)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.trade ? ` · ${p.trade}` : ""}
                </option>
              ))}
          </NativeSelect>
        </Field>
      ) : null}
      {data.members.length > 1 && !values.assignedPersonId ? (
        <Field label="Office reminder for" htmlFor="rf-who">
          <NativeSelect id="rf-who" value={values.assignedUserId} onChange={set("assignedUserId")}>
            <option value="">Me</option>
            {data.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      <FormActions submitLabel={values.assignedPersonId ? "Assign task" : "Set reminder"} onCancel={ui.closeForm} busy={f.busy} />
    </form>
  );
}

/* -------------------------------- Enquiry -------------------------------- */

function EnquiryForm() {
  const { actions, data } = useStore();
  const ui = useUI();
  const f = useFormState({ customerName: "", customerId: "", phone: "", email: "", instagramHandle: "", source: "phone", title: "", location: "", siteAddress: "", description: "", priority: "medium", followUpDate: "" });
  const { values, errors, set } = f;
  // Once an existing customer is chosen, one of their saved locations can fill the site (optional). Never their contact address.
  const [site, setSite] = React.useState<SiteChoice>(null);
  const chosen = data.customers.find((c) => c.id === values.customerId);
  const savedSite = site && "locationId" in site ? (data.locations ?? []).find((l) => l.id === site.locationId) : undefined;
  const q = values.customerName.trim().toLowerCase();
  const matches = !values.customerId && q.length >= 2 ? data.customers.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 3) : [];
  const pickCustomer = (id: string) => {
    const c = data.customers.find((x) => x.id === id);
    setSite(null);
    f.setValues((v) => ({ ...v, customerId: id, customerName: c?.name ?? v.customerName, siteAddress: "" }));
  };
  const chooseSite = (c: SiteChoice) => {
    setSite(c);
    const l = c && "locationId" in c ? (data.locations ?? []).find((x) => x.id === c.locationId) : undefined;
    const town = l ? l.address.split(",").map((x) => x.trim()).filter((x) => x && !/^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(x)).at(-1) : undefined;
    f.setValues((v) => ({ ...v, siteAddress: l ? l.address : c ? v.siteAddress : "", location: v.location || town || v.location }));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    f.setBusy(true);
    const res = await actions.createEnquiry({
      ...values,
      customerId: values.customerId || undefined,
      ...(site && "locationId" in site ? { locationId: site.locationId } : {}),
      ...(site && "newLocation" in site ? { newLocation: site.newLocation, siteAddress: "" } : {}),
    });
    f.setBusy(false);
    if (!res.ok) return f.setErrors(res.errors);
    toast(`Enquiry added for ${values.customerName}`);
    ui.closeForm();
    ui.openEnquiry(res.value.id);
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError errors={errors} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {chosen ? (
          <p className="rounded-xl bg-selected px-3 py-2 text-[15px] sm:col-span-2">
            For existing customer <strong>{chosen.name}</strong>.{" "}
            <button type="button" className="font-semibold text-accent-fg" onClick={() => { setSite(null); f.setValues((v) => ({ ...v, customerId: "", siteAddress: "" })); }}>
              Change
            </button>
          </p>
        ) : (
          <>
            <Field label="Name" htmlFor="ef-name" error={errors.customerName} className="sm:col-span-2">
              <Input id="ef-name" value={values.customerName} onChange={set("customerName")} autoFocus autoComplete="off" aria-invalid={!!errors.customerName} />
            </Field>
            {matches.length ? (
              <div className="-mt-2 flex flex-col gap-1.5 sm:col-span-2" role="group" aria-label="Existing customers">
                {matches.map((c) => (
                  <button key={c.id} type="button" onClick={() => pickCustomer(c.id)} className="rounded-lg bg-surface-2 px-3 py-2 text-left text-[15px] hover:bg-surface-3">
                    Use existing customer: <strong>{c.name}</strong>
                    {c.town ? ` · ${c.town}` : ""}
                  </button>
                ))}
              </div>
            ) : null}
          </>
        )}
        <Field label="How did it come in?" htmlFor="ef-src">
          <NativeSelect id="ef-src" value={values.source} onChange={set("source")}>
            {ENQUIRY_SOURCES.map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABEL[s]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Phone" htmlFor="ef-phone" error={errors.phone}>
          <Input id="ef-phone" type="tel" value={values.phone} onChange={set("phone")} aria-invalid={!!errors.phone} />
        </Field>
        <Field label="Email" htmlFor="ef-email" error={errors.email}>
          <Input id="ef-email" type="email" value={values.email} onChange={set("email")} aria-invalid={!!errors.email} />
        </Field>
        <Field label="Instagram" htmlFor="ef-ig">
          <Input id="ef-ig" value={values.instagramHandle} onChange={set("instagramHandle")} placeholder="@handle" />
        </Field>
        <Field label="What's the project?" htmlFor="ef-title" error={errors.title}>
          <Input id="ef-title" value={values.title} onChange={set("title")} placeholder="e.g. Fitted wardrobes" aria-invalid={!!errors.title} />
        </Field>
        <Field label="Where?" htmlFor="ef-loc" error={errors.location}>
          <Input id="ef-loc" value={values.location} onChange={set("location")} aria-invalid={!!errors.location} />
        </Field>
        {chosen ? (
          <div className="sm:col-span-2">
            <LocationPicker customerId={chosen.id} value={site} onChange={chooseSite} />
            {errors.locationId ? <p className="mt-1 text-[14px] text-danger-fg">{errors.locationId}</p> : null}
          </div>
        ) : null}
        {chosen && !(site && "newLocation" in site) ? (
          <Field label="Site address (optional)" htmlFor="ef-site" error={errors.siteAddress} hint="Where the work is. A customer's contact address is never assumed to be the site." className="sm:col-span-2">
            <Input id="ef-site" value={values.siteAddress} onChange={set("siteAddress")} placeholder="e.g. 7 High Street, Lingfield, RH7 6AA" />
          </Field>
        ) : null}
        {savedSite?.what3words ? (
          <p className="text-[14.5px] text-subtle sm:col-span-2" data-testid="enquiry-w3w">
            what3words: <span className="font-medium text-foreground">{"///"}{savedSite.what3words.replace(/^\/+/, "")}</span> — from the saved location, carried to the project.
          </p>
        ) : null}
        <Field label="Details" htmlFor="ef-desc" className="sm:col-span-2">
          <Textarea id="ef-desc" value={values.description} onChange={set("description")} />
        </Field>
      </div>
      <FormActions submitLabel="Add enquiry" onCancel={ui.closeForm} busy={f.busy} />
    </form>
  );
}

/* -------------------------------- Customer -------------------------------- */

type ContactRow = { name: string; role: string; phone: string; email: string };

/**
 * Add or edit a customer. Domestic: a person, their site address, phone and
 * email. Commercial: the company, a main contact, business address, phone,
 * email and other contacts. Type can be left unset — Bob never guesses it.
 */
function CustomerForm({ customerId }: { customerId?: string }) {
  const { actions, data } = useStore();
  const ui = useUI();
  const existing = customerId ? data.customers.find((c) => c.id === customerId) : undefined;
  const f = useFormState({
    kind: existing?.kind ?? "",
    name: existing?.name ?? "",
    contactName: existing?.contactName ?? "",
    phone: existing?.phone ?? "",
    email: existing?.email ?? "",
    town: existing?.town ?? "",
    address: existing?.address ?? "",
  });
  const [contacts, setContacts] = React.useState<ContactRow[]>((existing?.contacts ?? []).map((c) => ({ name: c.name, role: c.role ?? "", phone: c.phone ?? "", email: c.email ?? "" })));
  const { values, errors, set } = f;
  const commercial = values.kind === "commercial";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    f.setBusy(true);
    const payload = {
      ...values,
      kind: values.kind || undefined,
      contactName: commercial ? values.contactName : "",
      contacts: commercial ? contacts.filter((c) => c.name.trim()).map((c) => ({ name: c.name.trim(), role: c.role, phone: c.phone, email: c.email })) : existing?.contacts?.length ? [] : undefined,
    };
    const res = existing ? await actions.updateCustomer(existing.id, payload) : await actions.createCustomer(payload);
    f.setBusy(false);
    if (!res.ok) return f.setErrors(res.errors);
    toast(existing ? `${values.name} updated` : `${values.name} added`);
    ui.closeForm();
    if (!existing) ui.openCustomer((res.value as { id: string }).id);
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError errors={errors} />
      <fieldset>
        <legend className="mb-2 text-[14.5px] font-medium text-foreground/85">Type of customer</legend>
        <div className="grid grid-cols-3 gap-2" role="radiogroup">
          {(
            [
              ["domestic", "Domestic"],
              ["commercial", "Commercial"],
              ["", "Not set"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={values.kind === v}
              onClick={() => f.setValues((s) => ({ ...s, kind: v }))}
              className={cn("h-11 rounded-lg text-[15px] font-semibold ring-1 transition-colors", values.kind === v ? "bg-selected text-accent-fg ring-copper-500/50" : "bg-card text-muted-foreground ring-line-strong")}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <Field label={commercial ? "Company name" : "Customer name"} htmlFor="cf-name" error={errors.name}>
        <Input id="cf-name" value={values.name} onChange={set("name")} autoFocus={!existing} aria-invalid={!!errors.name} />
      </Field>
      {commercial ? (
        <Field label="Main contact" htmlFor="cf-contact" error={errors.contactName}>
          <Input id="cf-contact" value={values.contactName} onChange={set("contactName")} placeholder="Who you deal with" />
        </Field>
      ) : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={commercial ? "Telephone" : "Phone"} htmlFor="cf-phone" error={errors.phone}>
          <Input id="cf-phone" type="tel" value={values.phone} onChange={set("phone")} />
        </Field>
        <Field label="Email" htmlFor="cf-email" error={errors.email}>
          <Input id="cf-email" type="email" value={values.email} onChange={set("email")} aria-invalid={!!errors.email} />
        </Field>
        <Field label={commercial ? "Business address" : "Site address"} htmlFor="cf-addr">
          <Input id="cf-addr" value={values.address} onChange={set("address")} />
        </Field>
        <Field label="Town" htmlFor="cf-town">
          <Input id="cf-town" value={values.town} onChange={set("town")} />
        </Field>
      </div>
      {commercial ? (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[14.5px] font-medium text-foreground/85">Other contacts</legend>
          {contacts.map((c, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 rounded-lg bg-surface-2 p-2.5">
              {(["name", "role", "phone", "email"] as const).map((k) => (
                <Input
                  key={k}
                  aria-label={`Contact ${i + 1} ${k}`}
                  placeholder={{ name: "Name", role: "Role", phone: "Phone", email: "Email" }[k]}
                  value={c[k]}
                  onChange={(e) => setContacts((list) => list.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))}
                />
              ))}
              <Button variant="ghost" size="sm" className="col-span-2 justify-self-end" aria-label={`Remove contact ${i + 1}`} onClick={() => setContacts((list) => list.filter((_, j) => j !== i))}>
                <Trash2 /> Remove
              </Button>
            </div>
          ))}
          {contacts.length < 10 ? (
            <Button variant="secondary" size="sm" onClick={() => setContacts((list) => [...list, { name: "", role: "", phone: "", email: "" }])}>
              <Plus /> Add a contact
            </Button>
          ) : null}
        </fieldset>
      ) : null}
      <FormActions submitLabel={existing ? "Save changes" : "Add customer"} onCancel={ui.closeForm} busy={f.busy} />
    </form>
  );
}

/* -------------------------------- Invoice -------------------------------- */

function InvoiceForm({ prefill }: { prefill: Extract<FormPrefill, { form: "invoice" }> }) {
  const { actions, data, org } = useStore();
  const ui = useUI();
  const terms = org.finance.defaultPaymentTermsDays;
  const f = useFormState({
    customerId: prefill.customerId ?? "",
    jobId: prefill.jobId ?? "",
    description: "",
    amount: prefill.amount ? String(prefill.amount) : "",
    amountsAre: org.finance.vatRegistered === false ? "no_vat" : "",
    vatRate: org.finance.vatRate != null ? String(org.finance.vatRate) : "",
    dueDate: terms ? addDaysKey(terms) : "",
  });
  const { values, errors, set } = f;
  const jobs = data.jobs.filter((j) => j.customerId === values.customerId);
  const job = data.jobs.find((j) => j.id === values.jobId);
  React.useEffect(() => {
    if (job && !values.description) f.setValues((s) => ({ ...s, description: `${job.title}, ${job.location}` }));
  }, [values.jobId]); // eslint-disable-line react-hooks/exhaustive-deps
  const amt = parseFloat(values.amount || "0");
  const preview = values.amountsAre && amt > 0 ? computeInvoiceTotals(amt, values.amountsAre as VatTreatment, values.amountsAre === "no_vat" ? 0 : parseFloat(values.vatRate || "0")) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    f.setBusy(true);
    const res = await actions.createInvoiceDraft({
      customerId: values.customerId,
      jobId: values.jobId || undefined,
      description: values.description,
      amount: values.amount,
      amountsAre: values.amountsAre || undefined,
      vatRate: values.amountsAre && values.amountsAre !== "no_vat" && values.vatRate ? values.vatRate : undefined,
      dueDate: values.dueDate,
    });
    f.setBusy(false);
    if (!res.ok) return f.setErrors(res.errors);
    toast(`Draft ${res.value.draftRef} saved — not sent`);
    ui.closeForm();
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError errors={errors} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Customer" htmlFor="if-cust" error={errors.customerId}>
          <NativeSelect id="if-cust" value={values.customerId} onChange={(e) => f.setValues((s) => ({ ...s, customerId: e.target.value, jobId: "" }))}>
            <option value="">Choose…</option>
            {data.customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Project (optional)" htmlFor="if-job">
          <NativeSelect id="if-job" value={values.jobId} onChange={set("jobId")} disabled={!values.customerId}>
            <option value="">No project</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}, {j.location}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Description" htmlFor="if-desc" error={errors.description} className="sm:col-span-2">
          <Input id="if-desc" value={values.description} onChange={set("description")} aria-invalid={!!errors.description} />
        </Field>
        <Field label="Amount (£)" htmlFor="if-amt" error={errors.amount}>
          <Input id="if-amt" inputMode="decimal" value={values.amount} onChange={set("amount")} aria-invalid={!!errors.amount} />
        </Field>
        <Field label="VAT" htmlFor="if-vat" error={errors.amountsAre} hint={org.finance.vatRegistered === null ? "VAT isn't set up in Settings yet — choose for this invoice." : undefined}>
          <NativeSelect id="if-vat" value={values.amountsAre} onChange={set("amountsAre")} aria-invalid={!!errors.amountsAre}>
            <option value="">Choose…</option>
            {org.finance.vatRegistered !== false ? (
              <>
                <option value="exclusive">Amount is before VAT (plus VAT)</option>
                <option value="inclusive">Amount includes VAT</option>
              </>
            ) : null}
            <option value="no_vat">No VAT</option>
          </NativeSelect>
        </Field>
        {values.amountsAre && values.amountsAre !== "no_vat" && org.finance.vatRate == null ? (
          <Field label="VAT rate (%)" htmlFor="if-rate" hint="Standard UK rate is 20%.">
            <Input id="if-rate" inputMode="decimal" value={values.vatRate} onChange={set("vatRate")} />
          </Field>
        ) : null}
        <Field label="Due date" htmlFor="if-due" error={errors.dueDate}>
          <Input id="if-due" type="date" value={values.dueDate} onChange={set("dueDate")} aria-invalid={!!errors.dueDate} />
        </Field>
      </div>
      {preview ? (
        <div className="rounded-xl bg-surface-2 px-3.5 py-2 ring-1 ring-line">
          <MoneyRow label="Net" value={gbp(preview.subtotal)} />
          {preview.vat ? <MoneyRow label={`VAT ${preview.vatRate}%`} value={gbp(preview.vat)} /> : null}
          <MoneyRow label="Total" value={gbp(preview.total)} strong />
        </div>
      ) : null}
      <FormActions submitLabel="Save draft" onCancel={ui.closeForm} busy={f.busy} />
    </form>
  );
}

/* -------------------------------- Expense -------------------------------- */

function ExpenseForm({ prefill }: { prefill: Extract<FormPrefill, { form: "expense" }> }) {
  const { actions, data } = useStore();
  const ui = useUI();
  const f = useFormState({ jobId: prefill.jobId ?? data.jobs[0]?.id ?? "", amount: "", category: "materials", description: "", incurredOn: todayKey() });
  const { values, errors, set } = f;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    f.setBusy(true);
    const res = await actions.addExpense(values);
    f.setBusy(false);
    if (!res.ok) return f.setErrors(res.errors);
    toast(`${gbp(parseFloat(values.amount))} cost added`);
    ui.closeForm();
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError errors={errors} />
      <Field label="Project" htmlFor="xf-job">
        <NativeSelect id="xf-job" value={values.jobId} onChange={set("jobId")}>
          {data.jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.customerName} — {j.title}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Amount (£)" htmlFor="xf-amt" error={errors.amount}>
          <Input id="xf-amt" inputMode="decimal" value={values.amount} onChange={set("amount")} aria-invalid={!!errors.amount} />
        </Field>
        <Field label="Type" htmlFor="xf-cat">
          <NativeSelect id="xf-cat" value={values.category} onChange={set("category")}>
            {(Object.keys(EXPENSE_CATEGORY_LABEL) as ExpenseCategory[]).map((c) => (
              <option key={c} value={c}>
                {EXPENSE_CATEGORY_LABEL[c]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="What for?" htmlFor="xf-desc" error={errors.description} className="col-span-2">
          <Input id="xf-desc" value={values.description} onChange={set("description")} placeholder="e.g. Timber and fixings" aria-invalid={!!errors.description} />
        </Field>
        <Field label="Date" htmlFor="xf-date">
          <Input id="xf-date" type="date" value={values.incurredOn} onChange={set("incurredOn")} />
        </Field>
      </div>
      <FormActions submitLabel="Add cost" onCancel={ui.closeForm} busy={f.busy} />
    </form>
  );
}

/* --------------------------------- Quote --------------------------------- */

function QuoteForm({ prefill }: { prefill: Extract<FormPrefill, { form: "quote" }> }) {
  const { actions, data } = useStore();
  const ui = useUI();
  const enquiry = data.enquiries.find((e) => e.id === prefill.enquiryId);
  const f = useFormState({ description: enquiry?.title ?? "", amount: "", followUpDate: addDaysKey(7) });
  const { values, errors, set } = f;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    f.setBusy(true);
    const res = await actions.createQuote({ customerId: prefill.customerId, enquiryId: prefill.enquiryId, jobId: prefill.jobId, status: "sent", ...values });
    f.setBusy(false);
    if (!res.ok) return f.setErrors(res.errors);
    toast("Quote recorded — Bob will remind you to chase it");
    ui.closeForm();
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError errors={errors} />
      <Field label="What's it for?" htmlFor="qf-desc" error={errors.description}>
        <Input id="qf-desc" value={values.description} onChange={set("description")} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Amount (£)" htmlFor="qf-amt" error={errors.amount}>
          <Input id="qf-amt" inputMode="decimal" value={values.amount} onChange={set("amount")} aria-invalid={!!errors.amount} />
        </Field>
        <Field label="Chase on" htmlFor="qf-fu">
          <Input id="qf-fu" type="date" value={values.followUpDate} onChange={set("followUpDate")} />
        </Field>
      </div>
      <FormActions submitLabel="Record quote" onCancel={ui.closeForm} busy={f.busy} />
    </form>
  );
}
