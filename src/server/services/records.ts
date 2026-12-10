import "server-only";
import { carryEnquiryFiles } from "./files";
import { resolveSite } from "./locations";
import type {
  ActivityEntry, Customer, Enquiry, EnquiryStatus, Expense, Job, JobStatus, Note, Quote, Task,
} from "@/lib/types";
import {
  customerInputSchema, enquiryInputSchema, enquiryPatchSchema, expenseInputSchema, jobInputSchema, jobPatchSchema,
  jobStatusSchema, noteInputSchema, quoteInputSchema, taskInputSchema, toFieldErrors,
} from "@/lib/validation";
import { ENQUIRY_STATUS_LABEL, JOB_STATUS_LABEL, EXPENSE_CATEGORY_LABEL, inferJobKind, nameMatches, normaliseText } from "@/lib/derive";
import { gbp, uid, firstName, formatDateInline } from "@/lib/utils";
import { getDb, scoped, tx } from "@/server/db";
import { denied, fail, ok, type Ctx, type Result } from "@/server/context";
import { can, canSeeInternalNotes } from "@/lib/auth/permissions";

const now = () => new Date().toISOString();

/* --------------------------------- Audit --------------------------------- */

export function audit(ctx: Ctx, action: string, summary: string, entityType?: string, entityId?: string): ActivityEntry {
  const entry: ActivityEntry = {
    id: uid("act"),
    at: now(),
    actor: ctx.userName,
    via: ctx.via,
    action,
    summary,
    entityType,
    entityId,
  };
  scoped(ctx).insert("activity", entry);
  return entry;
}

const makeNote = (ctx: Ctx, text: string): Note => ({ id: uid("note"), text, createdAt: now(), author: ctx.userName });

/* ------------------------------- Customers ------------------------------- */

export function listCustomers(ctx: Ctx): Customer[] {
  return scoped(ctx).list<Customer>("customers", { order: "name" });
}

export function getCustomer(ctx: Ctx, id: string): Customer | undefined {
  return scoped(ctx).get<Customer>("customers", id);
}

export interface CustomerMatch {
  customer: Customer;
  score: number;
  reason: string;
}

/**
 * Find customers by name (first name, surname, "the Smiths"), email, phone or
 * town. Returns scored matches; callers decide whether a match is clear.
 */
