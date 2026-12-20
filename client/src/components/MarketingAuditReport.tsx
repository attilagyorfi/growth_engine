/**
 * Marketing-audit riportnézet (5/7): összpontszám, a legfontosabb javítások
 * és az öt terület a bizonyítékokkal. Az adatot a szerver pontozója adja
 * (`report.marketing`), itt csak megjelenítjük.
 */
import { AlertTriangle, CheckCircle, Download, ListChecks, Loader2, Sparkles } from "lucide-react";
import { STATUS_LABELS, type AreaResult, type AreaStatus, type MarketingScore } from "../../../server/marketingAudit/score";
import { topFixes } from "../../../server/marketingAudit/report";
import { suggestionFinding, type AiSuggestion } from "../../../server/marketingAudit/suggestions";

const cardBg = "var(--qa-surface)";
const border = "var(--qa-border)";
const textPrimary = "var(--qa-fg)";
const textSecondary = "var(--qa-fg2)";
const textMuted = "var(--qa-fg3)";

const STATUS_STYLE: Record<AreaStatus, { label: string; color: string; bg: string }> = {
  strong: { label: STATUS_LABELS.strong, color: "var(--qa-success)", bg: "oklch(0.65 0.18 165 / 12%)" },
  watch: { label: STATUS_LABELS.watch, color: "oklch(0.78 0.18 75)", bg: "oklch(0.78 0.18 75 / 12%)" },
  needs_attention: { label: STATUS_LABELS.needs_attention, color: "var(--qa-danger)", bg: "oklch(0.65 0.22 25 / 12%)" },
};

function StatusBadge({ status }: { status: AreaStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold" style={{ background: s.bg, color: s.color }}>
      {s.label}
    </span>
  );
}

