/**
 * Staff can use Ask Bob, but never get money or commercially sensitive figures
 * out of it — job values, quotes, invoices, payments, costs, margins, prices —
 * whether they ask Bob's built-in assistant or the Claude engine, and whatever
 * tool the model tries to call. All enforced on the server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Chat, ctxFor, flatSystem, freshDb, N93_OWNER, N93_STAFF } from "./helpers";
import { TOOLS, runReadTool } from "@/server/bob/tools";
import { setClaudeClientForTests } from "@/server/bob/claude";
import { can, type Permission } from "@/lib/auth/permissions";
import { addDays, weekStart } from "@/lib/dates";
import { todayKey } from "@/lib/utils";
import { buildSnapshot } from "@/server/services/snapshot";

const MONEY_PERMS: Permission[] = ["finance.read", "quotes.write", "invoices.draft", "invoices.send", "payments.record", "expenses.write", "email.send"];
/** A £ figure, or a money-named field holding a non-zero number. */
const MONEY = /£\s?\d|"(quoted_?value|quotedValue|amount|total|balance|outstanding|remaining\w*|price|unit_?price|rate|day_?rate|cost|costs|recorded_costs|deposit\w*|margin|profit|vat|net|gross|paid|owed|value)"\s*:\s*[1-9]/i;

const ARG_CANDIDATES = (): unknown[] => [
  {},
  { job_id: "n93_job_kitchen_crawley" },
  { query: "kitchen" },
  { name: "Ryan" },
  { customer: "Mackay" },
  { customer_id: "n93_cus_mackay" },
  { status: "all" },
  { stage: "all" },
  { from: addDays(todayKey(), -60), to: addDays(todayKey(), 60) },
  { week_start: weekStart(todayKey()) },
  { date: todayKey() },
];

type Req = { tools: { name: string }[]; system: string; messages: { role: string; content: unknown }[] };
function fakeClaude(script: ((req: Req) => unknown)[], seen: Req[]) {
  process.env.ANTHROPIC_API_KEY = "test-key";
  setClaudeClientForTests(() => ({ beta: { messages: { create: async (req: Req) => { seen.push(flatSystem(JSON.parse(JSON.stringify(req)))); const n = script.shift(); if (!n) throw new Error("script exhausted"); return n(req); } } } }) as never);
}
const call = (name: string, input: unknown) => () => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: `t_${name}_${Math.random()}`, name, input }] });
const say = (text: string) => () => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });

beforeEach(() => freshDb());
afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
  setClaudeClientForTests(null as never);
});

describe("Staff and Ask Bob: no money, enforced on the server", () => {
  it("every money tool and money action is refused for Staff", () => {
    const staff = ctxFor(N93_STAFF);
    expect(staff.role).toBe("staff");
    const money = Object.values(TOOLS).filter((t) => MONEY_PERMS.includes(t.permission));
    expect(money.length).toBeGreaterThan(8);
    for (const t of money) {
      expect(can(staff.role, t.permission), t.name).toBe(false);
      if (t.kind === "read") expect(runReadTool(staff, t.name, {}).ok, t.name).toBe(false);
    }
  });

  it("no data tool Staff can use returns a money figure (admins' versions do)", () => {
    const staff = ctxFor(N93_STAFF);
    const owner = ctxFor(N93_OWNER);
    let ran = 0;
    let ownerSawMoney = 0;
    for (const t of Object.values(TOOLS)) {
      if (t.kind !== "read" || !can(staff.role, t.permission)) continue;
      for (const args of ARG_CANDIDATES()) {
        const r = runReadTool(staff, t.name, args);
        if (!r.ok) continue;
        ran++;
        const json = JSON.stringify(r.data);
        expect(json, `${t.name} ${JSON.stringify(args)} → ${json.match(MONEY)?.[0]}`).not.toMatch(MONEY);
        const o = runReadTool(owner, t.name, args);
        if (o.ok && MONEY.test(JSON.stringify(o.data))) ownerSawMoney++;
      }
    }
    expect(ran).toBeGreaterThan(15);
    expect(ownerSawMoney).toBeGreaterThan(0); // the check really does spot money when it's there
  });

  it("money questions to the built-in assistant get no figures", async () => {
    const qs = [
      "How much is Sophie Mackay's kitchen worth?", "What's the quote for the loft?", "Who owes us money?", "What's our profit on the kitchen?",
      "What did the materials cost on the extension?", "Show me unpaid invoices", "What's the deposit on the loft?", "How much have we been paid this month?",
      "What's our day rate?", "What's the margin on the extension?", "What's left to pay on Sophie Mackay's kitchen?", "Hear today's briefing",
    ];
    for (const q of qs) {
      const c = await new Chat(ctxFor(N93_STAFF)).say(q);
      expect(c.text, q).not.toMatch(/£\s?\d/);
    }
  });

  it("with the Claude engine: money tools aren't offered, and a money tool the model tries anyway is refused", async () => {
    const seen: Req[] = [];
    fakeClaude([call("get_job_billing", { job_id: "n93_job_kitchen_crawley" }), call("get_money_owed", {}), say("I can't see prices.")], seen);
    const c = await new Chat(ctxFor(N93_STAFF)).say("How much does Sophie Mackay still owe on the kitchen?");
    const offered = seen[0].tools.map((t) => t.name);
    // The background Bob gives Claude about the business holds no money either: none of the
    // business's real job values, and no £ figures beyond the fixed "£750" wording example.
    const background = seen[0].system.replace(/"Seven-fifty" for a price means £750\./, "") + JSON.stringify(seen[0].messages);
    expect(background).not.toMatch(/£\s?\d/);
    const values = buildSnapshot(ctxFor(N93_OWNER)).jobs.map((j) => j.quotedValue).filter((v) => v >= 1000);
    expect(values.length).toBeGreaterThan(3);
    for (const v of values) for (const shown of [String(v), v.toLocaleString("en-GB")]) expect(background, shown).not.toContain(shown);
    for (const name of ["get_job_billing", "get_money_owed", "list_quotes", "save_invoice_draft", "record_payment", "create_invoice"]) expect(offered, name).not.toContain(name);
    // What went back to the model after its attempts: refusals, no figures.
    const results = JSON.stringify(seen.slice(1).map((r) => r.messages.at(-1)));
    expect(results).not.toMatch(/£\s?\d|"amount"\s*:\s*[1-9]/);
    expect(results).toMatch(/access|not available|unknown|isn't|not allowed/i);
    expect(c.text).not.toMatch(/£\s?\d/);
  });
});
