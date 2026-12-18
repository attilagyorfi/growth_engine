/**
 * G3 – havi riport-vázlatok ütemezése: munkanap-naptár, időszak, futási döntés,
 * kísérőlevél, és a futás (duplikáció, kikapcsolás, hiba, értesítés).
 * Minden függőség mockolt: nincs valós DB vagy AI-hívás.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  buildCoverLetterDraft,
  buildNotificationBody,
  classifyScheduledReports,
  createMonthlyTicker,
  isMonthlyReportSchedulerEnabled,
  isMonthSettled,
  easterSunday,
  firstWorkingDayOfMonth,
  hungarianHolidays,
  isWorkingDay,
  mergeRecipients,
  previousMonthPeriod,
  runMonthlyReports,
  shouldRunMonthlyReports,
  MONTHLY_REPORT_FAILURE_TITLE,
  MONTHLY_REPORT_NOTIFICATION_TITLE,
  STALE_RENDERING_MS,
  type MonthlyReportDeps,
} from "./monthlyReportScheduler";

afterEach(() => vi.restoreAllMocks());

/** Budapesti helyi idő → UTC pillanat (télen +1, nyáron +2 óra). */
const bud = (iso: string, offsetHours = 1) => new Date(new Date(`${iso}Z`).getTime() - offsetHours * 3600_000);

describe("naptár", () => {
  it("húsvétvasárnap ismert évekre", () => {
    expect(easterSunday(2024)).toBe("2024-03-31");
    expect(easterSunday(2025)).toBe("2025-04-20");
    expect(easterSunday(2027)).toBe("2027-03-28");
  });

  it("a mozgó ünnepek is munkaszüneti napok", () => {
    const h2024 = hungarianHolidays(2024);
    expect(h2024.has("2024-04-01")).toBe(true); // húsvéthétfő
    expect(h2024.has("2024-03-29")).toBe(true); // nagypéntek
    expect(h2024.has("2024-05-20")).toBe(true); // pünkösdhétfő
  });

  it("hétvége és ünnep nem munkanap", () => {
    expect(isWorkingDay("2027-01-01")).toBe(false); // péntek, újév
    expect(isWorkingDay("2027-01-02")).toBe(false); // szombat
    expect(isWorkingDay("2027-01-04")).toBe(true); // hétfő
  });

  it("a hónap első munkanapja", () => {
    expect(firstWorkingDayOfMonth(2027, 1)).toBe("2027-01-04");
    expect(firstWorkingDayOfMonth(2024, 4)).toBe("2024-04-02"); // ápr. 1. húsvéthétfő
    expect(firstWorkingDayOfMonth(2026, 12)).toBe("2026-12-01");
    expect(firstWorkingDayOfMonth(2027, 5)).toBe("2027-05-03"); // máj. 1. szombat
  });

  it("az előző naptári hónap, évfordulón is", () => {
    expect(previousMonthPeriod("2027-01-04")).toEqual({ from: "2026-12-01", to: "2026-12-31", label: "2026. december", monthKey: "2026-12" });
    expect(previousMonthPeriod("2028-03-01")).toMatchObject({ from: "2028-02-01", to: "2028-02-29" });
    expect(previousMonthPeriod("2026-12-01")).toMatchObject({ from: "2026-11-01", to: "2026-11-30", label: "2026. november" });
  });
});

describe("shouldRunMonthlyReports", () => {
  it("az első munkanapon 06:00-tól fut, előtte nem", () => {
    expect(shouldRunMonthlyReports(bud("2027-01-04T05:59:00"), null).run).toBe(false);
    expect(shouldRunMonthlyReports(bud("2027-01-04T06:00:00"), null)).toEqual({ run: true, month: "2027-01" });
  });

  it("az első munkanap előtt nem fut", () => {
    expect(shouldRunMonthlyReports(bud("2027-01-01T10:00:00"), null).run).toBe(false);
  });

  it("később a hónapban pótol, de hétvégén nem", () => {
    expect(shouldRunMonthlyReports(bud("2027-01-12T09:00:00"), null).run).toBe(true);
    expect(shouldRunMonthlyReports(bud("2027-01-09T09:00:00"), null).run).toBe(false); // szombat
  });

  it("ugyanabban a hónapban másodszor nem fut", () => {
    expect(shouldRunMonthlyReports(bud("2027-01-05T09:00:00"), "2027-01").run).toBe(false);
  });

  it("nyári időszámításnál is budapesti órával számol", () => {
    // 2027-06-01 kedd; 06:30 budapesti = 04:30 UTC
    expect(shouldRunMonthlyReports(bud("2027-06-01T06:30:00", 2), null).run).toBe(true);
    expect(shouldRunMonthlyReports(bud("2027-06-01T05:30:00", 2), null).run).toBe(false);
  });
});

