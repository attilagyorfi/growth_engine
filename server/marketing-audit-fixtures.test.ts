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

describe("marketing-audit 3/7: új jelek a mintaoldalakon", () => {
  it("növekedési ügynökség: korai CTA, címkézett űrlap, teljes elérhetőség, bizalom, jogi oldalak", () => {
    const m = signalsOf("novekedesi-ugynokseg").marketing;
    expect(m.hasEarlyCta).toBe(true);
    expect(m.ctas.map(c => c.text)).toEqual(["Ingyenes konzultáció", "Kérek ingyenes konzultációt", "Esettanulmányok", "Üzenet küldése"]);
    expect(m.ctas.find(c => c.text === "Üzenet küldése")).toMatchObject({ kind: "submit", early: false });
    // A süti-értesítés „Elfogadom” gombja nem cselekvésre hívás.
    expect(m.ctas.some(c => c.text === "Elfogadom")).toBe(false);
    expect(m.forms).toEqual([{ fieldCount: 3, unlabeledFields: [], submitText: "Üzenet küldése" }]);
    // A tel: link és a JSON-LD ugyanazt a számot adja, egyszer szerepel.
    expect(m.contact.phones).toEqual(["+3615550100"]);
    expect(m.contact.emails).toEqual(["hello@lendulet-ugynokseg.example"]);
    expect(m.contact.address).toBe("1111 Budapest Minta utca 12.");
    expect(m.trust).toEqual({ hasReviewSchema: true, ratingValue: 4.9, reviewCount: 37, quoteCount: 2, keywords: ["ügyfeleink", "esettanulmányok"] });
    expect(m.legal).toEqual({ privacy: "/adatvedelem", terms: "/aszf", imprint: "/impresszum", cookiePolicy: "/suti-szabalyzat", hasCookieNotice: true });
  });

  it("hiányos marketing: nincs CTA, űrlap, elérhetőség, bizalmi elem, jogi oldal", () => {
    const m = signalsOf("hianyos-marketing").marketing;
    expect(m.ctas).toEqual([]);
    expect(m.hasEarlyCta).toBe(false);
    expect(m.forms).toEqual([]);
    expect(m.contact).toEqual({ phones: [], emails: [], address: null });
    expect(m.trust).toEqual({ hasReviewSchema: false, ratingValue: null, reviewCount: null, quoteCount: 0, keywords: [] });
    expect(m.legal).toEqual({ privacy: null, terms: null, imprint: null, cookiePolicy: null, hasCookieNotice: false });
  });

  it("webshop-termékoldal: kosárba gomb, termékértékelés, e-mail, nincs süti-tájékoztató", () => {
    const m = signalsOf("webshop-termekoldal").marketing;
    expect(m.ctas).toEqual([{ text: "Kosárba teszem", kind: "submit", href: null, early: true }]);
    expect(m.forms).toEqual([{ fieldCount: 1, unlabeledFields: [], submitText: "Kosárba teszem" }]);
    expect(m.contact).toEqual({ phones: [], emails: ["bolt@agyagmuhely.example"], address: null });
    expect(m.trust).toMatchObject({ hasReviewSchema: true, ratingValue: 4.7, reviewCount: 58, keywords: ["vélemények"] });
    expect(m.legal).toEqual({ privacy: "/adatkezelesi-tajekoztato", terms: "/aszf", imprint: "/impresszum", cookiePolicy: null, hasCookieNotice: false });
  });

  it("leadgyűjtő szolgáltatás: hívás-gomb, címke nélküli mezők, szöveges postacím, csak adatvédelmi link", () => {
    const m = signalsOf("leadgyujto-szolgaltatas").marketing;
    expect(m.ctas).toEqual([
      { text: "Hívj most: +36 30 555 0199", kind: "link", href: "tel:+36305550199", early: true },
      { text: "Kérem az ingyenes ajánlatot", kind: "submit", href: null, early: true },
    ]);
    // A placeholder nem címke; a checkboxot a körülötte lévő <label> címkézi.
    expect(m.forms).toEqual([{ fieldCount: 5, unlabeledFields: ["nev", "telefon", "iranyitoszam"], submitText: "Kérem az ingyenes ajánlatot" }]);
    expect(m.contact).toEqual({ phones: ["+36305550199"], emails: [], address: "6720 Szeged, Napsugár utca 4." });
    expect(m.trust.hasReviewSchema).toBe(false);
    expect(m.trust.keywords).toEqual([]);
    expect(m.legal).toEqual({ privacy: "/adatvedelem", terms: null, imprint: null, cookiePolicy: null, hasCookieNotice: false });
  });

  it("vékony blogcikk: semmilyen marketingjel", () => {
    const m = signalsOf("vekony-blogcikk").marketing;
    expect(m.ctas).toEqual([]);
    expect(m.forms).toEqual([]);
    expect(m.contact).toEqual({ phones: [], emails: [], address: null });
    expect(m.legal.privacy).toBeNull();
  });
});

