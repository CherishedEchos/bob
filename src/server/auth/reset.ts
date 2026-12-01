import "server-only";
/**
 * "Forgotten your password?"
 *
 *  - Ask: anyone can ask for a reset link for an email. The answer is always
 *    the same, so the form never reveals whether an email has a Bob login.
 *  - The link is emailed (src/server/mail.ts). It's random (256-bit), only its
 *    SHA-256 is stored, it works once, and it expires after RESET_MINUTES.
 *    Asking again cancels any earlier unused link.
 *  - Rate limited: a few requests per email per hour, and per address (IP).
 *  - Choosing a new password signs that login out everywhere else, then signs
 *    this browser in.
 *  - Sample (demo) workspaces never send email.
 *
 * When email isn't set up on the server, Cresaro can make a link by hand with
 * scripts/reset-link.cjs in the Render Shell (see docs/LIVE-DEPLOYMENT.md).
 */
import { getDb } from "@/server/db";
import { passwordResetEmail, sendSystemEmail, mailTransport } from "@/server/mail";
import { hashPassword, randomToken, sha256 } from "./password";
import { createPlatformSession, createSession, membershipsFor, type LoginResult } from "./session";
import { isPlatformAdminEmail } from "./platform";

export const RESET_MINUTES = 60;
const PER_EMAIL_PER_HOUR = 3;
const PER_IP_PER_15_MIN = 10;

const now = () => new Date().toISOString();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A simple fixed-window counter in login_attempts (shared with sign-in). True when over the limit. */
function overLimit(key: string, max: number, windowMin: number): boolean {
  const db = getDb();
  const row = db.prepare("SELECT count, window_start FROM login_attempts WHERE key = ?").get(key) as { count: number; window_start: string } | undefined;
  if (!row || Date.now() - new Date(row.window_start).getTime() > windowMin * 60_000) {
    db.prepare("INSERT INTO login_attempts (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start").run(key, now());
    return false;
  }
  if (row.count >= max) return true;
  db.prepare("UPDATE login_attempts SET count = count + 1 WHERE key = ?").run(key);
  return false;
}

/** Issue a reset link for a user (cancels earlier unused ones). Returns the raw token: send it, never store it. */
export function issueResetToken(userId: string, createdBy = "self"): { token: string; expiresAt: string } {
  const db = getDb();
  const token = randomToken();
  const expiresAt = new Date(Date.now() + RESET_MINUTES * 60_000).toISOString();
  db.prepare("UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL").run(now(), userId);
  db.prepare("INSERT INTO password_resets (token_hash, user_id, created_at, expires_at, created_by) VALUES (?, ?, ?, ?, ?)").run(sha256(token), userId, now(), expiresAt, createdBy);
  return { token, expiresAt };
}

export type ResetRequestOutcome = "sent" | "no_account" | "rate_limited" | "email_off" | "failed";

/**
 * Ask for a reset link. The caller shows the same message whatever happens
 * (the outcome is for logs and tests only, never shown to the person asking).
 */
