/**
 * G2A Growth Engine – Pillérenkénti teljesítmény-visszacsatolás (G3)
 *
 * Tiszta függvények, adatbázis és hálózat nélkül. A bemenet:
 *   - a profil Social Hubba küldött és ott megjelent posztjai (pillérrel, megjelenési idővel),
 *   - a Social Hub GET /clients/{id}/metrics válaszának posts[] része
 *     (célonként a tartomány legutóbbi mérése; kulcsok: likes, comments, shares, saves,
 *     reach, impressions, views),
 *   - a profil tartalmi pillérei (név és tervezett arány).
 *
 * A kimenet pillérenként: posztszám, átlagos interakció és elérés posztonként, interakciós arány,
 * az összes poszt átlagához mért szorzó, valamint javaslat a következő havi naptárhoz
 * (növeld / tartsd / csökkentsd / kevés adat) és javasolt arány.
 *
 * Az AI nem számol: a javaslat determinisztikus szabályból jön, a havi tervgenerálás
 * csak a kész szöveget kapja meg (`buildPillarPlanHint`).
 */

export type PublishedPost = {
  /** A Growth Engine poszt azonosítója. */
  postId: string;
  pillar: string | null;
  /** A Social Hub-poszt azonosítói, amelyekként ez a poszt átment. */
  socialHubPostIds: string[];
  publishedAt: Date | null;
};

export type SocialHubPostMetric = {
  post_id: string;
  target_id: string;
  provider: string;
  captured_at: string;
  metrics: Record<string, unknown> | null;
};

export type ProfilePillar = { name: string; percentage?: number | null; active?: boolean | null };

export type PillarAction = "increase" | "keep" | "decrease" | "not_enough_data" | "no_posts";

export type PillarStat = {
  pillar: string;
  posts: number;
  engagement: number;
  reach: number;
  avgEngagement: number;
  avgReach: number;
  /** interakció / elérés (0–1), ha volt elérés; különben null. */
  engagementRate: number | null;
  /** A pillér posztonkénti átlagos interakciója az összes mért poszt átlagához képest. */
  index: number | null;
  action: PillarAction;
  /** Tervezett és javasolt arány (%). Null, ha a pillér nem aktív pillére a profilnak (vagy „Pillér nélkül”). */
  currentShare: number | null;
  suggestedShare: number | null;
};

export type PillarPerformance = {
  month: string;
  measuredPosts: number;
  /** Megjelent, de mérés nélküli posztok (a Social Hub még nem gyűjtött hozzá adatot). */
  unmeasuredPosts: number;
  avgEngagement: number;
  pillars: PillarStat[];
};

/** Ennyi mért poszt alatt egy pillérről nem mondunk ítéletet. */
export const MIN_POSTS_FOR_VERDICT = 2;
/** Az átlag ennyiszerese fölött „növeld”, ennyiszerese alatt „csökkentsd”. */
export const INCREASE_INDEX = 1.2;
export const DECREASE_INDEX = 0.8;
/** Ennyi százalékponttal mozdítjuk a pillér arányát. */
export const SHARE_STEP = 5;
/** Ennél kisebb arányt nem javaslunk aktív pillérnek. */
export const MIN_SHARE = 5;

export const UNASSIGNED_PILLAR = "Pillér nélkül";

const ENGAGEMENT_KEYS = ["likes", "comments", "shares", "saves"] as const;

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/** Egy célmérés interakciója és elérése. Elérés híján a megjelenést vesszük. */
export function measure(metrics: Record<string, unknown> | null | undefined): { engagement: number; reach: number } {
  const m = metrics ?? {};
  const engagement = ENGAGEMENT_KEYS.reduce((sum, key) => sum + num(m[key]), 0);
  const reach = num(m.reach) || num(m.impressions) || num(m.views);
  return { engagement, reach };
}

/** A Social Hub saját mintaadata (`mock:*`) nem valós mérés, kimarad. */
export function isRealProvider(provider: string): boolean {
  return !provider.startsWith("mock:");
}

/** "YYYY-MM" → [hónap első napja, következő hónap első napja) UTC-ben. */
export function monthBounds(month: string): { start: Date; end: Date } {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) throw new Error("A hónap formátuma ÉÉÉÉ-HH.");
  const year = Number(match[1]);
  const index = Number(match[2]) - 1;
  if (index < 0 || index > 11) throw new Error("A hónap formátuma ÉÉÉÉ-HH.");
  return { start: new Date(Date.UTC(year, index, 1)), end: new Date(Date.UTC(year, index + 1, 1)) };
}

