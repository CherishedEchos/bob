/**
 * Merchant form: several email addresses and an optional, encrypted, Admin-only password.
 * The password must never reach Staff, support sessions, Ask Bob, exports, activity or ordinary reads.
 * Fictional demo data only.
 */
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/server/db";
import * as M from "@/server/services/merchants";
import { buildSnapshot } from "@/server/services/snapshot";
import { exportOrgData } from "@/server/services/privacy";
import { runReadTool } from "@/server/bob/tools";
import { ctxFor, freshDb, N93_OFFICE, N93_OWNER, N93_STAFF } from "./helpers";

const SECRET = "Fictional-Trade-Pw-93!";
const raw = (id: string) => getDb().prepare("SELECT * FROM merchants WHERE id = ?").get(id) as Record<string, unknown>;
const support = () => ({ ...ctxFor(N93_OWNER), support: true });
const activityText = () => JSON.stringify(getDb().prepare("SELECT * FROM activity").all());

describe("merchant passwords and emails", () => {
  beforeEach(() => {
    process.env.BOB_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    freshDb();
  });
  afterEach(() => {
    delete process.env.BOB_ENCRYPTION_KEY;
  });

  const create = () => {
    const r = M.saveMerchant(ctxFor(N93_OFFICE), undefined, { name: "Fictional Timber Co", phone: "01234 567890", emails: ["orders@timber.example", "accounts@timber.example"], password: SECRET });
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };

  it("stores the password encrypted, never in the clear, and ordinary reads only say one is saved", () => {
    const m = create();
    expect(m).toMatchObject({ hasPassword: true, emails: ["orders@timber.example", "accounts@timber.example"], email: "orders@timber.example" });
    expect(m).not.toHaveProperty("passwordEnc");
    const row = raw(m.id);
    expect(String(row.password_enc)).toMatch(/^v1\./);
    expect(JSON.stringify(row)).not.toContain(SECRET);
    const listed = M.listMerchants(ctxFor(N93_OWNER)).find((x) => x.id === m.id)!;
    expect(listed.hasPassword).toBe(true);
    expect(JSON.stringify(listed)).not.toContain(SECRET);
    expect(JSON.stringify(listed)).not.toContain(String(row.password_enc));
  });

  it("Admins can reveal it; each view or copy is recorded without the password", () => {
    const m = create();
    expect(M.revealMerchantPassword(ctxFor(N93_OWNER), m.id, "view")).toEqual({ ok: true, value: { password: SECRET } });
    expect(M.revealMerchantPassword(ctxFor(N93_OFFICE), m.id, "copy")).toEqual({ ok: true, value: { password: SECRET } });
    const acts = getDb().prepare("SELECT action, summary FROM activity WHERE entity_id = ?").all(m.id) as { action: string; summary: string }[];
    expect(acts.map((a) => a.action)).toEqual(expect.arrayContaining(["merchants.password_saved", "merchants.password_viewed", "merchants.password_copied"]));
    expect(activityText()).not.toContain(SECRET);
  });

  it("Staff never get the password, the flag or the restricted fields, and can't save or reveal", () => {
    const m = create();
    const staff = ctxFor(N93_STAFF);
    const seen = M.listMerchants(staff).find((x) => x.id === m.id)!;
    expect(seen).toMatchObject({ name: "Fictional Timber Co", emails: ["orders@timber.example", "accounts@timber.example"] });
    for (const k of ["hasPassword", "passwordEnc", "accountRef", "passwordManagerUrl", "accessManagedBy"]) expect(seen).not.toHaveProperty(k);
    expect(M.revealMerchantPassword(staff, m.id, "view")).toMatchObject({ ok: false, code: "forbidden" });
    expect(M.saveMerchant(staff, m.id, { name: "x", password: "y" })).toMatchObject({ ok: false, code: "forbidden" });
    expect(JSON.stringify(buildSnapshot(staff))).not.toContain(SECRET);
  });

  it("Cresaro support sessions can't see, reveal, set or remove a password", () => {
    const m = create();
    const s = support();
    const seen = M.listMerchants(s).find((x) => x.id === m.id)!;
    expect(seen).not.toHaveProperty("hasPassword");
    expect(seen).not.toHaveProperty("passwordEnc");
    expect(M.revealMerchantPassword(s, m.id, "view")).toMatchObject({ ok: false, code: "forbidden" });
    expect(M.saveMerchant(s, m.id, { name: m.name, password: "changed" })).toMatchObject({ ok: false, code: "forbidden" });
    expect(M.saveMerchant(s, m.id, { name: m.name, removePassword: true })).toMatchObject({ ok: false, code: "forbidden" });
    // Ordinary edits still work for support, and leave the password alone.
    expect(M.saveMerchant(s, m.id, { name: m.name, phone: "01234 000000", emails: m.emails })).toMatchObject({ ok: true });
    expect(M.revealMerchantPassword(ctxFor(N93_OWNER), m.id, "view")).toMatchObject({ ok: true, value: { password: SECRET } });
  });

  it("Ask Bob, the page data and the full data export never contain the password or its encrypted form", () => {
    const m = create();
    const enc = String(raw(m.id).password_enc);
    const owner = ctxFor(N93_OWNER);
    for (const out of [runReadTool(owner, "list_merchants", {}), buildSnapshot(owner), exportOrgData(owner)]) {
      const text = JSON.stringify(out);
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(enc);
      expect(text).not.toContain("passwordEnc");
    }
  });

  it("blank keeps the saved password, a new one replaces it, Remove deletes it", () => {
    const m = create();
    const ryan = ctxFor(N93_OFFICE);
    expect(M.saveMerchant(ryan, m.id, { name: m.name, emails: m.emails, password: "" })).toMatchObject({ ok: true, value: { hasPassword: true } });
    expect(M.revealMerchantPassword(ryan, m.id, "view")).toMatchObject({ value: { password: SECRET } });
    M.saveMerchant(ryan, m.id, { name: m.name, emails: m.emails, password: "Another-Fictional-1" });
    expect(M.revealMerchantPassword(ryan, m.id, "view")).toMatchObject({ value: { password: "Another-Fictional-1" } });
    expect(M.saveMerchant(ryan, m.id, { name: m.name, emails: m.emails, removePassword: true })).toMatchObject({ ok: true, value: { hasPassword: false } });
    expect(raw(m.id).password_enc).toBeNull();
    expect(M.revealMerchantPassword(ryan, m.id, "view")).toMatchObject({ ok: false, code: "not_found" });
  });

  it("refuses to save a password when encryption isn't set up, and stores nothing", () => {
    delete process.env.BOB_ENCRYPTION_KEY;
    const r = M.saveMerchant(ctxFor(N93_OFFICE), undefined, { name: "Fictional No Key Ltd", password: SECRET });
    expect(r).toMatchObject({ ok: false, code: "unavailable" });
    expect(JSON.stringify(getDb().prepare("SELECT * FROM merchants").all())).not.toContain(SECRET);
  });

  it("existing records keep everything: the old email becomes the first address, and previous account details stay until cleared", () => {
    const owner = ctxFor(N93_OWNER);
    const old = M.listMerchants(owner).find((x) => x.accountRef && x.email)!;
    expect(old).toBeTruthy();
    const before = raw(old.id);
    expect(old.emails).toEqual([old.email]);
    // Saving the simplified form (which no longer has the old fields) leaves them untouched.
    const r = M.saveMerchant(owner, old.id, { name: old.name, branch: old.branch, phone: old.phone, website: old.website, notes: old.notes, emails: [old.email!, "extra@fictional.example"] });
    expect(r).toMatchObject({ ok: true, value: { accountRef: old.accountRef, passwordManagerUrl: old.passwordManagerUrl, accessManagedBy: old.accessManagedBy, email: old.email } });
    expect(raw(old.id)).toMatchObject({ account_ref: before.account_ref, password_manager_url: before.password_manager_url, access_managed_by: before.access_managed_by, created_at: before.created_at });
    // Older callers that still send the removed fields can't change them.
    M.saveMerchant(owner, old.id, { name: old.name, emails: [old.email!], accountRef: "CHANGED", accessManagedBy: "CHANGED" });
    expect(raw(old.id)).toMatchObject({ account_ref: before.account_ref, access_managed_by: before.access_managed_by });
    // Only an explicit clear removes them.
    expect(M.saveMerchant(owner, old.id, { name: old.name, emails: [old.email!], clearPrevious: true })).toMatchObject({ ok: true });
    expect(raw(old.id)).toMatchObject({ account_ref: null, password_manager_url: null, access_managed_by: null });
  });

  it("validates each email address on its own and drops duplicates", () => {
    const ryan = ctxFor(N93_OFFICE);
    const bad = M.saveMerchant(ryan, undefined, { name: "Fictional Fixings", emails: ["ok@fixings.example", "not-an-email"] });
    expect(bad).toMatchObject({ ok: false, fieldErrors: { "emails.1": "Enter a valid email" } });
    const dup = M.saveMerchant(ryan, undefined, { name: "Fictional Fixings", emails: ["a@fixings.example", "A@fixings.example", "b@fixings.example"] });
    expect(dup).toMatchObject({ ok: true, value: { emails: ["a@fixings.example", "b@fixings.example"] } });
    const none = M.saveMerchant(ryan, undefined, { name: "Fictional No Email", emails: [] });
    expect(none.ok && none.value.emails).toEqual([]);
    expect(M.saveMerchant(ryan, undefined, { name: "Fictional Notes", notes: "password: hunter2" })).toMatchObject({ ok: false, fieldErrors: { notes: expect.stringMatching(/Password field/) } });
  });
});
