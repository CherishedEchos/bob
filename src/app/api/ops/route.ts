import { NextResponse } from "next/server";
import { authed, fromResult, publicOrigin, readJson } from "@/server/http";
import type { Ctx, Result } from "@/server/context";
import * as R from "@/server/services/records";
import * as F from "@/server/services/finance";
import { syncInbox } from "@/server/integrations/inbox";
import { buildSnapshot } from "@/server/services/snapshot";
import * as T from "@/server/services/team";
import * as M from "@/server/services/merchants";
import * as Cal from "@/server/services/calendar";
import * as Abs from "@/server/services/absences";
import * as Files from "@/server/services/files";
import * as Var from "@/server/services/variations";
import * as Rep from "@/server/services/handover-reports";
import * as FU from "@/server/services/followups";
import * as Inv from "@/server/services/invites";
import * as Pr from "@/server/services/pricing";
import * as Est from "@/server/services/estimates";
import * as W from "@/server/services/welcome";
import * as Loc from "@/server/services/locations";
import * as Ext from "@/server/services/extensions";
import * as Del from "@/server/services/deletion";
import * as Log from "@/server/services/logistics";
import * as PT from "@/server/services/project-team";

export const runtime = "nodejs";

const s = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * Dashboard operations — the manual (no-AI) path. Same services, permissions,
 * validation and audit log as Bob. Organisation comes from the session.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const OPS: Record<string, (ctx: Ctx, a: Record<string, any>) => Result<unknown> | Promise<Result<unknown>>> = {
  completeWelcome: (c) => W.completeWelcome(c),
  createEnquiry: (c, a) => R.createEnquiry(c, a.input),
  saveLocation: (c, a) => Loc.saveLocation(c, a.input),
  archiveLocation: (c, a) => Loc.archiveLocation(c, s(a.id)),
  extendProject: (c, a) => Ext.extendProject(c, s(a.jobId), a.input),
  projectDeletionImpact: (c, a) => Del.projectDeletionImpact(c, s(a.id)),
  deleteProject: (c, a) => Del.deleteProject(c, s(a.id)),
  archiveProject: (c, a) => Del.archiveProject(c, s(a.id), true),
  unarchiveProject: (c, a) => Del.archiveProject(c, s(a.id), false),
  restoreProject: (c, a) => Del.restoreProject(c, s(a.id)),
  deleteTender: (c, a) => Del.deleteTender(c, s(a.id)),
  restoreTender: (c, a) => Del.restoreTender(c, s(a.id)),
  // Jobs to price
  addToPricing: (c, a) => Pr.addToPricing(c, s(a.id)),
  createPricing: (c, a) => Pr.createPricing(c, a.input),
  updatePricing: (c, a) => Pr.updatePricing(c, s(a.id), a.patch),
  preparePricingQuote: (c, a) => Pr.preparePricingQuote(c, s(a.id), a),
  markPricingQuoteSent: (c, a) => Pr.markPricingQuoteSent(c, s(a.id), s(a.quoteId), a.confirmed),
  declinePricing: (c, a) => Pr.declinePricing(c, s(a.id)),
  saveEstimate: (c, a) => Est.saveEstimate(c, s(a.id), a.estimate),
  estimateToQuote: (c, a) => Est.estimateToQuote(c, s(a.id)),
  saveRateCard: (c, a) => Est.saveRateCard(c, a.card),
  setPilotFeature: (c, a) => Est.setPilotFeature(c, a.feature, a.on),
  acceptPricing: (c, a) => Pr.acceptPricing(c, s(a.id), { quoteId: typeof a.quoteId === "string" ? a.quoteId : undefined, startDate: typeof a.startDate === "string" ? a.startDate : undefined }),
  updateEnquiry: (c, a) => R.updateEnquiry(c, s(a.id), a.patch),
  setEnquiryStatus: (c, a) => R.setEnquiryStatus(c, s(a.id), a.status),
  addEnquiryNote: (c, a) => R.addEnquiryNote(c, s(a.id), s(a.text)),
  saveDraftReply: (c, a) => R.saveDraftReply(c, s(a.id), s(a.text)),
  markEnquiryReplied: (c, a) => R.markEnquiryReplied(c, s(a.id)),
  createCustomer: (c, a) => R.createCustomer(c, a.input),
  updateCustomer: (c, a) => R.updateCustomer(c, s(a.id), a.input),
  addCustomerNote: (c, a) => R.addCustomerNote(c, s(a.id), s(a.text)),
  createJob: (c, a) => R.createJob(c, a.input),
  updateJob: (c, a) => R.updateJob(c, s(a.id), a.patch),
  setJobStatus: (c, a) => R.setJobStatus(c, s(a.id), a.status),
  decideQuotedProject: (c, a) => R.decideQuotedProject(c, s(a.id), a.outcome),
  addJobNote: (c, a) => R.addJobNote(c, s(a.id), s(a.text)),
  recordPayment: (c, a) => F.recordPayment(c, a.input),
  logPaymentChased: (c, a) => F.logPaymentChased(c, s(a.jobId)),
  createTask: (c, a) => R.createTask(c, a.input),
  setTaskDone: (c, a) => R.setTaskDone(c, s(a.id), a.done === true),
  deleteTask: (c, a) => R.deleteTask(c, s(a.id)),
  addExpense: (c, a) => R.addExpense(c, a.input),
  removeExpense: (c, a) => R.removeExpense(c, s(a.id)),
  createQuote: (c, a) => R.createQuote(c, a.input),
  setQuoteStatus: (c, a) => R.setQuoteStatus(c, s(a.id), a.status),
  createInvoiceDraft: (c, a) => F.createInvoiceDraft(c, a.input),
  markInvoiceSent: (c, a) => F.markInvoiceSentManually(c, s(a.id)),
  voidInvoice: (c, a) => F.voidInvoice(c, s(a.id)),
  deleteInvoiceDraft: (c, a) => F.deleteInvoiceDraft(c, s(a.id)),
  syncInbox: (c) => syncInbox(c),
  convertToJob: (c, a) => R.convertToJob(c, a),
  createPerson: (c, a) => T.createPerson(c, a.input),
  updatePerson: (c, a) => T.updatePerson(c, s(a.id), a.input),
  archivePerson: (c, a) => T.archivePerson(c, s(a.id), a.archived !== false),
  revokeAccess: (c, a) => T.revokeAccess(c, s(a.personId)),
  createInvite: (c, a) => T.createInvite(c, s(a.personId), typeof a.email === "string" ? a.email : undefined, T.normaliseRole(a.role) ?? "staff"),
  setAccess: (c, a) => T.setAccess(c, s(a.personId), a.role),
  deletePerson: (c, a) => T.deletePerson(c, s(a.personId)),
  revokeInvite: (c, a) => T.revokeInvite(c, s(a.inviteId)),
  // Invites are emailed when email delivery is set up; the link comes back either way.
  sendInvite: (c, a) => Inv.sendInvite(c, { personId: s(a.personId), email: typeof a.email === "string" ? a.email : undefined, role: T.normaliseRole(a.role) ?? "staff", origin: s(a.__origin) }),
  inviteSomeone: (c, a) => Inv.inviteSomeone(c, { ...a, origin: s(a.__origin) }),
  resendInvite: (c, a) => Inv.resendInvite(c, { personId: s(a.personId), origin: s(a.__origin) }),
  saveBooking: (c, a) => T.saveBooking(c, a.input),
  // Project logistics (delivery + waste collection), when switched on for the business.
  checkLogistics: (c, a) => Log.checkLogistics(c, a.input),
  checkProjectTeam: (c, a) => PT.checkProjectTeam(c, a.input),
  saveProjectTeam: (c, a) => PT.saveProjectTeam(c, s(a.jobId), a.input),
  saveProjectLogistics: (c, a) => Log.saveProjectLogistics(c, s(a.jobId), a.input),
  resolveLogisticsFlag: (c, a) => Log.resolveLogisticsFlag(c, s(a.bookingId), a.action, a.confirmOverlap === true),
  deleteBooking: (c, a) => T.deleteBooking(c, s(a.id)),
  saveMaterial: (c, a) => T.saveMaterial(c, a.input),
  setMaterialStatus: (c, a) => T.setMaterialStatus(c, s(a.id), a.status),
  deleteMaterial: (c, a) => T.deleteMaterial(c, s(a.id)),
  createBill: (c, a) => T.createBill(c, a.input),
  setBillPaid: (c, a) => T.setBillPaid(c, s(a.id), a.paid !== false, a.payment ?? {}),
  saveMerchant: (c, a) => M.saveMerchant(c, typeof a.id === "string" ? a.id : undefined, a.input),
  archiveMerchant: (c, a) => M.archiveMerchant(c, s(a.id), a.archived !== false),
  createFeed: (c, a) => Cal.createFeed(c, a.scope === "company" ? "company" : "person"),
  revokeFeed: (c, a) => Cal.revokeFeed(c, s(a.id)),
  addAbsence: (c, a) => Abs.addAbsence(c, a.input),
  decideAbsence: (c, a) => Abs.decideAbsence(c, s(a.id), a.decision),
  cancelAbsence: (c, a) => Abs.cancelAbsence(c, s(a.id)),
  updateFile: (c, a) => Files.updateFile(c, s(a.id), a.patch ?? {}),
  deleteFile: (c, a) => Files.deleteFile(c, s(a.id)),
  saveVariation: (c, a) => Var.saveVariation(c, a.input),
  decideVariation: (c, a) => Var.decideVariation(c, s(a.id), a),
  deleteVariation: (c, a) => Var.deleteVariation(c, s(a.id)),
  restoreVariation: (c, a) => Var.restoreVariation(c, s(a.id)),
  removedVariations: (c, a) => ({ ok: true as const, value: Var.removedVariations(c, s(a.jobId)) }),
  createReport: (c, a) => Rep.createReport(c, a),
  saveReport: (c, a) => Rep.saveReport(c, a),
  generateReport: (c, a) => Rep.generateReport(c, a),
  proposeRewrite: (c, a) => Rep.proposeRewrite(c, a),
  exportReport: (c, a) => Rep.exportReport(c, a),
  // Finishing can send the thank-you email straight away in automatic mode (Settings → Customer follow-ups).
  finishReport: async (c, a) => {
    const r = await Rep.finishReport(c, a);
    if (!r.ok) return r;
    const auto = await FU.afterHandoverFinished(c, r.value.report.jobId);
    return { ...r, value: { ...r.value, autoEmail: auto } };
  },
  composeFollowUp: (c, a) => FU.composeFollowUp(c, a),
  markFollowUpSent: (c, a) => FU.markFollowUpSent(c, a),
  cancelFollowUpReminder: (c, a) => FU.cancelFollowUpReminder(c, a),
  sendFollowUpReminder: (c, a) => FU.sendFollowUpReminder(c, a),
  markReportSent: (c, a) => Rep.markReportSent(c, a),
  reportPack: (c, a) => Rep.reportPack(c, a),
};

export const POST = authed(async (req, ctx) => {
  const body = await readJson(req);
  const op = OPS[s(body.op)];
  if (!op) return NextResponse.json({ error: "Unknown operation" }, { status: 400 });
  // The site's public address, for links in emails (BOB_PUBLIC_URL wins; never taken from the request body).
  const result = await op(ctx, { ...((body.args as Record<string, unknown>) ?? {}), __origin: publicOrigin(req) });
  const res = fromResult(result);
  if (res instanceof Response) {
    // Booking clashes come back with the details so the planner can confirm.
    const clashes = (result as { clashes?: unknown }).clashes;
    // A report save that lost a race returns the other person's version, so nothing is lost on screen.
    const current = (result as { current?: unknown }).current;
    if (clashes || current) {
      const json = await res.json();
      return NextResponse.json({ ...json, clashes, current }, { status: res.status });
    }
    return res;
  }
  return { ...res, snapshot: buildSnapshot(ctx) };
});
