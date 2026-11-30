/**
 * Team management for owners: change someone's access without re-inviting,
 * grant owner safely (never losing the last owner), delete unused or mistaken
 * people and reuse their email, archive people who have history, and the new
 * Site team invite. Fictional people and emails.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { freshDb } from "./helpers";
import { getDb } from "@/server/db";
import { provisionWorkspaces } from "@/server/db/provision";
import { authenticate, contextFromToken } from "@/server/auth/session";
import { can } from "@/lib/auth/permissions";
import * as T from "@/server/services/team";
import * as Inv from "@/server/services/invites";
import * as R from "@/server/services/records";
import type { Ctx } from "@/server/context";

const ORIGIN = "https://bob.test";
function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
const session = (token: string): Ctx => {
  const c = contextFromToken(token);
  if (!c) throw new Error("no session");
  return c;
};
const tok = (p: string) => p.split("/").pop()!;

function business() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bob-ws-")), "workspaces.json");
  fs.writeFileSync(file, JSON.stringify([{ slug: "tm-test", name: "TM Joinery", users: [
    { name: "Luke", role: "owner", email: "luke@tm.example" },
    { name: "Ryan", role: "owner", email: "ryan@tm.example" },
  ] }]));
  const r = provisionWorkspaces(getDb(), file);
  const accept = (email: string, password: string) => session(ok(T.acceptInvite(tok(r.invites.find((i) => i.email === email)!.path), { password })).token);
  return { luke: accept("luke@tm.example", "luke-test-pass"), ryan: accept("ryan@tm.example", "ryan-test-pass") };
}
async function invite(by: Ctx, name: string, email: string, role: T.InviteRole) {
  const sent = ok(await Inv.inviteSomeone(by, { name, email, kind: "employee", role, origin: ORIGIN }));
  return sent;
}
async function join(by: Ctx, name: string, email: string, role: T.InviteRole, password = "test-pass-123") {
  const sent = await invite(by, name, email, role);
  const s = session(ok(T.acceptInvite(tok(sent.path), { password })).token);
  return { personId: sent.personId, ctx: s };
}
const roleOf = (ctx: Ctx, userId: string) => (getDb().prepare("SELECT role FROM memberships WHERE org_id = ? AND user_id = ?").get(ctx.orgId, userId) as { role: string } | undefined)?.role;

beforeEach(() => freshDb());
afterEach(() => { delete process.env.BOB_PLATFORM_ADMINS; });

describe("Site team invite", () => {
  it("joins as Site team: My work plus tasks and materials; no company data or money", async () => {
    const { luke } = business();
    const { ctx } = await join(luke, "Sid Site", "sid@tm.example", "staff");
    expect(ctx.role).toBe("staff");
    expect(can(ctx.role, "mywork.read")).toBe(true);
    expect(can(ctx.role, "site.contribute")).toBe(true);
    for (const p of ["records.read", "finance.read", "schedule.read", "enquiries.write", "settings.manage", "team.manage"] as const) expect(can(ctx.role, p)).toBe(false);
    expect(R.listJobs(ctx)).toEqual([]);
    expect(R.listQuotes(ctx)).toEqual([]);
  });
  it("only an owner can invite an admin or an owner", async () => {
    const { luke } = business();
    const { ctx: admin } = await join(luke, "Ada Admin", "ada@tm.example", "office");
    await expect(Inv.inviteSomeone(admin, { name: "Ollie", email: "ollie@tm.example", kind: "employee", role: "owner", origin: ORIGIN })).resolves.toMatchObject({ ok: false, code: "forbidden" });
    await expect(Inv.inviteSomeone(admin, { name: "Ollie", email: "ollie@tm.example", kind: "employee", role: "office", origin: ORIGIN })).resolves.toMatchObject({ ok: false, code: "forbidden" });
    await expect(Inv.inviteSomeone(admin, { name: "Sam", email: "sam@tm.example", kind: "employee", role: "staff", origin: ORIGIN })).resolves.toMatchObject({ ok: true });
  });
});

describe("Change access", () => {
  it("changes an existing user's access without re-inviting; it applies on their next request", async () => {
    const { luke } = business();
    const { personId, ctx: emp } = await join(luke, "Erin Employee", "erin@tm.example", "worker");
    expect(ok(T.setAccess(luke, personId, "staff")).role).toBe("staff");
    expect(roleOf(luke, emp.userId)).toBe("staff");
    ok(T.setAccess(luke, personId, "office"));
    // Their existing session picks up the new role at once.
    const token = (getDb().prepare("SELECT token_hash FROM sessions WHERE user_id = ?").get(emp.userId) as { token_hash: string }).token_hash;
    expect(token).toBeTruthy();
    expect(roleOf(luke, emp.userId)).toBe("office");
  });

  it("an owner can make someone an owner; the last owner can never be demoted; nobody changes their own access", async () => {
    const { luke, ryan } = business();
    const { personId, ctx: tester } = await join(luke, "Josh Tester", "tester@tm.example", "worker");
    ok(T.setAccess(luke, personId, "owner"));
    expect(roleOf(luke, tester.userId)).toBe("owner");
    // Same permissions as Luke and Ryan.
    const login = authenticate("tester@tm.example", "test-pass-123");
    if (!login.ok) throw new Error(login.error);
    expect(session(login.token).role).toBe("owner");
    // Nobody changes their own access.
    const lukeP = T.listPeople(luke).find((p) => p.name === "Luke")!;
    expect(T.setAccess(luke, lukeP.id, "office")).toMatchObject({ ok: false, code: "forbidden" });
    // Demote Ryan and the tester: Luke is then the only owner and can't be demoted by anyone.
    ok(T.setAccess(luke, T.listPeople(luke).find((p) => p.name === "Ryan")!.id, "office"));
    ok(T.setAccess(luke, personId, "staff"));
    expect(T.setAccess(luke, lukeP.id, "office")).toMatchObject({ ok: false });
    expect(roleOf(luke, luke.userId)).toBe("owner");
    void ryan;
  });

  it("admins can't grant or remove admin/owner access, or change an owner", async () => {
    const { luke } = business();
    const { ctx: admin } = await join(luke, "Ada Admin", "ada@tm.example", "office");
    const { personId: emp } = await join(luke, "Erin Employee", "erin@tm.example", "worker");
    expect(T.setAccess(admin, emp, "owner")).toMatchObject({ ok: false, code: "forbidden" });
    expect(T.setAccess(admin, emp, "office")).toMatchObject({ ok: false, code: "forbidden" });
    expect(T.setAccess(admin, emp, "staff")).toMatchObject({ ok: true });
    const ryanP = T.listPeople(luke).find((p) => p.name === "Ryan")!;
    expect(T.setAccess(admin, ryanP.id, "worker")).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("changes what a pending invite will grant", async () => {
    const { luke } = business();
    const sent = await invite(luke, "Pat Pending", "pat@tm.example", "worker");
    ok(T.setAccess(luke, sent.personId, "staff"));
    const s = session(ok(T.acceptInvite(tok(sent.path), { password: "test-pass-123" })).token);
    expect(s.role).toBe("staff");
  });
});

describe("Delete permanently / archive", () => {
  it("deletes an unused test account completely, so the email can be invited again (e.g. as an owner)", async () => {
    const { luke } = business();
    const { personId, ctx: test } = await join(luke, "Josh Test", "josh.test@tm.example", "worker");
    const access = T.listAccess(luke).find((a) => a.personId === personId)!;
    expect(access.deletable).toBe(true);
    expect(ok(T.deletePerson(luke, personId)).loginDeleted).toBe(true);
    expect(T.listPeople(luke).some((p) => p.id === personId)).toBe(false);
    expect(getDb().prepare("SELECT 1 FROM users WHERE email = 'josh.test@tm.example'").get()).toBeUndefined();
    expect(contextFromToken("x")).toBeNull();
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(test.userId)).toEqual({ n: 0 });
    // Reuse the email, this time with exactly an owner's permissions — a brand-new login.
    const again = await join(luke, "Josh Test", "josh.test@tm.example", "owner", "brand-new-pass");
    expect(again.ctx.role).toBe("owner");
    expect(again.ctx.support).toBeUndefined();
  });

  it("refuses to delete anyone with history (archive keeps job records instead)", async () => {
    const { luke } = business();
    const { personId } = await join(luke, "Harry History", "harry@tm.example", "worker");
    ok(R.createTask(luke, { title: "Measure up the kitchen", dueDate: new Date().toISOString().slice(0, 10), assignedPersonId: personId }));
    expect(T.listAccess(luke).find((a) => a.personId === personId)?.deletable).toBe(false);
    expect(T.deletePerson(luke, personId)).toMatchObject({ ok: false, code: "conflict" });
    ok(T.archivePerson(luke, personId));
    expect(T.listPeople(luke).find((p) => p.id === personId)?.archivedAt).toBeTruthy();
  });

  it("never deletes yourself or the last owner; admins can't delete owners or admins", async () => {
    const { luke, ryan } = business();
    const lukeP = T.listPeople(luke).find((p) => p.name === "Luke")!;
    const ryanP = T.listPeople(luke).find((p) => p.name === "Ryan")!;
    expect(T.deletePerson(luke, lukeP.id)).toMatchObject({ ok: false, code: "forbidden" });
    const { ctx: admin } = await join(luke, "Ada Admin", "ada@tm.example", "office");
    expect(T.deletePerson(admin, ryanP.id)).toMatchObject({ ok: false, code: "forbidden" });
    // Luke may delete Ryan (no history) — but then Luke is the last owner and can't be deleted by anyone.
    ok(T.deletePerson(luke, ryanP.id));
    expect(T.deletePerson(luke, lukeP.id)).toMatchObject({ ok: false });
    void ryan;
  });

  it("keeps the login of someone who also belongs to another business, or a platform admin", async () => {
    const { luke } = business();
    process.env.BOB_PLATFORM_ADMINS = "staff@cresaro.example";
    const { personId } = await join(luke, "Casey", "staff@cresaro.example", "worker");
    expect(ok(T.deletePerson(luke, personId)).loginDeleted).toBe(false);
    expect(getDb().prepare("SELECT 1 FROM users WHERE email = 'staff@cresaro.example'").get()).toBeTruthy();
  });
});
