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

## Felmérés (1/7, 2026-12-19)

A mai SEO-audit (`server/routers/seo.ts`) kódja alapján. A letöltés, a Cheerio-elemzés, a pontozás és az AI-hívás mind a `runAudit` mutáció egyetlen blokkjában fut.

### Területenként

| Terület | Mit nyer ki már | Mi hiányzik |
| --- | --- | --- |
| 1. SEO | Title és hossza, meta description és hossza, canonical, robots meta, OG-címkék, H1/H2/H3, szószám, belső és külső linkek, sitemap.xml, robots.txt, JSON-LD, `lang`, 4 aloldal címe és szószáma, törött linkek | Semmi a terv szerint. A `robots` meta értékét kiolvassa, de a `noindex`-et nem jelzi hibaként. |
| 2. CTA-k | Semmi. A linkeket csak belső/külső szerint osztja szét. | Gombok és gombszerű linkek (`button`, `input[type=submit]`, `a` gomb-osztállyal vagy `role=button`), a szövegük, a darabszám, és hogy az oldal elején (fejléc és első szakasz, DOM-sorrend szerint) van-e fő cselekvésre hívás. |
| 3. Tartalom érthetősége | Az első 5 H1 és 8 H2 szövege (a `h1Count` emiatt legfeljebb 5), title, description, szószám, a csak JavaScripttel megjelenő oldal felismerése | Az első képernyő szövege (a H1 és az utána jövő első bekezdés), jelek arra, kinek szól és mit kínál (pl. szolgáltatás- és célcsoport-szavak), a címsorok sorrendjének épsége. |
| 4. UX és bizalom | Semmi. A `tel:` és `mailto:` linkeket kifejezetten kihagyja. | Telefon, e-mail, cím; űrlapok (darab, mezőszám, címke nélküli mező); vélemények és referenciák (kulcsszavak, `Review`/`AggregateRating` JSON-LD); jogi oldalak linkjei (adatvédelem, ÁSZF, impresszum, süti); süti-értesítés. |
| 5. Technikai alapok | HTTPS, viewport, charset, favicon, PageSpeed mobil és asztali (pontszám, LCP, CLS, INP, TTFB, FCP), alt szöveg nélküli képek, sitemap, robots.txt, törött linkek, letöltési idő és méret | `noindex` mint indexelhetőségi hiba; HTTP→HTTPS átirányítás. A többi megvan. |

### Pontozás

- A mai pontszám: 100 − 15 × kritikus − 5 × figyelmeztetés (az info szintű hiba nem számít), és ha van PageSpeed-adat, 60% ez + 40% mobil PageSpeed. Egy szám, területek nélkül, státusz (Erős/Figyelendő/Javítandó) nincs.
- A mobil PageSpeed kétszer hat: a gyenge mobil pontszám és a magas CLS hibaként is levon, aztán 40%-kal is beszámít. A 4/7-es pontozásnál ezt egy helyre kell tenni.
- A terv szerint „ugyanarra az oldalra mindig ugyanaz”. A PageSpeed, a törött linkek, a sitemap.xml és a robots.txt lekérése viszont futásonként változhat. Javaslat: a területi pontszám csak a letöltött HTML-ből és a mért adatokból számoljon, tiszta függvényben. A mintaoldal-tesztek a mért adatokat rögzített bemenetként kapják.
- Az AI ma két szabad szöveges választ ad (`aiInsights`, `aiRecommendations`), bizonyíték-hivatkozás nélkül. A pontszámot nem írja felül, ez marad.

### Tesztelhetőség

A kinyerés ma nem hívható hálózat nélkül, mert a mutáció belsejében van. A 2/7 és a 3/7 előfeltétele egy tiszta `extractSignals(html, url)` függvény, amely a mai kinyerést és az új jeleket is visszaadja. A hálózati részek (PageSpeed, sitemap, robots.txt, aloldalak, linkellenőrzés) kívül maradnak, és a pontozó paraméterként kapja őket.

### Kell-e sémaváltozás?