describe("buildCoverLetterDraft", () => {
  const kpis = [
    { key: "spend", label: "Költés", value: 120000, prevValue: 100000, unit: "HUF" },
    { key: "impressions", label: "Megjelenés", value: 0 },
    { key: "clicks", label: "Kattintás", value: 500, prevValue: 500 },
    { key: "conversions", label: "Konverzió", value: 12 },
    { key: "sessions", label: "Munkamenet (GA4)", value: 900 },
  ];

  it("a hónapot és legfeljebb három nem nulla KPI-t ír ki", () => {
    const text = buildCoverLetterDraft({ periodLabel: "2026. december", kpis, demo: false });
    expect(text).toContain("2026. decemberi riportot");
    expect(text).toContain("Költés: 120");
    expect(text).toContain("+20% az előző időszakhoz képest");
    expect(text).toContain("az előző időszakkal azonos");
    expect(text).toContain("Konverzió: 12");
    expect(text).not.toContain("Megjelenés");
    expect(text).not.toContain("Munkamenet");
    expect(text).not.toContain("Mintaadat");
    expect(text.trimEnd().endsWith("[Név]")).toBe(true);
  });

  it("adat nélkül is értelmes, mintaadatnál figyelmeztet", () => {
    const text = buildCoverLetterDraft({ periodLabel: "2026. december", kpis: [], demo: true });
    expect(text.startsWith("[Mintaadat – ne küldd ki]")).toBe(true);
    expect(text).toContain("kevés mérési adat");
  });
});

describe("mergeRecipients", () => {
  it("a tulajdonost és a profil felhasználóit duplikáció nélkül adja", () => {
    expect(mergeRecipients("u1", ["u2", "u1"])).toEqual(["u1", "u2"]);
    expect(mergeRecipients(null, ["u2"])).toEqual(["u2"]);
  });
});

describe("classifyScheduledReports", () => {
  const now = new Date("2027-01-04T08:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it("kész vázlat mellé nem kell új", () => {
    expect(classifyScheduledReports([{ status: "failed", createdAt: ago(1000) }, { status: "rendered", createdAt: ago(10) }], now)).toEqual({ kind: "done" });
    expect(classifyScheduledReports([{ status: "delivered", createdAt: ago(10) }], now)).toEqual({ kind: "done" });
  });

  it("friss rendering = éppen fut; régi rendering sikertelen próbálkozás", () => {
    expect(classifyScheduledReports([{ status: "rendering", createdAt: ago(60_000) }], now)).toEqual({ kind: "in_progress" });
    expect(classifyScheduledReports([{ status: "rendering", createdAt: ago(STALE_RENDERING_MS + 1) }], now)).toEqual({ kind: "todo", failedAttempts: 1 });
  });

  it("a sikertelen próbálkozások száma, és feladás a korlátnál", () => {
    expect(classifyScheduledReports([], now)).toEqual({ kind: "todo", failedAttempts: 0 });
    expect(classifyScheduledReports([{ status: "failed", createdAt: ago(1) }, { status: "failed", createdAt: ago(1) }], now)).toEqual({ kind: "todo", failedAttempts: 2 });
    expect(classifyScheduledReports(Array.from({ length: 3 }, () => ({ status: "failed", createdAt: ago(1) })), now)).toEqual({ kind: "gave_up" });
  });
});

describe("kapcsoló és értesítés szövege", () => {
  it("az ütemező alapból ki van kapcsolva", () => {
    expect(isMonthlyReportSchedulerEnabled(undefined)).toBe(false);
    expect(isMonthlyReportSchedulerEnabled("")).toBe(false);
    expect(isMonthlyReportSchedulerEnabled("false")).toBe(false);
    expect(isMonthlyReportSchedulerEnabled(" TRUE ")).toBe(true);
  });

  it("mintaadatnál nem szólít kiküldésre", () => {
    expect(buildNotificationBody("2026. december", true)).toContain("Ne küldd ki");
    expect(buildNotificationBody("2026. december", true)).not.toContain("küldd ki az ügyfélnek.");
    expect(buildNotificationBody("2026. december", false)).toContain("küldd ki az ügyfélnek");
  });
});

type Store = Record<string, Array<{ status: string; createdAt: Date }>>;

function deps(overrides: Partial<MonthlyReportDeps> = {}, store: Store = { p2: [{ status: "rendered", createdAt: new Date() }] }): MonthlyReportDeps {
  return {
    now: () => bud("2027-01-04T07:00:00"),
    withLock: async (fn) => ({ acquired: true, value: await fn() }),
    listActiveProfileIds: vi.fn(async () => ["p1", "p2", "p3"]),
    isScheduleDisabled: vi.fn(async (id: string) => id === "p3"),
    listScheduledReports: vi.fn(async (id: string) => store[id] ?? []),
    generateDraft: vi.fn(async (id: string) => `r-${id}`),
    isDemoData: () => false,
    listRecipients: vi.fn(async () => ["u1", "u2"]),
    notify: vi.fn(async () => {}),
    ...overrides,
  };
}

