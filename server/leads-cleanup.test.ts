/**
 * G0: a leads tábla törlése (0029) a hírlevél-feliratkozók megtartásával.
 * Adatbázis nélkül: a migráció szerkezetét és a sorrendet ellenőrizzük,
 * valamint hogy az értékesítési végpontok már nem léteznek.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseStatements } from "../scripts/migrate-db.mjs";
import { appRouter } from "./routers";
import { PROFILE_OWNED_TABLES } from "./db";
import * as schema from "../drizzle/schema";

const sql = readFileSync("drizzle/0029_drop_leads.sql", "utf8");
const statements: string[] = parseStatements(sql);

describe("0029_drop_leads migráció", () => {
  it("három utasítás: tábla, másolás, törlés – ebben a sorrendben", () => {
    expect(statements).toHaveLength(3);
    expect(statements[0]).toMatch(/CREATE TABLE IF NOT EXISTS `newsletter_subscribers`/);
    expect(statements[1]).toMatch(/^.*INSERT IGNORE INTO `newsletter_subscribers`/s);
    expect(statements[2]).toMatch(/^DROP TABLE IF EXISTS `leads`$/);
  });

  it("az e-mail egyedi, így a másolás és az újrafuttatás nem duplikál", () => {
    expect(statements[0]).toMatch(/UNIQUE\(`email`\)/);
  });

  it("csak a hírlevél-feliratkozókat másolja", () => {
    expect(statements[1]).toMatch(/FROM `leads`/);
    expect(statements[1]).toMatch(/LOWER\(TRIM\(`email`\)\)/);
    expect(statements[1]).toMatch(/`source` = 'regisztráció' OR `company` = 'Hírlevél feliratkozó'/);
  });

  it("más táblát nem töröl", () => {
    const drops = statements.filter((s) => /\bDROP\b/i.test(s.replace(/^--.*$/gm, "")));
    expect(drops).toEqual(["DROP TABLE IF EXISTS `leads`"]);
  });

  it("szerepel a journalban", () => {
    const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8"));
    expect(journal.entries.map((e: any) => e.tag)).toContain("0029_drop_leads");
  });
});

describe("séma és végpontok", () => {
  it("a leads/outbound/inbound séma eltűnt, a newsletterSubscribers megvan", () => {
    expect((schema as any).leads).toBeUndefined();
    expect((schema as any).outboundEmails).toBeUndefined();
    expect((schema as any).inboundEmails).toBeUndefined();
    expect(schema.newsletterSubscribers).toBeDefined();
  });

  it("a leads.* tRPC-végpontok már nem léteznek", () => {
    const paths = Object.keys((appRouter as any)._def.procedures);
    expect(paths.some((p) => p.startsWith("leads."))).toBe(false);
  });

  it("a profiltörlés listája nem hivatkozik törölt táblára", () => {
    for (const name of PROFILE_OWNED_TABLES) {
      expect((schema as any)[name], name).toBeDefined();
    }
  });
});
