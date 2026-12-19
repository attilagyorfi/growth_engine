import { describe, expect, it } from "vitest";
import { currentGoalText, previousGoalText } from "./publishingGoalText";

describe("publishingGoalText", () => {
  it("heti platformos cél", () => {
    const p = { goal: { period: "week" as const, count: 3, platform: "linkedin" }, current: { published: 2, met: false }, previous: { published: 3, met: true } };
    expect(currentGoalText(p)).toBe("Ezen a héten 2/3 LinkedIn-poszt jelent meg");
    expect(previousGoalText(p)).toBe("Múlt héten teljesült (3/3)");
  });

  it("havi cél platform nélkül", () => {
    const p = { goal: { period: "month" as const, count: 8, platform: null }, current: { published: 8, met: true }, previous: { published: 5, met: false } };
    expect(currentGoalText(p)).toBe("Ebben a hónapban 8/8 poszt jelent meg");
    expect(previousGoalText(p)).toBe("Múlt hónapban nem teljesült (5/8)");
  });
});
