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

/** `platforms` üres: minden platform számít. */
export type PublishingGoal = { period: GoalPeriod; count: number; platforms: PostPlatform[] };

export type PeriodProgress = { from: string; to: string; published: number; met: boolean };

export type GoalProgress = {
  goal: PublishingGoal;
  current: PeriodProgress;
  /** Null, ha a feladat az előző időszak vége után készült. */
  previous: PeriodProgress | null;
};

// A JS `\b` csak ASCII-t ismer, ezért Unicode-tudatos határ kell (pl. a „végéig” ne legyen Instagram).
const L = "(?<![\\p{L}\\d])";
const R = "(?![\\p{L}\\d])";
const PLATFORM_PATTERNS: [PostPlatform, RegExp][] = [
  // A hosszú nevek után rag jöhet (LinkedInen, Facebookon), ezért ott csak elöl van határ.
  ["linkedin", new RegExp(`${L}linked\\s*-?\\s*in`, "iu")],
  ["facebook", new RegExp(`${L}(?:facebook|fb${R})`, "iu")],
  ["instagram", new RegExp(`${L}(?:instagram|insta${R}|ig${R})`, "iu")],
  ["tiktok", new RegExp(`${L}tik\\s*-?\\s*tok`, "iu")],
  // Az „X” csak kötőjeles alakban (X-poszt, X-en), mert a „2 x poszt” szorzó.
  ["twitter", new RegExp(`${L}(?:twitter|x(?=-\\p{L}))`, "iu")],
];

/** Csatornák, amelyekre a Growth Engine nem publikál: ilyen célt nem tudunk mérni. */
const UNSUPPORTED_CHANNEL = new RegExp(`${L}(?:youtube|pinterest|blog|cikk|h[íi]rlev[ée]l|newsletter|podcast|e-?mail)`, "iu");

/** A szövegben említett platformok (ismétlés nélkül, rögzített sorrendben). */
export function detectPlatforms(text: string | null | undefined): PostPlatform[] {
  if (!text) return [];
  return PLATFORM_PATTERNS.filter(([, re]) => re.test(text)).map(([p]) => p);
}

// A poszt szóalakjai (poszt, posztot, bejegyzés, tartalom, videó, reel, cikk …).
const POST_WORD = "(?:poszt|post|bejegyz[ée]s|tartalom|tartalm(?:at|ak)|vide[óo]|reel|cikk)";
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

/**
 * A publikálási cél a feladatból, vagy null, ha a feladat nem ilyen, vagy olyan csatornára
 * szól (YouTube, blog, hírlevél …), amelyet a megjelent posztokból nem tudunk mérni.
 * A platform elsőbbségi sorrendje: a cél kifejezése, a feladat platform-mezője, a cím és a leírás.
 */
export function parsePublishingGoal(task: { title: string; description?: string | null; platform?: string | null }): PublishingGoal | null {
  if (UNSUPPORTED_CHANNEL.test(task.platform ?? "")) return null;
  for (const text of [task.title, task.description ?? ""]) {
    if (!text) continue;
    for (const { period, re } of PATTERNS) {
      const m = re.exec(text);
      if (!m) continue;
      const count = Number(m[1]);
      if (!Number.isInteger(count) || count < 1 || count > 60) continue;
      if (UNSUPPORTED_CHANNEL.test(m[0])) return null;
      const allText = [task.title, task.description ?? ""].join("\n");
      for (const source of [m[0], task.platform, allText]) {
        const platforms = detectPlatforms(source);
        if (platforms.length) return { period, count, platforms };
      }
      if (UNSUPPORTED_CHANNEL.test(allText)) return null;
      return { period, count, platforms: [] };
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
    if (goal.platforms.length && !goal.platforms.includes(p.platform as PostPlatform)) return false;
    const day = budapestDay(p.publishedAt);
    return day >= range.from && day <= range.to;
  }).length;
}

export function evaluateGoal(goal: PublishingGoal, posts: PublishedPostRow[], now: Date, createdAt?: Date | null): GoalProgress {
  const today = budapestDay(now);
  const cur = periodRange(goal.period, today, 0);
  const prev = periodRange(goal.period, today, -1);
  const current = countIn(posts, goal, cur);
  const previous = countIn(posts, goal, prev);
  return {
    goal,
    current: { ...cur, published: current, met: current >= goal.count },
    previous: createdAt && budapestDay(createdAt) > prev.to ? null : { ...prev, published: previous, met: previous >= goal.count },
  };
}

/** Feladatonként a cél és a teljesülés; a publikálási cél nélküli feladatok kimaradnak. */
export function evaluateTaskGoals(
  tasks: { id: string; title: string; description?: string | null; platform?: string | null; createdAt?: Date | null }[],
  posts: PublishedPostRow[],
  now: Date,
): Record<string, GoalProgress> {
  const out: Record<string, GoalProgress> = {};
  for (const task of tasks) {
    const goal = parsePublishingGoal(task);
    if (goal) out[task.id] = evaluateGoal(goal, posts, now, task.createdAt);
  }
  return out;
}

/** Ennyi napra visszamenőleg kell a megjelent posztok listája (előző hónap + tartalék). */
export const LOOKBACK_DAYS = 70;
