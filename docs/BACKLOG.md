# Backlog – éjszakai fejlesztés

Ezt a listát az éjszakai felhős fejlesztő agent olvassa. Mindig a legfelső nyitott (`- [ ]`) tételt veszi elő, amely nincs `[BLOKKOLT]` jelöléssel. A sorrendet és a tételeket Attila bármikor átírhatja.

Jelölések:
- `[JÓVÁHAGYÁS]` – a PR nem mergelődik automatikusan, Attila hagyja jóvá (migráció, fizetés, jogosultság, törlés, éles környezeti változó).
- `[BLOKKOLT: ok]` – külső feltételre vár, az agent kihagyja.
- Kész tételnél az agent `- [x]`-re állítja, és mögé írja a PR számát és a dátumot.

## Nyitott

- [x] Havi riport-ütemezés: a hónap első munkanapján minden aktív profil havi riportja vázlatként elkészül, kísérőlevél-piszkozattal, és értesítés megy róla (GROWTH_ENGINE_TERV G3). Ez a „márciusi riport élőben” kapu feltétele. (PR #166, 2026-12-18)
- [x] A README régi, Manus-korszakos fejezeteinek frissítése a valós állapotra; a `todo.md` áthelyezése `docs/archive/` alá, rövid utalással a GROWTH_ENGINE_TERV-re. (PR #167, 2026-12-18)
- [x] Ellenőrző lista a kapuhoz: szkript vagy admin nézet, amely profilonként megmutatja, mely riportforrás él (GA4, Search Console, Social Hub, Google Ads) és melyik mintaadat. Csak olvas. (PR #168, 2026-12-18)
- [x] Teljesítmény-visszacsatolás: a publikált posztok metrikái alapján pillérenkénti értékelés és javaslat a következő havi naptárhoz (G3). (PR #169, 2026-12-19)
- [x] Stratégiai feladatok státusza a tényleges publikálásból, például „heti 3 LinkedIn-poszt” teljesül-e (G3). (PR #170, 2026-12-19)
- [x] [JÓVÁHAGYÁS] Leads- és outbound-táblák és halott útvonalak törlése migrációval (G0 utolsó tétele). (PR #172, 2026-12-19)
- [x] Jelentés a 162 távoli ágról: melyik mergelt és törölhető. Csak lista a PR-leírásban, ágat nem töröl. (PR #173, 2026-12-19)
- [x] Marketing-audit 1/7: a SEO-audit felmérése a `docs/termekcsalad/MARKETING_AUDIT_TERV.md` öt területe szerint. Mit nyer ki már, mi hiányzik, kell-e sémaváltozás. Csak jelentés a PR-ben és a tervfájlban. (PR #174, 2026-12-19)
- [x] Marketing-audit 2/7: az öt mintaoldal fixture-ként, hálózat nélküli tesztekkel (a terv „Tesztek” része). (PR #175, 2026-12-19)
- [x] Marketing-audit 3/7: a hiányzó jelek kinyerése: CTA-k, űrlapok, elérhetőség, bizalmi elemek, jogi oldalak. (PR #176, 2026-12-19)
- [x] Marketing-audit 4/7: szabályalapú pontozás az öt területre, Erős/Figyelendő/Javítandó státusszal, a mintaoldalakra rögzített elvárással. (PR #177, 2026-12-20)
- [x] Marketing-audit 5/7: riportnézet: összpontszám, területi blokkok, bizonyítékok, a 3–5 legfontosabb javítás. Ha az 1/7 sémaváltozást talált szükségesnek, az külön `[JÓVÁHAGYÁS]` tétel lesz. (PR #178, 2026-12-20)
- [x] Marketing-audit 6/7: G2A-arculatú PDF-export a meglévő riportmotorral. (PR #179, 2026-12-20)
- [x] Marketing-audit 7/7: AI-javaslatok Claude-dal, mindegyik egy kinyert bizonyítékra hivatkozik, a pontszámot nem írja felül; ellenőrzés az öt mintaoldalon, hogy nincs kitalált állítás. (PR #180, 2026-12-20; az élő modellel futó ellenőrzés még hátra van: `pnpm audit:ai-check`, AI-kulcs kell hozzá)
- [ ] [JÓVÁHAGYÁS] [BLOKKOLT: minden ügyfél a Social Hubon publikál] Régi publikáló kód és táblák törlése: `scheduler.ts`, `socialPublisher.ts`, `publishing.ts`, közösségi OAuth-fájlok, `social_connections`, `scheduled_posts`, `social_tokens` (G2).
- [ ] [BLOKKOLT: Social Hub `ads_read` Meta App Review] Meta Ads-metrikák a riportba a Social Hub `metrics` végpontján keresztül.
