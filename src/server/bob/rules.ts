import "server-only";
/**
 * Bob's rule-based conversation engine (demo mode / fallback when no LLM key
 * is configured).
 *
 * It understands common trade-admin requests with deterministic parsing and
 * then works exclusively through Bob's tools and the action engine — exactly
 * like the LLM engine. Every figure comes from the reporting functions; every
 * change goes through requestAction (permissions, validation, approvals).
 */
import type { Customer, ExpenseCategory, JobStatus, PaymentMethod, PaymentType } from "@/lib/types";
import { billingLookup } from "@/server/services/billing";
import type { Card, Chip } from "@/lib/bob/types";
import { can, canSeeInternalNotes } from "@/lib/auth/permissions";
import { ENQUIRY_STATUS_LABEL, JOB_STATUS_LABEL, SOURCE_LABEL, invoiceBalance, isActiveJob, isOpenEnquiry, jobDeposit, needsReply, quoteNeedsFollowUp } from "@/lib/derive";
import { addDaysKey, firstName, formatDateInline, gbp, timeAgo, todayKey } from "@/lib/utils";
import type { Ctx } from "@/server/context";
import * as R from "@/server/services/records";
import * as F from "@/server/services/finance";
import * as Rep from "@/server/services/reports";
import { BRIEFING_REQUEST, morningBriefing } from "./briefing";
import { BATCH_REPLY_ALL, BATCH_REPLY_THEM, callbackIds, outstandingIds, prepareBatch } from "@/server/services/batch-replies";
import { getEmailProvider } from "@/server/integrations/registry";
import { detectInjection } from "@/server/integrations/safety";
import { syncInbox } from "@/server/integrations/inbox";
import { cancelAction } from "./actions";
import { invoiceFollowUp, isInvoiceRequest, runInvoice, startInvoice, type InvoiceFlow, type InvoiceIO, type InvoiceMemory } from "./invoice-chat";
import { requestAction } from "./actions";
import { runReadTool } from "./tools";
import { findTender, lostDates, tenders } from "./tools-tenders";
import { NEEDS_ORDERING, WHO_IS_ON, isLogisticsQuestion, logisticsAnswer, needsOrdering, whoIsOn } from "./schedule-answers";
import { logisticsEnabled } from "@/lib/logistics";
import { friendlyError } from "./friendly";
import { commercialFigures, commercialRows } from "@/server/services/commercial";
import { HANDOVER_REQUEST, OUTSTANDING_ON, jobOutstanding, MERCHANTS_TO_CONTACT, NEEDS_QUOTING, ON_HOLIDAY, PRIORITISE, READY_TO_INVOICE, WHO_IS_AVAILABLE, handoverHelp, merchantsToContact, DOUBLE_BOOKED, doubleBookings, needsQuoting, onHoliday, personPriorities, readyToInvoice, whoIsAvailable } from "./extra-answers";
import { mentionScore, resolveCustomers, resolveEnquiries, resolveJobs } from "./resolve";
import {
  cleanUtterance, detectMethod, findAmounts, isAffirmative, parseDeposit, parseDueDate,
  normaliseSpokenNumbers, parseExpenseCategory, parseLocation, parsePeriod, parseWorkTitle, stripDatePhrases, titleCase,
} from "./nlu";
import {
  depositReminderDraft, enquiryFollowUpDraft, greetingFor, invoiceReminderDraft, listNames, plural, quoteFollowUpDraft, replyDraft, type Draft,
} from "./compose";

/* ---------------------------------- Types ---------------------------------- */

type JobFlow = {
  type: "job";
  text: string;
  customerId?: string;
  customerQuery?: string;
  newCustomerName?: string;
  forceNewCustomer?: boolean;
  title?: string;
  location?: string;
  quotedValue?: number;
  depositRequired?: number;
  startDate?: string;
  status?: JobStatus;
};
type QuoteFlow = { type: "quote"; text: string; customerId?: string; customerQuery?: string; enquiryId?: string };
type ReminderFlow = { type: "reminder"; text: string; title?: string; dueDate?: string; customerId?: string; relatedType?: "enquiry" | "job"; relatedId?: string; resolvedPeople?: boolean };
type ExpenseFlow = { type: "expense"; text: string; jobId?: string; amount?: number; category?: ExpenseCategory; description?: string };
type PaymentFlow = { type: "payment"; text: string; jobId?: string; amount?: number; ptype?: PaymentType; method?: PaymentMethod; useDeposit?: boolean; useBalance?: boolean };
type DraftFlow = { type: "draft"; text: string; enquiryId?: string; customerId?: string; mode: "reply" | "follow_up" };
type LookupFlow = { type: "job_lookup"; text: string; jobId?: string };
type StatusFlow = { type: "job_status"; text: string; jobId?: string; status: JobStatus };
type DepositFlow = { type: "deposit_check"; text: string; jobId?: string };
type MaterialFlow = { type: "material"; text: string; jobId?: string; item: string; quantity: string; unit?: string };

export type Flow = InvoiceFlow | JobFlow | QuoteFlow | ReminderFlow | ExpenseFlow | PaymentFlow | DraftFlow | LookupFlow | StatusFlow | DepositFlow | MaterialFlow;

export interface BobState {
  flow?: Flow;
  choice?: { kind: "customer" | "job" | "enquiry"; options: { id: string; label: string }[]; flow: Flow };
  lastFlow?: Flow;
  lastActionId?: string;
  focus?: { customerId?: string; customerName?: string; jobId?: string; enquiryId?: string; personName?: string; onPage?: { type: "job" | "customer" | "enquiry"; id: string; label: string } };
  /** The invoice being worked on in this conversation (draft id, VAT/terms answers). */
  invoice?: InvoiceMemory;
  /** Which Claude model tier this conversation is on (two-model routing). */
  aiTier?: "fast" | "main";
  /** The last list of enquiries Bob showed, for "reply to all of them". */
  lastList?: { kind: "needs_reply" | "new" | "follow_up" | "open"; label: string; ids: string[] };
}

export interface Reply {
  text: string;
  cards?: Card[];
  chips?: Chip[];
  actionId?: string;
}

export interface TurnOutput {
  replies: Reply[];
  state: BobState;
  changed: boolean;
}

interface Turn {
  ctx: Ctx;
  conversationId: string;
  state: BobState;
  replies: Reply[];
  changed: boolean;
}

const say = (t: Turn, text: string, extra: Omit<Reply, "text"> = {}) => {
  t.replies.push({ text, ...extra });
};

const financeDenied = (t: Turn) => {
  if (can(t.ctx.role, "finance.read")) return false;
  say(t, "Your account doesn't have access to money and invoice information. The owner or office can check that for you.");
  return true;
};

/* ------------------------------ Action helper ------------------------------ */

async function act(t: Turn, tool: string, args: unknown, lead: string, flow?: Flow) {
  const out = await requestAction(t.ctx, tool, args, { conversationId: t.conversationId, origin: "bob" });
  if (out.kind !== "action") {
    say(t, friendlyError(out.message));
    return;
  }
  const v = out.view;
  if (out.duplicate) {
    if (v.status === "pending") say(t, "That's already waiting for your OK — here it is again.", { actionId: v.id });
    else say(t, `I've already done that a few minutes ago, so I haven't done it twice.`, { actionId: v.id });
    return;
  }
  if (out.ranImmediately) {
    if (v.status === "executed") {
      t.changed = true;
      say(t, `${lead ? `${lead} ` : ""}${v.resultMessage ?? "Done."}`, { actionId: v.id });
    } else say(t, `${friendlyError(v.error, "That didn't work")} Nothing was changed.`, { actionId: v.id });
    return;
  }
  t.state.lastActionId = v.id;
  t.state.lastFlow = flow;
  say(t, lead, { actionId: v.id });
}

/** Bridge for the invoice conversation (shared with the Claude tools via the billing service). */
function invoiceIO(t: Turn): InvoiceIO {
  return {
    ctx: t.ctx,
    conversationId: t.conversationId,
    state: t.state as InvoiceIO["state"],
    say: (text, extra) => say(t, text, extra),
    ask: (flow, text, chips) => ask(t, flow, text, chips),
    offerChoice: (options, flow, question, kind = "job") => offerChoice(t, kind, options, flow, question),
    listCustomerJobs: (customerId) =>
      R.listJobs(t.ctx)
        .filter((j) => j.customerId === customerId && j.status !== "lost")
        .map((j) => ({ id: j.id, label: jobLabel(j), active: isActiveJob(j) })),
    markChanged: () => {
      t.changed = true;
    },
  };
}

/* ------------------------------ Choice helper ------------------------------ */

function ask(t: Turn, flow: Flow, text: string, chips: Chip[] = []) {
  t.state.flow = flow;
  say(t, text, { chips });
}

function offerChoice(t: Turn, kind: "customer" | "job" | "enquiry", options: { id: string; label: string }[], flow: Flow, question: string) {
  t.state.choice = { kind, options, flow };
  t.state.flow = undefined;
  say(t, `${question} ${options.map((o, i) => `${i + 1}) ${o.label}`).join("; ")}.`, {
    chips: options.slice(0, 4).map((o) => ({ kind: "send" as const, label: o.label, text: o.label })),
  });
}

const ORDINALS: Record<string, number> = { first: 0, "1": 0, one: 0, second: 1, "2": 1, two: 1, third: 2, "3": 2, three: 2, fourth: 3, "4": 3, four: 3 };

function pickChoice(text: string, options: { id: string; label: string }[]): string | null {
  const t = text.toLowerCase().trim();
  // "the kitchen one" names the job; only "the first one", "one", "number 2" are positions.
  const named = /\bthe\s+(?!first|second|third|fourth|last)[a-z]{3,}\s+one\b/.test(t);
  const ord = named ? null : t.match(/\b(first|second|third|fourth|one|two|three|four|[1-4])\b/);
  if (ord && (t.length < 20 || /\b(the|number|option)\b/.test(t))) {
    const idx = ORDINALS[ord[1]];
    if (options[idx]) return options[idx].id;
  }
  const exact = options.find((o) => o.label.toLowerCase() === t);
  if (exact) return exact.id;
  const scored = options.map((o) => ({ o, s: mentionScore(text, o.label) + overlap(text, o.label) })).filter((x) => x.s > 0);
  scored.sort((a, b) => b.s - a.s);
  if (scored.length && (scored.length === 1 || scored[0].s > scored[1].s)) return scored[0].o.id;
  return null;
}

function overlap(a: string, b: string) {
  const wa = new Set(a.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  return b
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 3 && wa.has(w)).length;
}

const jobLabel = (j: { customerName: string; title: string; location: string }) => `${j.customerName} — ${j.title}, ${j.location}`;

/* ------------------- Customer detail corrections (with another request) ------------------- */

const CORRECTION = /(?:^|,?\s*(?:and|also|then|plus)\s+|^\s*(?:please\s+)?)(?:correct|change|update|fix|amend)\s+(?:(her|his|their|the customer'?s)|([a-z][a-z' -]{1,40}?)'s)\s+(surname|last name|first name|name|email(?: address)?|e-mail|phone(?: number)?|mobile(?: number)?|number|address)\s+to\s+(.+?)(?=\s*(?:,|\band\b\s+(?:prepare|draft|make|sort|put|invoice|send|book|add|create)|$))/i;

/** Apply "surname to McKay" etc. to the customer's current details. */
function correctedFields(c: Customer, field: string, value: string): Partial<Customer> | null {
  const v = value.replace(/[.!?]+$/, "").trim();
  if (!v) return null;
  if (/surname|last name/i.test(field)) {
    const parts = c.name.trim().split(/\s+/);
    if (parts.length < 2) return { name: `${c.name} ${v}` };
    parts[parts.length - 1] = v;
    return { name: parts.join(" ") };
  }
  if (/first name/i.test(field)) {
    const parts = c.name.trim().split(/\s+/);
    parts[0] = v;
    return { name: parts.join(" ") };
  }
  if (/^name$/i.test(field)) return { name: v };
  if (/mail/i.test(field)) return { email: v };
  if (/phone|mobile|number/i.test(field)) return { phone: v };
  if (/address/i.test(field)) return { address: v };
  return null;
}

