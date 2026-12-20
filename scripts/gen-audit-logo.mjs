/**
 * G2A Growth Engine – a marketing-audit PDF logójának beágyazása (6/7)
 *
 * A client/public/brand/logo/g2a-logo-dark.png fájlból generálja a
 * server/marketingAudit/brandLogo.ts modult (base64), ugyanúgy, mint a
 * riport betűit (scripts/gen-report-fonts.mjs): így a logó az esbuild-bundle
 * és a vitest számára is fájlrendszer-útvonal nélkül elérhető.
 *
 * Futtatás a logó cseréje után:  node scripts/gen-audit-logo.mjs
 * (a server/marketing-audit-pdf.test.ts ellenőrzi, hogy a modul és a PNG egyezik).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const source = join("client", "public", "brand", "logo", "g2a-logo-dark.png");
const b64 = readFileSync(source).toString("base64");
writeFileSync(
  join("server", "marketingAudit", "brandLogo.ts"),
  [
    "// GENERÁLT FÁJL – ne szerkeszd kézzel. Forrás: client/public/brand/logo/g2a-logo-dark.png,",
    "// újragenerálás: node scripts/gen-audit-logo.mjs.",
    "",
    "/** A G2A logója („from Great to Awesome”, sötét, világos háttérre) (PNG, base64). */",
    "export const G2A_LOGO_PNG_BASE64 =",
    `  "${b64}";`,
    "",
  ].join("\n"),
);
console.log("[gen-audit-logo] server/marketingAudit/brandLogo.ts kész");