export function searchCustomers(ctx: Ctx, query: string): CustomerMatch[] {
  const q = normaliseText(query).replace(/^the /, "");
  if (!q) return [];
  const qDigits = query.replace(/\D/g, "");
  const out: CustomerMatch[] = [];
  for (const c of listCustomers(ctx)) {
    const name = normaliseText(c.name);
    let score = 0;
    let reason = "";
    if (name === q || name === `the ${q}`) [score, reason] = [100, "exact name"];
    else if (nameMatches(c.name, q)) [score, reason] = [q.includes(" ") ? 90 : 70, "name"];
    else if (c.email && c.email.toLowerCase() === query.trim().toLowerCase()) [score, reason] = [100, "email"];
    else if (qDigits.length >= 6 && c.phone && c.phone.replace(/\D/g, "").endsWith(qDigits)) [score, reason] = [95, "phone"];
    if (score) out.push({ customer: c, score, reason });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function createCustomer(ctx: Ctx, input: unknown): Result<Customer> {
  const no = denied(ctx, "customers.write");
  if (no) return no;
  const parsed = customerInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the customer details.", toFieldErrors(parsed.error));
  const customer: Customer = { id: uid("cus"), ...parsed.data, notes: [], createdAt: now() };
  tx(() => {
    scoped(ctx).insert("customers", customer);
    audit(ctx, "customer.created", `Customer added: ${customer.name}`, "customer", customer.id);
  });
  return ok(customer);
}

export function updateCustomer(ctx: Ctx, id: string, input: unknown): Result<Customer> {
  const no = denied(ctx, "customers.write");
  if (no) return no;
  const c = getCustomer(ctx, id);
  if (!c) return fail("not_found", "Customer not found");
  const parsed = customerInputSchema.partial().safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the customer details.", toFieldErrors(parsed.error));
  const updated = tx(() => {
    const u = scoped(ctx).update<Customer>("customers", id, parsed.data)!;
    audit(ctx, "customer.updated", `Updated ${c.name}'s details`, "customer", id);
    return u;
  });
  return ok(updated);
}

export function addCustomerNote(ctx: Ctx, id: string, text: string): Result<Note> {
  const no = denied(ctx, "notes.write");
  if (no) return no;
  const c = getCustomer(ctx, id);
  if (!c) return fail("not_found", "Customer not found");
  const parsed = noteInputSchema.safeParse({ text });
  if (!parsed.success) return fail("invalid", "Write a note first.", toFieldErrors(parsed.error));
  const note = makeNote(ctx, parsed.data.text);
  tx(() => {
    scoped(ctx).update<Customer>("customers", id, { notes: [note, ...c.notes] });
    audit(ctx, "customer.note_added", `Note added to ${c.name}`, "customer", id);
  });
  return ok(note);
}

/* ------------------------------- Enquiries ------------------------------- */

export function listEnquiries(ctx: Ctx): Enquiry[] {
  return scoped(ctx).list<Enquiry>("enquiries", { where: "deleted_at IS NULL", order: "received_at DESC" });
}

export function getEnquiry(ctx: Ctx, id: string) {
  const e = scoped(ctx).get<Enquiry>("enquiries", id);
  return e && !e.deletedAt ? e : undefined;
}

export function createEnquiry(ctx: Ctx, input: unknown, extra: Partial<Enquiry> = {}): Result<Enquiry> {
  const no = denied(ctx, "enquiries.write");
  if (no) return no;
  const parsed = enquiryInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the enquiry details.", toFieldErrors(parsed.error));
  const v = parsed.data;
  if (v.customerId && !getCustomer(ctx, v.customerId)) return fail("not_found", "Customer not found");
  // Optional site: one of the chosen customer's saved locations (or a new one). Never their contact address.
  const raw = (input ?? {}) as { locationId?: unknown; newLocation?: unknown; siteAddress?: unknown };
  let site: { locationId?: string; siteAddress?: string } = {};
  if (v.customerId && (raw.locationId || raw.newLocation)) {
    const r = resolveSite(ctx, v.customerId, { locationId: raw.locationId, newLocation: raw.newLocation });
    if (!r.ok) return r;
    if (r.value) site = { locationId: r.value.locationId, siteAddress: r.value.siteAddress };
  }
  const typedSite = typeof raw.siteAddress === "string" ? raw.siteAddress.trim().slice(0, 300) : "";
  if (typedSite) site.siteAddress = typedSite;
  const at = now();
  const enquiry: Enquiry = {
    id: uid("enq"),
    customerId: v.customerId,
    customerName: v.customerName,
    email: v.email,
    phone: v.phone,
    instagramHandle: v.instagramHandle,
    source: v.source,
    title: v.title,
    description: v.description,
    location: v.location,
    receivedAt: at,
    status: "new",
    priority: v.priority,
    assignedUserId: v.assignedUserId,
    followUpDate: v.followUpDate,
    notes: [],
    messages: v.description
      ? [{ id: uid("msg"), direction: "inbound", at, body: v.description, channel: v.source === "phone" ? "phone" : "manual" }]
      : [],
    suggestedReply: `Hi ${firstName(v.customerName)},\n\nThanks for getting in touch about the ${v.title.toLowerCase()}. Could you send over a few photos and rough measurements? Then we can arrange a time to come and have a look.\n\n${ctx.org.assistant.signOff}`,
    ...(site.siteAddress ? { siteAddress: site.siteAddress } : {}),
    ...(site.locationId ? { locationId: site.locationId } : {}),
    ...extra,
  };
  tx(() => {
    scoped(ctx).insert("enquiries", enquiry);
    audit(ctx, "enquiry.created", `Enquiry logged for ${enquiry.customerName} — ${enquiry.title}, ${enquiry.location}`, "enquiry", enquiry.id);
  });
  return ok(enquiry);
}

export function updateEnquiry(ctx: Ctx, id: string, patch: unknown): Result<Enquiry> {
  const no = denied(ctx, "enquiries.write");
  if (no) return no;
  const e = getEnquiry(ctx, id);
  if (!e) return fail("not_found", "Enquiry not found");
  const parsed = enquiryPatchSchema.safeParse(patch);
  if (!parsed.success) return fail("invalid", "Invalid change", toFieldErrors(parsed.error));
  const p = parsed.data;
  if (p.customerId && !getCustomer(ctx, p.customerId)) return fail("not_found", "Customer not found");
  const clean: Partial<Enquiry> = {};
  for (const [k, v] of Object.entries(p)) (clean as Record<string, unknown>)[k] = v === null ? null : v;
  const parts: string[] = [];
  if ("followUpDate" in p) parts.push(p.followUpDate ? `follow-up set for ${formatDateInline(p.followUpDate)}` : "follow-up cleared");
  if (p.priority) parts.push(`priority ${p.priority}`);
  if ("assignedUserId" in p) parts.push("assignee changed");
  if ("customerId" in p) parts.push("linked customer changed");
  const updated = tx(() => {
    const u = scoped(ctx).update<Enquiry>("enquiries", id, clean)!;
    audit(ctx, "enquiry.updated", `${e.customerName}'s enquiry: ${parts.join(", ") || "updated"}`, "enquiry", id);
    return u;
  });
  return ok(updated);
}

export function setEnquiryStatus(ctx: Ctx, id: string, status: EnquiryStatus): Result<Enquiry> {
  const no = denied(ctx, "enquiries.write");
  if (no) return no;
  const e = getEnquiry(ctx, id);
  if (!e) return fail("not_found", "Enquiry not found");
  if (!(status in ENQUIRY_STATUS_LABEL)) return fail("invalid", "Unknown status");
  if (e.status === status) return ok(e);
  const updated = tx(() => {
    const u = scoped(ctx).update<Enquiry>("enquiries", id, {
      status,
      lastContactAt: status === "replied" ? now() : e.lastContactAt,
    })!;
    audit(ctx, "enquiry.status_changed", `${e.customerName}'s enquiry moved to ${ENQUIRY_STATUS_LABEL[status]}`, "enquiry", id);
    return u;
  });
  return ok(updated);
}

export function addEnquiryNote(ctx: Ctx, id: string, text: string): Result<Note> {
  const no = denied(ctx, "notes.write");
  if (no) return no;
  const e = getEnquiry(ctx, id);
  if (!e) return fail("not_found", "Enquiry not found");
  const parsed = noteInputSchema.safeParse({ text });
  if (!parsed.success) return fail("invalid", "Write a note first.", toFieldErrors(parsed.error));
  const note = makeNote(ctx, parsed.data.text);
  tx(() => {
    scoped(ctx).update<Enquiry>("enquiries", id, { notes: [note, ...e.notes] });
    audit(ctx, "enquiry.note_added", `Note added to ${e.customerName}'s enquiry`, "enquiry", id);
  });
  return ok(note);
}

export function saveDraftReply(ctx: Ctx, id: string, text: string): Result<Enquiry> {
  const no = denied(ctx, "enquiries.write");
  if (no) return no;
  const e = getEnquiry(ctx, id);
  if (!e) return fail("not_found", "Enquiry not found");
  const parsed = noteInputSchema.safeParse({ text });
  if (!parsed.success) return fail("invalid", "The reply is empty.", toFieldErrors(parsed.error));
  const updated = tx(() => {
    const u = scoped(ctx).update<Enquiry>("enquiries", id, { draftReply: parsed.data.text })!;
    audit(ctx, "enquiry.draft_saved", `Draft reply saved for ${e.customerName} (not sent)`, "enquiry", id);
    return u;
  });
  return ok(updated);
}

/** The user confirms they replied outside Bob (e.g. on Instagram or by phone). */
export function markEnquiryReplied(ctx: Ctx, id: string): Result<Enquiry> {
  const no = denied(ctx, "enquiries.write");
  if (no) return no;
  const e = getEnquiry(ctx, id);
  if (!e) return fail("not_found", "Enquiry not found");
  const updated = tx(() => {
    const u = scoped(ctx).update<Enquiry>("enquiries", id, {
      status: e.status === "new" || e.status === "awaiting_reply" ? "replied" : e.status,
      lastContactAt: now(),
    })!;
    audit(ctx, "enquiry.marked_replied", `${e.customerName} marked as replied to`, "enquiry", id);
    return u;
  });
  return ok(updated);
}

/* ---------------------------------- Jobs ---------------------------------- */

export function listJobs(ctx: Ctx): Job[] {
  const customers = new Map(listCustomers(ctx).map((c) => [c.id, c]));
  return scoped(ctx)
    .list<Job>("jobs", { where: "deleted_at IS NULL", order: "created_at DESC" })
    .map((j) => {
      const c = customers.get(j.customerId);
      return { ...j, customerName: c?.name ?? "Unknown customer", customerPhone: c?.phone, customerEmail: c?.email };
    });
}

export function getJob(ctx: Ctx, id: string): Job | undefined {
  const j = scoped(ctx).get<Job>("jobs", id);
  if (!j || j.deletedAt) return undefined;
  const c = getCustomer(ctx, j.customerId);
  return { ...j, customerName: c?.name ?? "Unknown customer", customerPhone: c?.phone, customerEmail: c?.email };
}

export function createJob(ctx: Ctx, input: unknown): Result<Job> {
  const no = denied(ctx, "jobs.write");
  if (no) return no;
  const parsed = jobInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the project details.", toFieldErrors(parsed.error));
  const v = parsed.data;
  // Staff never set money: the job's value and deposit come from an admin (or the accepted quote).
  if (!can(ctx.role, "finance.read")) {
    v.quotedValue = 0;
    v.depositRequired = 0;
    v.depositDueDate = undefined;
  }
  if (v.customerId && !getCustomer(ctx, v.customerId)) return fail("not_found", "Customer not found");
  const fromEnquiry = v.enquiryId ? getEnquiry(ctx, v.enquiryId) : undefined;
  if (v.enquiryId && !fromEnquiry) return fail("not_found", "Enquiry not found");
  const fromQuote = v.quoteId ? scoped(ctx).get<Quote>("quotes", v.quoteId) : undefined;
  if (v.quoteId && !fromQuote) return fail("not_found", "Quote not found");
  // Retrying a conversion returns the job that was already made — never a duplicate.
  const already = (fromEnquiry?.jobId && getJob(ctx, fromEnquiry.jobId)) || (fromQuote?.jobId && getJob(ctx, fromQuote.jobId));
  if (already) return ok(already);

  class SiteAbort extends Error {
    constructor(public result: Result<never>) {
      super("site");
    }
  }
  try {
  return tx(() => {
    let customerId = v.customerId;
    if (!customerId) {
      const created = createCustomer(ctx, {
        name: v.customerName,
        phone: v.customerPhone,
        email: v.customerEmail,
        town: v.location,
      });
      if (!created.ok) throw new Error(created.error);
      customerId = created.value.id;
    }
    // A saved location (or a new one added here) fills the site details, copied onto the project.
    const raw = (input ?? {}) as { locationId?: unknown; newLocation?: unknown };
    const site = resolveSite(ctx, customerId, { ...raw, siteAddress: v.siteAddress, what3words: v.what3words });
    if (!site.ok) throw new SiteAbort(site);
    const job: Job = {
      id: uid("job"),
      customerId,
      customerName: "",
      title: v.title,
      description: v.description,
      location: v.location,
      kind: inferJobKind(`${v.title} ${v.description}`),
      quotedValue: v.quotedValue,
      depositRequired: v.depositRequired,
      status: v.status,
      startDate: v.startDate,
      endDate: v.endDate,
      weekendWork: v.startDate ? v.weekendWork : undefined,
      depositDueDate: v.depositDueDate,
      nextAction: v.nextAction,
      notes: [],
      enquiryId: v.enquiryId ?? fromQuote?.enquiryId,
      createdAt: now(),
      // An explicitly given site address (e.g. carried from a tender) wins; otherwise the location's.
      siteAddress: v.siteAddress || site.value?.siteAddress,
      what3words: v.what3words || site.value?.what3words,
      sharedNotes: v.sharedNotes,
      accessNote: v.accessNote || site.value?.accessNote,
      locationId: site.value?.locationId,
    };
    const { customerName: _n, customerPhone: _p, customerEmail: _e, ...row } = job;
    void _n; void _p; void _e;
    scoped(ctx).insert("jobs", row as Job);
    const enquiryId = v.enquiryId ?? fromQuote?.enquiryId;
    if (enquiryId) scoped(ctx).update<Enquiry>("enquiries", enquiryId, { status: "won", jobId: job.id, customerId });
    if (fromQuote) scoped(ctx).update<Quote>("quotes", fromQuote.id, { status: "accepted", jobId: job.id, respondedAt: fromQuote.respondedAt ?? now() });
    const full = getJob(ctx, job.id)!;
    audit(ctx, "job.created", `Project added: ${full.title} for ${full.customerName}, ${full.location} (${gbp(full.quotedValue)})`, "job", job.id);
    return ok(full);
  });
  } catch (err) {
    if (err instanceof SiteAbort) return err.result;
    throw err;
  }
}

export function updateJob(ctx: Ctx, id: string, patch: unknown): Result<Job> {
  const no = denied(ctx, "jobs.write");
  if (no) return no;
  const j = getJob(ctx, id);
  if (!j) return fail("not_found", "Project not found");
  const parsed = jobPatchSchema.safeParse(patch);
  if (!parsed.success) return fail("invalid", "Check the project details.", toFieldErrors(parsed.error));
  const p = parsed.data as Record<string, unknown>;
  // Staff can't change money on a job, whatever the request says.
  if (!can(ctx.role, "finance.read")) {
    delete p.quotedValue;
    delete p.depositRequired;
    delete p.depositDueDate;
  }
  const quoted = (p.quotedValue as number | undefined) ?? j.quotedValue;
  const deposit = (p.depositRequired as number | undefined) ?? j.depositRequired;
  if (deposit > quoted) return fail("invalid", "Deposit can't be more than the quote", { depositRequired: "Deposit can't be more than the quote" });
  const start = p.startDate === undefined ? j.startDate : (p.startDate as string | null) ?? undefined;
  const end = p.endDate === undefined ? j.endDate : (p.endDate as string | null) ?? undefined;
  if (start && end && end < start) return fail("invalid", "The finish date can't be before the start", { endDate: "The finish date can't be before the start" });
  const updated = tx(() => {
    scoped(ctx).update<Job>("jobs", id, p as Partial<Job>);
    // Editing dates is the correction route (genuine mistakes) — recorded as such, never as an extension.
    const dateChanges = [start !== j.startDate && `start ${j.startDate ?? "not set"} → ${start ?? "not set"}`, end !== j.endDate && `finish ${j.endDate ?? "not set"} → ${end ?? "not set"}`].filter(Boolean);
    const WD = { saturday: "Monday to Saturday", weekend: "every day including weekends" } as Record<string, string>;
    const wd = p.weekendWork === undefined ? j.weekendWork : (p.weekendWork as string | null) ?? undefined;
    if (wd !== j.weekendWork) dateChanges.push(`working days ${WD[j.weekendWork ?? ""] ?? "Monday to Friday"} → ${WD[wd ?? ""] ?? "Monday to Friday"}`);
    // A change to the original contract value is recorded on its own, with what it was before.
    if (p.quotedValue !== undefined && p.quotedValue !== j.quotedValue)
      audit(ctx, "job.value_changed", `Original contract value on ${j.customerName}'s ${j.title.toLowerCase()} ${j.quotedValue > 0 ? `changed from ${gbp(j.quotedValue)} to ${gbp(p.quotedValue as number)}` : `recorded as ${gbp(p.quotedValue as number)} (previously not recorded)`}`, "job", id);
    if (dateChanges.length) audit(ctx, "job.dates_corrected", `Dates corrected on ${j.customerName}'s ${j.title.toLowerCase()}: ${dateChanges.join(", ")}`, "job", id);
    else audit(ctx, "job.updated", `Updated ${j.customerName}'s ${j.title.toLowerCase()}`, "job", id);
    return getJob(ctx, id)!;
  });
  return ok(updated);
}

export function setJobStatus(ctx: Ctx, id: string, status: JobStatus): Result<Job> {
  const no = denied(ctx, "jobs.write");
  if (no) return no;
  const j = getJob(ctx, id);
  if (!j) return fail("not_found", "Project not found");
  if (!jobStatusSchema.safeParse(status).success) return fail("invalid", "Unknown status");
  if (j.status === status) return ok(j);
  const updated = tx(() => {
    // The actual completion date is kept separately from the planned finish (first time it's completed).
    scoped(ctx).update<Job>("jobs", id, status === "completed" && !j.completedOn ? { status, completedOn: new Date().toISOString().slice(0, 10) } : { status });
    audit(ctx, "job.status_changed", `${j.customerName}'s ${j.title.toLowerCase()} moved to ${JOB_STATUS_LABEL[status]}`, "job", id);
    return getJob(ctx, id)!;
  });
  return ok(updated);
}

/**
 * A quoted project (on the Tenders page) decided: won moves the same record to Live Projects
 * (awaiting deposit when a deposit is set, otherwise scheduled); lost sends it to the Lost tab.
 * Idempotent — a project that has already moved on is returned unchanged, nothing is copied.
 */
export function decideQuotedProject(ctx: Ctx, id: string, outcome: "won" | "lost"): Result<Job> {
  // Admins only (quotes.write). Staff keep their usual project status changes via setJobStatus.
  const no = denied(ctx, "jobs.write") ?? denied(ctx, "quotes.write");
  if (no) return no;
  const j = getJob(ctx, id);
  if (!j) return fail("not_found", "Project not found");
  if (outcome !== "won" && outcome !== "lost") return fail("invalid", "Choose won or lost");
  if (j.status !== "quoted") return ok(j);
  const status: JobStatus = outcome === "lost" ? "lost" : j.depositRequired > 0 ? "awaiting_deposit" : "scheduled";
  const updated = tx(() => {
    scoped(ctx).update<Job>("jobs", id, { status });
    audit(
      ctx,
      outcome === "won" ? "job.quote_won" : "job.quote_lost",
      outcome === "won" ? `${j.customerName}'s ${j.title.toLowerCase()} marked as won — moved to Live Projects (${JOB_STATUS_LABEL[status]})` : `${j.customerName}'s ${j.title.toLowerCase()} marked as lost`,
      "job",
      id,
    );
    return getJob(ctx, id)!;
  });
  return ok(updated);
}

/** Internal (office-only) project note. `system`: written by Bob itself, e.g. measurements carried over when a priced enquiry becomes a project. */
export function addJobNote(ctx: Ctx, id: string, text: string, opts: { system?: boolean } = {}): Result<Note> {
  const no = denied(ctx, "notes.write");
  if (no) return no;
  if (!opts.system && !canSeeInternalNotes(ctx.role)) return fail("forbidden", "Internal notes are office-only. Add a project update instead.");
  const j = getJob(ctx, id);
  if (!j) return fail("not_found", "Project not found");
  const parsed = noteInputSchema.safeParse({ text });
  if (!parsed.success) return fail("invalid", "Write a note first.", toFieldErrors(parsed.error));
  const note = makeNote(ctx, parsed.data.text);
  tx(() => {
    scoped(ctx).update<Job>("jobs", id, { notes: [note, ...j.notes] });
    audit(ctx, "job.note_added", `Note added to ${j.customerName}'s ${j.title.toLowerCase()}`, "job", id);
  });
  return ok(note);
}

export function removeJobNote(ctx: Ctx, jobId: string, noteId: string): Result<true> {
  const no = denied(ctx, "notes.write");
  if (no) return no;
  if (!canSeeInternalNotes(ctx.role)) return fail("forbidden", "Internal notes are office-only.");
  const j = getJob(ctx, jobId);
  if (!j) return fail("not_found", "Project not found");
  tx(() => {
    scoped(ctx).update<Job>("jobs", jobId, { notes: j.notes.filter((n) => n.id !== noteId) });
    audit(ctx, "job.note_removed", `Note removed from ${j.customerName}'s ${j.title.toLowerCase()}`, "job", jobId);
  });
  return ok(true);
}

/* ---------------------------------- Tasks ---------------------------------- */

export function listTasks(ctx: Ctx): Task[] {
  return scoped(ctx).list<Task>("tasks", { order: "due_date ASC" });
}

export function createTask(ctx: Ctx, input: unknown): Result<Task> {
  const no = denied(ctx, "tasks.write");
  if (no) return no;
  const parsed = taskInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the reminder.", toFieldErrors(parsed.error));
  const v = parsed.data;
  if (v.customerId && !getCustomer(ctx, v.customerId)) return fail("not_found", "Customer not found");
  if (v.relatedType && v.relatedId) {
    const table = ({ enquiry: "enquiries", job: "jobs", invoice: "invoices", customer: "customers" } as const)[v.relatedType];
    if (!scoped(ctx).get(table, v.relatedId)) return fail("not_found", "Linked record not found");
  }
  const task: Task = { id: uid("task"), ...v, done: false, createdAt: now(), createdBy: ctx.userName };
  tx(() => {
    scoped(ctx).insert("tasks", task);
    audit(ctx, "task.created", `Reminder set: ${task.title} (${formatDateInline(task.dueDate)})`, "task", task.id);
  });
  return ok(task);
}

/** Change a task's title, due date, who it's for or priority. */
export function updateTask(ctx: Ctx, id: string, patch: unknown): Result<Task> {
  const no = denied(ctx, "tasks.write");
  if (no) return no;
  const t = scoped(ctx).get<Task>("tasks", id);
  if (!t) return fail("not_found", "Reminder not found");
  const parsed = taskInputSchema.pick({ title: true, dueDate: true, assignedUserId: true, assignedPersonId: true, priority: true }).partial().safeParse(patch);
  if (!parsed.success) return fail("invalid", "Check the reminder.", toFieldErrors(parsed.error));
  const v = parsed.data as Partial<Task>;
  if (v.assignedPersonId && !scoped(ctx).get("people", v.assignedPersonId)) return fail("not_found", "That person isn't in your team.");
  const updated = tx(() => {
    const u = scoped(ctx).update<Task>("tasks", id, v)!;
    // Its diary slot (if scheduled) shows the task's title.
    if (v.title && v.title !== t.title) getDb().prepare("UPDATE bookings SET title = ? WHERE org_id = ? AND task_id = ?").run(v.title, ctx.orgId, id);
    audit(ctx, "task.updated", `Reminder changed: ${u.title}${v.dueDate ? ` (due ${formatDateInline(v.dueDate)})` : ""}`, "task", id);
    return u;
  });
  return ok(updated);
}

export function setTaskDone(ctx: Ctx, id: string, done: boolean): Result<Task> {
  const no = denied(ctx, "tasks.write");
  if (no) return no;
  const t = scoped(ctx).get<Task>("tasks", id);
  if (!t) return fail("not_found", "Reminder not found");
  const updated = tx(() => {
    const u = scoped(ctx).update<Task>("tasks", id, { done, completedAt: done ? now() : undefined })!;
    if (!done) scoped(ctx).update<Task>("tasks", id, { completedAt: null as unknown as undefined });
    audit(ctx, done ? "task.completed" : "task.reopened", `${done ? "Done" : "Reopened"}: ${t.title}`, "task", id);
    return u;
  });
  return ok({ ...updated, done });
}

export function deleteTask(ctx: Ctx, id: string): Result<Task> {
  const no = denied(ctx, "tasks.write");
  if (no) return no;
  const t = scoped(ctx).get<Task>("tasks", id);
  if (!t) return fail("not_found", "Reminder not found");
  tx(() => {
    scoped(ctx).remove("tasks", id);
    // A deleted task leaves the diary too (removing the slot alone never deletes the task).
    getDb().prepare("DELETE FROM bookings WHERE org_id = ? AND task_id = ?").run(ctx.orgId, id);
    audit(ctx, "task.deleted", `Reminder removed: ${t.title}`, "task", id);
  });
  return ok(t);
}

/* -------------------------------- Expenses -------------------------------- */

export function listExpenses(ctx: Ctx): Expense[] {
  // Money is withheld on the server for anyone without finance access (site team, My work), whatever calls this.
  if (!can(ctx.role, "finance.read")) return [];
  return scoped(ctx).list<Expense>("expenses", { order: "incurred_on DESC" });
}

export function addExpense(ctx: Ctx, input: unknown): Result<Expense> {
  const no = denied(ctx, "expenses.write");
  if (no) return no;
  const parsed = expenseInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the expense.", toFieldErrors(parsed.error));
  const j = getJob(ctx, parsed.data.jobId);
  if (!j) return fail("not_found", "Project not found");
  const expense: Expense = { id: uid("exp"), ...parsed.data, recordedBy: ctx.userName, createdAt: now() };
  tx(() => {
    scoped(ctx).insert("expenses", expense);
    audit(
      ctx,
      "expense.added",
      `${gbp(expense.amount)} ${EXPENSE_CATEGORY_LABEL[expense.category].toLowerCase()} added to ${j.customerName}'s ${j.title.toLowerCase()}`,
      "job",
      j.id,
    );
  });
  return ok(expense);
}

export function removeExpense(ctx: Ctx, id: string): Result<Expense> {
  const no = denied(ctx, "expenses.write");
  if (no) return no;
  const e = scoped(ctx).get<Expense>("expenses", id);
  if (!e) return fail("not_found", "Expense not found");
  tx(() => {
    scoped(ctx).remove("expenses", id);
    audit(ctx, "expense.removed", `${gbp(e.amount)} expense removed (${e.description})`, "job", e.jobId);
  });
  return ok(e);
}

/* --------------------------------- Quotes --------------------------------- */

/**
 * Make sure an enquiry has a customer record: reuse one with the same email,
 * phone or name, otherwise create it from the enquiry's details.
 */
export function ensureCustomerForEnquiry(ctx: Ctx, enquiryId: string): Result<{ customerId: string; created: boolean }> {
  const e = getEnquiry(ctx, enquiryId);
  if (!e) return fail("not_found", "Enquiry not found");
  if (e.customerId && getCustomer(ctx, e.customerId)) return ok({ customerId: e.customerId, created: false });
  const norm = (v?: string) => (v ?? "").replace(/\s+/g, "").toLowerCase();
  const existing = listCustomers(ctx).find(
    (c) => (e.email && norm(c.email) === norm(e.email)) || (e.phone && norm(c.phone) === norm(e.phone)) || norm(c.name) === norm(e.customerName),
  );
  if (existing) {
    scoped(ctx).update<Enquiry>("enquiries", e.id, { customerId: existing.id });
    return ok({ customerId: existing.id, created: false });
  }
  const created = createCustomer(ctx, { name: e.customerName, email: e.email, phone: e.phone, instagramHandle: e.instagramHandle, town: e.location });
  if (!created.ok) return created;
  scoped(ctx).update<Enquiry>("enquiries", e.id, { customerId: created.value.id });
  return ok({ customerId: created.value.id, created: true });
}

export function listQuotes(ctx: Ctx): Quote[] {
  // Money is withheld on the server for anyone without finance access (site team, My work), whatever calls this.
  if (!can(ctx.role, "finance.read")) return [];
  return scoped(ctx).list<Quote>("quotes", { order: "created_at DESC" });
}

export function createQuote(ctx: Ctx, input: unknown): Result<Quote> {
  const no = denied(ctx, "quotes.write");
  if (no) return no;
  const parsed = quoteInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the quote.", toFieldErrors(parsed.error));
  const v = parsed.data;
  const c = getCustomer(ctx, v.customerId);
  if (!c) return fail("not_found", "Customer not found");
  const quote: Quote = { id: uid("quo"), ...v, sentAt: v.status === "sent" ? now() : undefined, createdAt: now() };
  tx(() => {
    scoped(ctx).insert("quotes", quote);
    // A draft isn't with the customer yet, so the enquiry only becomes "quoted" once it's sent.
    if (v.enquiryId && v.status === "sent") scoped(ctx).update<Enquiry>("enquiries", v.enquiryId, { status: "quoted", lastContactAt: now() });
    audit(ctx, "quote.recorded", `Quote ${v.status === "sent" ? "recorded as sent" : "drafted"} for ${c.name}: ${gbp(v.amount)}`, "quote", quote.id);
  });
  return ok(quote);
}

/** Edit a quote's description, amount or follow-up date (not once it's been accepted or declined). */
export function updateQuote(ctx: Ctx, id: string, patch: { description?: unknown; amount?: unknown; followUpDate?: unknown }): Result<Quote> {
  const no = denied(ctx, "quotes.write");
  if (no) return no;
  const q = scoped(ctx).get<Quote>("quotes", id);
  if (!q) return fail("not_found", "Quote not found");
  if (q.status === "accepted" || q.status === "declined") return fail("conflict", `That quote has already been ${q.status}, so it can't be changed.`);
  const parsed = quoteInputSchema.pick({ description: true, amount: true, followUpDate: true }).partial().safeParse(patch);
  if (!parsed.success) return fail("invalid", "Check the quote.", toFieldErrors(parsed.error));
  const updated = tx(() => {
    const u = scoped(ctx).update<Quote>("quotes", id, parsed.data as Partial<Quote>)!;
    audit(ctx, "quote.updated", `Quote changed: ${u.description}${parsed.data.amount !== undefined ? ` (${gbp(u.amount)})` : ""}`, "quote", id);
    return u;
  });
  return ok(updated);
}

export function setQuoteStatus(ctx: Ctx, id: string, status: Quote["status"]): Result<Quote> {
  const no = denied(ctx, "quotes.write");
  if (no) return no;
  const q = scoped(ctx).get<Quote>("quotes", id);
  if (!q) return fail("not_found", "Quote not found");
  const updated = tx(() => {
    const u = scoped(ctx).update<Quote>("quotes", id, {
      status,
      respondedAt: status === "accepted" || status === "declined" ? now() : q.respondedAt,
      sentAt: status === "sent" && !q.sentAt ? now() : q.sentAt,
    })!;
    if (q.enquiryId && status === "sent" && q.status === "draft") scoped(ctx).update<Enquiry>("enquiries", q.enquiryId, { status: "quoted", lastContactAt: now() });
    if (q.enquiryId && (status === "accepted" || status === "declined"))
      scoped(ctx).update<Enquiry>("enquiries", q.enquiryId, { status: status === "accepted" ? "won" : "lost" });
    audit(ctx, "quote.status_changed", `Quote ${status}: ${q.description}`, "quote", id);
    return u;
  });
  return ok(updated);
}

/**
 * Mark an enquiry (or its quote) as won and turn it into a job, carrying the
 * customer, site and price across. Safe to retry: a second call returns the
 * same job instead of creating another.
 */
export function convertToJob(ctx: Ctx, args: { enquiryId?: unknown; quoteId?: unknown; siteAddress?: unknown; startDate?: unknown }): Result<Job & { existed: boolean }> {
  const no = denied(ctx, "jobs.write");
  if (no) return no;
  const quote = typeof args.quoteId === "string" ? scoped(ctx).get<Quote>("quotes", args.quoteId) : undefined;
  if (args.quoteId && !quote) return fail("not_found", "Quote not found");
  const enquiryId = (typeof args.enquiryId === "string" ? args.enquiryId : undefined) ?? quote?.enquiryId;
  const e = enquiryId ? getEnquiry(ctx, enquiryId) : undefined;
  if (enquiryId && !e) return fail("not_found", "Enquiry not found");
  if (!e && !quote) return fail("invalid", "Choose an enquiry or quote to turn into a project.");
  const existingId = e?.jobId ?? quote?.jobId;
  const existing = existingId ? getJob(ctx, existingId) : undefined;
  if (existing) return ok({ ...existing, existed: true });
  let customerId = quote?.customerId;
  if (!customerId && e) {
    const c = ensureCustomerForEnquiry(ctx, e.id);
    if (!c.ok) return c;
    customerId = c.value.customerId;
  }
  const customer = customerId ? getCustomer(ctx, customerId) : undefined;
  const acceptedQuote = quote ?? (e ? listQuotes(ctx).find((q) => q.enquiryId === e.id && q.status !== "declined") : undefined);
  // The tender's own site (or saved location) comes first; the contact address is only the old fallback when no site was recorded.
  const site = typeof args.siteAddress === "string" && args.siteAddress.trim() ? args.siteAddress.trim() : e?.siteAddress?.trim() || (e?.locationId ? undefined : customer?.address ?? e?.location ?? customer?.town);
  const created = createJob(ctx, {
    customerId,
    title: e?.title ?? acceptedQuote?.description ?? "New project",
    description: e?.description ?? acceptedQuote?.description ?? "",
    location: e?.location ?? customer?.town ?? "Not set",
    quotedValue: acceptedQuote?.amount ?? 0,
    // Won work is a live project straight away (so it's under Live Projects and can be resourced).
    status: "scheduled",
    enquiryId: e?.id,
    quoteId: acceptedQuote?.id,
    siteAddress: site,
    // The tender's saved location comes with it (its address was already copied onto the tender).
    locationId: e?.locationId,
    startDate: typeof args.startDate === "string" ? args.startDate : undefined,
    nextAction: "Schedule the work",
  });
  if (!created.ok) return created;
  // Photos and attachments from the enquiry come with it (they keep their enquiry link too).
  if (e) carryEnquiryFiles(ctx, e.id, created.value.id);
  return ok({ ...created.value, existed: false });
}
