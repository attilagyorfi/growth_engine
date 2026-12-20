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
    /** Csak számjegyek és kezdő +, a 06 előtag +36-ként, hogy egy szám egyszer szerepeljen. Szövegből is. */
    phones: string[];
    /** Kisbetűsen; mailto:, JSON-LD és látható szöveg alapján. */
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
  terms: /aszf|altalanos szerzodesi|felhasznalasi feltetel|vasarlasi feltetel|terms/,
  imprint: /impresszum|imprint|impressum/,
  // A sima „süti” szó nem elég (egy cukrászda „Házi sütik” kategóriája nem süti-szabályzat).
  cookiePolicy: /sutik?[ -]?(tajekoztato|szabalyzat|kezel|beallit|politika|nyilatkozat)|cookie/,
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

/**
 * Telefonszám összevetéshez: csak számjegyek és a kezdő +, a magyar 06 előtag
 * +36 lesz. Hat számjegy alatt nem telefonszám (például hibás tel: link).
 */
function normalizePhone(v: string): string | null {
  const trimmed = v.trim();
  let digits = trimmed.replace(/\D/g, "");
  if (digits.length < 6) return null;
  if (trimmed.startsWith("+")) return `+${digits}`;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (digits.startsWith("06")) digits = `36${digits.slice(2)}`;
  else return digits;
  return `+${digits}`;
}

function toNumber(v: unknown): number | null {
  if (typeof v === "string" && !v.trim()) return null;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
}

function asText(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  return null;
}

/** Süti-értesítés tárolója: osztály vagy azonosító alapján, kis- és nagybetűtől függetlenül. */
const COOKIE_CONTAINER = /cookie|consent|gdpr/i;
/** Ismert sütikezelő (CMP) scriptek, amelyek a bannert JavaScripttel szúrják be. */
const CMP_SCRIPT = /cookiebot|onetrust|cookielaw|cookieyes|complianz|cookie-notice|cookie-law-info|iubenda|usercentrics|didomi|quantcast|klaro|cookieconsent|termly|osano/i;
/** Egy szövegdarabban álló e-mail-cím (a darabot szóközök mentén vágjuk, hogy ne legyen lassú). */
const EMAIL_TOKEN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
/** Magyar telefonszám szövegben: +36 vagy 06 előtaggal, 3+4 vagy 3+2+2 csoportosítással. */
const PHONE_IN_TEXT = /(?:\+36|\b06)[ \-\/().]{0,3}\d{1,2}[ \-\/().]{0,3}\d{3}[ \-\/.]{0,3}(?:\d{2}[ \-\/.]{0,3}\d{2}|\d{3,4})\b/g;
const NOT_EMAIL_SUFFIX = /\.(png|jpe?g|gif|svg|webp|avif|ico)$/i;

const NOT_COOKIE_TAGS = new Set(["html", "body", "a", "link", "script", "meta", "style", "form", "input", "label", "select", "textarea", "button"]);

function isCookieContainer(el: any): boolean {
  const tag = (el?.tagName ?? "").toLowerCase();
  if (!tag || NOT_COOKIE_TAGS.has(tag)) return false;
  // Az űrlap GDPR-hozzájárulási mezője (pl. „gfield--type-consent”) nem sütibanner.
  for (let node = el.parent; node; node = node.parent) if ((node.tagName ?? "").toLowerCase() === "form") return false;
  const attrs = el.attribs ?? {};
  return COOKIE_CONTAINER.test(`${attrs.class ?? ""} ${attrs.id ?? ""}`);
}

/** Keresőűrlap: nem ajánlatkérés vagy feliratkozás, ezért sem CTA, sem űrlap nem lesz belőle. */
function isSearchForm($: cheerio.CheerioAPI, form: any): boolean {
  const $form = $(form);
  if (($form.attr("role") ?? "").toLowerCase() === "search" || $form.closest('[role="search"]').length > 0) return true;
  if ($form.find('input[type="search"]').length > 0) return true;
  const fields = $form.find("input, select, textarea").toArray()
    .filter((f: any) => !NON_FIELD_TYPES.has(($(f).attr("type") ?? "").toLowerCase()));
  return fields.length === 1 && /^(s|q|search|query|kereses|keres)$/i.test($(fields[0]).attr("name") ?? "");
}