/** Az előző naptári hónap "YYYY-MM" alakban (Europe/Budapest szerinti mai naphoz elég az UTC-dátum). */
export function previousMonth(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function round(value: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/**
 * A tervezett arányok: a profil aktív pilléreinek `percentage` értéke, ha összegük pozitív,
 * különben egyenlő elosztás. A mért, de a profilban nem szereplő pillérek 0-val indulnak.
 */
function plannedShares(names: string[], profilePillars: ProfilePillar[]): Map<string, number> {
  const active = profilePillars.filter((p) => p.active !== false && p.name.trim());
  const shares = new Map<string, number>();
  const total = active.reduce((sum, p) => sum + num(p.percentage), 0);
  for (const name of names) shares.set(name, 0);
  if (active.length) {
    for (const p of active) {
      shares.set(p.name.trim(), total > 0 ? (num(p.percentage) / total) * 100 : 100 / active.length);
    }
  } else if (names.length) {
    for (const name of names) shares.set(name, 100 / names.length);
  }
  return shares;
}

/** Egész százalékokra kerekít úgy, hogy az összeg pontosan 100 legyen (legnagyobb maradék). */
function toWholePercents(raw: Map<string, number>): Map<string, number> {
  const entries = Array.from(raw.entries());
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (total <= 0) return new Map(entries.map(([k]) => [k, 0]));
  const scaled = entries.map(([k, v]) => ({ k, exact: (v / total) * 100 }));
  const floors = scaled.map((e) => ({ ...e, floor: Math.floor(e.exact) }));
  let rest = 100 - floors.reduce((s, e) => s + e.floor, 0);
  const order = [...floors].sort((a, b) => (b.exact - b.floor) - (a.exact - a.floor) || a.k.localeCompare(b.k));
  const result = new Map(floors.map((e) => [e.k, e.floor]));
  for (const e of order) {
    if (rest <= 0) break;
    result.set(e.k, (result.get(e.k) ?? 0) + 1);
    rest--;
  }
  return result;
}

function decide(posts: number, index: number | null): PillarAction {
  if (posts === 0) return "no_posts";
  if (posts < MIN_POSTS_FOR_VERDICT || index === null) return "not_enough_data";
  if (index >= INCREASE_INDEX) return "increase";
  if (index <= DECREASE_INDEX) return "decrease";
  return "keep";
}

/**
 * Pillérenkénti értékelés egy hónapra. Csak a hónapban megjelent posztok számítanak,
 * posztonként a célok (pl. Facebook + Instagram) legutóbbi méréseinek összege.
 */
export function evaluatePillarPerformance(input: {
  month: string;
  posts: PublishedPost[];
  metrics: SocialHubPostMetric[];
  profilePillars: ProfilePillar[];
}): PillarPerformance {
  const { start, end } = monthBounds(input.month);

  // Célonként a legutóbbi mérés (a darabolt lekérés miatt egy cél többször is jöhet).
  const latestByTarget = new Map<string, SocialHubPostMetric>();
  for (const row of input.metrics) {
    if (!isRealProvider(row.provider)) continue;
    const key = `${row.post_id}|${row.target_id}`;
    const prev = latestByTarget.get(key);
    if (!prev || Date.parse(row.captured_at) > Date.parse(prev.captured_at)) latestByTarget.set(key, row);
  }
  const bySocialHubPost = new Map<string, { engagement: number; reach: number }>();
  for (const row of Array.from(latestByTarget.values())) {
    const m = measure(row.metrics);
    const acc = bySocialHubPost.get(row.post_id) ?? { engagement: 0, reach: 0 };
    acc.engagement += m.engagement;
    acc.reach += m.reach;
    bySocialHubPost.set(row.post_id, acc);
  }

  type Acc = { posts: number; engagement: number; reach: number };
  const perPillar = new Map<string, Acc>();
  let measuredPosts = 0;
  let unmeasuredPosts = 0;
  let totalEngagement = 0;
  const seen = new Set<string>();
  for (const post of input.posts) {
    if (seen.has(post.postId)) continue;
    seen.add(post.postId);
    if (!post.publishedAt || post.publishedAt < start || post.publishedAt >= end) continue;
    const measured = post.socialHubPostIds.map((id) => bySocialHubPost.get(id)).filter((m): m is { engagement: number; reach: number } => !!m);
    if (!measured.length) {
      unmeasuredPosts++;
      continue;
    }
    const pillar = post.pillar?.trim() || UNASSIGNED_PILLAR;
    const acc = perPillar.get(pillar) ?? { posts: 0, engagement: 0, reach: 0 };
    acc.posts++;
    for (const m of measured) {
      acc.engagement += m.engagement;
      acc.reach += m.reach;
      totalEngagement += m.engagement;
    }
    perPillar.set(pillar, acc);
    measuredPosts++;
  }

  const avgEngagement = measuredPosts ? totalEngagement / measuredPosts : 0;
  const activeNames = new Set(input.profilePillars.filter((p) => p.active !== false && p.name.trim()).map((p) => p.name.trim()));
  const names = new Set<string>(perPillar.keys());
  for (const name of Array.from(activeNames)) names.add(name);
  const nameList = Array.from(names);
  // Arányt csak a profil aktív pillérei kapnak; ha a profilnak nincs aktív pillére,
  // akkor a mért pillérek. A „Pillér nélkül” csoport soha.
  const eligible = (name: string) => name !== UNASSIGNED_PILLAR && (activeNames.size ? activeNames.has(name) : true);
  const current = plannedShares(nameList.filter(eligible), input.profilePillars);

  const draft = nameList.map((pillar) => {
    const acc = perPillar.get(pillar) ?? { posts: 0, engagement: 0, reach: 0 };
    const avg = acc.posts ? acc.engagement / acc.posts : 0;
    const index = acc.posts && avgEngagement > 0 ? avg / avgEngagement : null;
    return { pillar, acc, avg, index, action: decide(acc.posts, index) };
  });

  // Javasolt arány: a tervezettből lépésnyi mozdítás, majd 100%-ra igazítás.
  // A „Pillér nélkül” csoportnak nem javaslunk arányt.
  const adjusted = new Map<string, number>();
  for (const d of draft) {
    if (!eligible(d.pillar)) continue;
    const base = current.get(d.pillar) ?? 0;
    const step = d.action === "increase" ? SHARE_STEP : d.action === "decrease" ? -SHARE_STEP : 0;
    adjusted.set(d.pillar, Math.max(MIN_SHARE, base + step));
  }
  const suggested = toWholePercents(adjusted);
  const currentWhole = toWholePercents(current);

  const pillars: PillarStat[] = draft.map((d) => ({
    pillar: d.pillar,
    posts: d.acc.posts,
    engagement: d.acc.engagement,
    reach: d.acc.reach,
    avgEngagement: round(d.avg),
    avgReach: round(d.acc.posts ? d.acc.reach / d.acc.posts : 0),
    engagementRate: d.acc.reach > 0 ? round(d.acc.engagement / d.acc.reach, 4) : null,
    index: d.index === null ? null : round(d.index, 2),
    action: d.action,
    currentShare: eligible(d.pillar) ? currentWhole.get(d.pillar) ?? 0 : null,
    suggestedShare: eligible(d.pillar) ? suggested.get(d.pillar) ?? 0 : null,
  }));
  pillars.sort((a, b) => (b.index ?? -1) - (a.index ?? -1) || b.posts - a.posts || a.pillar.localeCompare(b.pillar, "hu"));

  return { month: input.month, measuredPosts, unmeasuredPosts, avgEngagement: round(avgEngagement), pillars };
}

const ACTION_TEXT: Record<PillarAction, string> = {
  increase: "átlag feletti, több poszt kell belőle",
  keep: "átlagos, maradhat",
  decrease: "átlag alatti, kevesebb vagy más formátum",
  not_enough_data: "kevés adat, maradhat",
  no_posts: "nem volt mért poszt, érdemes kipróbálni",
};

/**
 * Rövid magyar szöveg a havi tartalomterv promptjába. Mért poszt híján null:
 * ilyenkor a terv a régi módon készül.
 */
export function buildPillarPlanHint(result: PillarPerformance): string | null {
  if (!result.measuredPosts) return null;
  const lines = result.pillars
    .filter((p) => p.suggestedShare !== null)
    .map((p) => `- ${p.pillar}: ${ACTION_TEXT[p.action]}; javasolt arány ${p.suggestedShare}%`);
  if (!lines.length) return null;
  return [
    `A legutóbbi lezárt hónap (${result.month}) mért posztjai alapján a pillérek teljesítménye és a javasolt arányok:`,
    ...lines,
    "A posztok pillérenkénti eloszlását ehhez igazítsd.",
  ].join("\n");
}