**Nem.** A `seo_audits.report` JSON-oszlop, az alakját csak a TypeScript-típus (`$type`) rögzíti. Az öt terület eredménye (pontszám, státusz, bizonyítékok, javítások) új mezőként belefér, például `report.marketing`. A régi auditok ezt a mezőt nem tartalmazzák, a felületnek ezt kezelnie kell.

Egy döntés kell az 5/7 előtt: a `seo_audits.score` oszlop maradjon a SEO-pontszám (a régi auditok listája így összevethető marad), az összpontszám pedig a `report.marketing`-ben legyen. Ez a javaslat, mert így a meglévő sorok jelentése nem változik.

### Más megállapítások

- A PDF-motor (`server/reports/pdf.ts`) a havi riport tartalmi modelljére (`content.ts`) épül. A 6/7-hez az audit saját blokklistája kell, a betűk és az oldalrajzolás újrahasználható.
- Az AI ma két egymás utáni hívás. A 7/7-nél egy strukturált (JSON) hívás elég, bizonyíték-azonosítókkal.
- A 2 perces cél ma nem garantált. A lépések egymás után futnak, csak a mobil és az asztali PageSpeed megy egyszerre. Az AI előtt a legrosszabb eset kb. 75 másodperc (fő oldal 15, sitemap és robots.txt 5, PageSpeed 30, aloldalak 15, linkek 5+5). A két AI-hívásnak nincs időkorlátja. A 7/7-ben egy hívás kell, időkorláttal.

## Pontozás (4/7, 2026-12-20)

`server/marketingAudit/score.ts`, tiszta függvény: `scoreMarketingAudit(signals, measured)`. A `runAudit` az eredményt a `report.marketing`-be menti, a `seo_audits.score` oszlop marad a SEO-pontszám.

- Minden terület 100-ról indul, minden hiba pontot von le, és egy bizonyítékot ad (`id`, cím, mit találtunk, levont pont).
- Státusz: 80-tól Erős, 50-től Figyelendő, alatta Javítandó. Az összpontszám az öt terület átlaga.
- Egy szabály csak egy területen számít. A mobil PageSpeed, a sitemap, a robots.txt, a `noindex` és a törött linkek csak a technikai alapoknál.
- A nem mért adat (`null`, pl. a PageSpeed nem futott le) nem von le pontot.
- Ha az oldal tartalma csak JavaScripttel jelenik meg, a cselekvésre hívás és a bizalom területe „nem mértük” (`measured: false`, `score: null`), és kimarad az összpontszámból.
- A mintaoldalak elvárt pontszáma: `server/marketing-audit-score.test.ts`.
- A SEO-terület saját szabálykészlet, nem a régi SEO-pontszám (az a `score` oszlopban marad). Az 5/7 felületén a kettőt meg kell különböztetni.
- Még hiányzik: a tartalom érthetőségéhez az első képernyő szövege és a „kinek szól, mit kínál” jelek. Ma ez a terület a főcímre, a szószámra és az alcímekre épül.

## Riportnézet (5/7, 2026-12-20)

Sémaváltozás nem kellett, a nézet a `report.marketing`-ből dolgozik.

- `server/marketingAudit/report.ts`, tiszta függvények: `topFixes(marketing)` a legtöbb pontot levonó legfeljebb 5 hiba (holtversenyben a terület, azon belül a hiba sorrendje), `readMarketingScore(report)` a mentett audit ellenőrzött kiolvasása. A régi audit, a pontozás hibája miatti `null`, az ismeretlen verzió és a sérült adat `null`-t ad. A PDF-export (6/7) is ezeket használja majd.
- Felület: `client/src/components/MarketingAuditReport.tsx` a SEO-audit oldalán, a fejléckártya alatt. Összpontszám státusszal, a legfontosabb javítások bizonyítékkal, az öt terület blokkja a levonásokkal. A nem mért terület „Nem mértük” jelzést kap.
- A régi pontszám körén „Régi SEO-pontszám” felirat van, hogy ne keveredjen a marketing-audit SEO-területével, az előzménylistában a kettő külön látszik. Régi auditnál a nézet jelzi, hogy újrafuttatással jön meg a marketing-pontszám.

## PDF-export (6/7, 2026-12-20)