/**
 * "Prepare the final invoice for Sophie Mackay's Oak Road kitchen, and correct her surname to McKay"
 * (either order). Both changes come back as previews to approve: the invoice draft (amount from
 * Bob's billing, VAT and terms from the company settings) and the customer correction.
 */
async function combinedCorrection(t: Turn, text: string): Promise<boolean> {
  const m = text.match(CORRECTION);
  if (!m) return false;
  const rest = (text.slice(0, m.index) + " " + text.slice((m.index ?? 0) + m[0].length)).replace(/^\s*(?:,|and|then|also)\s*/i, "").replace(/\s*,\s*$/, "").trim();
  const [, pronoun, namedWho, field, value] = m;
  const invoicePart = rest && isInvoiceRequest(rest) ? rest : "";
  if (!invoicePart && rest.split(/\s+/).length > 2) return false; // another kind of second request: let the normal flow handle it
  // Which customer: the job in the invoice request, a named customer, or the one in focus.
  let customer: Customer | undefined;
  let jobId: string | undefined;
  if (invoicePart) {
    const look = billingLookup(t.ctx, invoicePart);
    if (look.candidates.length === 1) {
      jobId = look.candidates[0].jobId;
      customer = R.getCustomer(t.ctx, look.candidates[0].customerId);
    } else if (look.candidates.length > 1) {
      return false; // let the invoice flow ask which job first
    }
  }
  if (!customer && namedWho) {
    const r = resolveCustomers(t.ctx, namedWho);
    if (r.items.length === 1) customer = r.items[0];
    else if (r.items.length > 1) {
      offerChoice(t, "customer", r.items.slice(0, 4).map((c) => ({ id: c.id, label: `${c.name}${c.town ? ` (${c.town})` : ""}` })), { type: "job_lookup", text: namedWho } as Flow, `Which ${namedWho}?`);
      return true;
    }
  }
  if (!customer && pronoun && t.state.focus?.customerId) customer = R.getCustomer(t.ctx, t.state.focus.customerId);
  if (!customer) {
    say(t, "Whose details should I correct?");
    return true;
  }
  const patch = correctedFields(customer, field, value);
  if (!patch) return false;
  t.state.focus = { ...t.state.focus, customerId: customer.id, customerName: customer.name, ...(jobId ? { jobId } : {}) };
  const ready: string[] = [];
  if (invoicePart && jobId) {
    const basis = /\bdeposit\b/i.test(invoicePart) ? "deposit" : "final_balance";
    const inv = await requestAction(t.ctx, "save_invoice_draft", { jobId, basis }, { conversationId: t.conversationId, origin: "bob" });
    if (inv.kind === "action") {
      ready.push("the invoice draft");
      say(t, "", { actionId: inv.view.id });
    } else say(t, friendlyError(inv.message));
  } else if (invoicePart) {
    await startInvoice(invoiceIO(t), invoicePart);
  }
  const upd = await requestAction(t.ctx, "update_customer", { customerId: customer.id, ...patch }, { conversationId: t.conversationId, origin: "bob" });
  if (upd.kind === "action") {
    ready.push(`the name change to ${patch.name ?? Object.values(patch)[0]}`);
    say(t, "", { actionId: upd.view.id });
  } else say(t, friendlyError(upd.message));
  if (ready.length) t.replies.unshift({ text: `I've prepared ${ready.join(" and ")} — check ${ready.length > 1 ? "them" : "it"} and approve. Nothing changes until you do.` });
  return true;
}

/* ================================== Router ================================== */

export async function rulesTurn(ctx: Ctx, raw: string, state: BobState, conversationId: string): Promise<TurnOutput> {
  const t: Turn = { ctx, conversationId, state: { ...state }, replies: [], changed: false };
  // People say "project" and "job" interchangeably; the built-in rules were written for "job".
  const text = cleanUtterance(raw).replace(/\blive projects\b/gi, "active jobs").replace(/\bprojects\b/gi, "jobs").replace(/\bproject\b/gi, "job");
  const lower = text.toLowerCase();

  // 1) Answering a "which one?" question
  if (t.state.choice) {
    const choice = t.state.choice;
    if (isPureNegative(text)) {
      t.state.choice = undefined;
      say(t, "Okay, I've left it. Nothing was changed.");
      return done(t);
    }
    const picked = pickChoice(text, choice.options);
    if (picked) {
      t.state.choice = undefined;
      const flow = { ...choice.flow } as Flow;
      if (choice.kind === "customer") (flow as { customerId?: string }).customerId = picked;
      if (choice.kind === "job") (flow as { jobId?: string }).jobId = picked;
      if (choice.kind === "enquiry") (flow as { enquiryId?: string }).enquiryId = picked;
      await runFlow(t, flow);
      return done(t);
    }
    if (!looksLikeNewCommand(lower)) {
      say(t, `Sorry, which one did you mean? ${choice.options.map((o, i) => `${i + 1}) ${o.label}`).join("; ")}.`, {
        chips: choice.options.slice(0, 4).map((o) => ({ kind: "send" as const, label: o.label, text: o.label })),
      });
      return done(t);
    }
    t.state.choice = undefined;
  }

  // 1a) Two requests in one: "prepare the final invoice for X, and correct her surname to McKay".
  if (await combinedCorrection(t, text)) return done(t);

  // 1b) The invoice in progress: amend, confirm, cancel, switch job, "what's left?", or a fresh request.
  if (await invoiceFollowUp(invoiceIO(t), text)) return done(t);

  // 2) Corrections: "no, I meant Sophie Reid"
  const correction = text.match(/^(?:no[,.!]?\s+)?(?:i meant|i mean|sorry,? i meant|not \w+,?\s+i meant)\s+(.+)$/i);
  if (correction && t.state.lastFlow) {
    if (t.state.lastActionId) {
      try {
        cancelAction(ctx, t.state.lastActionId);
      } catch {
        /* already gone */
      }
    }
    const flow = applyCorrection(t.state.lastFlow, correction[1]);
    say(t, "No problem — I've cancelled that one.");
    await runFlow(t, flow);
    return done(t);
  }

  // 3) Continuing a multi-step request
  if (t.state.flow) {
    if (isPureNegative(text)) {
      t.state.flow = undefined;
      if (t.state.lastActionId) cancelQuietly(ctx, t.state.lastActionId);
      say(t, "Okay, cancelled. Nothing was changed.");
      return done(t);
    }
    if (!looksLikeNewCommand(lower)) {
      const flow = fillFlow(t.state.flow, text);
      t.state.flow = undefined;
      // The request is being revised, so any card it already produced is withdrawn.
      if (t.state.lastActionId) cancelQuietly(ctx, t.state.lastActionId);
      await runFlow(t, flow);
      return done(t);
    }
    t.state.flow = undefined;
  }

  await route(t, text, lower);
  return done(t);
}

function isPureNegative(text: string) {
  return /^(no|nope|nah|cancel|stop|forget it|never ?mind|leave it|no thanks|cancel (it|that))[\s.!]*$/i.test(text.trim());
}

function cancelQuietly(ctx: Ctx, id: string) {
  try {
    cancelAction(ctx, id);
  } catch {
    /* already gone */
  }
}

function done(t: Turn): TurnOutput {
  return { replies: t.replies, state: t.state, changed: t.changed };
}

