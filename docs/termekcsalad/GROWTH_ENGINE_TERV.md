# G2A Growth Engine – fejlesztési terv

Állapot: 2026-10-15 · Gazda: Győrfi Attila
Párterv: `SOCIAL_HUB_TERV.md` (ugyanebben a mappában) – az **integrációs szerződés** ott van. Élő változat: https://claude.ai/code/artifact/94b0ce6b-a24f-4e00-90bf-0c2107e0bcfc

A Growth Engine a G2A termékcsalád tervező és elemző rétege: stratégia, tartalomtervezés, Google-adat és havi riport. **Nem publikál.** A kész vázlatokat a Social Hubba küldi, a közösségi adatot onnan kapja.

## Szerep és határvonal

Szabály: **közösségi platform és Meta = Social Hub; stratégia, Google- és webes adat = Growth Engine.** A Growth Engine-ből emiatt kikerül minden, ami közösségi fiókhoz nyúl.

| Modul | Döntés | Indoklás |
| --- | --- | --- |
| Onboarding, cégelemzés, stratégia + verziók | Marad, ez a mag | Ez a különbség a Social Hubhoz és a sima ChatGPT-hez képest |
| Tartalom Stúdió, AI-író, kampányok | Marad, tervező eszközként | A kimenete vázlat, ami a Social Hubba megy |
| Riportok | Marad, prioritás | Ma minden adat mock; ez lesz a legnagyobb üzleti érték |
| SEO-audit | Marad | Webes adat, a Growth Engine területe |
| Copilot | Marad | A stratégiát és a riportot látja, ott hasznos |
| Közösségi OAuth (FB, IG, TikTok), Meta-app | Kivezetendő | A Social Hub Meta-appja az egyetlen |
| LinkedIn OAuth és publikálás | Kivezetendő, de csak a Social Hub LinkedIn-adaptere után | Addig ez az egyetlen működő LinkedIn-publikálás |
| Percenkénti időzítő, „Közzétesz most” | Kivezetendő | A Social Hub workere megbízhatóbb |
| Leads / outbound táblák | Törlendő | Nincs hozzá felület, az útvonalak már átirányítanak |
| HeyGen-videó, hírlevél | Befagyasztva | Nem a fő érték, karbantartást visz |

## Közös ütemterv

Egy fejlesztő, ezért egyszerre egy termék fázisa aktív. Kivétel az első hónap: a Social Hub F0 főleg Meta-várakozás, ez alatt a Growth Engine takarítása fut.

| Időszak | Fázis |
| --- | --- |
| 2026. okt 15 – nov 15 | SH F0 · Éles Meta  ∥  **GE G0 · Takarítás** |
| 2026. nov 16 – dec 20 | SH F1 · LinkedIn + API v1 (erre épül a GE G1 és G2) |
| 2027. jan 4 – jan 31 | **GE G1 · Valós adat, riport** |
| 2027. február | SH F2 · Ügynökségi mélység |
| 2027. március | **GE G2 · Integráció és kivezetés** |
| 2027. április | SH F3 · Portál, Meta Ads |
| 2027. május | **GE G3 · Zárt kör** |
| 2027. június | SH F4 · TikTok, pilot |

Ha egy kapu csúszik, az utána következő fázisok is csúsznak, nem párhuzamosítunk.

## Integráció: a Social Hub API használata

A Growth Engine a Social Hub `/api/v1` API-jának kliense. A végpontok pontos listája a `SOCIAL_HUB_TERV.md` „Integrációs szerződés” részében van; itt az áll, amit a Growth Engine oldalán kell megépíteni.

- **Kapcsolat beállítása.** Beállítások → Integrációk → Social Hub: API-kulcs és webhook-titok, titkosítva tárolva (a meglévő `tokenCrypto` mintájára).
- **Ügyfél-párosítás.** A `client_profiles` tábla új `external_ref` mezőt kap; a párosítás a Social Hub `GET /clients` listájából választható.
- **„Küldés a Social Hubba” gomb.** A Tartalom Stúdióban, a naptárban és a Copilot-javaslatoknál a „Közzétesz most” és az ütemezés helyére kerül. Egy poszt vagy egy teljes hónap megy `POST /drafts`-szal, idempotencia-kulccsal.
- **Állapot visszafelé.** Webhook-fogadó (`/api/social-hub/webhook`): `post.approved`, `post.changes_requested`, `post.published`, `post.failed`. A Social Hub-állapot külön tárolódik és jelvényként látszik; a `content_posts` állapotát csak a `post.published` írja, hogy a kivezetésig élő régi publikáló ne induljon el tőle.
- **AI-memória.** A jóváhagyott és visszaküldött posztok (az ügyfél megjegyzésével) betáplálják az `ai_memories` táblát.
- **Márkaprofil.** A márka-DNS, a márkahang, a tiltott/kötelező kifejezések és a pillérek mentéskor `PUT /brand-profile`-lal mennek át. A Social Hub ezekkel blokkolja a szabálysértő posztot.
- **Metrikák.** A riport-szinkron a közösségi (FB, IG, LinkedIn, később Meta Ads) adatot `GET /metrics`-szel kéri le, a `report_metrics` táblába írja, a Google-adat mellé.

