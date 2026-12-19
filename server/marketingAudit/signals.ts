/**
 * Marketing-audit – jelek kinyerése a letöltött HTML-ből.
 *
 * Tiszta függvény: nincs hálózat, nincs adatbázis. Ugyanarra a HTML-re és
 * címre mindig ugyanazt adja. A `runAudit` ezt hívja, a mintaoldal-tesztek
 * (`server/marketingAudit/fixtures/`) pedig hálózat nélkül ezt ellenőrzik.
 *
 * A mai SEO-audit kinyerése, változatlan viselkedéssel. Az új jelek (CTA-k,
 * űrlapok, elérhetőség, bizalom, jogi oldalak) a 3/7-es lépésben kerülnek ide.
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
};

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
  };
}