export async function requestPasswordReset(emailInput: unknown, origin: string, ip = "unknown"): Promise<ResetRequestOutcome> {
  const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
  // Every outcome is logged on the server (email masked) so problems can be traced; the person
  // asking always sees the same message, so the form never reveals who has a login.
  const done = (outcome: ResetRequestOutcome, why?: string) => {
    console.log(`[bob] Password reset for ${email.replace(/^(.)[^@]*@/, "$1***@") || "(no email)"}: ${outcome}${why ? ` (${why})` : ""}`);
    return outcome;
  };
  if (!EMAIL.test(email) || email.length > 200) return done("no_account", "not an email address");
  if (overLimit(`reset-ip:${ip}`, PER_IP_PER_15_MIN, 15)) return done("rate_limited", "too many from this address");
  if (overLimit(`reset:${email}`, PER_EMAIL_PER_HOUR, 60)) return done("rate_limited", "too many for this email");
  const db = getDb();
  const user = db.prepare("SELECT id, name FROM users WHERE email = ?").get(email) as { id: string; name: string } | undefined;
  if (!user) return done("no_account", "no login with this email");
  const memberships = membershipsFor(user.id);
  const live = memberships.find((m) => m.org.dataMode !== "sample" && !m.org.isDemo);
  // Cresaro platform administrators needn't belong to any business (they use support access).
  const platform = isPlatformAdminEmail(email);
  if (!live && !platform) return done(memberships.length ? "email_off" : "no_account", memberships.length ? "only sample workspaces" : "not a member of any business");
  if (!mailTransport()) return done("email_off", "email isn't set up on this server");
  const { token } = issueResetToken(user.id);
  const url = `${origin.replace(/\/$/, "")}/reset-password/${token}`;
  const msg = passwordResetEmail({ name: user.name, url, minutes: RESET_MINUTES });
  // Recorded against the business it belongs to — never against a customer for Cresaro staff.
  const sent = await sendSystemEmail({ orgId: live?.orgId ?? null, sample: false, kind: "password_reset", to: email, subject: msg.subject, text: msg.text, html: msg.html, storedText: msg.storedText, createdBy: "Password reset" });
  if (sent.status !== "sent") console.error(`[bob] Password reset email wasn't sent: ${sent.error ?? sent.status}`);
  return done(sent.status === "sent" ? "sent" : "failed", platform && !live ? "Cresaro platform administrator" : undefined);
}

interface ResetRow {
  token_hash: string;
  user_id: string;
  expires_at: string;
  used_at: string | null;
}

function resetByToken(token: string): ResetRow | undefined {
  if (!token || token.length < 20 || token.length > 200) return undefined;
  return getDb().prepare("SELECT token_hash, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?").get(sha256(token)) as ResetRow | undefined;
}

const usable = (r: ResetRow | undefined): r is ResetRow => !!r && !r.used_at && new Date(r.expires_at).getTime() > Date.now();

/** Is this reset link still usable? Only says which email it's for when it is. */
export function resetInfo(token: string): { valid: boolean; email?: string } {
  const r = resetByToken(token);
  if (!usable(r)) return { valid: false };
  const u = getDb().prepare("SELECT email FROM users WHERE id = ?").get(r.user_id) as { email: string } | undefined;
  return u ? { valid: true, email: u.email } : { valid: false };
}

/** Set a new password with a reset link. Single use; signs the login out everywhere, then in here. */
export function completePasswordReset(token: string, passwordInput: unknown): LoginResult | { ok: false; error: string; status: number; field?: "password" } {
  const password = typeof passwordInput === "string" ? passwordInput : "";
  if (password.length < 8) return { ok: false, error: "Choose a password of at least 8 characters.", status: 422, field: "password" };
  if (password.length > 200) return { ok: false, error: "That password is too long.", status: 422, field: "password" };
  const db = getDb();
  const r = resetByToken(token);
  if (!usable(r)) return { ok: false, error: "This reset link has expired or has already been used. Ask for a new one.", status: 410 };
  const user = db.prepare("SELECT id, email FROM users WHERE id = ?").get(r.user_id) as { id: string; email: string } | undefined;
  if (!user) return { ok: false, error: "This reset link isn't valid any more.", status: 410 };
  db.exec("BEGIN IMMEDIATE");
  try {
    const claimed = db.prepare("UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?").run(now(), r.token_hash, now());
    if (Number(claimed.changes) !== 1) {
      db.exec("ROLLBACK");
      return { ok: false, error: "This reset link has expired or has already been used. Ask for a new one.", status: 410 };
    }
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(password), user.id);
    // Signed out everywhere: anyone using the old password loses access now.
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
    db.prepare("DELETE FROM platform_sessions WHERE user_id = ?").run(user.id);
    db.prepare("UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL").run(now(), user.id);
    db.prepare("DELETE FROM login_attempts WHERE key = ?").run(`email:${user.email}`);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  const memberships = membershipsFor(user.id);
  const chosen = memberships.find((m) => !m.org.isDemo) ?? memberships[0];
  if (chosen) return createSession(user.id, chosen.orgId);
  // Cresaro staff with no business of their own land on Cresaro support, never in a customer's workspace.
  if (isPlatformAdminEmail(user.email)) return { ...createPlatformSession(user.id), platform: true };
  return { ok: false, error: "Your password has been changed, but this login isn't part of any business yet.", status: 403 };
}
