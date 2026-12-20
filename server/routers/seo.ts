/**
 * G2A Growth Engine – SEO Audit router (v2)
 *
 * Three big upgrades from v1:
 *   1) Cheerio-alapú robusztus HTML parsing (regex helyett).
 *   2) Google PageSpeed Insights integráció — valódi Core Web Vitals
 *      (LCP, FID/INP, CLS, mobile + desktop performance score) helyett a
 *      sima HTML letöltési idő. API key NEM kötelező, de éles használathoz
 *      ajánlott (PAGESPEED_API_KEY env).
 *   3) Mini-crawl: a homepage + max 4 belső link, broken link check (HEAD
 *      kérések az összes externál + a belső linkekre). 5 másodperc fix
 *      timeout-tal, párhuzamosan.
 *
 * A v1-es API megtartva (runAudit/getAudits/deleteAudit), a report shape
 * bővítve `pageSpeed`, `crawledPages`, `brokenLinks` mezőkkel — a régi
 * frontend ezeket figyelmen kívül hagyja (nincs törésalapú változtatás).
 */
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { appUserProcedure, router } from "../_core/trpc";
import { assertProfileOwnership } from "../_core/ownership";
import { safeFetch } from "../_core/safeFetch";
import { invokeLLM } from "../_core/llm";
import { ENV } from "../_core/env";
import { checkAiUsageLimit, recordAiUsage, aiLimitError } from "../authDb";
import * as cheerio from "cheerio";
import { extractSignals } from "../marketingAudit/signals";
import { scoreMarketingAudit, probeOutcome, isDefinitelyBroken, type MarketingScore } from "../marketingAudit/score";
import { readMarketingScore } from "../marketingAudit/report";
import { generateAiSuggestions } from "../marketingAudit/aiSuggestions";
import { readAiSuggestions } from "../marketingAudit/suggestions";
import { buildAuditPdf, auditPdfFileName } from "../marketingAudit/pdf";
import { PDF_MIME_TYPE } from "../reports/pdf";
import { getProfileById, getSeoAuditById } from "../db";

// ─── PageSpeed Insights ───────────────────────────────────────────────────

type PageSpeedResult = {
  strategy: "mobile" | "desktop";
  performanceScore: number | null;   // 0-100 (Google adja, mi átalakítjuk 100-as skálára)
  lcp: number | null;                 // Largest Contentful Paint, ms
  cls: number | null;                 // Cumulative Layout Shift, dimenziónélküli (jó < 0.1)
  inp: number | null;                 // Interaction to Next Paint, ms (FID utódja)
  ttfb: number | null;                // Time to First Byte, ms
  fcp: number | null;                 // First Contentful Paint, ms
  error?: string;
};

async function fetchPageSpeed(url: string, strategy: "mobile" | "desktop"): Promise<PageSpeedResult> {
  const base = "https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed";
  const params = new URLSearchParams({ url, strategy, category: "performance" });
  if (ENV.pagespeedApiKey) params.set("key", ENV.pagespeedApiKey);
  try {
    const resp = await fetch(`${base}?${params}`, { signal: AbortSignal.timeout(30_000) });
    if (!resp.ok) {
      return { strategy, performanceScore: null, lcp: null, cls: null, inp: null, ttfb: null, fcp: null,
        error: `PageSpeed API ${resp.status}: ${resp.statusText}` };
    }
    const data = await resp.json() as any;
    const lighthouse = data?.lighthouseResult;
    const audits = lighthouse?.audits ?? {};
    const perfScore = lighthouse?.categories?.performance?.score;
    return {
      strategy,
      performanceScore: typeof perfScore === "number" ? Math.round(perfScore * 100) : null,
      lcp: audits["largest-contentful-paint"]?.numericValue ?? null,
      cls: audits["cumulative-layout-shift"]?.numericValue ?? null,
      // INP új neve a CWV-ben; régebben FID volt. Mindkettőt elfogadjuk.
      inp: audits["interaction-to-next-paint"]?.numericValue
        ?? audits["max-potential-fid"]?.numericValue
        ?? null,
      ttfb: audits["server-response-time"]?.numericValue ?? null,
      fcp: audits["first-contentful-paint"]?.numericValue ?? null,
    };
  } catch (e: any) {
    return { strategy, performanceScore: null, lcp: null, cls: null, inp: null, ttfb: null, fcp: null,
      error: e?.message ?? "PageSpeed hívás meghiúsult" };
  }
}