describe("marketing-audit 3/7: szélső esetek", () => {
  const m = (html: string) => extractSignals(html, "https://minta.example/").marketing;

  it("a type=button és reset gomb nem CTA; formon kívül csak CTA-osztállyal számít", () => {
    const r = m('<body><button type="button">Menü</button><button type="reset">Törlés</button><button>Részletek</button><button class="btn">Feliratkozom</button><form><button>Küldés</button></form></body>');
    expect(r.ctas.map(c => [c.text, c.kind])).toEqual([["Feliratkozom", "button"], ["Küldés", "submit"]]);
  });

  it("a fejléc hamburger-menüje és a lenyíló kapcsolók nem CTA-k", () => {
    const r = m('<body><header><button class="menu-toggle" aria-label="Menü"></button><button class="btn nav-btn" aria-expanded="false">Szolgáltatások</button><a class="nav-button" href="#">Menü</a><a class="btn" href="#" aria-controls="m">Több</a></header><main><h1>Cím</h1><h2>Rész</h2></main></body>');
    expect(r.ctas).toEqual([]);
    expect(r.hasEarlyCta).toBe(false);
  });

  it("a body vagy html „cookie” osztálya nem tünteti el a CTA-kat, és nem süti-értesítés", () => {
    const r = m('<html class="cookie-ok"><body class="home cookies-not-set"><header><a class="btn" href="/ajanlat">Ajánlatkérés</a></header></body></html>');
    expect(r.ctas.map(c => c.text)).toEqual(["Ajánlatkérés"]);
    expect(r.legal.hasCookieNotice).toBe(false);
  });

  it("a süti-értesítés gombjai akkor sem CTA-k, ha nincs type vagy gombszerű linkek", () => {
    const r = m('<body><div id="CookieBanner"><button class="btn">Elfogadom</button><a class="btn" href="/suti">Beállítások</a></div><a class="btn" href="/kapcsolat">Kapcsolat</a></body>');
    expect(r.ctas.map(c => c.text)).toEqual(["Kapcsolat"]);
    expect(r.legal.hasCookieNotice).toBe(true);
  });

  it("a JavaScripttel beszúrt sütibannert a sütikezelő scriptjéből ismeri fel", () => {
    expect(m('<head><script id="Cookiebot" src="https://consent.cookiebot.com/uc.js"></script></head><body></body>').legal.hasCookieNotice).toBe(true);
    expect(m('<head><script src="https://cdn.cookielaw.org/scripttemplates/otSDKStub.js"></script></head><body></body>').legal.hasCookieNotice).toBe(true);
    expect(m('<head><script src="/app.js"></script></head><body></body>').legal.hasCookieNotice).toBe(false);
  });

  it("H2 nélkül a lábléc CTA-ja nem korai", () => {
    const filler = Array.from({ length: 12 }, (_v, i) => `<p>Bekezdés ${i}</p>`).join("");
    const r = m(`<body><main><h1>Cím</h1>${filler}</main><footer><a class="btn" href="/k">Kapcsolat</a></footer></body>`);
    expect(r.ctas).toEqual([{ text: "Kapcsolat", kind: "link", href: "/k", early: false }]);
  });

  it("a sima linket nem, a gombszerű linket és a role=button elemet CTA-nak veszi", () => {
    const r = m('<body><a href="/a">Rólunk</a><a href="/b" class="cta-main">Ajánlatot kérek</a><div role="button">Időpontot foglalok</div><h2>X</h2><a href="/c" class="hero__button">Később</a></body>');
    expect(r.ctas.map(c => [c.text, c.early])).toEqual([["Ajánlatot kérek", true], ["Időpontot foglalok", true], ["Később", false]]);
  });

  it("szöveg nélküli gombnál az aria-label a felirat, felirat nélkül kimarad", () => {
    const r = m('<body><a class="btn" href="/k" aria-label="Kosár megnyitása"><img src="k.svg"></a><a class="btn" href="/x"><img src="x.svg"></a></body>');
    expect(r.ctas.map(c => c.text)).toEqual(["Kosár megnyitása"]);
  });

  it("aria-label és label[for] a formon kívül is címkének számít, a hidden mező nem számít", () => {
    const r = m('<body><label for="e">E-mail</label><form><input type="hidden" name="t"><input id="e" name="email"><input name="q" aria-label="Keresés"><select name="s"></select><input type="submit" value="Küldés"></form></body>');
    expect(r.forms).toEqual([{ fieldCount: 3, unlabeledFields: ["s"], submitText: "Küldés" }]);
  });

  it("hibás tel: és mailto: link és hibás JSON-LD nem dob hibát", () => {
    const r = m('<head><script type="application/ld+json">{nem json</script></head><body><a href="tel:%E0%A4%A">hívj</a><a href="mailto:info@minta.example?subject=Szia">írj</a></body>');
    // A hibás tel: értékben nincs elég számjegy, ezért nem telefonszám.
    expect(r.contact.phones).toEqual([]);
    expect(r.contact.emails).toEqual(["info@minta.example"]);
    expect(r.trust.hasReviewSchema).toBe(false);
  });

  it("JSON-LD tömbös @type-pal és @graph-ban is megtalálja az értékelést és a címet", () => {
    const ld = { "@context": "https://schema.org", "@graph": [{ "@type": ["LocalBusiness", "Organization"], email: "mailto:iroda@minta.example", address: { "@type": "PostalAddress", postalCode: "9021", addressLocality: "Győr", streetAddress: "Fő tér 1." }, aggregateRating: { "@type": "AggregateRating", ratingValue: "4,5", ratingCount: 12 } }] };
    const r = m(`<head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body></body>`);
    expect(r.contact.emails).toEqual(["iroda@minta.example"]);
    expect(r.contact.address).toBe("9021 Győr Fő tér 1.");
    expect(r.trust).toMatchObject({ hasReviewSchema: true, ratingValue: 4.5, reviewCount: 12 });
  });

  it("a sima szövegben álló telefonszámot és e-mailt is felismeri, a scriptben lévőt nem", () => {
    const r = m('<body><p>Tel: +36 1 555 0100, mobil: 06-30/555-0199, e-mail: Info@Minta.example</p><a href="tel:+3615550100">hívj</a><a href="mailto:info@minta.example">írj</a><img src="logo@2x.png" alt="logó"><script>var x = "titok@kod.example"; var t = "+36 20 555 0123";</script></body>');
    expect(r.contact.phones).toEqual(["+3615550100", "+36305550199"]);
    expect(r.contact.emails).toEqual(["info@minta.example"]);
  });

  it("JSON-LD-ben a számként megadott irányítószámot, a szöveges címet és a telefon-tömböt is kezeli", () => {
    const ld1 = { "@type": "Organization", telephone: ["+36 1 555 0100", "+36 30 555 0199"], address: { "@type": "PostalAddress", postalCode: 1111, addressLocality: "Budapest", streetAddress: "Minta utca 1." } };
    const r1 = m(`<head><script type="application/ld+json">${JSON.stringify(ld1)}</script></head><body></body>`);
    expect(r1.contact.phones).toEqual(["+3615550100", "+36305550199"]);
    expect(r1.contact.address).toBe("1111 Budapest Minta utca 1.");
    const ld2 = { "@type": "LocalBusiness", address: "8000 Székesfehérvár, Fő utca 2.", aggregateRating: { "@type": "AggregateRating", ratingValue: "", reviewCount: "" } };
    const r2 = m(`<head><script type="application/ld+json">${JSON.stringify(ld2)}</script></head><body></body>`);
    expect(r2.contact.address).toBe("8000 Székesfehérvár, Fő utca 2.");
    // Az üres értékelés nem nulla pont, hanem hiányzó adat.
    expect(r2.trust).toMatchObject({ hasReviewSchema: true, ratingValue: null, reviewCount: null });
  });

  it("hosszú, szóköz nélküli szövegen is gyorsan lefut (nincs lassú regex)", () => {
    const t0 = Date.now();
    const r = m(`<body><p>1111 ${"A".repeat(200_000)}</p><p>${"x.".repeat(100_000)}</p></body>`);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r.contact).toEqual({ phones: [], emails: [], address: null });
  });

  it("a fejléc keresője nem CTA és nem űrlap, a mellette lévő ajánlatkérő igen", () => {
    const r = m('<body><header><form role="search"><input type="search" name="s"><button type="submit">Keresés</button></form></header><form action="/k"><input name="q"><button>Keres</button></form><form><input name="email" aria-label="E-mail"><button>Feliratkozom</button></form><h2>X</h2></body>');
    expect(r.ctas.map(c => c.text)).toEqual(["Feliratkozom"]);
    expect(r.forms).toEqual([{ fieldCount: 1, unlabeledFields: [], submitText: "Feliratkozom" }]);
  });

  it("az űrlap GDPR-hozzájárulási mezője nem süti-értesítés", () => {
    const r = m('<body><form><div class="gfield gfield--type-consent"><input type="checkbox" id="gdpr_consent" class="wpforms-field-gdpr-checkbox"><label for="gdpr_consent">Elfogadom</label></div><button>Küldés</button></form></body>');
    expect(r.legal.hasCookieNotice).toBe(false);
    expect(r.ctas.map(c => c.text)).toEqual(["Küldés"]);
  });

  it("a sütibanner és a mega-menü H2-je nem tolja a hero CTA-t „nem korai”-ra", () => {
    const banner = m('<body><div class="cookie-notice"><h2>Sütik</h2></div><main><h1>Cím</h1><a class="btn" href="/a">Ajánlatkérés</a><h2>Rólunk</h2></main></body>');
    expect(banner.ctas).toEqual([{ text: "Ajánlatkérés", kind: "link", href: "/a", early: true }]);
    const mega = m('<body><header><nav><h2>Szolgáltatások</h2></nav></header><main><h1>Cím</h1><p>Szöveg</p><a class="btn" href="/a">Ajánlatkérés</a><h2>Rólunk</h2></main></body>');
    expect(mega.ctas[0].early).toBe(true);
  });

  it("a jogi linknél a domain nem számít, csak a szöveg és az útvonal", () => {
    const suti = extractSignals('<body><a href="https://sutiszalon.example/">Főoldal</a><a href="https://privacyguard.example/">Kezdőlap</a></body>', "https://sutiszalon.example/").marketing;
    expect(suti.legal).toMatchObject({ privacy: null, cookiePolicy: null });
    const cukraszda = m('<body><a href="/kategoria/sutik">Házi sütik</a><a href="/suti-tajekoztato">Tájékoztató</a><a href="/vasarlasi-feltetelek">Vásárlási feltételek</a></body>');
    expect(cukraszda.legal).toMatchObject({ cookiePolicy: "/suti-tajekoztato", terms: "/vasarlasi-feltetelek" });
  });

  it("aldomainről a fődomain jogi oldala is saját link", () => {
    const r = extractSignals('<body><a href="https://minta.example/aszf">ÁSZF</a></body>', "https://shop.minta.example/").marketing;
    expect(r.legal.terms).toBe("https://minta.example/aszf");
  });

  it("a 2-2-es csoportosítású és a 00 előtagú számot is egységesen kezeli", () => {
    const r = m('<body><p>Hívj: +36 30 123 45 67</p><a href="tel:0036301234567">hívj</a><a href="tel:06 30 123 4567">hívj</a></body>');
    expect(r.contact.phones).toEqual(["+36301234567"]);
  });

  it("ikonos küldés gombnál az aria-label a felirat", () => {
    expect(m('<body><form><input name="email" aria-label="E-mail"><button aria-label="Feliratkozás"><svg></svg></button></form></body>').forms[0].submitText).toBe("Feliratkozás");
  });

  it("üres WooCommerce-értékelésblokk nem bizalmi kulcsszó, a valódi igen", () => {
    const empty = m('<body><a href="#tab-reviews">Értékelések (0)</a><div id="reviews"><h2 class="woocommerce-Reviews-title">Értékelések</h2><p class="woocommerce-noreviews">Még nincsenek értékelések.</p></div></body>');
    expect(empty.trust.keywords).toEqual([]);
    const real = m('<body><a href="#tab-reviews">Értékelések (3)</a><div id="reviews"><h2 class="woocommerce-Reviews-title">3 értékelés erre a termékre</h2></div></body>');
    expect(real.trust.keywords).toEqual(["értékelések"]);
  });

  it("a cégjegyzékszám nem telefonszám, a 06-os valódi szám igen", () => {
    expect(m("<body><p>Cg.: 06-09-012345 · Cégjegyzékszám: 06 09 012345 · 01-09-123456</p></body>").contact.phones).toEqual([]);
    expect(m("<body><p>Cg.: 06-09-012345, telefon: 06 1 555 0100</p></body>").contact.phones).toEqual(["+3615550100"]);
  });

  it("az <address> elem szövegét veszi postacímnek", () => {
    expect(m("<body><address>Pécs,\n  Király utca 5.</address></body>").contact.address).toBe("Pécs, Király utca 5.");
  });

  it("a jogi oldalaknál csak a saját oldal linkje számít, a reCAPTCHA Google-linkje nem", () => {
    const r = m('<body><form><input name="e" aria-label="E-mail"><p>Az oldalt a reCAPTCHA védi, a Google <a href="https://policies.google.com/privacy">adatvédelmi irányelvei</a> és <a href="https://policies.google.com/terms">ÁSZF</a>-je érvényes.</p></form><footer><a href="https://www.minta.example/adatvedelem">Adatvédelem</a><a href="/aszf">ÁSZF</a></footer></body>');
    expect(r.legal).toMatchObject({ privacy: "https://www.minta.example/adatvedelem", terms: "/aszf" });
    expect(m('<body><a href="https://policies.google.com/privacy">Privacy</a></body>').legal.privacy).toBeNull();
  });

  it("a jogi linket a szövegéből is felismeri, ékezettől és kisbetűtől függetlenül", () => {
    const r = m('<body><a href="/p/12">ADATVÉDELEM</a><a href="/p/13">Általános Szerződési Feltételek</a><a href="/cookie-policy">Cookies</a></body>');
    expect(r.legal).toMatchObject({ privacy: "/p/12", terms: "/p/13", cookiePolicy: "/cookie-policy", imprint: null, hasCookieNotice: false });
  });
});