describe("runMonthlyReports", () => {
  it("csak a hiányzó vázlatot készíti el, és értesít", async () => {
    const d = deps();
    const res = await runMonthlyReports(d);
    expect(res).toEqual({
      status: "done", from: "2026-12-01", to: "2026-12-31",
      created: 1, existing: 1, inProgress: 0, disabled: 1, failed: 0, gaveUp: 0, notified: 2,
    });
    expect(d.listActiveProfileIds).toHaveBeenCalledWith("2026-12-31");
    expect(d.generateDraft).toHaveBeenCalledTimes(1);
    expect(d.generateDraft).toHaveBeenCalledWith("p1", { from: "2026-12-01", to: "2026-12-31", label: "2026. december", monthKey: "2026-12" });
    expect(d.listScheduledReports).toHaveBeenCalledWith("p1", "2026-12-01", "2026-12-31");
    expect(d.notify).toHaveBeenCalledWith(expect.objectContaining({
      appUserId: "u1", profileId: "p1", title: MONTHLY_REPORT_NOTIFICATION_TITLE, actionUrl: "/riportok",
    }));
    expect(isMonthSettled(res)).toBe(true);
  });

  it("mintaadatnál a figyelmeztető értesítés megy ki", async () => {
    const d = deps({ isDemoData: () => true });
    await runMonthlyReports(d);
    expect(d.notify).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("mintaadatból") }));
  });

  it("egy profil hibája nem állítja meg a többit; a hónap nyitva marad az újrapróbáláshoz", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const d = deps({
      isScheduleDisabled: vi.fn(async () => false),
      listScheduledReports: vi.fn(async () => []),
      generateDraft: vi.fn(async (id: string) => { if (id === "p1") throw new Error("boom"); return `r-${id}`; }),
      listRecipients: vi.fn(async () => ["u1"]),
    });
    const res = await runMonthlyReports(d);
    expect(res).toMatchObject({ created: 2, failed: 1, notified: 2 });
    expect(d.notify).not.toHaveBeenCalledWith(expect.objectContaining({ profileId: "p1" }));
    expect(isMonthSettled(res)).toBe(false);
  });

  it("az utolsó sikertelen próbálkozás után hibaértesítés megy, utána feladja", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failedRow = () => ({ status: "failed", createdAt: new Date(0) });
    const store: Store = { p1: [failedRow(), failedRow()] };
    const d = deps({
      listActiveProfileIds: vi.fn(async () => ["p1"]),
      generateDraft: vi.fn(async () => { store.p1.push(failedRow()); throw new Error("boom"); }),
      listRecipients: vi.fn(async () => ["u1"]),
    }, store);
    const first = await runMonthlyReports(d);
    expect(first).toMatchObject({ failed: 1, notified: 1 });
    expect(d.notify).toHaveBeenCalledWith(expect.objectContaining({ title: MONTHLY_REPORT_FAILURE_TITLE }));
    const second = await runMonthlyReports(d);
    expect(second).toMatchObject({ failed: 0, gaveUp: 1, notified: 0 });
    expect(d.generateDraft).toHaveBeenCalledTimes(1);
    expect(isMonthSettled(second)).toBe(true);
  });

  it("éppen futó vázlat mellé nem indít újat", async () => {
    const d = deps({ listActiveProfileIds: vi.fn(async () => ["p1"]) }, { p1: [{ status: "rendering", createdAt: bud("2027-01-04T06:55:00") }] });
    const res = await runMonthlyReports(d);
    expect(res).toMatchObject({ inProgress: 1, created: 0 });
    expect(isMonthSettled(res)).toBe(false);
  });

  it("értesítési hiba után a következő profil még elkészül", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const d = deps({
      listActiveProfileIds: vi.fn(async () => ["p1", "p4"]),
      notify: vi.fn(async ({ profileId }) => { if (profileId === "p1") throw new Error("db"); }),
    });
    const res = await runMonthlyReports(d);
    expect(res).toMatchObject({ created: 2, failed: 0 });
    expect(d.generateDraft).toHaveBeenCalledWith("p4", expect.anything());
  });

  it("foglalt zárnál semmi nem fut", async () => {
    const d = deps({ withLock: async () => ({ acquired: false, reason: "busy" }) });
    expect(await runMonthlyReports(d)).toEqual({ status: "skipped", reason: "busy" });
    expect(d.listActiveProfileIds).not.toHaveBeenCalled();
  });
});

describe("createMonthlyTicker", () => {
  const done = { status: "done", from: "", to: "", created: 0, existing: 0, inProgress: 0, disabled: 0, failed: 0, gaveUp: 0, notified: 0 } as const;

  it("havonta egyszer fut, hibánál újrapróbál", async () => {
    const run = vi.fn<() => Promise<any>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...done, failed: 1 })
      .mockResolvedValueOnce(done);
    const tick = createMonthlyTicker(run);
    expect(await tick(bud("2027-01-04T05:00:00"))).toBeNull(); // ablakon kívül
    expect(run).not.toHaveBeenCalled();
    await tick(bud("2027-01-04T06:10:00")); // DB-hiba → null
    await tick(bud("2027-01-04T06:20:00")); // egy profil hibázott → nyitva marad
    await tick(bud("2027-01-04T06:30:00")); // újra, rendezett
    await tick(bud("2027-01-04T06:40:00")); // már lefutott
    expect(run).toHaveBeenCalledTimes(3);
    await tick(bud("2027-02-01T06:30:00")); // következő hónap
    expect(run).toHaveBeenCalledTimes(4);
  });
});
