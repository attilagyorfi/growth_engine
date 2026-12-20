/**
 * Marketing-audit – AI-javaslatok Claude-dal (7/7).
 *
 * Egy strukturált (JSON) hívás, időkorláttal. A modell csak a szabályalapú
 * pontozás bizonyítékait kapja (`Finding`), és minden javaslatnak egy
 * bizonyíték-azonosítóra kell hivatkoznia. A pontszámot nem látja és nem írja
 * felül. A választ szigorúan ellenőrizzük: ami ismeretlen bizonyítékra
 * hivatkozik, vagy olyan számot, webcímet, e-mail-címet állít, ami a
 * bizonyítékban nincs benne, kimarad. Így a riportba nem kerülhet kitalált állítás.
 */
import { invokeLLM, type InvokeParams, type InvokeResult } from "../_core/llm";
import type { MarketingScore } from "./score";
import { topFixes } from "./report";
import { MAX_SUGGESTIONS, validateSuggestions, type AiSuggestionResult } from "./suggestions";

export { MAX_SUGGESTIONS, validateSuggestions, type AiSuggestionResult };

/** Ennyi bizonyítékot kap legfeljebb a modell, a legtöbb pontot levonókat. */
const MAX_FINDINGS_IN_PROMPT = 12;
export const AI_TIMEOUT_MS = 30_000;

type PromptFinding = { id: string; area: string; title: string; evidence: string };

/** A modellnek adott bizonyítékok: csak a mért területekről, a fontossági sorrendben. */
export function promptFindings(marketing: MarketingScore): PromptFinding[] {
  return topFixes(marketing, MAX_FINDINGS_IN_PROMPT).map(f => ({ id: f.findingId, area: f.areaLabel, title: f.title, evidence: f.evidence }));
}

export const SYSTEM_PROMPT = [
  "Marketing-tanácsadó vagy egy magyar ügynökségnél. Egy weboldal auditjának hibáiból írsz javítási javaslatokat az ügyfélnek.",
  "Szabályok:",
  "- Csak a megadott bizonyítékokra építs. Minden javaslat pontosan egy bizonyíték azonosítójára hivatkozzon (findingId), és csak arról szóljon.",
  "- Ne állíts semmit az oldalról, ami nincs benne a bizonyítékban. Ne írj számot, százalékot, árat, webcímet, e-mail-címet vagy cégnevet, ha nincs a hivatkozott bizonyíték szövegében.",
  "- Ne ígérj eredményt (pl. több látogató, jobb helyezés), ne becsülj és ne pontozz. A pontszámról ne írj.",
  "- Tegeződj, rövid mondatokban, hétköznapi szavakkal. A cím legyen rövid felszólítás (pl. „Tegyél gombot az oldal tetejére”). A szöveg 1–3 mondat: mit csináljon, és miért.",
  `- Legfeljebb ${MAX_SUGGESTIONS} javaslatot adj, a legfontosabbakat, a megadott sorrendben haladva. Egy bizonyítékra csak egy javaslat jusson.`,
].join("\n");

export const SUGGESTION_RESPONSE_FORMAT = {
  type: "json_schema" as const,
  json_schema: {
    name: "marketing_audit_suggestions",
    strict: true,
    schema: {
      type: "object",
      properties: {
        suggestions: {
          type: "array",
          items: {
            type: "object",
            properties: { findingId: { type: "string" }, title: { type: "string" }, text: { type: "string" } },
            required: ["findingId", "title", "text"],
            additionalProperties: false,
          },
        },
      },
      required: ["suggestions"],
      additionalProperties: false,
    },
  },
};

export function buildSuggestionMessages(marketing: MarketingScore, url: string): InvokeParams["messages"] {
  const findings = promptFindings(marketing);
  return [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "user",
      content: `Vizsgált oldal: ${url}\n\nBizonyítékok (JSON, fontossági sorrendben):\n${JSON.stringify(findings, null, 2)}\n\nAdd vissza a javaslatokat a megadott JSON-formában.`,
    },
  ];
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`AI-időtúllépés (${ms} ms)`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * AI-javaslatok egy audithoz. Hibátlan oldalnál nem hív AI-t (üres lista).
 * Hiba vagy időtúllépés esetén `null`: a riport ilyenkor AI-javaslatok nélkül készül.
 */
export async function generateAiSuggestions(
  marketing: MarketingScore,
  url: string,
  options: { invoke?: (p: InvokeParams) => Promise<InvokeResult>; timeoutMs?: number } = {},
): Promise<AiSuggestionResult | null> {
  if (promptFindings(marketing).length === 0) return { suggestions: [], rejected: 0 };
  const invoke = options.invoke ?? invokeLLM;
  try {
    const res = await withTimeout(
      invoke({ messages: buildSuggestionMessages(marketing, url), response_format: SUGGESTION_RESPONSE_FORMAT, maxTokens: 2000 }),
      options.timeoutMs ?? AI_TIMEOUT_MS,
    );
    const content = res.choices?.[0]?.message?.content;
    const parsed = typeof content === "string" ? JSON.parse(content) : null;
    const result = validateSuggestions(parsed, marketing);
    if (result.rejected > 0) console.warn(`[marketingAudit] ${result.rejected} AI-javaslat kimaradt az ellenőrzésen.`);
    return result;
  } catch (err) {
    console.warn("[marketingAudit] AI-javaslatok nem készültek:", err instanceof Error ? err.message : err);
    return null;
  }
}
