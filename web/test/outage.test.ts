import { describe, expect, it } from "vitest";
import { RETRY_AFTER_SECONDS, jitter, retryAfterSeconds } from "@/lib/retry";

describe("retry spacing", () => {
  it("reads Retry-After seconds and falls back when it's missing or not a number", () => {
    expect(retryAfterSeconds("7")).toBe(7);
    expect(retryAfterSeconds(null)).toBe(RETRY_AFTER_SECONDS);
    expect(retryAfterSeconds("Wed, 21 Oct 2026 07:28:00 GMT", 5)).toBe(5);
    expect(retryAfterSeconds("0", 5)).toBe(5);
    expect(retryAfterSeconds("99999")).toBe(120);
  });

  it("stretches waits by up to 50% so clients don't retry in lockstep", () => {
    expect(jitter(10, 0)).toBe(10);
    expect(jitter(10, 0.999)).toBe(15);
    expect(jitter(10, 0.5)).toBe(13);
  });
});
