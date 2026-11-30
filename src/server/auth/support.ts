import "server-only";
/**
 * Cresaro support access.
 *
 * Cresaro staff (BOB_PLATFORM_ADMINS) can open any customer's workspace for
 * authorised support WITHOUT being a member of it:
 *  - they don't appear on the business's team, diary, availability, job
 *    assignment or member lists (they have no membership or Team record);
 *  - each visit needs a written reason, lasts at most SUPPORT_HOURS, and is
 *    recorded in support_access_log AND in the business's own Activity, which
 *    the owners can read ("Josh (Cresaro support) opened the workspace: …");
 *  - while inside they act with owner permissions, and everything they change
 *    is recorded under "<name> (Cresaro support)";
 *  - removing someone from BOB_PLATFORM_ADMINS ends their access on the next
 *    request.
 * Nothing here is specific to one person or one customer.
 */
import { getDb } from "@/server/db";
import { uid } from "@/lib/utils";
import { isPlatformAdminEmail, isPlatformAdminUser } from "./platform";
import { randomToken, sha256 } from "./password";
import { contextFromToken } from "./session";

export const SUPPORT_HOURS = 2;
const now = () => new Date().toISOString();

export interface PlatformUser {
  id: string;
  name: string;
  email: string;
}

function activity(orgId: string, actor: string, action: string, summary: string) {
  getDb()
    .prepare("INSERT INTO activity (id, org_id, at, actor, via, action, summary, entity_type, entity_id) VALUES (?, ?, ?, ?, 'system', ?, ?, NULL, NULL)")
    .run(uid("act"), orgId, now(), actor, action, summary);
}

/** The platform administrator behind a normal session (member or support), if any. */
export function platformUserFromSession(token: string | undefined): PlatformUser | null {
  const ctx = contextFromToken(token);
  if (!ctx || !isPlatformAdminUser(ctx.userId)) return null;
  const u = getDb().prepare("SELECT id, name, email FROM users WHERE id = ?").get(ctx.userId) as PlatformUser | undefined;
  return u ?? null;
}

export interface SupportWorkspace {
  id: string;
  name: string;
  live: boolean;
  owners: number;
  members: number;
  createdAt: string;
  /** Owners' setup links not used yet (other than this admin's). */
  pendingOwners: number;
  /** This platform admin is (still) a team member here. */
  youAreMember: boolean;
  yourRole?: string;
}

export function supportWorkspaces(user: PlatformUser): SupportWorkspace[] {
  const db = getDb();
  const orgs = db.prepare("SELECT id, config, created_at FROM orgs ORDER BY created_at").all() as { id: string; config: string; created_at: string }[];
  return orgs
    .map((o) => {
      const cfg = JSON.parse(o.config) as { name: string; dataMode?: string; isDemo?: boolean };
      const counts = db.prepare("SELECT COUNT(*) AS members, SUM(role = 'owner') AS owners FROM memberships WHERE org_id = ?").get(o.id) as { members: number; owners: number | null };
      const mine = db.prepare("SELECT role FROM memberships WHERE org_id = ? AND user_id = ?").get(o.id, user.id) as { role: string } | undefined;
      const pendingOwners = Number((db.prepare("SELECT COUNT(*) AS n FROM invites WHERE org_id = ? AND role = 'owner' AND lower(email) != ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?").get(o.id, user.email.toLowerCase(), now()) as { n: number }).n);
      return { id: o.id, name: cfg.name, live: cfg.dataMode === "live" && !cfg.isDemo, owners: Number(counts.owners ?? 0), pendingOwners, members: Number(counts.members), createdAt: o.created_at, youAreMember: !!mine, yourRole: mine?.role };
    })
    .sort((a, b) => Number(b.live) - Number(a.live) || a.name.localeCompare(b.name));
}

export function recentSupportAccess(limit = 25) {
  return (getDb()
    .prepare("SELECT l.id, l.user_name, l.user_email, l.org_id, l.reason, l.started_at, l.ended_at, l.end_reason, o.config FROM support_access_log l LEFT JOIN orgs o ON o.id = l.org_id ORDER BY l.started_at DESC LIMIT ?")
    .all(limit) as { id: string; user_name: string; user_email: string; org_id: string; reason: string; started_at: string; ended_at: string | null; end_reason: string | null; config: string | null }[]).map((r) => ({
    id: r.id,
    who: r.user_name,
    email: r.user_email,
    workspace: r.config ? (JSON.parse(r.config) as { name: string }).name : r.org_id,
    reason: r.reason,
    startedAt: r.started_at,
    endedAt: r.ended_at ?? undefined,
    endReason: r.end_reason ?? undefined,
  }));
}

export type SupportResult<T> = { ok: true; value: T } | { ok: false; error: string; status: number };

