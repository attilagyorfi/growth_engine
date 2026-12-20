/**
 * Marketing-audit 4/7 – szabályalapú pontozás az öt mintaoldalon.
 *
 * A mért adatokat (sitemap, robots.txt, PageSpeed, törött linkek) rögzített
 * bemenetként kapja, így a pontszám hálózat nélkül, mindig ugyanaz.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractSignals } from "./marketingAudit/signals";
import { scoreMarketingAudit, statusFor, STATUS_LABELS, type MeasuredInputs, type AreaId } from "./marketingAudit/score";
import { AUDIT_FIXTURES, loadFixtureHtml } from "./marketingAudit/fixtures";

/** Minden mért adat rendben: a mintaoldalak pontszáma csak a HTML-től függ. */
const GOOD_MEASURED: MeasuredInputs = {
  hasSitemap: true,
  hasRobotsTxt: true,
  pageSpeedMobile: { performanceScore: 90, cls: 0.02 },
  brokenLinkCount: 0,
  jsRendered: false,
};

function scoreOf(id: string, measured: MeasuredInputs = GOOD_MEASURED) {
  const f = AUDIT_FIXTURES.find(x => x.id === id);
  if (!f) throw new Error(`Nincs ilyen mintaoldal: ${id}`);
  return scoreMarketingAudit(extractSignals(loadFixtureHtml(f.id), f.url), measured);
}

function summary(id: string, measured?: MeasuredInputs) {
  const r = scoreOf(id, measured);
  const areas = Object.fromEntries(r.areas.map(a => [a.id, `${a.score} ${a.status}`])) as Record<AreaId, string>;
  return { score: r.score, status: r.status, areas };
}

function findingIds(id: string, area: AreaId, measured?: MeasuredInputs) {
  return scoreOf(id, measured).areas.find(a => a.id === area)!.findings.map(f => f.id);
}

