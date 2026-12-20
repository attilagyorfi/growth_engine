/**
 * Marketing-audit – szabályalapú pontozás az öt területre (4/7).
 *
 * Tiszta függvény: a kinyert jelekből (`extractSignals`) és a hálózaton mért
 * adatokból (sitemap, robots.txt, PageSpeed, törött linkek) számol. Ugyanarra
 * a bemenetre mindig ugyanazt adja. A mért adat lehet `null` (nem futott le):
 * ilyenkor az ellenőrzés kimarad, nem von le pontot.
 *
 * Minden terület 100-ról indul, a hibák pontot vonnak le. Egy szabály csak egy
 * területen számít (a mobil PageSpeed csak a technikai alapoknál), hogy semmi
 * ne hasson kétszer. Minden levonás egy bizonyítékot ad, erre hivatkozhat a
 * riport (5/7) és az AI-javaslat (7/7). Az AI a pontszámot nem írja felül.
 */
import type { ExtractedSignals } from "./signals";

export type AreaId = "seo" | "cta" | "content" | "trust" | "technical";
export type AreaStatus = "strong" | "watch" | "needs_attention";

export type Finding = {
  /** Állandó azonosító, pl. `seo.description-missing`. */
  id: string;
  /** Rövid cím a riportba. */
  title: string;
  /** Mit találtunk az oldalon, konkrétan. */
  evidence: string;
  /** Hány pontot vont le a területből. */
  points: number;
};

export type AreaResult = {
  id: AreaId;
  label: string;
  /** `false`: a letöltött HTML-ből nem látszik az oldal tartalma (csak JavaScripttel jelenik meg), nem pontoztuk. */
  measured: boolean;
  /** `null`, ha nem mértük. */
  score: number | null;
  status: AreaStatus | null;
  findings: Finding[];
};

export type MarketingScore = {
  /** A pontozás szabályainak verziója: ha változik, a régi auditok összevetése jelezhető. */
  version: 1;
  score: number;
  status: AreaStatus;
  areas: AreaResult[];
};

/** Hálózaton mért adatok. `null`: nem mértük, nem von le pontot. */
export type MeasuredInputs = {
  hasSitemap: boolean | null;
  hasRobotsTxt: boolean | null;
  pageSpeedMobile: { performanceScore: number | null; cls: number | null } | null;
  brokenLinkCount: number | null;
  /** A nyers HTML szinte üres, a tartalom JavaScripttel töltődik be. */
  jsRendered: boolean;
};

export const AREA_LABELS: Record<AreaId, string> = {
  seo: "SEO",
  cta: "Cselekvésre hívás",
  content: "Tartalom érthetősége",
  trust: "UX és bizalom",
  technical: "Technikai alapok",
};

export const STATUS_LABELS: Record<AreaStatus, string> = {
  strong: "Erős",
  watch: "Figyelendő",
  needs_attention: "Javítandó",
};

/** 80-tól Erős, 50-től Figyelendő, alatta Javítandó. */
export function statusFor(score: number): AreaStatus {
  if (score >= 80) return "strong";
  if (score >= 50) return "watch";
  return "needs_attention";
}

/** Semmitmondó gombszövegek: nem derül ki belőlük, mi történik a kattintás után. */
const VAGUE_CTA = /^(tovabb|bovebben|kattints ide|kattints|kuldes|elkuld|ok|submit|send|click here|more|read more|reszletek|itt)[.!]*$/;

function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

function area(id: AreaId, findings: Finding[]): AreaResult {
  const score = Math.max(0, Math.min(100, 100 - findings.reduce((s, f) => s + f.points, 0)));
  return { id, label: AREA_LABELS[id], measured: true, score, status: statusFor(score), findings };
}

/** A terület nem pontozható: a hiányokat nem láttuk, nem állítunk róluk semmit. */
function notMeasured(id: AreaId): AreaResult {
  return { id, label: AREA_LABELS[id], measured: false, score: null, status: null, findings: [] };
}

