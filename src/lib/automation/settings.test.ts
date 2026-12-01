import { describe, expect, it } from "vitest";
import { DEFAULT_AUTOMATION, isoWeek, parseAutomation, reviewerReminderKey, thresholdReached } from "./settings";

const D = (s: string) => new Date(s);
describe("automation settings", () => {
  it("merges and validates", () => {
    expect(parseAutomation({ reviewer_days_before: 5 }).reviewer_days_before).toBe(5);
    expect(parseAutomation({ reviewer_days_before: -1 })).toEqual(DEFAULT_AUTOMATION);
    expect(parseAutomation(null)).toEqual(DEFAULT_AUTOMATION);
  });
  it("thresholds", () => {
    expect(thresholdReached(5, [7, 21])).toBeNull();
    expect(thresholdReached(8, [7, 21])).toBe(7);
    expect(thresholdReached(40, [21, 7])).toBe(21);
  });
  it("reviewer reminder windows", () => {
    const s = { reviewer_days_before: 3, reviewer_overdue_every: 7 };
    expect(reviewerReminderKey(D("2027-01-10T12:00Z"), D("2027-01-05T12:00Z"), s)).toBeNull();
    expect(reviewerReminderKey(D("2027-01-10T12:00Z"), D("2027-01-08T12:00Z"), s)).toBe("before");
    expect(reviewerReminderKey(D("2027-01-10T12:00Z"), D("2027-01-10T13:00Z"), s)).toBe("overdue-0");
    expect(reviewerReminderKey(D("2027-01-10T12:00Z"), D("2027-01-17T13:00Z"), s)).toBe("overdue-1");
  });
  it("ISO weeks", () => {
    expect(isoWeek(D("2026-12-01T00:00Z"))).toBe("2026-W49");
    expect(isoWeek(D("2027-01-01T00:00Z"))).toBe("2026-W53");
  });
});
