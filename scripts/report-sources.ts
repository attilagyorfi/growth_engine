/**
 * Riportforrás-ellenőrző a G3-kapuhoz: profilonként kiírja, hogy a GA4, a Search
 * Console, a Google Ads és a Social Hub élő adatot ad-e, vagy mintaadatot, és mi
 * hiányzik. CSAK OLVAS: nem szinkronizál, nem ír az adatbázisba, nem hív külső API-t.
 *
 * Futtatás (az éles env-vel, pl. `railway run`):
 *   pnpm report:sources            # szöveges ellenőrző lista
 *   pnpm report:sources --json     # gépi feldolgozáshoz
 *   pnpm report:sources --all      # az inaktív profilokkal együtt
 *
 * Titkot, tokent és fiókazonosítót nem ír ki.
 */
import { getAllProfiles, getDbPool, lastMetricDayByPlatform, listDataConnections, listProfileBrands } from "../server/db";
import { LIVE_METRIC_PLATFORMS, getMetricsSource, isDemoData } from "../server/reports/connectors";
import { isGoogleOAuthConfigured } from "../server/reports/google/oauth";
import { isGoogleAdsConfigured } from "../server/reports/google/ads";
import { resolveSocialHubConfig } from "../server/socialHub/config";
import { evaluateProfileSources, formatSourceReport, type SourceEnv } from "../server/reports/sourceStatus";

async function main() {
  const args = new Set(process.argv.slice(2));
  const pool = await getDbPool();
  if (!pool) {
    console.error("Nem érem el az adatbázist. Ellenőrizd a DATABASE_URL-t.");
    process.exitCode = 1;
    return;
  }
  try {
    const social = await resolveSocialHubConfig();
    const env: SourceEnv = {
      live: LIVE_METRIC_PLATFORMS,
      googleOAuthConfigured: isGoogleOAuthConfigured(),
      googleAdsConfigured: isGoogleAdsConfigured(),
      socialHub: social.status,
      demo: isDemoData(),
    };
    const profiles = (await getAllProfiles()).filter((p) => args.has("--all") || p.active);
    const reports = [];
    for (const p of profiles) {
      const [connections, lastDataDay, brands] = await Promise.all([
        listDataConnections(p.id), lastMetricDayByPlatform(p.id), listProfileBrands(p.id),
      ]);
      reports.push(evaluateProfileSources({
        id: p.id,
        name: p.name,
        externalRef: p.externalRef,
        brandSocialRefs: brands.map((b) => b.socialHubExternalRef),
        connections: connections.map((c) => ({
          platform: c.platform, connected: c.connected, externalAccountId: c.externalAccountId, lastSyncError: c.lastSyncError,
        })),
        lastDataDay,
      }, env));
    }
    console.log(args.has("--json")
      ? JSON.stringify({ metricsSource: getMetricsSource(), demo: env.demo, profiles: reports }, null, 2)
      : formatSourceReport(reports, env));
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Az ellenőrzés nem sikerült:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
