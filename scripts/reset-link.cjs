#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run outside the app */
/**
 * Make a one-time password reset link for an existing Bob login, for when
 * reset emails aren't set up or haven't arrived. Run it in the Render Shell
 * of the live service (it uses the service's own BOB_DB_PATH):
 *
 *   node scripts/reset-link.cjs luke@example.co.uk
 *
 * Prints a link that works once, for 60 minutes. Give it only to that person
 * (in person, by phone or text — not in a group chat). Making a new link
 * cancels any earlier unused one. Nothing else in the database is changed,
 * and the password itself is only changed when the person opens the link.
 */
const { DatabaseSync } = require("node:sqlite");
const { randomBytes, createHash } = require("node:crypto");
const fs = require("node:fs");

const email = (process.argv[2] || "").trim().toLowerCase();
const file = process.env.BOB_DB_PATH;
const base = (process.env.BOB_PUBLIC_URL || "").replace(/\/$/, "");
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Usage: node scripts/reset-link.cjs person@example.com");
  process.exit(1);
}
if (!file || !fs.existsSync(file)) {
  console.error("BOB_DB_PATH isn't set or the database file doesn't exist. Run this in the live service's Render Shell.");
  process.exit(1);
}
const db = new DatabaseSync(file);
db.exec("PRAGMA busy_timeout = 5000");
const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='password_resets'").get();
if (!hasTable) {
  console.error("This database hasn't been updated for password resets yet. Deploy the latest Bob, open the site once, then try again.");
  process.exit(1);
}
const user = db.prepare("SELECT id, name FROM users WHERE email = ?").get(email);
if (!user) {
  console.error(`There's no Bob login for ${email}. If they haven't set up their account yet, they need their invite link instead.`);
  process.exit(1);
}
const token = randomBytes(32).toString("base64url");
const now = new Date().toISOString();
const expires = new Date(Date.now() + 60 * 60_000).toISOString();
db.exec("BEGIN IMMEDIATE");
db.prepare("UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL").run(now, user.id);
db.prepare("INSERT INTO password_resets (token_hash, user_id, created_at, expires_at, created_by) VALUES (?, ?, ?, ?, 'cresaro-shell')").run(createHash("sha256").update(token).digest("hex"), user.id, now, expires);
db.exec("COMMIT");
db.close();
console.log(`Password reset link for ${user.name} — works once, for 60 minutes:`);
console.log(`${base || "https://<your Bob address>"}/reset-password/${token}`);
