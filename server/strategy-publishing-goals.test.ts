import { describe, expect, it } from "vitest";
import {
  budapestDay,
  detectPlatform,
  evaluateGoal,
  evaluateTaskGoals,
  parsePublishingGoal,
  periodRange,
} from "./strategy/publishingGoals";

describe("parsePublishingGoal", () => {
  it.each([
    ["Heti 3 LinkedIn-poszt", { period: "week", count: 3, platform: "linkedin" }],
    ["heti 3 LinkedIn poszt a szakmai témákról", { period: "week", count: 3, platform: "linkedin" }],
    ["Hetente 2 Instagram reel", { period: "week", count: 2, platform: "instagram" }],
    ["Havi 8 Facebook-bejegyzés", { period: "month", count: 8, platform: "facebook" }],
    ["Havonta 4 blogcikk", { period: "month", count: 4, platform: null }],
    ["3 LinkedIn-posztot hetente", { period: "week", count: 3, platform: "linkedin" }],
    ["Heti 2x poszt", { period: "week", count: 2, platform: null }],
    ["Egy héten 5 új TikTok-videó", { period: "week", count: 5, platform: "tiktok" }],
  ])("%s", (title, expected) => {
    expect(parsePublishingGoal({ title })).toEqual(expected);
  });

  it("a leírásból és a platform-mezőből is olvas", () => {
    expect(parsePublishingGoal({ title: "Láthatóság növelése", description: "Heti 2 poszt.", platform: "LinkedIn" }))
      .toEqual({ period: "week", count: 2, platform: "linkedin" });
  });

  it("nem publikálási feladatnál null", () => {
    expect(parsePublishingGoal({ title: "Weboldal sebességének javítása" })).toBeNull();
    expect(parsePublishingGoal({ title: "Heti 3 ügyfélhívás" })).toBeNull();
    expect(parsePublishingGoal({ title: "Heti 0 poszt" })).toBeNull();
    expect(parsePublishingGoal({ title: "Növeld 30%-kal a posztok elérését" })).toBeNull();
  });

  it("több platformnál nem választ", () => {
    expect(detectPlatform("Facebook és Instagram")).toBeNull();
    expect(parsePublishingGoal({ title: "Heti 3 poszt Facebookon és Instagramon" })).toEqual({ period: "week", count: 3, platform: null });
  });
});

describe("periodRange", () => {
  it("hétfőtől vasárnapig, és az előző hét", () => {
    // 2026-12-19 szombat
    expect(periodRange("week", "2026-12-19")).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(periodRange("week", "2026-12-14", -1)).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(periodRange("week", "2026-12-20")).toEqual({ from: "2026-12-14", to: "2026-12-20" });
  });

  it("naptári hónap, évfordulón is", () => {
    expect(periodRange("month", "2027-01-05", -1)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodRange("month", "2027-02-10")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
  });

  it("budapestDay a helyi napot adja", () => {
    expect(budapestDay(new Date("2026-12-13T23:30:00Z"))).toBe("2026-12-14");
  });
});

describe("evaluateGoal", () => {
  const now = new Date("2026-12-19T10:00:00Z");
  const posts = [
    { platform: "linkedin", publishedAt: new Date("2026-12-14T08:00:00Z") },
    { platform: "linkedin", publishedAt: new Date("2026-12-16T08:00:00Z") },
    { platform: "facebook", publishedAt: new Date("2026-12-17T08:00:00Z") },
    { platform: "linkedin", publishedAt: new Date("2026-12-08T08:00:00Z") },
    { platform: "linkedin", publishedAt: new Date("2026-12-10T08:00:00Z") },
    { platform: "linkedin", publishedAt: new Date("2026-12-12T08:00:00Z") },
    // vasárnap késő este UTC → Budapest szerint már hétfő, a mostani héthez tartozik
    { platform: "linkedin", publishedAt: new Date("2026-12-13T23:30:00Z") },
  ];

  it("platformra szűr, és a mostani és az előző hetet is nézi", () => {
    const r = evaluateGoal({ period: "week", count: 3, platform: "linkedin" }, posts, now);
    expect(r.current).toEqual({ from: "2026-12-14", to: "2026-12-20", published: 3, met: true });
    expect(r.previous).toEqual({ from: "2026-12-07", to: "2026-12-13", published: 3, met: true });
  });

  it("platform nélkül minden poszt számít", () => {
    const r = evaluateGoal({ period: "week", count: 5, platform: null }, posts, now);
    expect(r.current).toMatchObject({ published: 4, met: false });
  });

  it("havi cél", () => {
    const r = evaluateGoal({ period: "month", count: 8, platform: null }, posts, now);
    expect(r.current).toMatchObject({ from: "2026-12-01", to: "2026-12-31", published: 7, met: false });
  });

  it("evaluateTaskGoals csak a publikálási célú feladatokat adja vissza", () => {
    const out = evaluateTaskGoals([
      { id: "t1", title: "Heti 3 LinkedIn-poszt" },
      { id: "t2", title: "Ügyfélinterjúk szervezése" },
    ], posts, now);
    expect(Object.keys(out)).toEqual(["t1"]);
    expect(out.t1.current.met).toBe(true);
  });
});