function isToggle($el: any): boolean {
  return $el.attr("aria-expanded") !== undefined || $el.attr("aria-controls") !== undefined || $el.attr("aria-haspopup") !== undefined;
}

export function extractMarketingSignals($: cheerio.CheerioAPI, origin = ""): MarketingSignals {
  // ── CTA-k ───────────────────────────────────────────────────────────
  // „Oldal eleje”: a fejléc, vagy ami a dokumentumban az első H2 előtt áll.
  // H2 nélkül az elemek első harmada. A láblécben semmi sem korai.
  const all = $("body *").toArray();
  const position = new Map<any, number>();
  all.forEach((el, i) => position.set(el, i));
  // Az első tartalmi H2: a fejléc, menü, lábléc és sütibanner címsorai nem számítanak.
  const firstH2 = $("h2").toArray().find((h: any) => {
    if ($(h).closest("header, nav, footer").length > 0) return false;
    for (let node = h; node; node = node.parent) if (isCookieContainer(node)) return false;
    return true;
  });
  const earlyLimit = firstH2 && position.has(firstH2) ? position.get(firstH2)! : Math.ceil(all.length / 3);
  const isEarly = (el: any) => {
    const $el = $(el);
    if ($el.closest("footer").length > 0) return false;
    return $el.closest("header").length > 0 || (position.get(el) ?? Number.POSITIVE_INFINITY) < earlyLimit;
  };
  const inCookieNotice = (el: any) => {
    for (let node = el; node; node = node.parent) if (isCookieContainer(node)) return true;
    return false;
  };

  const searchForms = new Set($("form").toArray().filter((f: any) => isSearchForm($, f)));
  const inSearchForm = (el: any) => {
    for (let node = el.parent; node; node = node.parent) if (searchForms.has(node)) return true;
    return false;
  };

  const ctas: CtaSignal[] = [];
  $('button, input[type="submit"], a[href], [role="button"]').each((_i: number, el: any) => {
    const $el = $(el);
    if (inCookieNotice(el) || isToggle($el) || inSearchForm(el)) return;
    const tag = (el.tagName ?? "").toLowerCase();
    const ctaClass = CTA_CLASS.test($el.attr("class") ?? "");
    let kind: CtaSignal["kind"];
    if (tag === "button") {
      const typeAttr = ($el.attr("type") ?? "").toLowerCase();
      if (typeAttr === "button" || typeAttr === "reset") return; // felületi kapcsoló, nem cselekvésre hívás
      const inForm = $el.closest("form").length > 0;
      if (inForm) kind = "submit";
      else if (ctaClass) kind = "button";
      else return; // formon kívüli, típus és CTA-osztály nélküli gomb: többnyire menü vagy kapcsoló
    } else if (tag === "input") {
      kind = "submit";
    } else if (tag === "a") {
      if (!ctaClass && $el.attr("role") !== "button") return;
      const href = ($el.attr("href") ?? "").trim();
      if (href === "#" || href.toLowerCase().startsWith("javascript:")) return;
      kind = "link";
    } else {
      kind = "button";
    }
    const text = cleanText(tag === "input" ? ($el.attr("value") ?? "") : $el.text()) || cleanText($el.attr("aria-label") ?? "");
    if (!text) return;
    ctas.push({ text, kind, href: tag === "a" ? ($el.attr("href") ?? "").trim() || null : null, early: isEarly(el) });
  });

  // ── Űrlapok ─────────────────────────────────────────────────────────
  const labelFor = new Set<string>();
  $("label[for]").each((_i: number, l: any) => { const f = $(l).attr("for"); if (f) labelFor.add(f); });
  const forms: FormSignal[] = $("form").toArray().filter((form: any) => !searchForms.has(form)).map((form: any) => {
    const $form = $(form);
    const fields = $form.find("input, select, textarea").toArray()
      .filter((f: any) => !NON_FIELD_TYPES.has(($(f).attr("type") ?? "").toLowerCase()));
    const unlabeledFields = fields.filter((f: any) => {
      const $f = $(f);
      const id = $f.attr("id");
      if (id && labelFor.has(id)) return false;
      if ($f.closest("label").length > 0) return false;
      if (($f.attr("aria-label") ?? "").trim() || ($f.attr("aria-labelledby") ?? "").trim()) return false;
      return true;
    }).map((f: any) => $(f).attr("name") || $(f).attr("type") || (f.tagName ?? "mező").toLowerCase());
    const submit = $form.find('button:not([type="button"]):not([type="reset"]), input[type="submit"]').first();
    const submitText = submit.length
      ? cleanText(submit.is("input") ? (submit.attr("value") ?? "") : submit.text()) || cleanText(submit.attr("aria-label") ?? "") || null
      : null;
    return { fieldCount: fields.length, unlabeledFields, submitText };
  });

  // ── Elérhetőség ─────────────────────────────────────────────────────
  // A látható szöveg: script, style és noscript nélkül.
  const $body = $("body").clone();
  $body.find("script, style, noscript, template").remove();
  // Elemhatáron szóköz, hogy a szomszédos elemek szövege ne olvadjon össze („…hu</p><a>Hívj”).
  $body.find("*").each((_i: number, el: any) => { $(el).append(" "); });
  const visibleText = cleanText($body.text());

  const jsonLd = collectJsonLd($);
  const phones = new Set<string>();
  const emails = new Set<string>();
  const addPhone = (v: unknown) => { const p = typeof v === "string" ? normalizePhone(v) : null; if (p) phones.add(p); };
  const addEmail = (v: unknown) => {
    if (typeof v !== "string") return;
    const e = v.replace(/^mailto:/i, "").split("?")[0].trim().toLowerCase();
    if (e.includes("@") && !NOT_EMAIL_SUFFIX.test(e)) emails.add(e);
  };
  $('a[href^="tel:"]').each((_i: number, el: any) => addPhone(safeDecode(($(el).attr("href") ?? "").slice(4))));
  $('a[href^="mailto:"]').each((_i: number, el: any) => addEmail(safeDecode(($(el).attr("href") ?? "").slice(7))));
  for (const node of jsonLd) {
    for (const t of Array.isArray(node.telephone) ? node.telephone : [node.telephone]) addPhone(t);
    for (const e of Array.isArray(node.email) ? node.email : [node.email]) addEmail(e);
  }
  // A cégjegyzékszám (pl. „Cg.: 06-09-012345”, Szegedi Törvényszék) nem telefonszám.
  const phoneText = visibleText
    .replace(/(c[eé]gjegyz[eé]ksz[aá]m|cg\.?)\s*:?\s*\d{2}[ -]\d{2}[ -]\d{6}/gi, " ")
    .replace(/\b\d{2}-\d{2}-\d{6}\b/g, " ");
  for (const m of phoneText.match(PHONE_IN_TEXT) ?? []) addPhone(m);
  for (const token of visibleText.split(" ")) {
    if (token.length > 254 || !token.includes("@")) continue;
    const m = token.match(EMAIL_TOKEN);
    if (m) addEmail(m[0]);
  }

  let address: string | null = null;
  const postal = jsonLd.find(n => hasType(n, "PostalAddress"));
  if (postal) {
    address = cleanText([postal.postalCode, postal.addressLocality, postal.streetAddress].map(asText).filter(Boolean).join(" ")) || null;
  }
  if (!address) {
    const textAddress = jsonLd.map(n => n.address).find(a => typeof a === "string" && a.trim());
    address = textAddress ? cleanText(textAddress) : null;
  }
  if (!address) address = cleanText($("address").first().text()) || null;
  if (!address) {
    // Magyar postacím: négyjegyű irányítószám, település, közterület.
    const m = visibleText.match(/\b\d{4} [A-ZÁÉÍÓÖŐÚÜŰ][A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű-]+,? [A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű .-]{2,40}? (?:utca|út|útja|tér|körút|krt\.|u\.|sor|köz|fasor|sétány) \d+[A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű/.-]*/);
    address = m ? m[0] : null;
  }

  // ── Bizalmi elemek ──────────────────────────────────────────────────
  const reviewNode = jsonLd.find(n => hasType(n, "AggregateRating")) ?? null;
  const hasReviewSchema = !!reviewNode || jsonLd.some(n => hasType(n, "Review"));
  // Üres értékelésblokk (WooCommerce: „Értékelések (0)”, „Még nincsenek értékelések.”) nem bizalmi elem.
  const noReviews = $(".woocommerce-noreviews").length > 0 || /nincs(enek)? (meg )?(egy )?ertekeles|nincs(enek)? (meg )?velemeny/.test(fold(visibleText));
  const trustSource = fold([
    $("h1, h2, h3").toArray()
      .filter((el: any) => !(noReviews && $(el).hasClass("woocommerce-Reviews-title")))
      .map((el: any) => $(el).text()).join(" "),
    $("a").toArray()
      .map((el: any) => $(el).text())
      .filter((t: string) => !/\(\s*0\s*\)/.test(t))
      .join(" "),
  ].join(" "));
  const keywords = TRUST_WORDS.filter(([, re]) => re.test(trustSource)).map(([label]) => label);

  // ── Jogi oldalak ────────────────────────────────────────────────────
  // Csak a saját oldal linkjei számítanak: egy űrlap melletti reCAPTCHA-szöveg
  // Google-adatvédelmi linkje nem az oldal adatvédelmi tájékoztatója.
  // Saját link: azonos fődomain (a shop.minta.hu oldalról a minta.hu/aszf is saját).
  const baseDomain = (host: string) => host.toLowerCase().split(".").filter(Boolean).slice(-2).join(".");
  const ownBase = (() => { try { return baseDomain(new URL(origin).hostname); } catch { return ""; } })();
  const parseLink = (href: string): URL | null => {
    try { return new URL(href, origin || "https://ismeretlen.invalid/"); } catch { return null; }
  };
  const isRelative = (href: string) => !/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith("//");
  const isOwnLink = (href: string) => {
    if (isRelative(href)) return true;
    const u = parseLink(href);
    return !!u && !!ownBase && baseDomain(u.hostname) === ownBase;
  };
  const legal: MarketingSignals["legal"] = { privacy: null, terms: null, imprint: null, cookiePolicy: null, hasCookieNotice: false };
  $("a[href]").each((_i: number, el: any) => {
    const href = ($(el).attr("href") ?? "").trim();
    if (!href || /^(tel|mailto|javascript):/i.test(href) || !isOwnLink(href)) return;
    // Csak a link szövege és az útvonala számít, a domain nem („sutiszalon.hu” nem süti-szabályzat).
    const u = parseLink(href);
    const hay = fold(`${$(el).text()} ${u ? safeDecode(u.pathname + u.search) : ""}`);
    for (const key of Object.keys(LEGAL_PATTERNS) as Array<keyof typeof LEGAL_PATTERNS>) {
      if (!legal[key] && LEGAL_PATTERNS[key].test(hay)) { legal[key] = href; break; }
    }
  });
  legal.hasCookieNotice =
    $("body *").toArray().some(isCookieContainer) ||
    $("script").toArray().some((el: any) => CMP_SCRIPT.test(`${el.attribs?.src ?? ""} ${el.attribs?.id ?? ""}`));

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

const EMPTY_MARKETING: MarketingSignals = {
  ctas: [], hasEarlyCta: false, forms: [],
  contact: { phones: [], emails: [], address: null },
  trust: { hasReviewSchema: false, ratingValue: null, reviewCount: null, quoteCount: 0, keywords: [] },
  legal: { privacy: null, terms: null, imprint: null, cookiePolicy: null, hasCookieNotice: false },
};

/** A futó SEO-auditot egy szokatlan oldal (pl. nagyon mély DOM) miatti hiba se vigye el. */
function safeMarketingSignals($: cheerio.CheerioAPI, origin: string): MarketingSignals {
  try { return extractMarketingSignals($, origin); } catch { return structuredClone(EMPTY_MARKETING); }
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
    marketing: safeMarketingSignals($, origin),
  };
}
