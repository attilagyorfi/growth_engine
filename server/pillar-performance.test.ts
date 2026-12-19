import { describe, expect, it, vi } from "vitest";
import {
  buildPillarPlanHint,
  evaluatePillarPerformance,
  isRealProvider,
  measure,
  monthBounds,
  previousMonth,
  UNASSIGNED_PILLAR,
  type PublishedPost,
  type SocialHubPostMetric,
} from "./reports/pillarPerformance";
import { buildDeliveredPosts, loadPillarPerformance, loadPillarPlanHint, measureWindow } from "./socialHub/pillarMetrics";
import { SocialHubError } from "./socialHub/client";

const CONFIG = { baseUrl: "https://hub.example.test/api/v1", apiKey: "titkos-kulcs" };

function post(postId: string, pillar: string | null, day: string, shIds = [`sh-${postId}`]): PublishedPost {
  return { postId, pillar, socialHubPostIds: shIds, publishedAt: new Date(`${day}T10:00:00Z`) };
}

function metric(postId: string, likes: number, opts: Partial<SocialHubPostMetric> & { reach?: number } = {}): SocialHubPostMetric {
  return {
    post_id: postId,
    target_id: opts.target_id ?? `t-${postId}`,
    provider: opts.provider ?? "meta:facebook",
    captured_at: opts.captured_at ?? "2026-12-10T00:00:00Z",
    metrics: opts.metrics ?? { likes, comments: 0, shares: 0, saves: 0, reach: opts.reach ?? 100 },
  };
}

describe("measure", () => {
  it("összeadja a reakciókat, és elérés híján a megjelenést veszi", () => {
    expect(measure({ likes: 10, comments: 2, shares: 1, saves: 3, reach: 200 })).toEqual({ engagement: 16, reach: 200 });
    expect(measure({ likes: 5, impressions: 80 })).toEqual({ engagement: 5, reach: 80 });
    expect(measure({ likes: "sok", comments: -3, views: 40 })).toEqual({ engagement: 0, reach: 40 });
    expect(measure(null)).toEqual({ engagement: 0, reach: 0 });
  });

  it("a Social Hub mintaadata nem valós mérés", () => {
    expect(isRealProvider("mock:facebook")).toBe(false);
    expect(isRealProvider("meta:instagram")).toBe(true);
  });
});

