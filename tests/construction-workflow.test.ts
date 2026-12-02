/**
 * Enquiry → Tender → Won → Live project, the Tenders tabs, and Ask Bob's
 * understanding of "tender" and "project" (old words still work). Demo
 * workspace data only (fictional).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { Chat, ctxFor, freshDb, N93_OFFICE, N93_OWNER, N93_STAFF, RDG_OWNER } from "./helpers";
import * as R from "@/server/services/records";
import * as Pr from "@/server/services/pricing";
import { buildSnapshot } from "@/server/services/snapshot";
import { approveAction, requestAction } from "@/server/bob/actions";
import { runReadTool } from "@/server/bob/tools";
import { getDb } from "@/server/db";
import { todayKey } from "@/lib/utils";

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
const tab = (ctx: ReturnType<typeof ctxFor>, id: string) => Pr.tenderStatus(R.getEnquiry(ctx, id)!, R.listQuotes(ctx));
const activity = (ctx: ReturnType<typeof ctxFor>, action: string, id: string) =>
  getDb().prepare("SELECT COUNT(*) AS n FROM activity WHERE org_id = ? AND action = ? AND (entity_id = ? OR summary LIKE ?)").get(ctx.orgId, action, id, `%${id}%`) as { n: number };

beforeEach(() => freshDb());

describe("Tender workflow", () => {
  it("enquiry → tender (To price) → Priced → Won: one live project, off the tender lists, with everything carried across", () => {
    const luke = ctxFor(N93_OWNER);
    const enq = ok(R.createEnquiry(luke, { customerName: "Tess Fictional", phone: "07700 900111", title: "Oak staircase", description: "New oak staircase and spindles", location: "Copthorne", source: "phone" }));
    ok(Pr.addToPricing(luke, enq.id));
    expect(tab(luke, enq.id)).toBe("to_visit"); // shows under To price
    ok(Pr.updatePricing(luke, enq.id, { stage: "to_price", siteAddress: "2 Example Lane, Copthorne, RH10 3AA", measurements: [{ label: "Rise", value: "2650 mm" }] }));
    expect(tab(luke, enq.id)).toBe("to_price");
    ok(Pr.updatePricing(luke, enq.id, { stage: "priced" }));
    expect(tab(luke, enq.id)).toBe("priced");
    expect(R.getEnquiry(luke, enq.id)!.status).toBe("quoted"); // an existing status — nothing new invented

    const job = ok(Pr.acceptPricing(luke, enq.id, { startDate: "2027-03-01" }));
    const again = ok(Pr.acceptPricing(luke, enq.id));
    expect(again).toMatchObject({ id: job.id, existed: true });
    expect(R.listJobs(luke).filter((j) => j.enquiryId === enq.id)).toHaveLength(1);
    expect(job).toMatchObject({ title: "Oak staircase", siteAddress: "2 Example Lane, Copthorne, RH10 3AA", startDate: "2027-03-01", enquiryId: enq.id });
    expect(R.getJob(luke, job.id)!.notes.map((n) => n.text).join("\n")).toContain("Rise: 2650 mm");
    const e = R.getEnquiry(luke, enq.id)!;
    expect(e).toMatchObject({ status: "won", jobId: job.id }); // the tender's history stays, linked to the project
    expect(Pr.onPricingList(e) || Pr.isLostTender(e, R.listQuotes(luke))).toBe(false); // gone from every tender tab
    expect(activity(luke, "pricing.accepted", job.id).n).toBe(1);
  });

  it("a lost tender stays under Lost, makes no project, and can't be moved or won by mistake", () => {
    const luke = ctxFor(N93_OWNER);
    const t = ok(Pr.createPricing(luke, { customerName: "Lou Fictional", phone: "07700 900112", title: "Garden room" }));
    const jobsBefore = R.listJobs(luke).length;
    ok(Pr.declinePricing(luke, t.id));
    const e = R.getEnquiry(luke, t.id)!;
    expect(Pr.isLostTender(e, R.listQuotes(luke))).toBe(true);
    expect(tab(luke, t.id)).toBe("lost");
    expect(R.listJobs(luke)).toHaveLength(jobsBefore);
    expect(Pr.updatePricing(luke, t.id, { stage: "to_price" })).toMatchObject({ ok: false });
  });

  it("Staff can't mark a tender as priced (pricing stays with Admins), and never see quote amounts", () => {
    const luke = ctxFor(N93_OWNER);
    const staff = ctxFor(N93_STAFF);
    const t = ok(Pr.createPricing(luke, { customerName: "Sid Fictional", phone: "07700 900113", title: "Loft boarding" }));
    expect(Pr.updatePricing(staff, t.id, { stage: "priced" })).toMatchObject({ ok: false, code: "forbidden" });
    expect(tab(luke, t.id)).toBe("to_visit");
    expect(buildSnapshot(staff).quotes).toEqual([]);
  });

  it("direct project creation (no tender) still works", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[0];
    const j = ok(R.createJob(ryan, { customerId: c.id, title: "Emergency door repair", location: "Crawley", quotedValue: 0, status: "scheduled" }));
    expect(R.getJob(ryan, j.id)).toMatchObject({ title: "Emergency door repair" });
    expect(R.getJob(ryan, j.id)!.enquiryId).toBeFalsy(); // not from a tender
  });
});

describe("Ask Bob: tenders and projects", () => {
  it("mark_tender_won goes through the same conversion: approval needed, one project, safe to repeat", async () => {
    const luke = ctxFor(N93_OWNER);
    const t = ok(Pr.createPricing(luke, { customerName: "Kit Fictional", phone: "07700 900114", title: "Kitchen refit" }));
    const out = await requestAction(luke, "mark_tender_won", { tenderId: t.id }, { origin: "bob" });
    if (out.kind !== "action") throw new Error(out.message);
    expect(out.view.status).toBe("pending"); // nothing happens until approved
    expect(R.getEnquiry(luke, t.id)!.jobId).toBeUndefined();
    const done = await approveAction(luke, out.view.id);
    expect(done.status).toBe("executed");
    const jobId = R.getEnquiry(luke, t.id)!.jobId!;
    expect(R.listJobs(luke).filter((j) => j.enquiryId === t.id)).toHaveLength(1);
    const twice = await requestAction(luke, "mark_tender_won", { tenderId: t.id }, { origin: "bob" });
    expect(twice).toMatchObject({ kind: "blocked" });
    expect(R.getJob(luke, jobId)?.title).toBe("Kitchen refit");
  });

  it("list_tenders answers to price / priced / lost this month; no prices for Staff", () => {
    const luke = ctxFor(N93_OWNER);
    const a = ok(Pr.createPricing(luke, { customerName: "Ada Fictional", phone: "07700 900115", title: "Wardrobes" }));
    const b = ok(Pr.createPricing(luke, { customerName: "Ben Fictional", phone: "07700 900116", title: "Bookcase" }));
    ok(Pr.updatePricing(luke, b.id, { stage: "priced" }));
    const c = ok(Pr.createPricing(luke, { customerName: "Cal Fictional", phone: "07700 900117", title: "Decking" }));
    ok(Pr.declinePricing(luke, c.id));
    const ids = (r: ReturnType<typeof runReadTool>) => ((r.data as { tenders: { tender_id: string }[] }).tenders ?? []).map((x) => x.tender_id);
    expect(ids(runReadTool(luke, "list_tenders", { status: "to_price" }))).toContain(a.id);
    expect(ids(runReadTool(luke, "list_tenders", { status: "priced" }))).toEqual(expect.arrayContaining([b.id]));
    const month = todayKey().slice(0, 7);
    const lost = runReadTool(luke, "list_tenders", { status: "lost", lost_from: `${month}-01`, lost_to: `${month}-31` });
    expect(ids(lost)).toEqual([c.id]);
    const staff = runReadTool(ctxFor(N93_STAFF), "list_tenders", { status: "all" });
    expect(JSON.stringify(staff.data)).not.toMatch(/£\s?\d|"quote"/);
  });

  it("built-in assistant: tender questions, 'mark the kitchen tender as won', and 'project' meaning job", async () => {
    const luke = ctxFor(N93_OWNER);
    const t = ok(Pr.createPricing(luke, { customerName: "Kim Fictional", phone: "07700 900118", title: "Kitchen units" }));
    const chat = new Chat(luke);
    await chat.say("What tenders have we got to price?");
    expect(chat.text).toMatch(/to price/i);
    expect(chat.text).toContain("Kim Fictional");
    await chat.say("Which tenders are we waiting to hear back on?");
    expect(chat.text).toMatch(/waiting|decision/i);
    await chat.say("How many tenders have we lost this month?");
    expect(chat.text).toMatch(/lost/i);
    await chat.say("Mark the Kim Fictional kitchen tender as won");
    expect(chat.action?.title).toMatch(/Tender won/);
    expect((await chat.approve()).status).toBe("executed");
    expect(R.getEnquiry(luke, t.id)).toMatchObject({ status: "won" });
    await chat.say("What live projects have we got?");
    expect(chat.text).not.toMatch(/didn't understand|not sure what you mean/i);
    expect(chat.text).toMatch(/job|project/i);
  });

  it("other businesses' tenders are never visible (workspace isolation)", () => {
    const luke = ctxFor(N93_OWNER);
    const t = ok(Pr.createPricing(luke, { customerName: "Iso Fictional", phone: "07700 900119", title: "Shed" }));
    const other = ctxFor(RDG_OWNER);
    const r = runReadTool(other, "list_tenders", { status: "all" });
    expect(JSON.stringify(r.data)).not.toContain(t.id);
    expect(Pr.acceptPricing(other, t.id)).toMatchObject({ ok: false });
  });
});
