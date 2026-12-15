/**
 * Existing bookings are never silently changed by the working-days setting (fictional Oakline data only).
 * A project booked Monday to Sunday before working days existed keeps its weekend bookings when the team
 * is re-saved, when someone else is added, and when a person's weekdays change.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ctxFor, freshDb } from "./helpers";
import { draftDays, draftsFrom, pickerDays, projectTeam } from "@/lib/project-team";
import type { Job } from "@/lib/types";
import { listBookings, listPeople, saveBooking } from "@/server/services/team";
import { createJob, getJob } from "@/server/services/records";
import { saveProjectTeam } from "@/server/services/project-team";
import { rangeKeys } from "@/lib/dates";

const SAT = "2027-06-12", SUN = "2027-06-13";

describe("weekend bookings made before working days were set", () => {
  beforeEach(() => {
    process.env.BOB_DEMO_ORGS = "oakline";
    freshDb();
  });
  afterAll(() => {
    delete process.env.BOB_DEMO_ORGS;
    freshDb();
  });

  const setup = () => {
    const ctx = ctxFor("matt@oakline.example");
    // Mon 7 – Sun 13 June 2027, no weekend working set (Mon–Fri).
    const made = createJob(ctx, { customerName: "Imaginary Customer", title: "Fictional rear extension", location: "Farnham", quotedValue: 9000, status: "scheduled", startDate: "2027-06-07", endDate: SUN });
    if (!made.ok) throw new Error(made.error);
    const people = listPeople(ctx);
    const pid = (n: string) => people.find((p) => p.name.startsWith(n))!.id;
    // The existing booking: Ryo, every day including the weekend (as saved before working days existed).
    const b = saveBooking(ctx, { jobId: made.value.id, date: "2027-06-07", endDate: SUN, allDay: true, personIds: [pid("Ryo")], confirmOverlap: true });
    if (!b.ok) throw new Error("booking");
    const daysOf = (person: string) =>
      listBookings(ctx).filter((x) => x.jobId === made.value.id && !x.kind && !x.title && x.personIds.includes(pid(person))).flatMap((x) => rangeKeys(x.date, x.endDate ?? x.date)).sort();
    const job = () => getJob(ctx, made.value.id) as Job;
    return { ctx, id: made.value.id, pid, daysOf, job };
  };

  it("reads the weekend days as part of the allocation (full project plus the weekend)", () => {
    const { job, ctx, pid } = setup();
    const t = projectTeam(job(), listBookings(ctx)).find((x) => x.personId === pid("Ryo"))!;
    expect(t.mode).toBe("full");
    expect(t.days).toContain(SAT);
    expect(t.days).toContain(SUN);
    expect(t.outside).toEqual([]);
  });

  it("re-saving the team unchanged changes nothing", () => {
    const { ctx, id, job, daysOf } = setup();
    const before = daysOf("Ryo");
    const r = saveProjectTeam(ctx, id, { members: draftsFrom(projectTeam(job(), listBookings(ctx))) });
    expect(r).toMatchObject({ ok: true, value: { changed: 0 } });
    expect(daysOf("Ryo")).toEqual(before);
    expect(before).toHaveLength(7);
  });

  it("adding someone else leaves the existing weekend booking alone", () => {
    const { ctx, id, job, daysOf, pid } = setup();
    const members = [...draftsFrom(projectTeam(job(), listBookings(ctx))), { personId: pid("Jade"), mode: "full" as const, days: [] }];
    expect(saveProjectTeam(ctx, id, { members, confirmOverlap: true }).ok).toBe(true);
    expect(daysOf("Ryo")).toContain(SAT);
    expect(daysOf("Ryo")).toContain(SUN);
    // New allocations follow the working days (Mon–Fri) unless weekends are designated.
    expect(daysOf("Jade")).toEqual(["2027-06-07", "2027-06-08", "2027-06-09", "2027-06-10", "2027-06-11"]);
  });

  it("changing a person's weekdays keeps their weekend days; they can still be removed deliberately", () => {
    const { ctx, id, job, daysOf, pid } = setup();
    const ryo = projectTeam(job(), listBookings(ctx)).find((x) => x.personId === pid("Ryo"))!;
    const fewer = ryo.days.filter((d) => d !== "2027-06-09");
    expect(saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "days", days: fewer }] }).ok).toBe(true);
    expect(daysOf("Ryo")).toEqual(fewer);
    // The weekend days are offered in the day picker, so they can be taken off on purpose.
    expect(pickerDays({ days: fewer }, job())).toEqual(expect.arrayContaining([SAT, SUN]));
    const noWeekend = fewer.filter((d) => d !== SAT && d !== SUN);
    expect(saveProjectTeam(ctx, id, { members: [{ personId: pid("Ryo"), mode: "days", days: noWeekend }] }).ok).toBe(true);
    expect(daysOf("Ryo")).toEqual(noWeekend);
  });

  it("full project adds every working day to days already chosen", () => {
    const j = { startDate: "2027-06-07", endDate: SUN } as Job;
    expect(draftDays({ mode: "full", days: [SAT] }, j)).toEqual(["2027-06-07", "2027-06-08", "2027-06-09", "2027-06-10", "2027-06-11", SAT]);
    expect(draftDays({ mode: "full", days: [] }, j)).toHaveLength(5);
    expect(draftDays({ mode: "days", days: ["2027-06-20"] }, j)).toEqual([]);
  });
});
