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
  /**
   * A riport egészének jelölése: a riport, az export, a havi vázlat és a csatorna- és
   * konverziónézet NEM forrásonként, hanem globálisan dönt (`isDemoData()`): amíg
   * bármely kapcsolat-platform (a Meta Ads is) mintaadat, a riport DEMO-jelölést kap.
   */
  demo: boolean;
};

export type ProfileSourceInput = {
  id: string;
  name: string;
  externalRef?: string | null;
  /** A profil márkáinak Social Hub-azonosítói (a szinkron ezekre márkánként is húz közösségi adatot). */
  brandSocialRefs?: Array<string | null | undefined>;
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
  const ofPlatform = input.connections.filter((c) => c.platform === platform);
  // Ugyanaz, mint a szinkron isSyncableConnection-je: csatlakoztatott és kiválasztott fiókú.
  const syncable = ofPlatform.filter((c) => c.connected && !isPendingAccountId(c.externalAccountId));
  // A kiválasztásra váró sort az OAuth-callback connected = false-szal írja, ezért a connected mezőtől függetlenül keressük.
  const pending = ofPlatform.filter((c) => isPendingAccountId(c.externalAccountId));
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
    if (pending.length) return { source: platform, state: "pending", detail: "A Google-csatlakozás megvan, de nincs kiválasztva fiók." };
    // Visszavont hozzáférésnél a szinkron connected=false-ra állítja, és a hibát eltárolja.
    const revoked = ofPlatform.find((c) => !c.connected && c.lastSyncError);
    return { source: platform, state: "not_connected", detail: revoked ? `Bontott kapcsolat: ${revoked.lastSyncError}` : "A profilnak nincs ilyen kapcsolata." };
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
  const note = "A párosítást a Social Hubban nem ellenőrzi; nézd az utolsó adatnapot.";
  const brandRefs = (input.brandSocialRefs ?? []).filter((r) => r?.trim()).length;
  // A szinkron a szóközös azonosítót hiányzónak veszi (trim).
  if (!input.externalRef?.trim()) {
    return brandRefs
      ? { source: "social", state: "live", detail: `Csak márkán párosítva (${brandRefs} márka). ${note}` }
      : { source: "social", state: "not_connected", detail: "A profil és a márkái nincsenek párosítva (external_ref)." };
  }
  return { source: "social", state: "live", detail: note };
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
  lines.push(env.demo
    ? "A riport DEMO-jelölést kap: IGEN. Amíg bármely kapcsolat-platform (a Meta Ads is) mintaadat, a riport, az export, a havi vázlat és a csatorna- és konverziónézet mintaadatként jelöl. Az alábbi „élő” forrás adata ettől még valós."
    : "A riport DEMO-jelölést kap: nem.");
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
