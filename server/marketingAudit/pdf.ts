/**
 * Marketing-audit – G2A-arculatú PDF-export (6/7).
 *
 * A mentett audit pontozásából (`report.marketing`) a havi riport közös
 * tartalmi modelljét (`ReportContent`) állítja össze, és a meglévő PDF-motor
 * (`server/reports/pdf.ts` → `renderContentPdf`) rajzolja ki: ugyanaz a betű,
 * tördelés, fejléc és oldalszám. Az arculat: G2A-logó („from Great to Awesome”) az első oldalon, G2A-kék
 * címek. Nincs hálózat, adatbázis és AI: ugyanarra az auditra ugyanaz a PDF-tartalom.
 */
import { rgb } from "pdf-lib";
import { formatHuDate, slugify, type ReportBlock, type ReportContent, type ReportSection } from "../reports/content";
import { renderContentPdf, type ReportPdfLayout } from "../reports/pdf";
import { G2A_LOGO_PNG_BASE64 } from "./brandLogo";
import { topFixes } from "./report";
import { STATUS_LABELS, type AreaResult, type MarketingScore } from "./score";
import { suggestionFinding, type AiSuggestion } from "./suggestions";

export const AUDIT_PDF_TITLE = "Marketing-audit";
/** A G2A-jel kékje (#2150CB, client/public/brand/mark-blue.png). */
export const G2A_BLUE = rgb(0x21 / 255, 0x50 / 255, 0xcb / 255);
export const AI_SECTION_TITLE = "Javaslatok";
export const AI_SECTION_NOTE =
  "Ezeket a javaslatokat AI írta a fenti hibák alapján. Mindegyik egy talált hibára épül, a pontszámot nem befolyásolják.";
export const AREA_TABLE_HEADER: [string, string] = ["Terület", "Eredmény"];
export const NO_FIXES_TEXT = "Nincs javítanivaló. Minden mért területen rendben van az oldal.";
export const NOT_MEASURED_TEXT =
  "Az oldal tartalma csak JavaScripttel jelenik meg, ezért ezt a részt nem láttuk. Az összpontszámba nem számít bele.";

export type AuditPdfInput = {
  /** A profil (ügyfél) neve. */
  clientName: string;
  url: string;
  createdAt: Date | string;
  marketing: MarketingScore;
  /** A mentett AI-javaslatok (7/7); `null` vagy üres: a szakasz kimarad. */
  aiSuggestions?: AiSuggestion[] | null;
};

/** Az audit napja budapesti idő szerint, ÉÉÉÉ-HH-NN alakban. */
export function auditDateIso(createdAt: Date | string): string {
  const d = typeof createdAt === "string" ? new Date(createdAt) : createdAt;
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** pl. marketing-audit-kovacs-es-tarsa-2026-12-20.pdf */
export function auditPdfFileName(clientName: string, createdAt: Date | string): string {
  const client = slugify(clientName).slice(0, 60).replace(/-+$/, "") || "ugyfel";
  return `${["marketing-audit", client, auditDateIso(createdAt)].filter(Boolean).join("-")}.pdf`;
}

function areaResultText(a: AreaResult): string {
  return a.measured && a.score !== null && a.status ? `${a.score}/100 · ${STATUS_LABELS[a.status]}` : "Nem mértük";
}

export function buildAuditPdfContent(input: AuditPdfInput): ReportContent {
  const { clientName, url, marketing } = input;
  const dateIso = auditDateIso(input.createdAt);
  const dateText = dateIso ? formatHuDate(dateIso) : "";
  const notMeasured = marketing.areas.filter(a => !a.measured).length;

  const summary: ReportBlock[] = [
    { kind: "paragraph", text: `Összpontszám: ${marketing.score}/100 · ${STATUS_LABELS[marketing.status]}. Ez a mért területek átlaga. A pontszámot rögzített szabályok adják, nem az AI.` },
    ...(notMeasured > 0 ? [{ kind: "note" as const, text: `${notMeasured} területet nem mértünk, az nem számít bele az összpontszámba.` }] : []),
    { kind: "table", header: AREA_TABLE_HEADER, rows: marketing.areas.map(a => [a.label, areaResultText(a)] as [string, string]) },
  ];

  const fixes = topFixes(marketing);
  const fixBlocks: ReportBlock[] = fixes.length === 0
    ? [{ kind: "paragraph", text: NO_FIXES_TEXT }]
    : fixes.flatMap((f, i): ReportBlock[] => [
        { kind: "subheading", text: `${i + 1}. ${f.title}` },
        { kind: "paragraph", text: `${f.areaLabel} · −${f.points} pont. ${f.evidence}` },
      ]);

  const ai = input.aiSuggestions ?? [];
  const aiSection: ReportSection[] = ai.length === 0 ? [] : [{
    title: AI_SECTION_TITLE,
    blocks: [
      { kind: "note", text: AI_SECTION_NOTE },
      ...ai.flatMap((sug): ReportBlock[] => {
        const f = suggestionFinding(marketing, sug.findingId);
        return [
          { kind: "subheading", text: sug.title },
          { kind: "paragraph", text: sug.text },
          ...(f ? [{ kind: "note" as const, text: `Erre épül: ${f.title} (${f.areaLabel})` }] : []),
        ];
      }),
    ],
  }];

  const areaSections: ReportSection[] = marketing.areas.map(a => ({
    title: `${a.label}: ${areaResultText(a)}`,
    blocks: !a.measured
      ? [{ kind: "note", text: NOT_MEASURED_TEXT }]
      : a.findings.length === 0
        ? [{ kind: "paragraph", text: "Nem találtunk hibát." }]
        : a.findings.map((f): ReportBlock => ({ kind: "bullet", text: `${f.title} (−${f.points} pont): ${f.evidence}` })),
  }));

  return {
    title: AUDIT_PDF_TITLE,
    clientName,
    periodText: dateText,
    periodLine: dateText ? `Vizsgált oldal: ${url} · ${dateText}` : `Vizsgált oldal: ${url}`,
    pageHeader: [clientName, AUDIT_PDF_TITLE, dateText].filter(Boolean).join(" · "),
    documentTitle: `${clientName} – marketing-audit${dateText ? ` (${dateText})` : ""}`,
    demoNotice: null,
    sections: [
      { title: "Összegzés", blocks: summary },
      { title: "A legfontosabb javítások", blocks: fixBlocks },
      ...aiSection,
      ...areaSections,
    ],
  };
}

/** A logó szélessége az első oldalon (pt). */
const LOGO_WIDTH = 96;

export async function buildAuditPdfWithLayout(input: AuditPdfInput): Promise<{ buffer: Buffer; layout: ReportPdfLayout }> {
  return renderContentPdf(buildAuditPdfContent(input), {
    logo: { png: Buffer.from(G2A_LOGO_PNG_BASE64, "base64"), width: LOGO_WIDTH },
    accent: G2A_BLUE,
  });
}

export async function buildAuditPdf(input: AuditPdfInput): Promise<Buffer> {
  return (await buildAuditPdfWithLayout(input)).buffer;
}
