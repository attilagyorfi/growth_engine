/**
 * G2A Growth Engine – riportforrások állapota profilonként (G3-kapu ellenőrző lista)
 *
 * Csak olvas: megmondja, hogy egy profil riportjában a GA4, a Search Console, a
 * Google Ads és a Social Hub (közösségi) forrás élő adatot ad-e, vagy mintaadatot,
 * illetve mi hiányzik az élő adathoz. A döntés tiszta függvény (tesztelhető); a
 * DB-lekérést a `scripts/report-sources.ts` végzi.
 *
 * Az állapotok ugyanazt a szabályt követik, mint a szinkron (server/reports/syncProfile.ts
 * és server/reports/connectors): a platform akkor élő, ha szerepel a
 * LIVE_METRIC_PLATFORMS-ban, a Google-oldal be van állítva, és van szinkronizálható
 * (csatlakoztatott, kiválasztott fiókú) kapcsolata.
 */
import { isPendingAccountId } from "./google/oauth";

export const SOURCE_KEYS = ["ga4", "search_console", "google_ads", "social"] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number];

export type SourceState =
  /** Élő adat, legutóbb hiba nélkül. */
  | "live"
  /** Élőre van állítva, de a legutóbbi szinkron hibázott. */
  | "live_error"
  /** A platform nincs a LIVE_METRIC_PLATFORMS-ban: a riport mintaadatot mutat. */
  | "sample"
  /** Élőre van állítva, de a profilnak nincs kapcsolata (vagy nincs párosítva). */
  | "not_connected"
  /** Google-csatlakozás megvan, de a fiók/property még nincs kiválasztva. */
  | "pending"
  /** A szerveroldali beállítás hiányzik (Google OAuth, Ads developer token, Social Hub-kapcsolat). */
  | "not_configured";

export const SOURCE_LABEL: Record<SourceKey, string> = {
  ga4: "GA4",
  search_console: "Search Console",
  google_ads: "Google Ads",
  social: "Social Hub",
};

export const STATE_LABEL: Record<SourceState, string> = {
  live: "élő",
  live_error: "élő, de hibás",
  sample: "mintaadat",
  not_connected: "nincs kapcsolat",
  pending: "fiókválasztásra vár",
  not_configured: "nincs beállítva",
};

export type ConnectionInfo = {
  platform: string;
  connected: boolean;
  externalAccountId: string;
  lastSyncError?: string | null;
};

export type SourceEnv = {
  live: ReadonlySet<string>;
  googleOAuthConfigured: boolean;
  googleAdsConfigured: boolean;
  socialHub: "ok" | "not_configured" | "error";
};

export type ProfileSourceInput = {
  id: string;
  name: string;
  externalRef?: string | null;
  connections: ConnectionInfo[];
  /** Platformonként az utolsó adatnap (YYYY-MM-DD) a report_metrics-ben; a közösségi platformok külön kulccsal (facebook, instagram, linkedin). */
  lastDataDay?: Partial<Record<string, string | null>>;
};

export type SourceStatus = { source: SourceKey; state: SourceState; detail: string; lastDataDay: string | null };

export type ProfileSourceReport = {
  profileId: string;
  name: string;
  sources: SourceStatus[];
  liveCount: number;
};

const SOCIAL_PLATFORMS = ["facebook", "instagram", "linkedin"];

function latest(days: Array<string | null | undefined>): string | null {
  const valid = days.filter((d): d is string => !!d).sort();
  return valid.length ? valid[valid.length - 1] : null;
}