// ─── Mini-crawl + broken link check ───────────────────────────────────────

type CrawledPage = { url: string; status: number | null; title: string | null; wordCount: number; error?: string };
type BrokenLink = { url: string; status: number | null; source: string; type: "internal" | "external" };

async function checkLink(url: string): Promise<number | null> {
  try {
    // HEAD a leggyorsabb, de sok szerver 405-öt ad → fallback GET range:0-0
    const resp = await safeFetch(url, { method: "HEAD", signal: AbortSignal.timeout(5000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; G2A-SEO-Bot/2.0)" }});
    if (resp.status >= 400 && resp.status !== 405) return resp.status;
    if (resp.status === 405) {
      // Próbáljuk GET-tel, csak az 1 byte-ot kérjük
      const r2 = await safeFetch(url, { method: "GET", signal: AbortSignal.timeout(5000),
        headers: { "User-Agent": "Mozilla/5.0 (compatible; G2A-SEO-Bot/2.0)", range: "bytes=0-0" }});
      return r2.status;
    }
    return resp.status;
  } catch {
    return null;
  }
}

async function fetchAndParse(url: string): Promise<{ html: string; status: number | null; loadTime: number; pageSize: number }> {
  const t0 = Date.now();
  try {
    const resp = await safeFetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; G2A-SEO-Bot/2.0)" },
      signal: AbortSignal.timeout(15_000),
    });
    const html = await resp.text();
    return { html, status: resp.status, loadTime: Date.now() - t0, pageSize: Buffer.byteLength(html, "utf8") };
  } catch {
    return { html: "", status: null, loadTime: Date.now() - t0, pageSize: 0 };
  }
}

/** Ha a fő oldal nem auditálható, a felhasználónak szóló ok; különben null. */
export function mainPageProblem(status: number | null, html: string): string | null {
  if (status === null) return "Az oldal nem érhető el (a cím nem létezik, vagy nem válaszolt időben).";
  if (status >= 400) return `Az oldal hibát adott vissza (HTTP ${status}).`;
  if (!html.trim()) return "Az oldal üres választ adott.";
  return null;
}

/**
 * Kliensoldalon renderelt (SPA) „üres váz”: app-gyökér elem, alig szöveg és link a
 * nyers HTML-ben. Ilyenkor a szöveg-alapú ellenőrzések félrevezetően jók lennének.
 */
export function looksJsRendered(p: { hasAppRoot: boolean; wordCount: number; linkCount: number }): boolean {
  return p.hasAppRoot && p.wordCount < 150 && p.linkCount < 3;
}

/**
 * Csak http(s) cím, valódi (pontot tartalmazó) domainnel — kiszűri az elgépelt,
 * összeolvadt címeket (élő teszt: „https://g2amhttps://g2amarketing.huarketing.hu”
 * átment a z.url()-en). Felhasználónak szóló hibaüzenet, vagy null.
 */
export function auditUrlProblem(value: string): string | null {
  const bad = "Érvénytelen weboldal-cím. Példa: https://cegnev.hu";
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" && u.protocol !== "http:") return bad;
    if (!/\.[a-z]{2,}$/i.test(u.hostname)) return bad;
    if (/https?:/i.test(u.pathname)) return bad;
    return null;
  } catch {
    return bad;
  }
}

