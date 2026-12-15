/**
 * One application, configured per workspace. Flooring-specific functionality
 * (deliveries, waste collection, Fitter/Delivery/Waste team categories) belongs
 * to workspaces set up with project logistics. A builder workspace such as
 * Ninety3 (fictional copy here) must not see it anywhere — including Ask Bob,
 * API responses and saves — and its owner cannot switch it on.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { Chat, ctxFor, flatSystem, freshDb, N93_OWNER, N93_OFFICE } from "./helpers";
import { setClaudeClientForTests, systemBlocks } from "@/server/bob/claude";
import { runReadTool } from "@/server/bob/tools";
import { setPilotFeature } from "@/server/services/estimates";
import { createPerson, listPeople, updatePerson } from "@/server/services/team";
import { addDays } from "@/lib/dates";
import { todayKey } from "@/lib/utils";

const savedKey = process.env.ANTHROPIC_API_KEY;
const savedAdmins = process.env.BOB_PLATFORM_ADMINS;
beforeEach(() => {
  delete process.env.BOB_DEMO_ORGS;
  freshDb();
});
afterEach(() => {
  setClaudeClientForTests(null);
  if (savedKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = savedKey;
  if (savedAdmins === undefined) delete process.env.BOB_PLATFORM_ADMINS;
  else process.env.BOB_PLATFORM_ADMINS = savedAdmins;
});
afterAll(() => {
  delete process.env.BOB_DEMO_ORGS;
  freshDb();
});

const promptText = (email: string) => systemBlocks(ctxFor(email)).map((b) => b.text).join("\n");

describe("Feature isolation — builder workspace (logistics off)", () => {
  it("is off for Ninety3 by default", () => {
    expect(ctxFor(N93_OWNER).org.features?.projectLogistics).toBeFalsy();
  });

  it("Ask Bob's instructions never mention deliveries, waste collection or installations", () => {
    const text = promptText(N93_OWNER);
    expect(text).not.toMatch(/get_logistics|waste collection|installation/i);
  });

  it("get_logistics is not offered to Claude and is refused if called by name", async () => {
    const r = runReadTool(ctxFor(N93_OWNER), "get_logistics", { from: todayKey(), to: addDays(todayKey(), 7) });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/isn't switched on/);

    process.env.ANTHROPIC_API_KEY = "test";
    const seen: { tools?: { name: string }[] }[] = [];
    setClaudeClientForTests(() => ({ beta: { messages: { create: async (req: unknown) => (seen.push(flatSystem(req as { system?: unknown }) as never), { model: "claude-opus-5-5", usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: "end_turn", content: [{ type: "text", text: "OK." }] }) } } }) as never);
    await new Chat(ctxFor(N93_OWNER)).say("What's on next week?");
    expect(seen.length).toBeGreaterThan(0);
    const names = (seen[0].tools ?? []).map((t) => t.name);
    expect(names).toContain("get_schedule");
    expect(names).not.toContain("get_logistics");
  });

  it("the built-in assistant doesn't answer delivery or collection questions as logistics", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const chat = new Chat(ctxFor(N93_OWNER));
    await chat.say("Who is delivering tomorrow?");
    expect(chat.text).not.toMatch(/material delivery|waste collection/i);
    await chat.say("Which collections are scheduled this week?");
    expect(chat.text).not.toMatch(/waste collection/i);
  });

  it("schedule results call ordinary bookings project work, never installation", () => {
    const r = runReadTool(ctxFor(N93_OWNER), "get_schedule", { from: todayKey(), to: addDays(todayKey(), 13) });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.data)).not.toMatch(/installation|waste_collection|"delivery"/);
  });

  it("team categories can't be saved through the server, and aren't returned by Ask Bob", () => {
    const owner = ctxFor(N93_OWNER);
    const created = createPerson(owner, { name: "Imaginary Labourer", kind: "employee", responsibilities: ["fitter", "delivery"] });
    expect(created.ok).toBe(true);
    const id = created.ok ? created.value.id : "";
    expect(listPeople(owner).find((p) => p.id === id)!.responsibilities ?? []).toEqual([]);
    expect(updatePerson(owner, id, { name: "Imaginary Labourer", kind: "employee", responsibilities: ["waste"] }).ok).toBe(true);
    expect(listPeople(owner).find((p) => p.id === id)!.responsibilities ?? []).toEqual([]);
    const team = runReadTool(owner, "list_team", {});
    expect(JSON.stringify(team.data)).not.toMatch(/responsibilities/);
  });

  it("the workspace owner can't switch logistics on; staff can't change it at all", () => {
    const r = setPilotFeature(ctxFor(N93_OWNER), "projectLogistics", true);
    expect(r.ok).toBe(false);
    expect(ctxFor(N93_OWNER).org.features?.projectLogistics).toBeFalsy();
    expect(setPilotFeature(ctxFor(N93_OFFICE), "projectLogistics", true).ok).toBe(false);
    // Switching it off (already off) is harmless, and other pilot features are unaffected.
    expect(setPilotFeature(ctxFor(N93_OWNER), "projectLogistics", false).ok).toBe(true);
  });

  it("Cresaro (platform admin) can switch it on for a workspace that needs it", () => {
    process.env.BOB_PLATFORM_ADMINS = N93_OWNER; // stands in for a Cresaro account in this fictional copy
    expect(setPilotFeature(ctxFor(N93_OWNER), "projectLogistics", true).ok).toBe(true);
    expect(ctxFor(N93_OWNER).org.features?.projectLogistics).toBe(true);
  });
});

describe("Feature isolation — flooring workspace (logistics on)", () => {
  beforeEach(() => {
    process.env.BOB_DEMO_ORGS = "oakline";
    freshDb();
  });

  it("keeps the logistics instructions, tool and categories", () => {
    const ctx = ctxFor("matt@oakline.example");
    expect(promptText("matt@oakline.example")).toMatch(/get_logistics/);
    expect(runReadTool(ctx, "get_logistics", { from: todayKey(), to: addDays(todayKey(), 30) }).ok).toBe(true);
    expect(JSON.stringify(runReadTool(ctx, "list_team", {}).data)).toMatch(/responsibilities/);
    const created = createPerson(ctx, { name: "Imaginary Fitter", kind: "employee", responsibilities: ["fitter"] });
    expect(created.ok && created.value.responsibilities).toEqual(["fitter"]);
  });
});
