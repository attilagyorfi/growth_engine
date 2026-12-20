/**
 * Marketing-audit – az AI-javaslatok ellenőrzése és kiolvasása (7/7).
 *
 * Tiszta függvények, AI-hívás nélkül: a szerver (a modell válaszának
 * ellenőrzése) és a felület (a mentett javaslatok kiolvasása) is ezeket
 * használja. Az AI-hívás a `aiSuggestions.ts`-ben van.
 */
import type { AreaId, MarketingScore } from "./score";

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
const MAX_TITLE = 90;
const MAX_TEXT = 600;

/** Számok (pl. 30, 0,25, 2026), webcímek és e-mail-címek egy szövegben. */
function claims(text: string): string[] {
  const numbers = text.match(/\d+(?:[.,]\d+)*/g) ?? [];
  const urls = text.match(/(?:https?:\/\/|www\.)[^\s,;)]+/gi) ?? [];
  const emails = text.match(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi) ?? [];
  return [...numbers, ...urls, ...emails];
}

/** A címkék (`<title>`, `og:image`) és a mértékegység-jelölések (`H1`, `H2`) nem állítások. */
function stripMarkup(text: string): string {
  return text.replace(/<[^>]{1,20}>/g, " ").replace(/\bH[1-6]\b/gi, " ");
}

/**
 * A modell válaszának ellenőrzése. Csak az a javaslat marad meg, amely
 * - létező, mért bizonyítékra hivatkozik, és arra még nem jött javaslat;
 * - címe és szövege nem üres, és nem túl hosszú;
 * - minden számot, webcímet és e-mail-címet a hivatkozott bizonyítékból vesz.
 */
export function validateSuggestions(raw: unknown, marketing: MarketingScore): AiSuggestionResult {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { suggestions?: unknown }).suggestions)
    ? ((raw as { suggestions: unknown[] }).suggestions)
    : [];
  const evidenceById = new Map<string, string>();
  for (const a of marketing.areas) {
    if (!a.measured) continue;
    for (const f of a.findings) evidenceById.set(f.id, `${f.title} ${f.evidence}`);
  }
  const used = new Set<string>();
  const suggestions: AiSuggestion[] = [];
  let rejected = 0;
  for (const item of items) {
    const s = item as Partial<AiSuggestion> | null;
    const findingId = typeof s?.findingId === "string" ? s.findingId.trim() : "";
    const title = typeof s?.title === "string" ? s.title.trim() : "";
    const text = typeof s?.text === "string" ? s.text.trim() : "";
    const evidence = evidenceById.get(findingId);
    const ok =
      evidence !== undefined &&
      !used.has(findingId) &&
      title.length > 0 && title.length <= MAX_TITLE &&
      text.length > 0 && text.length <= MAX_TEXT &&
      suggestions.length < MAX_SUGGESTIONS &&
      claims(stripMarkup(`${title} ${text}`)).every(c => evidence.includes(c));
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
