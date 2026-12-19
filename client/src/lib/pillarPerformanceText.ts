/**
 * A Riportok „Pillérek teljesítménye” kártyájának szövegei (tiszta függvények).
 * A számítás a szerveren van (server/reports/pillarPerformance.ts).
 */
export type PillarAction = "increase" | "keep" | "decrease" | "not_enough_data" | "no_posts";
export type PillarSkipReason = "not_configured" | "no_posts" | "future_month";

export const PILLAR_ACTION_LABEL: Record<PillarAction, string> = {
  increase: "Növeld",
  keep: "Tartsd",
  decrease: "Csökkentsd",
  not_enough_data: "Kevés adat",
  no_posts: "Nem volt poszt",
};

export const PILLAR_ACTION_HINT: Record<PillarAction, string> = {
  increase: "Az átlagnál jobban teljesített. Jövő hónapban jöhet belőle több poszt.",
  keep: "Átlagosan teljesített. Az aránya maradhat.",
  decrease: "Az átlagnál gyengébb volt. Kevesebb poszt kell belőle, vagy próbálj más formátumot.",
  not_enough_data: "Egy mért poszt még kevés az ítélethez. Az aránya marad.",
  no_posts: "Ebben a hónapban nem jelent meg belőle mért poszt. Érdemes kipróbálni.",
};

export function pillarSkipText(reason: PillarSkipReason): string {
  switch (reason) {
    case "not_configured":
      return "Nincs beállítva a Social Hub-kapcsolat. A Beállítások → Integrációk alatt kötheted be.";
    case "no_posts":
      return "Ebből a profilból még nem ment poszt a Social Hubba, így nincs mit mérni.";
    case "future_month":
      return "Ez a hónap még nem kezdődött el.";
  }
}

/** Az utolsó `count` lezárt hónap "YYYY-MM" alakban, a legfrissebb elöl. */
export function recentMonths(now: Date, count = 6): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (let i = 1; i <= count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    out.push({ value, label: d.toLocaleString("hu-HU", { year: "numeric", month: "long" }) });
  }
  return out;
}

export function formatRate(rate: number | null): string {
  if (rate === null) return "–";
  return `${(rate * 100).toLocaleString("hu-HU", { maximumFractionDigits: 1 })}%`;
}