function scoreSeo(s: ExtractedSignals): AreaResult {
  const f: Finding[] = [];
  const { title, description, canonical, ogTitle, ogImage } = s.meta;
  if (!title) f.push({ id: "seo.title-missing", title: "Nincs oldalcím", evidence: "Az oldalnak nincs <title> címkéje.", points: 25 });
  else if (title.length < 30 || title.length > 60) {
    f.push({ id: "seo.title-length", title: title.length < 30 ? "Rövid oldalcím" : "Hosszú oldalcím",
      evidence: `Az oldalcím ${title.length} karakter („${title}”). 30–60 karakter a jó.`, points: 10 });
  }
  if (!description) f.push({ id: "seo.description-missing", title: "Nincs keresési leírás", evidence: "Az oldalnak nincs keresési leírása (meta description), vagyis a Google-találat alatti rövid szövege. Ilyenkor a Google maga választ egy részletet.", points: 20 });
  else if (description.length > 160) {
    f.push({ id: "seo.description-long", title: "Hosszú keresési leírás", evidence: `A keresési leírás (a Google-találat alatti szöveg) ${description.length} karakter, a Google 160 körül levágja.`, points: 5 });
  }
  if (s.headings.h1Texts.length > 1) {
    f.push({ id: "seo.h1-multiple", title: "Több főcím", evidence: `Az oldalon ${s.headings.h1Texts.length} H1 főcím van, egy kellene.`, points: 10 });
  }
  if (!canonical) f.push({ id: "seo.canonical-missing", title: "Nincs canonical cím", evidence: "Az oldal nem jelöli meg a saját fő webcímét (canonical). Ha több címen is elérhető, a Google nem tudja, melyiket mutassa.", points: 10 });
  if (!s.technical.hasStructuredData) {
    f.push({ id: "seo.structured-data-missing", title: "Nincs strukturált adat", evidence: "Az oldal nem írja le a keresőknek géppel olvasható formában, ki a cég és mit kínál (strukturált adat). Így a Google nem tud bővített találatot mutatni.", points: 10 });
  }
  if (!s.technical.langAttr) f.push({ id: "seo.lang-missing", title: "Nincs nyelvjelölés", evidence: "Az oldal nem jelzi, milyen nyelven íródott. A keresők és a felolvasóprogramok ezért rossz nyelvet tippelhetnek.", points: 5 });
  if (!ogTitle || !ogImage) {
    const missing = [!ogTitle && "cím (og:title)", !ogImage && "kép (og:image)"].filter(Boolean).join(" és ");
    f.push({ id: "seo.og-missing", title: "Hiányos megosztási előnézet", evidence: `Hiányzik a megosztási ${missing}. Ha valaki megosztja az oldalt Facebookon vagy LinkedInen, nem lesz rendes előnézete.`, points: 5 });
  }
  return area("seo", f);
}

function scoreCta(s: ExtractedSignals): AreaResult {
  const f: Finding[] = [];
  const { ctas, hasEarlyCta } = s.marketing;
  if (ctas.length === 0) {
    f.push({ id: "cta.none", title: "Nincs cselekvésre hívás", evidence: "Az oldalon nincs gomb vagy gombszerű link, amely a látogatót a következő lépésre hívná.", points: 60 });
    return area("cta", f);
  }
  if (!hasEarlyCta) {
    f.push({ id: "cta.not-early", title: "Későn jön a cselekvésre hívás", evidence: `Az első gomb („${ctas[0].text}”) csak az oldal első szakasza után jelenik meg.`, points: 30 });
  }
  if (ctas.every(c => VAGUE_CTA.test(fold(c.text)))) {
    f.push({ id: "cta.vague", title: "Semmitmondó gombszöveg", evidence: `A gombok szövegéből nem derül ki, mi történik: ${ctas.map(c => `„${c.text}”`).join(", ")}.`, points: 20 });
  }
  const distinct = new Set(ctas.map(c => fold(c.text)));
  if (distinct.size > 6) {
    f.push({ id: "cta.too-many", title: "Túl sok különböző gomb", evidence: `${distinct.size} különböző gombszöveg van az oldalon, nem egyértelmű a fő lépés.`, points: 10 });
  }
  return area("cta", f);
}

