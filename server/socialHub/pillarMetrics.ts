/**
 * G2A Growth Engine – Pillérenkénti teljesítmény betöltése (G3)
 *
 * Összegyűjti a profil Social Hubba küldött posztjait (social_hub_post_deliveries +
 * social_hub_post_states + content_posts.pillar), lekéri hozzájuk a Social Hub
 * posztmetrikáit (GET /clients/{id}/metrics → posts[]), és átadja a tiszta
 * `evaluatePillarPerformance`-nek. Csak olvas: nem ír adatbázisba, nem küld semmit.
 *
 * Fail-closed: Social Hub-kapcsolat nélkül nincs hívás, csak ok-kóddal jelzett kimaradás.
 * A Social Hub-ügyfelet a kézbesítési napló adja (márkánként külön ügyfél is lehet),
 * így párosítás nélküli lekérés nem történik.
 */
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { contentPosts, socialHubPostDeliveries, socialHubPostStates } from "../../drizzle/schema";
import { createSocialHubClient, SocialHubError, type SocialHubApi, type SocialHubConfig } from "./client";
import { resolveSocialHubConfig, SOCIAL_HUB_RESOLVE_ERROR } from "./config";
import { run } from "./store";
import { getProfileById } from "../db";
import {
  buildPillarPlanHint,
  evaluatePillarPerformance,
  monthBounds,
  previousMonth,
  type PillarPerformance,
  type ProfilePillar,
  type PublishedPost,
  type SocialHubPostMetric,
} from "../reports/pillarPerformance";

export type DeliveredPosts = { posts: PublishedPost[]; socialHubClientIds: string[] };

/** A mérési ablak: a hónap elejétől legfeljebb 91 napig, de legfeljebb ma. */
export const MEASURE_WINDOW_DAYS = 91;

