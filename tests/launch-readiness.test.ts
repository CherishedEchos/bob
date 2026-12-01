/**
 * First customer launch: two co-owners with identical permissions plus a
 * temporary Cresaro owner, removing a co-owner safely, password resets, and
 * branded system emails. Fictional people and emails.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { freshDb } from "./helpers";
import { getDb } from "@/server/db";
import { provisionWorkspaces } from "@/server/db/provision";
import { authenticate, contextFromToken } from "@/server/auth/session";
import { completePasswordReset, issueResetToken, requestPasswordReset, resetInfo } from "@/server/auth/reset";
import { can, type Permission } from "@/lib/auth/permissions";
import * as T from "@/server/services/team";
import * as Inv from "@/server/services/invites";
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

function fakeMail() {
  const sent: { to: string[]; subject: string; text: string; html: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ id: `msg_${sent.length}` }), { status: 200 });
  }));
  return sent;
}

function coOwners() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bob-ws-")), "workspaces.json");
  fs.writeFileSync(file, JSON.stringify([{ slug: "co-owners", name: "Co-owner Carpentry", users: [
    { name: "Luke", role: "owner", email: "luke@co-owners.example" },
    { name: "Ryan", role: "owner", email: "ryan@co-owners.example" },
    { name: "Josh", role: "owner", email: "josh@cresaro.example", newLink: true },
  ] }]));
  const r = provisionWorkspaces(getDb(), file);
  const accept = (email: string, password: string) => session(ok(T.acceptInvite(r.invites.find((i) => i.email === email)!.path.split("/").pop()!, { password })).token);
  return { file, r, luke: accept("luke@co-owners.example", "luke-test-pass"), ryan: accept("ryan@co-owners.example", "ryan-test-pass"), josh: accept("josh@cresaro.example", "josh-test-pass") };
}

beforeEach(() => {
  freshDb();
  process.env.BOB_MAIL_TRANSPORT = "resend";
  process.env.RESEND_API_KEY = "test-key";
  process.env.BOB_MAIL_FROM = "Bob <invites@bob.test>";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.BOB_MAIL_TRANSPORT;
  delete process.env.RESEND_API_KEY;
  delete process.env.BOB_MAIL_FROM;
});

describe("Co-owners", () => {
  it("gives Luke and Ryan the same owner role in the same workspace, with every permission", () => {
    const { luke, ryan, josh } = coOwners();
    expect(luke.orgId).toBe(ryan.orgId);
    expect(josh.orgId).toBe(luke.orgId);
    expect([luke.role, ryan.role, josh.role]).toEqual(["owner", "owner", "owner"]);
    const all: Permission[] = ["settings.manage", "team.manage", "jobs.write", "tasks.write", "enquiries.write", "finance.read", "invoices.send", "payments.record", "schedule.manage", "quotes.write"];
    for (const p of all) expect(can(luke.role, p) && can(ryan.role, p)).toBe(true);
  });

  it("prints one fresh link per start for a user with newLink, and none once they've signed up", () => {
    const { file } = coOwners();
    const again = provisionWorkspaces(getDb(), file);
    expect(again.invites).toEqual([]); // everyone has accepted
  });

  it("lets an owner remove a co-owner (e.g. a temporary login), but never themselves or the last owner", () => {
    const { luke, ryan, josh } = coOwners();
    const people = T.listPeople(luke);
    const joshP = people.find((p) => p.name === "Josh")!;
    const lukeP = people.find((p) => p.name === "Luke")!;
    expect(T.revokeAccess(luke, lukeP.id).ok).toBe(false); // not yourself
    ok(T.revokeAccess(luke, joshP.id));
    // Josh is signed out of the business at once.
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND user_id = ?").get(luke.orgId, josh.userId)).toEqual({ n: 0 });
    expect(authenticate("josh@cresaro.example", "josh-test-pass").ok).toBe(false);
    // Ryan removing Luke leaves Ryan as the only owner; then Ryan can't be removed by anyone.
    ok(T.revokeAccess(ryan, lukeP.id));
    const ryanP = T.listPeople(ryan).find((p) => p.name === "Ryan")!;
    const r = T.revokeAccess(ryan, ryanP.id);
    expect(r.ok).toBe(false);
  });

  it("an admin can't remove an owner", () => {
    const { luke } = coOwners();
    const db = getDb();
    db.prepare("UPDATE memberships SET role = 'office' WHERE org_id = ? AND user_id = ?").run(luke.orgId, luke.userId);
    const asAdmin = { ...luke, role: "office" as const };
    const ryanP = T.listPeople(asAdmin).find((p) => p.name === "Ryan")!;
    const r = T.revokeAccess(asAdmin, ryanP.id);
    expect(r.ok).toBe(false);
  });

  it("either owner can invite an employee, who gets a branded email with a single-use link", async () => {
    const sent = fakeMail();
    const { ryan } = coOwners();
    const inv = ok(await Inv.inviteSomeone(ryan, { name: "Sam Joiner", email: "sam@crew.example", kind: "employee", origin: ORIGIN }));
    expect(inv.emailStatus).toBe("sent");
    expect(sent[0].to).toEqual(["sam@crew.example"]);
    expect(sent[0].subject).toBe("Ryan has invited you to Co-owner Carpentry on Bob");
    expect(sent[0].html).toContain(`${ORIGIN}/icons/icon-192.png`);
    expect(sent[0].html).toContain(`${ORIGIN}/invite/`);
    expect(sent[0].text).toContain(`${ORIGIN}/invite/`);
    // Resending replaces the link: the first stops working.
    const again = ok(await Inv.resendInvite(ryan, { personId: inv.personId, origin: ORIGIN }));
    expect(T.inviteInfo(inv.path.split("/").pop()!).state).toBe("revoked");
    const s = session(ok(T.acceptInvite(again.path.split("/").pop()!, { password: "sam-test-pass" })).token);
    expect(s.role).toBe("staff"); // new invites default to Staff
    expect(T.acceptInvite(again.path.split("/").pop()!, { password: "sam-test-pass" }).ok).toBe(false);
  });
});

describe("Password reset", () => {
  it("emails a single-use, expiring link that changes the password and signs out other sessions", async () => {
    const sent = fakeMail();
    const { luke } = coOwners();
    const before = authenticate("luke@co-owners.example", "luke-test-pass");
    expect(before.ok).toBe(true);
    expect(await requestPasswordReset("Luke@Co-Owners.example", ORIGIN, "1.2.3.4")).toBe("sent");
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("Reset your Bob password");
    const link = sent[0].text.match(/https:\/\/bob\.test\/reset-password\/(\S+)/)![1];
    expect(resetInfo(link)).toEqual({ valid: true, email: "luke@co-owners.example" });
    // Too short a password is refused and the link still works.
    expect(completePasswordReset(link, "short").ok).toBe(false);
    const done = completePasswordReset(link, "a-brand-new-pass");
    expect(done.ok).toBe(true);
    // Old sessions are gone, old password fails, new one works, link is used up.
    if (before.ok) expect(contextFromToken(before.token)).toBeNull();
    expect(authenticate("luke@co-owners.example", "luke-test-pass").ok).toBe(false);
    expect(authenticate("luke@co-owners.example", "a-brand-new-pass").ok).toBe(true);
    expect(completePasswordReset(link, "another-new-pass").ok).toBe(false);
    expect(resetInfo(link).valid).toBe(false);
    // The stored email never contains the link.
    const stored = getDb().prepare("SELECT body FROM outbox WHERE kind = 'password_reset'").get() as { body: string };
    expect(stored.body).not.toContain(link);
    expect(luke.orgId).toBeTruthy();
  });

  it("says nothing about unknown emails, rate limits, and a newer link cancels the older one", async () => {
    const sent = fakeMail();
    coOwners();
    expect(await requestPasswordReset("nobody@nowhere.example", ORIGIN, "5.5.5.5")).toBe("no_account");
    expect(sent).toHaveLength(0);
    for (let i = 0; i < 3; i++) expect(await requestPasswordReset("ryan@co-owners.example", ORIGIN, "5.5.5.6")).toBe("sent");
    expect(await requestPasswordReset("ryan@co-owners.example", ORIGIN, "5.5.5.6")).toBe("rate_limited");
    const links = sent.map((m) => m.text.match(/reset-password\/(\S+)/)![1]);
    expect(resetInfo(links[0]).valid).toBe(false);
    expect(resetInfo(links[2]).valid).toBe(true);
  });

  it("doesn't send when email isn't set up; Cresaro's hand-made link works the same way", async () => {
    delete process.env.BOB_MAIL_TRANSPORT;
    const sent = fakeMail();
    const { ryan } = coOwners();
    expect(await requestPasswordReset("ryan@co-owners.example", ORIGIN, "6.6.6.6")).toBe("email_off");
    expect(sent).toHaveLength(0);
    const { token } = issueResetToken(ryan.userId, "cresaro-shell");
    expect(completePasswordReset(token, "ryans-new-pass").ok).toBe(true);
    expect(authenticate("ryan@co-owners.example", "ryans-new-pass").ok).toBe(true);
  });

  it("refuses expired links", () => {
    const { ryan } = coOwners();
    const { token } = issueResetToken(ryan.userId);
    getDb().prepare("UPDATE password_resets SET expires_at = ?").run(new Date(Date.now() - 1000).toISOString());
    expect(resetInfo(token).valid).toBe(false);
    expect(completePasswordReset(token, "whatever-pass").ok).toBe(false);
  });
});
