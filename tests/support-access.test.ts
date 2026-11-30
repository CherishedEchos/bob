/**
 * Cresaro support access: platform administrators open a customer's workspace
 * without being a member, every visit is logged in the business's Activity,
 * and they never appear on its team or member lists. Fictional people.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { freshDb } from "./helpers";
import { getDb } from "@/server/db";
import { provisionWorkspaces } from "@/server/db/provision";
import { authenticate, contextFromToken, platformUserFromToken } from "@/server/auth/session";
import { endSupport, leaveTeamForSupport, recentSupportAccess, startSupport, supportWorkspaces } from "@/server/auth/support";
import { hashPassword } from "@/server/auth/password";
import { buildSnapshot } from "@/server/services/snapshot";
import * as T from "@/server/services/team";
import * as R from "@/server/services/records";
import type { Ctx } from "@/server/context";

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
const session = (token: string): Ctx => {
  const c = contextFromToken(token);
  if (!c) throw new Error("no session");
  return c;
};

function setup(users: { name: string; role: "owner" | "office"; email: string }[]) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bob-ws-")), "workspaces.json");
  fs.writeFileSync(file, JSON.stringify([{ slug: "support-test", name: "Support Test Joinery", users }]));
  const r = provisionWorkspaces(getDb(), file);
  const accept = (email: string, password: string) => session(ok(T.acceptInvite(r.invites.find((i) => i.email === email)!.path.split("/").pop()!, { password })).token);
  return { file, r, accept };
}
/** A Cresaro staff login that isn't a member of any business. */
const staff = () => {
  getDb().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('usr_staff', 'staff@cresaro.example', 'Casey', ?, ?)").run(hashPassword("staff-test-pass"), new Date().toISOString());
  return { id: "usr_staff", name: "Casey", email: "staff@cresaro.example" };
};

beforeEach(() => {
  freshDb();
  process.env.BOB_PLATFORM_ADMINS = "staff@cresaro.example";
});
afterEach(() => {
  delete process.env.BOB_PLATFORM_ADMINS;
});

