import "server-only";
/**
 * Ask Bob: tenders (formerly "jobs to price") and the Enquiry → Tender → Won →
 * Live project workflow.
 *
 *  - list_tenders: To price / Priced / Lost (or all), with when each was lost so
 *    "how many tenders have we lost this month?" has a real answer. Prices only
 *    for accounts with money access.
 *  - mark_tender_won / mark_tender_lost / mark_tender_priced: the SAME validated
 *    services the Tenders screen uses (src/server/services/pricing.ts), so a win
 *    through Bob converts atomically, never makes a second project, and is
 *    recorded in the activity history. Each needs the user's approval.
 */
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { formatDateInline, gbp } from "@/lib/utils";
import type { Enquiry } from "@/lib/types";
import type { Ctx } from "@/server/context";
import { getDb } from "@/server/db";
import * as R from "@/server/services/records";
import * as Pr from "@/server/services/pricing";
import type { ActionTool, PrepareResult, ReadTool } from "./tools";

const id = z.string().min(1).max(80);
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const STATUS_LABEL: Record<Pr.TenderStatus, string> = { to_visit: "Site visit (to price)", to_price: "To price", priced: "Priced — waiting to hear back", lost: "Lost" };

/** Every tender: open ones (site visit, to price, priced) and lost ones. Won tenders are live projects. */
export function tenders(ctx: Ctx): { e: Enquiry; status: Pr.TenderStatus }[] {
  const quotes = R.listQuotes(ctx);
  return R.listEnquiries(ctx)
    .filter((e) => Pr.onPricingList(e) || Pr.isLostTender(e, quotes))
    .map((e) => ({ e, status: Pr.tenderStatus(e, quotes) }));
}

/** When each tender was marked as lost (from the activity history; older records may not have one). */
export function lostDates(ctx: Ctx): Map<string, string> {
  const rows = getDb()
    .prepare("SELECT entity_id AS id, MAX(at) AS at FROM activity WHERE org_id = ? AND action = 'pricing.declined' AND entity_id IS NOT NULL GROUP BY entity_id")
    .all(ctx.orgId) as { id: string; at: string }[];
  return new Map(rows.map((r) => [r.id, r.at.slice(0, 10)]));
}