function scoreContent(s: ExtractedSignals, m: MeasuredInputs): AreaResult {
  const f: Finding[] = [];
  const { h1Texts, h2Texts } = s.headings;
  if (h1Texts.length === 0 && !m.jsRendered) {
    f.push({ id: "content.h1-missing", title: "Nincs főcím", evidence: "Az oldalon nincs H1 főcím, nem derül ki rögtön, miről szól.", points: 35 });
  }
  if (m.jsRendered) {
    f.push({ id: "content.js-only", title: "A szöveg csak JavaScripttel jelenik meg", evidence: `A szerver szinte üres oldalt küld (~${s.wordCount} szó). A keresők és a megosztási előnézetek nem látják a tartalmat.`, points: 50 });
  } else if (s.wordCount < 100) {
    f.push({ id: "content.thin", title: "Nagyon kevés szöveg", evidence: `Az oldalon csak ~${s.wordCount} szó van.`, points: 30 });
  } else if (s.wordCount < 300) {
    f.push({ id: "content.short", title: "Kevés szöveg", evidence: `Az oldalon ~${s.wordCount} szó van, 300 alatt kevés a meggyőzéshez.`, points: 15 });
  }
  if (h2Texts.length === 0 && !m.jsRendered) {
    f.push({ id: "content.no-sections", title: "Nincsenek alcímek", evidence: "Az oldalon nincs H2 alcím, a szöveg nehezen átfutható.", points: 15 });
  }
  return area("content", f);
}

function scoreTrust(s: ExtractedSignals): AreaResult {
  const f: Finding[] = [];
  const { contact, forms, trust, legal } = s.marketing;
  const hasPhoneOrEmail = contact.phones.length > 0 || contact.emails.length > 0;
  if (!hasPhoneOrEmail && !contact.address) {
    f.push({ id: "trust.no-contact", title: "Nincs elérhetőség", evidence: "Az oldalon nincs telefonszám, e-mail-cím vagy postacím.", points: 25 });
  } else {
    if (!hasPhoneOrEmail) f.push({ id: "trust.no-phone-email", title: "Nincs telefon vagy e-mail", evidence: "Csak postacím van, telefonszám és e-mail-cím nincs.", points: 15 });
    if (!contact.address) f.push({ id: "trust.no-address", title: "Nincs postacím", evidence: "Az oldalon nem szerepel cím, ettől kevésbé tűnik valós cégnek.", points: 5 });
  }
  const unlabeled = forms.flatMap(form => form.unlabeledFields);
  if (unlabeled.length > 0) {
    f.push({ id: "trust.form-unlabeled", title: "Címke nélküli űrlapmezők", evidence: `Ezeknek a mezőknek nincs címkéje: ${unlabeled.join(", ")}.`, points: 10 });
  }
  const longForm = forms.find(form => form.fieldCount > 7);
  if (longForm) {
    f.push({ id: "trust.form-long", title: "Hosszú űrlap", evidence: `Az egyik űrlapon ${longForm.fieldCount} mező van, ez sok látogatót elriaszt.`, points: 10 });
  }
  if (!trust.hasReviewSchema && trust.quoteCount === 0 && trust.keywords.length === 0) {
    f.push({ id: "trust.no-proof", title: "Nincs vélemény vagy referencia", evidence: "Az oldalon nincs értékelés, idézett ügyfélvélemény vagy referencia.", points: 20 });
  }
  if (!legal.privacy) {
    const withForm = forms.length > 0;
    f.push({ id: "trust.no-privacy", title: "Nincs adatkezelési tájékoztató",
      evidence: withForm ? "Az oldalon űrlap van, de nincs link adatkezelési tájékoztatóra." : "Az oldalon nincs link adatkezelési tájékoztatóra.",
      points: withForm ? 20 : 10 });
  }
  if (!legal.imprint) f.push({ id: "trust.no-imprint", title: "Nincs impresszum", evidence: "Az oldalon nincs link impresszumra (cégadatok).", points: 10 });
  if (!legal.terms) f.push({ id: "trust.no-terms", title: "Nincs ÁSZF", evidence: "Az oldalon nincs link az általános szerződési feltételekre.", points: 5 });
  if (!legal.hasCookieNotice) f.push({ id: "trust.no-cookie-notice", title: "Nincs süti-értesítés", evidence: "Az oldalon nem találtunk süti-értesítést.", points: 5 });
  return area("trust", f);
}

