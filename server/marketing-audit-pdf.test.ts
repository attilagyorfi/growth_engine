/**
 * Marketing-audit 6/7 – G2A-arculatú PDF-export.
 *
 * A tartalmat a kirajzolt sorokon ellenőrizzük (a subsetelt betű miatt a nyers
 * bájtokban nincs kereshető szöveg), a jogosultságot a tRPC-hívón.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";

/** Az oldalra beágyazott képek (XObject) száma. */
function imageCount(doc: PDFDocument, pageIndex: number): number {
  const xo = doc.getPage(pageIndex).node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  return xo ? xo.keys().length : 0;
}

vi.mock("./db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./db")>();
  return { ...actual, getProfileById: vi.fn(), getSeoAuditById: vi.fn() };
});

import * as db from "./db";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { extractSignals } from "./marketingAudit/signals";
import { scoreMarketingAudit, type MarketingScore, type MeasuredInputs } from "./marketingAudit/score";
import { AUDIT_FIXTURES, loadFixtureHtml } from "./marketingAudit/fixtures";
import { topFixes } from "./marketingAudit/report";
import { G2A_LOGO_PNG_BASE64 } from "./marketingAudit/brandLogo";
import {
  auditDateIso,
  auditPdfFileName,
  buildAuditPdfContent,
  buildAuditPdfWithLayout,
  NO_FIXES_TEXT,
  NOT_MEASURED_TEXT,
} from "./marketingAudit/pdf";
import { buildReportPdfWithLayout } from "./reports/pdf";

const GOOD_MEASURED: MeasuredInputs = {
  hasSitemap: true,
  hasRobotsTxt: true,
  pageSpeedMobile: { performanceScore: 90, cls: 0.02 },
  brokenLinkCount: 0,
  jsRendered: false,
};

function scoreOf(id: string, measured: MeasuredInputs = GOOD_MEASURED): MarketingScore {
  const f = AUDIT_FIXTURES.find(x => x.id === id)!;
  return scoreMarketingAudit(extractSignals(loadFixtureHtml(f.id), f.url), measured);
}

const CREATED = new Date("2026-12-19T23:30:00Z"); // Budapesten már december 20.
const input = (id: string, measured?: MeasuredInputs) => ({
  clientName: "Űrhajó és Ősz Kft.",
  url: "https://pelda.hu/",
  createdAt: CREATED,
  marketing: scoreOf(id, measured),
});

const joined = (lines: { text: string }[]) => lines.map(l => l.text).join(" ");

