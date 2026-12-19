/**
 * Marketing-audit 2/7 – az öt mintaoldal hálózat nélkül.
 *
 * A kinyerés (`extractSignals`) tiszta függvény: a mintaoldal HTML-jéből,
 * hálózat nélkül, mindig ugyanazt adja. Itt a mai SEO-jeleket rögzítjük;
 * az új jelek (3/7) és a pontszám, státusz (4/7) ugyanezekre a fájlokra épül.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractSignals } from "./marketingAudit/signals";
import { AUDIT_FIXTURES, loadFixtureHtml } from "./marketingAudit/fixtures";
import { looksJsRendered } from "./routers/seo";

function signalsOf(id: string) {
  const f = AUDIT_FIXTURES.find(x => x.id === id);
  if (!f) throw new Error(`Nincs ilyen mintaoldal: ${id}`);
  return extractSignals(loadFixtureHtml(f.id), f.url);
}

describe("marketing-audit mintaoldalak", () => {
  beforeEach(() => {
    // Bármilyen hálózati hívás azonnal bukjon: a kinyerés nem nyúlhat ki.
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("hálózat tiltva a tesztben"); }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("pontosan az öt tervezett mintaoldal van, mind betölthető", () => {
    expect(AUDIT_FIXTURES.map(f => f.id)).toEqual([
      "novekedesi-ugynokseg",
      "hianyos-marketing",
      "webshop-termekoldal",
      "leadgyujto-szolgaltatas",
      "vekony-blogcikk",
    ]);
    for (const f of AUDIT_FIXTURES) {
      expect(loadFixtureHtml(f.id).length).toBeGreaterThan(200);
      expect(new URL(f.url).hostname.endsWith(".example")).toBe(true);
    }
  });

  it("a kinyerés determinisztikus és nem hív hálózatot", () => {
    for (const f of AUDIT_FIXTURES) {
      const html = loadFixtureHtml(f.id);
      expect(extractSignals(html, f.url)).toEqual(extractSignals(html, f.url));
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("növekedési ügynökség: rendezett alapok", () => {
    const s = signalsOf("novekedesi-ugynokseg");
    expect(s.hasHttps).toBe(true);
    expect(s.meta.title).toBe("Lendület Növekedési Ügynökség – több ügyfél KKV-knak");
    expect(s.meta.description).toMatch(/^Marketing és értékesítés/);
    expect(s.meta.canonical).toBe("https://lendulet-ugynokseg.example/");
    expect(s.meta.ogImage).toBe("https://lendulet-ugynokseg.example/og.jpg");
    expect(s.meta.robots).toBeNull();
    expect(s.technical).toEqual({ langAttr: "hu", hasViewport: true, hasCharset: true, hasFavicon: true, hasStructuredData: true, hasAppRoot: false });
    expect(s.headings.h1Texts).toEqual(["Több ügyfél a vállalkozásodnak, kiszámítható marketinggel"]);
    expect(s.headings.h2Texts).toContain("Ügyfeleink mondták");
    expect(s.wordCount).toBeGreaterThanOrEqual(300);
    expect(s.internalLinks).toBe(12);
    expect(s.externalLinks).toBe(1);
    expect(s.imagesWithoutAlt).toBe(0);
    // A tel: és mailto: linkeket a mai kinyerés kihagyja (a 3/7 kezeli).
    expect(s.links.some(l => l.href.startsWith("tel:") || l.href.startsWith("mailto:"))).toBe(false);
  });

  it("hiányos marketing: HTTP, nincs leírás, H1, viewport, alt szöveg", () => {
    const s = signalsOf("hianyos-marketing");
    expect(s.hasHttps).toBe(false);
    expect(s.meta.title).toBe("Kovács Kft.");
    expect(s.meta.description).toBeNull();
    expect(s.meta.canonical).toBeNull();
    expect(s.technical).toEqual({ langAttr: null, hasViewport: false, hasCharset: false, hasFavicon: false, hasStructuredData: false, hasAppRoot: false });
    expect(s.headings).toEqual({ h1Texts: [], h2Texts: [], h3Count: 0 });
    expect(s.wordCount).toBeLessThan(50);
    expect(s.totalImages).toBe(3);
    expect(s.imagesWithoutAlt).toBe(3);
  });

  it("webshop-termékoldal: termékadat JSON-LD-ben, egy képnek nincs alt szövege", () => {
    const s = signalsOf("webshop-termekoldal");
    expect(s.meta.canonical).toBe("https://agyagmuhely.example/termek/festett-bogre-350");
    expect(s.meta.ogDescription).toBeNull();
    expect(s.technical.hasStructuredData).toBe(true);
    expect(s.headings.h1Texts).toEqual(["Kézzel festett kerámia bögre, 350 ml"]);
    expect(s.headings.h2Texts).toEqual(["Leírás", "Vásárlói vélemények", "Szállítás és visszaküldés"]);
    expect(s.wordCount).toBeLessThan(300);
    expect(s.internalLinks).toBe(7);
    expect(s.totalImages).toBe(4);
    // Az üres alt="" és a hiányzó alt egyaránt alt szöveg nélkülinek számít.
    expect(s.imagesWithoutAlt).toBe(2);
  });

  it("leadgyűjtő szolgáltatás: noindex, nincs canonical és strukturált adat", () => {
    const s = signalsOf("leadgyujto-szolgaltatas");
    expect(s.meta.robots).toBe("noindex, follow");
    expect(s.meta.canonical).toBeNull();
    expect(s.meta.ogTitle).toBeNull();
    expect(s.technical.hasStructuredData).toBe(false);
    expect(s.headings.h1Texts).toEqual(["Napelem a házadra, ajánlat 48 órán belül"]);
    expect(s.links.map(l => l.absolute)).toEqual(["https://napfeny-energia.example/adatvedelem"]);
    expect(s.imagesWithoutAlt).toBe(0);
  });

  it("vékony blogcikk: hosszú title, kevés szöveg, nincs favicon", () => {
    const s = signalsOf("vekony-blogcikk");
    expect(s.meta.title!.length).toBeGreaterThan(60);
    expect(s.technical.hasFavicon).toBe(false);
    expect(s.technical.hasStructuredData).toBe(false);
    expect(s.headings.h2Texts).toHaveLength(5);
    expect(s.wordCount).toBeLessThan(100);
    expect(s.imagesWithoutAlt).toBe(1);
  });

  it("egyik mintaoldal sem csak JavaScripttel renderelt", () => {
    for (const f of AUDIT_FIXTURES) {
      const s = extractSignals(loadFixtureHtml(f.id), f.url);
      expect(looksJsRendered({ hasAppRoot: s.technical.hasAppRoot, wordCount: s.wordCount, linkCount: s.links.length })).toBe(false);
    }
  });
});

describe("extractSignals szélső esetek", () => {
  it("üres HTML-re üres jeleket ad, hiba nélkül", () => {
    const s = extractSignals("", "https://ures.example/");
    expect(s.meta.title).toBeNull();
    expect(s.wordCount).toBe(0);
    expect(s.links).toEqual([]);
    expect(s.origin).toBe("https://ures.example");
  });

  it("felismeri a csak JavaScripttel renderelt oldal gyökerét", () => {
    const s = extractSignals('<html><body><div id="root"></div></body></html>', "https://spa.example/");
    expect(s.technical.hasAppRoot).toBe(true);
    expect(looksJsRendered({ hasAppRoot: true, wordCount: s.wordCount, linkCount: s.links.length })).toBe(true);
  });

  it("érvénytelen címnél nincs origin és nem dob hibát", () => {
    const s = extractSignals('<a href="https://masik.example/x">x</a>', "nem-url");
    expect(s.origin).toBe("");
    expect(s.hasHttps).toBe(false);
    // Érvénytelen alapcímmel a linkek nem oldhatók fel, ezért kimaradnak (mai viselkedés).
    expect(s.links).toEqual([]);
  });
});
