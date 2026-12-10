/**
 * Team-confirmed progress saved with a normal project update (fictional Oakline data only):
 * optional, validated, who and when recorded, same permissions as updates, codes kept out.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ctxFor, freshDb } from "./helpers";
import { getDb } from "@/server/db";
import * as U from "@/server/services/updates";
import * as R from "@/server/services/records";
import { OAKLINE_WORKER_EMAIL } from "@/server/db/seed-oakline";
import { currentProgress } from "@/lib/project-progress";
import { buildSnapshot } from "@/server/services/snapshot";
import { workerJobIds } from "@/server/services/team";
import type { Job } from "@/lib/types";

beforeEach(() => {
  process.env.BOB_DEMO_ORGS = "oakline";
  freshDb();
});
afterEach(() => {
  delete process.env.BOB_DEMO_ORGS;
  freshDb();
});
const live = () => (getDb().prepare("SELECT id FROM jobs WHERE org_id = 'org_oakline_demo' AND status = 'in_progress' LIMIT 1").get() as { id: string }).id;

describe("progress on project updates", () => {
  it("optional: an update without progress is unchanged, and a progress-only update is allowed", () => {
    const matt = ctxFor("matt@oakline.example");
    const id = live();
    const plain = U.createUpdate(matt, { jobId: id, note: "Fictional: underlay down" });
    expect(plain.ok && plain.value.progress).toBeFalsy();
    const only = U.createUpdate(matt, { jobId: id, progress: "on_track" });
    expect(only).toMatchObject({ ok: true, value: { progress: "on_track", authorName: "Matt Ellison" } });
  });

  it("records who and when; the latest wins; a reason is kept; codes are refused", () => {
    const ryo = ctxFor("ryo@oakline.example");
    const id = live();
    const r = U.createUpdate(ryo, { jobId: id, note: "Fictional: screed slow to dry", progress: "at_risk", progressReason: "  Screed   still damp  " });
    expect(r).toMatchObject({ ok: true, value: { progress: "at_risk", progressReason: "Screed still damp", authorName: "Ryo Tanaka" } });
    const p = currentProgress(U.listUpdates(ryo), id);
    expect(p).toMatchObject({ status: "at_risk", by: "Ryo Tanaka", reason: "Screed still damp" });
    expect(U.createUpdate(ryo, { jobId: id, progress: "nearly_done" })).toMatchObject({ ok: false });
    expect(U.createUpdate(ryo, { jobId: id, progress: "delayed", progressReason: "door code 4821" })).toMatchObject({ ok: false });
  });

  it("can be changed or cleared by editing the update (author or manager)", () => {
    const ryo = ctxFor("ryo@oakline.example");
    const id = live();
    const r = U.createUpdate(ryo, { jobId: id, note: "Fictional", progress: "delayed", progressReason: "Waiting on adhesive" });
    if (!r.ok) throw new Error("save");
    expect(U.editUpdate(ryo, r.value.id, { progress: "on_track" })).toMatchObject({ ok: true, value: { progress: "on_track" } });
    const cleared = U.editUpdate(ctxFor("matt@oakline.example"), r.value.id, { progress: null });
    expect(cleared.ok && cleared.value.progress).toBeFalsy();
  });

  it("an invited subcontractor can only set it on projects they're booked on", () => {
    // The subcontractor's My work access (worker role), as the API applies it.
    const worker = { ...ctxFor(OAKLINE_WORKER_EMAIL), role: "worker" as const };
    const mine = workerJobIds(worker);
    const all = (getDb().prepare("SELECT id FROM jobs WHERE org_id = 'org_oakline_demo'").all() as { id: string }[]).map((j) => j.id);
    const other = all.find((j) => !mine.has(j))!;
    expect(U.createUpdate(worker, { jobId: other, progress: "on_track" })).toMatchObject({ ok: false });
    const booked = [...mine][0];
    if (booked) expect(U.createUpdate(worker, { jobId: booked, progress: "on_track" })).toMatchObject({ ok: true });
  });
});

describe("weekend working days on the project", () => {
  it("saved through Edit dates, audited, and staff can set them (no money involved)", () => {
    const ryo = ctxFor("ryo@oakline.example");
    const id = live();
    const r = R.updateJob(ryo, id, { weekendWork: "saturday" });
    expect(r.ok && (r.value as Job).weekendWork).toBe("saturday");
    const back = R.updateJob(ryo, id, { weekendWork: null });
    expect(back.ok && (back.value as Job).weekendWork).toBeFalsy();
    expect(R.updateJob(ryo, id, { weekendWork: "sunday" })).toMatchObject({ ok: false });
    const log = getDb().prepare("SELECT summary FROM activity WHERE org_id = 'org_oakline_demo' ORDER BY rowid DESC LIMIT 2").all() as { summary: string }[];
    expect(log.map((l) => l.summary).join(" ")).toMatch(/working days/);
  });

  it("staff never receive financial records in their snapshot", () => {
    const s = buildSnapshot(ctxFor("ryo@oakline.example"));
    expect(s.payments ?? []).toEqual([]);
  });
});
