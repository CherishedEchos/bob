/**
 * Flooring preview (BOB_DEMO_ORGS=oakline): a fresh database holds only the fictional
 * Oakline Flooring workspace, with Ask Bob spending controls, and no Ninety3 or
 * Ridgeway records or logins. Without the setting, nothing changes.
 */
import { afterEach, describe, expect, it } from "vitest";
import { freshDb, ctxFor } from "./helpers";
import { getDb } from "@/server/db";
import { selectedDemoOrgs } from "@/server/db/seed";
import { authenticate } from "@/server/auth/session";
import { resetSampleData } from "@/server/services/privacy";
import { spendStatus } from "@/server/services/ai-usage";

afterEach(() => {
  delete process.env.BOB_DEMO_ORGS;
  freshDb();
});

const BUSINESS = ["customers", "enquiries", "jobs", "quotes", "invoices", "payments", "expenses", "tasks", "people", "bookings", "materials", "merchants", "bills"];

describe("Flooring preview workspace", () => {
  it("defaults to the usual Ninety3 + Ridgeway workspaces when the setting is not used", () => {
    expect(selectedDemoOrgs({} as NodeJS.ProcessEnv)).toEqual(["ninety3", "ridgeway"]);
    expect(selectedDemoOrgs({ BOB_DEMO_ORGS: "nonsense" } as unknown as NodeJS.ProcessEnv)).toEqual(["ninety3", "ridgeway"]);
    const db = freshDb();
    const ids = (db.prepare("SELECT id FROM orgs ORDER BY id").all() as { id: string }[]).map((r) => r.id);
    expect(ids).toEqual(["org_ninety3", "org_ridgeway_demo"]);
  });

  it("seeds only the fictional preview workspaces (Oakline + Kestrel), with no Ninety3 or Ridgeway data or logins", () => {
    process.env.BOB_DEMO_ORGS = "oakline";
    const db = freshDb();
    const orgs = db.prepare("SELECT id, config FROM orgs ORDER BY id").all() as { id: string; config: string }[];
    expect(orgs.map((o) => o.id)).toEqual(["org_kestrel_demo", "org_oakline_demo"]);
    const cfg = (id: string) => JSON.parse(orgs.find((o) => o.id === id)!.config);
    expect(cfg("org_oakline_demo")).toMatchObject({ name: "Oakline Flooring", tradeType: "Flooring", isDemo: true, dataMode: "sample", ai: { monthlyLimitUsd: 15, warnAtPercent: 80 } });
    // The construction companion: fictional, sample data, and no delivery/collection feature.
    expect(cfg("org_kestrel_demo")).toMatchObject({ name: "Kestrel Build Co", tradeType: "Construction", isDemo: true, dataMode: "sample", features: {} });
    for (const t of BUSINESS) {
      const other = db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE org_id NOT IN ('org_oakline_demo', 'org_kestrel_demo')`).get() as { n: number };
      const mine = db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE org_id = 'org_oakline_demo'`).get() as { n: number };
      expect(other.n, t).toBe(0);
      expect(mine.n, t).toBeGreaterThan(0);
    }
    const emails = (db.prepare("SELECT email FROM users").all() as { email: string }[]).map((u) => u.email);
    expect(emails.every((e) => /@(oakline\.example|lg-screeding\.example|kestrel-build\.example)$/.test(e))).toBe(true);
    expect(authenticate("owner@ninety3.example", "bob-demo")).toMatchObject({ ok: false });
    expect(authenticate("matt@oakline.example", "bob-demo")).toMatchObject({ ok: true });
    expect(authenticate("lewis@lg-screeding.example", "bob-demo")).toMatchObject({ ok: true });
    expect(authenticate("hannah@kestrel-build.example", "bob-demo")).toMatchObject({ ok: true });
  });

  it("the construction workspace has the scale the project page must handle", () => {
    process.env.BOB_DEMO_ORGS = "oakline";
    const db = freshDb();
    const big = db.prepare("SELECT id, start_date AS s, end_date AS e, quoted_value AS v FROM jobs WHERE id = 'kes_job_halden'").get() as { id: string; s: string; e: string; v: number };
    expect(big.v).toBe(118000);
    expect((Date.parse(big.e) - Date.parse(big.s)) / 864e5).toBeGreaterThan(80);
    const people = db.prepare("SELECT person_ids FROM bookings WHERE job_id = 'kes_job_halden'").all() as { person_ids: string }[];
    expect(new Set(people.flatMap((p) => JSON.parse(p.person_ids))).size).toBe(8);
    const extras = db.prepare("SELECT status FROM variations WHERE job_id = 'kes_job_halden'").all() as { status: string }[];
    expect(extras.filter((x) => x.status === "approved")).toHaveLength(3);
    expect(extras.filter((x) => x.status === "proposed")).toHaveLength(1);
    // No delivery or collection bookings in a workspace without the feature.
    expect((db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE org_id = 'org_kestrel_demo' AND kind IS NOT NULL").get() as { n: number }).n).toBe(0);
  });

  it("uses only fictional contact details", () => {
    process.env.BOB_DEMO_ORGS = "oakline";
    const db = freshDb();
    const rows = db.prepare("SELECT email, phone FROM customers UNION ALL SELECT email, phone FROM people").all() as { email: string | null; phone: string | null }[];
    for (const r of rows) {
      if (r.email) expect(r.email).toMatch(/@[a-z0-9.-]+\.example$|@example\.com$/);
      if (r.phone) expect(r.phone.replace(/\s/g, "")).toMatch(/^(07700900\d{3}|01632960\d{3})$/);
    }
  });

  it("applies the Ask Bob monthly spending limit and resets back to Oakline sample data", () => {
    process.env.BOB_DEMO_ORGS = "oakline";
    freshDb();
    const ctx = ctxFor("matt@oakline.example");
    expect(spendStatus(ctx)).toMatchObject({ limitUsd: 15, blocked: false });
    const db = getDb();
    db.prepare("INSERT INTO ai_usage (id, org_id, user_id, feature, model, input_tokens, cache_write_tokens, cache_write_1h_tokens, cache_read_tokens, output_tokens, cost_usd, duration_ms, ok, created_at) VALUES ('t1', 'org_oakline_demo', ?, 'ask_bob', 'test', 0, 0, 0, 0, 0, 15, 0, 1, ?)").run(ctx.userId, new Date().toISOString());
    expect(spendStatus(ctx)).toMatchObject({ blocked: true });
    db.prepare("DELETE FROM jobs WHERE org_id = 'org_oakline_demo'").run();
    expect(resetSampleData(ctx)).toMatchObject({ ok: true });
    expect((db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE org_id = 'org_oakline_demo'").get() as { n: number }).n).toBe(7);
  });
});
