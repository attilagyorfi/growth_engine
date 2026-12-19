/**
 * Marketing-audit – jelek kinyerése a letöltött HTML-ből.
 *
 * Tiszta függvény: nincs hálózat, nincs adatbázis. Ugyanarra a HTML-re és
 * címre mindig ugyanazt adja. A `runAudit` ezt hívja, a mintaoldal-tesztek
 * (`server/marketingAudit/fixtures/`) pedig hálózat nélkül ezt ellenőrzik.
 *
 * A mai SEO-audit kinyerése változatlan viselkedéssel, és a marketing-audit
 * új jelei (`marketing`): CTA-k, űrlapok, elérhetőség, bizalmi elemek, jogi
 * oldalak. Pontszámot itt nem számolunk, csak tényeket gyűjtünk, amelyekre a
 * pontozás (4/7) és az AI-javaslatok (7/7) bizonyítékként hivatkozhatnak.
 */
import * as cheerio from "cheerio";

export type ExtractedLink = { href: string; absolute: string; isInternal: boolean };

export type ExtractedSignals = {
  hasHttps: boolean;
  origin: string;
  meta: {
    title: string | null;
    description: string | null;
    ogTitle: string | null;
    ogDescription: string | null;
    ogImage: string | null;
    canonical: string | null;
    robots: string | null;
  };
  technical: {
    langAttr: string | null;
    hasViewport: boolean;
    hasCharset: boolean;
    hasFavicon: boolean;
    hasStructuredData: boolean;
    hasAppRoot: boolean;
  };
  headings: { h1Texts: string[]; h2Texts: string[]; h3Count: number };
  wordCount: number;
  links: ExtractedLink[];
  internalLinks: number;
  externalLinks: number;
  totalImages: number;
  imagesWithoutAlt: number;
  marketing: MarketingSignals;
};

export type CtaSignal = {
  text: string;
  /** button | submit | link */
  kind: "button" | "submit" | "link";
  href: string | null;
  /** A fejlécben vagy az első H2 előtt van-e (az oldal elején). */
  early: boolean;
};

export type FormSignal = {
  /** Kitölthető mezők száma (hidden, submit, button, reset, image nélkül). */
  fieldCount: number;
  /** Címke nélküli mezők neve vagy típusa. A placeholder nem számít címkének. */
  unlabeledFields: string[];
  submitText: string | null;
};

export type MarketingSignals = {
  ctas: CtaSignal[];
  hasEarlyCta: boolean;
  forms: FormSignal[];
  contact: {
    /** Szóköz és elválasztók nélkül, hogy ugyanaz a szám csak egyszer szerepeljen. */
    phones: string[];
    emails: string[];
    /** Postacím szövege, ha van (JSON-LD PostalAddress, `<address>` vagy szöveg). */
    address: string | null;
  };
  trust: {
    /** Review vagy AggregateRating a JSON-LD-ben. */
    hasReviewSchema: boolean;
    ratingValue: number | null;
    reviewCount: number | null;
    /** `<blockquote>` idézetek száma (vélemények, ajánlások). */
    quoteCount: number;
    /** Bizalmi szavak a címsorokban és linkekben, pl. „vélemények”, „esettanulmányok”. */
    keywords: string[];
  };
  legal: {
    privacy: string | null;
    terms: string | null;
    imprint: string | null;
    cookiePolicy: string | null;
    /** Van-e süti-értesítés az oldalon. */
    hasCookieNotice: boolean;
  };
};

/** Kisbetű, ékezet nélkül, hogy a magyar szavak egyszerűen illeszthetők legyenek. */
function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function cleanText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

const CTA_CLASS = /(^|[\s_-])(btn|button|cta)([\s_-]|$)/i;
const NON_FIELD_TYPES = new Set(["hidden", "submit", "button", "reset", "image"]);

const TRUST_WORDS: Array<[string, RegExp]> = [
  ["vélemények", /velemeny/],
  ["ügyfeleink", /ugyfeleink/],
  ["referenciák", /referenci/],
  ["esettanulmányok", /esettanulmany/],
  ["értékelések", /ertekeles/],
  ["partnereink", /partnereink/],
];

const LEGAL_PATTERNS = {
  privacy: /adatvedel|adatkezel|privacy/,
  terms: /aszf|altalanos szerzodesi|felhasznalasi feltetel|terms/,
  imprint: /impresszum|imprint|impressum/,
  cookiePolicy: /suti|cookie/,
} as const;

function collectJsonLd($: cheerio.CheerioAPI): any[] {
  const out: any[] = [];
  const walk = (node: any) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== "object") return;
    out.push(node);
    for (const v of Object.values(node)) walk(v);
  };
  $('script[type="application/ld+json"]').each((_i: number, el: any) => {
    try { walk(JSON.parse($(el).text())); } catch { /* hibás JSON-LD: kihagyjuk */ }
  });
  return out;
}

function hasType(node: any, type: string): boolean {
  const t = node?.["@type"];
  return Array.isArray(t) ? t.includes(type) : t === type;
}

function safeDecode(v: string): string {
  try { return decodeURIComponent(v); } catch { return v; }
}