describe("marketing-audit pontozás a mintaoldalakon", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("hálózat tiltva a tesztben"); }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("az öt terület mindig ugyanabban a sorrendben, magyar címkével", () => {
    const r = scoreOf("novekedesi-ugynokseg");
    expect(r.areas.map(a => [a.id, a.label])).toEqual([
      ["seo", "SEO"],
      ["cta", "Cselekvésre hívás"],
      ["content", "Tartalom érthetősége"],
      ["trust", "UX és bizalom"],
      ["technical", "Technikai alapok"],
    ]);
    expect(r.version).toBe(1);
  });

  it("determinisztikus és nem hív hálózatot", () => {
    for (const f of AUDIT_FIXTURES) expect(scoreOf(f.id)).toEqual(scoreOf(f.id));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("növekedési ügynökség: minden területen Erős", () => {
    expect(summary("novekedesi-ugynokseg")).toEqual({
      score: 100, status: "strong",
      areas: { seo: "100 strong", cta: "100 strong", content: "100 strong", trust: "100 strong", technical: "100 strong" },
    });
  });

  it("hiányos marketing: minden területen Javítandó", () => {
    expect(summary("hianyos-marketing")).toEqual({
      score: 31, status: "needs_attention",
      areas: { seo: "40 needs_attention", cta: "40 needs_attention", content: "20 needs_attention", trust: "25 needs_attention", technical: "30 needs_attention" },
    });
    expect(findingIds("hianyos-marketing", "technical")).toEqual([
      "technical.no-https", "technical.no-viewport", "technical.alt-missing", "technical.no-charset",
    ]);
    expect(findingIds("hianyos-marketing", "cta")).toEqual(["cta.none"]);
  });

  it("webshop-termékoldal: összességében Erős, a szöveg kevés", () => {
    expect(summary("webshop-termekoldal")).toEqual({
      score: 90, status: "strong",
      areas: { seo: "100 strong", cta: "100 strong", content: "70 watch", trust: "90 strong", technical: "90 strong" },
    });
    expect(findingIds("webshop-termekoldal", "content")).toEqual(["content.thin"]);
    // 4 képből 2 alt szöveg nélkül: a fele, ezért 10 pont.
    const alt = scoreOf("webshop-termekoldal").areas.find(a => a.id === "technical")!.findings[0];
    expect(alt).toMatchObject({ id: "technical.alt-missing", points: 10 });
    expect(alt.evidence).toContain("4 képből 2");
  });

  it("leadgyűjtő szolgáltatás: Figyelendő, noindex és címke nélküli mezők", () => {
    expect(summary("leadgyujto-szolgaltatas")).toEqual({
      score: 73, status: "watch",
      areas: { seo: "75 watch", cta: "100 strong", content: "70 watch", trust: "50 watch", technical: "70 watch" },
    });
    expect(findingIds("leadgyujto-szolgaltatas", "technical")).toEqual(["technical.noindex"]);
    const trust = scoreOf("leadgyujto-szolgaltatas").areas.find(a => a.id === "trust")!;
    expect(trust.findings.find(f => f.id === "trust.form-unlabeled")!.evidence).toContain("nev, telefon, iranyitoszam");
    // Van adatkezelési link, ezért ez nem hiba.
    expect(trust.findings.some(f => f.id === "trust.no-privacy")).toBe(false);
  });

  it("vékony blogcikk: nincs cselekvésre hívás és elérhetőség", () => {
    expect(summary("vekony-blogcikk")).toEqual({
      score: 60, status: "watch",
      areas: { seo: "75 watch", cta: "40 needs_attention", content: "70 watch", trust: "25 needs_attention", technical: "90 strong" },
    });
    expect(findingIds("vekony-blogcikk", "seo")).toContain("seo.title-length");
  });

  it("minden levonásnak van bizonyítéka és pozitív pontja", () => {
    for (const f of AUDIT_FIXTURES) {
      for (const a of scoreOf(f.id).areas) {
        for (const finding of a.findings) {
          expect(finding.id.startsWith(`${a.id}.`)).toBe(true);
          expect(finding.evidence.length).toBeGreaterThan(10);
          expect(finding.points).toBeGreaterThan(0);
        }
        expect(a.measured).toBe(true);
        expect(a.score).toBe(Math.max(0, 100 - a.findings.reduce((s, x) => s + x.points, 0)));
      }
    }
  });
});

describe("marketing-audit pontozás: mért adatok", () => {
  it("a nem mért adat nem von le pontot", () => {
    const notMeasured: MeasuredInputs = { hasSitemap: null, hasRobotsTxt: null, pageSpeedMobile: null, brokenLinkCount: null, jsRendered: false };
    expect(summary("novekedesi-ugynokseg", notMeasured).areas.technical).toBe("100 strong");
    const noPsiScore = { ...GOOD_MEASURED, pageSpeedMobile: { performanceScore: null, cls: null } };
    expect(summary("novekedesi-ugynokseg", noPsiScore).areas.technical).toBe("100 strong");
  });

  it("a mobil PageSpeed csak a technikai alapoknál számít", () => {
    const slow = { ...GOOD_MEASURED, pageSpeedMobile: { performanceScore: 35, cls: 0.4 } };
    const r = summary("novekedesi-ugynokseg", slow);
    expect(r.areas).toEqual({ seo: "100 strong", cta: "100 strong", content: "100 strong", trust: "100 strong", technical: "65 watch" });
    expect(findingIds("novekedesi-ugynokseg", "technical", slow)).toEqual(["technical.slow-mobile", "technical.layout-shift"]);
    const medium = { ...GOOD_MEASURED, pageSpeedMobile: { performanceScore: 60, cls: 0.1 } };
    expect(findingIds("novekedesi-ugynokseg", "technical", medium)).toEqual(["technical.medium-mobile"]);
  });

  it("hiányzó sitemap, robots.txt és törött linkek; a linklevonás legfeljebb 15", () => {
    const m = { ...GOOD_MEASURED, hasSitemap: false, hasRobotsTxt: false, brokenLinkCount: 7 };
    const tech = scoreOf("novekedesi-ugynokseg", m).areas.find(a => a.id === "technical")!;
    expect(tech.findings.map(f => [f.id, f.points])).toEqual([
      ["technical.no-sitemap", 10], ["technical.no-robots-txt", 5], ["technical.broken-links", 15],
    ]);
    expect(tech.score).toBe(70);
  });

  it("a csak JavaScripttel megjelenő tartalom a tartalom területén von le", () => {
    const r = scoreOf("webshop-termekoldal", { ...GOOD_MEASURED, jsRendered: true });
    expect(r.areas.find(a => a.id === "content")!.findings.map(f => f.id)).toEqual(["content.js-only"]);
  });

  it("csak JavaScripttel megjelenő oldalon a nem látott hiányokért nem von le", () => {
    const s = extractSignals('<html lang="hu"><head><title>Alkalmazás</title></head><body><div id="root"></div></body></html>', "https://spa.example/");
    const r = scoreMarketingAudit(s, { ...GOOD_MEASURED, jsRendered: true });
    const byId = Object.fromEntries(r.areas.map(a => [a.id, a]));
    for (const id of ["cta", "trust"] as const) {
      expect(byId[id]).toMatchObject({ measured: false, score: null, status: null, findings: [] });
    }
    expect(byId.content.findings.map((f: { id: string }) => f.id)).toEqual(["content.js-only"]);
    const all = r.areas.flatMap(a => a.findings.map(f => f.id));
    expect(all).not.toContain("cta.none");
    expect(all).not.toContain("trust.no-contact");
    // Az összpontszám csak a pontozott három terület átlaga.
    const scored = r.areas.filter(a => a.score !== null).map(a => a.score as number);
    expect(scored).toHaveLength(3);
    expect(r.score).toBe(Math.round(scored.reduce((x, y) => x + y, 0) / 3));
  });
});

