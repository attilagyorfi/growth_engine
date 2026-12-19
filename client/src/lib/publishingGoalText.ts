/**
 * A stratégiai feladatok publikálási céljának szövegei (tiszta függvények).
 * A számítás a szerveren van (server/strategy/publishingGoals.ts).
 */
type Period = "week" | "month";
type Progress = { published: number; met: boolean };
export type GoalProgressView = {
  goal: { period: Period; count: number; platforms: string[] };
  current: Progress;
  previous: Progress | null;
};

const PLATFORM_LABEL: Record<string, string> = {
  linkedin: "LinkedIn",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  twitter: "X",
};

function postNoun(platforms: string[]): string {
  return platforms.length ? `${platforms.map((p) => PLATFORM_LABEL[p] ?? p).join("/")}-poszt` : "poszt";
}

/** Pl. „Ezen a héten 2/3 LinkedIn-poszt jelent meg”. */
export function currentGoalText(p: GoalProgressView): string {
  const when = p.goal.period === "week" ? "Ezen a héten" : "Ebben a hónapban";
  return `${when} ${p.current.published}/${p.goal.count} ${postNoun(p.goal.platforms)} jelent meg`;
}

/** Pl. „Múlt héten teljesült (3/3)”; null, ha a feladat akkor még nem létezett. */
export function previousGoalText(p: GoalProgressView): string | null {
  if (!p.previous) return null;
  const when = p.goal.period === "week" ? "Múlt héten" : "Múlt hónapban";
  return `${when} ${p.previous.met ? "teljesült" : "nem teljesült"} (${p.previous.published}/${p.goal.count})`;
}