describe("marketing-audit PDF – tartalom", () => {
  it("dátum budapesti idő szerint, biztonságos fájlnév", () => {
    expect(auditDateIso(CREATED)).toBe("2026-12-20");
    expect(auditDateIso("2026-07-01T10:00:00Z")).toBe("2026-07-01");
    expect(auditDateIso("nem dátum")).toBe("");
    expect(auditPdfFileName("Űrhajó és Ősz Kft.", CREATED)).toBe("marketing-audit-urhajo-es-osz-kft-2026-12-20.pdf");
    expect(auditPdfFileName("!!!", CREATED)).toBe("marketing-audit-ugyfel-2026-12-20.pdf");
  });

  it("szerkezet: Összegzés, javítások, majd az öt terület", () => {
    const c = buildAuditPdfContent(input("leadgyujto-szolgaltatas"));
    expect(c.title).toBe("Marketing-audit");
    expect(c.periodLine).toBe("Vizsgált oldal: https://pelda.hu/ · 2026. 12. 20.");
    expect(c.pageHeader).toBe("Űrhajó és Ősz Kft. · Marketing-audit · 2026. 12. 20.");
    expect(c.demoNotice).toBeNull();
    expect(c.sections.map(s => s.title)).toEqual([
      "Összegzés",
      "A legfontosabb javítások",
      "SEO: 75/100 · Figyelendő",
      "Cselekvésre hívás: 100/100 · Erős",
      "Tartalom érthetősége: 70/100 · Figyelendő",
      "UX és bizalom: 50/100 · Figyelendő",
      "Technikai alapok: 70/100 · Figyelendő",
    ]);
    const table = c.sections[0].blocks.find(b => b.kind === "table");
    expect(table).toEqual({
      kind: "table",
      header: ["Terület", "Eredmény"],
      rows: [
        ["SEO", "75/100 · Figyelendő"],
        ["Cselekvésre hívás", "100/100 · Erős"],
        ["Tartalom érthetősége", "70/100 · Figyelendő"],
        ["UX és bizalom", "50/100 · Figyelendő"],
        ["Technikai alapok", "70/100 · Figyelendő"],
      ],
    });
    expect(c.sections[0].blocks[0]).toEqual({ kind: "paragraph", text: expect.stringContaining("Összpontszám: 73/100 · Figyelendő") });
  });

  it("a javítások a riportnézettel azonos sorrendben, bizonyítékkal", () => {
    const m = scoreOf("hianyos-marketing");
    const c = buildAuditPdfContent({ ...input("hianyos-marketing"), marketing: m });
    const subheadings = c.sections[1].blocks.filter(b => b.kind === "subheading").map(b => (b as { text: string }).text);
    expect(subheadings).toEqual(topFixes(m).map((f, i) => `${i + 1}. ${f.title}`));
    const first = topFixes(m)[0];
    expect(c.sections[1].blocks[1]).toEqual({ kind: "paragraph", text: `${first.areaLabel} · −${first.points} pont. ${first.evidence}` });
  });

  it("minden levonás bizonyítéka bekerül a terület szakaszába", () => {
    const m = scoreOf("vekony-blogcikk");
    const c = buildAuditPdfContent({ ...input("vekony-blogcikk"), marketing: m });
    m.areas.forEach((a, i) => {
      const bullets = c.sections[2 + i].blocks.filter(b => b.kind === "bullet").map(b => (b as { text: string }).text);
      expect(bullets).toEqual(a.findings.map(f => `${f.title} (−${f.points} pont): ${f.evidence}`));
    });
  });

  it("hibátlan oldal: nincs javítanivaló, a területeken nincs hiba", () => {
    const c = buildAuditPdfContent(input("novekedesi-ugynokseg"));
    expect(c.sections[1].blocks).toEqual([{ kind: "paragraph", text: NO_FIXES_TEXT }]);
    for (const s of c.sections.slice(2)) expect(s.blocks).toEqual([{ kind: "paragraph", text: "Nem találtunk hibát." }]);
  });

  it("nem mért terület: „Nem mértük”, és jelzés az összegzésben", () => {
    const c = buildAuditPdfContent(input("vekony-blogcikk", { ...GOOD_MEASURED, jsRendered: true }));
    expect(c.sections.map(s => s.title)).toContain("Cselekvésre hívás: Nem mértük");
    const cta = c.sections.find(s => s.title.startsWith("Cselekvésre hívás"))!;
    expect(cta.blocks).toEqual([{ kind: "note", text: NOT_MEASURED_TEXT }]);
    expect(c.sections[0].blocks).toContainEqual({ kind: "note", text: "2 területet nem mértünk, az nem számít bele az összpontszámba." });
  });
});

