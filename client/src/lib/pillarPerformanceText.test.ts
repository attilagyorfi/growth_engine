import { describe, expect, it } from "vitest";
import { formatRate, pillarSkipText, PILLAR_ACTION_LABEL, recentMonths } from "./pillarPerformanceText";

describe("pillarPerformanceText", () => {
  it("az utolsó lezárt hónapokat adja, a legfrissebbel kezdve", () => {
    const months = recentMonths(new Date(2027, 0, 15), 3);
    expect(months.map((m) => m.value)).toEqual(["2026-12", "2026-11", "2026-10"]);
  });

  it("minden kimaradási oknak és javaslatnak van szövege", () => {
    for (const reason of ["not_configured", "no_posts", "future_month"] as const) expect(pillarSkipText(reason)).toBeTruthy();
    expect(Object.keys(PILLAR_ACTION_LABEL)).toHaveLength(5);
  });

  it("az arányt százalékban írja, hiányzó értéknél kötőjel", () => {
    expect(formatRate(0.1234)).toBe("12,3%");
    expect(formatRate(null)).toBe("–");
  });
});