describe("marketing-audit pontozás: szabályok", () => {
  const base = (body: string, url = "https://minta.example/") => extractSignals(`<html lang="hu"><head><title>x</title></head><body>${body}</body></html>`, url);

  it("semmitmondó gombszöveg és késői cselekvésre hívás", () => {
    const s = base(`<h1>Cím</h1><p>Bevezető</p><h2>Első szakasz</h2><p>Szöveg</p><a class="btn" href="/x">Tovább</a><a class="btn" href="/y">Bővebben!</a>`);
    const cta = scoreMarketingAudit(s, GOOD_MEASURED).areas.find(a => a.id === "cta")!;
    expect(cta.findings.map(f => f.id)).toEqual(["cta.not-early", "cta.vague"]);
    expect(cta.score).toBe(50);
    expect(cta.status).toBe("watch");
  });

  it("űrlap adatkezelési link nélkül többet von le, mint űrlap nélkül", () => {
    const withForm = scoreMarketingAudit(base(`<form><label>Név <input name="nev"></label><button>Küldés</button></form>`), GOOD_MEASURED);
    const noForm = scoreMarketingAudit(base(`<p>Szöveg</p>`), GOOD_MEASURED);
    const pts = (r: typeof withForm) => r.areas.find(a => a.id === "trust")!.findings.find(f => f.id === "trust.no-privacy")!.points;
    expect(pts(withForm)).toBe(20);
    expect(pts(noForm)).toBe(10);
  });

  const ids = (s: ReturnType<typeof base>, area: AreaId) =>
    scoreMarketingAudit(s, GOOD_MEASURED).areas.find(a => a.id === area)!.findings.map(f => f.id);
  const words = (n: number) => Array.from({ length: n }, () => "szó").join(" ");

  it("hiányzó oldalcím, hosszú keresési leírás, több főcím", () => {
    const s = extractSignals(`<html><head><meta name="description" content="${"a".repeat(161)}"></head><body><h1>A</h1><h1>B</h1></body></html>`, "https://minta.example/");
    expect(ids(s, "seo")).toEqual(expect.arrayContaining(["seo.title-missing", "seo.description-long", "seo.h1-multiple"]));
    const ok = extractSignals(`<html><head><meta name="description" content="${"a".repeat(160)}"></head><body></body></html>`, "https://minta.example/");
    expect(ids(ok, "seo")).not.toContain("seo.description-long");
  });

  it("szószám-határok: 100 alatt nagyon kevés, 300 alatt kevés", () => {
    // A főcím és az alcím egy-egy szót ad a törzsszöveghez.
    const page = (n: number) => base(`<h1>C</h1> <h2>D</h2> <p>${words(n)}</p>`);
    expect(page(97).wordCount).toBe(99);
    expect(ids(page(97), "content")).toEqual(["content.thin"]);
    expect(ids(page(98), "content")).toEqual(["content.short"]);
    expect(ids(page(297), "content")).toEqual(["content.short"]);
    expect(ids(page(298), "content")).toEqual([]);
  });

  it("gombszám-határ: 7 különböző gomb már sok", () => {
    const btns = (n: number) => Array.from({ length: n }, (_, i) => `<a class="btn" href="/g${i}">Ajánlatot kérek ${i}</a>`).join("");
    expect(ids(base(`<header>${btns(6)}</header>`), "cta")).toEqual([]);
    expect(ids(base(`<header>${btns(7)}</header>`), "cta")).toEqual(["cta.too-many"]);
  });

  it("csak postacím, és űrlapmező-határ: 8 mező már hosszú", () => {
    const fields = (n: number) => Array.from({ length: n }, (_, i) => `<label>M${i} <input name="m${i}"></label>`).join("");
    const onlyAddress = ids(base(`<address>1111 Budapest, Minta utca 1.</address><form>${fields(7)}<button>Küldés</button></form>`), "trust");
    expect(onlyAddress).toContain("trust.no-phone-email");
    expect(onlyAddress).not.toContain("trust.form-long");
    expect(ids(base(`<form>${fields(8)}<button>Küldés</button></form>`), "trust")).toContain("trust.form-long");
  });

  it("a CLS tizedesvesszővel jelenik meg", () => {
    const r = scoreOf("novekedesi-ugynokseg", { ...GOOD_MEASURED, pageSpeedMobile: { performanceScore: 90, cls: 0.4 } });
    const f = r.areas.find(a => a.id === "technical")!.findings.find(x => x.id === "technical.layout-shift")!;
    expect(f.evidence).toContain("0,40");
  });

  it("a pontszám nem megy 0 alá", () => {
    const r = scoreMarketingAudit(extractSignals("", "http://ures.example/"), { ...GOOD_MEASURED, hasSitemap: false, hasRobotsTxt: false, pageSpeedMobile: { performanceScore: 10, cls: 1 }, brokenLinkCount: 5 });
    for (const a of r.areas) expect(a.score).toBeGreaterThanOrEqual(0);
    expect(r.areas.find(a => a.id === "technical")!.score).toBe(0);
  });

  it("státuszhatárok: 80-tól Erős, 50-től Figyelendő", () => {
    expect([100, 80, 79, 50, 49, 0].map(statusFor)).toEqual(["strong", "strong", "watch", "watch", "needs_attention", "needs_attention"]);
    expect(STATUS_LABELS).toEqual({ strong: "Erős", watch: "Figyelendő", needs_attention: "Javítandó" });
  });
});

describe("marketing-audit pontozás: mért adat leképezése", () => {
  it("sitemap és robots.txt: csak a 2xx és a 404/410 mért adat", async () => {
    const { probeOutcome } = await import("./marketingAudit/score");
    expect([200, 204, 404, 410].map(probeOutcome)).toEqual([true, true, false, false]);
    expect([null, 301, 403, 429, 500, 503].map(probeOutcome)).toEqual([null, null, null, null, null, null]);
  });

  it("törött link: csak a 404, 410 és az 5xx", async () => {
    const { isDefinitelyBroken } = await import("./marketingAudit/score");
    expect([404, 410, 500, 503].map(isDefinitelyBroken)).toEqual([true, true, true, true]);
    expect([null, 200, 403, 429, 999].map(isDefinitelyBroken)).toEqual([false, false, false, false, false]);
  });
});