function googleStatus(platform: Exclude<SourceKey, "social">, input: ProfileSourceInput, env: SourceEnv): Omit<SourceStatus, "lastDataDay"> {
  const conns = input.connections.filter((c) => c.platform === platform && c.connected);
  const syncable = conns.filter((c) => !isPendingAccountId(c.externalAccountId));
  if (!env.live.has(platform)) {
    return {
      source: platform,
      state: "sample",
      detail: syncable.length
        ? "Van kapcsolat, de a platform nincs a LIVE_METRIC_PLATFORMS-ban."
        : "A platform nincs a LIVE_METRIC_PLATFORMS-ban.",
    };
  }
  const configured = platform === "google_ads" ? env.googleAdsConfigured : env.googleOAuthConfigured;
  if (!configured) {
    return {
      source: platform,
      state: "not_configured",
      detail: platform === "google_ads" ? "Hiányzik a Google OAuth vagy a Google Ads developer token." : "Hiányzik a Google OAuth beállítása.",
    };
  }
  if (!syncable.length) {
    return conns.length
      ? { source: platform, state: "pending", detail: "A Google-csatlakozás megvan, de nincs kiválasztva fiók." }
      : { source: platform, state: "not_connected", detail: "A profilnak nincs ilyen kapcsolata." };
  }
  const failing = syncable.filter((c) => c.lastSyncError);
  if (failing.length) {
    return { source: platform, state: "live_error", detail: `Legutóbbi szinkronhiba: ${failing[0].lastSyncError}` };
  }
  return { source: platform, state: "live", detail: syncable.length > 1 ? `${syncable.length} kapcsolat` : "" };
}

function socialStatus(input: ProfileSourceInput, env: SourceEnv): Omit<SourceStatus, "lastDataDay"> {
  if (env.socialHub === "error") {
    return { source: "social", state: "not_configured", detail: "A mentett Social Hub-kapcsolat nem olvasható." };
  }
  if (env.socialHub === "not_configured") {
    return { source: "social", state: "not_configured", detail: "Nincs Social Hub-kapcsolat a Beállításokban." };
  }
  if (!input.externalRef) {
    return { source: "social", state: "not_connected", detail: "A profil nincs párosítva (external_ref)." };
  }
  return { source: "social", state: "live", detail: "" };
}

export function evaluateProfileSources(input: ProfileSourceInput, env: SourceEnv): ProfileSourceReport {
  const days = input.lastDataDay ?? {};
  const sources: SourceStatus[] = [
    ...(["ga4", "search_console", "google_ads"] as const).map((p) => ({ ...googleStatus(p, input, env), lastDataDay: days[p] ?? null })),
    { ...socialStatus(input, env), lastDataDay: latest(SOCIAL_PLATFORMS.map((p) => days[p])) },
  ];
  return {
    profileId: input.id,
    name: input.name,
    sources,
    liveCount: sources.filter((s) => s.state === "live").length,
  };
}

/** Szöveges ellenőrző lista (a szkript kimenete). Titkot, tokent, fiókazonosítót nem ír ki. */
export function formatSourceReport(reports: ProfileSourceReport[], env: SourceEnv): string {
  const lines: string[] = [];
  const liveList = SOURCE_KEYS.filter((k) => k !== "social" && env.live.has(k)).map((k) => SOURCE_LABEL[k]);
  lines.push("Riportforrások profilonként (csak olvasás)");
  lines.push(`Élőre állítva (LIVE_METRIC_PLATFORMS): ${liveList.length ? liveList.join(", ") : "egyik sem, minden Google-forrás mintaadat"}`);
  lines.push(`Google OAuth: ${env.googleOAuthConfigured ? "beállítva" : "hiányzik"} · Google Ads: ${env.googleAdsConfigured ? "beállítva" : "hiányzik"} · Social Hub: ${env.socialHub === "ok" ? "beállítva" : env.socialHub === "error" ? "hibás" : "hiányzik"}`);
  if (!reports.length) {
    lines.push("", "Nincs aktív profil.");
    return lines.join("\n");
  }
  for (const r of reports) {
    lines.push("", `${r.name} (${r.profileId}) – élő forrás: ${r.liveCount}/${SOURCE_KEYS.length}`);
    for (const s of r.sources) {
      const mark = s.state === "live" ? "[x]" : "[ ]";
      const day = s.lastDataDay ? ` · utolsó adat: ${s.lastDataDay}` : "";
      const detail = s.detail ? ` – ${s.detail}` : "";
      lines.push(`  ${mark} ${SOURCE_LABEL[s.source].padEnd(15)} ${STATE_LABEL[s.state]}${detail}${day}`);
    }
  }
  return lines.join("\n");
}
