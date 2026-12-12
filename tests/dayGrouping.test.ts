import { describe, expect, it } from "vitest";
import { formatDayHeading, formatLocalTime, groupByLocalDay } from "../src/logic/budget";

const now = new Date(2026, 11, 12, 15, 0, 0);

describe("formatDayHeading", () => {
  it("labels today and yesterday", () => {
    expect(formatDayHeading(new Date(2026, 11, 12, 1).toISOString(), now)).toBe("Today");
    expect(formatDayHeading(new Date(2026, 11, 11, 23).toISOString(), now)).toBe("Yesterday");
  });

  it("uses day and month for older dates, adding year when different", () => {
    expect(formatDayHeading(new Date(2026, 11, 10, 9).toISOString(), now)).toBe("10 Dec");
    expect(formatDayHeading(new Date(2025, 0, 3, 9).toISOString(), now)).toBe("3 Jan 2025");
  });
});

describe("formatLocalTime", () => {
  it("formats 12h and 24h", () => {
    const iso = new Date(2026, 11, 12, 15, 5).toISOString();
    expect(formatLocalTime(iso, "12h")).toBe("3:05 PM");
    expect(formatLocalTime(iso, "24h")).toBe("15:05");
  });
});

describe("groupByLocalDay", () => {
  it("groups consecutive entries by local day", () => {
    const entries = [
      { createdAt: new Date(2026, 11, 12, 14).toISOString(), id: "a" },
      { createdAt: new Date(2026, 11, 12, 9).toISOString(), id: "b" },
      { createdAt: new Date(2026, 11, 10, 9).toISOString(), id: "c" }
    ];
    const groups = groupByLocalDay(entries, now);
    expect(groups.map((g) => g.heading)).toEqual(["Today", "10 Dec"]);
    expect(groups[0]?.items.map((i) => i.id)).toEqual(["a", "b"]);
  });
});