/** Find an open (or, for "lost", any) tender from words like "the kitchen tender" or "Sophie's". */
export function findTender(ctx: Ctx, query: string, opts: { includeLost?: boolean } = {}): { e: Enquiry; status: Pr.TenderStatus }[] {
  const words = query.toLowerCase().replace(/\b(the|a|an|tender|tenders|job|project|quote|for|as|won|lost|priced|mark|on|of|'s)\b/g, " ").split(/\W+/).filter((w) => w.length > 2);
  const pool = tenders(ctx).filter((x) => opts.includeLost || x.status !== "lost");
  if (!words.length) return [];
  const score = (x: { e: Enquiry }) => words.filter((w) => `${x.e.title} ${x.e.customerName} ${x.e.siteAddress ?? ""} ${x.e.location}`.toLowerCase().includes(w)).length;
  const best = Math.max(0, ...pool.map(score));
  return best ? pool.filter((x) => score(x) === best) : [];
}

export const tenderReadTools: ReadTool<unknown>[] = [
  {
    kind: "read",
    name: "list_tenders",
    description:
      "Tenders (pricing work, formerly 'jobs to price'). status: to_price (still being priced, incl. site visits), priced (priced/submitted, waiting to hear back), lost (unsuccessful), or all. lost_from/lost_to (YYYY-MM-DD) filter lost tenders by when they were marked lost — use for 'how many tenders have we lost this month'. Won tenders are live projects (use list_jobs).",
    permission: "records.read",
    schema: z.object({ status: z.enum(["all", "to_price", "priced", "lost"]).default("all"), lost_from: dateKey.optional(), lost_to: dateKey.optional() }),
    run(ctx, a: { status: "all" | "to_price" | "priced" | "lost"; lost_from?: string; lost_to?: string }) {
      const lost = lostDates(ctx);
      const finance = can(ctx.role, "finance.read");
      const quotes = finance ? R.listQuotes(ctx) : [];
      const inTab = (s: Pr.TenderStatus) => (a.status === "all" ? true : a.status === "to_price" ? s === "to_visit" || s === "to_price" : s === a.status);
      let list = tenders(ctx).filter((x) => inTab(x.status));
      if (a.lost_from || a.lost_to) {
        list = list.filter((x) => {
          if (x.status !== "lost") return false;
          const d = lost.get(x.e.id);
          return !!d && (!a.lost_from || d >= a.lost_from) && (!a.lost_to || d <= a.lost_to);
        });
      }
      const rows = list.map(({ e, status }) => {
        const row: Record<string, unknown> = { tender_id: e.id, customer: e.customerName, title: e.title, site: e.siteAddress || e.location, status: STATUS_LABEL[status], added: (e.pricingAt ?? e.receivedAt).slice(0, 10) };
        if (status === "lost") row.lost_on = lost.get(e.id) ?? "date not recorded";
        if (finance) {
          const q = quotes.filter((x) => x.enquiryId === e.id && x.status !== "declined").at(-1);
          if (q) row.quote = `${gbp(q.amount)} (${q.status})`;
        }
        return row;
      });
      const lostWithoutDate = a.lost_from || a.lost_to ? tenders(ctx).filter((x) => x.status === "lost" && !lost.has(x.e.id)).length : 0;
      return {
        data: {
          status: a.status,
          count: rows.length,
          tenders: rows.slice(0, 30),
          ...(lostWithoutDate ? { note: `${lostWithoutDate} older lost tender(s) have no recorded date, so they aren't counted in a date range.` } : {}),
        },
      };
    },
  } as ReadTool<{ status: "all" | "to_price" | "priced" | "lost"; lost_from?: string; lost_to?: string }> as ReadTool<unknown>,
];

const tenderLines = (e: Enquiry) => [
  { label: "Tender", value: e.title, emphasis: true },
  { label: "Customer", value: e.customerName, emphasis: true },
  ...(e.siteAddress || e.location ? [{ label: "Site", value: e.siteAddress || e.location }] : []),
];

function openTender(ctx: Ctx, tenderId: string): { ok: true; e: Enquiry } | { ok: false; code: "not_found" | "blocked"; message: string } {
  const e = R.getEnquiry(ctx, tenderId);
  if (!e) return { ok: false, code: "not_found", message: "I couldn't find that tender." };
  if (e.jobId || e.status === "won") return { ok: false, code: "blocked", message: "That tender has already been won — it's a live project now." };
  return { ok: true, e };
}

const markTenderWon: ActionTool<{ tenderId: string; startDate?: string }> = {
  kind: "action",
  name: "mark_tender_won",
  description:
    "Mark a tender as won: it becomes ONE live project (customer, site address, measurements, notes and photos carried across; prices stay on the tender) and leaves the tender lists. Safe to repeat — it never makes a second project. Find tenderId with list_tenders.",
  category: "internal",
  permission: "jobs.write",
  confirmation: "always",
  schema: z.object({ tenderId: id, startDate: dateKey.optional() }),
  prepare(ctx, a): PrepareResult<{ tenderId: string; startDate?: string }> {
    const t = openTender(ctx, a.tenderId);
    if (!t.ok) return t;
    if (t.e.status === "lost") return { ok: false, code: "blocked", message: "That tender is marked as lost. Open it on the Tenders page if the customer has changed their mind." };
    const lines = [...tenderLines(t.e), ...(a.startDate ? [{ label: "Start", value: formatDateInline(a.startDate) }] : [])];
    return { ok: true, value: { payload: a, title: "Tender won — create live project", lines, notices: [{ tone: "info", text: "Creates one live project and takes it off Tenders. The tender's history stays linked to it." }], approveLabel: "Create project" } };
  },
  execute(ctx, a) {
    const r = Pr.acceptPricing(ctx, a.tenderId, { startDate: a.startDate });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: r.value.existed ? "That tender was already won — the project already exists, so nothing new was made." : `Tender won: ${r.value.title} is now a live project.`, links: [{ label: "Open project", kind: "job", id: r.value.id }] };
  },
};

const markTenderLost: ActionTool<{ tenderId: string }> = {
  kind: "action",
  name: "mark_tender_lost",
  description: "Mark a tender as lost (the customer said no). It stays under Lost for reference; nothing is deleted and no project is created.",
  category: "internal",
  permission: "enquiries.write",
  confirmation: "always",
  schema: z.object({ tenderId: id }),
  prepare(ctx, a): PrepareResult<{ tenderId: string }> {
    const t = openTender(ctx, a.tenderId);
    if (!t.ok) return t;
    if (t.e.status === "lost") return { ok: false, code: "blocked", message: "That tender is already marked as lost." };
    return { ok: true, value: { payload: a, title: "Mark tender as lost", lines: tenderLines(t.e), notices: [{ tone: "info", text: "It moves to the Lost tab. Nothing is deleted." }], approveLabel: "Mark as lost" } };
  },
  execute(ctx, a) {
    const r = Pr.declinePricing(ctx, a.tenderId);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: `${r.value.title} marked as lost — it's kept under Lost.`, links: [{ label: "Open tenders", kind: "page", id: "/pricing?tab=lost" }] };
  },
};

const markTenderPriced: ActionTool<{ tenderId: string }> = {
  kind: "action",
  name: "mark_tender_priced",
  description: "Mark a tender as priced/submitted (waiting to hear back), e.g. when it was priced outside Bob. Doesn't send anything to the customer.",
  category: "internal",
  permission: "quotes.write",
  confirmation: "always",
  schema: z.object({ tenderId: id }),
  prepare(ctx, a): PrepareResult<{ tenderId: string }> {
    const t = openTender(ctx, a.tenderId);
    if (!t.ok) return t;
    if (t.e.status === "lost") return { ok: false, code: "blocked", message: "That tender is marked as lost." };
    if (Pr.tenderStatus(t.e, R.listQuotes(ctx)) === "priced") return { ok: false, code: "blocked", message: "That tender is already priced." };
    return { ok: true, value: { payload: a, title: "Mark tender as priced", lines: tenderLines(t.e), approveLabel: "Mark as priced" } };
  },
  execute(ctx, a) {
    const r = Pr.updatePricing(ctx, a.tenderId, { stage: "priced" });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: `${r.value.title} marked as priced — waiting to hear back.`, links: [{ label: "Open tenders", kind: "page", id: "/pricing?tab=priced" }] };
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const tenderActionTools: ActionTool<any, any>[] = [markTenderWon, markTenderLost, markTenderPriced];