function looksLikeNewCommand(lower: string): boolean {
  return /^(how many|how much|what|who|which|whats|what's|show|list|remind|add|create|new|invoice|send|draft|reply|record|mark|find|any|has|have|did|check|help)\b/.test(lower);
}

function applyCorrection(flow: Flow, correction: string): Flow {
  const f = { ...flow, text: `${flow.text} ${correction}` } as Flow & Record<string, unknown>;
  delete f.customerId;
  delete f.jobId;
  delete f.enquiryId;
  if (f.type === "job") {
    (f as JobFlow).customerQuery = correction;
    (f as JobFlow).newCustomerName = undefined;
  }
  (f as { text: string }).text = correction;
  return f as Flow;
}

async function route(t: Turn, text: string, lower: string) {
  const { ctx } = t;

  if (/^(thanks|thank you|cheers|ta|nice one|brilliant|great|perfect)\b/.test(lower)) return say(t, "No problem. Shout if you need anything else.");
  if (/^(hi|hello|hey|morning|afternoon|evening|alright)\W*$/.test(lower) || lower === "") return summary(t, true);
  if (/\b(what can you do|help me|how do (i|you) use|what do you do)\b/.test(lower) || lower === "help") return help(t);

  // Tenders (formerly "jobs to price"): to price, waiting to hear back, lost, and won/lost/priced.
  if (/\btenders?\b/.test(lower)) return tenderAnswer(t, lower);

  // Today / priorities (not "what's happening with the kitchen job")
  if (BRIEFING_REQUEST.test(lower)) {
    const b = morningBriefing(t.ctx);
    return say(t, b.text, b.suggestion ? { chips: [{ kind: "send", label: b.suggestion.label, text: b.suggestion.request }] } : undefined);
  }
  if (BATCH_REPLY_ALL.test(lower)) return batchReplies(t, [...outstandingIds(t.ctx), ...callbackIds(t.ctx)], "outstanding");
  // Schedule and order lists (read-only, from Bob's own records).
  // Deliveries and waste collections only exist in workspaces with project logistics switched on.
  if (logisticsEnabled(t.ctx.org) && isLogisticsQuestion(lower)) {
    const a = logisticsAnswer(t.ctx, lower);
    return say(t, a.text, a.chips ? { chips: a.chips } : undefined);
  }
  if (NEEDS_ORDERING.test(lower)) {
    const a = needsOrdering(t.ctx);
    return say(t, a.text, a.chips ? { chips: a.chips } : undefined);
  }
  if (/\bwhere('?s| is| are)\b[^?]*\b(everyone|everybody|the team|the lads|people|the crew)\b/.test(lower)) {
    const a = whoIsOn(t.ctx, lower);
    return say(t, a.text, a.chips ? { chips: a.chips } : undefined);
  }
  const sayA = (a: { text: string; chips?: Chip[] }) => say(t, a.text, a.chips ? { chips: a.chips } : undefined);
  if (OUTSTANDING_ON.test(lower)) {
    const r = resolveJobs(t.ctx, text, { includeClosed: true });
    if (r.jobs.length === 1) {
      t.state.focus = { ...t.state.focus, jobId: r.jobs[0].id, customerId: r.jobs[0].customerId, customerName: r.jobs[0].customerName };
      return sayA(jobOutstanding(t.ctx, r.jobs[0].id));
    }
    if (!r.jobs.length && t.state.focus?.jobId && /\b(it|that|this)\b/.test(lower)) return sayA(jobOutstanding(t.ctx, t.state.focus.jobId));
    return runFlow(t, { type: "job_lookup", text });
  }
  if (DOUBLE_BOOKED.test(lower) && /\b(anyone|anybody|someone|any|who)\b/.test(lower)) return sayA(doubleBookings(t.ctx, lower));
  if (WHO_IS_AVAILABLE.test(lower)) return sayA(whoIsAvailable(t.ctx, lower));
  if (READY_TO_INVOICE.test(lower)) return sayA(readyToInvoice(t.ctx));
  if (MERCHANTS_TO_CONTACT.test(lower)) return sayA(merchantsToContact(t.ctx));
  const prio = lower.match(PRIORITISE);
  if (prio && !["i", "we"].includes(prio[1])) return sayA(personPriorities(t.ctx, prio[1]));
  if (ON_HOLIDAY.test(lower) && !/\b(job|site)\b/.test(lower)) {
    const a = onHoliday(t.ctx, lower);
    return say(t, a.text, a.chips ? { chips: a.chips } : undefined);
  }
  if (NEEDS_QUOTING.test(lower) && !/\b(chase|follow)\b/.test(lower)) {
    const a = needsQuoting(t.ctx);
    return say(t, a.text, a.chips ? { chips: a.chips } : undefined);
  }
  if (HANDOVER_REQUEST.test(lower)) {
    const a = handoverHelp(t.ctx, lower);
    return say(t, a.text, a.chips ? { chips: a.chips } : undefined);
  }
  if (WHO_IS_ON.test(lower)) {
    const a = whoIsOn(t.ctx, lower);
    return say(t, a.text, a.chips ? { chips: a.chips } : undefined);
  }
  if (BATCH_REPLY_THEM.test(lower)) return batchRepliesToList(t);
  if (!/\b(job|kitchen|extension|loft|wardrobes?|decking|staircase|stairs|bathroom|garden room|media wall)\b/.test(lower) && (/\b(what('?s| is| have i got| needs?)( got)? (on|sorting|doing|happening)( today)?|what needs (sorting|doing|my attention)|today'?s (priorities|summary|list)|my day|anything (urgent|i need to)|what should i (do|focus on)|priorities)\b/.test(lower) || /^(today|what'?s on)\??$/.test(lower)))
    return summary(t, false);

  // Analytics & lookups (read-only)
  if (/\bhow many\b.*\benquir/.test(lower) || /\benquir\w*\b.*\b(last|this|past)\b.*\b(month|week|days)\b/.test(lower)) return enquiryStats(t, text);
  if (/\b(any|got any|have i (got|had) any) new (enquir|leads?|messages)/.test(lower) || /\bnew enquiries\b/.test(lower)) return listEnquiries(t, "new");
  if (/\b(who|which) (haven'?t i|have i not|do i need to|still need to) (replied|reply|respond|got back)|\bunanswered\b|\bwaiting (on|for) (a |my )?repl|\b(who|which|what|anyone|anybody)\b.*\bneeds? (a |my )?(reply|replies|response|answer)|\bneeds? (a |my )?repl(y|ies)\b.*\?$/.test(lower)) return listEnquiries(t, "needs_reply");
  if (/^follow[- ]?up on (my )?enquir|\b(which|what) enquir\w*\b.*\b(follow|chas)|\b(who|what) (needs?|do i need to) (follow(ing)?[- ]?up|chas)|\bfollow[- ]?ups?\b.*\b(due|today)\b/.test(lower)) return followUps(t);
  if (/\bwhich quotes?\b.*\b(follow|chase)|\bquotes?\b.*\bneed(s)? (following|chasing)|\bchase\b.*\bquotes\b/.test(lower)) return quotesToChase(t);
  if (
    !/\b(chase|follow|how many|which|need)\b/.test(lower) &&
    (/^(?:(?:can|could) you |please )?(?:(?:draft|make|do|write|create|put together|record|start|price up)\s+)?(?:me\s+)?(?:a |an )?(?:new )?(?:draft )?quote\b(?!s)/.test(lower) ||
      /\b(?:draft|make|write|create|put together|price up)\b.*\bquote\b(?!s)/.test(lower))
  )
    return runFlow(t, { type: "quote", text });
  if (/\bhow many quotes\b|\bhow much (work )?(have i|did i|i've) quoted\b|\bquoted\b.*\b(this|last) (month|week)\b|\bvalue of (my )?quotes\b/.test(lower)) return quoteStatsReply(t, text);
  if (/\bhow many jobs\b.*\b(won|win)\b|\bjobs (have i|did i) won\b|\bhow many (jobs )?(have i|did i) win\b/.test(lower)) return jobsWon(t, text);
  if (/\b(jobs?|work)\b.*\b(booked|starting|lined up|on)\b.*\b(next week|this week|today|tomorrow)\b|\bwhat('?s| is) booked\b/.test(lower)) return jobsBooked(t, text);
  if (/\b(has|did|have)\b.*\bpaid\b.*\bdeposit\b|\bdeposit\b.*\b(paid|in)\b\??$/.test(lower) && !/\bwho\b/.test(lower)) return runFlow(t, { type: "deposit_check", text });
  if (/\bwho('?s| has| hasn'?t| is)?\b.*\b(not|n'?t)\b.*\bpaid\b.*\bdeposit|\bdeposits? (outstanding|owed|due|waiting)|\bwaiting (on|for) deposits?\b/.test(lower)) return depositsOwed(t);
  if (/\boverdue\b.*\binvoice|\binvoices?\b.*\boverdue\b/.test(lower)) return invoicesReply(t, true);
  // Commercial questions — the same figures as Money → Commercial overview.
  if (/\b(costing|cost(?:s|ing)? (?:us|me))\b.*\bmost\b|\bmost expensive jobs?\b|\bbiggest costs?\b|\bwhich jobs? (?:has|have) (?:the )?(?:most|highest) costs?\b/.test(lower)) return commercialReply(t, { sort: "costs" });
  if (/\bmost profitable\b|\bmade (?:us |me )?the most (?:money|profit)\b|\bbest margins?\b|\bhighest (?:gross )?profit\b/.test(lower)) return commercialReply(t, { sort: "profit" });
  {
    const spent = text.match(/\b(?:how much|what)\b.*\b(?:spent|spend|costs?)\b\s+(?:on|for)\s+(?:the\s+)?(.+?)[?.!]*$/i);
    if (spent && !/\b(add|log|record|put)\b/.test(lower)) return commercialReply(t, { query: spent[1], focus: "costs" });
    const overview = text.match(/\bcommercial (?:overview|position|picture|profile|figures)\s+(?:for|of|on)\s+(?:the\s+)?(.+?)[?.!]*$/i) ?? text.match(/\bhow(?:'s| is)\s+(?:the\s+)?(.+?)\s+doing financially\b/i);
    if (overview) return commercialReply(t, { query: overview[1] });
  }
  if (/\b(who('?s| has| hasn'?t| is)? (not |n'?t )?paid( me)?|who owes|how much (money )?(am i|is|are we|are us|is the business|do we have) owed|how much (money )?(do people|are we) owe|what('?s| are) we owed|how much (money )?is outstanding|money (owed|outstanding)|outstanding (invoices|money|payments)|show (me )?(my )?(outstanding )?invoices|unpaid invoices)\b/.test(lower))
    return invoicesReply(t, false);
  if (/\b(check|sync|look at|any new) (my )?(e-?mails?|inbox)\b/.test(lower)) return checkInbox(t);

  // Actions
  if (/\bremind me\b|\bset (a |me a )?reminder\b|\badd (a )?(task|reminder)\b|\bdon'?t let me forget\b/.test(lower)) return runFlow(t, { type: "reminder", text });
  if (isInvoiceRequest(text) || /^invoice\b/.test(lower)) return startInvoice(invoiceIO(t), text);
  if (/\b(add|log|record|put)\b.*£?\d.*\b(materials?|costs?|expenses?|skip|labour|hire|timber|supplies)\b.*\b(to|on|for|against)\b/.test(lower) || /\b(add|log|record)\b.*\b(expense|cost)\b/.test(lower))
    return runFlow(t, { type: "expense", text });
  const mat = parseMaterial(text);
  if (mat) return runFlow(t, { type: "material", text: mat.jobText, item: mat.item, quantity: mat.quantity, unit: mat.unit });
  if (/\b(add|create|new|book in|set up)\b.*\bjob\b|\bnew job\b/.test(lower)) return runFlow(t, { type: "job", text });
  if (/\b(draft|write|send|prepare)\b.*\b(reply|response|answer)\b|\breply to\b/.test(lower)) return runFlow(t, { type: "draft", text, mode: "reply" });
  if (/\b(draft|write|send|prepare)\b.*\b(follow[- ]?up|chaser|reminder email|nudge)\b|\bfollow up with\b|\bchase\b/.test(lower)) return runFlow(t, { type: "draft", text, mode: "follow_up" });
  if (/\b(paid|payment|received|transferred)\b.*(£\s?\d|\bdeposit\b|\bbalance\b|\bin full\b)/.test(lower) && /\b(record|log|has paid|have paid|paid|received)\b/.test(lower)) return runFlow(t, { type: "payment", text });
  const statusMatch = lower.match(/\bmark\b.*\bjob\b.*\bas\b\s+(complete|completed|finished|done|in progress|started|snagging|booked|scheduled|lost)|\bjob\b.*\b(is|has) (finished|complete|completed|started|done)\b/);
  if (statusMatch) {
    const word = statusMatch[1] ?? statusMatch[3];
    const status: JobStatus = /complete|finished|done/.test(word) ? "completed" : /progress|started/.test(word) ? "in_progress" : /snag/.test(word) ? "snagging" : /lost/.test(word) ? "lost" : "scheduled";
    return runFlow(t, { type: "job_status", text, status });
  }

  // Lookups
  if (/\b(what'?s happening|how'?s|how is|how are things|update on|status of|tell me about|show me|where are we|what'?s the latest)\b.*\b(job|kitchen|extension|loft|wardrobes?|decking|staircase|stairs|bathroom|garden room|media wall)\b/.test(lower) || /\b(the )?\w+ job\b\??$/.test(lower))
    return runFlow(t, { type: "job_lookup", text });
  if (/\b(number|phone|email|address|contact details?|details) (for|of)\b|\bwhat'?s \w+'?s (number|phone|email|address)\b|\bfind (customer )?\b|\bwho is\b|\blook up\b/.test(lower)) return customerLookup(t, text);
  if (/\b(jobs?|what am i working on|active jobs|on site)\b/.test(lower) && /\b(what|which|show|list|how many)\b/.test(lower)) return activeJobs(t);
  if (/\btasks?|reminders?\b/.test(lower) && /\b(what|show|list|any|my)\b/.test(lower)) return tasksReply(t);
  if (/\benquir/.test(lower)) return listEnquiries(t, "open");

  // A bare name: "Sophie Lambert?" — try a customer lookup
  if (resolveCustomers(ctx, text).items.length && text.split(/\s+/).length <= 4) return customerLookup(t, text);

  say(
    t,
    "I'm not sure how to help with that yet. I can check enquiries, projects and money, set reminders, add projects and costs, draft replies and prepare invoices.",
    { chips: defaultChips(ctx) },
  );
}

function defaultChips(ctx: Ctx): Chip[] {
  const chips: Chip[] = [
    { kind: "send", label: "What needs sorting today?", text: "What needs sorting today?" },
    { kind: "send", label: "Enquiries in the last month", text: "How many enquiries have I had in the last month?" },
  ];
  if (can(ctx.role, "finance.read")) chips.push({ kind: "send", label: "Who hasn't paid?", text: "Who's not paid me?" });
  chips.push({ kind: "send", label: "Who needs a reply?", text: "Who haven't I replied to?" });
  return chips;
}

/* ============================== Read replies ============================== */

function summary(t: Turn, greetingOnly: boolean) {
  const r = runReadTool(t.ctx, "get_todays_summary", {});
  const s = r.data as Rep.TodaySummary;
  const name = /^(owner|office|site team)$/i.test(t.ctx.userName) ? "" : ` ${firstName(t.ctx.userName)}`;
  const hello = `${greetingFor()}${name}.`;
  const parts: string[] = [];
  const replies = s.priorities.filter((p) => p.kind === "reply");
  const follow = s.priorities.filter((p) => p.kind === "followup" || p.kind === "quote");
  const deposits = s.priorities.filter((p) => p.kind === "deposit");
  const invoices = s.priorities.filter((p) => p.kind === "invoice");
  if (replies.length) parts.push(`${plural(replies.length, "enquiry", "enquiries")} waiting for a reply`);
  if (follow.length) parts.push(`${plural(follow.length, "follow-up")} due`);
  if (s.financeVisible && invoices.length) parts.push(`${plural(invoices.length, "overdue invoice")}`);
  if (s.financeVisible && deposits.length) parts.push(`${plural(deposits.length, "deposit")} overdue or due soon`);
  if (s.tasksDue.length) parts.push(`${plural(s.tasksDue.length, "reminder")} due`);
  if (!parts.length) {
    say(t, `${hello} Nothing urgent on the list today — you're up to date.${s.onSite.length ? ` You've got ${plural(s.onSite.length, "job")} on the go.` : ""}`, { chips: defaultChips(t.ctx) });
    return;
  }
  const top = s.priorities[0];
  let text = `${hello} ${greetingOnly ? "Here's what needs sorting:" : "Today you've got"} ${listNames(parts, 5)}.`;
  if (top) text += ` I'd start with: ${top.title.charAt(0).toLowerCase() + top.title.slice(1)} (${top.detail}).`;
  if (s.onSite.length) text += ` ${plural(s.onSite.length, "job")} on site.`;
  say(t, text, {
    cards: r.cards,
    chips: [
      ...(replies.length ? [{ kind: "send" as const, label: "Who needs a reply?", text: "Who haven't I replied to?" }] : []),
      ...(s.financeVisible ? [{ kind: "send" as const, label: "Who hasn't paid?", text: "Who's not paid me?" }] : []),
      { kind: "link", label: "Open tasks", href: "/tasks" },
    ],
  });
}

function help(t: Turn) {
  say(t, "Talk to me like you would someone in the office. For example:", {
    chips: [
      { kind: "send", label: "What needs sorting today?", text: "What needs sorting today?" },
      { kind: "send", label: "Remind me to call Dave tomorrow", text: "Remind me to call Dave tomorrow" },
      { kind: "send", label: "How many enquiries last month?", text: "How many enquiries have I had in the last month?" },
      { kind: "send", label: "Draft a follow-up to James", text: "Draft a follow-up to James" },
    ],
  });
}

function enquiryStats(t: Turn, text: string) {
  const spec = parsePeriod(text) ?? { kind: "last_days" as const, days: 30 };
  const r = runReadTool(t.ctx, "get_enquiry_statistics", { period: spec });
  const s = r.data as Rep.EnquiryStats & { period: string };
  if (s.total === 0) {
    say(t, `You've had no enquiries recorded in ${s.period}. ${s.coverage}`, { cards: r.cards });
    return;
  }
  const via: Record<string, string> = { email: "came by email", website: "through your website", instagram: "on Instagram", phone: "by phone", manual: "were added manually" };
  const channels = s.bySource.map((b) => `${b.count} ${via[b.source] ?? `via ${b.label}`}`);
  const action = s.needsAction ? ` ${s.needsAction === 1 ? "One still needs" : `${s.needsAction} still need`} a reply or follow-up.` : " They've all been dealt with.";
  say(t, `You've had ${plural(s.total, "enquiry", "enquiries")} over ${s.period}. ${capital(listNames(channels, 6))}.${action}${s.won ? ` ${s.won} turned into work.` : ""}`, {
    cards: r.cards,
    chips: s.needsAction ? [{ kind: "send", label: "Who needs a reply?", text: "Who haven't I replied to?" }] : [],
  });
}

const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function listEnquiries(t: Turn, filter: "new" | "needs_reply" | "open") {
  const r = runReadTool(t.ctx, "list_enquiries", { filter });
  const list = r.data as { id: string; customerName: string; title: string; location: string; source: string; receivedAt: string; status: string }[];
  if (!list.length) {
    say(t, filter === "new" ? "No new enquiries right now." : filter === "needs_reply" ? "You're all caught up — nobody's waiting on a reply." : "There are no open enquiries.");
    return;
  }
  const first = list[0];
  const lead =
    filter === "new"
      ? `You've got ${plural(list.length, "new enquiry", "new enquiries")}. The latest is ${first.customerName} — ${first.title.toLowerCase()} in ${first.location}, ${timeAgo(first.receivedAt)}.`
      : filter === "needs_reply"
        ? `${plural(list.length, "person is", "people are")} waiting for a reply: ${listNames(list.map((e) => e.customerName), 4)}.`
        : `${plural(list.length, "open enquiry", "open enquiries")}.`;
  t.state.focus = { ...t.state.focus, enquiryId: first.id };
  t.state.lastList = {
    kind: filter,
    label: filter === "new" ? plural(list.length, "new enquiry", "new enquiries") : filter === "needs_reply" ? `the ${plural(list.length, "enquiry", "enquiries")} waiting for a reply` : plural(list.length, "open enquiry", "open enquiries"),
    ids: list.map((e) => e.id),
  };
  const chips: Chip[] = [{ kind: "send", label: `Draft a reply to ${firstName(first.customerName)}`, text: `Draft a reply to ${first.customerName}` }];
  if (filter !== "open" && list.length > 1) chips.unshift({ kind: "send", label: `Draft all ${list.length} replies`, text: "Reply to all of them" });
  say(t, lead, { cards: r.cards, chips });
}

/**
 * "Reply to all outstanding enquiries": draft one reply each, then hand over
 * to the review screen. Nothing is sent from the conversation — only the
 * Send button on the review screen authorises sending.
 */
function batchReplies(t: Turn, ids: string[], what: "outstanding" | "list") {
  if (!can(t.ctx.role, "enquiries.write")) return say(t, "Your account can't reply to enquiries. The owner or office can do that.");
  if (!ids.length) return say(t, "You're all caught up — nobody's waiting on a reply.");
  const r = prepareBatch(t.ctx, ids);
  if (!r.ok) return say(t, r.error);
  const { items, alreadyReplied, mode, callbacks } = r.value;
  const callbackNote = callbacks.length
    ? `${listNames(callbacks.map((c) => firstName(c.customerName)), 3)} asked for a call back, so ${callbacks.length === 1 ? "that one isn't" : "those aren't"} in the batch — ${callbacks.length === 1 ? "it's" : "they're"} on Today as a call.`
    : "";
  if (!items.length)
    return say(
      t,
      [alreadyReplied.length ? `${listNames(alreadyReplied.map((a) => firstName(a.customerName)), 3)} ${alreadyReplied.length === 1 ? "has" : "have"} already had a reply, so there's nothing left to draft.` : "There are no written replies to draft.", callbackNote].filter(Boolean).join(" "),
    );
  const flagged = items.filter((i) => i.flags.length);
  const manual = items.filter((i) => !i.sendable);
  const parts = [
    `I've drafted ${plural(items.length, "reply", "replies")}${what === "outstanding" ? ", one for each enquiry waiting on you" : ""}.`,
    flagged.length
      ? `${plural(flagged.length, "needs", "need")} a decision first — ${listNames(flagged.map((i) => `${firstName(i.customerName)} (${[...new Set(i.flags.map((f) => (f.kind === "commitment" ? "a promise" : f.kind)))].join(" and ")})`), 4)}.`
      : "",
    alreadyReplied.length ? `${listNames(alreadyReplied.map((a) => firstName(a.customerName)), 3)} already had a reply, so I left ${alreadyReplied.length === 1 ? "them" : "those"} out.` : "",
    manual.length && mode !== "copy" ? `${plural(manual.length, "is", "are")} Instagram or a text message, so you'll copy ${manual.length === 1 ? "that one" : "those"} across yourself.` : "",
    callbackNote,
    "Nothing is sent until you approve each one and tap Send.",
  ].filter(Boolean);
  t.state.lastList = { kind: "needs_reply", label: `the ${plural(items.length, "enquiry", "enquiries")} waiting for a written reply`, ids: items.map((i) => i.enquiryId) };
  say(t, parts.join(" "), {
    chips: [{ kind: "link", label: `Review ${plural(items.length, "draft", "drafts")}`, href: `/replies?ids=${items.map((i) => i.enquiryId).join(",")}` }],
  });
}

/** "Reply to all of them" — the list in context, or ask which list. */
function batchRepliesToList(t: Turn) {
  const last = t.state.lastList;
  const outstanding = outstandingIds(t.ctx);
  if (last && (last.kind === "needs_reply" || last.kind === "new")) return batchReplies(t, last.ids, "list");
  const offer: Chip[] = outstanding.length
    ? [{ kind: "send", label: `The ${outstanding.length} waiting for a written reply`, text: "Reply to all outstanding enquiries" }]
    : [];
  if (last) {
    return say(t, `Just checking — do you mean ${last.label}, or the ${plural(outstanding.length, "enquiry", "enquiries")} still waiting for a first reply? I can batch-draft first replies; follow-ups I'll do one at a time.`, {
      chips: [...offer, { kind: "send", label: "Not now", text: "No" }],
    });
  }
  if (!outstanding.length) return say(t, "You're all caught up — nobody's waiting on a reply.");
  say(t, `Which ones do you mean? I can draft replies to the ${plural(outstanding.length, "enquiry", "enquiries")} waiting for a reply.`, { chips: offer });
}

/** Enquiries with a follow-up due and quotes waiting on an answer — from the same list as Today. */
function followUps(t: Turn) {
  const r = runReadTool(t.ctx, "get_todays_summary", {});
  const s = r.data as Rep.TodaySummary;
  const due = s.priorities.filter((p) => p.kind === "followup" || p.kind === "quote") as Extract<Rep.TodaySummary["priorities"][number], { kind: "followup" | "quote" }>[];
  if (!due.length) {
    say(t, "Nothing needs following up today. Nobody's waiting on a chase and no quotes are due a nudge.");
    return;
  }
  const names = due.map((p) => p.who);
  const ids = due.map((p) => p.enquiryId).filter(Boolean) as string[];
  const first = due[0];
  t.state.lastList = { kind: "follow_up", label: `the ${plural(due.length, "follow-up", "follow-ups")}`, ids };
  say(t, `${plural(due.length, "enquiry needs", "enquiries need")} following up: ${listNames(names, 4)}.`, {
    cards: ids.length ? [{ type: "enquiries", ids }] : undefined,
    chips: [{ kind: "send", label: `Draft a follow-up to ${firstName(first.who)}`, text: `Draft a follow-up to ${first.who}` }],
  });
}

function quotesToChase(t: Turn) {
  if (financeDenied(t)) return;
  const s = Rep.quoteStats(t.ctx, { kind: "this_month" });
  if (!s.needFollowUp.length) {
    say(t, `No quotes need chasing right now. ${s.awaiting ? `${plural(s.awaiting, "quote is", "quotes are")} still awaiting a reply, but none are due a follow-up yet.` : ""}`.trim());
    return;
  }
  const items = s.needFollowUp.map((q) => `${q.customerName} (${q.description.toLowerCase()}, ${gbp(q.amount)}, sent ${q.sentAt ? timeAgo(q.sentAt) : "a while ago"})`);
  const ids = s.needFollowUp.map((q) => q.enquiryId).filter(Boolean) as string[];
  say(t, `${plural(s.needFollowUp.length, "quote needs", "quotes need")} following up: ${listNames(items, 4)}.`, {
    cards: ids.length ? [{ type: "enquiries", ids }] : undefined,
    chips: [{ kind: "send", label: `Draft a follow-up to ${firstName(s.needFollowUp[0].customerName)}`, text: `Draft a follow-up to ${s.needFollowUp[0].customerName}` }],
  });
}

function quoteStatsReply(t: Turn, text: string) {
  if (financeDenied(t)) return;
  const spec = parsePeriod(text) ?? { kind: "this_month" as const };
  const r = runReadTool(t.ctx, "get_quote_statistics", { period: spec });
  const s = r.data as Rep.QuoteStats & { period: string };
  const value = /how much/i.test(text);
  const lead = value
    ? `You've quoted ${gbp(s.sentValue)} of work over ${s.period}, across ${plural(s.sentCount, "quote")}.`
    : `You've sent ${plural(s.sentCount, "quote")} over ${s.period}, worth ${gbp(s.sentValue)}.`;
  say(t, `${lead} ${s.accepted ? `${s.accepted} accepted (${gbp(s.acceptedValue)}).` : "None accepted yet."}${s.needFollowUp.length ? ` ${plural(s.needFollowUp.length, "quote needs", "quotes need")} chasing.` : ""}`, {
    cards: r.cards,
    chips: s.needFollowUp.length ? [{ kind: "send", label: "Which quotes need chasing?", text: "Which quotes need following up?" }] : [],
  });
}

function jobsWon(t: Turn, text: string) {
  const spec = parsePeriod(text) ?? { kind: "last_days" as const, days: 30 };
  const r = runReadTool(t.ctx, "get_job_statistics", { period: spec });
  const s = r.data as Rep.JobStats & { period: string };
  const value = can(t.ctx.role, "finance.read") && s.won ? `, worth ${gbp(s.wonValue)}` : "";
  say(t, `You've won ${plural(s.won, "job")} over ${s.period}${value}. You've got ${plural(s.active, "active project")} in total.`, { cards: r.cards });
}

function jobsBooked(t: Turn, text: string) {
  const spec = parsePeriod(text) ?? { kind: "next_week" as const };
  const r = runReadTool(t.ctx, "get_job_statistics", { period: spec });
  const s = r.data as Rep.JobStats & { period: string };
  if (!s.booked.length) {
    say(t, `Nothing is booked to start ${s.period}.${s.active ? ` You've got ${plural(s.active, "active project")} carrying on.` : ""}`);
    return;
  }
  say(t, `${plural(s.booked.length, "project starts", "projects start")} ${s.period}: ${listNames(s.booked.map((b) => `${b.customerName}'s ${b.title.toLowerCase()} in ${b.location} (${formatDateInline(b.startDate)})`), 4)}.`, { cards: r.cards });
}

function depositsOwed(t: Turn) {
  if (financeDenied(t)) return;
  const m = Rep.moneyOwed(t.ctx);
  if (!m.depositsAwaited.length) {
    say(t, "Everyone's paid their deposit. Nothing outstanding.");
    return;
  }
  const overdue = m.depositsAwaited.filter((d) => d.overdue);
  const items = m.depositsAwaited.map((d) => `${d.customerName} (${gbp(d.amount)}${d.dueDate ? `, ${d.overdue ? "was due" : "due"} ${formatDateInline(d.dueDate)}` : ""})`);
  say(t, `${plural(m.depositsAwaited.length, "deposit is", "deposits are")} still to come in, ${gbp(m.depositsTotal)} in total: ${listNames(items, 4)}.${overdue.length ? ` ${overdue.length === 1 ? "One is" : `${overdue.length} are`} overdue.` : ""} (${sourceNote(m)})`, {
    cards: [{ type: "jobs", ids: m.depositsAwaited.map((d) => d.jobId), show: "deposit" }],
    chips: [{ kind: "send", label: `Draft a follow-up to ${firstName(m.depositsAwaited[0].customerName)}`, text: `Draft a follow-up to ${m.depositsAwaited[0].customerName}` }],
  });
}

function sourceNote(m: Rep.MoneyOwed) {
  return `From ${m.source}${m.lastUpdated ? `, last updated ${timeAgo(m.lastUpdated)}` : ""}`;
}

function invoicesReply(t: Turn, overdueOnly: boolean) {
  if (financeDenied(t)) return;
  const m = Rep.moneyOwed(t.ctx);
  const list = overdueOnly ? m.invoicesOutstanding.filter((i) => i.overdue) : m.invoicesOutstanding;
  const cards: Card[] = list.length ? [{ type: "invoices", ids: list.map((i) => i.id) }] : [];
  if (overdueOnly) {
    if (!list.length) say(t, `No invoices are overdue. (${sourceNote(m)})`);
    else say(t, `${plural(list.length, "invoice is", "invoices are")} overdue, ${gbp(m.overdueTotal)} in total: ${listNames(list.map((i) => `${i.customerName} (${gbp(i.balance)}, due ${formatDateInline(i.dueDate!)})`))}. (${sourceNote(m)})`, { cards });
    return;
  }
  const bits: string[] = [];
  if (list.length) bits.push(`${gbp(m.invoicedTotal)} on ${plural(list.length, "unpaid invoice")}${m.overdueCount ? ` (${gbp(m.overdueTotal)} overdue)` : ""}`);
  if (m.depositsAwaited.length) bits.push(`${gbp(m.depositsTotal)} in deposits not yet paid`);
  if (!bits.length) {
    say(t, `Nobody owes you anything on record right now. (${sourceNote(m)})${m.draftsCount ? ` You've got ${plural(m.draftsCount, "draft invoice")} not sent yet.` : ""}`);
    return;
  }
  const who = [...new Set([...list.map((i) => i.customerName), ...m.depositsAwaited.map((d) => d.customerName)])];
  say(t, `You're owed ${listNames(bits)}. That's from ${listNames(who, 4)}. (${sourceNote(m)})${m.draftsCount ? ` ${plural(m.draftsCount, "draft invoice hasn't", "draft invoices haven't")} been sent yet, so ${m.draftsCount === 1 ? "isn't" : "aren't"} counted.` : ""}`, {
    cards: [...cards, ...(m.depositsAwaited.length ? [{ type: "jobs" as const, ids: m.depositsAwaited.map((d) => d.jobId), show: "deposit" as const }] : [])],
  });
}

/** Commercial answers in the agreed wording, from the same rows and maths as Money. */
function commercialReply(t: Turn, o: { sort?: "costs" | "profit"; query?: string; focus?: "costs" }) {
  if (financeDenied(t)) return;
  let rows = commercialRows(t.ctx);
  if (o.query) {
    const q = o.query.replace(/\b(job|jobs|the)\b/gi, " ").replace(/\s+/g, " ").trim();
    const ids = new Set(resolveJobs(t.ctx, q, { includeClosed: true }).jobs.map((j) => j.id));
    rows = rows.filter((r) => ids.has(r.job.id));
    if (!rows.length) return say(t, `I couldn't find a project matching "${q}" in Money.`);
    if (rows.length > 1 && o.focus !== "costs") {
      return say(t, `A few projects match: ${listNames(rows.slice(0, 4).map((r) => `${r.job.title} (${r.job.customerName})`))}. Which one?`, { cards: [{ type: "jobs", ids: rows.slice(0, 4).map((r) => r.job.id) }] });
    }
  }
  const costsLine = (r: (typeof rows)[number]) => {
    const f = commercialFigures(r);
    const missing = f.recorded_costs.missing_types.length ? ` (no ${f.recorded_costs.missing_types.join(" or ")} costs recorded)` : "";
    return `${gbp(r.fin.costs.total)}${missing}`;
  };
  const pos = (r: (typeof rows)[number]) => {
    const p = commercialFigures(r).position;
    if (p.amount === null) return p.label;
    return `${p.label}: ${gbp(p.amount)}${p.margin !== null && p.margin !== undefined ? ` (${p.margin}% gross margin)` : ""}${"note" in p && p.note ? ` — ${p.note}` : ""}`;
  };
  const value = (r: (typeof rows)[number]) => {
    const f = commercialFigures(r);
    return `Original contract value ${typeof f.original_contract_value === "number" ? gbp(f.original_contract_value) : "Not recorded"}, approved extras ${gbp(f.approved_extras)}, total contract value ${typeof f.total_contract_value === "number" ? gbp(f.total_contract_value) : "not confirmed"}${r.fin.position.vat === "inc_vat" ? " (inc VAT)" : ""}`;
  };
  if (o.sort === "costs") {
    const top = rows.filter((r) => r.fin.costs.total > 0).sort((a, b) => b.fin.costs.total - a.fin.costs.total).slice(0, 5);
    if (!top.length) return say(t, "No costs are recorded on any project yet, so I can't say which is costing most.");
    return say(t, `By recorded costs: ${top.map((r, i) => `${i + 1}) ${r.job.title} (${r.job.customerName}) — ${costsLine(r)}`).join("; ")}. Same figures as Money → Commercial overview.`, { cards: [{ type: "jobs", ids: top.map((r) => r.job.id) }] });
  }
  if (o.sort === "profit") {
    const done = rows.filter((r) => r.job.status === "completed" && r.fin.profit !== null).sort((a, b) => (b.fin.profit ?? 0) - (a.fin.profit ?? 0)).slice(0, 5);
    if (!done.length) return say(t, "No completed project has costs recorded yet, so there's no gross profit to compare. Missing costs are never counted as zero.");
    return say(t, `Completed projects by gross profit: ${done.map((r, i) => `${i + 1}) ${r.job.title} (${r.job.customerName}) — ${pos(r)}`).join("; ")}. Live projects aren't included — they don't have a profit until they're finished.`, { cards: [{ type: "jobs", ids: done.map((r) => r.job.id) }] });
  }
  if (o.focus === "costs") {
    const total = rows.reduce((s, r) => s + r.fin.costs.total, 0);
    if (rows.length === 1) return say(t, `Recorded costs on ${rows[0].job.title} (${rows[0].job.customerName}): ${costsLine(rows[0])}.`, { cards: [{ type: "job_detail", jobId: rows[0].job.id }] });
    return say(t, `Recorded costs on ${plural(rows.length, "matching project")}: ${gbp(total)} — ${listNames(rows.map((r) => `${r.job.title} ${costsLine(r)}`))}.`, { cards: [{ type: "jobs", ids: rows.map((r) => r.job.id) }] });
  }
  const r = rows[0];
  if (!r) return say(t, "Which project? Tell me the customer, street or type of work.");
  const f = commercialFigures(r);
  say(t, `${r.job.title} (${r.job.customerName}, ${f.status}). ${value(r)}. Recorded costs ${costsLine(r)}. Amount invoiced ${gbp(f.amount_invoiced)}, payments received ${gbp(f.payments_received)}, remaining contract balance ${typeof f.remaining_contract_balance === "number" ? gbp(f.remaining_contract_balance) : "can't be calculated without the original contract value"}${r.owed ? `, ${gbp(r.owed)} outstanding on sent invoices` : ""}. ${pos(r)}.`, {
    cards: [{ type: "job_detail", jobId: r.job.id }],
  });
}

function activeJobs(t: Turn) {
  const jobs = R.listJobs(t.ctx).filter(isActiveJob);
  if (!jobs.length) return say(t, "You haven't got any active projects at the moment.");
  const onSite = jobs.filter((j) => j.status === "in_progress" || j.status === "snagging");
  say(t, `${plural(jobs.length, "active project")}${onSite.length ? `, ${onSite.length} on site now: ${listNames(onSite.map((j) => `${j.customerName} (${j.location})`))}` : ""}.`, {
    cards: [{ type: "jobs", ids: jobs.map((j) => j.id), show: "progress" }],
  });
}

function tasksReply(t: Turn) {
  const r = runReadTool(t.ctx, "list_tasks", { due: "all_open" });
  const list = r.data as { id: string; title: string; dueDate: string }[];
  if (!list.length) return say(t, "You haven't got any reminders set.", { chips: [{ kind: "send", label: "Set a reminder", text: "Remind me to " }] });
  const due = list.filter((x) => x.dueDate <= todayKey());
  say(t, `${plural(list.length, "reminder")} set${due.length ? `, ${due.length} due today or overdue` : ""}.`, { cards: r.cards });
}

function customerLookup(t: Turn, text: string) {
  const query = text.replace(/\b(number|phone|email|address|contact details?|details|for|of|find|customer|who is|look up|what'?s|the)\b/gi, " ").trim();
  const m = resolveCustomers(t.ctx, query || text);
  if (!m.items.length) return say(t, `I couldn't find a customer matching "${(query || text).trim()}".`);
  if (m.items.length > 1) return say(t, `I found ${m.items.length}: ${listNames(m.items.map((c) => `${c.name}${c.town ? ` (${c.town})` : ""}`), 5)}. Which one?`, { cards: [{ type: "customers", ids: m.items.map((c) => c.id) }] });
  const c = m.items[0];
  const jobs = R.listJobs(t.ctx).filter((j) => j.customerId === c.id);
  const bits = [c.phone && `phone ${c.phone}`, c.email && `email ${c.email}`, c.address && `address ${c.address}`].filter(Boolean);
  t.state.focus = { customerId: c.id };
  say(t, `${c.name}${c.town ? ` in ${c.town}` : ""}: ${bits.length ? listNames(bits as string[], 3) : "no contact details recorded"}.${jobs.length ? ` ${plural(jobs.length, "job")} on record: ${listNames(jobs.map((j) => `${j.title} (${JOB_STATUS_LABEL[j.status].toLowerCase()})`))}.` : ""}`, {
    cards: [{ type: "customers", ids: [c.id] }],
    chips: [{ kind: "open", label: "Open customer", record: "customer", id: c.id }],
  });
}

async function checkInbox(t: Turn) {
  const provider = getEmailProvider(t.ctx);
  if (!provider) return say(t, "Email isn't connected yet, so I can't check your inbox. The owner can connect Gmail or Outlook in Settings.");
  const r = await syncInbox(t.ctx);
  if (!r.ok) return say(t, `I couldn't check the inbox: ${r.error}`);
  if (r.value.created.length) t.changed = true;
  const flagged = r.value.flagged;
  say(
    t,
    `${provider.simulated ? "Checked the demo inbox. " : ""}${r.value.created.length ? `${plural(r.value.created.length, "new enquiry", "new enquiries")} added: ${listNames(r.value.created.map((e) => e.customerName))}.` : "No new enquiries."}${r.value.skipped ? ` Skipped ${plural(r.value.skipped, "message")} that didn't look like enquiries.` : ""}${r.value.duplicates ? ` ${plural(r.value.duplicates, "message was", "messages were")} already imported.` : ""}`,
    {
      cards: [
        ...(r.value.created.length ? [{ type: "enquiries" as const, ids: r.value.created.map((e) => e.id) }] : []),
        ...flagged.map((f) => ({ type: "warning" as const, text: `${f.customerName}'s message contains text aimed at an assistant (${f.reasons.join("; ")}). I've treated it as plain text and ignored those instructions.` })),
      ],
    },
  );
}

/* ================================== Flows ================================== */

async function runFlow(t: Turn, flow: Flow): Promise<void> {
  switch (flow.type) {
    case "reminder":
      return reminderFlow(t, flow);
    case "job":
      return jobFlow(t, flow);
    case "quote":
      return quoteFlow(t, flow);
    case "invoice":
      return runInvoice(invoiceIO(t), flow);
    case "expense":
      return expenseFlow(t, flow);
    case "payment":
      return paymentFlow(t, flow);
    case "draft":
      return draftFlow(t, flow);
    case "job_lookup":
      return jobLookupFlow(t, flow);
    case "job_status":
      return jobStatusFlow(t, flow);
    case "deposit_check":
      return depositCheckFlow(t, flow);
    case "material":
      return materialFlow(t, flow);
  }
}

/** Fill a waiting flow with the user's answer. */
function fillFlow(flow: Flow, text: string): Flow {
  switch (flow.type) {
    case "invoice":
      // Invoice answers are handled by invoiceFollowUp before this point.
      return { ...flow, text: `${flow.text} ${text}` };
    case "job": {
      const f = { ...flow };
      const amounts = findAmounts(text);
      const dep = parseDeposit(text);
      if (dep !== null) f.depositRequired = dep;
      if (f.quotedValue === undefined) {
        const price = amounts.find((a) => a !== dep) ?? (/^\s*\d[\d,]*\s*$/.test(text) ? parseFloat(text.replace(/,/g, "")) : undefined);
        if (price) f.quotedValue = price;
      }
      if (!f.location) f.location = parseLocation(text) ?? (text.trim().split(/\s+/).length <= 3 && !amounts.length ? titleCase(text.replace(/[^A-Za-z\s-]/g, "")) : undefined);
      if (!f.title) f.title = parseWorkTitle(text) ?? undefined;
      if (/\bnew customer\b|\bdifferent\b/i.test(text)) {
        f.forceNewCustomer = true;
        f.customerId = undefined;
        const n = text.match(/\b(?:called|named)\s+([A-Za-z][A-Za-z'-]+(?:\s+[A-Za-z][A-Za-z'-]+)?)/i);
        if (n) f.newCustomerName = titleCase(n[1]);
      } else if (f.forceNewCustomer && !f.newCustomerName && text.trim().split(/\s+/).length <= 3 && !amounts.length) {
        f.newCustomerName = titleCase(text.replace(/[^A-Za-z\s'-]/g, ""));
      }
      const start = text.match(/\bstart(?:ing|s)?\b(.*)$/i);
      if (start) f.startDate = parseDueDate(start[1])?.date ?? f.startDate;
      f.text = `${flow.text} ${text}`;
      return f;
    }
    case "quote": {
      const f = { ...flow, text: `${flow.text}, ${text}` };
      if (!f.customerId && text.trim().split(/\s+/).length <= 4 && !/\d/.test(text)) f.customerQuery = text.replace(/[^A-Za-z\s'&-]/g, "").trim();
      return f;
    }
    case "reminder": {
      const due = parseDueDate(text);
      return { ...flow, dueDate: due?.date ?? flow.dueDate, title: flow.title ?? (stripDatePhrases(text) || undefined) };
    }
    case "expense": {
      const f = { ...flow, text: `${flow.text} ${text}` };
      if (f.amount === undefined) f.amount = findAmounts(text)[0] ?? (/^\s*\d[\d,.]*\s*$/.test(text) ? parseFloat(text.replace(/,/g, "")) : undefined);
      return f;
    }
    case "payment": {
      const f = { ...flow, text: `${flow.text} ${text}` };
      if (f.amount === undefined) f.amount = findAmounts(text)[0];
      return f;
    }
    default:
      return { ...flow, text: `${flow.text} ${text}` } as Flow;
  }
}

/* -------------------------------- Reminder -------------------------------- */

async function reminderFlow(t: Turn, f: ReminderFlow) {
  const ctx = t.ctx;
  if (!f.title) {
    const m = f.text.match(/(?:remind me|reminder|task|forget)\s*(?:to|that|about)?\s+(.+)/i);
    const raw = m ? m[1] : "";
    f.title = stripDatePhrases(raw).replace(/^(to|that|about)\s+/i, "").trim() || undefined;
  }
  if (!f.dueDate) f.dueDate = parseDueDate(f.text)?.date;
  if (!f.title || f.title.length < 3) return ask(t, f, "What should I remind you about?");

  if (!f.resolvedPeople && !f.customerId) {
    const people = resolveCustomers(ctx, f.title);
    if (people.items.length > 1) {
      return offerChoice(t, "customer", people.items.map((c) => ({ id: c.id, label: `${c.name}${c.town ? ` (${c.town})` : ""}` })), { ...f, resolvedPeople: true }, `Which ${firstName(people.items[0].name)}?`);
    }
    if (people.items.length === 1) f.customerId = people.items[0].id;
    f.resolvedPeople = true;
  }
  if (!f.dueDate) return ask(t, f, `When should I remind you to ${lowerFirst(f.title)}?`, [
    { kind: "send", label: "Today", text: "today" },
    { kind: "send", label: "Tomorrow", text: "tomorrow" },
    { kind: "send", label: "Next week", text: "next week" },
  ]);

  let title = capital(f.title);
  if (f.customerId) {
    const c = R.getCustomer(ctx, f.customerId)!;
    // Use the full name ("call Dave" → "Call Dave Collins") so the reminder is unambiguous.
    const first = firstName(c.name);
    if (!new RegExp(c.name, "i").test(title) && new RegExp(`\\b${first}\\b`, "i").test(title)) title = title.replace(new RegExp(`\\b${first}\\b`, "i"), c.name);
    const enquiry = R.listEnquiries(ctx).find((e) => e.customerId === c.id && isOpenEnquiry(e));
    const job = R.listJobs(ctx).find((j) => j.customerId === c.id && isActiveJob(j));
    if (enquiry) [f.relatedType, f.relatedId] = ["enquiry", enquiry.id];
    else if (job) [f.relatedType, f.relatedId] = ["job", job.id];
  }
  const c = f.customerId ? R.getCustomer(ctx, f.customerId) : undefined;
  await act(t, "create_follow_up", { title, dueDate: f.dueDate, customerId: f.customerId, relatedType: f.relatedType, relatedId: f.relatedId }, c?.phone ? `(${c.name}: ${c.phone})` : "");
}

const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

/* ---------------------------------- Job ---------------------------------- */

/* -------------------------------- Quote (voice-to-quote) -------------------------------- */

const OPEN_FOR_QUOTE = new Set(["new", "awaiting_reply", "replied", "site_visit", "quote_required"]);

/**
 * "Quote for a kitchen, four metres, shaker style, island, about twelve grand"
 * → a draft quote to check. The price must come from the user; Bob never guesses it.
 */
async function quoteFlow(t: Turn, f: QuoteFlow) {
  const ctx = t.ctx;
  const raw = normaliseSpokenNumbers(f.text);

  // Who is it for? An explicit name, the answer to "who's it for?", or the enquiry being discussed.
  if (!f.customerId) {
    const named =
      f.customerQuery ??
      raw.match(/\bquote\s+(?:for|to)\s+(?!a\b|an\b|the\b|my\b)([A-Z][A-Za-z'-]+(?:\s+(?:and|&)\s+[A-Z][A-Za-z'-]+)?(?:\s+[A-Z][A-Za-z'-]+)?)/)?.[1] ??
      raw.match(/\bfor\s+(?!a\b|an\b|the\b|about\b|around\b)([A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+)?)(?:'s)?\b/)?.[1];
    if (named) {
      const name = named.replace(/'s$/, "").trim();
      const matches = resolveCustomers(ctx, name);
      if (matches.items.length > 1)
        return offerChoice(t, "customer", matches.items.map((c) => ({ id: c.id, label: `${c.name}${c.town ? ` (${c.town})` : ""}` })), { ...f, customerQuery: undefined }, `Which ${firstName(matches.items[0].name)} is the quote for?`);
      if (matches.items.length === 1) f.customerId = matches.items[0].id;
      else {
        // Not a saved customer yet? They may have just enquired.
        const enq = resolveEnquiries(ctx, name).enquiries.filter((e) => OPEN_FOR_QUOTE.has(e.status));
        if (enq.length > 1)
          return offerChoice(t, "enquiry", enq.map((e) => ({ id: e.id, label: `${e.customerName} — ${e.title}` })), { ...f, customerQuery: undefined }, `Which enquiry is the quote for?`);
        if (enq.length === 1) {
          f.enquiryId = enq[0].id;
          f.customerId = enq[0].customerId;
        } else {
          f.customerQuery = undefined;
          return ask(t, f, `I can't find ${titleCase(name)} in your customers or enquiries. Who's the quote for?`);
        }
      }
    } else if (t.state.focus?.enquiryId) {
      const e = R.getEnquiry(ctx, t.state.focus.enquiryId);
      if (e) {
        f.enquiryId = e.id;
        f.customerId = e.customerId;
      }
    } else if (t.state.focus?.customerId) f.customerId = t.state.focus.customerId;
  }
  if (f.enquiryId && !f.customerId) f.customerId = R.getEnquiry(ctx, f.enquiryId)?.customerId;
  if (!f.customerId && !f.enquiryId) {
    const open = R.listEnquiries(ctx).filter((e) => OPEN_FOR_QUOTE.has(e.status)).slice(0, 3);
    t.state.flow = f;
    return say(t, "Who's the quote for?", { chips: open.map((e) => ({ kind: "send" as const, label: e.customerName, text: e.customerName })) });
  }

  // Link it to their open enquiry about the same work, if there is one.
  const title = parseWorkTitle(raw);
  if (!f.enquiryId && f.customerId) {
    const theirs = R.listEnquiries(ctx).filter((e) => e.customerId === f.customerId && OPEN_FOR_QUOTE.has(e.status));
    const kw = title?.toLowerCase().split(/\s+/)[0];
    const match = (kw && theirs.find((e) => e.title.toLowerCase().includes(kw))) || (theirs.length === 1 ? theirs[0] : undefined);
    if (match) f.enquiryId = match.id;
  }
  const enquiry = f.enquiryId ? R.getEnquiry(ctx, f.enquiryId) : undefined;
  const customer = { name: (f.customerId ? R.getCustomer(ctx, f.customerId)?.name : undefined) ?? enquiry?.customerName ?? "them" };

  // The price: £/k/grand amounts, or a bare figure of £100+.
  const amount = findAmounts(raw)[0] ?? (() => {
    const m = raw.match(/\b(\d{3,7}(?:\.\d{1,2})?)\b(?!\s*(?:mm|cm|m\b|metres?|meters?|sq))/i);
    return m ? parseFloat(m[1]) : undefined;
  })();
  const approximate = /\b(about|around|roughly|approx\w*|ish|ballpark)\b/i.test(raw);

  // What's included: the comma-separated bits that aren't the price or the customer.
  const workTitle = title ?? enquiry?.title;
  const firstWord = workTitle?.toLowerCase().split(/\s+/)[0];
  const details = raw
    .replace(/^.*?\bquote\b\s*(?:for|to)?\s*(?:an?\s+|the\s+)?/i, "")
    .split(/,|;|\bwith\b|\bplus\b/i)
    .map((p) =>
      p
        .replace(/\b(?:about|around|roughly|approx\w*|ish|ballpark|at|for)\b/gi, " ")
        .replace(/£\s?[\d,.]+\s*(?:k|grand)?|\b[\d,.]+\s*(?:k|grand|pounds|quid)\b|\b\d{3,7}(?:\.\d{1,2})?\b(?!\s*(?:mm|cm|m\b|metres?|meters?))/gi, " ")
        .replace(new RegExp(`\\b${customer.name.split(/\s+/)[0]}(?:'s)?\\b`, "gi"), " ")
        .replace(/\b(\d+(?:\.\d+)?)\s*(?:metres?|meters?)\b/gi, "$1 m")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((p) => p.length > 1 && !/^(and|a|an|the)$/i.test(p) && (!firstWord || p.toLowerCase() !== firstWord))
    .map((p) => p.replace(/^(and|a|an)\s+/i, ""));
  const extras = details.filter((d) => !workTitle || !workTitle.toLowerCase().includes(d.toLowerCase()));

  if (!workTitle && !extras.length) return ask(t, f, `What's the work for ${firstName(customer.name)} — kitchen, loft, decking…?`);
  if (amount === undefined) return ask(t, f, `What's your price for ${firstName(customer.name)}'s ${(workTitle ?? "job").toLowerCase()}? I won't guess it.`);

  const description = `${workTitle ?? "Work"}${extras.length ? `: ${extras.join(", ")}` : ""}`.slice(0, 200);
  await act(
    t,
    "create_quote",
    { customerId: f.customerId, enquiryId: f.enquiryId, description, amount, approximate },
    `Here's a draft quote for ${customer.name}${enquiry ? ` (their ${enquiry.title.toLowerCase()} enquiry)` : ""} — check it and I'll save it.`,
    f,
  );
}

async function jobFlow(t: Turn, f: JobFlow) {
  const ctx = t.ctx;
  const text = f.text;
  if (f.forceNewCustomer && !f.newCustomerName) return ask(t, f, "Okay, a new customer. Who is it — what's their full name?");
  if (!f.customerId && !f.newCustomerName) {
    const m = (f.customerQuery ?? text).match(/\b(?:job|work)\s+for\s+((?:the\s+)?[A-Za-z][A-Za-z'-]*(?:\s+(?:and|&)\s+[A-Za-z][A-Za-z'-]*)?(?:\s+[A-Z][A-Za-z'-]*)?)/i) ??
      (f.customerQuery ? [f.customerQuery, f.customerQuery] : null);
    const name = m?.[1]?.replace(/\s+(in|at|for|on|quote|starting)\b.*$/i, "").trim();
    if (name && !/^(a|an|someone|them|him|her|me)$/i.test(name)) {
      const matches = f.forceNewCustomer ? { items: [], score: 0 } : resolveCustomers(ctx, name);
      if (matches.items.length > 1)
        return offerChoice(t, "customer", [...matches.items.map((c) => ({ id: c.id, label: `${c.name}${c.town ? ` (${c.town})` : ""}` }))], { ...f, customerQuery: undefined }, `Which ${firstName(matches.items[0].name)} is it for?`);
      if (matches.items.length === 1) f.customerId = matches.items[0].id;
      else f.newCustomerName = titleCase(name);
    }
  }
  if (!f.title) f.title = parseWorkTitle(text) ?? undefined;
  if (!f.location) f.location = parseLocation(text) ?? undefined;
  const dep = parseDeposit(text);
  if (dep !== null && f.depositRequired === undefined) f.depositRequired = dep;
  if (f.quotedValue === undefined) f.quotedValue = findAmounts(text).find((a) => a !== f.depositRequired);
  if (!f.startDate) {
    const s = text.match(/\bstart(?:ing|s)?\b(.*)$/i);
    if (s) f.startDate = parseDueDate(s[1])?.date;
  }
  if (/\bquot(e|ed|ing)\b/i.test(text) && !/\bfor £/i.test(text) && !f.status) f.status = "quoted";

  if (!f.customerId && !f.newCustomerName) return ask(t, f, "Who's the project for?");
  if (!f.title) return ask(t, f, "What's the project — kitchen, extension, loft…?");
  if (!f.location) return ask(t, f, "Where is it?");
  if (f.quotedValue === undefined) return ask(t, f, `What's the price for the ${f.title.toLowerCase()}? I won't guess it.`);

  const customer = f.customerId ? R.getCustomer(ctx, f.customerId) : undefined;
  const chips: Chip[] = [];
  let lead = "Here's the project — check it and I'll add it.";
  if (customer && mentionScore(text, customer.name) === 1) {
    lead = `I've matched that to ${customer.name}${customer.town ? ` from ${customer.town}` : ""}, your existing customer. Check it and I'll add it.`;
    chips.push({ kind: "send", label: `It's a different ${firstName(customer.name)}`, text: `No, it's a new customer` });
  }
  await act(
    t,
    "create_job",
    {
      customerId: f.customerId,
      newCustomerName: f.customerId ? undefined : f.newCustomerName,
      title: f.title,
      location: f.location,
      quotedValue: f.quotedValue,
      depositRequired: f.depositRequired,
      status: f.status,
      startDate: f.startDate,
    },
    lead,
    f,
  );
  if (chips.length) {
    const last = t.replies[t.replies.length - 1];
    last.chips = chips;
    // "No, it's a new customer" re-runs this flow as a new customer.
    t.state.flow = { ...f, customerId: undefined, forceNewCustomer: false };
    t.state.lastFlow = f;
  }
}

/* -------------------------------- Expense -------------------------------- */

async function expenseFlow(t: Turn, f: ExpenseFlow) {
  const ctx = t.ctx;
  if (f.amount === undefined) f.amount = findAmounts(f.text)[0];
  if (!f.category) f.category = parseExpenseCategory(f.text);
  if (!f.description) {
    const m = f.text.match(/£?\s?[\d,.]+k?\s*(?:of|for|on|worth of)?\s+(.+?)\s+(?:to|on|for|against)\s+(?:the\s+)?/i);
    f.description = m ? capital(m[1].replace(/\b(the|some)\b/gi, "").trim()) : capital(f.category === "other" ? "Project cost" : f.category.replace("_", " "));
  }
  if (!f.jobId) {
    const target = f.text.replace(/^.*?\b(?:to|on|for|against)\s+(?:the\s+)?/i, "");
    const r = resolveJobs(ctx, target);
    if (r.jobs.length > 1) return offerChoice(t, "job", r.jobs.slice(0, 4).map((j) => ({ id: j.id, label: jobLabel(j) })), f, `There's more than one ${r.town ?? "matching"} project. Which one?`);
    if (r.jobs.length === 1) f.jobId = r.jobs[0].id;
    else return ask(t, f, "Which project should I add that to?");
  }
  if (!f.amount) return ask(t, f, "How much was it?");
  await act(t, "add_job_expense", { jobId: f.jobId, amount: f.amount, category: f.category, description: f.description, incurredOn: todayKey() }, "Check this and I'll add it to the project costs.", f);
}

/* -------------------------------- Payment -------------------------------- */

async function paymentFlow(t: Turn, f: PaymentFlow) {
  const ctx = t.ctx;
  if (!can(ctx.role, "payments.record")) return say(t, "Your account doesn't have permission to record payments.");
  if (!f.jobId) {
    const r = resolveJobs(ctx, f.text);
    if (r.jobs.length > 1) return offerChoice(t, "job", r.jobs.slice(0, 4).map((j) => ({ id: j.id, label: jobLabel(j) })), f, "Which project is the payment for?");
    if (!r.jobs.length) return ask(t, f, "Which customer or project is the payment for?");
    f.jobId = r.jobs[0].id;
  }
  const job = R.getJob(ctx, f.jobId)!;
  const fin = F.jobMoney(ctx, job);
  const lower = f.text.toLowerCase();
  if (f.amount === undefined) f.amount = findAmounts(f.text)[0];
  if (!f.ptype) f.ptype = /\bdeposit\b/.test(lower) ? "deposit" : /\b(final|balance|in full|rest)\b/.test(lower) ? "final" : "stage";
  if (f.amount === undefined && f.ptype === "deposit" && fin.depositOutstanding > 0) f.amount = fin.depositOutstanding;
  if (f.amount === undefined && f.ptype === "final" && fin.balance !== null && fin.balance > 0) f.amount = fin.balance;
  if (f.amount === undefined) return ask(t, f, `How much did ${job.customerName} pay?`);
  const method = f.method ?? detectMethod(f.text) ?? "bank_transfer";
  const receivedAt = /\byesterday\b/.test(lower) ? addDaysKey(-1) : todayKey();
  await act(t, "record_payment", { jobId: job.id, amount: f.amount, type: f.ptype, method, receivedAt }, `Just to check before I record it${detectMethod(f.text) ? "" : " (I've put bank transfer — change it on the project if not)"}:`, f);
}

/* --------------------------------- Drafts --------------------------------- */

async function draftFlow(t: Turn, f: DraftFlow) {
  const ctx = t.ctx;
  const org = ctx.org;
  let draft: Draft | null = null;
  let enquiryId: string | undefined = f.enquiryId;
  let jobId: string | undefined;
  let customerId: string | undefined = f.customerId;
  let about = "";
  const cards: Card[] = [];

  if (!enquiryId && !customerId) {
    // Prefer an enquiry match ("the customer who emailed about decking"), then a customer.
    const er = resolveEnquiries(ctx, f.text, { openOnly: true });
    const people = resolveCustomers(ctx, f.text);
    if (er.enquiries.length === 1 && (f.mode === "reply" || !people.items.length)) enquiryId = er.enquiries[0].id;
    else if (er.enquiries.length > 1 && f.mode === "reply")
      return offerChoice(t, "enquiry", er.enquiries.slice(0, 4).map((e) => ({ id: e.id, label: `${e.customerName} — ${e.title} (${SOURCE_LABEL[e.source]})` })), f, "Which enquiry?");
    else if (people.items.length > 1) return offerChoice(t, "customer", people.items.map((c) => ({ id: c.id, label: `${c.name}${c.town ? ` (${c.town})` : ""}` })), f, `Which ${firstName(people.items[0].name)}?`);
    else if (people.items.length === 1) customerId = people.items[0].id;
    else if (f.mode === "reply" && t.state.focus?.enquiryId && /\b(them|that|this|it)\b/i.test(f.text)) enquiryId = t.state.focus.enquiryId;
    else return say(t, "I couldn't work out who that's for. Tell me the customer's name, or which enquiry (e.g. \"the decking email\").");
  }

  if (enquiryId) {
    const e = R.getEnquiry(ctx, enquiryId);
    if (!e) return say(t, "I couldn't find that enquiry.");
    draft = f.mode === "reply" || needsReply(e) ? replyDraft(org, e) : enquiryFollowUpDraft(org, e);
    customerId = e.customerId;
    about = `${e.customerName} about the ${e.title.toLowerCase()}`;
    const inbound = e.messages.filter((m) => m.direction === "inbound").map((m) => m.body).join("\n");
    const inj = detectInjection(inbound);
    if (inj.suspicious) cards.push({ type: "warning", text: `${firstName(e.customerName)}'s message contains text aimed at an assistant (${inj.reasons.join("; ")}). I've ignored it — I only follow your instructions.` });
    t.state.focus = { ...t.state.focus, enquiryId: e.id };
  } else if (customerId) {
    const c = R.getCustomer(ctx, customerId)!;
    const finance = can(ctx.role, "finance.read");
    const quote = R.listQuotes(ctx).find((q) => q.customerId === c.id && quoteNeedsFollowUp(q)) ?? R.listQuotes(ctx).find((q) => q.customerId === c.id && q.status === "sent");
    const jobs = R.listJobs(ctx).filter((j) => j.customerId === c.id && isActiveJob(j));
    const depositJob = finance ? jobs.find((j) => jobDeposit(j, F.listPayments(ctx)).depositOutstanding > 0) : undefined;
    const overdue = finance ? F.listInvoices(ctx).find((i) => i.customerId === c.id && i.status === "sent" && invoiceBalance(i) > 0 && i.dueDate && i.dueDate < todayKey()) : undefined;
    const openEnquiry = R.listEnquiries(ctx).find((e) => e.customerId === c.id && isOpenEnquiry(e));
    if (overdue) {
      draft = invoiceReminderDraft(org, c, overdue, invoiceBalance(overdue));
      jobId = overdue.jobId;
      about = `${c.name} about overdue invoice ${overdue.number ?? overdue.draftRef}`;
    } else if (depositJob) {
      const amt = jobDeposit(depositJob, F.listPayments(ctx)).depositOutstanding;
      draft = depositReminderDraft(org, c, depositJob, amt);
      jobId = depositJob.id;
      about = `${c.name} about the ${gbp(amt)} deposit for the ${depositJob.title.toLowerCase()}`;
    } else if (quote) {
      draft = quoteFollowUpDraft(org, c, quote);
      enquiryId = quote.enquiryId;
      about = `${c.name} about their ${quote.description.toLowerCase()} quote`;
    } else if (openEnquiry) {
      draft = enquiryFollowUpDraft(org, openEnquiry);
      enquiryId = openEnquiry.id;
      about = `${c.name} about the ${openEnquiry.title.toLowerCase()}`;
    } else {
      return say(t, `I can't see anything open with ${c.name} to follow up on — no open enquiry, quote, deposit or unpaid invoice. Tell me what it's about and I'll draft it.`);
    }
    t.state.focus = { customerId: c.id, jobId, enquiryId };
  }
  if (!draft) return say(t, "I couldn't put a draft together for that.");

  const customer = customerId ? R.getCustomer(ctx, customerId) : undefined;
  const to = draft.to || customer?.email || "";
  const provider = getEmailProvider(ctx);
  if (provider && to && can(ctx.role, "email.send")) {
    return act(t, "send_email", { to, subject: draft.subject, body: draft.body, enquiryId, customerId, jobId, purpose: draft.purpose }, `Here's a draft to ${about}. You can edit it, then approve to send${provider.simulated ? " (demo inbox — nothing actually leaves Bob)" : ""}.`, f).then(() => {
      if (cards.length) t.replies[t.replies.length - 1].cards = cards;
    });
  }
  const reason = !provider ? "Email isn't connected yet, so I can't send it" : !to ? "There's no email address on record" : "Your account can't send emails";
  if (enquiryId && can(ctx.role, "enquiries.write")) {
    await act(t, "save_email_draft", { enquiryId, body: draft.body }, `Here's a draft to ${about}. ${reason} — copy it, or save it on the enquiry.`, f);
    if (cards.length) t.replies[t.replies.length - 1].cards = cards;
    return;
  }
  say(t, `Here's a draft to ${about}. ${reason}, so copy it and send it yourself.`, { cards: [...cards, { type: "draft", to: to || customer?.phone || "", subject: draft.subject, body: draft.body, note: "Not sent — copy and send it yourself." }] });
}

/* --------------------------------- Lookups --------------------------------- */

function pickJob(t: Turn, f: LookupFlow | StatusFlow | DepositFlow | MaterialFlow, question: string, opts: { includeClosed?: boolean } = {}): string | null {
  if (f.jobId) return f.jobId;
  const r = resolveJobs(t.ctx, f.text, { includeClosed: opts.includeClosed ?? true });
  if (r.jobs.length === 1) return r.jobs[0].id;
  if (r.jobs.length > 1) {
    offerChoice(t, "job", r.jobs.slice(0, 4).map((j) => ({ id: j.id, label: jobLabel(j) })), f, question);
    return null;
  }
  if (!r.clues.length && t.state.focus?.jobId && /\b(it|that|this)\b/i.test(f.text)) return t.state.focus.jobId;
  say(t, r.clues.length ? "I couldn't find a project matching that. Try the customer's name or the town." : "Which project do you mean? Tell me the customer or the town.");
  return null;
}

async function jobLookupFlow(t: Turn, f: LookupFlow) {
  const id = pickJob(t, f, "I found more than one. Which project?");
  if (!id) return;
  const j = R.getJob(t.ctx, id)!;
  t.state.focus = { customerId: j.customerId, jobId: j.id };
  const bits = [`${j.customerName}'s ${j.title.toLowerCase()} in ${j.location} is ${JOB_STATUS_LABEL[j.status].toLowerCase()}`];
  if (j.startDate) bits.push(`${j.startDate <= todayKey() ? "started" : "starts"} ${formatDateInline(j.startDate)}`);
  let text = `${bits.join(", ")}.`;
  if (j.nextAction) text += ` Next: ${lowerFirst(j.nextAction)}.`;
  if (j.notes[0] && canSeeInternalNotes(t.ctx.role)) text += ` Latest note: "${j.notes[0].text}"`;
  if (can(t.ctx.role, "finance.read")) {
    const fin = F.jobMoney(t.ctx, j);
    const expenses = R.listExpenses(t.ctx).filter((e) => e.jobId === j.id).reduce((s, e) => s + e.amount, 0);
    const row = commercialRows(t.ctx).find((r) => r.job.id === j.id);
    const total = row ? commercialFigures(row).total_contract_value : "Not recorded";
    text += ` Money: ${gbp(fin.totalPaid)} paid of a total contract value of ${typeof total === "number" ? gbp(total) : total}${fin.depositOutstanding ? `, deposit of ${gbp(fin.depositOutstanding)} still due` : ""}${expenses ? `; ${gbp(expenses)} of costs recorded` : ""}.`;
  }
  say(t, text, { cards: [{ type: "job_detail", jobId: j.id }], chips: [{ kind: "open", label: "Open project", record: "job", id: j.id }] });
}

/** "Add 20 sheets of plasterboard to the kitchen job" → which job (if unclear) → approval card. */
async function materialFlow(t: Turn, f: MaterialFlow) {
  if (!can(t.ctx.role, "materials.write")) return say(t, "Your account can't change materials lists. Luke or Ryan can add it.");
  const id = pickJob(t, f, `Which project is the ${f.item} for?`, { includeClosed: false });
  if (!id) return;
  f.jobId = id;
  await act(t, "add_material", { jobId: id, item: f.item, quantity: f.quantity, unit: f.unit }, "Check this and I'll add it to the list.", f);
}

const NUM_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const UNITS = ["sheets", "sheet", "bags", "bag", "lengths", "length", "boxes", "box", "packs", "pack", "tubs", "tub", "tins", "tin", "rolls", "roll", "m", "metres", "meters", "lm", "sq m", "pallets", "pallet", "tonnes", "tonne", "litres", "litre"];

/** Parse "20 sheets of plasterboard to the kitchen job". */
export function parseMaterial(text: string): { quantity: string; unit?: string; item: string; jobText: string } | null {
  const m = text.match(/\b(?:add|put|we need|need|order)\s+(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|thirty|forty|fifty|hundred)\s+(.+?)\s+(?:to|for|on)\s+(?:the\s+)?(.+?)\s*$/i);
  if (!m || /£/.test(text)) return null;
  const qty = /^\d/.test(m[1]) ? m[1] : String(NUM_WORDS[m[1].toLowerCase()] ?? 1);
  let rest = m[2].trim();
  let unit: string | undefined;
  const u = UNITS.find((x) => new RegExp(`^${x}\\b`, "i").test(rest));
  if (u) {
    unit = u;
    rest = rest.slice(u.length).replace(/^\s*of\s+/i, "").trim();
  }
  rest = rest.replace(/^of\s+/i, "");
  if (rest.length < 2) return null;
  const jobText = m[3].replace(/[.?!]+$/, "");
  if (!/\b(job|kitchen|extension|loft|wardrobes?|decking|staircase|stairs|bathroom|garden room|media wall|list)\b/i.test(jobText) && jobText.split(/\s+/).length > 4) return null;
  return { quantity: qty, unit, item: rest, jobText };
}

async function jobStatusFlow(t: Turn, f: StatusFlow) {
  const id = pickJob(t, f, "Which project?", { includeClosed: false });
  if (!id) return;
  f.jobId = id;
  await act(t, "update_job", { jobId: id, status: f.status }, "Check this and I'll update it.", f);
}

async function depositCheckFlow(t: Turn, f: DepositFlow) {
  if (financeDenied(t)) return;
  const id = pickJob(t, f, "Which project's deposit?", { includeClosed: true });
  if (!id) return;
  const j = R.getJob(t.ctx, id)!;
  const pays = F.listPayments(t.ctx);
  const fin = jobDeposit(j, pays);
  const depositPays = pays.filter((p) => p.jobId === j.id && p.type === "deposit");
  const m = Rep.moneyOwed(t.ctx);
  let text: string;
  if (j.depositRequired === 0) text = `No deposit was set on ${j.customerName}'s ${j.title.toLowerCase()}.`;
  else if (fin.depositOutstanding === 0)
    text = `Yes — ${j.customerName} has paid the ${gbp(j.depositRequired)} deposit for the ${j.title.toLowerCase()}${depositPays[0] ? ` (recorded ${formatDateInline(depositPays[0].receivedAt)})` : ""}.`;
  else
    text = `Not yet. ${j.customerName} owes a ${gbp(fin.depositOutstanding)} deposit for the ${j.title.toLowerCase()}${j.depositDueDate ? `, ${fin.depositOverdue ? "which was due" : "due"} ${formatDateInline(j.depositDueDate)}` : ""}.`;
  say(t, `${text} (${sourceNote(m)})`, {
    cards: [{ type: "jobs", ids: [j.id], show: "deposit" }],
    chips: fin.depositOutstanding ? [{ kind: "send", label: `Draft a reminder to ${firstName(j.customerName)}`, text: `Draft a follow-up to ${j.customerName}` }] : [],
  });
}

export { ENQUIRY_STATUS_LABEL, isAffirmative };


/* --------------------------------- Tenders --------------------------------- */

async function tenderAnswer(t: Turn, lower: string) {
  const { ctx } = t;
  const mark = lower.match(/\bmark\s+(.+?)\s+(?:tender\s+)?as\s+(won|lost|priced|submitted)\b/) ?? lower.match(/\b(.+?)\s+tender\s+(?:is|was|has been)\s+(won|lost)\b/);
  if (mark) {
    const outcome = mark[2] === "submitted" ? "priced" : (mark[2] as "won" | "lost" | "priced");
    const found = findTender(ctx, mark[1]);
    if (!found.length) return say(t, "I couldn't find an open tender matching that. Try the customer's name or what the work is.", { chips: [{ kind: "send", label: "List tenders", text: "What tenders have we got?" }] });
    if (found.length > 1) return say(t, `That could be ${listNames(found.map((x) => `${x.e.customerName}'s ${x.e.title.toLowerCase()}`), 4)}. Which one?`);
    const tool = outcome === "won" ? "mark_tender_won" : outcome === "lost" ? "mark_tender_lost" : "mark_tender_priced";
    return act(t, tool, { tenderId: found[0].e.id }, "");
  }
  const all = tenders(ctx);
  const describe = (xs: typeof all) => listNames(xs.map((x) => `${x.e.customerName}'s ${x.e.title.toLowerCase()}`), 4);
  const toPrice = all.filter((x) => x.status === "to_visit" || x.status === "to_price");
  const priced = all.filter((x) => x.status === "priced");
  if (/\blost\b/.test(lower)) {
    const spec = parsePeriod(lower);
    const lost = all.filter((x) => x.status === "lost");
    if (!spec) return say(t, lost.length ? `${plural(lost.length, "lost tender")} on record: ${describe(lost)}.` : "No lost tenders on record.");
    const p = Rep.resolvePeriod(spec);
    const when = lostDates(ctx);
    const inRange = lost.filter((x) => {
      const d = when.get(x.e.id);
      return d && d >= p.fromKey && d <= p.toKeyInclusive;
    });
    const undated = lost.filter((x) => !when.has(x.e.id)).length;
    return say(t, `${inRange.length ? `${plural(inRange.length, "tender")} lost ${p.label}: ${describe(inRange)}.` : `No tenders lost ${p.label}.`}${undated ? ` (${plural(undated, "older lost tender")} ha${undated === 1 ? "s" : "ve"} no recorded date, so I haven't counted ${undated === 1 ? "it" : "them"}.)` : ""}`);
  }
  if (/\b(waiting|hear back|heard back|priced|submitted|awaiting|decision|outstanding quotes?)\b/.test(lower))
    return say(t, priced.length ? `${plural(priced.length, "tender")} priced and waiting to hear back: ${describe(priced)}.` : "No tenders waiting on a decision right now.");
  if (/\b(to price|need(s)? pricing|to quote|pricing)\b/.test(lower))
    return say(t, toPrice.length ? `${plural(toPrice.length, "tender")} to price: ${describe(toPrice)}.` : "Nothing to price right now.");
  return say(t, all.length ? `Tenders: ${toPrice.length} to price, ${priced.length} priced and waiting to hear back, ${all.length - toPrice.length - priced.length} lost.` : "No tenders yet.", { chips: [{ kind: "send", label: "To price", text: "What tenders have we got to price?" }] });
}
