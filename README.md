# G2A Growth Engine

> **AI-alapú marketing operációs rendszer ügynökségek és vállalkozások számára**

A G2A Growth Engine egy SaaS platform, amely mesterséges intelligenciával segíti a marketingstratégia alkotását, a tartalomtervezést és -gyártást, a kampánykezelést és a havi ügyfélriportot. A közösségi közzététel a testvértermék, a **Social Hub** dolga. A rendszer elsősorban marketing ügynökségek számára készült, akik több ügyfelet kezelnek párhuzamosan, de önálló vállalkozók és növekedési fázisban lévő cégek számára is ideális.

---

## Tartalomjegyzék

1. [Jelenlegi állapot](#jelenlegi-állapot)
2. [Projekt célja](#projekt-célja)
3. [Végső rendeltetés és üzleti modell](#végső-rendeltetés-és-üzleti-modell)
4. [Technológiai stack](#technológiai-stack)
5. [Architektúra áttekintés](#architektúra-áttekintés)
6. [Adatbázis séma](#adatbázis-séma)
7. [Modulok és funkciók](#modulok-és-funkciók)
8. [Autentikáció és jogosultságkezelés](#autentikáció-és-jogosultságkezelés)
9. [Feature gating és előfizetési csomagok](#feature-gating-és-előfizetési-csomagok)
10. [API és tRPC routerek](#api-és-trpc-routerek)
11. [Fejlesztői útmutató](#fejlesztői-útmutató)
12. [Környezeti változók](#környezeti-változók)
13. [Tesztelés](#tesztelés)
14. [Deployment](#deployment)
15. [Roadmap](#roadmap)
16. [Közreműködők és szerepkörök](#közreműködők-és-szerepkörök)

---

## Jelenlegi állapot

> 2026. decemberi állapot, a kódból ellenőrizve (G0, G1 és G2 nagy része kész, a G3 elkezdődött). A fázisterv: [`docs/termekcsalad/GROWTH_ENGINE_TERV.md`](docs/termekcsalad/GROWTH_ENGINE_TERV.md).

### Mi él

| Terület | Állapot | Hol a kódban |
|---|---|---|
| Hosting | **Railway** (Nixpacks, Node 24), indításkor (`prestart`) lefut az adatbázis-migráció, healthcheck: `/api/health` | `railway.json`, `nixpacks.toml`, `scripts/migrate-db.mjs` |
| Adatbázis | **TiDB Cloud** (MySQL-kompatibilis), Drizzle ORM | `drizzle/schema.ts`, `server/db.ts` |
| LLM | **Anthropic Claude** az élő szolgáltató; **OpenAI** tartalékként env-ből visszaállítható. Minden AI-hívás egyetlen ponton, az `invokeLLM`-en megy át | `server/_core/llm.ts`, `server/_core/anthropicAdapter.ts`, `server/_core/env.ts` |
| Fizetés | **Stripe** Checkout + webhook (`/api/stripe/webhook`), HUF-árak, csomagok: Starter / Pro / Agency | `server/stripe/` |
| Tartalomstúdió | AI-tartalomgyártás, naptár, jóváhagyás, időzítés (`/tartalom-studio`) | `client/src/pages/ContentStudio.tsx`, `server/routers/content.ts` |
| Riportok | Havi riport AI-összefoglalóval (`/riportok`), letölthető PDF-ként és Word-fájlként (szerveroldali export, `reports.exportPdf` / `exportDocx`), márkánként vagy összesítve. Alapból **mintaadattal**; a GA4, a Search Console és a Google Ads Google-csatlakozással élő adatot ad, ha a `LIVE_METRIC_PLATFORMS` bekapcsolja (a Meta Ads adaptere még hátravan). A közösségi metrikák a Social Hubból jönnek. Napi hajnali adatszinkron (`reportSyncScheduler.ts`), havi riport-vázlat kísérőlevéllel a hónap első munkanapján (`monthlyReportScheduler.ts`, alapból ki) | `server/routers/reports.ts`, `server/reports/` |
| Egyéb | Onboarding, Cégintelligencia, Stratégia, Kampányok, Analitika, AI-író, SEO-audit, Copilot-asszisztens, értesítések, projektek (admin) | `client/src/App.tsx` útvonalai |
| Social Hub-integráció | Kapcsolat és `external_ref` párosítás a Beállításokban, „Küldés a Social Hubba” a Tartalomstúdióból (poszt vagy teljes hónap, vázlatként), webhook az állapotokhoz, márkaprofil-szinkron mentéskor | `server/socialHub/`, `server/routers/socialHub.ts` |
| Közösségi kapcsolatok (kivezetés alatt) | A régi **LinkedIn**- és FB/IG-kapcsolatokon a közvetlen közzététel és az időzítő még fut (lásd lent) | `server/routers/social.ts`, `server/scheduler.ts` |
| Fájltárolás | Vercel Blob | `server/storage.ts` |

Az LLM-szolgáltatót a Railway env-ben lehet váltani: `LLM_PROVIDER=anthropic` vagy `LLM_PROVIDER=openai`, a modellt a `LLM_MODEL` adja, a kulcs az `ANTHROPIC_API_KEY`, illetve az `OPENAI_API_KEY`. A Manus LLM-ág megszűnt.

A Sales/Leads modul (`/ertekesites`) nem érhető el, az útvonal az irányítópultra irányít át. A `leads` tábla most a hírlevél-feliratkozókat tárolja; a régi outbound táblák törlése külön, jóváhagyott migrációval történik majd.

### Mi van kapcsoló mögött

A kapcsolók egy helyen vannak: [`server/featureFlags.ts`](server/featureFlags.ts). **Mindhárom alapból ki van kapcsolva** (nem kell hozzá env). Visszakapcsolás: a Railway Variables alatt állítsd az env-et `=true` értékre, majd indítsd újra (redeployold) a szolgáltatást. Bármilyen más érték, vagy ha nincs beállítva, kikapcsolt állapotot jelent.

| Env-változó | Mit kapcsol ki | Mi működik tovább kikapcsolva | PR |
|---|---|---|---|
| `SOCIAL_META_TIKTOK_ENABLED` | Új Facebook-, Instagram- és TikTok-kapcsolat létrehozása (OAuth és kézi token). A Beállítások → Integrációk alatt nincs csatlakozás gomb, a Tartalomstúdió ezekre a csatornákra a Social Hubra irányít | A meglévő kapcsolatok, a lecsatlakoztatás, a közzététel és az időzítő | #150 |
| `HEYGEN_VIDEO_ENABLED` | HeyGen AI-videógyártás (avatar- és hanglista, új videó indítása) | A kész videók listája, az állapotlekérdezés (csak adatbázisból) és a kvótakijelzés; adat nem törlődik | #151 |
| `NEWSLETTER_ENABLED` | Hírlevélküldés (super_admin kampányküldő, Resend) | A regisztrációs hírlevél-hozzájárulás gyűjtése és a feliratkozók listája | #151 |

### Publikálás: a Social Hub dolga

A **Growth Engine nem publikál**: tartalmat tervez, gyárt és riportol. A közösségi közzététel a **Social Hub** feladata (lásd `docs/termekcsalad/`). A Growth Engine Meta- és TikTok-appja nem megy App Review-ra. A Social Hub-integráció (G2) elkészült: a tartalom a Tartalomstúdióból vázlatként a Social Hubba küldhető, ott hagyják jóvá és publikálják. A régi közvetlen közzététel és az időzítő a meglévő kapcsolatokon addig fut, amíg minden ügyfél a Social Hubon publikál; utána a publikáló kód és táblái törlődnek. Új FB/IG/TikTok-csatornát a Growth Engine-be már nem lehet bekötni.

---

## Projekt célja

A G2A Growth Engine célja, hogy a marketing ügynökségek és vállalkozások számára egy olyan egységes operációs rendszert biztosítson, amely:

- **Automatizálja a stratégiaalkotást** – az ügyfél weboldala és iparági adatai alapján AI generál teljes marketing stratégiát, brand DNA-t, célcsoport térképet és versenytárs elemzést.
- **Gyorsítja a tartalomgyártást** – AI-alapú szövegírás (social poszt, email, blog, hirdetés) a brand hangja és a tartalmi pillérek alapján.
- **Havi riportot készít** – GA4-, Search Console-, Google Ads- és Social Hub-adatból, AI vezetői összefoglalóval, Word- és PDF-exporttal.
- ~~**Kezeli az értékesítési folyamatot**~~ – *a Sales/Leads modul a G0-ban kikerült, lásd [Jelenlegi állapot](#jelenlegi-állapot).*
- **Kampányokat tervez és követ** – kampányok a brieftől a jóváhagyásig; a publikálás a Social Hubban történik.
- **Tanul és fejlődik** – AI memória rögzíti a jóváhagyott és elutasított tartalmakat, hogy a következő generálás pontosabb legyen.

A platform **kétszintű hozzáférési modellt** alkalmaz: a **super admin** (ügynökség) több ügyfél workspace-t kezel, míg a **normál felhasználók** (ügyfelek) csak saját adataikhoz férnek hozzá.

---

## Végső rendeltetés és üzleti modell

### Célpiac

| Szegmens | Leírás |
|---|---|
| Marketing ügynökségek | 3–30 fős csapatok, akik 5–50 ügyfelet kezelnek párhuzamosan |
| Önálló vállalkozók | Freelance marketingesek és tanácsadók |
| Növekedési fázisú KKV-k | 10–200 fős cégek, akiknek nincs dedikált marketing csapatuk |

### Előfizetési csomagok

Az árak és a havi AI-keretek a kódban: `server/stripe/products.ts` (ár), `server/authDb.ts` → `AI_PLAN_TOTAL_LIMITS` (teljes havi keret) és `AI_PLAN_LIMITS` (funkciónkénti számok).

| Csomag | Havi ár | Éves ár | Teljes havi AI-keret | Funkciónkénti számok (`AI_PLAN_LIMITS`) |
|---|---|---|---|---|
| **Free** | 0 Ft | – | 17 | 1 stratégia, 5 poszt, 1 SEO-audit, kép és videó nélkül |
| **Starter** | 9 900 Ft | 99 000 Ft | 121 | 5 stratégia, 50 poszt, 3 SEO-audit, 5 kép |
| **Pro** | 24 900 Ft | 249 000 Ft | 556 | 20 stratégia, 300 poszt, 10 SEO-audit, 30 kép, 5 videó |
| **Agency** | 49 900 Ft | 499 000 Ft | 1808 | 60 stratégia, 1000 poszt, 30 SEO-audit, 100 kép, 15 videó |

Az AI-generálás általában a teljes havi keretből fogy. Külön kemény korlát a SEO-auditra és a képre van, és teljesen tiltott az a funkció, amelynek a száma 0. A többi funkciónkénti szám (stratégia, poszt) nem külön korlát. Kivételek: az onboarding AI-hívásai külön, havi 20-as keretből mennek; a super_admin korlátlan; a HeyGen-videónak saját szabálya van (`server/routers/heygen.ts`: csak Pro és Agency, alapból kikapcsolva). A csomagkártyák szövege a `client/src/pages/Register.tsx`-ben van.

Nyilvános önkiszolgáló regisztráció a terv szerint csak a G3 kapuja után indul.

### Bevételi modell

A platform SaaS előfizetéses modellben működik, Stripe-alapú önkiszolgáló előfizetéssel (havi vagy éves). Saját partnereknek a havi riport és a stratégia a retainer része; a termék- és értékesítési irány a [`GROWTH_ENGINE_TERV.md`](docs/termekcsalad/GROWTH_ENGINE_TERV.md) „Termék és értékesítés” szakaszában van.

---

## Technológiai stack

### Frontend

| Technológia | Verzió | Szerepe |
|---|---|---|
| React | 19 | UI framework |
| TypeScript | 5.9 | Típusbiztonság |
| Tailwind CSS | 4 | Utility-first stílusozás |
| shadcn/ui | latest | Komponens könyvtár (Radix UI alapon) |
| Wouter | latest | Kliens oldali routing |
| Framer Motion | latest | Animációk (scroll-triggered, fade-in) |
| TanStack Query | 5 | Szerver állapot kezelés |
| tRPC Client | 11 | Type-safe API hívások |
| Streamdown | latest | Markdown streaming renderelés |

### Backend

| Technológia | Verzió | Szerepe |
|---|---|---|
| Node.js | 24 | Runtime |
| Express | 4 | HTTP szerver |
| tRPC | 11 | Type-safe RPC réteg |
| Drizzle ORM | 0.44 | Adatbázis ORM |
| MySQL / TiDB | latest | Relációs adatbázis |
| bcrypt | latest | Jelszó hash-elés |
| jose | 6.1 | JWT token kezelés |
| Resend | latest | Tranzakcionális email küldés |
| Anthropic SDK | 0.131 | Claude LLM-hívások (`invokeLLM`) |
| Superjson | 1.13 | Szerializáció (Date, Map, Set támogatás) |

### Infrastruktúra

| Szolgáltatás | Szerepe |
|---|---|
| Railway | Hosting (Nixpacks build, `prestart` migráció) |
| Anthropic Claude / OpenAI | LLM az `invokeLLM`-en át (`LLM_PROVIDER`) |
| Stripe | Előfizetés, Checkout, webhook |
| Vercel Blob | Fájl tárolás (brand assets, generált képek) |
| TiDB Cloud | Felhő alapú MySQL kompatibilis adatbázis |
| Vite | Frontend build eszköz |

---

## Architektúra áttekintés

```
┌─────────────────────────────────────────────────────────────┐
│                        CLIENT (React)                        │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐   │
│  │ Landing  │  │Dashboard │  │ Strategy │  │ Content  │   │
│  │  Page    │  │ Layout   │  │  Engine  │  │  Studio  │   │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘   │
│                    tRPC Client (httpBatchLink)               │
└─────────────────────────────┬───────────────────────────────┘
                              │ /api/trpc
┌─────────────────────────────▼───────────────────────────────┐
│                    EXPRESS SERVER                            │
│  ┌─────────────────────────────────────────────────────┐   │
│  │                  tRPC Router                         │   │
│  │  appAuth │ profiles │ content │ strategies │ reports │   │
│  │  campaigns │ intelligence │ socialHub │ seo │ ai    │   │
│  └─────────────────────────────────────────────────────┘   │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐     │
│  │  Drizzle ORM │  │  invokeLLM   │  │ Blob Storage │     │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘     │
└─────────┼─────────────────┼─────────────────┼─────────────┘
          │                 │                 │
    ┌─────▼──────┐   ┌──────▼──────┐   ┌─────▼──────┐
    │  TiDB/MySQL│   │ Claude      │   │ Vercel Blob│
    │  Database  │   │ (OpenAI)    │   │            │
    └────────────┘   └─────────────┘   └────────────┘
```

### Kérés folyamat

1. A React kliens tRPC hook-on keresztül hív (`trpc.profiles.list.useQuery()`)
2. A tRPC client `httpBatchLink`-en keresztül POST-ol a `/api/trpc` végpontra
3. Az Express szerver context-et épít (`server/_core/context.ts`): kiolvas JWT cookie-t, azonosítja a felhasználót
4. A tRPC router a megfelelő procedure-t hívja, amely Drizzle ORM-en keresztül lekérdezi az adatbázist
5. A válasz Superjson-nal szerializálva visszakerül a klienshez

---

## Adatbázis séma

A séma (`drizzle/schema.ts`) **52 táblát** tartalmaz; a migrációk a `drizzle/` alatt vannak, és indításkor a `scripts/migrate-db.mjs` futtatja őket idempotensen. A fontosabb csoportok:

### Felhasználók és autentikáció

| Tábla | Leírás |
|---|---|
| `app_users` | Saját email+jelszó alapú felhasználók (email, passwordHash, role, subscriptionPlan) |
| `password_reset_tokens` | Jelszó-visszaállítási tokenek (1 órás lejárat) |
| `app_notifications` | In-app értesítések |

### Ügyfelek és profilok

| Tábla | Leírás |
|---|---|
| `client_profiles` | Ügyfél workspace (brand beállítások, hang, pillérek, social fiókok) |
| `company_intelligence` | AI-generált cég elemzés (brand DNA, offer map, audience map) |
| `competitor_profiles` | Versenytárs profilok |
| `target_personas` | Célcsoport személyek |
| `uploaded_brand_assets` | Feltöltött brand-dokumentumok (Vercel Blob) |

### Onboarding

| Tábla | Leírás |
|---|---|
| `onboarding_sessions` | Onboarding folyamat állapota |
| `onboarding_answers` | Lépésenkénti válaszok |

### Stratégia és tartalom

| Tábla | Leírás |
|---|---|
| `strategies` | Marketing stratégiák (AI-generált, verziókövetéssel) |
| `strategy_versions` | Stratégia verziók (összehasonlítható) |
| `strategy_tasks` | Stratégiából lebontott feladatok |
| `content_posts` | Tartalom posztok (draft/approved/published) |
| `content_calendar_items` | Naptár bejegyzések |
| `content_feedback` | Jóváhagyási visszajelzések |
| `campaigns` | Kampányok (brief, cél, csatornák, időtáv) |
| `campaign_assets` | Kampányhoz tartozó tartalom elemek |

### Értékesítés

> A Sales/Leads modul a felületről kikerült. A `leads` tábla a hírlevél-feliratkozók miatt megmarad, a többi egy későbbi, jóváhagyott migrációval törlődik.

| Tábla | Leírás |
|---|---|
| `leads` | Régen lead-nyilvántartás, ma a hírlevél-feliratkozók |
| `outbound_emails` | Kimenő email kampányok |
| `inbound_emails` | Bejövő email válaszok |
| `email_integrations` | Email fiók integrációk |

### Analytics és AI

| Tábla | Leírás |
|---|---|
| `analytics_snapshots` | Teljesítmény mérőszámok időbélyeggel |
| `ai_memories` | AI memória (jóváhagyott/elutasított minták) |
| `ai_usage` | AI generálás számláló (havi limit követés) |
| `recommendations` | AI-alapú javaslatok |
| `audit_logs` | Rendszer audit napló |
| `content_ideas` | Tartalomötletek |
| `assistant_threads`, `assistant_messages` | Copilot-asszisztens beszélgetések |

### Riportok

| Tábla | Leírás |
|---|---|
| `profile_brands` | A profilon belüli márkák (alárkák külön riporttal) |
| `data_connections` | GA4-, Search Console-, Google Ads- és Meta Ads-kapcsolatok (titkosított tokenekkel) |
| `report_metrics` | Napi metrikák platformonként |
| `reports` | Elkészült riportok (pillanatkép, AI-összefoglaló, kísérőlevél) |
| `report_schedules` | Profilonkénti havi ütemezés (`active = false` kihagyja a havi vázlatból) |

### Social Hub

| Tábla | Leírás |
|---|---|
| `social_hub_connection`, `social_hub_webhook_secret` | Kapcsolat és webhook-titok (titkosítva) |
| `social_hub_send_attempts`, `social_hub_post_deliveries` | Küldési napló, idempotens kísérletek |
| `social_hub_webhook_events`, `social_hub_post_states`, `social_hub_memory_marks` | Webhook-események, posztállapot, AI-memória jelölések |
| `social_hub_brand_profiles` | Márkaprofil-szinkron állapota |

### Kivezetés alatt (régi közösségi publikálás)

| Tábla | Leírás |
|---|---|
| `social_connections`, `social_tokens`, `scheduled_posts`, `publishing_logs`, `social_profile_cache` | Régi OAuth-kapcsolatok, időzítő, napló és profil-gyorsítótár; a `social_connections`, `scheduled_posts` és `social_tokens` törlése a G2 utolsó tétele |

### Egyéb

| Tábla | Leírás |
|---|---|
| `projects` | Projektek (admin) |
| `seo_audits` | SEO-auditok |
| `team_invites` | Csapatmeghívók |

---

## Modulok és funkciók

### 1. Publikus Landing Oldal (`/`)

Magyar nyelvű marketingoldal, csak létező funkciót ígér. Az árazási blokk a pilotig rejtve van (`SHOW_PRICING = false` a `Landing.tsx`-ben).

**Szekciók:** Hero → Statisztikák → Funkciók → Tartalomnaptár-képernyő → Hogyan működik → (Árazás, rejtve) → CTA → Footer

### 2. Regisztráció és Bejelentkezés (`/regisztracio`, `/bejelentkezes`)

Kétlépéses regisztrációs folyamat: csomagválasztás havi vagy éves fizetéssel → fiók létrehozás. Jelszó erősség jelző, bcrypt hash, JWT session cookie.

**Elfelejtett jelszó flow:** `/elfelejtett-jelszo` → Resend API email küldés → `/jelszo-visszaallitas?token=...` → új jelszó beállítás.

### 3. Onboarding Wizard (`/onboarding`)

5 lépéses interaktív wizard új ügyfelek számára:

1. **Alapadatok** – weboldal URL scraping + AI prefill (cégnév, iparág, leírás)
2. **Brand & kommunikáció** – brand hangja, stílus, kerülendő szavak, kulcsszavak
3. **Tartalom pillérek** – 5-7 tartalmi pillér meghatározása
4. **Célcsoport** – persona leírások, fájdalompontok, motivációk
5. **WOW kimenet** – AI generált brand DNA, stratégia összefoglaló, content pillérek

LocalStorage alapú draft mentés, visszatöltés banner, onboarding completion flag perzisztálás.

### 4. Irányítópult (`/iranyitopult`)

Operatív vezérlőpult az aktuális feladatokkal:

- **Mi a dolgom ma?** – naponta egyszer készülő AI-teendők, beállítási folyamat-térkép
- **Ütemezett tartalmak** – a következő posztok
- **Jóváhagyásra vár** – tartalmak, amelyek döntést igényelnek
- **KPI összefoglaló** – hírlevél-feliratkozók, elkészült tartalmak, kampányok, AI-keret

### 5. Cégintelligencia (`/intelligencia`)

AI-generált cég elemzés négy fő blokkal:

- **Brand DNA** – értékek, személyiség, pozicionálás
- **Offer Map** – termékek/szolgáltatások, USP-k, árazás
- **Audience Map** – célcsoport szegmensek, persona-k
- **Competitor Snapshot** – versenytársak erősségei és gyengeségei

### 6. Strategy Engine (`/strategia`)

Stratégiai vezérlőfelület:

- AI stratégia generálás (Company Intelligence kontextusból)
- Verziókövetés és összehasonlítás (side-by-side diff nézet)
- Havi prioritások és heti végrehajtási tábla
- Kapcsolt feladatok és KPI követés
- Auto-dialog: `?autoGenerate=true` URL paraméterrel automatikusan megnyílik

### 7. Content Studio (`/tartalom-studio`)

Tartalomgyártás és -kezelés hét fülön: **Javasolt**, **Ötletbank**, **Naptár**, **Gyártósor**, **Piszkozatok**, **Jóváhagyás**, **Publikált**.

AI-generálás stratégia és brand hang alapján. A kész tartalom vázlatként a **Social Hubba küldhető** (egy poszt vagy egy teljes hónap); a posztok Social Hub-állapota jelvényként látszik.

### 8. Sales Ops (`/ertekesites`) – kivezetve

> Nem érhető el: az útvonal az irányítópultra irányít át. Az alábbi leírás a régi állapotot rögzíti.

Értékesítési folyamat kezelése három tabban:

| Tab | Tartalom |
|---|---|
| **Leads** | Lead nyilvántartás, státusz kezelés, szűrés |
| **Outbound** | Kimenő email kampányok, AI email draft generálás |
| **Replies** | Bejövő email válaszok, thread nézet |

### 9. Campaigns (`/kampanyok`)

Kampány tervező és követő modul:

- Kampány brief form (cél, offer, célcsoport, csatorna, időtáv, CTA, tone)
- AI kampány output: headline, messaging angles, platform posztók, email sorozat, landing page outline
- Kampány asset kezelés

### 10. Analitika (`/analitika`)

Teljesítmény-mérőszámok három fülön: **Áttekintés** (feliratkozók, tartalmak, publikált és ütemezett posztok), **Csatornák** és **Konverzió** (a riportadatból). Az AI-alapú értelmezés a Stratégia oldalon van.

### 11. Settings (`/beallitasok`)

Fülek: **Fiók**, **Előfizetés**, **Brand Center**, **Integrációk**, **AI Memória**, **Csapat**, **Audit Log**, és rendszergazdának **Admin**.

| Fül | Tartalom |
|---|---|
| **Brand Center** | Logó, színek, betűtípusok, márkahang (mentéskor szinkron a Social Hubba) |
| **Integrációk** | Social Hub-kapcsolat és párosítás (rendszergazda), márkák; régi LinkedIn-kapcsolat; FB/IG/TikTok csak `SOCIAL_META_TIKTOK_ENABLED=true` mellett (alapból ki) |
| **Csapat** | Csapattagok és meghívók |
| **Audit Log** | Rendszer audit napló |

### 12. Riportok (`/riportok`)

Havi vezetői riport: adatforrások (GA4, Search Console és Google Ads Google-csatlakozással az Adatforrások ablakban, közösségi adat a Social Hubból), szinkron, generálás márkára vagy összesítve, AI vezetői összefoglaló, Word- és PDF-export, csatorna- és konverzió-nézet. Az ütemezett havi vázlatoknál kísérőlevél-piszkozat is van, másolható.

### 13. Admin Panel (`/admin/felhasznalok`, `/projektek`, `/hirlevel`)

Super admin kizárólagos hozzáférés:

- Felhasználók listája (email, regisztráció, státusz, csomag, role)
- Felhasználó aktiválás/deaktiválás
- Jelszó reset admin által
- Admin CRM: ügyfél workspace adatok (cég, weboldal, kontakt, aktivitás)

---

## Autentikáció és jogosultságkezelés

### Bejelentkezés

Egyetlen autentikáció él: saját email+jelszó auth.
- Regisztráció: email, jelszó (bcrypt hash, 12 round), subscriptionPlan
- Bejelentkezés: JWT token, `app_token` HttpOnly cookie, 30 napos lejárat
- Session: `appUserProcedure` middleware ellenőrzi minden védett route-on

A régi Manus OAuth-bridge a G0-ban törlődött. A Social Hubbal közös bejelentkezés előkészítése a G3-ban van.

### Role-based access control

| Role | Hozzáférés |
|---|---|
| `super_admin` | Minden funkció + Admin panel + összes ügyfél workspace |
| `user` | Csak saját workspace adatai |

### Védett route-ok

```typescript
// Backend – appUserProcedure minden védett műveleten
appUserProcedure.query(({ ctx }) => {
  // ctx.appUser garantáltan létezik
  return getDataForUser(ctx.appUser.id);
});

// Frontend – útvonal-wrapperek a client/src/App.tsx-ben
<Route path="/iranyitopult" component={() => <AppRoute component={Dashboard} />} />
// AdminRoute: csak super_admin; OnboardingRoute: onboarding alatt
```

---

## Feature gating és előfizetési csomagok

### AI használat limitek

A szabály a `server/authDb.ts` → `checkAiUsageLimit`-ben van: csomagonként egy teljes havi keret (`AI_PLAN_TOTAL_LIMITS`), és ezen felül külön darabkorlát a `STRICT_FEATURES` funkciókra (SEO-audit, kép). Ha egy funkció száma a csomagban 0, az teljesen tiltott. A számok az [Előfizetési csomagok](#előfizetési-csomagok) táblában vannak.

### Limit ellenőrzés folyamata

1. AI generálás előtt a szerver ellenőrzi a teljes havi keretet, a SEO-auditnál és a képnél a külön korlátot is; ha elfogyott, emberi nyelvű hibát ad.
2. Sikeres generálás után a használat az `ai_usage` táblába kerül.
3. A felület a profil menüben mutatja a csomagot és a maradék keretet, „Csomag frissítése” lehetőséggel.

---

## API és tRPC routerek

### Router struktúra

A fő router a `server/routers.ts`; a nagyobb modulok a `server/routers/` alatt vannak.

```
server/routers.ts (fő router)
├── system, appAuth          – rendszer, regisztráció, belépés, jelszó-visszaállítás
├── profiles, brands         – ügyfélprofilok és márkáik
├── onboarding, intelligence – onboarding wizard, cégintelligencia (AI)
├── strategies, strategyVersions, dailyTasks – stratégia, verziók, napi feladatok
├── content, calendar, ideas, aiWrite, ai – tartalom, naptár, ötletek, AI-írás
├── campaigns                – kampányok
├── reports                  – riportok, adatkapcsolatok, export
├── socialHub                – Social Hub-kapcsolat, küldés, márkaprofil-szinkron
├── social                   – régi közösségi kapcsolatok (kivezetés alatt)
├── seo, assistant, recommendations, aiMemory – SEO-audit, Copilot, javaslatok, AI-memória
├── notifications, auditLog, team, projects – értesítések, napló, csapat, projektek
├── aiUsage, stripe          – AI-keret, előfizetés
├── newsletter, heygen       – kapcsoló mögött (alapból ki)
└── leads, emailIntegration, apiConfig – régi modulok maradványai
```

### Fontosabb procedure-ök

| Procedure | Típus | Leírás |
|---|---|---|
| `appAuth.register` | mutation | Regisztráció (email, jelszó, csomag) |
| `appAuth.login` | mutation | Bejelentkezés, JWT cookie beállítás |
| `appAuth.forgotPassword` | mutation | Resend API email küldés reset tokennel |
| `appAuth.resetPassword` | mutation | Token validálás + új jelszó mentés |
| `appAuth.me` | query | Aktuális felhasználó (subscriptionPlan-nel) |
| `profiles.upsert` | mutation | Ügyfél profil létrehozás/frissítés |
| `intelligence.generate` | mutation | AI cégintelligencia generálás |
| `strategyVersions.generate` | mutation | AI stratégia generálás (verzióval) |
| `ai.generatePostContent` | mutation | AI tartalom generálás |
| `reports.generate` / `exportDocx` / `exportPdf` | mutation | Riport generálás és export |
| `socialHub.send` | mutation | Tartalom küldése a Social Hubba vázlatként |
| `aiUsage.status` | query | Havi AI limit státusz |
| `appAuth.adminListUsers` / `adminGetCRMClients` | query | Super admin felhasználó- és CRM-lista |

---

## Fejlesztői útmutató

### Előfeltételek

- Node.js 24
- pnpm 10 (`corepack enable`)
- MySQL 8+ vagy TiDB Cloud hozzáférés

### Telepítés

```bash
# Repo klónozása
git clone https://github.com/attilagyorfi/growth_engine.git
cd growth_engine

# Függőségek telepítése
pnpm install --frozen-lockfile

# Környezeti változók: hozz létre egy .env fájlt
# (lásd: Környezeti változók szekció; .env.example nincs)

# Adatbázis séma létrehozása (idempotens, a meglévő migrációkból)
pnpm db:sync

# Fejlesztői szerver indítása
pnpm dev
```

A fejlesztői szerver elindul a `http://localhost:3000` címen.

### Fejlesztési munkafolyamat

A projekt a **Build Loop** elvét követi – négy érintési pont:

1. **Séma** – `drizzle/schema.ts` módosítása, és hozzá migráció a `drizzle/` alá (`drizzle-kit generate`). Élesben a `prestart` futtatja; sémaváltozás csak jóváhagyott PR-ral mehet
2. **DB helper** – `server/db.ts` vagy `server/authDb.ts` bővítése (nyers Drizzle lekérdezések)
3. **Router** – `server/routers.ts` vagy `server/routers/` alatti fájlokban procedure hozzáadása
4. **UI** – `client/src/pages/` alatti oldal frissítése tRPC hook-okkal

### Fájlstruktúra

```
growth_engine/
├── client/
│   ├── src/
│   │   ├── pages/          ← Oldal szintű komponensek
│   │   ├── components/     ← Újrafelhasználható UI (shadcn/ui)
│   │   ├── contexts/       ← React context-ek (Data, Language, Profile, Theme)
│   │   ├── hooks/          ← Custom hook-ok (pl. useAppAuth, useSubscription, useActiveProject)
│   │   ├── lib/            ← tRPC kliens, utils
│   │   ├── App.tsx         ← Route-ok és layout
│   │   ├── main.tsx        ← Provider-ek, tRPC inicializálás
│   │   └── index.css       ← Globális stílus, Tailwind 4 theme
│   └── index.html
├── drizzle/
│   ├── schema.ts           ← Adatbázis táblák és típusok
│   ├── relations.ts        ← Tábla kapcsolatok
│   └── 00NN_*.sql          ← Migrációk (a scripts/migrate-db.mjs futtatja)
├── server/
│   ├── _core/              ← Infrastruktúra (Express-indítás, context, LLM, titkosítás, rate limit)
│   ├── routers/            ← Feature-specifikus routerek
│   ├── routers.ts          ← Fő tRPC router
│   ├── reports/            ← Riport-adatforrások, szinkron, Word/PDF-export
│   ├── socialHub/          ← Social Hub-kliens, webhook, márkaszinkron
│   ├── ai/                 ← Riport-összefoglaló és egyéb AI-logika
│   ├── stripe/             ← Előfizetés
│   ├── db.ts               ← Általános DB helper-ek
│   ├── authDb.ts           ← Auth + AI usage DB helper-ek
│   ├── emailSender.ts      ← Resend API email küldő
│   ├── storage.ts          ← Vercel Blob fájltárolás
│   ├── reportSyncScheduler.ts, monthlyReportScheduler.ts ← riport-háttérfeladatok
│   └── *.test.ts           ← Vitest-tesztek
├── docs/
│   ├── termekcsalad/       ← Fázisterv (GROWTH_ENGINE_TERV.md) és a Social Hub terve
│   ├── BACKLOG.md          ← Az éjszakai fejlesztés feladatlistája
│   └── archive/todo.md     ← Régi, sprint alapú fejlesztési napló (archív)
├── scripts/                ← Migráció, build-segédek
├── ideas.md                ← Ötletek és jövőbeni funkciók
└── vitest.config.ts        ← Teszt konfiguráció
```

### Kód konvenciók

- **TypeScript strict mode** – minden fájlban kötelező típusok
- **tRPC-first** – soha ne használj `fetch`/`axios` wrapper-t, mindig `trpc.*` hook-okat
- **Optimistic updates** – lista műveleteknél `onMutate`/`onError`/`onSettled` pattern
- **Drizzle ORM** – nyers SQL helyett mindig ORM lekérdezések
- **Tailwind 4 OKLCH** – `oklch()` színformátum a CSS változókban (nem HSL)
- **Magyar UI szövegek** – minden felhasználói felület szöveg magyarul

---

## Környezeti változók

Élesben a Railway Variables alatt vannak beállítva, lokális fejlesztéshez `.env` fájlban kell megadni. A teljes, kommentezett lista: `server/_core/env.ts` és `server/featureFlags.ts`. A fontosabbak (értéket ide soha ne írj):

| Változó | Leírás | Kötelező |
|---|---|---|
| `DATABASE_URL` | MySQL/TiDB connection string | ✅ |
| `JWT_SECRET` | Session cookie aláíró kulcs (productionben min. 32 karakter) | ✅ |
| `LLM_PROVIDER` | `anthropic` vagy `openai` | ✅ |
| `LLM_MODEL` | A használt modell neve | ⬜ |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | A kiválasztott LLM-szolgáltató kulcsa | ✅ |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe előfizetés és webhook | ✅ |
| `RESEND_API_KEY`, `EMAIL_FROM` | Tranzakcionális email (Resend) | ✅ |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob fájltárolás | ✅ |
| `APP_URL` | Production base URL az OAuth callbackekhez | ✅ |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | LinkedIn csatlakozás | ⬜ |
| `SOCIAL_HUB_API_URL`, `SOCIAL_HUB_API_KEY` | Social Hub `/api/v1` alap-URL-je (pl. `https://…/api/v1`) és szervezeti API-kulcsa (Bearer). A riport-szinkron közösségi (FB/IG/LinkedIn) metrikái ezzel jönnek; bármelyik hiányában a közösségi csatorna kimarad, és a Riportok oldal ezt jelzi | ⬜ |
| `SCHEDULER_ENABLED` | Időzítő; productionben alapból be, `false` kikapcsolja | ⬜ |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URL` | Google OAuth webes kliens a GA4 és a Search Console riportadatához (csak olvasó scope-ok). A redirect URL: `<APP_URL>/api/oauth/google/callback`. Bármelyik hiányában a csatlakozás gomb le van tiltva (fail-closed). Beállítás: DEVELOPER_HANDBOOK → „Google-adatforrások (GA4 + Search Console)” | ⬜ |
| `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | Google Ads API (a Google OAuth-tal együtt); a token hiányában a Google Ads csatlakozás le van tiltva | ⬜ |
| `LIVE_METRIC_PLATFORMS` | Élő riportadat platformonként, vesszővel: `ga4`, `search_console`, `google_ads`. Alapból üres → minden platform mintaadat. A `meta_ads` még nem élesíthető (figyelmeztetéssel kimarad, mintaadat marad) | ⬜ |
| `REPORT_SYNC_SCHEDULER_ENABLED` | Napi riport-adatszinkron (hajnalban, Europe/Budapest, az előző 3 napra); productionben alapból be, `false` kikapcsolja | ⬜ |
| `MONTHLY_REPORT_SCHEDULER_ENABLED` | Havi riport-vázlatok kísérőlevél-piszkozattal a hónap első munkanapján (Europe/Budapest, 06:00-tól, az előző hónapra); alapból ki, `true` kapcsolja be | ⬜ |
| `SOCIAL_META_TIKTOK_ENABLED`, `HEYGEN_VIDEO_ENABLED`, `NEWSLETTER_ENABLED` | Funkciókapcsolók, alapból ki (lásd [Jelenlegi állapot](#jelenlegi-állapot)) | ⬜ |
| `PAGESPEED_API_KEY`, `SENTRY_DSN`, `HEYGEN_API_KEY` | Opcionális szolgáltatások | ⬜ |

> **Fontos:** Soha ne commitolj `.env` fájlt a repóba. A `.gitignore` már tartalmazza.

---

## Tesztelés

```bash
pnpm check   # TypeScript típusellenőrzés
pnpm test    # Vitest, server/*.test.ts
pnpm build   # production build
```

A tesztek főleg a `server/*.test.ts` fájlokban vannak, néhány a `server/_core` és a `client/src/lib` alatt (összesen kb. 60 fájl), valós DB, LLM vagy külső fiók nélkül, mockolt függőségekkel. A CI (`.github/workflows/ci.yml`, „tsc + tesztek + build”) minden PR-on mindhármat lefuttatja. Új funkcióhoz kötelező tesztet írni.

---

## Deployment

### Railway (éles)

A projekt a Railway-en fut (`railway.json`, `nixpacks.toml`). A `main` ágra került változás automatikusan buildelődik és élesedik: `pnpm build`, majd `pnpm start`, előtte a `prestart` lefuttatja az adatbázis-migrációt. Healthcheck: `/api/health`. Az env-változókat a Railway Variables alatt kell kezelni; változtatás után a szolgáltatás újraindul.

### Manuális deployment

```bash
# Build
pnpm build

# Indítás (production)
NODE_ENV=production node dist/index.js
```

A build kimenet a `dist/` mappában:
- `dist/index.js` – Express szerver bundle
- `dist/public/` – Vite által buildelt React app

> **Megjegyzés:** A szerver portját a `PORT` környezeti változó határozza meg (nincs hardcode-olva).

---

## Roadmap

Az aktuális fázisterv és a kapuk: [`docs/termekcsalad/GROWTH_ENGINE_TERV.md`](docs/termekcsalad/GROWTH_ENGINE_TERV.md). Röviden:

| Fázis | Mi | Állapot |
|---|---|---|
| **G0** · Takarítás és határ | Manus-maradványok, Sales/Leads kivezetése, kapcsolók, Anthropic | Nagy része kész; a régi outbound táblák törlése és a Google OAuth-ellenőrzés nyitott |
| **G1** · Valós adat és havi riport | GA4, Search Console, Google Ads, Social Hub-metrikák, napi szinkron, márkák, Word/PDF | Nagy része kész; a Meta Ads-adapter és a januári kapu nyitott |
| **G2** · Integráció és kivezetés | Küldés a Social Hubba, webhook, márkaprofil-szinkron | Kész, a régi publikáló kód törlése vár |
| **G3** · Zárt kör | Havi riport-ütemezés, teljesítmény-visszacsatolás, stratégiai feladatok a publikálásból, közös bejelentkezés | Folyamatban |

A konkrét, sorba rendezett feladatok: [`docs/BACKLOG.md`](docs/BACKLOG.md).

---

## Közreműködők és szerepkörök

| Szerepkör | Feladatkör |
|---|---|
| **Product Owner** | Attila Györfi – üzleti követelmények, prioritizálás, sprint tervezés |
| **AI Development** | Claude Code – szoftverfejlesztés (frontend, backend, DB, tesztek), éjszakai fejlesztés a `docs/BACKLOG.md` alapján |
| **Design** | Quiet Authority design-rendszer (`client/src/index.css` tokenek) |
| **DevOps** | Railway (hosting, deploy) + TiDB Cloud (adatbázis) |

### Fejlesztési napló

A régi, sprint alapú fejlesztési napló (MVP 1.0 – Sprint 54) archiválva: [`docs/archive/todo.md`](docs/archive/todo.md). A G0 óta a haladást a [`GROWTH_ENGINE_TERV.md`](docs/termekcsalad/GROWTH_ENGINE_TERV.md) tételei és a PR-ok rögzítik.

---

## Licenc

MIT License (a `package.json` szerint; külön `LICENSE` fájl nincs).

---

*Utoljára frissítve: 2026. december 18. (a régi, Manus-korszakos fejezetek a valós állapotra igazítva)*
