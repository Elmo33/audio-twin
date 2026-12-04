import { describe, expect, it } from "vitest";
import { pairsOfPeople } from "@/lib/stats";

const pair = (aKey: string, bKey: string, met = false, twoWay = false) => ({ aKey, bKey, met, twoWay });

describe("public pair counts count people, not accounts", () => {
  it("drops a pair of one person's own accounts", () => {
    expect(pairsOfPeople([pair("@same", "@same", true, true)])).toEqual([]);
  });

  it("counts re-submitted accounts of the same two people once, keeping met and two-way", () => {
    const out = pairsOfPeople([
      pair("@ana", "@bo"),
      pair("@bo", "@ana", true),
      pair("@ana", "@bo", false, true),
    ]);
    expect(out).toEqual([{ met: true, twoWay: true }]);
  });

  it("keeps different people apart", () => {
    expect(pairsOfPeople([pair("@ana", "@bo"), pair("@ana", "user-3"), pair("user-4", "user-5")])).toHaveLength(3);
  });
});