## Fejlesztési fázisok

### G0 – Takarítás és határ (2026. október 15. – november 15.)

- [x] A Growth Engine Meta-appja nem megy App Review-ra; FB/IG/TikTok csatlakozás kikapcsolva kapcsolóval (a kód a G2 végéig marad)
- [x] Manus-maradványok törlése: `manus` LLM-ág, OAuth-bridge `users` tábla, `.manus` mappák, `__manus__` asset
- [x] Leads/outbound táblák és halott útvonalak törlése migrációval (2026-12-19: 0029, a hírlevél-feliratkozók a `newsletter_subscribers` táblába kerülnek)
- [x] Landing: a „Sales” modul és az alá nem támasztott „10x” állítás levétele; árazási blokk elrejtése a pilotig
- [x] README és fejlesztői dokumentáció frissítése a valós állapotra (Railway, Anthropic/OpenAI, Stripe kész)
- [x] HeyGen-videó és hírlevél befagyasztása kapcsolóval
- [ ] Háttérben indul: Google OAuth-app ellenőrzése (`analytics.readonly`, `webmasters.readonly`) és Google Ads developer token igénylése – ezek hetekig tartanak (a felhasználó adja be, a kód készítse elő)

**Kapu:** zöld CI, a landing csak létező funkciót ígér, a Google-ellenőrzés és a developer token beadva.

### G1 – Valós adat és havi riport (2027. január)

Függés: a Social Hub F1 (`GET /metrics`) kész.