describe("hónap-segédek", () => {
  it("monthBounds és previousMonth", () => {
    const { start, end } = monthBounds("2026-12");
    expect(start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(previousMonth(new Date("2027-01-15T12:00:00Z"))).toBe("2026-12");
    expect(() => monthBounds("2026-13")).toThrow();
  });

  it("measureWindow: a hónap elejétől legfeljebb 91 napig, de legfeljebb ma", () => {
    expect(measureWindow("2026-11", new Date("2026-12-19T01:00:00Z"))).toEqual({ from: "2026-11-01", to: "2026-12-19" });
    expect(measureWindow("2026-01", new Date("2026-12-19T01:00:00Z"))).toEqual({ from: "2026-01-01", to: "2026-04-02" });
    expect(measureWindow("2027-01", new Date("2026-12-19T01:00:00Z"))).toBeNull();
  });
});

describe("evaluatePillarPerformance", () => {
  const pillars = [
    { name: "Edukáció", percentage: 40, active: true },
    { name: "Termék", percentage: 40, active: true },
    { name: "Közösség", percentage: 20, active: true },
    { name: "Régi", percentage: 50, active: false },
  ];

  it("pillérenként átlagol, és az átlaghoz mérve javasol", () => {
    const posts = [
      post("a1", "Edukáció", "2026-11-03"),
      post("a2", "Edukáció", "2026-11-10"),
      post("b1", "Termék", "2026-11-05"),
      post("b2", "Termék", "2026-11-12"),
    ];
    const metrics = [metric("sh-a1", 30), metric("sh-a2", 50), metric("sh-b1", 10), metric("sh-b2", 10)];
    const r = evaluatePillarPerformance({ month: "2026-11", posts, metrics, profilePillars: pillars });

    expect(r.measuredPosts).toBe(4);
    expect(r.avgEngagement).toBe(25);
    const edu = r.pillars.find((p) => p.pillar === "Edukáció")!;
    const prod = r.pillars.find((p) => p.pillar === "Termék")!;
    const comm = r.pillars.find((p) => p.pillar === "Közösség")!;
    expect(edu).toMatchObject({ posts: 2, avgEngagement: 40, index: 1.6, action: "increase", engagementRate: 0.4, currentShare: 40 });
    expect(prod).toMatchObject({ posts: 2, avgEngagement: 10, index: 0.4, action: "decrease", currentShare: 40 });
    expect(comm).toMatchObject({ posts: 0, action: "no_posts", index: null, currentShare: 20 });
    // 45 / 35 / 20 → 100
    expect(edu.suggestedShare).toBe(45);
    expect(prod.suggestedShare).toBe(35);
    expect(comm.suggestedShare).toBe(20);
    expect(r.pillars.reduce((s, p) => s + p.suggestedShare, 0)).toBe(100);
    expect(r.pillars.some((p) => p.pillar === "Régi")).toBe(false);
    // Rangsor: a legjobb elöl.
    expect(r.pillars[0].pillar).toBe("Edukáció");
  });

  it("célonként a legutóbbi mérést veszi, a célokat posztonként összeadja", () => {
    const posts = [post("a1", "Edukáció", "2026-11-03"), post("a2", "Edukáció", "2026-11-04")];
    const metrics = [
      metric("sh-a1", 5, { target_id: "fb", captured_at: "2026-11-05T00:00:00Z" }),
      metric("sh-a1", 20, { target_id: "fb", captured_at: "2026-11-20T00:00:00Z" }),
      metric("sh-a1", 10, { target_id: "ig", provider: "meta:instagram" }),
      metric("sh-a2", 99, { provider: "mock:facebook" }),
    ];
    const r = evaluatePillarPerformance({ month: "2026-11", posts, metrics, profilePillars: [] });
    expect(r.measuredPosts).toBe(1);
    expect(r.unmeasuredPosts).toBe(1);
    expect(r.pillars[0]).toMatchObject({ pillar: "Edukáció", posts: 1, engagement: 30, reach: 200, action: "not_enough_data" });
  });

  it("csak a hónapban megjelent posztok számítanak, a pillér nélküliek külön csoportban", () => {
    const posts = [
      post("a1", "Edukáció", "2026-10-31"),
      post("a2", null, "2026-11-02"),
      { postId: "a3", pillar: "Edukáció", socialHubPostIds: ["sh-a3"], publishedAt: null },
    ];
    const metrics = [metric("sh-a1", 10), metric("sh-a2", 10), metric("sh-a3", 10)];
    const r = evaluatePillarPerformance({ month: "2026-11", posts, metrics, profilePillars: [] });
    expect(r.measuredPosts).toBe(1);
    expect(r.pillars.map((p) => p.pillar)).toEqual([UNASSIGNED_PILLAR]);
    expect(r.pillars[0].suggestedShare).toBeNull();
    expect(buildPillarPlanHint(r)).toBeNull();
  });

  it("inaktív vagy a profilban nem szereplő pillér nem kap arányt, és a promptba sem kerül", () => {
    const r = evaluatePillarPerformance({
      month: "2026-11",
      posts: [
        post("a1", "Edukáció", "2026-11-03"), post("a2", "Edukáció", "2026-11-04"),
        post("r1", "Régi", "2026-11-05"), post("r2", "Régi", "2026-11-06"),
        post("x1", "Ismeretlen", "2026-11-07"), post("x2", "Ismeretlen", "2026-11-08"),
      ],
      metrics: [metric("sh-a1", 10), metric("sh-a2", 10), metric("sh-r1", 80), metric("sh-r2", 80), metric("sh-x1", 60), metric("sh-x2", 60)],
      profilePillars: [{ name: "Edukáció", percentage: 100, active: true }, { name: "Régi", percentage: 50, active: false }],
    });
    const byName = Object.fromEntries(r.pillars.map((p) => [p.pillar, p]));
    expect(byName["Régi"]).toMatchObject({ action: "increase", currentShare: null, suggestedShare: null });
    expect(byName["Ismeretlen"]).toMatchObject({ currentShare: null, suggestedShare: null });
    expect(byName["Edukáció"]).toMatchObject({ action: "decrease", currentShare: 100, suggestedShare: 100 });
    const hint = buildPillarPlanHint(r)!;
    expect(hint).toContain("- Edukáció:");
    expect(hint).not.toContain("Régi");
    expect(hint).not.toContain("Ismeretlen");
  });

  it("aktív pillér nélküli profilnál a mért pillérek egyenlő arányból indulnak", () => {
    const r = evaluatePillarPerformance({
      month: "2026-11",
      posts: [post("a1", "A", "2026-11-03"), post("b1", "B", "2026-11-04")],
      metrics: [metric("sh-a1", 10), metric("sh-b1", 10)],
      profilePillars: [],
    });
    expect(r.pillars.map((p) => p.currentShare)).toEqual([50, 50]);
  });

  it("buildPillarPlanHint: mért poszt nélkül null, különben rövid szöveg a javasolt arányokkal", () => {
    const empty = evaluatePillarPerformance({ month: "2026-11", posts: [], metrics: [], profilePillars: pillars });
    expect(buildPillarPlanHint(empty)).toBeNull();

    const r = evaluatePillarPerformance({
      month: "2026-11",
      posts: [post("a1", "Edukáció", "2026-11-03"), post("a2", "Edukáció", "2026-11-05")],
      metrics: [metric("sh-a1", 10), metric("sh-a2", 10)],
      profilePillars: pillars,
    });
    const hint = buildPillarPlanHint(r)!;
    expect(hint).toContain("2026-11");
    expect(hint).toContain("- Edukáció: átlagos, maradhat; javasolt arány 40%");
    expect(hint).toContain("- Közösség: nem volt mért poszt");
  });
});

describe("buildDeliveredPosts", () => {
  it("a webhook megjelenési idejét használja, különben csak a publikált poszt saját idejét", () => {
    const sent = [
      { postId: "p1", socialHubPostId: "sh1", clientId: "c1" },
      { postId: "p1", socialHubPostId: "sh1b", clientId: "c2" },
      { postId: "p2", socialHubPostId: "sh2", clientId: "c1" },
      { postId: "p3", socialHubPostId: "sh3", clientId: "c1" },
      { postId: "p4", socialHubPostId: null, clientId: "c3" },
      { postId: "masik", socialHubPostId: "shx", clientId: "c9" },
    ];
    const rows = [
      { id: "p1", pillar: "Edukáció", status: "approved", publishedAt: null },
      { id: "p2", pillar: "Termék", status: "published", publishedAt: new Date("2026-11-09T08:00:00Z") },
      { id: "p3", pillar: null, status: "approved", publishedAt: new Date("2026-11-09T08:00:00Z") },
      { id: "p4", pillar: null, status: "draft", publishedAt: null },
    ];
    const states = [
      { socialHubPostId: "sh1", postId: "p1", publishedAtMs: Date.parse("2026-11-04T09:00:00Z") },
      { socialHubPostId: "sh1b", postId: "p1", publishedAtMs: Date.parse("2026-11-03T09:00:00Z") },
    ];
    const out = buildDeliveredPosts(sent, rows, states);
    expect(out.socialHubClientIds).toEqual(["c1", "c2"]);
    const byId = Object.fromEntries(out.posts.map((p) => [p.postId, p]));
    expect(byId.p1.socialHubPostIds).toEqual(["sh1", "sh1b"]);
    expect(byId.p1.publishedAt?.toISOString()).toBe("2026-11-03T09:00:00.000Z");
    expect(byId.p2.publishedAt?.toISOString()).toBe("2026-11-09T08:00:00.000Z");
    expect(byId.p3.publishedAt).toBeNull();
    expect(byId.p4).toBeUndefined();
    expect(byId.masik).toBeUndefined();
  });
});

describe("loadPillarPerformance", () => {
  const now = () => new Date("2026-12-19T01:00:00Z");
  const delivered = { posts: [post("a1", "Edukáció", "2026-11-03", ["sh-a1"])], socialHubClientIds: ["c1", "c2"] };

  it("kapcsolat nélkül nem hív semmit", async () => {
    const loadPosts = vi.fn();
    const out = await loadPillarPerformance({ profileId: "p", month: "2026-11", profilePillars: [] }, { now, config: null, loadPosts });
    expect(out).toEqual({ status: "skipped", reason: "not_configured" });
    expect(loadPosts).not.toHaveBeenCalled();
  });

  it("jövőbeli hónapra és küldött poszt nélkül kimarad", async () => {
    const createClient = vi.fn();
    expect(await loadPillarPerformance({ profileId: "p", month: "2027-01", profilePillars: [] }, { now, config: CONFIG, createClient }))
      .toEqual({ status: "skipped", reason: "future_month" });
    expect(await loadPillarPerformance({ profileId: "p", month: "2026-11", profilePillars: [] }, {
      now, config: CONFIG, createClient, loadPosts: async () => ({ posts: [], socialHubClientIds: [] }),
    })).toEqual({ status: "skipped", reason: "no_posts" });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("a kézbesítési napló minden Social Hub-ügyfelére lekér a mérési ablakkal", async () => {
    const getClientMetricsRange = vi.fn(async (clientId: string, from: string, to: string) => ({
      client_id: clientId, from, to, accounts: [],
      posts: clientId === "c1" ? [metric("sh-a1", 12)] : [],
    }));
    const out = await loadPillarPerformance({ profileId: "p", month: "2026-11", profilePillars: [] }, {
      now, config: CONFIG, loadPosts: async () => delivered, createClient: () => ({ getClientMetricsRange }),
    });
    expect(getClientMetricsRange.mock.calls).toEqual([["c1", "2026-11-01", "2026-12-19"], ["c2", "2026-11-01", "2026-12-19"]]);
    expect(out.status).toBe("ok");
    if (out.status === "ok") expect(out.result.pillars[0]).toMatchObject({ pillar: "Edukáció", engagement: 12 });
  });

  it("hibánál rövid, kulcsmentes üzenetet ad", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = await loadPillarPerformance({ profileId: "p", month: "2026-11", profilePillars: [] }, {
      now, config: CONFIG, loadPosts: async () => delivered,
      createClient: () => ({ getClientMetricsRange: async () => { throw new SocialHubError("timeout", "/clients/{id}/metrics"); } }),
    });
    expect(out.status).toBe("failed");
    const logged = spy.mock.calls.flat().join(" ");
    expect(logged).not.toContain(CONFIG.apiKey);
    expect(JSON.stringify(out)).not.toContain(CONFIG.apiKey);
    spy.mockRestore();
  });
});

describe("loadPillarPlanHint", () => {
  it("a tervezett hónap előtti hónapot értékeli (januárnál az előző év decemberét)", async () => {
    const getClientMetricsRange = vi.fn(async (clientId: string, from: string, to: string) => ({
      client_id: clientId, from, to, accounts: [], posts: [metric("sh-a1", 10), metric("sh-a2", 10)],
    }));
    const hint = await loadPillarPlanHint({ profileId: "p", year: 2027, monthIndex: 0 }, {
      now: () => new Date("2027-01-02T08:00:00Z"),
      config: CONFIG,
      loadProfilePillars: async () => [{ name: "Edukáció", percentage: 100, active: true }],
      loadPosts: async () => ({ posts: [post("a1", "Edukáció", "2026-12-03"), post("a2", "Edukáció", "2026-12-08")], socialHubClientIds: ["c1"] }),
      createClient: () => ({ getClientMetricsRange }),
    });
    expect(getClientMetricsRange).toHaveBeenCalledWith("c1", "2026-12-01", "2027-01-02");
    expect(hint).toContain("Edukáció");
  });

  it("a hónap közben tervezve a legutóbbi lezárt hónapot nézi", async () => {
    const getClientMetricsRange = vi.fn(async (clientId: string, from: string, to: string) => ({ client_id: clientId, from, to, accounts: [], posts: [] }));
    await loadPillarPlanHint({ profileId: "p", year: 2027, monthIndex: 0 }, {
      now: () => new Date("2026-12-19T08:00:00Z"),
      config: CONFIG,
      loadProfilePillars: async () => [],
      loadPosts: async () => ({ posts: [post("a1", "Edukáció", "2026-11-03")], socialHubClientIds: ["c1"] }),
      createClient: () => ({ getClientMetricsRange }),
    });
    expect(getClientMetricsRange).toHaveBeenCalledWith("c1", "2026-11-01", "2026-12-19");
  });

  it("soha nem dob: hibánál null", async () => {
    const hint = await loadPillarPlanHint({ profileId: "p", year: 2027, monthIndex: 0 }, {
      loadProfilePillars: async () => { throw new Error("adatbázis nem elérhető"); },
    });
    expect(hint).toBeNull();
  });
});
