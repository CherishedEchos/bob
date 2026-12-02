/**
 * Diary entries: anything on the calendar with a free-text title — standalone
 * or linked to any project — alongside project resource allocations, which
 * still need a live project. People on an entry are busy (clash checks); an
 * entry with nobody on it is for everyone and blocks no one. Fictional data.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { ctxFor, freshDb, N93_OFFICE, N93_STAFF, RDG_OWNER } from "./helpers";
import * as R from "@/server/services/records";
import * as Team from "@/server/services/team";
import { buildSnapshot } from "@/server/services/snapshot";
import { diarySummary, allocatedIn } from "@/lib/diary";
import { buildIcs } from "@/server/services/calendar";

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
beforeEach(() => freshDb());
const DAY = "2027-06-14";

describe("Diary entries", () => {
  it("a standalone entry needs only a title; linking to any project is optional", () => {
    const ryan = ctxFor(N93_OFFICE);
    const person = buildSnapshot(ryan).people.find((p) => !p.archivedAt)!;
    const mot = ok(Team.saveBooking(ryan, { title: "Van MOT", date: DAY, startTime: "09:00", endTime: "10:00", personIds: [person.id] }));
    expect(mot).toMatchObject({ title: "Van MOT", jobId: "" });
    // Linked to a project still being quoted: fine for an entry (e.g. a survey or meeting)…
    const c = R.listCustomers(ryan)[0];
    const quoted = ok(R.createJob(ryan, { customerId: c.id, title: "Loft survey", location: "Horley", quotedValue: 0, status: "quoted" }));
    expect(Team.saveBooking(ryan, { title: "Site survey", jobId: quoted.id, date: DAY, allDay: true, personIds: [] }).ok).toBe(true);
    // …but a resource allocation to it is still refused.
    expect(Team.saveBooking(ryan, { jobId: quoted.id, date: DAY, allDay: true, personIds: [person.id] })).toMatchObject({ ok: false });
    // Nothing to say what it is: refused.
    expect(Team.saveBooking(ryan, { date: DAY, allDay: true, personIds: [] })).toMatchObject({ ok: false, fieldErrors: { title: expect.any(String) } });
    // An entry never moves a project's dates.
    expect(R.getJob(ryan, quoted.id)!.startDate).toBeUndefined();
  });

  it("people on an entry are busy (clash check); an entry for everyone blocks no one", () => {
    const ryan = ctxFor(N93_OFFICE);
    const person = buildSnapshot(ryan).people.find((p) => !p.archivedAt)!;
    ok(Team.saveBooking(ryan, { title: "Training course", date: DAY, startTime: "09:00", endTime: "17:00", personIds: [person.id] }));
    const job = R.listJobs(ryan).find((j) => j.status === "scheduled" || j.status === "in_progress")!;
    const clash = Team.saveBooking(ryan, { jobId: job.id, date: DAY, startTime: "10:00", endTime: "12:00", personIds: [person.id] });
    expect(clash).toMatchObject({ ok: false, code: "conflict" });
    expect(clash.clashes?.[0]).toMatchObject({ personName: person.name });
    // A company-wide entry (nobody on it) doesn't count as "needs someone" or block anybody.
    const party = ok(Team.saveBooking(ryan, { title: "Christmas lunch", date: "2027-06-15", startTime: "12:00", endTime: "15:00", personIds: [] }));
    const s = diarySummary(buildSnapshot(ryan).bookings, [], new Map(), "2027-06-15", "2027-06-15");
    expect(s.unassigned).toBe(0);
    expect(Team.saveBooking(ryan, { jobId: job.id, date: "2027-06-15", startTime: "12:00", endTime: "14:00", personIds: [person.id] }).ok).toBe(true);
    // An entry linked to a project doesn't count as someone allocated to it.
    ok(Team.saveBooking(ryan, { title: "H&S inspection", jobId: job.id, date: "2027-06-20", allDay: true, personIds: [person.id], confirmOverlap: true }));
    expect(allocatedIn(job.id, buildSnapshot(ryan).bookings.filter((b) => b.date === "2027-06-20"), "2027-06-20", "2027-06-20")).toBe(false);
    expect(party.title).toBe("Christmas lunch");
  });

  it("can be edited and deleted by people who manage the diary (Staff included), within their own business", () => {
    const staff = ctxFor(N93_STAFF);
    const e = ok(Team.saveBooking(staff, { title: "Meeting with architect", date: DAY, startTime: "14:00", endTime: "15:00", personIds: [] }));
    ok(Team.saveBooking(staff, { id: e.id, title: "Meeting with architect (moved)", date: DAY, startTime: "15:00", endTime: "16:00", personIds: [] }));
    expect(buildSnapshot(staff).bookings.find((b) => b.id === e.id)).toMatchObject({ title: "Meeting with architect (moved)", startTime: "15:00" });
    expect(Team.deleteBooking(ctxFor(RDG_OWNER), e.id)).toMatchObject({ ok: false });
    expect(buildSnapshot(ctxFor(RDG_OWNER)).bookings.some((b) => b.id === e.id)).toBe(false);
    ok(Team.deleteBooking(staff, e.id));
    expect(buildSnapshot(staff).bookings.some((b) => b.id === e.id)).toBe(false);
  });

  it("appears in calendar feeds by its title", () => {
    const ryan = ctxFor(N93_OFFICE);
    const e = ok(Team.saveBooking(ryan, { title: "Fire safety training", date: DAY, startTime: "09:00", endTime: "12:00", personIds: [] }));
    const ics = buildIcs({ calendarName: "Test", tz: "Europe/London", bookings: [e], jobs: new Map(), people: new Map(), host: "bob.test" });
    expect(ics).toContain("SUMMARY:Fire safety training");
  });
});
