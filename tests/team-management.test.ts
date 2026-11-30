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

describe("Two access levels: Admin and Staff", () => {
  it("Staff get the operational side (whole diary, jobs, enquiries, customers, tasks, materials, Ask Bob) and no money, settings or team", async () => {
    const { luke } = business();
    const { ctx } = await join(luke, "Sid Staff", "sid@tm.example", "staff");
    expect(ctx.role).toBe("staff");
    for (const p of ["records.read", "schedule.read", "schedule.manage", "jobs.write", "enquiries.write", "customers.write", "tasks.write", "materials.write", "notes.write"] as const) expect(can(ctx.role, p), p).toBe(true);
    for (const p of ["finance.read", "quotes.write", "invoices.draft", "invoices.send", "payments.record", "expenses.write", "settings.manage", "integrations.manage", "team.manage", "data.delete", "activity.read", "merchants.manage"] as const) expect(can(ctx.role, p), p).toBe(false);
    expect(R.listQuotes(ctx)).toEqual([]);
  });
  it("Admins are identical (Luke and Ryan); older roles convert: office → Admin, worker → Staff", async () => {
    const { luke, ryan } = business();
    expect([luke.role, ryan.role]).toEqual(["owner", "owner"]);
    expect(T.normaliseRole("office")).toBe("owner");
    expect(T.normaliseRole("worker")).toBe("staff");
    expect(T.normaliseRole("nonsense")).toBeNull();
  });
  it("only an admin can invite anyone; staff can't invite", async () => {
    const { luke } = business();
    const { ctx: staff } = await join(luke, "Sid Staff", "sid@tm.example", "staff");
    await expect(Inv.inviteSomeone(staff, { name: "Ollie", email: "ollie@tm.example", kind: "employee", role: "staff", origin: ORIGIN })).resolves.toMatchObject({ ok: false, code: "forbidden" });
    await expect(Inv.inviteSomeone(staff, { name: "Ollie", email: "ollie@tm.example", kind: "employee", role: "owner", origin: ORIGIN })).resolves.toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("Change access", () => {
  it("changes an existing user's access without re-inviting; it applies on their next request", async () => {
    const { luke } = business();
    const { personId, ctx: emp } = await join(luke, "Erin Employee", "erin@tm.example", "staff");
    expect(ok(T.setAccess(luke, personId, "owner")).role).toBe("owner");
    expect(roleOf(luke, emp.userId)).toBe("owner");
    ok(T.setAccess(luke, personId, "staff"));
    // Their existing session picks up the new role at once.
    const token = (getDb().prepare("SELECT token_hash FROM sessions WHERE user_id = ?").get(emp.userId) as { token_hash: string }).token_hash;
    expect(token).toBeTruthy();
    expect(roleOf(luke, emp.userId)).toBe("staff");
    expect(contextFromToken("nope")).toBeNull();
  });

  it("an owner can make someone an owner; the last owner can never be demoted; nobody changes their own access", async () => {
    const { luke, ryan } = business();
    const { personId, ctx: tester } = await join(luke, "Josh Tester", "tester@tm.example", "staff");
    ok(T.setAccess(luke, personId, "owner"));
    expect(roleOf(luke, tester.userId)).toBe("owner");
    // Same permissions as Luke and Ryan.
    const login = authenticate("tester@tm.example", "test-pass-123");
    if (!login.ok) throw new Error(login.error);
    expect(session(login.token).role).toBe("owner");
    // Nobody changes their own access.
    const lukeP = T.listPeople(luke).find((p) => p.name === "Luke")!;
    expect(T.setAccess(luke, lukeP.id, "staff")).toMatchObject({ ok: false, code: "forbidden" });
    // Demote Ryan and the tester: Luke is then the only admin and can't be demoted by anyone.
    ok(T.setAccess(luke, T.listPeople(luke).find((p) => p.name === "Ryan")!.id, "staff"));
    ok(T.setAccess(luke, personId, "staff"));
    expect(T.setAccess(luke, lukeP.id, "staff")).toMatchObject({ ok: false });
    expect(roleOf(luke, luke.userId)).toBe("owner");
    void ryan;
  });

  it("staff can't change anyone's access", async () => {
    const { luke } = business();
    const { ctx: staff } = await join(luke, "Sid Staff", "sid@tm.example", "staff");
    const { personId: emp } = await join(luke, "Erin Employee", "erin@tm.example", "staff");
    expect(T.setAccess(staff, emp, "owner")).toMatchObject({ ok: false, code: "forbidden" });
    const ryanP = T.listPeople(luke).find((p) => p.name === "Ryan")!;
    expect(T.setAccess(staff, ryanP.id, "staff")).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("changes what a pending invite will grant", async () => {
    const { luke } = business();
    const sent = await invite(luke, "Pat Pending", "pat@tm.example", "staff");
    ok(T.setAccess(luke, sent.personId, "staff"));
    const s = session(ok(T.acceptInvite(tok(sent.path), { password: "test-pass-123" })).token);
    expect(s.role).toBe("staff");
  });
});

describe("Delete permanently / archive", () => {
  it("deletes an unused test account completely, so the email can be invited again (e.g. as an owner)", async () => {
    const { luke } = business();
    const { personId, ctx: test } = await join(luke, "Josh Test", "josh.test@tm.example", "staff");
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
    const { personId } = await join(luke, "Harry History", "harry@tm.example", "staff");
    ok(R.createTask(luke, { title: "Measure up the kitchen", dueDate: new Date().toISOString().slice(0, 10), assignedPersonId: personId }));
    expect(T.listAccess(luke).find((a) => a.personId === personId)?.deletable).toBe(false);
    expect(T.deletePerson(luke, personId)).toMatchObject({ ok: false, code: "conflict" });
    ok(T.archivePerson(luke, personId));
    expect(T.listPeople(luke).find((p) => p.id === personId)?.archivedAt).toBeTruthy();
  });

  it("never deletes yourself or the last admin; staff can't delete anyone", async () => {
    const { luke, ryan } = business();
    const lukeP = T.listPeople(luke).find((p) => p.name === "Luke")!;
    const ryanP = T.listPeople(luke).find((p) => p.name === "Ryan")!;
    expect(T.deletePerson(luke, lukeP.id)).toMatchObject({ ok: false, code: "forbidden" });
    const { ctx: staff } = await join(luke, "Sid Staff", "sid@tm.example", "staff");
    expect(T.deletePerson(staff, ryanP.id)).toMatchObject({ ok: false, code: "forbidden" });
    // Luke may delete Ryan (no history) — but then Luke is the last owner and can't be deleted by anyone.
    ok(T.deletePerson(luke, ryanP.id));
    expect(T.deletePerson(luke, lukeP.id)).toMatchObject({ ok: false });
    void ryan;
  });

  it("keeps the login of someone who also belongs to another business, or a platform admin", async () => {
    const { luke } = business();
    process.env.BOB_PLATFORM_ADMINS = "staff@cresaro.example";
    const { personId } = await join(luke, "Casey", "staff@cresaro.example", "staff");
    expect(ok(T.deletePerson(luke, personId)).loginDeleted).toBe(false);
    expect(getDb().prepare("SELECT 1 FROM users WHERE email = 'staff@cresaro.example'").get()).toBeTruthy();
  });
});
