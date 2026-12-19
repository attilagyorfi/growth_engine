/**
 * G2A Growth Engine – Reports page
 *
 * A riportgenerátor UI: kapcsolatok kezelése, adat-szinkron, riport
 * generálás, korábbi riportok listája + Recharts-preview.
 *
 * MVP korlátozások (a foundation-first scope-ban):
 *   - Az Adatforrások modalban a GA4, a Search Console és a Google Ads Google OAuth-tal
 *     csatlakoztatható (property/site/fiók választóval); a Meta Ads még nem.
 *   - Mock adatot generálunk minden platformra a `sync` mutation-ben.
 *   - A „PDF letöltése” a szerveren készült .pdf-et (reports.exportPdf), a
 *     „Word letöltése” a .docx-et (reports.exportDocx) tölti le, közös segéddel.
 *   - A „Nyomtatás” gomb `window.print()`-et hív (print CSS: index.css).
 */
import { useState, useMemo, useEffect } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { useProfile } from "@/contexts/ProfileContext";
import { trpc } from "@/lib/trpc";
import { downloadBase64File } from "@/lib/downloadFile";
import { socialSyncNotice } from "@/lib/socialSyncNotice";
import { connectionStatusText, googleReturnNotice, googleSelectionNoun } from "@/lib/googleConnect";
import { GoogleAccountPicker, GoogleConnectButtons } from "@/components/GoogleDataSources";
import { PillarPerformanceCard } from "@/components/PillarPerformanceCard";
import { toast } from "sonner";
import { Streamdown } from "streamdown";
import {
  BarChart3, Plus, Loader2, FileText, Zap, Calendar,
  Facebook, Search, TrendingUp, X, Printer, Trash2, Download, Mail, Copy,
} from "lucide-react";
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell,
} from "recharts";

const cardBg = "var(--qa-surface)";
const border = "var(--qa-border)";
const textPrimary = "var(--qa-fg)";
const textMuted = "var(--qa-fg3)";
const accent = "var(--qa-accent)";
const green = "var(--qa-success)";

// Platform ikonok + színek
const PLATFORM_META: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  google_ads: { label: "Google Ads", color: "#4285F4", icon: <Search size={14} /> },
  ga4:        { label: "GA4",        color: "#F9AB00", icon: <TrendingUp size={14} /> },
  search_console: { label: "Search Console", color: "#34A853", icon: <Search size={14} /> },
  meta_ads:   { label: "Meta Ads",   color: "#1877F2", icon: <Facebook size={14} /> },
};

const CHART_COLORS = ["#4285F4", "#F9AB00", "#34A853", "#1877F2", "#EA4335"];

// Utility — az elmúlt 30 nap default range
function defaultRange() {
  const today = new Date();
  const from = new Date(today);
  from.setDate(today.getDate() - 30);
  return { from: from.toISOString().slice(0, 10), to: today.toISOString().slice(0, 10) };
}

function formatNumber(n: number, unit?: string) {
  if (unit === "HUF") return `${n.toLocaleString("hu-HU")} Ft`;
  return n.toLocaleString("hu-HU");
}

