import { NextResponse } from "next/server";
import { authed } from "@/server/http";
import { isPlatformAdmin } from "@/server/auth/platform";
import { getDb } from "@/server/db";
import { latestReports } from "@/server/db/preservation";
import { OAKLINE_ORG } from "@/server/db/seed-oakline";
import { KESTREL_ORG } from "@/server/db/seed-kestrel";

export const runtime = "nodejs";

/**
 * Cresaro admins only: the record-preservation report from the last start-ups
 * that upgraded the database, plus a read-only check of each workspace's setup
 * (which features are on, and that no fictional preview workspace exists here).
 * Counts, ids and column names only — never record contents.
 */
export const GET = authed(async (_req, ctx) => {
  if (!isPlatformAdmin(ctx)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const db = getDb();
  const orgs = (db.prepare("SELECT id, config FROM orgs ORDER BY id").all() as { id: string; config: string }[]).map((o) => {
    const c = JSON.parse(o.config) as { name?: string; dataMode?: string; isDemo?: boolean; features?: Record<string, boolean>; finance?: { vatRegistered?: boolean | null; vatRate?: number | null; pricesAre?: string } };
    const count = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE org_id = ?`).get(o.id) as { n: number }).n;
    return {
      id: o.id,
      name: c.name ?? o.id,
      dataMode: c.dataMode ?? null,
      isDemo: !!c.isDemo,
      features: { projectLogistics: !!c.features?.projectLogistics, roughEstimates: !!c.features?.roughEstimates, conceptDesigns: !!c.features?.conceptDesigns },
      vat: { registered: c.finance?.vatRegistered ?? null, rate: c.finance?.vatRate ?? null, pricesAre: c.finance?.pricesAre ?? null },
      records: { customers: count("customers"), projects: count("jobs"), invoices: count("invoices"), payments: count("payments"), files: count("job_files"), logisticsBookings: (db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE org_id = ? AND kind IS NOT NULL").get(o.id) as { n: number }).n },
    };
  });
  const previewWorkspaces = orgs.filter((o) => o.id === OAKLINE_ORG.id || o.id === KESTREL_ORG.id).map((o) => o.name);
  return { reports: latestReports(db, 5), workspaces: orgs, previewWorkspaces, commit: process.env.RENDER_GIT_COMMIT ?? null };
});