export function measureWindow(month: string, now: Date): { from: string; to: string } | null {
  const { start } = monthBounds(month);
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (start > today) return null;
  const limit = new Date(start.getTime() + MEASURE_WINDOW_DAYS * 86_400_000);
  const end = limit < today ? limit : today;
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

/** A profil Social Hubba küldött posztjai a megjelenés idejével (webhook, különben a poszt saját ideje). */
export function loadDeliveredPosts(profileId: string): Promise<DeliveredPosts> {
  return run("loadDeliveredPosts", async (db) => {
    const sent = await db
      .select({ postId: socialHubPostDeliveries.postId, socialHubPostId: socialHubPostDeliveries.socialHubPostId, clientId: socialHubPostDeliveries.socialHubClientId })
      .from(socialHubPostDeliveries)
      .where(and(eq(socialHubPostDeliveries.profileId, profileId), isNotNull(socialHubPostDeliveries.socialHubPostId)));
    if (!sent.length) return { posts: [], socialHubClientIds: [] };
    const postIds = Array.from(new Set(sent.map((s) => s.postId)));
    const rows = await db
      .select({ id: contentPosts.id, pillar: contentPosts.pillar, status: contentPosts.status, publishedAt: contentPosts.publishedAt })
      .from(contentPosts)
      .where(and(eq(contentPosts.profileId, profileId), inArray(contentPosts.id, postIds)));
    const states = await db
      .select({ socialHubPostId: socialHubPostStates.socialHubPostId, postId: socialHubPostStates.postId, publishedAtMs: socialHubPostStates.publishedAtMs })
      .from(socialHubPostStates)
      .where(eq(socialHubPostStates.profileId, profileId));
    return buildDeliveredPosts(sent, rows, states);
  }, () => ({ posts: [], socialHubClientIds: [] }));
}

/** Tiszta összefésülés (tesztelhető): posztonként a Social Hub-azonosítók és a legkorábbi megjelenés. */
export function buildDeliveredPosts(
  sent: { postId: string; socialHubPostId: string | null; clientId: string }[],
  rows: { id: string; pillar: string | null; status: string; publishedAt: Date | null }[],
  states: { socialHubPostId: string; postId: string; publishedAtMs: number | null }[],
): DeliveredPosts {
  const byPost = new Map(rows.map((r) => [r.id, r]));
  const grouped = new Map<string, PublishedPost>();
  const clients = new Set<string>();
  for (const s of sent) {
    const row = byPost.get(s.postId);
    if (!row || !s.socialHubPostId) continue;
    clients.add(s.clientId);
    const entry = grouped.get(s.postId) ?? { postId: s.postId, pillar: row.pillar, socialHubPostIds: [], publishedAt: null };
    if (!entry.socialHubPostIds.includes(s.socialHubPostId)) entry.socialHubPostIds.push(s.socialHubPostId);
    grouped.set(s.postId, entry);
  }
  for (const entry of Array.from(grouped.values())) {
    const published = states
      .filter((st) => st.postId === entry.postId && entry.socialHubPostIds.includes(st.socialHubPostId) && st.publishedAtMs !== null)
      .map((st) => st.publishedAtMs as number);
    if (published.length) entry.publishedAt = new Date(Math.min(...published));
    else {
      const row = byPost.get(entry.postId);
      entry.publishedAt = row?.status === "published" ? row.publishedAt : null;
    }
  }
  return { posts: Array.from(grouped.values()), socialHubClientIds: Array.from(clients).sort() };
}

export type PillarPerformanceResult =
  | { status: "ok"; result: PillarPerformance }
  | { status: "skipped"; reason: "not_configured" | "no_posts" | "future_month" }
  | { status: "failed"; message: string };

export type PillarPerformanceDeps = {
  now?: () => Date;
  config?: SocialHubConfig | null;
  loadPosts?: (profileId: string) => Promise<DeliveredPosts>;
  createClient?: (config: SocialHubConfig) => Pick<SocialHubApi, "getClientMetricsRange">;
};

export async function loadPillarPerformance(
  input: { profileId: string; month: string; profilePillars: ProfilePillar[] },
  deps: PillarPerformanceDeps = {},
): Promise<PillarPerformanceResult> {
  const window = measureWindow(input.month, (deps.now ?? (() => new Date()))());
  if (!window) return { status: "skipped", reason: "future_month" };

  let config = deps.config;
  if (config === undefined) {
    const resolved = await resolveSocialHubConfig();
    if (resolved.status === "error") return { status: "failed", message: SOCIAL_HUB_RESOLVE_ERROR };
    config = resolved.status === "ok" ? resolved.config : null;
  }
  if (!config) return { status: "skipped", reason: "not_configured" };

  const delivered = await (deps.loadPosts ?? loadDeliveredPosts)(input.profileId);
  if (!delivered.posts.length) return { status: "skipped", reason: "no_posts" };

  const client = (deps.createClient ?? createSocialHubClient)(config);
  const metrics: SocialHubPostMetric[] = [];
  try {
    for (const clientId of delivered.socialHubClientIds) {
      const response = await client.getClientMetricsRange(clientId, window.from, window.to);
      metrics.push(...response.posts);
    }
  } catch (err) {
    // Csak a saját, kulcsmentes hibaszöveg kerül naplóba és a válaszba.
    const message = err instanceof SocialHubError ? err.message : "Social Hub: váratlan hiba";
    console.error(`[reports.pillarPerformance] posztmetrikák lekérése sikertelen: ${message}`);
    return { status: "failed", message: "A Social Hub posztadatai most nem érhetők el. Próbáld újra később." };
  }

  return {
    status: "ok",
    result: evaluatePillarPerformance({ month: input.month, posts: delivered.posts, metrics, profilePillars: input.profilePillars }),
  };
}

/**
 * A havi tartalomterv promptjához: a tervezett hónap előtti legutóbbi lezárt hónap értékelése rövid szövegként.
 * Soha nem dob, és rövid időkorláttal, újrapróbálás nélkül hív, hogy a tervgenerálást ne lassítsa;
 * hiba vagy adat híján null, és a terv a régi módon készül.
 */
export async function loadPillarPlanHint(
  input: { profileId: string; year: number; monthIndex: number },
  deps: PillarPerformanceDeps & { loadProfilePillars?: (profileId: string) => Promise<ProfilePillar[]> } = {},
): Promise<string | null> {
  try {
    const loadPillars = deps.loadProfilePillars ?? (async (id: string) => (await getProfileById(id))?.contentPillars ?? []);
    const profilePillars = await loadPillars(input.profileId);
    // A legutóbbi lezárt hónap a tervezett hónap előtt: decemberben a januárt tervezve a november.
    const planStart = new Date(Date.UTC(input.year, input.monthIndex, 1));
    const now = (deps.now ?? (() => new Date()))();
    const month = previousMonth(now < planStart ? now : planStart);
    const outcome = await loadPillarPerformance(
      { profileId: input.profileId, month, profilePillars },
      { createClient: (config) => createSocialHubClient(config, { timeoutMs: 5_000, maxRetries: 0 }), ...deps },
    );
    return outcome.status === "ok" ? buildPillarPlanHint(outcome.result) : null;
  } catch {
    return null;
  }
}
