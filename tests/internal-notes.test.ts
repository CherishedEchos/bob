/**
 * Internal notes are office-only (Admin). They now sit in Activity rather than Files; moving them must not
 * widen who sees them. Staff never receive them from the server, can't write or remove them, Ask Bob doesn't
 * read them out to Staff, and they are never part of a customer handover. Fictional data only.
 */
import { beforeEach, describe, expect, it } from "vitest";
import * as R from "@/server/services/records";
import { buildSnapshot } from "@/server/services/snapshot";
import { TOOLS } from "@/server/bob/tools";
import { ctxFor, freshDb, N93_OFFICE, N93_OWNER, N93_STAFF } from "./helpers";

const SECRET = "Customer disputing the last invoice — speak to Admin before discussing money";

describe("internal notes stay office-only", () => {
  beforeEach(() => freshDb());
  const withNote = () => {
    const owner = ctxFor(N93_OWNER);
    const j = R.listJobs(owner)[0]!;
    expect(R.addJobNote(owner, j.id, SECRET).ok).toBe(true);
    return j;
  };

  it("Admin (owner and office) see them; Staff's snapshot has none", () => {
    const j = withNote();
    expect(buildSnapshot(ctxFor(N93_OWNER)).jobs.find((x) => x.id === j.id)!.notes[0]!.text).toBe(SECRET);
    expect(buildSnapshot(ctxFor(N93_OFFICE)).jobs.find((x) => x.id === j.id)!.notes[0]!.text).toBe(SECRET);
    const staff = buildSnapshot(ctxFor(N93_STAFF));
    expect(staff.jobs.every((x) => x.notes.length === 0)).toBe(true);
    expect(JSON.stringify(staff)).not.toContain(SECRET);
  });

  it("Staff can't add or remove them (server rule, not just a hidden button)", () => {
    const j = withNote();
    const staff = ctxFor(N93_STAFF);
    expect(R.addJobNote(staff, j.id, "x").ok).toBe(false);
    const id = R.getJob(ctxFor(N93_OWNER), j.id)!.notes[0]!.id;
    expect(R.removeJobNote(staff, j.id, id).ok).toBe(false);
    expect(R.getJob(ctxFor(N93_OWNER), j.id)!.notes[0]!.text).toBe(SECRET);
  });

  it("Ask Bob's project details include them for Admin only", async () => {
    const j = withNote();
    const tool = TOOLS.get_job_details as unknown as { run: (c: unknown, a: unknown) => { data: { notes?: unknown } } | Promise<{ data: { notes?: unknown } }> };
    expect(JSON.stringify((await tool.run(ctxFor(N93_OWNER), { job_id: j.id })).data)).toContain(SECRET);
    const s = (await tool.run(ctxFor(N93_STAFF), { job_id: j.id })).data;
    expect(s.notes).toBeUndefined();
    expect(JSON.stringify(s)).not.toContain(SECRET);
  });
});