export default function Reports() {
  const { activeProfile } = useProfile();
  const profileId = activeProfile?.id ?? "";
  const utils = trpc.useUtils();
  const initialRange = useMemo(() => defaultRange(), []);
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [showConnectionsModal, setShowConnectionsModal] = useState(false);
  // Márkák (alárkák): generáláskor "" = összesítve; a listában "all" | "aggregate" | brandId.
  const [generateBrandId, setGenerateBrandId] = useState("");
  const [listBrandFilter, setListBrandFilter] = useState("all");

  const { data: connections = [], refetch: refetchConns } = trpc.reports.connections.list.useQuery(
    { profileId }, { enabled: !!profileId }
  );
  // Visszatérés a Google OAuth-ból: csak állapotjelző jön (?google=…), token soha.
  useEffect(() => {
    const notice = googleReturnNotice(window.location.search);
    if (!notice) return;
    if (notice.kind === "success") toast.success(notice.text); else toast.error(notice.text);
    setShowConnectionsModal(true);
    window.history.replaceState({}, "", window.location.pathname);
  }, []);
  const { data: brands = [] } = trpc.brands.list.useQuery({ profileId }, { enabled: !!profileId });
  const hasBrands = brands.length > 0;
  const listBrandInput = !hasBrands || listBrandFilter === "all"
    ? {}
    : { brandId: listBrandFilter === "aggregate" ? null : listBrandFilter };
  const { data: reports = [], refetch: refetchReports } = trpc.reports.list.useQuery(
    { profileId, ...listBrandInput }, { enabled: !!profileId }
  );
  // A mérési adat forrása a szerverből — a DEMO-jelölést EZ vezérli (nem beégetett
  // szöveg). Ismeretlen/betöltés alatt → DEMO (biztonságos default). Amikor a valós
  // adapterek élnek (demo:false), a DEMO-jelzések automatikusan eltűnnek.
  const { data: dataSource } = trpc.reports.dataSource.useQuery();
  const isDemo = dataSource?.demo !== false;
  // Kiválasztás nélkül a legfrissebb riportot töltjük be részletesen (a közösségi szakasz miatt).
  const previewReportId = selectedReportId ?? reports[0]?.id ?? null;
  const { data: selectedReport } = trpc.reports.get.useQuery(
    { profileId, reportId: previewReportId ?? "" },
    { enabled: !!profileId && !!previewReportId }
  );

  // A közösségi csatorna (Social Hub) kimaradásának oka az utolsó szinkronból.
  const [socialNotice, setSocialNotice] = useState<string | null>(null);
  const syncMutation = trpc.reports.sync.useMutation({
    onSuccess: (data) => {
      toast.success(`${data.inserted} metrika beszinkronizálva (${data.platforms.length} platform)`);
      setSocialNotice(socialSyncNotice(data.social));
    },
    onError: (err) => toast.error(err.message),
  });

  const generateMutation = trpc.reports.generate.useMutation({
    onSuccess: (report) => {
      toast.success("Riport legenerálva!");
      refetchReports();
      if (report?.id) setSelectedReportId(report.id);
    },
    onError: (err) => toast.error(err.message),
  });

  // Word- és PDF-export: a szerver base64-ben adja a fájlt, a közös segéd tölti le.
  const exportDocxMutation = trpc.reports.exportDocx.useMutation({
    onSuccess: downloadBase64File,
    onError: () => toast.error("Nem sikerült letölteni a Word-fájlt, próbáld újra."),
  });
  const exportPdfMutation = trpc.reports.exportPdf.useMutation({
    onSuccess: downloadBase64File,
    onError: () => toast.error("Nem sikerült letölteni a PDF-et, próbáld újra."),
  });

  const disconnectMutation = trpc.reports.connections.disconnect.useMutation({
    onSuccess: () => { refetchConns(); toast.success("Kapcsolat törölve"); },
  });
  const setConnectionBrandMutation = trpc.reports.connections.setBrand.useMutation({
    onSuccess: () => { refetchConns(); toast.success("Márka mentve"); },
    onError: (err) => toast.error(err.message),
  });

  const handleGenerate = async () => {
    if (!profileId) return;
    // Előbb szinkronizálunk (mock adatot ír a DB-be), aztán generálunk.
    await syncMutation.mutateAsync({ profileId, from, to });
    utils.reports.list.invalidate({ profileId });
    generateMutation.mutate({
      profileId, from, to, templateKey: "default", compareToPrevious: true,
      ...(generateBrandId ? { brandId: generateBrandId } : {}),
    });
  };

  const activeReport = selectedReport ?? (reports.length > 0 ? reports[0] : null);
  const summary = activeReport?.summaryData as any;
  const socialSection = selectedReport && selectedReport.id === activeReport?.id ? selectedReport.socialSection : null;

  return (
    <DashboardLayout background="riportok">
      <div className="p-6 max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: "var(--qa-accent-soft)" }}>
              <BarChart3 size={20} style={{ color: accent }} />
            </div>
            <div>
              <h1 className="text-2xl font-bold" style={{ color: textPrimary, fontFamily: "var(--font-heading)" }}>
                Riportok
              </h1>
              <p className="text-sm" style={{ color: textMuted }}>
                Google Ads · GA4 · Search Console · Meta Ads — havi vezetői riportok
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowConnectionsModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold"
            style={{ background: "var(--qa-surface2)", color: textMuted }}
          >
            <Plus size={14} /> Kapcsolat ({connections.length})
          </button>
        </div>

        {/* Generate bar */}
        <div className="rounded-xl border p-4 flex flex-wrap items-end gap-3" style={{ background: cardBg, borderColor: border }}>
          <div>
            <label className="text-xs font-semibold mb-1 block" style={{ color: textMuted }}>Ettől</label>
            <input type="date" value={from} onChange={e => setFrom(e.target.value)}
              className="px-3 py-2 rounded-lg text-sm border"
              style={{ background: "var(--qa-surface2)", borderColor: border, color: textPrimary }} />
          </div>
          <div>
            <label className="text-xs font-semibold mb-1 block" style={{ color: textMuted }}>Eddig</label>
            <input type="date" value={to} onChange={e => setTo(e.target.value)}
              className="px-3 py-2 rounded-lg text-sm border"
              style={{ background: "var(--qa-surface2)", borderColor: border, color: textPrimary }} />
          </div>
          {hasBrands && (
            <div>
              <label className="text-xs font-semibold mb-1 block" style={{ color: textMuted }}>Márka</label>
              <select value={generateBrandId} onChange={e => setGenerateBrandId(e.target.value)}
                className="px-3 py-2 rounded-lg text-sm border"
                style={{ background: "var(--qa-surface2)", borderColor: border, color: textPrimary }}>
                <option value="">Összesítve</option>
                {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          )}
          <button
            onClick={handleGenerate}
            disabled={!profileId || syncMutation.isPending || generateMutation.isPending}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-40"
            style={{ background: accent }}
          >
            {(syncMutation.isPending || generateMutation.isPending)
              ? <><Loader2 size={14} className="animate-spin" /> Generálás…</>
              : <><Zap size={14} /> Riport generálása</>}
          </button>
          {/* A DEMO-figyelmeztetést a szerver dataSource-flagje vezérli: amíg a
              connector mock adatot ad (isDemo), MINDIG látszik; a valós adapterek
              élesítésekor (demo:false) automatikusan eltűnik. */}
          {isDemo && (
            <p className="text-xs font-medium" style={{ color: "var(--qa-warning)" }}>
              DEMO adat — a riportok jelenleg mintaszámokat mutatnak (nem valós
              hirdetési/analitika adat). A valós adatforrás-integrációk fejlesztés alatt.
            </p>
          )}
          {socialNotice && (
            <p className="text-xs font-medium w-full" style={{ color: "var(--qa-warning)" }}>{socialNotice}</p>
          )}
        </div>

        {/* Pillérenkénti teljesítmény-visszacsatolás (G3) */}
        {profileId && <PillarPerformanceCard profileId={profileId} />}

        {/* Reports list — sidebar */}
        <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
          {/* Sidebar */}
          <div className="rounded-xl border p-3 space-y-1" style={{ background: cardBg, borderColor: border }}>
            <p className="text-xs font-semibold uppercase tracking-wider mb-2 px-2" style={{ color: textMuted }}>
              Korábbi riportok ({reports.length})
            </p>
            {hasBrands && (
              <select value={listBrandFilter} onChange={e => { setListBrandFilter(e.target.value); setSelectedReportId(null); }}
                aria-label="Márkaszűrő"
                className="w-full mb-2 px-2 py-1.5 rounded-lg text-xs border"
                style={{ background: "var(--qa-surface2)", borderColor: border, color: textPrimary }}>
                <option value="all">Minden riport</option>
                <option value="aggregate">Csak összesített</option>
                {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            )}
            {reports.length === 0 ? (
              <div className="text-center py-8">
                <FileText size={24} className="mx-auto mb-2 opacity-40" style={{ color: textMuted }} />
                <p className="text-xs" style={{ color: textMuted }}>Még nincs riport.</p>
                <p className="text-xs mt-1" style={{ color: textMuted }}>Kattints a "Riport generálása" gombra.</p>
              </div>
            ) : reports.map(r => (
              <button key={r.id} onClick={() => setSelectedReportId(r.id)}
                className="w-full text-left px-3 py-2 rounded-lg text-xs transition-colors"
                style={{
                  background: activeReport?.id === r.id ? "var(--qa-accent-soft)" : "transparent",
                  color: activeReport?.id === r.id ? accent : textPrimary,
                }}>
                <p className="font-semibold truncate">{r.title}</p>
                <p style={{ color: textMuted }}>
                  {r.status === "rendering" ? "Generálás…" : r.status === "failed" ? "Hiba" : "✓ Kész"}
                </p>
              </button>
            ))}
          </div>

          {/* Report preview */}
          <div>
            {!activeReport ? (
              <div className="rounded-xl border p-12 text-center" style={{ background: cardBg, borderColor: border }}>
                <BarChart3 size={40} className="mx-auto mb-3 opacity-40" style={{ color: textMuted }} />
                <p className="text-sm font-semibold" style={{ color: textMuted }}>Válassz vagy generálj egy riportot</p>
              </div>
            ) : activeReport.status !== "rendered" ? (
              <div className="rounded-xl border p-12 text-center" style={{ background: cardBg, borderColor: border }}>
                {activeReport.status === "rendering"
                  ? <><Loader2 size={32} className="mx-auto mb-3 animate-spin" style={{ color: accent }} /><p className="text-sm">Riport generálása folyamatban…</p></>
                  : <p className="text-sm" style={{ color: "var(--qa-danger)" }}>A riport generálása sikertelen. Próbáld újra.</p>}
              </div>
            ) : (
              <div id="report-print-area" className="space-y-4">
                {/* Csak NYOMTATÁSBAN látszó, márkás fejléc — az app-kereten kívül,
                    hogy a mentett PDF-en is ott legyen a brand. */}
                <div className="print-only" style={{ marginBottom: 4 }}>
                  <div style={{ fontWeight: 700, fontSize: 16, letterSpacing: "-0.02em" }}>Growth Engine</div>
                  <div style={{ fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: "#888" }}>
                    BY G2A · Marketing riport
                  </div>
                </div>
                {/* Report header */}
                <div className="rounded-xl border p-5" style={{ background: cardBg, borderColor: border }}>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="text-lg font-bold truncate" style={{ color: textPrimary }}>{activeReport.title}</h2>
                      {/* DEMO jelvény — a szerver dataSource-flagje vezérli; a
                          nyomtatott/PDF verzión is látszik, amíg mintaadat a forrás. */}
                      {isDemo && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex-shrink-0"
                          style={{ background: "var(--qa-warning-soft, rgba(245,158,11,.14))", color: "var(--qa-warning)" }}>
                          Demo adat
                        </span>
                      )}
                    </div>
                    <div className="no-print flex items-center gap-2 flex-shrink-0">
                      <button
                        onClick={() => exportPdfMutation.mutate({ profileId, reportId: activeReport.id })}
                        disabled={!profileId || exportPdfMutation.isPending}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40"
                        style={{ background: "var(--qa-accent)", color: "var(--qa-accent-on)" }}
                        title="PDF-fájlként töltöd le, így egyből továbbküldheted">
                        {exportPdfMutation.isPending
                          ? <><Loader2 size={13} className="animate-spin" /> Készül…</>
                          : <><Download size={13} /> PDF letöltése</>}
                      </button>
                      <button
                        onClick={() => exportDocxMutation.mutate({ profileId, reportId: activeReport.id })}
                        disabled={!profileId || exportDocxMutation.isPending}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40"
                        style={{ background: "var(--qa-surface2)", color: textPrimary }}
                        title="Word-fájlként töltöd le, így tovább tudod szerkeszteni">
                        {exportDocxMutation.isPending
                          ? <><Loader2 size={13} className="animate-spin" /> Készül…</>
                          : <><FileText size={13} /> Word letöltése</>}
                      </button>
                      <button onClick={() => window.print()} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
                        style={{ background: "var(--qa-surface2)", color: textPrimary }}
                        title="Kinyomtathatod, vagy a megnyíló ablakban „Mentés PDF-ként” is elmentheted">
                        <Printer size={13} /> Nyomtatás
                      </button>
                    </div>
                  </div>
                  <p className="text-xs" style={{ color: textMuted }}>
                    <Calendar size={12} className="inline mr-1" />
                    {activeReport.periodFrom ? String(activeReport.periodFrom).slice(0, 10) : ""} → {activeReport.periodTo ? String(activeReport.periodTo).slice(0, 10) : ""}
                  </p>
                  {isDemo && (
                    <p className="text-xs mt-2" style={{ color: "var(--qa-warning)" }}>
                      Ez a riport mintaadatot tartalmaz — ne add ki valós teljesítmény-jelentésként.
                    </p>
                  )}
                </div>

                {/* KPI kártyák */}
                {summary?.kpis && (
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    {summary.kpis.map((kpi: any) => (
                      <div key={kpi.key} className="rounded-xl border p-4" style={{ background: cardBg, borderColor: border }}>
                        <p className="text-xs mb-1" style={{ color: textMuted }}>{kpi.label}</p>
                        <p className="text-xl font-bold" style={{ color: textPrimary, fontFamily: "var(--font-heading)" }}>
                          {formatNumber(kpi.value, kpi.unit)}
                        </p>
                        {kpi.prevValue != null && (
                          <p className="text-xs mt-1" style={{ color: textMuted }}>
                            Előző: {formatNumber(kpi.prevValue, kpi.unit)}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Spend trend chart */}
                {summary?.series?.find((s: any) => s.metricKey === "spend")?.points?.length > 0 && (
                  <div className="rounded-xl border p-5" style={{ background: cardBg, borderColor: border }}>
                    <h3 className="text-sm font-bold mb-3" style={{ color: textPrimary }}>Költés napi trend</h3>
                    <div style={{ height: 240 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={summary.series.find((s: any) => s.metricKey === "spend").points}>
                          <CartesianGrid stroke="var(--qa-border)" strokeDasharray="3 3" />
                          <XAxis dataKey="date" stroke="var(--qa-fg4)" style={{ fontSize: 11 }} />
                          <YAxis stroke="var(--qa-fg4)" style={{ fontSize: 11 }} />
                          <Tooltip contentStyle={{ background: "var(--qa-surface2)", border: "1px solid var(--qa-border)", borderRadius: 8, fontSize: 12 }} />
                          <Line type="monotone" dataKey="value" stroke={accent} strokeWidth={2} dot={{ r: 2 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Platform bontás — bar chart */}
                {summary?.byPlatform && summary.byPlatform.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl border p-5" style={{ background: cardBg, borderColor: border }}>
                      <h3 className="text-sm font-bold mb-3" style={{ color: textPrimary }}>Költés platformonként</h3>
                      <div style={{ height: 220 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={summary.byPlatform.map((p: any) => ({ ...p, label: PLATFORM_META[p.platform]?.label ?? p.platform }))}>
                            <CartesianGrid stroke="var(--qa-border)" strokeDasharray="3 3" />
                            <XAxis dataKey="label" stroke="var(--qa-fg4)" style={{ fontSize: 11 }} />
                            <YAxis stroke="var(--qa-fg4)" style={{ fontSize: 11 }} />
                            <Tooltip contentStyle={{ background: "var(--qa-surface2)", border: "1px solid var(--qa-border)", borderRadius: 8, fontSize: 12 }} />
                            <Bar dataKey="spend" fill={accent} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                    <div className="rounded-xl border p-5" style={{ background: cardBg, borderColor: border }}>
                      <h3 className="text-sm font-bold mb-3" style={{ color: textPrimary }}>Konverziók platformonként</h3>
                      <div style={{ height: 220 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={summary.byPlatform.map((p: any) => ({ name: PLATFORM_META[p.platform]?.label ?? p.platform, value: p.conversions ?? 0 }))}
                              dataKey="value" cx="50%" cy="50%" outerRadius={70} label>
                              {summary.byPlatform.map((_: any, i: number) => (
                                <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                              ))}
                            </Pie>
                            <Tooltip contentStyle={{ background: "var(--qa-surface2)", border: "1px solid var(--qa-border)", borderRadius: 8, fontSize: 12 }} />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                )}

                {/* Közösségi média (Social Hub) — ugyanaz a szakasz, mint a Word- és PDF-riportban */}
                {socialSection && (
                  <div className="rounded-xl border p-5" style={{ background: cardBg, borderColor: border }}>
                    <h3 className="text-sm font-bold mb-3" style={{ color: textPrimary }}>{socialSection.title}</h3>
                    <div className="space-y-3">
                      {socialSection.blocks.map((b, i) =>
                        b.kind === "table" ? (
                          <table key={i} className="w-full text-sm">
                            <tbody>
                              {b.rows.map(([label, value]) => (
                                <tr key={label} className="border-t" style={{ borderColor: border }}>
                                  <td className="py-1.5" style={{ color: textMuted }}>{label}</td>
                                  <td className="py-1.5 text-right font-semibold" style={{ color: textPrimary }}>{value}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : b.kind === "subheading" ? (
                          <p key={i} className="text-xs font-bold uppercase tracking-wider" style={{ color: textMuted }}>{b.text}</p>
                        ) : (
                          <p key={i} className="text-sm italic" style={{ color: textMuted }}>{b.text}</p>
                        ))}
                    </div>
                  </div>
                )}

                {/* AI narratíva */}
                {activeReport.aiSummary && (
                  <div className="rounded-xl border p-5" style={{ background: cardBg, borderColor: border }}>
                    <div className="flex items-center gap-2 mb-3">
                      <Zap size={14} style={{ color: green }} />
                      <h3 className="text-sm font-bold" style={{ color: textPrimary }}>AI vezetői összefoglaló</h3>
                    </div>
                    <div className="text-sm leading-relaxed" style={{ color: "var(--qa-fg2)" }}>
                      <Streamdown>{activeReport.aiSummary}</Streamdown>
                    </div>
                  </div>
                )}

                {/* Kísérőlevél-piszkozat — a havi ütemezett vázlatoknál (summaryData.coverLetterDraft) */}
                {typeof summary?.coverLetterDraft === "string" && summary.coverLetterDraft && (
                  <div className="rounded-xl border p-5" style={{ background: cardBg, borderColor: border }}>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2">
                        <Mail size={14} style={{ color: accent }} />
                        <h3 className="text-sm font-bold" style={{ color: textPrimary }}>Kísérőlevél-piszkozat</h3>
                      </div>
                      <button
                        type="button"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border"
                        style={{ borderColor: border, color: textPrimary }}
                        onClick={() => {
                          const copy = navigator.clipboard?.writeText(summary.coverLetterDraft)
                            ?? Promise.reject(new Error("no clipboard"));
                          copy.then(() => toast.success("Kísérőlevél a vágólapon"))
                            .catch(() => toast.error("Nem sikerült másolni. Jelöld ki és másold kézzel."));
                        }}
                      >
                        <Copy size={12} /> Másolás
                      </button>
                    </div>
                    <p className="text-xs mb-2" style={{ color: textMuted }}>Nézd át és írd át, mielőtt elküldöd.</p>
                    <pre className="text-sm leading-relaxed whitespace-pre-wrap font-sans" style={{ color: "var(--qa-fg2)" }}>
                      {summary.coverLetterDraft}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Kapcsolatok modal */}
      {showConnectionsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }} onClick={() => setShowConnectionsModal(false)}>
          <div className="rounded-xl border p-6 max-w-lg w-full" style={{ background: cardBg, borderColor: border }} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold" style={{ color: textPrimary }}>Adatforrások</h3>
              <button onClick={() => setShowConnectionsModal(false)} style={{ color: textMuted }}><X size={18} /></button>
            </div>

            <GoogleConnectButtons profileId={profileId} />
            {connections.length === 0 ? (
              <div className="text-center py-6">
                <p className="text-sm mb-3" style={{ color: textMuted }}>Még nincs csatlakoztatott adatforrás.</p>
                <p className="text-xs" style={{ color: textMuted }}>
                  A GA4-et, a Search Console-t és a Google Ads-et fent tudod csatlakoztatni. A Meta Ads később jön, addig mintaadatot látsz.
                </p>
              </div>
            ) : (
              <div className="space-y-2 mb-4">
                {connections.map(c => (
                  <div key={c.id} className="flex items-start justify-between p-3 rounded-lg" style={{ background: "var(--qa-surface2)" }}>
                    <div className="flex items-center gap-2">
                      {PLATFORM_META[c.platform]?.icon}
                      <div>
                        <p className="text-sm font-semibold" style={{ color: textPrimary }}>
                          {PLATFORM_META[c.platform]?.label ?? c.platform}
                        </p>
                        <p className="text-xs" style={{ color: textMuted }}>
                          {c.needsSelection ? `Még nincs kiválasztva ${googleSelectionNoun(c.platform)}` : (c.externalAccountName ?? c.externalAccountId)}
                          {" · "}
                          <span style={{ color: c.connected ? green : textMuted }}>{connectionStatusText(c)}</span>
                        </p>
                        {c.lastSyncError && (
                          <p className="text-xs" style={{ color: "var(--qa-danger)" }}>{c.lastSyncError}</p>
                        )}
                        {c.needsSelection && (
                          <GoogleAccountPicker profileId={profileId} connectionId={c.id} platform={c.platform} onSaved={() => refetchConns()} />
                        )}
                      </div>
                    </div>
                    {hasBrands && (
                      <select value={c.brandId ?? ""} aria-label="Márka"
                        disabled={setConnectionBrandMutation.isPending}
                        onChange={e => setConnectionBrandMutation.mutate({ profileId, connectionId: c.id, brandId: e.target.value || null })}
                        className="ml-auto mr-2 px-2 py-1 rounded-lg text-xs border"
                        style={{ background: cardBg, borderColor: border, color: textPrimary }}>
                        <option value="">Nincs márka</option>
                        {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                      </select>
                    )}
                    <button onClick={() => disconnectMutation.mutate({ profileId, connectionId: c.id })}
                      className="p-1.5 rounded" style={{ color: "var(--qa-danger)" }}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end">
              <button onClick={() => setShowConnectionsModal(false)} className="px-4 py-2 rounded-lg text-sm font-semibold" style={{ background: "var(--qa-surface2)", color: textMuted }}>Bezárás</button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