function scoreTechnical(s: ExtractedSignals, m: MeasuredInputs): AreaResult {
  const f: Finding[] = [];
  if (!s.hasHttps) f.push({ id: "technical.no-https", title: "Nincs HTTPS", evidence: "Az oldal titkosítás nélkül (http://) töltődik be, a böngésző „nem biztonságos” jelzést mutat.", points: 30 });
  if (!s.technical.hasViewport) f.push({ id: "technical.no-viewport", title: "Nem mobilbarát", evidence: "Nincs viewport meta címke, telefonon az oldal kicsinyítve jelenik meg.", points: 25 });
  if (/noindex/i.test(s.meta.robots ?? "")) {
    f.push({ id: "technical.noindex", title: "A Google nem indexeli", evidence: `Az oldal robots címkéje: „${s.meta.robots}”. Így nem jelenik meg a keresőben.`, points: 30 });
  }
  if (m.hasSitemap === false) f.push({ id: "technical.no-sitemap", title: "Nincs sitemap.xml", evidence: "Nincs oldaltérkép (sitemap.xml), amelyből a Google megtudná, milyen oldalai vannak a webhelynek.", points: 10 });
  if (m.hasRobotsTxt === false) f.push({ id: "technical.no-robots-txt", title: "Nincs robots.txt", evidence: "Nincs robots.txt, az a fájl, amely megmondja a keresőknek, mit nézhetnek meg az oldalon.", points: 5 });
  const psi = m.pageSpeedMobile;
  if (psi?.performanceScore != null) {
    if (psi.performanceScore < 50) f.push({ id: "technical.slow-mobile", title: "Lassú mobilon", evidence: `A Google PageSpeed mobil pontszáma ${psi.performanceScore}/100.`, points: 25 });
    else if (psi.performanceScore < 75) f.push({ id: "technical.medium-mobile", title: "Közepes sebesség mobilon", evidence: `A Google PageSpeed mobil pontszáma ${psi.performanceScore}/100.`, points: 10 });
  }
  if (psi?.cls != null && psi.cls > 0.25) {
    f.push({ id: "technical.layout-shift", title: "Ugrál betöltéskor", evidence: `A CLS (mennyire mozdulnak el az elemek betöltés közben) ${psi.cls.toFixed(2).replace(".", ",")}, 0,1 alatt jó.`, points: 10 });
  }
  if (s.imagesWithoutAlt > 0) {
    const half = s.imagesWithoutAlt * 2 >= s.totalImages;
    f.push({ id: "technical.alt-missing", title: "Képek leírás nélkül", evidence: `${s.totalImages} képből ${s.imagesWithoutAlt} nem kapott alt szöveget, vagyis rövid leírást, amit a Google és a felolvasóprogramok látnak.`, points: half ? 10 : 5 });
  }
  if (m.brokenLinkCount != null && m.brokenLinkCount > 0) {
    f.push({ id: "technical.broken-links", title: "Hibás linkek", evidence: `${m.brokenLinkCount} ellenőrzött link hibát ad (nem található vagy szerverhiba).`, points: Math.min(15, m.brokenLinkCount * 5) });
  }
  if (!s.technical.hasCharset) f.push({ id: "technical.no-charset", title: "Nincs karakterkódolás", evidence: "Nincs charset meta címke, az ékezetes betűk hibásan jelenhetnek meg.", points: 5 });
  return area("technical", f);
}

/**
 * Egy fájl (sitemap.xml, robots.txt) lekérésének eredménye: `true` ha megvan
 * (2xx), `false` ha biztosan nincs (404, 410), minden más (hálózati hiba,
 * időtúllépés, 403, 429, 5xx) `null`, vagyis nem mértük.
 */
export function probeOutcome(status: number | null): boolean | null {
  if (status === null) return null;
  if (status >= 200 && status < 300) return true;
  if (status === 404 || status === 410) return false;
  return null;
}

/**
 * Biztosan törött link: nem található (404, 410) vagy szerverhiba (5xx).
 * Az időtúllépés és a robotok elleni válasz (pl. 403, 429, 999) nem az.
 */
export function isDefinitelyBroken(status: number | null): boolean {
  return status === 404 || status === 410 || (status !== null && status >= 500 && status < 600);
}

export function scoreMarketingAudit(signals: ExtractedSignals, measured: MeasuredInputs): MarketingScore {
  const areas = [
    scoreSeo(signals),
    // Csak JavaScripttel megjelenő oldalon a gombok, az elérhetőség és a jogi linkek nem látszanak a HTML-ben.
    measured.jsRendered ? notMeasured("cta") : scoreCta(signals),
    scoreContent(signals, measured),
    measured.jsRendered ? notMeasured("trust") : scoreTrust(signals),
    scoreTechnical(signals, measured),
  ];
  // Az összpontszám a pontozott területek átlaga (legalább a SEO és a technikai alapok mindig pontozott).
  const scored = areas.filter(a => a.score !== null).map(a => a.score as number);
  const score = Math.round(scored.reduce((sum, x) => sum + x, 0) / scored.length);
  return { version: 1, score, status: statusFor(score), areas };
}