/** Telefonszám összevetéshez: szóköz, kötőjel, pont, zárójel nélkül. */
function normalizePhone(v: string): string {
  return v.replace(/[\s().\/-]/g, "");
}

function toNumber(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function extractMarketingSignals($: cheerio.CheerioAPI): MarketingSignals {
  // ── CTA-k ───────────────────────────────────────────────────────────
  // Az „oldal eleje”: a fejléc, vagy minden, ami a dokumentumban az első H2 előtt áll.
  const all = $("body *").toArray();
  const firstH2 = $("h2").first().get(0);
  const firstH2Index = firstH2 ? all.indexOf(firstH2) : Number.POSITIVE_INFINITY;
  const isEarly = (el: any) => $(el).closest("header").length > 0 || all.indexOf(el) < firstH2Index;
  const inCookieNotice = (el: any) => $(el).closest('[class*="cookie"], [id*="cookie"], [class*="consent"], [id*="consent"]').length > 0;

  const ctas: CtaSignal[] = [];
  $('button, input[type="submit"], a[href], [role="button"]').each((_i: number, el: any) => {
    const $el = $(el);
    if (inCookieNotice(el)) return;
    const tag = (el.tagName ?? "").toLowerCase();
    let kind: CtaSignal["kind"] | null = null;
    if (tag === "button") {
      const type = ($el.attr("type") ?? "submit").toLowerCase();
      if (type === "button" || type === "reset") return; // felületi kapcsoló, nem cselekvésre hívás
      kind = type === "submit" && $el.closest("form").length > 0 ? "submit" : "button";
    } else if (tag === "input") {
      kind = "submit";
    } else if (tag === "a") {
      if (!CTA_CLASS.test($el.attr("class") ?? "") && $el.attr("role") !== "button") return;
      kind = "link";
    } else {
      kind = "button";
    }
    const text = cleanText(tag === "input" ? ($el.attr("value") ?? "") : $el.text()) || cleanText($el.attr("aria-label") ?? "");
    if (!text) return;
    ctas.push({ text, kind, href: tag === "a" ? ($el.attr("href") ?? "").trim() || null : null, early: isEarly(el) });
  });

  // ── Űrlapok ─────────────────────────────────────────────────────────
  const forms: FormSignal[] = $("form").toArray().map((form: any) => {
    const $form = $(form);
    const fields = $form.find("input, select, textarea").toArray()
      .filter((f: any) => !NON_FIELD_TYPES.has(($(f).attr("type") ?? "").toLowerCase()));
    const unlabeledFields = fields.filter((f: any) => {
      const $f = $(f);
      const id = $f.attr("id");
      if (id && $("label[for]").filter((_j: number, l: any) => $(l).attr("for") === id).length > 0) return false;
      if ($f.closest("label").length > 0) return false;
      if (($f.attr("aria-label") ?? "").trim() || ($f.attr("aria-labelledby") ?? "").trim()) return false;
      return true;
    }).map((f: any) => $(f).attr("name") || $(f).attr("type") || (f.tagName ?? "mező").toLowerCase());
    const submit = $form.find('button:not([type="button"]):not([type="reset"]), input[type="submit"]').first();
    const submitText = submit.length
      ? cleanText(submit.is("input") ? (submit.attr("value") ?? "") : submit.text()) || null
      : null;
    return { fieldCount: fields.length, unlabeledFields, submitText };
  });

  // ── Elérhetőség ─────────────────────────────────────────────────────
  const jsonLd = collectJsonLd($);
  const phones = new Set<string>();
  const emails = new Set<string>();
  $('a[href^="tel:"]').each((_i: number, el: any) => {
    const v = safeDecode(($(el).attr("href") ?? "").slice(4)).trim();
    if (normalizePhone(v)) phones.add(normalizePhone(v));
  });
  $('a[href^="mailto:"]').each((_i: number, el: any) => {
    const v = safeDecode(($(el).attr("href") ?? "").slice(7)).split("?")[0].trim();
    if (v) emails.add(v);
  });
  for (const node of jsonLd) {
    if (typeof node.telephone === "string" && normalizePhone(node.telephone)) phones.add(normalizePhone(node.telephone));
    if (typeof node.email === "string" && node.email.trim()) emails.add(node.email.replace(/^mailto:/, "").trim());
  }

  let address: string | null = null;
  const postal = jsonLd.find(n => hasType(n, "PostalAddress"));
  if (postal) {
    address = cleanText([postal.postalCode, postal.addressLocality, postal.streetAddress].filter(v => typeof v === "string").join(" ")) || null;
  }
  if (!address) address = cleanText($("address").first().text()) || null;
  if (!address) {
    // Magyar postacím: négyjegyű irányítószám, település, közterület.
    const m = cleanText($("body").text()).match(/\b\d{4} [A-ZÁÉÍÓÖŐÚÜŰ][A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű-]+,? [A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű .-]{2,40}? (?:utca|út|útja|tér|körút|krt\.|u\.|sor|köz|fasor|sétány) \d+[A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű/.-]*/);
    address = m ? m[0] : null;
  }

  // ── Bizalmi elemek ──────────────────────────────────────────────────
  const reviewNode = jsonLd.find(n => hasType(n, "AggregateRating")) ?? null;
  const hasReviewSchema = !!reviewNode || jsonLd.some(n => hasType(n, "Review"));
  const trustSource = fold([
    $("h1, h2, h3").map((_i: number, el: any) => $(el).text()).get().join(" "),
    $("a").map((_i: number, el: any) => $(el).text()).get().join(" "),
  ].join(" "));
  const keywords = TRUST_WORDS.filter(([, re]) => re.test(trustSource)).map(([label]) => label);

  // ── Jogi oldalak ────────────────────────────────────────────────────
  const legal: MarketingSignals["legal"] = { privacy: null, terms: null, imprint: null, cookiePolicy: null, hasCookieNotice: false };
  $("a[href]").each((_i: number, el: any) => {
    const href = ($(el).attr("href") ?? "").trim();
    if (!href || href.startsWith("tel:") || href.startsWith("mailto:")) return;
    const hay = fold(`${$(el).text()} ${href}`);
    for (const key of Object.keys(LEGAL_PATTERNS) as Array<keyof typeof LEGAL_PATTERNS>) {
      if (!legal[key] && LEGAL_PATTERNS[key].test(hay)) { legal[key] = href; break; }
    }
  });
  legal.hasCookieNotice = $('[class*="cookie"], [id*="cookie"], [class*="consent"], [id*="consent"]').filter((_i: number, el: any) => {
    const tag = (el.tagName ?? "").toLowerCase();
    return tag !== "a" && tag !== "link" && tag !== "script";
  }).length > 0;

  return {
    ctas,
    hasEarlyCta: ctas.some(c => c.early),
    forms,
    contact: { phones: Array.from(phones), emails: Array.from(emails), address },
    trust: {
      hasReviewSchema,
      ratingValue: toNumber(reviewNode?.ratingValue),
      reviewCount: toNumber(reviewNode?.reviewCount ?? reviewNode?.ratingCount),
      quoteCount: $("blockquote").length,
      keywords,
    },
    legal,
  };
}

export function extractSignals(html: string, url: string): ExtractedSignals {
  const $ = html ? cheerio.load(html) : cheerio.load("");

  const title = $("title").first().text().trim() || null;
  const description = $('meta[name="description"]').attr("content")?.trim() || null;
  const ogTitle = $('meta[property="og:title"]').attr("content")?.trim() || null;
  const ogDescription = $('meta[property="og:description"]').attr("content")?.trim() || null;
  const ogImage = $('meta[property="og:image"]').attr("content")?.trim() || null;
  const canonical = $('link[rel="canonical"]').attr("href")?.trim() || null;
  const robots = $('meta[name="robots"]').attr("content")?.trim() || null;
  const langAttr = $("html").attr("lang") || null;
  const hasViewport = $('meta[name="viewport"]').length > 0;
  const hasCharset = $("meta[charset], meta[http-equiv='Content-Type']").length > 0;
  const hasFavicon = $('link[rel="icon"], link[rel="shortcut icon"]').length > 0;
  const hasStructuredData = $('script[type="application/ld+json"]').length > 0;
  const hasAppRoot = $("#root, #app, #__next, #__nuxt, [data-reactroot]").length > 0;

  const h1Texts = $("h1").map((_i: number, el: any) => $(el).text().trim()).get().slice(0, 5);
  const h2Texts = $("h2").map((_i: number, el: any) => $(el).text().trim()).get().slice(0, 8);
  const h3Count = $("h3").length;

  const bodyText = $("body").text().replace(/\s+/g, " ").trim();
  const wordCount = bodyText ? bodyText.split(" ").length : 0;

  // Linkek osztályozása
  const links: ExtractedLink[] = [];
  const origin = (() => { try { return new URL(url).origin; } catch { return ""; } })();
  $("a[href]").each((_i: number, el: any) => {
    const href = ($(el).attr("href") ?? "").trim();
    if (!href || href.startsWith("#") || href.startsWith("javascript:") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
    let absolute = href;
    try { absolute = new URL(href, url).toString(); } catch { return; }
    const isInternal = origin ? absolute.startsWith(origin) : false;
    links.push({ href, absolute, isInternal });
  });

  // Képek alt szöveg
  const images = $("img");
  const totalImages = images.length;
  const imagesWithoutAlt = images.filter((_i: number, el: any) => !($(el).attr("alt") ?? "").trim()).length;

  return {
    hasHttps: url.startsWith("https://"),
    origin,
    meta: { title, description, ogTitle, ogDescription, ogImage, canonical, robots },
    technical: { langAttr, hasViewport, hasCharset, hasFavicon, hasStructuredData, hasAppRoot },
    headings: { h1Texts, h2Texts, h3Count },
    wordCount,
    links,
    internalLinks: links.filter(l => l.isInternal).length,
    externalLinks: links.filter(l => !l.isInternal).length,
    totalImages,
    imagesWithoutAlt,
    marketing: extractMarketingSignals($),
  };
}