function AreaBlock({ area }: { area: AreaResult }) {
  return (
    <section aria-labelledby={`audit-area-${area.id}`} className="rounded-xl border p-4 flex flex-col gap-3" style={{ borderColor: border, background: "var(--qa-surface2)" }}>
      <div className="flex items-start justify-between gap-2">
        <h3 id={`audit-area-${area.id}`} className="text-sm font-bold" style={{ color: textPrimary }}>{area.label}</h3>
        {area.measured && area.score !== null && area.status ? (
          <div className="flex items-center gap-2 flex-shrink-0">
            <span className="text-lg font-bold" style={{ color: STATUS_STYLE[area.status].color, fontFamily: "var(--font-heading)" }}>
              {area.score}<span className="text-xs font-normal" style={{ color: textMuted }}>/100</span>
            </span>
            <StatusBadge status={area.status} />
          </div>
        ) : (
          <span className="text-xs" style={{ color: textMuted }}>Nem mértük</span>
        )}
      </div>
      {!area.measured ? (
        <p className="text-xs" style={{ color: textMuted }}>
          Az oldal tartalma csak JavaScripttel jelenik meg, ezért ezt a részt nem láttuk. Az összpontszámba nem számít bele.
        </p>
      ) : area.findings.length === 0 ? (
        <p className="flex items-center gap-1.5 text-xs" style={{ color: STATUS_STYLE.strong.color }}>
          <CheckCircle size={12} aria-hidden="true" /> Nem találtunk hibát.
        </p>
      ) : (
        <ul className="space-y-2">
          {area.findings.map(f => (
            <li key={f.id} className="text-xs">
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold" style={{ color: textPrimary }}>{f.title}</span>
                <span className="flex-shrink-0" style={{ color: textMuted }}>−{f.points} pont</span>
              </div>
              <p className="mt-0.5" style={{ color: textSecondary }}>{f.evidence}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type Props = {
  marketing: MarketingScore;
  /** A G2A-arculatú PDF letöltése (6/7). Ha nincs megadva, a gomb nem jelenik meg. */
  onDownloadPdf?: () => void;
  pdfPending?: boolean;
  /** A mentett AI-javaslatok (7/7). `null`: nem készült (régi audit vagy AI-hiba), a szakasz kimarad. */
  aiSuggestions?: AiSuggestion[] | null;
};

export function MarketingAuditReport({ marketing, onDownloadPdf, pdfPending = false, aiSuggestions = null }: Props) {
  const fixes = topFixes(marketing);
  const notMeasured = marketing.areas.filter(a => !a.measured).length;
  const overall = STATUS_STYLE[marketing.status];
  return (
    <div className="rounded-2xl border p-5 space-y-5" style={{ background: cardBg, borderColor: border }}>
      <div className="flex flex-wrap items-center gap-4">
        <div>
          <h2 className="text-base font-bold" style={{ fontFamily: "var(--font-heading)", color: textPrimary }}>Marketing-audit</h2>
          <p className="text-xs mt-0.5" style={{ color: textMuted }}>
            A mért területek átlaga.{notMeasured > 0 ? ` ${notMeasured} területet nem mértünk, az nem számít bele.` : ""} A pontszámot rögzített szabályok adják, nem az AI.
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-3xl font-bold" style={{ color: overall.color, fontFamily: "var(--font-heading)" }}>
            {marketing.score}<span className="text-sm font-normal" style={{ color: textMuted }}>/100</span>
          </span>
          <StatusBadge status={marketing.status} />
          {onDownloadPdf && (
            <button
              type="button"
              onClick={onDownloadPdf}
              disabled={pdfPending}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold"
              style={{ background: "var(--qa-surface2)", color: textPrimary, border: `1px solid ${border}` }}>
              {pdfPending ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Download size={13} aria-hidden="true" />}
              {pdfPending ? "PDF készül…" : "PDF letöltése"}
            </button>
          )}
        </div>
      </div>

      <section aria-labelledby="audit-top-fixes">
        <h3 id="audit-top-fixes" className="flex items-center gap-1.5 text-sm font-bold mb-2" style={{ color: textPrimary }}>
          <ListChecks size={14} aria-hidden="true" /> A legfontosabb javítások
        </h3>
        {fixes.length === 0 ? (
          <p className="flex items-center gap-1.5 text-xs" style={{ color: STATUS_STYLE.strong.color }}>
            <CheckCircle size={12} aria-hidden="true" /> Nincs javítanivaló. Minden mért területen rendben van az oldal.
          </p>
        ) : (
          <ol className="space-y-2">
            {fixes.map((fix, i) => (
              <li key={fix.findingId} className="flex items-start gap-3 rounded-lg p-3" style={{ background: "var(--qa-surface2)" }}>
                <span className="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold" style={{ background: "var(--qa-border)", color: textPrimary }}>
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold" style={{ color: textPrimary }}>{fix.title}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: "var(--qa-border)", color: textMuted }}>{fix.areaLabel}</span>
                    <span className="text-xs ml-auto" style={{ color: textMuted }}>−{fix.points} pont</span>
                  </div>
                  <p className="text-xs mt-1" style={{ color: textSecondary }}>{fix.evidence}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {aiSuggestions && aiSuggestions.length > 0 && (
        <section aria-labelledby="audit-ai-suggestions">
          <h3 id="audit-ai-suggestions" className="flex items-center gap-1.5 text-sm font-bold" style={{ color: textPrimary }}>
            <Sparkles size={14} aria-hidden="true" /> Javaslatok
          </h3>
          <p className="text-xs mt-0.5 mb-2" style={{ color: textMuted }}>
            Ezeket AI írta a talált hibák alapján. Mindegyik egy hibára épül, a pontszámot nem befolyásolják.
          </p>
          <ul className="space-y-2">
            {aiSuggestions.map(sug => {
              const f = suggestionFinding(marketing, sug.findingId);
              return (
                <li key={sug.findingId} className="rounded-lg p-3" style={{ background: "var(--qa-surface2)" }}>
                  <p className="text-sm font-semibold" style={{ color: textPrimary }}>{sug.title}</p>
                  <p className="text-xs mt-1" style={{ color: textSecondary }}>{sug.text}</p>
                  {f && <p className="text-xs mt-1.5" style={{ color: textMuted }}>Erre épül: {f.title} ({f.areaLabel})</p>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
        {marketing.areas.map(a => <AreaBlock key={a.id} area={a} />)}
      </div>
    </div>
  );
}

/** Régi audit (a pontozás előtt készült) vagy a pontozás hibája: csak a SEO-rész van meg. */
export function MarketingAuditMissing() {
  return (
    <div className="flex items-start gap-2 rounded-2xl border p-4 text-xs" style={{ background: cardBg, borderColor: border, color: textMuted }}>
      <AlertTriangle size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
      <p>Ehhez az audithoz nincs marketing-pontszám. Futtasd újra, és megkapod az öt terület pontozását.</p>
    </div>
  );
}
