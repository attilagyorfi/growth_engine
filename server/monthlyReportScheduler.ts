/**
 * G2A Growth Engine – havi riport-vázlatok ütemezése (G3)
 *
 * A hónap első munkanapján (Europe/Budapest) minden aktív profilra elkészül az előző
 * naptári hónap összesített riportja vázlatként (`reports.status = "rendered"`, nincs
 * kiküldve), mellé egy kísérőlevél-piszkozat (`summaryData.coverLetterDraft`), és a
 * profil felhasználói értesítést kapnak róla. Kiküldés nincs: a vázlatot ember nézi át.
 *
 *   - Mikor: munkanapon, a napi adatszinkron (03:00–05:59) után, 06:00-tól. Ha a szerver
 *     az első munkanapon nem futott, a hónap egy későbbi napján pótolja.
 *   - Munkanap: hétfő–péntek, a magyar munkaszüneti napok nélkül (húsvét és pünkösd
 *     hétfő, nagypéntek is). Áthelyezett szombati munkanapot nem veszünk figyelembe.
 *   - Duplikáció ellen: MySQL GET_LOCK('report_monthly_drafts', 0), és profilonként
 *     DB-ellenőrzés (`hasReportForPeriod`, a MONTHLY_REPORT_CREATED_BY készítővel).
 *     Ismételt futás nem készít második vázlatot.
 *   - Kikapcsolás profilonként: ha a profil `report_schedules` sora `active = false`,
 *     kimarad. Sor hiányában a profil részt vesz.
 *   - Egy profil hibája nem állítja meg a többit; a félbemaradt riport `failed` lesz.
 *
 * Napló: csak profilId, hibaosztály és rövid üzenet.
 */
import { describeError } from "./reports/syncProfile";
import { budapestClock, withMysqlLock, type LockOutcome, type LockPool } from "./reportSyncScheduler";

export const MONTHLY_REPORT_START_HOUR = 6;
export const MONTHLY_REPORT_CHECK_INTERVAL_MS = 10 * 60 * 1000;
export const MONTHLY_REPORT_LOCK_NAME = "report_monthly_drafts";
/** A `reports.createdBy` jelölése az ütemezett vázlatoknál (nem felhasználói azonosító). */
export const MONTHLY_REPORT_CREATED_BY = "system:monthly-report";

export const MONTHLY_REPORT_NOTIFICATION_TITLE = "Elkészült a havi riport vázlata";
export const MONTHLY_REPORT_ACTION_URL = "/riportok";

const HU_MONTHS = [
  "január", "február", "március", "április", "május", "június",
  "július", "augusztus", "szeptember", "október", "november", "december",
];

// ─── Naptár (tiszta függvények) ─────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");
const isoDay = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Húsvétvasárnap (Gergely-naptár, anonim algoritmus) YYYY-MM-DD formában. */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return isoDay(year, month, day);
}