- `server/marketingAudit/pdf.ts`: a mentett pontozásból a havi riport közös tartalmi modelljét (`ReportContent`) állítja össze. A meglévő PDF-motor (`renderContentPdf` a `server/reports/pdf.ts`-ben) rajzolja ki ugyanazzal a betűvel, tördeléssel, fejléccel és oldalszámmal.
- Szerkezet: Összegzés (összpontszám, területi táblázat), A legfontosabb javítások (ugyanaz a `topFixes`, mint a felületen), majd az öt terület a levonásokkal és a bizonyítékokkal.
- Arculat: a G2A logója („from Great to Awesome”) az első oldalon, G2A-kék (#2150CB, a jel színe) címek. A logó base64-ben be van ágyazva (`brandLogo.ts`, újragenerálás: `node scripts/gen-audit-logo.mjs`). A havi riport változatlanul logó nélkül készül.
- Végpont: `seo.exportAuditPdf({ id })`. Betölti az auditot, és az audit saját profilján ellenőrzi a jogosultságot. Régi auditnál érthető hibát ad. Nincs új mérés és AI-hívás. A felületen a „PDF letöltése” gomb a marketing-audit fejlécében van.

## AI-javaslatok (7/7, 2026-12-20)

- `server/marketingAudit/aiSuggestions.ts`: egy strukturált (JSON-séma) hívás a meglévő `invokeLLM`-en át, 30 másodperces időkorláttal, a régi SEO-elemzéssel párhuzamosan.
  - A modell csak a mért területek bizonyítékait kapja (legfeljebb 12, fontossági sorrendben), pontszám nélkül.
  - Hibátlan oldalnál nincs AI-hívás. Hibánál vagy időtúllépésnél a riport AI-javaslatok nélkül készül el (`report.marketingAi: null`).
- `server/marketingAudit/suggestions.ts`, tiszta ellenőrzés:
  - Csak a modellnek elküldött, mért bizonyítékra lehet hivatkozni, és egy bizonyítékra csak egy javaslat jut. Legfeljebb 5 javaslat marad.
  - A javaslatban minden számnak, webcímnek, domainnek és e-mail-címnek szerepelnie kell a hivatkozott bizonyíték saját szövegében. Az oldalról idézett rész („…” között vagy kettőspont után) nem számít, mert az promptinjekció lehet. Ami nem felel meg, kimarad.
  - A modell így nem találhat ki számot, webcímet és elérhetőséget. A betűvel írt számot, a cégnevet és az eredményígéretet csak a rendszerprompt tiltja.
  - A modellnek küldött bizonyíték legfeljebb 300 karakter. A rendszerprompt kimondja, hogy az idézett oldalszöveg csak adat.
  - Kiolvasáskor (felület, PDF) a mentett javaslatokat újra ellenőrzi.
- Tudatos eltérés a felméréstől: a régi SEO-elemzés két hívása egyelőre marad, a javaslat egy harmadik, párhuzamos hívás. Auditonként így eggyel több fizetős hívás van, cserébe a régi „AI elemzés” fül változatlan. A 30 másodperces időkorlát a várakozást zárja le, a mögöttes kérést nem szakítja meg.
- A pontszámot az AI nem látja és nem írja felül. A javaslatok a `report.marketingAi`-ba kerülnek, külön a `report.marketing`-től.
- Felület és PDF: „Javaslatok” szakasz a legfontosabb javítások után. Megjelenik rajta, hogy AI írta, és hogy melyik hibára épül.
- Ellenőrzés az öt mintaoldalon:
  - `server/marketing-audit-ai.test.ts` hamis modellel futtatja. A becsületes válasz megmarad. A kitalált állítás kimarad: ismeretlen hivatkozás, kitalált szám, webcím, e-mail-cím és ismétlés.
  - Élő ellenőrzés a valódi modellel: `pnpm audit:ai-check`. Fizetős és kulcsot kér, ezért nem fut a CI-ban.
- Élesítéskor: a javaslatokat az a modell írja, amelyiket az `LLM_PROVIDER` beállít (lásd `docs/anthropic-claude-switch.md`).
