/**
 * First-login welcome: shown once per new person in a live workspace, never in
 * a Cresaro support session or a sample workspace, remembered on the server so
 * it holds across devices. People who already used Bob count as welcomed.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ctxFor, freshDb, N93_OWNER } from "./helpers";
import { getDb, initDb } from "@/server/db";
import { provisionWorkspaces } from "@/server/db/provision";
import { contextFromToken } from "@/server/auth/session";
import { startSupport } from "@/server/auth/support";
import { hashPassword } from "@/server/auth/password";
import { buildSnapshot } from "@/server/services/snapshot";
import { completeWelcome, shouldWelcome } from "@/server/services/welcome";
import * as T from "@/server/services/team";
import * as Inv from "@/server/services/invites";
import type { Ctx } from "@/server/context";

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
const session = (token: string): Ctx => contextFromToken(token)!;

function liveBusiness() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bob-ws-")), "w.json");
  fs.writeFileSync(file, JSON.stringify([{ slug: "welcome-test", name: "Welcome Test Joinery", users: [{ name: "Sam Admin", role: "owner", email: "sam@welcome.example" }] }]));
  const r = provisionWorkspaces(getDb(), file);
  return session(ok(T.acceptInvite(r.invites[0].path.split("/").pop()!, { password: "admin-pass-123" })).token);
}

beforeEach(() => freshDb());
afterEach(() => { delete process.env.BOB_PLATFORM_ADMINS; });

describe("First-login welcome", () => {
  it("a new Admin sees it once; completing it is remembered on the server (any device)", () => {
    const admin = liveBusiness();
    expect(shouldWelcome(admin)).toBe(true);
    expect(buildSnapshot(admin).mode.welcome).toBe(true);
    ok(completeWelcome(admin));
    expect(shouldWelcome(admin)).toBe(false);
    // Any other session (another phone) gets the same answer from the server.
    expect(buildSnapshot(admin).mode.welcome).toBeUndefined();
  });

  it("a new Staff member sees it too", async () => {
    const admin = liveBusiness();
    const sent = ok(await Inv.inviteSomeone(admin, { name: "Pat Staff", email: "pat@welcome.example", kind: "employee", role: "staff", origin: "https://bob.test" }));
    const staff = session(ok(T.acceptInvite(sent.path.split("/").pop()!, { password: "staff-pass-123" })).token);
    expect(staff.role).toBe("staff");
    expect(shouldWelcome(staff)).toBe(true);
  });

  it("never in a Cresaro support session, and completing it there changes nothing", () => {
    const admin = liveBusiness();
    process.env.BOB_PLATFORM_ADMINS = "staff@cresaro.example";
    getDb().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('usr_cs', 'staff@cresaro.example', 'Casey', ?, ?)").run(hashPassword("x-pass-123"), new Date().toISOString());
    getDb().prepare("UPDATE users SET welcomed_at = NULL WHERE id = 'usr_cs'").run();
    const visit = ok(startSupport({ id: "usr_cs", name: "Casey", email: "staff@cresaro.example" }, admin.orgId, "Checking the welcome"));
    const support = session(visit.token);
    expect(shouldWelcome(support)).toBe(false);
    expect(buildSnapshot(support).mode.welcome).toBeUndefined();
    ok(completeWelcome(support));
    expect((getDb().prepare("SELECT welcomed_at FROM users WHERE id = 'usr_cs'").get() as { welcomed_at: string | null }).welcomed_at).toBeNull();
  });

  it("never in sample (demo) workspaces", () => {
    const demo = ctxFor(N93_OWNER);
    expect(shouldWelcome(demo)).toBe(false);
  });

  it("on upgrade: people already in a live business count as welcomed; demo-only logins and pending invitees don't", async () => {
    const admin = liveBusiness();
    const db = getDb();
    // A login that only has a demo membership (e.g. someone who tried the demo with their real email).
    const demoOrg = (db.prepare("SELECT org_id FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE COALESCE(json_extract(o.config, '$.isDemo'), 0) = 1 LIMIT 1").get() as { org_id: string }).org_id;
    db.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('usr_demo_only', 'demo-only@welcome.example', 'Dee', ?, ?)").run(hashPassword("x-pass-123"), new Date().toISOString());
    db.prepare("INSERT INTO memberships (org_id, user_id, role) VALUES (?, 'usr_demo_only', 'owner')").run(demoOrg);
    // Simulate the upgrade on a database that predates the column.
    db.exec("ALTER TABLE users DROP COLUMN welcomed_at");
    initDb(db);
    const at = (id: string) => (db.prepare("SELECT welcomed_at FROM users WHERE id = ?").get(id) as { welcomed_at: string | null }).welcomed_at;
    expect(at(admin.userId)).not.toBeNull(); // already using the live business
    expect(at("usr_demo_only")).toBeNull(); // will be welcomed on first live sign-in
    // A pending invitation has no login yet, so whoever accepts it is welcomed.
    const sent = ok(await Inv.inviteSomeone(admin, { name: "Robin New", email: "robin@welcome.example", kind: "employee", role: "owner", origin: "https://bob.test" }));
    db.exec("ALTER TABLE users DROP COLUMN welcomed_at");
    initDb(db); // the upgrade runs while the invitation is still pending
    const robin = session(ok(T.acceptInvite(sent.path.split("/").pop()!, { password: "robin-pass-123" })).token);
    expect(robin.role).toBe("owner");
    expect(shouldWelcome(robin)).toBe(true);
  });
});