function addDays(day: string, delta: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** A magyar munkaszüneti napok az adott évben (Mt. 102. §). */
export function hungarianHolidays(year: number): Set<string> {
  const easter = easterSunday(year);
  return new Set([
    isoDay(year, 1, 1), isoDay(year, 3, 15), isoDay(year, 5, 1), isoDay(year, 8, 20),
    isoDay(year, 10, 23), isoDay(year, 11, 1), isoDay(year, 12, 24), isoDay(year, 12, 25), isoDay(year, 12, 26),
    addDays(easter, -2), // nagypéntek
    easter,
    addDays(easter, 1), // húsvéthétfő
    addDays(easter, 49), // pünkösdvasárnap
    addDays(easter, 50), // pünkösdhétfő
  ]);
}

export function isWorkingDay(day: string): boolean {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  return !hungarianHolidays(Number(day.slice(0, 4))).has(day);
}

/** A hónap első munkanapja (`month` 1–12). */
export function firstWorkingDayOfMonth(year: number, month: number): string {
  let day = isoDay(year, month, 1);
  while (!isWorkingDay(day)) day = addDays(day, 1);
  return day;
}

/** Az adott nap előtti naptári hónap: első és utolsó nap, valamint magyar neve. */
export function previousMonthPeriod(day: string): { from: string; to: string; label: string; monthKey: string } {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
  return {
    from: isoDay(prevYear, prevMonth, 1),
    to: isoDay(prevYear, prevMonth, lastDay),
    label: `${prevYear}. ${HU_MONTHS[prevMonth - 1]}`,
    monthKey: `${prevYear}-${pad(prevMonth)}`,
  };
}

/**
 * Fusson-e most: a budapesti nap munkanap, legalább a hónap első munkanapja, 06:00
 * után vagyunk, és ebben a hónapban ez a folyamat még nem futott le.
 */
export function shouldRunMonthlyReports(now: Date, lastRunMonth: string | null): { run: boolean; month: string } {
  const { day, hour } = budapestClock(now);
  const month = day.slice(0, 7);
  const first = firstWorkingDayOfMonth(Number(day.slice(0, 4)), Number(day.slice(5, 7)));
  const run = month !== lastRunMonth && day >= first && isWorkingDay(day) && hour >= MONTHLY_REPORT_START_HOUR;
  return { run, month };
}

// ─── Kísérőlevél-piszkozat (tiszta függvény) ───────────────────────────────

type Kpi = { key: string; label: string; value: number; prevValue?: number; unit?: string };

const fmtNum = (n: number) => n.toLocaleString("hu-HU", { maximumFractionDigits: 0 });
const fmtValue = (k: Kpi) => (k.unit === "HUF" ? `${fmtNum(k.value)} Ft` : fmtNum(k.value));

function kpiSentence(k: Kpi): string {
  const base = `${k.label}: ${fmtValue(k)}`;
  if (k.prevValue === undefined || k.prevValue === 0) return base;
  const pct = Math.round(((k.value - k.prevValue) / k.prevValue) * 100);
  if (pct === 0) return `${base} (az előző időszakkal azonos)`;
  return `${base} (${pct > 0 ? "+" : ""}${pct}% az előző időszakhoz képest)`;
}

/**
 * Rövid, szerkeszthető kísérőlevél a riporthoz. Csak a tárolt KPI-kból dolgozik,
 * nincs AI-hívás. Mintaadatnál ezt külön jelzi, hogy ne menjen ki véletlenül.
 */
export function buildCoverLetterDraft(input: { periodLabel: string; kpis: Kpi[]; demo: boolean }): string {
  const highlights = input.kpis.filter((k) => k.value > 0).slice(0, 3).map((k) => `- ${kpiSentence(k)}`);
  const lines = [
    "Kedves Partnerünk!",
    "",
    `Küldjük a ${input.periodLabel}i riportot.`,
  ];
  if (highlights.length) {
    lines.push("", "A hónap fő számai:", ...highlights);
  } else {
    lines.push("", "Ebben a hónapban kevés mérési adat érkezett, ezért a riport rövidebb a szokásosnál.");
  }
  lines.push(
    "",
    "A részleteket és a vezetői összefoglalót a csatolt riportban találod.",
    "Ha kérdésed van, vagy szeretnéd átbeszélni a következő hónap terveit, írj nyugodtan.",
    "",
    "Üdvözlettel:",
  );
  const text = lines.join("\n");
  return input.demo ? `[Mintaadat – ne küldd ki]\n\n${text}` : text;
}

// ─── A havi futás ───────────────────────────────────────────────────────────

export type MonthlyReportDeps = {
  now(): Date;
  withLock<T>(fn: () => Promise<T>): Promise<LockOutcome<T>>;
  listActiveProfileIds(): Promise<string[]>;
  isScheduleDisabled(profileId: string): Promise<boolean>;
  hasReport(profileId: string, from: string, to: string): Promise<boolean>;
  /** Elkészíti a vázlatot (riport + kísérőlevél); a riport azonosítóját adja vissza. */
  generateDraft(profileId: string, period: { from: string; to: string; label: string }): Promise<string>;
  listRecipients(profileId: string): Promise<string[]>;
  notify(n: { appUserId: string; profileId: string; title: string; body: string; actionUrl: string }): Promise<void>;
};

export type MonthlyReportResult =
  | { status: "skipped"; reason: "busy" | "error" }
  | { status: "done"; from: string; to: string; created: number; existing: number; disabled: number; failed: number; notified: number };

export function buildNotificationBody(periodLabel: string): string {
  return `Elkészült a ${periodLabel}i riport vázlata kísérőlevéllel. Nézd át, és ha rendben van, küldd ki az ügyfélnek.`;
}

export async function runMonthlyReports(deps: MonthlyReportDeps): Promise<MonthlyReportResult> {
  const { day } = budapestClock(deps.now());
  const period = previousMonthPeriod(day);
  const outcome = await deps.withLock(async () => {
    const result = { status: "done" as const, from: period.from, to: period.to, created: 0, existing: 0, disabled: 0, failed: 0, notified: 0 };
    for (const profileId of await deps.listActiveProfileIds()) {
      try {
        if (await deps.isScheduleDisabled(profileId)) {
          result.disabled++;
          continue;
        }
        if (await deps.hasReport(profileId, period.from, period.to)) {
          result.existing++;
          continue;
        }
        await deps.generateDraft(profileId, period);
        result.created++;
      } catch (err) {
        result.failed++;
        const info = describeError(err);
        console.error(`[MonthlyReports] profil=${profileId}: ${info.name}: ${info.message}`);
        continue;
      }
      try {
        const body = buildNotificationBody(period.label);
        for (const appUserId of await deps.listRecipients(profileId)) {
          await deps.notify({ appUserId, profileId, title: MONTHLY_REPORT_NOTIFICATION_TITLE, body, actionUrl: MONTHLY_REPORT_ACTION_URL });
          result.notified++;
        }
      } catch (err) {
        const info = describeError(err);
        console.error(`[MonthlyReports] profil=${profileId}: értesítési hiba: ${info.name}: ${info.message}`);
      }
    }
    return result;
  });
  return outcome.acquired ? outcome.value : { status: "skipped", reason: outcome.reason };
}

/**
 * Hónapra kulcsolt kapu a tickek fölött (memóriában). Csak lefutott vagy foglalt zár
 * miatt kihagyott futás után jelöli késznek; hibánál a következő tick újra próbálja.
 */
export function createMonthlyTicker(run: () => Promise<MonthlyReportResult | null>) {
  let lastRunMonth: string | null = null;
  let running = false;
  return async function tick(now: Date): Promise<MonthlyReportResult | null> {
    const decision = shouldRunMonthlyReports(now, lastRunMonth);
    if (!decision.run || running) return null;
    running = true;
    try {
      const result = await run();
      if (result && (result.status === "done" || result.reason === "busy")) lastRunMonth = decision.month;
      return result;
    } finally {
      running = false;
    }
  };
}

// ─── Adatbázis-kötés + indítás ────────────────────────────────────────────

/** A vázlat címzettjei: a profil tulajdonosa és a profilhoz kötött aktív felhasználók. */
export function mergeRecipients(ownerId: string | null | undefined, profileUsers: string[]): string[] {
  return Array.from(new Set([...(ownerId ? [ownerId] : []), ...profileUsers]));
}

async function createDbDeps(): Promise<MonthlyReportDeps | null> {
  const db = await import("./db");
  const pool = await db.getDbPool();
  if (!pool) return null;
  const { buildReportSnapshot, reportTitle } = await import("./routers/reports");
  const { isDemoData } = await import("./reports/connectors");
  const { nanoid } = await import("nanoid");
  return {
    now: () => new Date(),
    withLock: (fn) => withMysqlLock(pool as unknown as LockPool, MONTHLY_REPORT_LOCK_NAME, fn),
    listActiveProfileIds: () => db.listActiveProfileIds(),
    isScheduleDisabled: (profileId) => db.isReportScheduleDisabled(profileId),
    hasReport: (profileId, from, to) => db.hasReportForPeriod(profileId, from, to, MONTHLY_REPORT_CREATED_BY),
    generateDraft: async (profileId, period) => {
      const profile = await db.getProfileById(profileId);
      if (!profile) throw new Error("A profil nem található");
      const report = await db.createReport({
        profileId,
        title: reportTitle(profile.name, null, period.from, period.to),
        periodFrom: new Date(period.from),
        periodTo: new Date(period.to),
        templateKey: "default",
        status: "rendering",
        createdBy: MONTHLY_REPORT_CREATED_BY,
      });
      try {
        const { summaryData, aiSummary } = await buildReportSnapshot({
          profile, brand: null, from: period.from, to: period.to, compareToPrevious: true,
          appUserId: profile.appUserId ?? MONTHLY_REPORT_CREATED_BY,
        });
        const coverLetterDraft = buildCoverLetterDraft({
          periodLabel: period.label, kpis: summaryData.kpis, demo: isDemoData(),
        });
        // A kísérőlevél a pillanatkép része (JSON-mező), így nincs szükség új oszlopra.
        const snapshot = { ...summaryData, coverLetterDraft };
        await db.updateReport(report.id, { status: "rendered", summaryData: snapshot, aiSummary });
      } catch (err) {
        await db.updateReport(report.id, { status: "failed" });
        throw err;
      }
      return report.id;
    },
    listRecipients: async (profileId) => {
      const profile = await db.getProfileById(profileId);
      return mergeRecipients(profile?.appUserId, await db.listActiveProfileUserIds(profileId));
    },
    notify: ({ appUserId, profileId, title, body, actionUrl }) =>
      db.createNotification({ id: nanoid(), appUserId, profileId, type: "system", title: title.slice(0, 255), body, actionUrl }),
  };
}

async function runOnce(): Promise<MonthlyReportResult | null> {
  try {
    const deps = await createDbDeps();
    if (!deps) {
      console.error("[MonthlyReports] Az adatbázis nem elérhető, a futás kimarad.");
      return null;
    }
    const result = await runMonthlyReports(deps);
    if (result.status === "done") {
      console.log(`[MonthlyReports] ${result.from} … ${result.to}: új ${result.created}, már volt ${result.existing}, kikapcsolva ${result.disabled}, sikertelen ${result.failed}, értesítés ${result.notified}`);
    }
    return result;
  } catch (err) {
    const info = describeError(err);
    console.error(`[MonthlyReports] Hiba a futás közben: ${info.name}: ${info.message}`);
    return null;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Indítás a szerverrel együtt (productionben alapból be; MONTHLY_REPORT_SCHEDULER_ENABLED=false kikapcsolja). */
export function startMonthlyReportScheduler(opts: { enabled: boolean }) {
  if (!opts.enabled || timer) return;
  console.log("[MonthlyReports] Elindult — a hónap első munkanapján elkészíti az előző havi riportvázlatokat.");
  const tick = createMonthlyTicker(runOnce);
  setTimeout(() => { void tick(new Date()); }, 90_000).unref?.();
  timer = setInterval(() => { void tick(new Date()); }, MONTHLY_REPORT_CHECK_INTERVAL_MS);
  timer.unref?.();
}
