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
  it("summarises more than two runs", () => {
    expect(compactDays({ mode: "days", days: ["2026-12-07", "2026-12-09", "2026-12-11", "2026-12-15"] }, long)).toBe("Mon 7 Dec, Wed 9 Dec +2 more");
  });
});
