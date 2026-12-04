import { POLL_FAST_MS, POLL_SLOW_MS, pollInterval } from "./polling";

describe("order polling", () => {
  it("polls quickly, then slowly, then stops", () => {
    expect(pollInterval(0, "PENDING", false)).toBe(POLL_FAST_MS);
    expect(pollInterval(14_999, "PENDING", false)).toBe(POLL_FAST_MS);
    expect(pollInterval(15_000, "PENDING", false)).toBe(POLL_SLOW_MS);
    expect(pollInterval(59_999, "PENDING", false)).toBe(POLL_SLOW_MS);
    expect(pollInterval(60_000, "PENDING", false)).toBe(false);
  });

  it("stops for a terminal status, a hidden document, or an unmounted query", () => {
    expect(pollInterval(1000, "CONFIRMED", false)).toBe(false);
    expect(pollInterval(1000, "REJECTED", false)).toBe(false);
    expect(pollInterval(1000, "FAILED", false)).toBe(false);
    expect(pollInterval(1000, "PENDING", true)).toBe(false);
    expect(pollInterval(1000, undefined, false)).toBe(POLL_FAST_MS);
  });
});
