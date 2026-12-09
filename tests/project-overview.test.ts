import { describe, expect, it } from "vitest";
import { attentionItems, progressLabel, upcomingDays } from "@/lib/project-overview";
import type { Booking, Job, Material, Task, Variation } from "@/lib/types";

const job = (p: Partial<Job> = {}) => ({ id: "j1", title: "Hall LVT", status: "in_progress", startDate: "2027-03-01", endDate: "2027-03-05", siteAddress: "1 Oak Lane", location: "Guildford", ...p }) as Job;
const bk = (p: Partial<Booking>) => ({ id: Math.random().toString(36).slice(2), jobId: "j1", date: "2027-03-01", personIds: [], ...p }) as Booking;
const base = { bookings: [] as Booking[], tasks: [] as Task[], materials: [] as Material[], variations: [] as Variation[], today: "2027-03-02", logistics: true, money: true, manager: true, handoverStarted: false, fmt: (d: string) => d.slice(5) };

describe("project overview", () => {
  it("lists the unassigned project days from today, and nothing once everyone is allocated", () => {
    const j = job();
    const partly = attentionItems({ ...base, job: j, bookings: [bk({ date: "2027-03-02", endDate: "2027-03-03", personIds: ["p1"] })] });
    expect(partly.find((i) => i.kind === "unassigned")?.runs).toEqual([["2027-03-04", "2027-03-05"]]);
    const none = attentionItems({ ...base, job: j, bookings: [] });
    expect(none.find((i) => i.kind === "unassigned")?.text).toMatch(/^Nobody allocated yet/);
    const full = attentionItems({ ...base, job: j, bookings: [bk({ date: "2027-03-01", endDate: "2027-03-05", personIds: ["p1"] })] });
    expect(full).toEqual([]);
  });

  it("only shows items people can act on: money items need finance, handover needs the office", () => {
    const j = job({ status: "snagging" });
    const variations = [{ id: "v1", jobId: "j1", status: "proposed" } as Variation];
    const office = attentionItems({ ...base, job: j, variations, bookings: [bk({ date: "2027-03-01", endDate: "2027-03-05", personIds: ["p1"] })] }).map((i) => i.kind);
    expect(office).toEqual(expect.arrayContaining(["extras", "handover"]));
    const staff = attentionItems({ ...base, job: j, variations, money: false, manager: false }).map((i) => i.kind);
    expect(staff).not.toContain("extras");
    expect(staff).not.toContain("handover");
  });

  it("flags overdue tasks, late materials, no dates and a missing site address", () => {
    const kinds = attentionItems({
      ...base,
      job: job({ startDate: undefined, endDate: undefined, siteAddress: undefined }),
      tasks: [{ id: "t1", title: "Call", dueDate: "2027-03-01", done: false, relatedType: "job", relatedId: "j1" } as Task],
      materials: [{ id: "m1", jobId: "j1", item: "Underlay", status: "to_order", neededBy: "2027-03-03" } as Material],
    }).map((i) => i.kind);
    expect(kinds).toEqual(["no_dates", "overdue_tasks", "materials", "site"]);
  });

  it("coming up: who's on site, deliveries and unassigned days, from today", () => {
    const days = upcomingDays(job(), [bk({ date: "2027-03-02", personIds: ["p1"] }), bk({ date: "2027-03-03", kind: "delivery", personIds: ["p2"] })], "2027-03-02", { limit: 3 });
    expect(days.map((d) => [d.date, d.personIds, d.unassigned, d.logistics.length])).toEqual([
      ["2027-03-02", ["p1"], false, 0],
      ["2027-03-03", [], true, 1],
      ["2027-03-04", [], true, 0],
    ]);
  });

  it("progress label", () => {
    expect(progressLabel(job(), "2027-03-03")).toBe("Day 3 of 5");
    expect(progressLabel(job(), "2027-02-27")).toBe("Starts in 2 days");
    expect(progressLabel(job(), "2027-03-07")).toBe("2 days past the planned finish");
    expect(progressLabel(job({ status: "completed" }), "2027-03-03")).toBeUndefined();
  });
});
