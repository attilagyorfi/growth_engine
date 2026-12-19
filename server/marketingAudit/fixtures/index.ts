/**
 * Marketing-audit – az öt mintaoldal, hálózat nélküli tesztekhez.
 *
 * Kitalált cégek és `.example` címek, valódi ügyféladat nincs bennük.
 * A 3/7 (új jelek) és a 4/7 (pontozás) ugyanezekre rögzít elvárást.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

export type AuditFixture = {
  /** Rövid azonosító, egyben a HTML-fájl neve. */
  id: string;
  /** Mit képvisel a mintaoldal. */
  label: string;
  /** A cím, amelyről „letöltöttük” (a linkek feloldásához és a HTTPS-hez). */
  url: string;
};

export const AUDIT_FIXTURES: readonly AuditFixture[] = [
  { id: "novekedesi-ugynokseg", label: "Növekedési ügynökség, rendezett főoldal", url: "https://lendulet-ugynokseg.example/" },
  { id: "hianyos-marketing", label: "Hiányos marketing, régi céges oldal", url: "http://kovacs-kft.example/" },
  { id: "webshop-termekoldal", label: "Webshop-termékoldal", url: "https://agyagmuhely.example/termek/festett-bogre-350" },
  { id: "leadgyujto-szolgaltatas", label: "Leadgyűjtő szolgáltatási oldal", url: "https://napfeny-energia.example/ajanlat" },
  { id: "vekony-blogcikk", label: "Vékony blogcikk", url: "https://kisvallalkozo-blog.example/blog/instagram-tippek" },
];

export function loadFixtureHtml(id: string): string {
  return readFileSync(path.join(import.meta.dirname, `${id}.html`), "utf8");
}
