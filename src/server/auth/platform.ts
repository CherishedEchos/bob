import "server-only";
import { getDb } from "@/server/db";
import type { Ctx } from "@/server/context";

/**
 * Cresaro platform administrators (the people who run Bob, not a customer's
 * owner): emails listed in BOB_PLATFORM_ADMINS, comma-separated. Only they see
 * AI usage, spending limits, model settings, backups and API diagnostics, and
 * only they can open a customer's workspace for support (src/server/auth/support.ts)
 * — without being a member of it. Removing an email from the list takes effect
 * on the next request.
 */
export function platformAdminEmails(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.BOB_PLATFORM_ADMINS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export function isPlatformAdminEmail(email: string | undefined | null): boolean {
  return !!email && platformAdminEmails().includes(email.trim().toLowerCase());
}

export function isPlatformAdminUser(userId: string): boolean {
  const row = getDb().prepare("SELECT email FROM users WHERE id = ?").get(userId) as { email?: string } | undefined;
  return isPlatformAdminEmail(row?.email);
}

export function isPlatformAdmin(ctx: Pick<Ctx, "userId">): boolean {
  return isPlatformAdminUser(ctx.userId);
}
