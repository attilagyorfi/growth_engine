/**
 * Marketing-audit – a riportnézet adatai (5/7).
 *
 * Tiszta függvények, hálózat és adatbázis nélkül. A felület (`SeoAudit.tsx`)
 * és később a PDF-export (6/7) ugyanebből dolgozik, hogy a kettő ugyanazt
 * mutassa.
 */
import { AREA_LABELS, type AreaId, type AreaResult, type AreaStatus, type MarketingScore } from "./score";

export type TopFix = {
  areaId: AreaId;
  areaLabel: string;
  /** A bizonyíték azonosítója (`Finding.id`), erre hivatkozik majd az AI-javaslat is. */
  findingId: string;
  title: string;
  evidence: string;
  points: number;
};

const AREA_ORDER: AreaId[] = ["seo", "cta", "content", "trust", "technical"];
const STATUSES: AreaStatus[] = ["strong", "watch", "needs_attention"];

/**
 * A legfontosabb javítások: a legtöbb pontot levonó hibák, legfeljebb `limit`
 * darab (alapból 5). Holtversenynél a területek sorrendje, azon belül a hibák
 * sorrendje dönt, így ugyanarra az auditra mindig ugyanaz a lista.
 * Ha az oldalon 5-nél kevesebb hiba van, mindet visszaadja.
 */
export function topFixes(marketing: MarketingScore, limit = 5): TopFix[] {
  const all: Array<TopFix & { order: number }> = [];
  for (const area of marketing.areas) {
    if (!area.measured) continue;
    area.findings.forEach((f, i) => {
      all.push({
        areaId: area.id,
        areaLabel: area.label,
        findingId: f.id,
        title: f.title,
        evidence: f.evidence,
        points: f.points,
        order: AREA_ORDER.indexOf(area.id) * 1000 + i,
      });
    });
  }
  return all
    .sort((a, b) => b.points - a.points || a.order - b.order)
    .slice(0, Math.max(0, limit))
    .map(({ order: _order, ...fix }) => fix);
}

function isArea(x: unknown): x is AreaResult {
  if (!x || typeof x !== "object") return false;
  const a = x as Record<string, unknown>;
  if (typeof a.id !== "string" || !AREA_ORDER.includes(a.id as AreaId)) return false;
  if (typeof a.measured !== "boolean" || !Array.isArray(a.findings)) return false;
  if (a.measured) {
    if (typeof a.score !== "number" || !STATUSES.includes(a.status as AreaStatus)) return false;
  } else if (a.score !== null || a.status !== null) {
    return false;
  }
  return a.findings.every(f => {
    if (!f || typeof f !== "object") return false;
    const g = f as Record<string, unknown>;
    return typeof g.id === "string" && typeof g.title === "string" && typeof g.evidence === "string" && typeof g.points === "number";
  });
}

/**
 * A mentett audit `report` mezőjéből kiolvassa a marketing-pontozást.
 * A 4/7 előtti auditokban nincs ilyen mező, és a pontozás hibája esetén `null`
 * került bele. Ismeretlen verziónál vagy sérült adatnál is `null` jön, ilyenkor
 * a felület a régi SEO-nézetet mutatja.
 */
export function readMarketingScore(report: unknown): MarketingScore | null {
  if (!report || typeof report !== "object") return null;
  const m = (report as Record<string, unknown>).marketing;
  if (!m || typeof m !== "object") return null;
  const r = m as Record<string, unknown>;
  if (r.version !== 1) return null;
  if (typeof r.score !== "number" || !STATUSES.includes(r.status as AreaStatus)) return null;
  if (!Array.isArray(r.areas) || r.areas.length !== AREA_ORDER.length) return null;
  if (!r.areas.every((a, i) => isArea(a) && a.id === AREA_ORDER[i])) return null;
  // A felirat mindig a mai magyar címke, akkor is, ha a mentett szöveg régebbi.
  const areas = (r.areas as AreaResult[]).map(a => ({ ...a, label: AREA_LABELS[a.id] }));
  return { version: 1, score: r.score, status: r.status as AreaStatus, areas };
}
