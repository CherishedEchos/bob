/**
 * People can only be allocated to a live project — never one still being
 * quoted, nor a lost or completed one. Enforced on the server, so the screen,
 * the diary's drag-and-drop and Ask Bob all follow it. Fictional demo data.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { ctxFor, freshDb, N93_OFFICE, N93_STAFF } from "./helpers";
import * as R from "@/server/services/records";
import * as Team from "@/server/services/team";
import { requestAction } from "@/server/bob/actions";
import { buildSnapshot } from "@/server/services/snapshot";
import { canAllocateTo } from "@/lib/derive";

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
beforeEach(() => freshDb());

describe("allocations only on live projects", () => {
  it("refuses a project still being quoted, a lost one and a completed one; allows a live one", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[0];
    const person = buildSnapshot(ryan).people.find((p) => !p.archivedAt)!;
    const make = (status: "quoted" | "scheduled") => ok(R.createJob(ryan, { customerId: c.id, title: `Test ${status}`, location: "Crawley", quotedValue: 0, status }));
    const book = (jobId: string) => Team.saveBooking(ryan, { jobId, date: "2027-04-05", allDay: true, personIds: [person.id], confirmOverlap: true });

    const quoted = make("quoted");
    expect(book(quoted.id)).toMatchObject({ ok: false, error: expect.stringMatching(/still being quoted/), fieldErrors: { jobId: expect.any(String) } });
    const live = make("scheduled");
    const b = ok(book(live.id));
    // Moving an allocation onto a quoted project is refused too.
    expect(Team.saveBooking(ryan, { id: b.id, jobId: quoted.id, date: "2027-04-05", allDay: true, personIds: [person.id], confirmOverlap: true })).toMatchObject({ ok: false });
    ok(R.setJobStatus(ryan, live.id, "completed"));
    expect(book(live.id)).toMatchObject({ ok: false, error: expect.stringMatching(/completed/) });
    ok(R.setJobStatus(ryan, quoted.id, "lost"));
    expect(book(quoted.id)).toMatchObject({ ok: false });
    // Staff get the same rule.
    expect(Team.saveBooking(ctxFor(N93_STAFF), { jobId: quoted.id, date: "2027-04-06", allDay: true, personIds: [person.id] })).toMatchObject({ ok: false });
  });

  it("Ask Bob can't allocate to a project being quoted either", async () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[0];
    const quoted = ok(R.createJob(ryan, { customerId: c.id, title: "Quoted loft", location: "Horley", quotedValue: 0, status: "quoted" }));
    const out = await requestAction(ryan, "create_booking", { jobId: quoted.id, date: "2027-04-05" }, { origin: "bob" });
    expect(out).toMatchObject({ kind: "blocked", message: expect.stringMatching(/still being quoted/) });
  });

  it("won work is live straight away: under Live Projects and ready to resource", () => {
    const ryan = ctxFor(N93_OFFICE);
    const e = ok(R.createEnquiry(ryan, { customerName: "Wyn Fictional", phone: "07700 900301", title: "Porch", description: "Oak porch", location: "Lingfield", source: "phone" }));
    const job = ok(R.convertToJob(ryan, { enquiryId: e.id }));
    expect(job.status).toBe("scheduled");
    expect(canAllocateTo(job)).toBe(true);
    const person = buildSnapshot(ryan).people.find((p) => !p.archivedAt)!;
    expect(Team.saveBooking(ryan, { jobId: job.id, date: "2027-04-07", allDay: true, personIds: [person.id], confirmOverlap: true }).ok).toBe(true);
  });

  it("a project added directly (no tender) starts live", () => {
    const ryan = ctxFor(N93_OFFICE);
    const c = R.listCustomers(ryan)[0];
    expect(ok(R.createJob(ryan, { customerId: c.id, title: "Emergency repair", location: "Crawley", quotedValue: 0 })).status).toBe("scheduled");
  });

  it("the rule: live = won and not finished", () => {
    for (const s of ["awaiting_deposit", "scheduled", "in_progress", "snagging"] as const) expect(canAllocateTo({ status: s })).toBe(true);
    for (const s of ["quoted", "lost", "completed"] as const) expect(canAllocateTo({ status: s })).toBe(false);
  });
});