describe("Cresaro support access", () => {
  it("platform admins in the workspaces file get no team login or Team record", () => {
    const { r } = setup([
      { name: "Luke", role: "owner", email: "luke@support-test.example" },
      { name: "Casey", role: "owner", email: "staff@cresaro.example" },
    ]);
    expect(r.invites.map((i) => i.email)).toEqual(["luke@support-test.example"]);
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM people WHERE lower(email) = 'staff@cresaro.example'").get()).toEqual({ n: 0 });
  });

  it("a platform admin with no business signs in to /support, opens a workspace with a reason, and stays off the team", () => {
    const { accept } = setup([{ name: "Luke", role: "owner", email: "luke@support-test.example" }]);
    const luke = accept("luke@support-test.example", "luke-test-pass");
    const me = staff();
    const login = authenticate("staff@cresaro.example", "staff-test-pass");
    expect(login.ok && login.platform).toBe(true);
    if (!login.ok) throw new Error();
    expect(platformUserFromToken(login.token)?.email).toBe("staff@cresaro.example");
    expect(supportWorkspaces(me).map((w) => w.name)).toContain("Support Test Joinery");

    expect(startSupport(me, luke.orgId, "x").ok).toBe(false); // a reason is required
    const s = ok(startSupport(me, luke.orgId, "Luke asked for help with prices"));
    const ctx = session(s.token);
    expect(ctx.support).toBe(true);
    expect(ctx.role).toBe("owner");
    expect(ctx.userName).toBe("Casey (Cresaro support)");

    const snap = buildSnapshot(ctx);
    expect(snap.mode.support).toBe(true);
    expect(snap.members.map((m) => m.email)).not.toContain("staff@cresaro.example");
    expect(snap.people.map((p) => p.name)).not.toContain("Casey");
    expect(snap.user.email).toBe("staff@cresaro.example");

    // Changes are attributed to Cresaro support, and the visit is in the business's Activity.
    ok(R.createCustomer(ctx, { name: "Test Customer", phone: "07700 900000" }));
    const acts = (getDb().prepare("SELECT actor, action, summary FROM activity WHERE org_id = ? ORDER BY at").all(luke.orgId) as { actor: string; action: string; summary: string }[]);
    expect(acts.find((a) => a.action === "support.started")?.summary).toContain("Luke asked for help with prices");
    expect(acts.some((a) => a.actor === "Casey (Cresaro support)" && a.action !== "support.started")).toBe(true);

    expect(endSupport(s.token)).toBe(true);
    expect(contextFromToken(s.token)).toBeNull();
    expect(recentSupportAccess()[0]).toMatchObject({ who: "Casey", workspace: "Support Test Joinery", reason: "Luke asked for help with prices", endReason: "Exited" });
  });

  it("access ends at once when someone is removed from BOB_PLATFORM_ADMINS; non-admins can't open support", () => {
    const { accept } = setup([{ name: "Luke", role: "owner", email: "luke@support-test.example" }]);
    const luke = accept("luke@support-test.example", "luke-test-pass");
    const me = staff();
    const s = ok(startSupport(me, luke.orgId, "Checking an import"));
    process.env.BOB_PLATFORM_ADMINS = "someone-else@cresaro.example";
    expect(contextFromToken(s.token)).toBeNull();
    expect(startSupport(me, luke.orgId, "Checking an import").ok).toBe(false);
    expect(startSupport({ id: luke.userId, name: "Luke", email: "luke@support-test.example" }, luke.orgId, "Trying it on").ok).toBe(false);
  });

  it("a platform admin who was added as a co-owner leaves the team (removed from lists) and keeps support access", () => {
    delete process.env.BOB_PLATFORM_ADMINS; // added before they were a platform admin, like a setup login
    const { accept } = setup([
      { name: "Luke", role: "owner", email: "luke@support-test.example" },
      { name: "Casey", role: "owner", email: "staff@cresaro.example" },
    ]);
    const luke = accept("luke@support-test.example", "luke-test-pass");
    const casey = accept("staff@cresaro.example", "staff-test-pass");
    process.env.BOB_PLATFORM_ADMINS = "staff@cresaro.example";
    const me = { id: casey.userId, name: "Casey", email: "staff@cresaro.example" };
    expect(supportWorkspaces(me).find((w) => w.id === luke.orgId)).toMatchObject({ youAreMember: true, yourRole: "owner", owners: 2 });

    expect(ok(leaveTeamForSupport(me, luke.orgId)).removedPerson).toBe("deleted");
    expect(T.listPeople(luke).map((p) => p.name)).toEqual(["Luke"]);
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND user_id = ?").get(luke.orgId, casey.userId)).toEqual({ n: 0 });
    // Their old member session no longer works; signing in now goes to /support.
    const login = authenticate("staff@cresaro.example", "staff-test-pass");
    expect(login.ok && login.platform).toBe(true);
    // Luke keeps full owner rights.
    const lukeLogin = authenticate("luke@support-test.example", "luke-test-pass");
    if (!lukeLogin.ok) throw new Error(lukeLogin.error);
    expect(session(lukeLogin.token).role).toBe("owner");
  });

  it("lets them leave while another owner's setup link is pending (as on launch day)", () => {
    delete process.env.BOB_PLATFORM_ADMINS;
    const { accept } = setup([
      { name: "Luke", role: "owner", email: "luke@support-test.example" },
      { name: "Casey", role: "owner", email: "staff@cresaro.example" },
    ]);
    const casey = accept("staff@cresaro.example", "staff-test-pass");
    process.env.BOB_PLATFORM_ADMINS = "staff@cresaro.example";
    ok(leaveTeamForSupport({ id: casey.userId, name: "Casey", email: "staff@cresaro.example" }, casey.orgId));
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ?").get(casey.orgId)).toEqual({ n: 0 });
  });

  it("never leaves a business without an owner", () => {
    delete process.env.BOB_PLATFORM_ADMINS;
    const { accept } = setup([{ name: "Casey", role: "owner", email: "staff@cresaro.example" }]);
    const casey = accept("staff@cresaro.example", "staff-test-pass");
    process.env.BOB_PLATFORM_ADMINS = "staff@cresaro.example";
    const r = leaveTeamForSupport({ id: casey.userId, name: "Casey", email: "staff@cresaro.example" }, casey.orgId);
    expect(r.ok).toBe(false);
  });
});