- [x] GA4 Data API és Search Console Search Analytics adapter a `fetchMetrics` mockágának helyére; `LIVE_METRIC_PLATFORMS` platformonként, env-ből bekapcsolva (2026-11-13: Google OAuth 2.0 nyers fetch-csel (`server/reports/google/`), csak olvasó scope-ok (`analytics.readonly`, `webmasters.readonly`), offline access + refresh token; HMAC-aláírt, 10 perces, egyszer használható state, a callback a session felhasználóját és a profiljogosultságot is ellenőrzi; a tokenek `enc:v1:` titkosítással a meglévő `data_connections` oszlopokban (séma- és migrációváltozás nélkül), a kiválasztásig `pending:<id>` / connected=false sor; GA4-property (accountSummaries) és Search Console-tulajdon (sites.list) választó a Riportok → Adatforrásoknál. Adapterek: GA4 `runReport` (sessions, users, conversions ← keyEvents/conversions, engagementRate) és GSC `searchAnalytics.query` (impressions, clicks, ctr, position) napi bontásban, 429/RESOURCE_EXHAUSTED/5xx-re legfeljebb 3 újrapróbálással; lejárat előtt tokenfrissítés, visszavonásnál connected=false + `lastSyncError`, a szinkron megy tovább. Env: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URL`, `LIVE_METRIC_PLATFORMS` (alapból üres → mintaadat); hiányukban fail-closed. A `ga4,search_console` bekapcsolásakor a forrás „mixed”, a DEMO-jelölés marad, amíg a Google Ads és a Meta Ads is élő nem lesz)
- [x] Google Ads API-adapter (#161)
- [ ] Meta Ads-adapter
- [x] Közösségi metrikák a Social Hubból (`GET /metrics`), ugyanabba a `report_metrics` táblába (2026-11-12: `server/socialHub/` kliens – Bearer, időkorlát, 429/5xx-re korlátozott újrapróbálás Retry-After-rel, ≤92 napos darabolás; párosítás a `client_profiles.external_ref` (0024) és a `GET /clients` alapján, Beállítások → Integrációk → Social Hub-párosítás; a napi fiókmetrikák `facebook`/`instagram`/`linkedin` sorként, tranzakciós cserével, duplikáció nélkül; a riport „Közösségi média” szakasza a Wordben, a PDF-ben és az előnézetben. Env: `SOCIAL_HUB_API_URL`, `SOCIAL_HUB_API_KEY`; hiányukban fail-closed. A kulcs Beállításokban, titkosítva tárolása a G2 része)
- [x] Napi szinkron háttérfeladatként, hibánál újrapróbálással és értesítéssel (2026-11-12: `server/reportSyncScheduler.ts`, a `scheduler.ts`-től külön; naponta egyszer 03:00–05:59 között Europe/Budapest szerint, minden aktív profilra, a tegnap−2 … tegnap gördülő ablakra; a kézi `reports.sync`-kel közös mag: `server/reports/syncProfile.ts`. Idempotens írás: platformonkénti tranzakciós csere (`replaceReportMetrics`, a platform összes kapcsolatának soraival; lekérési hibánál a régi adat marad). Párhuzamos futás ellen MySQL `GET_LOCK('report_daily_sync', 0)` egy dedikált kapcsolaton, zár nélkül nem fut. Profilonként legfeljebb 3 próbálkozás exponenciális visszalépéssel; tartós hibánál a profil aktív felhasználói egy `system` értesítést kapnak, amíg olvasatlan, újat nem (DB-alapú dedup). Env: `REPORT_SYNC_SCHEDULER_ENABLED`, productionben alapból be, `false` kikapcsolja)
- [x] .docx export a „TELJESÍTMÉNY MINTA” szerkezetében: csatornánkénti számozott szakaszok, számok + értelmezés, záró „Vezetői értékelés” (2026-11-11: Riportok → „Word letöltése”, `reports.exportDocx`, `server/reports/docx.ts`; a tárolt riport-pillanatképből, LLM nélkül, mintaadatnál jelölve)
- [x] Szerveroldali PDF (a `renderReportPdf` stub kiváltása) (2026-11-11: Riportok → „PDF letöltése”, `reports.exportPdf`, `server/reports/pdf.ts`; pdf-lib + beágyazott DejaVu Sans, a docx-szel közös tartalmi modellből (`server/reports/content.ts`), mintaadatnál jelölve; a böngészős nyomtatás „Nyomtatás” gombon megmaradt, a `generate` már nem ír hamis `pdfUrl`-t. Blob-feltöltés és e-mailes kiküldés: külön tétel)
- [x] AI-narratíva valós adatból; a nagy visszaeséseket magyarázattal írja (pl. kampány nélküli hónap) (2026-11-12: a `reports.generate` lekéri az előző, azonos napszámú időszakot is (`compareToPrevious`, alapból be); a `server/ai/reportSignals.ts` tiszta előfeldolgozó csatornánként és mutatónként jelöli a ±20%-nál nagyobb változásokat (kis bázisnál és 0 előző értéknél nem), okkal: `no_campaign` (0 hirdetési költés), `fewer_posts`/`more_posts` (a profil ütemezett/publikált posztjai, csak ha az előző időszakban volt poszt), `missing_data` (nincs vagy részleges metrikasor, szinkronhiba), különben ismeretlen. A modell csak ezekből magyarázhat, ok híján kimondja, hogy az ok nem ismert. Számellenőrzés (`server/ai/numberCheck.ts`): a szöveg minden száma a bemenetből (magyar formátum, kerekítési tűrés, dátumrészek, napszám; felsorolás-sorszám kivétel), eltérésnél egy szigorított újrapróbálás, utána tartalékszöveg. Mintaadatnál rövid jelzés a szöveg elején. Az összevetés (`prevValue`, `prevSpend`/`prevConversions`, `signals`) a tárolt `summaryData`-ban; a Word/PDF „Vezetői értékelés” ugyanazt a tárolt szöveget adja. Migráció nélkül)
- [x] Alárkák külön riportban (pl. Dr K Phillips klinika + termék, Ste-Ba Nissan + Chery) (2026-11-12: az ügyfél EGY profil marad, az alárkák a profilon belüli márkák – `profile_brands` (0025, csak bővítő, idempotens): név profilon belül egyedi, opcionális `social_hub_external_ref` (egyedi, és nem egyezhet profil `external_ref`-jével, fordítva sem). Nullable `brandId` a `data_connections`, `report_metrics` és `reports` táblán; NULL = márka nélküli / összesített, így márka nélküli profilnál minden változatlan. A csere (`replaceReportMetrics`, `replaceSocialReportMetrics`) profil + platform + márka + időszak hatókörű; kapcsolat márkaváltásakor a régi címkés sorok ugyanabban a tranzakcióban átcímkéződnek (vagy közös címkénél törlődnek), így nincs dupla számolás; kapcsolattal rendelkező márka nem törölhető, különben a metrikasorai vele együtt törlődnek, a kész riportok megmaradnak. A Social Hub-szinkron a profil azonosítójával NULL-lal, és márkánként a márka azonosítójával fut. Riport generálható márkára vagy összesítve; a márka neve a címben, a Word/PDF fejlécében és fájlnevében, valamint a narratíva promptjában. Felület: Beállítások → Integrációk → Márkák, a kapcsolatnál márkaválasztó, a Riportoknál márkaválasztó és márkaszűrő. A havi ütemezett riport (`report_schedules`) szándékosan összesített marad)

**Kapu:** a VIBA-TEAM és az InnoK januári vezetői összefoglalója kézi export nélkül készül el.

### G2 – Integráció és kivezetés (2027. március)

Függés: a Social Hub F1 (LinkedIn és `/api/v1`) kész és legalább egy hónapja élesben fut.

- [x] Social Hub kapcsolat a Beállításokban, `external_ref` párosítás (2026-11-24: Beállítások → Integrációk → Social Hub, csak rendszergazdának: mentés, ellenőrzés, bontás; a kulcs titkosítva, SSRF-védelem; tárolt kapcsolat > env > fail-closed, a metrika-szinkronnal közös feloldóval; `social_hub_connection` (0026). A párosítást – profilon és márkán is – csak rendszergazda módosíthatja)
- [x] „Küldés a Social Hubba” (egy poszt / teljes hónap), a „Közzétesz most” és az ütemezés helyett (2026-11-24: Content Studio, megerősítő ablakkal, vázlatként; küldési napló és idempotens kísérletek a `social_hub_send_attempts` és `social_hub_post_deliveries` táblában (0026). A „Közzétesz most” és az ütemezés egyelőre marad)
- [x] Webhook-fogadó, állapotfrissítés, AI-memória táplálása a jóváhagyási döntésekből (2026-11-24: `POST /api/social-hub/webhook` mindkét belépőn, aláírás a nyers törzsön; eseményenként egy tranzakció, egyedi eseményazonosítóval; állapot a `social_hub_post_states` táblában (0027), jelvény a Content Studióban; `content_posts`-ot csak a `post.published` írja; értesítés hibánál és módosításkérésnél; AI-memória a küldéskori szövegből, posztonként és döntésenként egyszer. A titkot rendszergazda adja meg a Beállításokban. Éles Social Hubbal még nem próbáltuk.)
- [x] Márkaprofil-szinkron (`PUT /brand-profile`) mentéskor (2026-11-24: a hangnem, az aktív pillérek és az új, alapból üres mezők – kötelező és tiltott kifejezések, kötelező záradék; Beállítások → Márka – mentés után átmennek, legfeljebb kb. 2 mp várakozással; a mentést a szinkron nem buktatja el. A kulcsszavak és a „kerülendő” csak a hangnem szövegébe kerülnek, a listákba soha. Sorrendvédelem változásszámmal és bérlettel a `social_hub_brand_profiles` táblában (0028); állapot, hiba, figyelmeztetések és „Szinkronizálás most” a felületen. Az alárkákra nincs szinkron, mert nincs saját márkaprofiljuk. Éles Social Hubbal még nem próbáltuk.)
- [ ] Törlés: `scheduler.ts`, `socialPublisher.ts`, `publishing.ts`, a közösségi OAuth-fájlok, `social_connections`, `scheduled_posts`, `social_tokens` táblák

**Kapu:** egy teljes hónap tartalma a Growth Engine-ben készül, a Social Hubban hagyják jóvá és publikálják, a Growth Engine-ben már nincs publikáló kód.

### G3 – Zárt kör (2027. május)

- [x] Teljesítmény-visszacsatolás: a publikált posztok metrikái alapján pillérenkénti értékelés és javaslat a következő havi naptárhoz (2026-12-19, #169: `server/reports/pillarPerformance.ts` determinisztikus értékelés a Social Hub `posts[]` méréseiből, Riportok → „Pillérek teljesítménye”, és a havi tartalomterv promptja a legutóbbi lezárt hónap javasolt arányait kapja. Arányt csak a profil aktív pillérei kapnak. Csak olvas, migráció nélkül)
- [x] Stratégiai feladatok státusza a tényleges publikálásból (pl. „heti 3 LinkedIn-poszt” teljesül-e) (2026-12-19: `server/strategy/publishingGoals.ts` a feladat címéből, leírásából és platform-mezőjéből kiolvassa a heti/havi publikálási célt, és a megjelent posztokból (`content_posts`, `published`) Europe/Budapest szerinti naptári hétre/hónapra megmondja, teljesül-e most és az előző időszakban; `strategyVersions.taskProgress`, a Stratégia → Feladatok fülön jelvényként. Csak jelez, a kézi státuszt nem írja át. Migráció nélkül)
- [x] Riport-ütemezés: a havi riport a hónap első munkanapján vázlatként kész, kísérőlevél-piszkozattal (2026-12-18: `server/monthlyReportScheduler.ts`; a hónap első munkanapján – hétfő–péntek, magyar ünnepnapok nélkül – 06:00-tól, Europe/Budapest szerint, minden aktív, az időszak végéig létrehozott profilra az előző naptári hónap összesített riportja `rendered` vázlatként, a kézi generálással közös maggal (`buildReportSnapshot`). Kísérőlevél-piszkozat a `summaryData.coverLetterDraft` mezőben, AI-hívás nélkül, a Riportok oldalon másolható. Értesítés a profil tulajdonosának és felhasználóinak; mintaadatnál az értesítés kimondja, hogy ne küldjék ki. Duplikáció ellen `GET_LOCK('report_monthly_drafts', 0)` és DB-ellenőrzés (csak a kész vagy éppen futó vázlat számít); sikertelen vagy félbemaradt vázlatot profilonként legfeljebb 3-szor próbál újra, utána hibaértesítés. Ha az első munkanap kimarad, a hónapban pótol. `report_schedules.active = false` kihagyja a profilt; a sor többi mezőjét ez az ütemező nem használja. Kiküldés nincs. Env: `MONTHLY_REPORT_SCHEDULER_ENABLED`, alapból ki, `true` kapcsolja be)
- [ ] Közös bejelentkezés előkészítése a Social Hub tervében rögzített döntés szerint

**Kapu:** a havi ciklus (terv → jóváhagyás → publikálás → riport → következő terv) legalább 3 partnernél két hónapig emberi másolgatás nélkül fut.

## Befagyasztott és törölt modulok

| Modul | Állapot | Mikor nyúlunk hozzá újra |
| --- | --- | --- |
| HeyGen-videó (Videó Stúdió) | Befagyasztva | Ha egy fizető ügyfél kéri, G3 után |
| Hírlevél | Befagyasztva | Ha a saját G2A-hírlevél elindul |
| Leads / outbound | Törölve (G0) | Saját outboundhoz külön eszköz kell, nem ez |
| Közösségi OAuth, időzítő, publikálás | Kivezetve (G2) | Soha: ez a Social Hub dolga |
| Manus-integráció | Törölve (G0) | – |

Befagyasztva = a kód megmarad, kapcsolóval elrejtve, új fejlesztés és hibajavítás nincs rajta.

## Termék és értékesítés

- **Önállóan:** stratégia, tartalomtervezés, SEO-audit, havi riport Google-adattal.
- **A Social Hubbal („G2A Hub”):** a tervezett tartalom egy kattintással jóváhagyásra megy, a riport a közösségi adatot is tartalmazza.
- **Saját partnereknek:** a havi riport és a stratégia a retainer része.

A Stripe-kód kész, de nyilvános önkiszolgáló regisztráció csak a G3 kapuja után induljon.

## Nyitott kérdések és kockázatok

| Kockázat / kérdés | Hatás | Kezelés |
| --- | --- | --- |
| A Google OAuth-ellenőrzés vagy a developer token csúszik | G1 csak részben élő | Igénylés G0-ban; addig GA4 és GSC tesztfelhasználókkal |
| LinkedIn-rés a kivezetés és a Social Hub adapter között | B2B partnereknél kiesés | A LinkedIn-kód csak a G2 végén törlődik |
| MySQL (GE) és PostgreSQL (SH) egymás mellett | Két adatbázis üzemeltetése | Elfogadjuk; átállás csak közös kódalapnál |
| Ugyanazt az AI-funkciót mindkét termék építi | Dupla munka | Posztszint: Social Hub; hónap- és stratégiaszint: Growth Engine |
| A .docx riport formátuma | Eltérhet a meglévő mintától | A G1 elején a „TELJESÍTMÉNY MINTA” sablonból indulni |
