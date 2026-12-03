import "server-only";
/**
 * Merchants (suppliers). Admins manage them; the site team sees names and contact details;
 * invited workers see none of this.
 *
 * Account password (Dec 2026): optional, Admins only. It is encrypted with AES-256-GCM using
 * BOB_ENCRYPTION_KEY before it is stored, and never returned by ordinary reads (list, snapshot,
 * Ask Bob, data export) — those only say whether one is saved. It can be read back only through
 * revealMerchantPassword (POST /api/merchants/[id]/password, no-store), which refuses Staff and
 * Cresaro support sessions and records who viewed or copied it (never the password itself).
 *
 * The trade account reference, login manager and password manager link recorded before Dec 2026
 * are kept untouched and shown to Admins as "Previously recorded" until an Admin clears them.
 */
import type { Material, Merchant } from "@/lib/types";
import { merchantInputSchema } from "@/lib/validation";
import { can } from "@/lib/auth/permissions";
import { uid } from "@/lib/utils";
import { scoped, tx } from "@/server/db";
import { denied, fail, ok, type Ctx, type Result } from "@/server/context";
import { decrypt, encrypt, encryptionConfigured } from "@/server/integrations/crypto";
import { audit } from "./records";

/** The stored row: the encrypted password lives here and nowhere else. */
type MerchantRow = Merchant & { passwordEnc?: string | null };

const now = () => new Date().toISOString();
const errs = (issues: { path: PropertyKey[]; message: string }[]) =>
  Object.fromEntries(issues.map((i) => [i.path[0] === "emails" && i.path.length > 1 ? `emails.${String(i.path[1])}` : String(i.path[0] ?? "form"), i.message]));
const SUPPORT_NO = "Passwords aren't available in Cresaro support sessions.";

/** Every address, first one first; older records only have `email`. */
function emailsOf(m: Merchant): string[] {
  return Array.isArray(m.emails) && m.emails.length ? m.emails : m.email ? [m.email] : [];
}

/**
 * What a reader may see. The encrypted password is always removed; Admins (not support) only get
 * `hasPassword`. Restricted fields are removed (not just hidden) for roles that can't manage merchants.
 */
function visible(ctx: Ctx, row: MerchantRow): Merchant {
  const { passwordEnc, ...m } = row;
  const base: Merchant = { ...m, emails: emailsOf(m) };
  if (!can(ctx.role, "merchants.manage")) {
    const { accountRef: _a, passwordManagerUrl: _p, accessManagedBy: _w, hasPassword: _h, ...rest } = base;
    void _a; void _p; void _w; void _h;
    return rest;
  }
  return ctx.support ? base : { ...base, hasPassword: !!passwordEnc };
}

export function listMerchants(ctx: Ctx): Merchant[] {
  if (!can(ctx.role, "records.read")) return [];
  return scoped(ctx).list<MerchantRow>("merchants", { order: "archived_at IS NOT NULL, name" }).map((m) => visible(ctx, m));
}

export function saveMerchant(ctx: Ctx, id: string | undefined, input: unknown): Result<Merchant> {
  const no = denied(ctx, "merchants.manage");
  if (no) return no;
  const parsed = merchantInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid", "Check the merchant details.", errs(parsed.error.issues));
  const existing = id ? scoped(ctx).get<MerchantRow>("merchants", id) : undefined;
  if (id && !existing) return fail("not_found", "Merchant not found");
  const v = parsed.data;
  const touchesPassword = !!v.password || !!v.removePassword;
  if (touchesPassword && ctx.support) return fail("forbidden", SUPPORT_NO);
  if (v.password && !encryptionConfigured()) return fail("unavailable", "Passwords can't be saved yet — encryption isn't set up on this server.", { password: "Not saved: encryption isn't set up" });
  const emails = v.emails ?? (v.email ? [v.email] : []);
  const clear = <T,>(x: T | undefined) => (x ?? (null as unknown as undefined));
  const fields = {
    name: v.name, branch: clear(v.branch), phone: clear(v.phone), email: clear(emails[0]), emails: emails.length ? emails : clear(undefined as string[] | undefined),
    website: clear(v.website), notes: clear(v.notes),
  };
  const password = v.password ? { passwordEnc: encrypt(v.password) } : v.removePassword ? { passwordEnc: null } : {};
  const previous = v.clearPrevious ? { accountRef: clear(undefined), passwordManagerUrl: clear(undefined), accessManagedBy: clear(undefined) } : {};
  const out = tx(() => {
    let mid: string;
    if (existing) {
      mid = existing.id;
      scoped(ctx).update<MerchantRow>("merchants", mid, { ...fields, ...previous, ...password } as Partial<MerchantRow>);
      audit(ctx, "merchants.updated", `Merchant updated: ${v.name}`, "merchant", mid);
    } else {
      mid = uid("mer");
      scoped(ctx).insert("merchants", { id: mid, ...fields, ...password, createdAt: now() });
      audit(ctx, "merchants.added", `Merchant added: ${v.name}`, "merchant", mid);
    }
    // Recorded without the password, ever.
    if (v.password) audit(ctx, "merchants.password_saved", `Password saved for ${v.name}`, "merchant", mid);
    else if (v.removePassword && existing?.passwordEnc) audit(ctx, "merchants.password_removed", `Password removed for ${v.name}`, "merchant", mid);
    if (v.clearPrevious) audit(ctx, "merchants.previous_cleared", `Previously recorded account details cleared for ${v.name}`, "merchant", mid);
    return scoped(ctx).get<MerchantRow>("merchants", mid)!;
  });
  return ok(visible(ctx, out));
}

/**
 * The only way a password leaves the server: Admins, outside support sessions, one merchant at a
 * time, recorded in the activity log (who and when — never the password).
 */
export function revealMerchantPassword(ctx: Ctx, id: string, purpose: "view" | "copy"): Result<{ password: string }> {
  const no = denied(ctx, "merchants.manage");
  if (no) return no;
  if (ctx.support) return fail("forbidden", SUPPORT_NO);
  const m = scoped(ctx).get<MerchantRow>("merchants", id);
  if (!m) return fail("not_found", "Merchant not found");
  if (!m.passwordEnc) return fail("not_found", "No password is saved for this merchant.");
  let password: string;
  try {
    password = decrypt(m.passwordEnc);
  } catch {
    return fail("unavailable", "This password can't be read on this server. Save it again to replace it.");
  }
  audit(ctx, purpose === "copy" ? "merchants.password_copied" : "merchants.password_viewed", `Password ${purpose === "copy" ? "copied" : "viewed"} for ${m.name}`, "merchant", id);
  return ok({ password });
}

/** Archive keeps every historical material and bill linked to the merchant. */
export function archiveMerchant(ctx: Ctx, id: string, archived = true): Result<Merchant> {
  const no = denied(ctx, "merchants.manage");
  if (no) return no;
  const m = scoped(ctx).get<Merchant>("merchants", id);
  if (!m) return fail("not_found", "Merchant not found");
  tx(() => {
    scoped(ctx).update<Merchant>("merchants", id, { archivedAt: archived ? now() : (null as unknown as undefined) });
    audit(ctx, archived ? "merchants.archived" : "merchants.restored", `${m.name} ${archived ? "archived (history kept)" : "restored"}`, "merchant", id);
  });
  return ok(visible(ctx, scoped(ctx).get<MerchantRow>("merchants", id)!));
}

export function openOrdersFor(ctx: Ctx, merchantId: string): Material[] {
  return scoped(ctx).list<Material>("materials", { where: "merchant_id = ? AND status != 'on_site'", params: [merchantId] });
}
