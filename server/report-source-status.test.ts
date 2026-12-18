/**
 * G3-kapu: riportforrások állapota profilonként (tiszta függvény, DB nélkül).
 */
import { describe, it, expect } from "vitest";
import { evaluateProfileSources, formatSourceReport, type ConnectionInfo, type SourceEnv } from "./reports/sourceStatus";

const env = (over: Partial<SourceEnv> = {}): SourceEnv => ({
  live: new Set(["ga4", "search_console", "google_ads"]),
  googleOAuthConfigured: true,
  googleAdsConfigured: true,
  socialHub: "ok",
  demo: false,
  ...over,
});

const conn = (platform: string, over: Partial<ConnectionInfo> = {}): ConnectionInfo => ({
  platform, connected: true, externalAccountId: `acc-${platform}`, lastSyncError: null, ...over,
});

const stateOf = (r: ReturnType<typeof evaluateProfileSources>, source: string) => r.sources.find((s) => s.source === source)!;

describe("evaluateProfileSources", () => {
  it("minden forrás élő, ha be van állítva, csatlakoztatva és párosítva", () => {
    const r = evaluateProfileSources({
      id: "p1", name: "Teszt Kft.", externalRef: "teszt",
      connections: [conn("ga4"), conn("search_console"), conn("google_ads")],
      lastDataDay: { ga4: "2026-12-17", linkedin: "2026-12-16", facebook: "2026-12-17" },
    }, env());
    expect(r.liveCount).toBe(4);
    expect(stateOf(r, "ga4")).toMatchObject({ state: "live", lastDataDay: "2026-12-17" });
    expect(stateOf(r, "social")).toMatchObject({ state: "live", lastDataDay: "2026-12-17" });
  });

  it("a LIVE_METRIC_PLATFORMS-ból hiányzó platform mintaadat, kapcsolattal is", () => {
    const r = evaluateProfileSources({ id: "p1", name: "X", connections: [conn("ga4")] }, env({ live: new Set() }));
    expect(stateOf(r, "ga4")).toMatchObject({ state: "sample", detail: expect.stringContaining("Van kapcsolat") });
    expect(stateOf(r, "search_console").state).toBe("sample");
  });

  it("hiányzó szerveroldali beállítás: Google OAuth, Ads developer token", () => {
    const r = evaluateProfileSources({ id: "p1", name: "X", connections: [conn("ga4"), conn("google_ads")] },
      env({ googleOAuthConfigured: false, googleAdsConfigured: false }));
    expect(stateOf(r, "ga4").state).toBe("not_configured");
    expect(stateOf(r, "google_ads").detail).toContain("developer token");
  });

  it("nincs kapcsolat, fiókválasztásra vár, bontott kapcsolat", () => {
    const r = evaluateProfileSources({
      id: "p1", name: "X",
      connections: [conn("ga4", { externalAccountId: "pending:abc", connected: false }), conn("search_console", { connected: false })],
    }, env());
    expect(stateOf(r, "ga4").state).toBe("pending");
    expect(stateOf(r, "search_console").state).toBe("not_connected");
    expect(stateOf(r, "google_ads").state).toBe("not_connected");
  });

  it("szinkronhiba: élő, de hibás", () => {
    const r = evaluateProfileSources({ id: "p1", name: "X", connections: [conn("ga4", { lastSyncError: "A Google-hozzáférés megszűnt." })] }, env());
    expect(stateOf(r, "ga4")).toMatchObject({ state: "live_error", detail: expect.stringContaining("megszűnt") });
  });

  it("visszavont Google-hozzáférés: a tárolt hibát mutatja", () => {
    const r = evaluateProfileSources({ id: "p1", name: "X", connections: [conn("ga4", { connected: false, lastSyncError: "A Google-hozzáférés megszűnt. Csatlakoztasd újra a forrást." })] }, env());
    expect(stateOf(r, "ga4")).toMatchObject({ state: "not_connected", detail: expect.stringContaining("Csatlakoztasd újra") });
  });

  it("Social Hub: csak márkán párosítva élő; szóközös azonosító nem párosítás", () => {
    const base = { id: "p1", name: "X", connections: [] };
    expect(stateOf(evaluateProfileSources({ ...base, externalRef: null, brandSocialRefs: ["marka-a", null] }, env()), "social"))
      .toMatchObject({ state: "live", detail: expect.stringContaining("Csak márkán párosítva (1 márka)") });
    expect(stateOf(evaluateProfileSources({ ...base, externalRef: "  ", brandSocialRefs: [" "] }, env()), "social").state).toBe("not_connected");
    expect(stateOf(evaluateProfileSources({ ...base, externalRef: "x" }, env()), "social").detail).toContain("nem ellenőrzi");
  });

  it("Social Hub: nincs beállítva, hibás, nincs párosítva", () => {
    const base = { id: "p1", name: "X", connections: [] };
    expect(stateOf(evaluateProfileSources({ ...base, externalRef: "x" }, env({ socialHub: "not_configured" })), "social").state).toBe("not_configured");
    expect(stateOf(evaluateProfileSources({ ...base, externalRef: "x" }, env({ socialHub: "error" })), "social").detail).toContain("nem olvasható");
    expect(stateOf(evaluateProfileSources({ ...base, externalRef: null }, env()), "social").state).toBe("not_connected");
  });
});

describe("formatSourceReport", () => {
  it("olvasható lista fiókazonosító nélkül", () => {
    const e = env({ live: new Set(["ga4"]) });
    const r = evaluateProfileSources({ id: "p1", name: "Teszt Kft.", externalRef: "teszt", connections: [conn("ga4", { externalAccountId: "properties/123456" })] }, e);
    const text = formatSourceReport([r], e);
    expect(text).toContain("Élőre állítva (LIVE_METRIC_PLATFORMS): GA4");
    expect(text).toContain("Teszt Kft. (p1) – élő forrás: 2/4");
    expect(text).toMatch(/\[x\] GA4\s+élő/);
    expect(text).toMatch(/\[ \] Search Console\s+mintaadat/);
    expect(text).not.toContain("properties/123456");
  });

  it("a fejléc kimondja, ha a riport DEMO-jelölést kap, akkor is, ha minden forrás élő", () => {
    const e = env({ demo: true });
    const r = evaluateProfileSources({ id: "p1", name: "X", externalRef: "x", connections: [conn("ga4"), conn("search_console"), conn("google_ads")] }, e);
    expect(r.liveCount).toBe(4);
    const text = formatSourceReport([r], e);
    expect(text).toContain("A riport DEMO-jelölést kap: IGEN");
    expect(text).toContain("Meta Ads");
    expect(formatSourceReport([r], env())).toContain("A riport DEMO-jelölést kap: nem.");
  });

  it("üres lista és mintaadat-mód", () => {
    const e = env({ live: new Set(), socialHub: "not_configured" });
    const text = formatSourceReport([], e);
    expect(text).toContain("egyik sem, minden Google-forrás mintaadat");
    expect(text).toContain("Nincs aktív profil.");
  });
});
