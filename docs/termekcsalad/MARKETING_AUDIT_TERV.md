# Marketing-audit a Growth Engine-ben

Döntés (2026-12-19, Attila): a régi Marketing Audit Copilot nem önálló alkalmazásként épül újra. A Growth Engine meglévő SEO-auditja (`server/routers/seo.ts`, `client/src/pages/SeoAudit.tsx`) bővül teljes marketing-auditra. A régi kód elveszett, csak a terv maradt meg a `attilagyorfi/marketing-audit-copilot` README-jében.

## Cél

Egy URL-ből 2 percen belül pontozott, bizonyítékokkal alátámasztott audit, amit a G2A csapata futtat, és az ügyfél G2A-arculatú PDF-ben kap meg.

## Mit tud már a SEO-audit

- HTML-elemzés Cheerióval, PageSpeed Insights (Core Web Vitals, mobil és asztali), legfeljebb 5 oldal bejárása, törött linkek.
- AI-értékelés és javaslatok, az auditok mentése profilonként (`runAudit`, `getAudits`, `deleteAudit`).

## Mi kell még

Öt pontozott terület, mindegyik `Strong`, `Watch` vagy `Needs attention` státusszal. Felületen magyarul: Erős, Figyelendő, Javítandó.

1. SEO: a mai audit, változatlanul.
2. CTA-k érthetősége: van-e jól látható fő cselekvésre hívás, és hány van.
3. Tartalom érthetősége: címsorok, első képernyő, kinek szól és mit kínál.
4. UX és bizalom: elérhetőség, űrlapok, referenciák, vélemények, jogi oldalak.
5. Technikai alapok: sebesség, mobil, HTTPS, indexelhetőség, alt szövegek.

A pontozás szabályalapú, ugyanarra az oldalra mindig ugyanaz. Az AI nem írja felül a pontszámot. Minden AI-javaslat egy kinyert bizonyítékra hivatkozik.

## Döntések

| Kérdés | Döntés |
| --- | --- |
| AI | Claude, a meglévő `invokeLLM`-en keresztül |
| Felhasználó | A G2A csapata futtatja, az ügyfél a kész riportot kapja |
| PDF | Igen, G2A-arculattal, a meglévő riportmotorral |
| Régi kód | Nincs, a README-ből indulunk |

## Tesztek

Öt mintaoldal fixture-ként, hálózat nélkül: növekedési ügynökség, hiányos marketing, webshop-termékoldal, leadgyűjtő szolgáltatás, vékony blogcikk. Mindegyikre rögzített elvárt pontszám és státusz.

## Nincs benne

Fizetés, ügyfélfiók, versenytárs-összevetés, 5 oldalnál nagyobb bejárás.