/** Open a workspace for support. Returns a normal session token marked as support. */
export function startSupport(user: PlatformUser, orgIdInput: unknown, reasonInput: unknown): SupportResult<{ token: string; expires: Date; orgName: string }> {
  if (!isPlatformAdminEmail(user.email)) return { ok: false, error: "Only Cresaro platform administrators can open support access.", status: 403 };
  const orgId = typeof orgIdInput === "string" ? orgIdInput : "";
  const reason = typeof reasonInput === "string" ? reasonInput.trim().replace(/\s+/g, " ") : "";
  if (reason.length < 5) return { ok: false, error: "Say why you need access (for example, the support request you're answering).", status: 422 };
  if (reason.length > 300) return { ok: false, error: "Keep the reason under 300 characters.", status: 422 };
  const db = getDb();
  const org = db.prepare("SELECT config FROM orgs WHERE id = ?").get(orgId) as { config: string } | undefined;
  if (!org) return { ok: false, error: "Workspace not found.", status: 404 };
  const orgName = (JSON.parse(org.config) as { name: string }).name;
  const token = randomToken();
  const expires = new Date(Date.now() + SUPPORT_HOURS * 3_600_000);
  const logId = uid("sup");
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO support_access_log (id, user_id, user_email, user_name, org_id, reason, session_hash, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(logId, user.id, user.email, user.name, orgId, reason, sha256(token), now());
    db.prepare("INSERT INTO sessions (token_hash, user_id, org_id, created_at, expires_at, support_log_id) VALUES (?, ?, ?, ?, ?, ?)").run(sha256(token), user.id, orgId, now(), expires.toISOString(), logId);
    activity(orgId, `${user.name} (Cresaro support)`, "support.started", `Cresaro support (${user.name}) opened the workspace for up to ${SUPPORT_HOURS} hours. Reason: ${reason}`);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  console.log(`[bob] Support access: ${user.email} opened "${orgName}" (${orgId}).`);
  return { ok: true, value: { token, expires, orgName } };
}

/** End a support session (Exit support, or signing out). Safe to call with any token. */
export function endSupport(token: string | undefined, why = "Exited"): boolean {
  if (!token) return false;
  const db = getDb();
  const s = db.prepare("SELECT s.org_id, s.support_log_id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?").get(sha256(token)) as { org_id: string; support_log_id: string | null; name: string } | undefined;
  if (!s?.support_log_id) return false;
  db.prepare("UPDATE support_access_log SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL").run(now(), why, s.support_log_id);
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
  activity(s.org_id, `${s.name} (Cresaro support)`, "support.ended", `Cresaro support (${s.name}) left the workspace`);
  return true;
}

/**
 * A platform administrator who was added to a business as a team member
 * (e.g. while setting it up) steps out of the team and keeps support access
 * instead: their membership goes, and their Team record is removed (or
 * archived, if it's on any booking or time off). Never leaves a business
 * without an owner.
 */
export function leaveTeamForSupport(user: PlatformUser, orgIdInput: unknown): SupportResult<{ removedPerson: "deleted" | "archived" | "none" }> {
  if (!isPlatformAdminEmail(user.email)) return { ok: false, error: "Only Cresaro platform administrators can do this.", status: 403 };
  const orgId = typeof orgIdInput === "string" ? orgIdInput : "";
  const db = getDb();
  const mine = db.prepare("SELECT role FROM memberships WHERE org_id = ? AND user_id = ?").get(orgId, user.id) as { role: string } | undefined;
  const person = db.prepare("SELECT id, name FROM people WHERE org_id = ? AND (user_id = ? OR lower(email) = ?)").get(orgId, user.id, user.email.toLowerCase()) as { id: string; name: string } | undefined;
  if (!mine && !person) return { ok: false, error: "You're not on this business's team.", status: 404 };
  if (mine?.role === "owner") {
    const others = Number((db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND role = 'owner' AND user_id != ?").get(orgId, user.id) as { n: number }).n);
    // An owner's unused setup link counts: it can always be reissued (newLink), so the business is never locked out.
    const pending = Number((db.prepare("SELECT COUNT(*) AS n FROM invites WHERE org_id = ? AND role = 'owner' AND lower(email) != ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?").get(orgId, user.email.toLowerCase(), now()) as { n: number }).n);
    if (!others && !pending) return { ok: false, error: "This business has no other owner, and no owner setup link waiting. Add its owner to BOB_WORKSPACES_FILE first.", status: 409 };
  }
  let removedPerson: "deleted" | "archived" | "none" = "none";
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM memberships WHERE org_id = ? AND user_id = ?").run(orgId, user.id);
    db.prepare("DELETE FROM sessions WHERE org_id = ? AND user_id = ? AND support_log_id IS NULL").run(orgId, user.id);
    db.prepare("UPDATE calendar_feeds SET revoked_at = ? WHERE org_id = ? AND user_id = ? AND revoked_at IS NULL").run(now(), orgId, user.id);
    if (person) {
      db.prepare("UPDATE invites SET revoked_at = ? WHERE org_id = ? AND person_id = ? AND accepted_at IS NULL AND revoked_at IS NULL").run(now(), orgId, person.id);
      const booked = db.prepare("SELECT 1 FROM bookings WHERE org_id = ? AND person_ids LIKE ? LIMIT 1").get(orgId, `%"${person.id}"%`);
      const off = db.prepare("SELECT 1 FROM absences WHERE org_id = ? AND person_id = ? LIMIT 1").get(orgId, person.id);
      if (booked || off) {
        db.prepare("UPDATE people SET user_id = NULL, archived_at = COALESCE(archived_at, ?) WHERE org_id = ? AND id = ?").run(now(), orgId, person.id);
        removedPerson = "archived";
      } else {
        db.prepare("DELETE FROM people WHERE org_id = ? AND id = ?").run(orgId, person.id);
        removedPerson = "deleted";
      }
    }
    activity(orgId, `${user.name} (Cresaro)`, "support.left_team", `${user.name} (Cresaro) is no longer on the team. Cresaro can still open the workspace for support, and each visit is recorded here.`);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { ok: true, value: { removedPerson } };
}