export const seoRouter = router({
  runAudit: appUserProcedure
    .input(z.object({ profileId: z.string(), url: z.string().trim().min(1).max(2048) }))
    .mutation(async ({ input, ctx }) => {
      // Security fix (audit IDOR): eddig nem volt ownership-check — bárki futtathatott
      // auditot más profil neve alatt (cross-tenant write + SSRF-driver). Most kötelező.
      await assertProfileOwnership(ctx.appUser.id, ctx.appUser.role, input.profileId, ctx.appUser.profileId);
      const urlProblem = auditUrlProblem(input.url);
      if (urlProblem) throw new TRPCError({ code: "BAD_REQUEST", message: urlProblem });
      // SEO audit-keret (pl. Starter: 3/hó) — eddig korlátlan volt (crawl + PageSpeed + 2 AI-hívás).
      const usage = await checkAiUsageLimit(ctx.appUser.id, ctx.appUser.subscriptionPlan ?? "free", ctx.appUser.role, false, "seo");
      if (!usage.allowed) throw aiLimitError(usage, "SEO audit");
      // ── 1. Fő oldal letöltése — ha nem érhető el, NEM pontozunk ──────────
      // Eddig egy elérhetetlen/elgépelt címre is „lefutott” az audit: az üres oldal
      // minden ellenőrzésen elbukott (pl. 25/100), ami félrevezető volt, és a
      // keretet is fogyasztotta. Most érthető hiba jön, nincs mentett audit.
      const main = await fetchAndParse(input.url);
      const unreachable = mainPageProblem(main.status, main.html);
      if (unreachable) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `${unreachable} Ellenőrizd a címet (pl. https://cegnev.hu), és próbáld újra.` });
      }

      const { nanoid } = await import("nanoid");
      const id = nanoid();
      const { getDb } = await import("../db");
      const { seoAudits } = await import("../../drizzle/schema");
      const db = await getDb();
      await db!.insert(seoAudits).values({ id, profileId: input.profileId, url: input.url, status: "running" });
      const html = main.html;
      const signals = extractSignals(html, input.url);
      const { hasHttps, origin, wordCount, internalLinks, externalLinks, totalImages, imagesWithoutAlt } = signals;
      const allLinks = signals.links;
      const { title, description, ogTitle, ogDescription, ogImage, canonical, robots } = signals.meta;
      const { langAttr, hasViewport, hasCharset, hasFavicon, hasStructuredData } = signals.technical;
      const { h1Texts, h2Texts, h3Count } = signals.headings;

      // ── 2. Sitemap + robots.txt párhuzamosan ──────────────────────────
      let hasSitemap = false, hasRobotsTxt = false;
      let sitemapStatus: number | null = null, robotsStatus: number | null = null;
      if (origin) {
        // AUDIT FIX: a sitemap/robots is a védett safeFetch-en át megy (SSRF-
        // konzisztencia — a fő oldal már azon ment, ezek eddig sima fetch-en).
        const [sm, rb] = await Promise.allSettled([
          safeFetch(`${origin}/sitemap.xml`, { signal: AbortSignal.timeout(5000), headers: { "User-Agent": "Mozilla/5.0 (compatible; G2A-SEO-Bot/2.0)" } }),
          safeFetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(5000), headers: { "User-Agent": "Mozilla/5.0 (compatible; G2A-SEO-Bot/2.0)" } }),
        ]);
        hasSitemap = sm.status === "fulfilled" && sm.value.ok;
        hasRobotsTxt = rb.status === "fulfilled" && rb.value.ok;
        sitemapStatus = sm.status === "fulfilled" ? sm.value.status : null;
        robotsStatus = rb.status === "fulfilled" ? rb.value.status : null;
      }

      // ── 3. PageSpeed Insights párhuzamosan (mobile + desktop) ─────────
      const [pageSpeedMobile, pageSpeedDesktop] = await Promise.all([
        fetchPageSpeed(input.url, "mobile"),
        fetchPageSpeed(input.url, "desktop"),
      ]);

      // ── 4. Mini-crawl: a homepage + max 4 belső link ──────────────────
      // Csak az első 4 EGYEDI internal linket vesszük (kivéve a homepage-et).
      const uniqueInternals = Array.from(new Set(
        allLinks.filter(l => l.isInternal).map(l => l.absolute)
      )).filter(u => u !== input.url).slice(0, 4);

      const crawlResults: CrawledPage[] = await Promise.all(uniqueInternals.map(async (u) => {
        try {
          const page = await fetchAndParse(u);
          const $$ = page.html ? cheerio.load(page.html) : cheerio.load("");
          const pageTitle = $$("title").first().text().trim() || null;
          const pageWords = $$("body").text().replace(/\s+/g, " ").trim().split(" ").filter(Boolean).length;
          return { url: u, status: page.status, title: pageTitle, wordCount: pageWords };
        } catch (e: any) {
          return { url: u, status: null, title: null, wordCount: 0, error: e?.message };
        }
      }));

      // ── 5. Broken link check: első 10 external + 5 internal ────────────
      const linksToCheck: Array<{ url: string; type: "internal" | "external"; source: string }> = [];
      const externalsUnique = Array.from(new Set(allLinks.filter(l => !l.isInternal).map(l => l.absolute))).slice(0, 10);
      const internalsUnique = Array.from(new Set(allLinks.filter(l => l.isInternal).map(l => l.absolute))).slice(0, 5);
      externalsUnique.forEach(u => linksToCheck.push({ url: u, type: "external", source: input.url }));
      internalsUnique.forEach(u => linksToCheck.push({ url: u, type: "internal", source: input.url }));

      const linkStatuses = await Promise.all(linksToCheck.map(async (l) => ({ ...l, status: await checkLink(l.url) })));
      const brokenLinks: BrokenLink[] = linkStatuses.filter(l => l.status === null || l.status >= 400);

      // ── 6. Issues lista ─────────────────────────────────────────────────
      const issues: Array<{ severity: "critical" | "warning" | "info"; category: string; title: string; description: string; recommendation: string }> = [];
      if (!title) issues.push({ severity: "critical", category: "Meta", title: "Hiányzó title tag", description: "Az oldal nem rendelkezik title taggel.", recommendation: "Adj hozzá egy 50-60 karakter hosszú, kulcsszavakat tartalmazó title taget." });
      else if (title.length < 30) issues.push({ severity: "warning", category: "Meta", title: "Rövid title tag", description: `A title csak ${title.length} karakter.`, recommendation: "Bővítsd 50-60 karakterre, és helyezd el a fő kulcsszót az elején." });
      else if (title.length > 60) issues.push({ severity: "warning", category: "Meta", title: "Hosszú title tag", description: `A title ${title.length} karakter – a keresők csonkíthatják.`, recommendation: "Rövidítsd 60 karakterre." });
      if (!description) issues.push({ severity: "critical", category: "Meta", title: "Hiányzó meta description", description: "Nincs meta description.", recommendation: "Írj 150-160 karakteres, cselekvésre ösztönző meta descriptiont." });
      else if (description.length > 160) issues.push({ severity: "warning", category: "Meta", title: "Hosszú meta description", description: `A description ${description.length} karakter.`, recommendation: "Rövidítsd 160 karakterre." });
      if (h1Texts.length === 0) issues.push({ severity: "critical", category: "Tartalom", title: "Hiányzó H1 fejléc", description: "Az oldalon nincs H1 fejléc.", recommendation: "Adj hozzá pontosan egy H1 fejlécet, amely tartalmazza a fő kulcsszót." });
      else if (h1Texts.length > 1) issues.push({ severity: "warning", category: "Tartalom", title: "Több H1 fejléc", description: `Az oldalon ${h1Texts.length} H1 fejléc van.`, recommendation: "Csak egy H1 fejléc legyen oldalanként." });
      if (!hasHttps) issues.push({ severity: "critical", category: "Technikai", title: "HTTPS hiányzik", description: "Az oldal nem HTTPS-en fut.", recommendation: "Telepíts SSL tanúsítványt és irányítsd át a HTTP forgalmat HTTPS-re." });
      if (!hasSitemap) issues.push({ severity: "warning", category: "Technikai", title: "Hiányzó sitemap.xml", description: "Nem található sitemap.xml.", recommendation: "Hozz létre és tedd közzé a sitemap.xml fájlt, majd add hozzá a Google Search Console-hoz." });
      if (!hasRobotsTxt) issues.push({ severity: "warning", category: "Technikai", title: "Hiányzó robots.txt", description: "Nem található robots.txt.", recommendation: "Hozz létre robots.txt fájlt a crawlerek irányításához." });
      if (!hasViewport) issues.push({ severity: "critical", category: "Mobilbarát", title: "Hiányzó viewport meta tag", description: "Nincs viewport meta tag – az oldal nem mobilbarát.", recommendation: "Add hozzá: <meta name='viewport' content='width=device-width, initial-scale=1'>" });
      if (!hasStructuredData) issues.push({ severity: "info", category: "Strukturált adat", title: "Nincs strukturált adat (JSON-LD)", description: "Az oldal nem tartalmaz schema.org jelölést.", recommendation: "Adj hozzá Organization, WebSite vagy LocalBusiness JSON-LD strukturált adatot." });
      if (imagesWithoutAlt > 0) issues.push({ severity: "warning", category: "Akadálymentesség", title: `${imagesWithoutAlt} kép alt szöveg nélkül`, description: `${totalImages} képből ${imagesWithoutAlt} nem tartalmaz alt attribútumot.`, recommendation: "Minden képhez adj leíró alt szöveget a keresőoptimalizálás és akadálymentesség érdekében." });
      if (!canonical) issues.push({ severity: "info", category: "Meta", title: "Hiányzó canonical URL", description: "Nincs canonical link tag.", recommendation: "Add hozzá a canonical URL-t a duplikált tartalom elkerülése érdekében." });
      if (!langAttr) issues.push({ severity: "info", category: "Technikai", title: "Hiányzó lang attribútum", description: "A HTML tag nem tartalmaz lang attribútumot.", recommendation: "Add hozzá a lang attribútumot, pl. lang='hu'." });
      const jsRendered = looksJsRendered({ hasAppRoot: signals.technical.hasAppRoot, wordCount, linkCount: allLinks.length });
      if (jsRendered) {
        issues.push({ severity: "critical", category: "Indexelhetőség", title: "A tartalom csak JavaScripttel jelenik meg",
          description: `A szerver szinte üres oldalt küld (~${wordCount} szó, ${allLinks.length} link); a szöveg és a menü csak a böngészőben, JavaScripttel töltődik be. A Google késleltetve indexeli, sok más robot (Bing, közösségi előnézetek, AI-keresők) egyáltalán nem látja.`,
          recommendation: "Kérd a weboldal fejlesztőjét szerveroldali renderelésre (SSR) vagy előrenderelésre (pl. Next.js, Astro, prerender), hogy a HTML-ben benne legyen a tartalom." });
      } else if (wordCount < 300) {
        issues.push({ severity: "warning", category: "Tartalom", title: "Kevés szöveges tartalom", description: `Az oldal csak ~${wordCount} szót tartalmaz.`, recommendation: "Bővítsd a tartalmat legalább 500 szóra a jobb rangsorolás érdekében." });
      }

      // PageSpeed-alapú issue-k
      if (pageSpeedMobile.performanceScore !== null && pageSpeedMobile.performanceScore < 50) {
        issues.push({ severity: "critical", category: "Sebesség (mobil)", title: `Lassú mobil betöltés (${pageSpeedMobile.performanceScore}/100)`,
          description: `A Google PageSpeed Insights mobil pontszáma alacsony. ${pageSpeedMobile.lcp ? `LCP: ${Math.round(pageSpeedMobile.lcp)}ms.` : ""}`,
          recommendation: "Optimalizáld a képeket (WebP/AVIF), minimalizáld a JS/CSS-t, használj CDN-t. A 2.5s alatti LCP a cél." });
      } else if (pageSpeedMobile.performanceScore !== null && pageSpeedMobile.performanceScore < 75) {
        issues.push({ severity: "warning", category: "Sebesség (mobil)", title: `Közepes mobil betöltés (${pageSpeedMobile.performanceScore}/100)`,
          description: "A mobil oldalsebesség javításra szorul.", recommendation: "Pontosabb javaslatok a PageSpeed Insights jelentésében." });
      }
      if (pageSpeedMobile.cls !== null && pageSpeedMobile.cls > 0.25) {
        issues.push({ severity: "warning", category: "Sebesség (mobil)", title: `Magas Layout Shift (CLS: ${pageSpeedMobile.cls.toFixed(3)})`,
          description: "Az oldal sokat ugrál betöltéskor.", recommendation: "Adj méreteket a képeknek/iframe-eknek, fix helyet a reklámoknak. A CLS < 0.1 a cél." });
      }
      if (pageSpeedMobile.error && pageSpeedDesktop.error) {
        // Pl. 429: kulcs nélkül a Google közös kerete szinte mindig elfogy (PAGESPEED_API_KEY).
        console.warn(`[SEO] PageSpeed nem elérhető: ${pageSpeedMobile.error}`);
        issues.push({ severity: "info", category: "Sebesség", title: "A sebességmérés most nem futott le",
          description: "A Google PageSpeed szolgáltatása ebben a futásban nem adott eredményt, ezért a pontszám a sebességet nem tartalmazza.",
          recommendation: "Futtasd újra később, vagy mérd meg közvetlenül: pagespeed.web.dev" });
      }

      // Broken links
      brokenLinks.forEach(bl => {
        issues.push({ severity: "warning", category: "Linkek", title: `Hibás ${bl.type === "internal" ? "belső" : "külső"} link`,
          description: `${bl.url} (${bl.status ?? "elérhetetlen"})`, recommendation: "Javítsd vagy távolítsd el a hibás linket." });
      });

      // ── 7. Pontszám: a PageSpeed-tel kombinálva ─────────────────────────
      const criticalCount = issues.filter(i => i.severity === "critical").length;
      const warningCount = issues.filter(i => i.severity === "warning").length;
      let baseScore = Math.max(0, Math.min(100, 100 - criticalCount * 15 - warningCount * 5));
      // Ha van PageSpeed adat, súlyozzuk: 60% on-page audit + 40% mobil performance
      let score = baseScore;
      if (pageSpeedMobile.performanceScore !== null) {
        score = Math.round(baseScore * 0.6 + pageSpeedMobile.performanceScore * 0.4);
      }

      // ── 7b. Marketing-audit: öt terület, szabályalapú pontozás ─────────
      // A `score` oszlop marad a SEO-pontszám; az öt terület a `report.marketing`-be kerül.
      // Hiba esetén a SEO-audit akkor is elkészül, csak marketing-rész nélkül.
      let marketing: MarketingScore | null = null;
      try {
        marketing = scoreMarketingAudit(signals, {
          // Csak a 2xx (van) és a 404/410 (nincs) mért adat; hálózati hiba, 403, 429, 5xx: nem von le.
          hasSitemap: probeOutcome(sitemapStatus),
          hasRobotsTxt: probeOutcome(robotsStatus),
          pageSpeedMobile: pageSpeedMobile.error ? null : { performanceScore: pageSpeedMobile.performanceScore, cls: pageSpeedMobile.cls },
          brokenLinkCount: linksToCheck.length > 0 ? linkStatuses.filter(l => isDefinitelyBroken(l.status)).length : null,
          jsRendered,
        });
      } catch (e) {
        console.warn("[SEO] Marketing-pontozás hiba:", e);
      }

      // ── 7c. Marketing-audit AI-javaslatok (7/7): egy strukturált hívás időkorláttal,
      // a régi SEO-elemzéssel párhuzamosan. Csak a bizonyítékokat kapja, a pontszámot nem írja felül.
      const marketingAiPromise = marketing ? generateAiSuggestions(marketing, input.url) : Promise.resolve(null);

      // ── 8. AI insight + recommendation ──────────────────────────────────
      const auditSummary = [
        `URL: ${input.url}`,
        `Title: ${title ?? "N/A"} (${title?.length ?? 0} karakter)`,
        `Description: ${description ?? "N/A"} (${description?.length ?? 0} karakter)`,
        `H1: ${h1Texts[0] ?? "N/A"}`,
        `Wordcount: ${wordCount}`,
        `HTTPS: ${hasHttps}`,
        `Sitemap.xml: ${hasSitemap}, Robots.txt: ${hasRobotsTxt}`,
        `Strukturált adat: ${hasStructuredData}`,
        pageSpeedMobile.error && pageSpeedDesktop.error
          ? "PageSpeed: a Google sebességmérése ebben a futásban NEM volt elérhető (nincs adat — ne következtess belőle az oldal sebességére)"
          : `PageSpeed mobil: ${pageSpeedMobile.performanceScore ?? "N/A"}/100, LCP ${pageSpeedMobile.lcp ? Math.round(pageSpeedMobile.lcp) + "ms" : "N/A"}, CLS ${pageSpeedMobile.cls?.toFixed(3) ?? "N/A"}`,
        ...(pageSpeedMobile.error && pageSpeedDesktop.error ? [] : [`PageSpeed desktop: ${pageSpeedDesktop.performanceScore ?? "N/A"}/100, LCP ${pageSpeedDesktop.lcp ? Math.round(pageSpeedDesktop.lcp) + "ms" : "N/A"}`]),
        ...(jsRendered ? ["FONTOS: a nyers HTML szinte üres, a tartalom JavaScripttel (kliensoldalon) töltődik be — a szöveg-alapú mérések ezért nem a valós tartalmat tükrözik."] : []),
        `Belső linkek: ${internalLinks}, külső: ${externalLinks}, hibás linkek: ${brokenLinks.length}`,
        `Lekért aloldalak: ${crawlResults.length} (átlag szószám: ${crawlResults.length ? Math.round(crawlResults.reduce((s, p) => s + p.wordCount, 0) / crawlResults.length) : 0})`,
        `Problémák: ${issues.map(i => `[${i.severity}] ${i.title}`).join("; ")}`,
        `Score: ${score}/100`,
      ].join("\n");

      let aiInsights = "";
      let aiRecommendations = "";
      try {
        const aiResp = await invokeLLM({ messages: [
          { role: "system" as const, content: "Te egy SEO szakértő vagy. Elemezd a weboldal SEO audit eredményeit és adj részletes, szakmai értékelést magyarul. A PageSpeed adatokra (LCP, CLS, mobil score) külön térj ki, mert ezek a Google rangsorolásra is hatnak. Légy konkrét és cselekvésre ösztönző." },
          { role: "user" as const, content: `Elemezd ezt a SEO auditot és adj átfogó értékelést:\n\n${auditSummary}\n\nÍrj 3-4 bekezdéses elemzést a weboldal SEO állapotáról, erősségeiről és gyengeségeiről. Külön térj ki a mobil sebességre.` },
        ] });
        const rawInsights = aiResp.choices?.[0]?.message?.content;
        aiInsights = typeof rawInsights === "string" ? rawInsights : "";
        const aiRecResp = await invokeLLM({ messages: [
          { role: "system" as const, content: "Te egy SEO szakértő vagy. Adj konkrét, prioritizált cselekvési tervet a weboldal SEO javításához magyarul. Számozd a lépéseket fontossági sorrendben." },
          { role: "user" as const, content: `Az alábbi SEO audit alapján adj 5-7 konkrét, megvalósítható javaslatot prioritási sorrendben:\n\n${auditSummary}` },
        ] });
        const rawRec = aiRecResp.choices?.[0]?.message?.content;
        aiRecommendations = typeof rawRec === "string" ? rawRec : "";
      } catch { /* AI failure is non-fatal */ }
      const marketingAi = await marketingAiPromise;
      // Csak akkor fogy a keret, ha az AI-elemzés is elkészült.
      if (aiInsights || aiRecommendations || (marketingAi?.suggestions.length ?? 0) > 0) {
        await recordAiUsage(ctx.appUser.id, "seo", ctx.appUser.role);
      }

      const report = {
        meta: { title, titleLength: title?.length ?? 0, description, descriptionLength: description?.length ?? 0, canonical, robots, ogTitle, ogDescription, ogImage },
        headings: { h1Count: h1Texts.length, h1Texts, h2Count: h2Texts.length, h2Texts, h3Count },
        performance: { loadTime: main.loadTime, pageSize: main.pageSize, hasHttps, hasSitemap, hasRobotsTxt },
        pageSpeed: { mobile: pageSpeedMobile, desktop: pageSpeedDesktop },
        content: { wordCount, internalLinks, externalLinks, imagesWithoutAlt, totalImages },
        technical: { hasStructuredData, hasViewport, hasCharset, hasFavicon, langAttribute: langAttr },
        crawledPages: crawlResults,
        brokenLinks,
        issues,
        aiInsights,
        aiRecommendations,
        marketing,
        // `null`: az AI-javaslat nem készült el (hiba, időtúllépés), a riport enélkül teljes.
        marketingAi: marketingAi ? { suggestions: marketingAi.suggestions } : null,
      };

      const { eq: eqSeo } = await import("drizzle-orm");
      await db!.update(seoAudits).set({ status: "done", score, report }).where(eqSeo(seoAudits.id, id));
      return { id, score, report };
    }),

  getAudits: appUserProcedure
    .input(z.object({ profileId: z.string() }))
    .query(async ({ input, ctx }) => {
      // Security fix (audit IDOR): eddig bárki lekérhette más profil SEO auditjait.
      await assertProfileOwnership(ctx.appUser.id, ctx.appUser.role, input.profileId, ctx.appUser.profileId);
      const { getDb: getDb2 } = await import("../db");
      const { seoAudits } = await import("../../drizzle/schema");
      const { eq: eqSeo2, desc: descSeo } = await import("drizzle-orm");
      const db2 = await getDb2();
      const rows = await db2!.select().from(seoAudits).where(eqSeo2(seoAudits.profileId, input.profileId)).orderBy(descSeo(seoAudits.createdAt)).limit(10);
      return rows;
    }),

  // ─── Marketing-audit PDF (6/7) ─────────────────────────────────────────
  // A mentett pontozásból (report.marketing) készül, nincs új mérés és AI.
  exportAuditPdf: appUserProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const audit = await getSeoAuditById(input.id);
      if (!audit) throw new TRPCError({ code: "NOT_FOUND", message: "Az audit nem található" });
      await assertProfileOwnership(ctx.appUser.id, ctx.appUser.role, audit.profileId, ctx.appUser.profileId);
      const marketing = readMarketingScore(audit.report);
      if (!marketing) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Ehhez az audithoz nincs marketing-pontszám. Futtasd újra az auditot, utána letöltheted a PDF-et." });
      }
      const profile = await getProfileById(audit.profileId);
      const clientName = profile?.name?.trim() || audit.url;
      let buffer: Buffer;
      try {
        const aiSuggestions = readAiSuggestions(audit.report, marketing);
        buffer = await buildAuditPdf({ clientName, url: audit.url, createdAt: audit.createdAt, marketing, aiSuggestions });
      } catch (err) {
        console.error(`[seo.exportAuditPdf] PDF-készítés sikertelen (audit: ${input.id}):`, err);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Most nem sikerült elkészíteni a PDF-et. Próbáld újra később." });
      }
      return { fileName: auditPdfFileName(clientName, audit.createdAt), mimeType: PDF_MIME_TYPE, base64: buffer.toString("base64") };
    }),

  deleteAudit: appUserProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const { getDb: getDb3 } = await import("../db");
      const { seoAudits } = await import("../../drizzle/schema");
      const { eq: eqSeo3 } = await import("drizzle-orm");
      const db3 = await getDb3();
      // Security fix (audit IDOR): eddig SEMMILYEN scoping — bárki törölhette
      // más tenant auditját id alapján. Most: előbb lekérjük, ownership-check,
      // és a törlést a profileId-re is szűkítjük.
      const existing = await db3!.select().from(seoAudits).where(eqSeo3(seoAudits.id, input.id)).limit(1);
      const audit = existing[0];
      if (!audit) throw new TRPCError({ code: "NOT_FOUND", message: "Az audit nem található" });
      await assertProfileOwnership(ctx.appUser.id, ctx.appUser.role, audit.profileId, ctx.appUser.profileId);
      await db3!.delete(seoAudits).where(eqSeo3(seoAudits.id, input.id));
      return { ok: true };
    }),
});
