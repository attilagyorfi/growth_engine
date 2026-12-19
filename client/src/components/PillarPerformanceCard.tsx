/**
 * Riportok → „Pillérek teljesítménye” (G3 teljesítmény-visszacsatolás).
 *
 * A Social Hubban megjelent posztok mért interakciója pillérenként, és javasolt arány
 * a következő havi naptárhoz. A számítás a szerveren van (reports.pillarPerformance);
 * ugyanezt a javaslatot kapja a havi tartalomterv-generálás is.
 */
import { useMemo, useState } from "react";
import { Layers, Loader2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  formatRate,
  PILLAR_ACTION_HINT,
  PILLAR_ACTION_LABEL,
  pillarSkipText,
  recentMonths,
  type PillarAction,
} from "@/lib/pillarPerformanceText";

const ACTION_COLOR: Record<PillarAction, string> = {
  increase: "var(--qa-success)",
  keep: "var(--qa-fg2)",
  decrease: "var(--qa-warning)",
  not_enough_data: "var(--qa-fg3)",
  no_posts: "var(--qa-fg3)",
};

export function PillarPerformanceCard({ profileId }: { profileId: string }) {
  const months = useMemo(() => recentMonths(new Date()), []);
  const [month, setMonth] = useState(months[0].value);
  const { data, isLoading } = trpc.reports.pillarPerformance.useQuery(
    { profileId, month },
    { enabled: !!profileId, staleTime: 5 * 60_000, retry: false },
  );

  return (
    <div className="rounded-xl border p-5" style={{ background: "var(--qa-surface)", borderColor: "var(--qa-border)" }}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <Layers size={16} style={{ color: "var(--qa-accent)" }} />
          <h3 className="text-sm font-bold" style={{ color: "var(--qa-fg)" }}>Pillérek teljesítménye</h3>
        </div>
        <select
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          aria-label="Értékelt hónap"
          className="px-3 py-1.5 rounded-lg text-sm border"
          style={{ background: "var(--qa-surface2)", borderColor: "var(--qa-border)", color: "var(--qa-fg)" }}
        >
          {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </div>
      <p className="text-xs mb-3" style={{ color: "var(--qa-fg3)" }}>
        A Social Hubban megjelent posztok reakciói, hozzászólásai, megosztásai és mentései pillérenként.
        A következő havi tartalomterv a javasolt arányhoz igazodik.
      </p>

      {isLoading ? (
        <p className="text-sm flex items-center gap-2" style={{ color: "var(--qa-fg3)" }}>
          <Loader2 size={14} className="animate-spin" /> Betöltés…
        </p>
      ) : !data ? (
        <p className="text-sm" style={{ color: "var(--qa-fg3)" }}>Nem sikerült betölteni. Próbáld újra pár perc múlva.</p>
      ) : data.status === "skipped" ? (
        <p className="text-sm" style={{ color: "var(--qa-fg3)" }}>{pillarSkipText(data.reason)}</p>
      ) : data.status === "failed" ? (
        <p className="text-sm" style={{ color: "var(--qa-warning)" }}>{data.message}</p>
      ) : data.result.measuredPosts === 0 ? (
        <p className="text-sm" style={{ color: "var(--qa-fg3)" }}>
          Ebben a hónapban nem jelent meg mért poszt.
          {data.result.unmeasuredPosts > 0 && ` ${data.result.unmeasuredPosts} megjelent posztnak még nincs mérése.`}
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ color: "var(--qa-fg3)" }}>
                  <th className="text-left font-semibold py-1.5 pr-3">Pillér</th>
                  <th className="text-right font-semibold py-1.5 px-3">Posztok</th>
                  <th className="text-right font-semibold py-1.5 px-3">Interakció / poszt</th>
                  <th className="text-right font-semibold py-1.5 px-3">Elérés / poszt</th>
                  <th className="text-right font-semibold py-1.5 px-3">Interakció / elérés</th>
                  <th className="text-left font-semibold py-1.5 px-3">Javaslat</th>
                  <th className="text-right font-semibold py-1.5 pl-3">Arány a tervben</th>
                </tr>
              </thead>
              <tbody>
                {data.result.pillars.map((p) => (
                  <tr key={p.pillar} className="border-t" style={{ borderColor: "var(--qa-border)" }}>
                    <td className="py-1.5 pr-3 font-semibold" style={{ color: "var(--qa-fg)" }}>{p.pillar}</td>
                    <td className="py-1.5 px-3 text-right" style={{ color: "var(--qa-fg2)" }}>{p.posts}</td>
                    <td className="py-1.5 px-3 text-right" style={{ color: "var(--qa-fg2)" }}>{p.posts ? p.avgEngagement.toLocaleString("hu-HU") : "–"}</td>
                    <td className="py-1.5 px-3 text-right" style={{ color: "var(--qa-fg2)" }}>{p.posts ? p.avgReach.toLocaleString("hu-HU") : "–"}</td>
                    <td className="py-1.5 px-3 text-right" style={{ color: "var(--qa-fg2)" }}>{formatRate(p.engagementRate)}</td>
                    <td className="py-1.5 px-3">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span tabIndex={0} className="font-semibold underline decoration-dashed underline-offset-4 cursor-help"
                            style={{ color: ACTION_COLOR[p.action] }}>
                            {PILLAR_ACTION_LABEL[p.action]}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>{PILLAR_ACTION_HINT[p.action]}</TooltipContent>
                      </Tooltip>
                    </td>
                    <td className="py-1.5 pl-3 text-right" style={{ color: "var(--qa-fg2)" }}>
                      {p.suggestedShare === null ? "–" : `${p.currentShare ?? 0}% → ${p.suggestedShare}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs mt-3" style={{ color: "var(--qa-fg3)" }}>
            {data.result.measuredPosts} mért poszt, átlagosan {data.result.avgEngagement.toLocaleString("hu-HU")} interakcióval.
            {data.result.unmeasuredPosts > 0 && ` ${data.result.unmeasuredPosts} megjelent posztnak még nincs mérése.`}
            {" "}A „–” arányú pillér nem aktív pillére a profilnak.
          </p>
        </>
      )}
    </div>
  );
}
