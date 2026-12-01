import "server-only";
/**
 * The first-login welcome. Shown once per person (stored on their login, so
 * it holds across devices), only in live workspaces, and never during a
 * Cresaro support session. People can see it again from Help — that just
 * reopens it on the device and changes nothing here.
 */
import { getDb } from "@/server/db";
import { ok, type Ctx, type Result } from "@/server/context";

export function shouldWelcome(ctx: Ctx): boolean {
  if (ctx.support || ctx.org.dataMode !== "live" || ctx.org.isDemo) return false;
  const row = getDb().prepare("SELECT welcomed_at FROM users WHERE id = ?").get(ctx.userId) as { welcomed_at: string | null } | undefined;
  return !!row && !row.welcomed_at;
}

/** "Let's get started", "Skip for now" or a starting point: don't show it automatically again. */
export function completeWelcome(ctx: Ctx): Result<true> {
  if (!ctx.support) getDb().prepare("UPDATE users SET welcomed_at = ? WHERE id = ? AND welcomed_at IS NULL").run(new Date().toISOString(), ctx.userId);
  return ok(true);
}
