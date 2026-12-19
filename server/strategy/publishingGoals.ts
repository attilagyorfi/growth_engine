/**
 * G2A Growth Engine – Stratégiai feladatok publikálási célja és teljesülése (G3)
 *
 * Tiszta függvények. A stratégiai feladat szövegéből (cím, leírás, platform) kiolvassa
 * a publikálási célt, például „heti 3 LinkedIn-poszt” vagy „havonta 8 Instagram-bejegyzés”,
 * és a ténylegesen megjelent posztokból (content_posts, status = published) megmondja,
 * teljesül-e az aktuális és az előző héten / hónapban.
 *
 * Csak olvas és csak jelez: a feladat kézi státuszát nem írja át. Az időszakok
 * Europe/Budapest szerinti naptári hetek (hétfőtől) és hónapok.
 */

export type PostPlatform = "linkedin" | "facebook" | "instagram" | "twitter" | "tiktok";
export type GoalPeriod = "week" | "month";

export type PublishingGoal = { period: GoalPeriod; count: number; platform: PostPlatform | null };

export type PeriodProgress = { from: string; to: string; published: number; met: boolean };

export type GoalProgress = {
  goal: PublishingGoal;
  current: PeriodProgress;
  previous: PeriodProgress;
};

const PLATFORM_PATTERNS: [PostPlatform, RegExp][] = [
  ["linkedin", /linked\s*-?\s*in/i],
  ["facebook", /facebook|\bfb\b/i],
  ["instagram", /instagram|\binsta\b|\big\b/i],
  ["tiktok", /tik\s*-?\s*tok/i],
  ["twitter", /twitter|\bx\.com\b/i],
];

/** A szövegben vagy a feladat platform-mezőjében említett egyetlen platform; több vagy egy sem → null. */
export function detectPlatform(...texts: (string | null | undefined)[]): PostPlatform | null {
  for (const text of texts) {
    if (!text) continue;
    const found = PLATFORM_PATTERNS.filter(([, re]) => re.test(text)).map(([p]) => p);
    if (found.length === 1) return found[0];
    if (found.length > 1) return null;
  }
  return null;
}

// A poszt szóalakjai (poszt, posztot, bejegyzés, tartalom, videó, reel, cikk …).
const POST_WORD = "(?:poszt|post|bejegyz[ée]s|tartalm|tartalom|vide[óo]|reel|cikk)";
const WEEK = "(?:heti|hetente|egy\\s+h[ée]ten)";
const MONTH = "(?:havi|havonta|egy\\s+h[óo]napban)";
const NUM = "(\\d{1,2})\\s*(?:x|db\\.?|darab)?";
// A szám és a posztszó között legfeljebb két szó (pl. „3 LinkedIn-poszt”, „2 új Instagram reel”).
const GAP = "(?:[\\p{L}\\-]+\\s+){0,2}[\\p{L}\\-]*?";

const PATTERNS: { period: GoalPeriod; re: RegExp }[] = [
  { period: "week", re: new RegExp(`${WEEK}\\s+${NUM}\\s*${GAP}${POST_WORD}`, "iu") },
  { period: "month", re: new RegExp(`${MONTH}\\s+${NUM}\\s*${GAP}${POST_WORD}`, "iu") },
  { period: "week", re: new RegExp(`${NUM}\\s*${GAP}${POST_WORD}[\\p{L}\\-]*\\s+${WEEK}`, "iu") },
  { period: "month", re: new RegExp(`${NUM}\\s*${GAP}${POST_WORD}[\\p{L}\\-]*\\s+${MONTH}`, "iu") },
];

/** A publikálási cél a feladatból, vagy null, ha a feladat nem ilyen. */
export function parsePublishingGoal(task: { title: string; description?: string | null; platform?: string | null }): PublishingGoal | null {
  for (const text of [task.title, task.description ?? ""]) {
    if (!text) continue;
    for (const { period, re } of PATTERNS) {
      const m = re.exec(text);
      if (!m) continue;
      const count = Number(m[1]);
      if (!Number.isInteger(count) || count < 1 || count > 60) continue;
      return { period, count, platform: detectPlatform(m[0], task.platform, text) };
    }
  }
  return null;
}

const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" });

/** A nap Budapest szerint, "YYYY-MM-DD" alakban. */
export function budapestDay(d: Date): string {
  return dateFmt.format(d);
}

function shiftDay(day: string, delta: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** Az időszak első és utolsó napja (mindkettő beleszámít); `offset` = -1 az előző időszak. */
export function periodRange(period: GoalPeriod, today: string, offset = 0): { from: string; to: string } {
  if (period === "week") {
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // hétfő = 0
    const from = shiftDay(today, -weekday + offset * 7);
    return { from, to: shiftDay(from, 6) };
  }
  const [y, m] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + offset, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}

export type PublishedPostRow = { platform: string; publishedAt: Date };

function countIn(posts: PublishedPostRow[], goal: PublishingGoal, range: { from: string; to: string }): number {
  return posts.filter((p) => {
    if (goal.platform && p.platform !== goal.platform) return false;
    const day = budapestDay(p.publishedAt);
    return day >= range.from && day <= range.to;
  }).length;
}

export function evaluateGoal(goal: PublishingGoal, posts: PublishedPostRow[], now: Date): GoalProgress {
  const today = budapestDay(now);
  const cur = periodRange(goal.period, today, 0);
  const prev = periodRange(goal.period, today, -1);
  const current = countIn(posts, goal, cur);
  const previous = countIn(posts, goal, prev);
  return {
    goal,
    current: { ...cur, published: current, met: current >= goal.count },
    previous: { ...prev, published: previous, met: previous >= goal.count },
  };
}

/** Feladatonként a cél és a teljesülés; a publikálási cél nélküli feladatok kimaradnak. */
export function evaluateTaskGoals(
  tasks: { id: string; title: string; description?: string | null; platform?: string | null }[],
  posts: PublishedPostRow[],
  now: Date,
): Record<string, GoalProgress> {
  const out: Record<string, GoalProgress> = {};
  for (const task of tasks) {
    const goal = parsePublishingGoal(task);
    if (goal) out[task.id] = evaluateGoal(goal, posts, now);
  }
  return out;
}

/** Ennyi napra visszamenőleg kell a megjelent posztok listája (előző hónap + tartalék). */
export const LOOKBACK_DAYS = 70;
