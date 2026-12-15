import { describe, expect, it } from "vitest";
import { compactDays } from "@/lib/project-team";

// 2026-12-07 is a Monday.
const week = { startDate: "2026-12-07", endDate: "2026-12-11" };
const long = { startDate: "2026-12-04", endDate: "2026-12-19" };

describe("compactDays", () => {
  it("says Full project for whole-project allocations", () => {
    expect(compactDays({ mode: "full", days: ["2026-12-07"] }, week)).toBe("Full project");
  });
  it("uses weekday names when the project sits in one week", () => {
    expect(compactDays({ mode: "days", days: ["2026-12-09", "2026-12-10", "2026-12-11"] }, week)).toBe("Wed–Fri");
    expect(compactDays({ mode: "days", days: ["2026-12-07"] }, week)).toBe("Mon");
  });
  it("adds dates when the project spans weeks", () => {
    expect(compactDays({ mode: "days", days: ["2026-12-14", "2026-12-15", "2026-12-16"] }, long)).toBe("Mon 14–Wed 16 Dec");
    expect(compactDays({ mode: "days", days: ["2026-12-12", "2026-12-19"] }, long)).toBe("Sat 12 Dec, Sat 19 Dec");
  });
  it("reads runs split only by a weekend as one, and keeps long projects short", () => {
    // 13-week project from Mon 2 Nov 2026; Mon–Fri bookings each week.
    const big = { startDate: "2026-11-02", endDate: "2027-01-29" };
    const weeks = ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"].flatMap((mon) => [0, 1, 2, 3, 4].map((i) => new Date(Date.parse(mon) + i * 864e5).toISOString().slice(0, 10)));
    expect(compactDays({ mode: "days", days: weeks }, big)).toBe("16 Nov – 18 Dec");
    expect(compactDays({ mode: "days", days: ["2026-12-07", "2026-12-08", "2026-12-09"] }, big)).toBe("7–9 Dec");
    // On a project that works Saturdays, a Saturday gap is a real gap.
    expect(compactDays({ mode: "days", days: ["2026-12-11", "2026-12-14"] }, { ...long, weekendWork: "saturday" as const })).toBe("Fri 11 Dec, Mon 14 Dec");
    expect(compactDays({ mode: "days", days: ["2026-12-11", "2026-12-14"] }, long)).toBe("Fri 11–Mon 14 Dec");
  });

  it("summarises more than two runs", () => {
    expect(compactDays({ mode: "days", days: ["2026-12-07", "2026-12-09", "2026-12-11", "2026-12-15"] }, long)).toBe("Mon 7 Dec, Wed 9 Dec +2 more");
  });
});
