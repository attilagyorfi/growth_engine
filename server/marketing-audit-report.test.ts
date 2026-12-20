/**
 * Marketing-audit 5/7 – a riportnézet adatai: a legfontosabb javítások és a
 * mentett audit kiolvasása (régi auditok, sérült adat).
 */
import { describe, expect, it } from "vitest";
import { extractSignals } from "./marketingAudit/signals";
import { scoreMarketingAudit, type MarketingScore, type MeasuredInputs } from "./marketingAudit/score";
import { readMarketingScore, topFixes } from "./marketingAudit/report";
import { AUDIT_FIXTURES, loadFixtureHtml } from "./marketingAudit/fixtures";

const GOOD_MEASURED: MeasuredInputs = {
  hasSitemap: true,
  hasRobotsTxt: true,
  pageSpeedMobile: { performanceScore: 90, cls: 0.02 },
  brokenLinkCount: 0,
  jsRendered: false,
};

function scoreOf(id: string, measured: MeasuredInputs = GOOD_MEASURED): MarketingScore {
  const f = AUDIT_FIXTURES.find(x => x.id === id);
  if (!f) throw new Error(`Nincs ilyen mintaoldal: ${id}`);
  return scoreMarketingAudit(extractSignals(loadFixtureHtml(f.id), f.url), measured);
}

describe("topFixes – a legfontosabb javítások", () => {
  it("hibátlan oldalon üres a lista", () => {
    expect(topFixes(scoreOf("novekedesi-ugynokseg"))).toEqual([]);
  });

  it("legfeljebb 5, a legtöbb levont pont elöl, holtversenyben a terület sorrendje", () => {
    const fixes = topFixes(scoreOf("hianyos-marketing"));
    expect(fixes).toHaveLength(5);
    const points = fixes.map(f => f.points);
    expect([...points].sort((a, b) => b - a)).toEqual(points);
    expect(fixes[0]).toMatchObject({ findingId: "cta.none", areaId: "cta", areaLabel: "Cselekvésre hívás", points: 60 });
    for (const fix of fixes) {
      expect(fix.findingId.startsWith(`${fix.areaId}.`)).toBe(true);
      expect(fix.evidence.length).toBeGreaterThan(10);
    }
  });

  it("minden kihagyott hiba legfeljebb annyit von le, mint a lista utolsó eleme", () => {
    const m = scoreOf("hianyos-marketing");
    const fixes = topFixes(m);
    const chosen = new Set(fixes.map(f => f.findingId));
    const last = fixes[fixes.length - 1].points;
    for (const a of m.areas) for (const f of a.findings) if (!chosen.has(f.id)) expect(f.points).toBeLessThanOrEqual(last);
  });

  it("5-nél kevesebb hibánál mindet visszaadja", () => {
    const m = scoreOf("webshop-termekoldal");
    const total = m.areas.reduce((s, a) => s + a.findings.length, 0);
    expect(total).toBeLessThan(5);
    expect(topFixes(m)).toHaveLength(total);
  });

  it("determinisztikus, és a limitet tartja", () => {
    for (const f of AUDIT_FIXTURES) expect(topFixes(scoreOf(f.id))).toEqual(topFixes(scoreOf(f.id)));
    expect(topFixes(scoreOf("hianyos-marketing"), 3)).toEqual(topFixes(scoreOf("hianyos-marketing")).slice(0, 3));
    expect(topFixes(scoreOf("hianyos-marketing"), 0)).toEqual([]);
  });

  it("a nem mért területből nem hoz javítást", () => {
    const m = scoreOf("vekony-blogcikk", { ...GOOD_MEASURED, jsRendered: true });
    const fixes = topFixes(m);
    expect(fixes.some(f => f.areaId === "cta" || f.areaId === "trust")).toBe(false);
    // Kézzel: a nem mért területen maradt hiba sem kerülhet a listába.
    const base = scoreOf("hianyos-marketing");
    const forged = { ...base, areas: base.areas.map(a => (a.id === "cta" ? { ...a, measured: false, score: null, status: null } : a)) };
    expect(forged.areas.find(a => a.id === "cta")!.findings.length).toBeGreaterThan(0);
    expect(topFixes(forged).some(f => f.areaId === "cta")).toBe(false);
  });
});

describe("readMarketingScore – a mentett audit kiolvasása", () => {
  it("az új audit marketing-részét visszaadja", () => {
    const m = scoreOf("leadgyujto-szolgaltatas");
    // A mentés JSON-on megy át, ezt is ellenőrizzük.
    const saved = JSON.parse(JSON.stringify({ issues: [], marketing: m }));
    expect(readMarketingScore(saved)).toEqual(m);
  });

  it("a nem mért terület is érvényes", () => {
    const m = scoreOf("vekony-blogcikk", { ...GOOD_MEASURED, jsRendered: true });
    expect(readMarketingScore({ marketing: m })).toEqual(m);
  });

  it("régi audit, hiba miatti null és üres report: null", () => {
    expect(readMarketingScore({ issues: [], aiInsights: "" })).toBeNull();
    expect(readMarketingScore({ marketing: null })).toBeNull();
    expect(readMarketingScore(null)).toBeNull();
    expect(readMarketingScore(undefined)).toBeNull();
    expect(readMarketingScore("szöveg")).toBeNull();
  });

  it("ismeretlen verzió vagy sérült adat: null", () => {
    const m = scoreOf("hianyos-marketing");
    expect(readMarketingScore({ marketing: { ...m, version: 2 } })).toBeNull();
    expect(readMarketingScore({ marketing: { ...m, status: "ok" } })).toBeNull();
    expect(readMarketingScore({ marketing: { ...m, areas: m.areas.slice(0, 4) } })).toBeNull();
    expect(readMarketingScore({ marketing: { ...m, areas: [...m.areas].reverse() } })).toBeNull();
    const badFinding = m.areas.map((a, i) => (i === 0 ? { ...a, findings: [{ id: "seo.x", title: "x" }] } : a));
    expect(readMarketingScore({ marketing: { ...m, areas: badFinding } })).toBeNull();
    const badArea = m.areas.map((a, i) => (i === 1 ? { ...a, score: "40" } : a));
    expect(readMarketingScore({ marketing: { ...m, areas: badArea } })).toBeNull();
  });

  it("a területek felirata a mai magyar címke", () => {
    const m = scoreOf("hianyos-marketing");
    const old = { ...m, areas: m.areas.map(a => ({ ...a, label: "régi" })) };
    expect(readMarketingScore({ marketing: old })!.areas.map(a => a.label)).toEqual(m.areas.map(a => a.label));
  });
});
