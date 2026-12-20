/**
 * Marketing-audit – az AI-javaslatok ellenőrzése és kiolvasása (7/7).
 *
 * Tiszta függvények, AI-hívás nélkül: a szerver (a modell válaszának
 * ellenőrzése) és a felület (a mentett javaslatok kiolvasása) is ezeket
 * használja. Az AI-hívás a `aiSuggestions.ts`-ben van.
 */
import type { AreaId, MarketingScore } from "./score";
import { topFixes } from "./report";

export type AiSuggestion = {
  /** A bizonyíték azonosítója (`Finding.id`), amire a javaslat épül. */
  findingId: string;
  title: string;
  text: string;
};

export type AiSuggestionResult = {
  suggestions: AiSuggestion[];
  /** Hány javaslatot dobtunk el az ellenőrzésen (ismeretlen bizonyíték, kitalált adat, ismétlés). */
  rejected: number;
};

export const MAX_SUGGESTIONS = 5;
/** Ennyi bizonyítékot kap legfeljebb a modell, a legtöbb pontot levonókat. */
export const MAX_FINDINGS_IN_PROMPT = 12;
/** A modellnek küldött bizonyíték legfeljebb ilyen hosszú (az idegen oldal szövege benne lehet). */
export const MAX_EVIDENCE_IN_PROMPT = 300;

export type PromptFinding = { id: string; area: string; title: string; evidence: string };

/** A modellnek adott bizonyítékok: csak a mért területekről, fontossági sorrendben, levágva. */
export function promptFindings(marketing: MarketingScore): PromptFinding[] {
  return topFixes(marketing, MAX_FINDINGS_IN_PROMPT).map(f => ({
    id: f.findingId,
    area: f.areaLabel,
    title: f.title,
    evidence: f.evidence.length > MAX_EVIDENCE_IN_PROMPT ? `${f.evidence.slice(0, MAX_EVIDENCE_IN_PROMPT)}…` : f.evidence,
  }));
}
const MAX_TITLE = 90;
const MAX_TEXT = 600;

/**
 * Ellenőrizendő állítások egy szövegben: számok (pl. 30, 0,25), webcímek,
 * domainek (pl. versenytars.hu, sitemap.xml) és e-mail-címek.
 */
function claims(text: string): string[] {
  const emails = text.match(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi) ?? [];
  const rest = text.replace(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi, " ");
  const urls = rest.match(/(?:https?:\/\/|www\.)[^\s,;)]+/gi) ?? [];
  const domains = rest.replace(/(?:https?:\/\/|www\.)[^\s,;)]+/gi, " ").match(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b/gi) ?? [];
  const numbers = text.match(/\d+(?:[.,]\d+)*/g) ?? [];
  return [...emails, ...urls, ...domains, ...numbers].map(c => c.toLowerCase());
}

/**
 * A bizonyíték saját (nem az oldalról idézett) része. Az idegen oldal szövege
 * „…” idézőjelek között vagy kettőspont után (mezőnevek) áll, ebből a modell
 * nem vehet át számot, webcímet vagy e-mail-címet: ez lehet promptinjekció.
 */
export function ownEvidenceText(evidence: string): string {
  return evidence.replace(/„[\s\S]*”/g, " ").replace(/: [\s\S]*$/, ".");
}

/** A címkék (`<title>`, `og:image`) és a mértékegység-jelölések (`H1`, `H2`) nem állítások. */
function stripMarkup(text: string): string {
  return text.replace(/<[^>]{1,20}>/g, " ").replace(/\bH[1-6]\b/gi, " ");
}

/**
 * A modell válaszának ellenőrzése. Csak az a javaslat marad meg, amely
 * - a modellnek elküldött, mért bizonyítékra hivatkozik, és arra még nem jött javaslat;
 * - címe és szövege nem üres, és nem túl hosszú;
 * - minden számot, webcímet, domaint és e-mail-címet a hivatkozott bizonyíték
 *   saját (nem az oldalról idézett) szövegéből vesz.
 * A betűvel írt számot, a cégnevet és az eredményígéretet ez nem fogja meg;
 * ezeket a rendszerprompt tiltja.
 */
export function validateSuggestions(raw: unknown, marketing: MarketingScore): AiSuggestionResult {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { suggestions?: unknown }).suggestions)
    ? ((raw as { suggestions: unknown[] }).suggestions)
    : [];
  // Csak a modellnek ténylegesen elküldött bizonyítékokra lehet hivatkozni.
  const allowedClaims = new Map<string, Set<string>>();
  const sent = new Set(promptFindings(marketing).map(f => f.id));
  for (const a of marketing.areas) {
    if (!a.measured) continue;
    for (const f of a.findings) {
      if (sent.has(f.id)) allowedClaims.set(f.id, new Set(claims(stripMarkup(`${f.title} ${ownEvidenceText(f.evidence)}`))));
    }
  }
  const used = new Set<string>();
  const suggestions: AiSuggestion[] = [];
  let rejected = 0;
  for (const item of items) {
    const s = item as Partial<AiSuggestion> | null;
    const findingId = typeof s?.findingId === "string" ? s.findingId.trim() : "";
    const title = typeof s?.title === "string" ? s.title.trim() : "";
    const text = typeof s?.text === "string" ? s.text.trim() : "";
    const allowed = allowedClaims.get(findingId);
    const ok =
      allowed !== undefined &&
      !used.has(findingId) &&
      title.length > 0 && title.length <= MAX_TITLE &&
      text.length > 0 && text.length <= MAX_TEXT &&
      suggestions.length < MAX_SUGGESTIONS &&
      claims(stripMarkup(`${title} ${text}`)).every(c => allowed.has(c));
    if (!ok) { rejected++; continue; }
    used.add(findingId);
    suggestions.push({ findingId, title, text });
  }
  return { suggestions, rejected };
}

/**
 * A mentett audit AI-javaslatainak kiolvasása (`report.marketingAi`).
 * Újra ellenőriz: csak a mentett pontozás létező bizonyítékaira hivatkozó javaslat marad.
 */
export function readAiSuggestions(report: unknown, marketing: MarketingScore | null): AiSuggestion[] | null {
  if (!marketing || !report || typeof report !== "object") return null;
  const ai = (report as Record<string, unknown>).marketingAi;
  if (!ai || typeof ai !== "object") return null;
  return validateSuggestions(ai, marketing).suggestions;
}

/** A felület és a PDF számára: melyik területhez és bizonyítékhoz tartozik a javaslat. */
export function suggestionFinding(marketing: MarketingScore, findingId: string): { areaId: AreaId; areaLabel: string; title: string } | null {
  for (const a of marketing.areas) {
    const f = a.findings.find(x => x.id === findingId);
    if (f) return { areaId: a.id, areaLabel: a.label, title: f.title };
  }
  return null;
}