describe("marketing-audit PDF – kirajzolás", () => {
  it("érvényes PDF, a szöveg a szedéstükörben, ékezetekkel", async () => {
    const { buffer, layout } = await buildAuditPdfWithLayout(input("hianyos-marketing"));
    expect(buffer.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const doc = await PDFDocument.load(buffer);
    expect(doc.getPageCount()).toBe(layout.pageCount);
    expect(doc.getTitle()).toBe("Űrhajó és Ősz Kft. – marketing-audit (2026. 12. 20.)");
    const text = joined(layout.lines);
    expect(text).toContain("Marketing-audit");
    expect(text).toContain("A legfontosabb javítások");
    expect(text).toContain("Terület");
    for (const l of layout.lines) {
      expect(l.x).toBeGreaterThanOrEqual(layout.marginLeft - 0.01);
      expect(l.x + l.width).toBeLessThanOrEqual(layout.marginLeft + layout.contentWidth + 0.01);
    }
  });

  it("a G2A-logó az első oldalon van, a cím alatta", async () => {
    const { buffer, layout } = await buildAuditPdfWithLayout(input("webshop-termekoldal"));
    const doc = await PDFDocument.load(buffer);
    expect(imageCount(doc, 0)).toBe(1);
    for (let i = 1; i < doc.getPageCount(); i++) expect(imageCount(doc, i)).toBe(0);
    const title = layout.lines.find(l => l.text === "Marketing-audit" && l.bold)!;
    expect(title.page).toBe(1);
    // A logó (96 pt széles, kb. 54 pt magas) a cím fölött van.
    expect(title.y).toBeLessThan(841.89 - 64 - 54);
  });

  it("a beágyazott logó megegyezik a márka PNG-jével", () => {
    const png = readFileSync(join("client", "public", "brand", "logo", "g2a-logo-dark.png"));
    expect(Buffer.from(G2A_LOGO_PNG_BASE64, "base64").equals(png)).toBe(true);
  });

  it("a havi riport továbbra is logó nélkül készül", async () => {
    const { buffer } = await buildReportPdfWithLayout({
      clientName: "Ügyfél Kft.", periodFrom: "2026-10-01", periodTo: "2026-10-31",
      summaryData: { kpis: [], byPlatform: [] }, aiSummary: null, demo: false,
    });
    const doc = await PDFDocument.load(buffer);
    expect(imageCount(doc, 0)).toBe(0);
  });
});

// ─── tRPC: seo.exportAuditPdf ─────────────────────────────────────────────────

type AppUser = NonNullable<TrpcContext["appUser"]>;

function ctxFor(overrides: Partial<AppUser>): TrpcContext {
  const appUser = {
    id: "user-a", email: "a@example.test", name: "A", role: "user", subscriptionPlan: "free",
    onboardingCompleted: true, profileId: "profile-a", active: true,
    createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date(),
    ...overrides,
  } as AppUser;
  return {
    appUser,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => {}, cookie: () => {} } as unknown as TrpcContext["res"],
  };
}

const getSeoAuditById = vi.mocked(db.getSeoAuditById);
const getProfileById = vi.mocked(db.getProfileById);

function auditRow(profileId: string, report: unknown) {
  return { id: "audit-1", profileId, url: "https://pelda.hu/", status: "done", score: 80, report, createdAt: CREATED } as never;
}

describe("seo.exportAuditPdf", () => {
  beforeEach(() => {
    getSeoAuditById.mockReset();
    getProfileById.mockReset();
  });

  it("saját audit: PDF jön a fájlnévvel", async () => {
    getSeoAuditById.mockResolvedValue(auditRow("profile-a", { marketing: scoreOf("leadgyujto-szolgaltatas") }));
    getProfileById.mockResolvedValue({ id: "profile-a", appUserId: "user-a", name: "Ügyfél Kft." } as never);
    const res = await appRouter.createCaller(ctxFor({})).seo.exportAuditPdf({ id: "audit-1" });
    expect(res.fileName).toBe("marketing-audit-ugyfel-kft-2026-12-20.pdf");
    expect(res.mimeType).toBe("application/pdf");
    expect(Buffer.from(res.base64, "base64").subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("idegen profil auditja: FORBIDDEN", async () => {
    getSeoAuditById.mockResolvedValue(auditRow("profile-b", { marketing: scoreOf("leadgyujto-szolgaltatas") }));
    getProfileById.mockResolvedValue({ id: "profile-b", appUserId: "user-b", name: "Más Kft." } as never);
    await expect(appRouter.createCaller(ctxFor({})).seo.exportAuditPdf({ id: "audit-1" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("nem létező audit: NOT_FOUND", async () => {
    getSeoAuditById.mockResolvedValue(undefined);
    await expect(appRouter.createCaller(ctxFor({})).seo.exportAuditPdf({ id: "nincs" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("régi audit marketing-pontszám nélkül: BAD_REQUEST érthető üzenettel", async () => {
    getSeoAuditById.mockResolvedValue(auditRow("profile-a", { issues: [] }));
    await expect(appRouter.createCaller(ctxFor({})).seo.exportAuditPdf({ id: "audit-1" }))
      .rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("Futtasd újra") });
  });

  it("profilnév nélkül a vizsgált címet használja", async () => {
    getSeoAuditById.mockResolvedValue(auditRow("profile-a", { marketing: scoreOf("novekedesi-ugynokseg") }));
    getProfileById.mockResolvedValue(undefined);
    const res = await appRouter.createCaller(ctxFor({})).seo.exportAuditPdf({ id: "audit-1" });
    expect(res.fileName).toBe("marketing-audit-https-pelda-hu-2026-12-20.pdf");
  });
});
