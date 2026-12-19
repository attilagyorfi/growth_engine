# G2A Growth Engine – Fejlesztői Kézikönyv

> **Célközönség:** Ez a dokumentum Claude AI (vagy más LLM) számára készült, hogy kontextus nélkül is folytatni tudja a fejlesztést. Tartalmazza a projekt célját, architektúráját, az összes eddigi fejlesztési sprintet, a nyitott feladatokat és a kritikus döntéseket.

---

## 1. Projekt áttekintés

### Mi ez?

A **G2A Growth Engine** egy magyar nyelvű, B2B fókuszú AI-alapú marketing SaaS platform. Célja, hogy kis- és középvállalkozások, illetve marketing ügynökségek számára egyetlen felületen kezelje a teljes marketing workflow-t: stratégiától a tartalomgyártáson és lead generáláson át az analitikáig.

### Célcsoport

- Kis- és középvállalkozások (1–50 fő), amelyek nem engedhetnek meg dedikált marketing csapatot
- Marketing ügynökségek, amelyek több ügyfelet kezelnek egyszerre
- Elsősorban magyar piac, HUF árazás, magyar interfész

### Verziók és árazás

| Csomag | Havi ár | Éves ár | Célcsoport |
|--------|---------|---------|------------|
| Ingyenes | 0 Ft | – | Kipróbálás |
| Starter | 9 900 Ft | 99 000 Ft/év | KKV-k |
| Pro | 24 900 Ft | 249 000 Ft/év | Növekvő vállalkozások |
| Agency | 49 900 Ft | 499 000 Ft/év | Ügynökségek |

Az éves előfizetés 2 hónap ingyenes (~17% kedvezmény). A Stripe integráció be van kötve, de a sandbox igénylés még szükséges.

---

## 2. Tech stack

| Réteg | Technológia |
|-------|-------------|
| Frontend | React 19, TypeScript, Tailwind CSS 4, Wouter (routing), Framer Motion |
| UI komponensek | shadcn/ui (Radix UI alapú), Lucide icons, Recharts |
| Backend | Node.js, Express 4, tRPC 11 |
| Adatbázis | MySQL (TiDB), Drizzle ORM |
| Auth | Saját email+jelszó auth (JWT, bcrypt), Manus OAuth bridge |
| AI | Manus Built-in LLM API (`invokeLLM`), HeyGen (videó), DALL-E (képek) |
| Fájltárolás | AWS S3 (Manus managed) |
| Fizetés | Stripe (checkout sessions + webhooks) |
| Email | Resend |
| Tesztek | Vitest |

### Kulcsfájlok

```
drizzle/schema.ts          → Adatbázis sémák (SSOT)
server/routers.ts          → Összes tRPC procedure (~2200 sor, splitolni kell!)
server/routers/appAuth.ts  → Email+jelszó auth, admin műveletek
server/stripe/             → Stripe webhook + termékdefiníciók
server/authDb.ts           → AI kvóta ellenőrzés (AI_PLAN_LIMITS)
server/_core/index.ts      → Express server bootstrap, middleware sorrend
client/src/App.tsx         → Route-ok, hozzáférés-vezérlés
client/src/index.css       → Quiet Authority design tokens
client/src/pages/          → Összes oldal (magyar URL-ek)
client/src/components/     → Újrafelhasználható komponensek
```

---

## 3. Adatbázis séma – táblák összefoglalója

| Tábla | Leírás |
|-------|--------|
| `users` | Manus OAuth felhasználók |
| `app_users` | Saját email+jelszó auth felhasználók (fő auth rendszer) |
| `client_profiles` | Ügyfélprofilok (brand, szín, hang, tartalom pillérek) |
| `leads` | CRM lead-ek (státusz: new → closed_won/lost) |
| `outbound_emails` | Kimenő email drafts + küldési státusz |
| `inbound_emails` | Bejövő email válaszok (kategorizálva) |
| `content_posts` | Social media posztok (draft → approved → published) |
| `strategies` | Havi marketing stratégiák |
| `strategy_versions` | Stratégia verziók (quickWins, nextActions, weeklySpints) |
| `strategy_tasks` | Stratégiából generált feladatok (todo/in_progress/done) |
| `content_calendar_items` | Tartalomnaptár bejegyzések |
| `campaigns` | Kampányok (brief, célcsoport, csatornák) |
| `campaign_assets` | Kampány eszközök (copy, image, video) |
| `company_intelligence` | AI-generált cégprofil (brandDNA, offerMap, audienceMap) |
| `competitor_profiles` | Versenytárs profilok |
| `target_personas` | Célcsoport personák |
| `ai_memories` | AI tanulási minták (approved/rejected patterns) |
| `ai_usage` | AI kvóta tracking (action + month + appUserId) |
| `uploaded_brand_assets` | Feltöltött brand anyagok (S3 URL + parsed content) |
| `analytics_snapshots` | Platform analitika pillanatképek |
| `social_tokens` | Social media OAuth tokenek |
| `publishing_logs` | Közzétételi naplók |
| `recommendations` | AI ajánlások (strategy/content/campaign) |
| `onboarding_sessions` | Onboarding folyamat állapota |
| `onboarding_answers` | Onboarding válaszok (step-by-step) |
| `audit_logs` | Audit napló |
| `password_reset_tokens` | Jelszó visszaállítás tokenek |
| `email_integrations` | Gmail/Outlook integráció tokenek |

### Kritikus `app_users` mezők

```typescript
subscriptionPlan: "free" | "starter" | "pro" | "agency"
subscriptionBilling: "monthly" | "yearly"
stripeCustomerId: string | null
stripeSubscriptionId: string | null
onboardingCompleted: boolean
role: "super_admin" | "user"
profileId: string | null  // kapcsolat a client_profiles táblával
```

---

## 4. Hozzáférés-vezérlés és routing

### Route guard-ok (App.tsx)

```
AppRoute         → bejelentkezés + onboarding szükséges (super_admin bypass)
OnboardingRoute  → csak bejelentkezett, onboarding nélküli user
AdminRoute       → csak super_admin
PublicOnlyRoute  → átirányít, ha már be van jelentkezve
```

### URL struktúra (magyar)

```
/                    → Landing oldal
/bejelentkezes       → Login
/regisztracio        → Register (csomag választó)
/iranyitopult        → Dashboard (főoldal)
/ugyfelek            → Clients (ügyfél lista)
/strategia           → Strategy (AI stratégia generátor)
/content-studio      → ContentStudio (poszt generátor)
/sales-ops           → SalesOps (lead + email kezelés)
/kampanyok           → Campaigns (kampány kezelő)
/analitika           → Analytics (KPI dashboard)
/seo-audit           → SEO Audit
/video-studio        → VideoStudio (HeyGen integráció)
/intelligence        → Intelligence (cégprofil AI elemzés)
/beallitasok         → Settings (profil, brand, billing)
/projektek           → Projects (super_admin)
/admin/felhasznalok  → Admin Users (super_admin)
```

### Super admin

- Email: `admin@g2a.hu` – automatikusan `super_admin` role-t kap regisztrációkor
- Bypass-olja az onboarding-ot
- Hozzáfér az `/admin/felhasznalok` és `/projektek` oldalakhoz
- Korlátlan AI kvóta (agency-szintű)

---

## 5. AI kvóta rendszer

### `AI_PLAN_LIMITS` struktúra (server/authDb.ts)

```typescript
{
  free:    { strategy: 1, contentPlan: 1, post: 3, campaign: 1, image: 2, video: 0, seo: 1, intelligence: 1, dailyTasks: 3 },
  starter: { strategy: 5, contentPlan: 5, post: 30, campaign: 5, image: 20, video: 2, seo: 10, intelligence: 3, dailyTasks: 30 },
  pro:     { strategy: 15, contentPlan: 15, post: 100, campaign: 15, image: 60, video: 8, seo: 30, intelligence: 10, dailyTasks: 100 },
  agency:  { strategy: -1, contentPlan: -1, post: -1, campaign: -1, image: -1, video: 20, seo: -1, intelligence: -1, dailyTasks: -1 }
}
```

- `-1` = korlátlan
- Tracking: `ai_usage` tábla, `month: "YYYY-MM"` formátum
- Soft limit (80%): warning flag a `aiUsage.status` response-ban
- Ellenőrzés: `checkAiUsageLimit(userId, plan, feature)` minden AI hívás előtt

---

## 6. Stripe integráció

### Állapot

- ✅ Stripe npm csomag telepítve
- ✅ `server/stripe/products.ts` – plan definíciók HUF árakkal
- ✅ `server/stripe/webhook.ts` – `checkout.session.completed` → `subscriptionPlan` frissítés
- ✅ Webhook route regisztrálva `express.raw()` ELŐTT `express.json()`-hoz képest
- ✅ `stripe.createCheckout` + `stripe.getPortalUrl` tRPC procedure-ök
- ✅ `BillingPlanCards.tsx` – valódi checkout + portal link
- ⚠️ **Sandbox igénylés szükséges!** Határidő: 2026. június 29.
  URL: `https://dashboard.stripe.com/claim_sandbox/YWNjdF8xVE9FOWJMcDh3SVRjVHZyLDE3NzgxNTYzMTAv1007oOMBdql`

### Tesztelés

- Teszt kártyaszám: `4242 4242 4242 4242`
- Checkout success URL: `/beallitasok?tab=billing&checkout=success`
- A Billing tab-on zöld banner jelenik meg sikeres fizetés után

### Termékek (products.ts)

```
Starter havi: 9 900 Ft  | éves: 99 000 Ft
Pro havi:    24 900 Ft  | éves: 249 000 Ft
Agency havi: 49 900 Ft  | éves: 499 000 Ft
```

---

## 7. Design rendszer – Quiet Authority

### Paletta (index.css)

```css
--qa-bg:       #0A0B0F   /* Legmélyebb háttér */
--qa-surface:  #13151B   /* Kártyák, panelek */
--qa-surface2: #1C1F28   /* Emelt felületek */
--qa-surface3: #252836   /* Hover állapotok */
--qa-surface4: #2E3244   /* Aktív elemek */
--qa-border:   #2A2D3A   /* Keretek */
--qa-accent:   #3D7BFD   /* Elsődleges kék */
--qa-fg:       #F0F2F8   /* Elsődleges szöveg */
--qa-fg2:      #9BA3B8   /* Másodlagos szöveg */
--qa-fg3:      #5C6480   /* Halványabb szöveg */
--qa-success:  #22C55E
--qa-warning:  #F59E0B
--qa-danger:   #EF4444
```

### Tipográfia

- **Display (32px):** Sora, 700 – főcímek
- **H1 (24px):** Sora, 600 – oldal fejlécek
- **H2 (18px):** Inter, 600 – szekció fejlécek
- **Body (15px):** Inter, 400 – alap szöveg
- **Small (13px):** Inter, 400 – másodlagos szöveg
- **Caption (12px):** Inter, 500 – badge-ek, feliratok
- **Micro (10px):** Inter, 500 – meta adatok
- **Label (8px):** Inter, 700, uppercase, letter-spacing – kategória jelölők

### Spacing grid

8px alapú: `--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-6: 24px`, `--space-8: 32px`, `--space-12: 48px`, `--space-16: 64px`

---

## 8. Elvégzett fejlesztések (sprint összefoglaló)

### Sprint 1–10: Alapinfrastruktúra
- Email+jelszó auth (register, login, logout, password reset)
- Onboarding wizard (7 lépéses, AI-asszisztált)
- Client profile CRUD
- DashboardLayout sidebar navigáció
- Landing oldal (hero, features, pricing, roadmap)

### Sprint 11–20: Core funkciók
- CRM / Leads kezelés (státusz pipeline)
- Outbound email draft + approval workflow
- ContentStudio (AI poszt generálás, platform választó)
- Strategy oldal (AI havi stratégia generálás)
- Intelligence oldal (cégprofil AI elemzés, brandDNA)

### Sprint 21–30: Bővítések
- Campaigns kezelő (brief generálás AI-val)
- Analytics dashboard (valódi DB adatok, havi trend)
- SEO Audit oldal
- VideoStudio (HeyGen integráció)
- AI Writer (szabad szöveges AI asszisztens)

### Sprint 31–40: Minőség és stabilitás
- Vitest tesztek (53 teszt, 100% pass rate)
- TypeScript strict mode, 0 hiba
- Onboarding tesztek
- AI usage tracking tesztek

### Sprint 41: Per-feature kvóta rendszer
- `AI_PLAN_LIMITS` per-feature struktúra (strategy/post/image/video/seo stb.)
- `checkAiUsageLimit` feature-specifikus ellenőrzéssel
- `aiUsage.status` per-feature breakdown
- Dashboard AI Kredit Widget (progress bar, feature breakdown)

### Sprint 42–43: Árazás felülvizsgálat
- Piaci benchmark alapján új árak: 9 900 / 24 900 / 49 900 Ft
- Éves előfizetés: 99 000 / 249 000 / 499 000 Ft/év
- AI API cost kalkuláció (margin: 72–94%)

### Sprint 44–46: Billing + Agency csomag + Éves kapcsoló
- Agency csomag (49 900 Ft/hó) a Landing + Register oldalakon
- Settings → Billing tab (`?tab=billing`)
- Éves/havi kapcsoló a Landingon (animált, -17% badge)
- UpgradePrompt frissítve konkrét kvótákkal

### Sprint 47–49: Register éves kapcsoló + Dashboard KPI + Stripe
- Register.tsx éves/havi kapcsoló szinkronizálva
- Dashboard KPI: AI Tartalmak + Aktív Kampányok + AI Kreditek
- Stripe integráció: webhook, checkout, portal, DB migráció

### Quiet Authority Fázis 01–04: Teljes redesign
- Design tokens: Quiet Authority paletta (mélyebb, csendesebb)
- Komponens-réteg: button, badge, input, tabs, skeleton QA tokenekre
- 19 képernyő hardkódolt oklch értékei CSS változókra cserélve
- EmptyState v2, hover microinterakciók, focus ring egységesítés

### Sprint 50–54: Magyar-only + AI engine bővítés
- Nyelvváltó eltávolítva, csak magyar interfész
- Landing.tsx teljesen HU-only (összes EN ternáris eltávolítva)
- Checkout success banner (Settings → Billing tab)
- Visual brief + CTA javaslat az AI poszt generálásban (ContentStudio)
- Strategy → task breakdown (`generateTasks` procedure + UI gomb)
- Content calendar feltöltése stratégiából (CTA gomb → /content-studio)

---

## 9. Nyitott fejlesztési irányok (prioritás szerint)

### P0 – Azonnali (Stripe aktiválás)
- [ ] Stripe sandbox igénylése (határidő: 2026. jún. 29.)
- [ ] Éles fizetési teszt `4242 4242 4242 4242` kártyával
- [ ] Webhook ellenőrzés: `subscriptionPlan` frissül-e a DB-ben

### P1 – Következő sprint
- [ ] **Strategy Tasks oldal** – A `generateTasks` már menti a feladatokat a DB-be (`strategy_tasks` tábla), de nincs dedikált UI. Kell egy „Feladatok" tab a Strategy oldalon: lista nézet, státusz módosítás (todo → in_progress → done), szűrés funnelStage szerint.
- [ ] **Checkout success banner animáció** – Jelenleg csak egy zöld div, lehetne konfetti animáció (canvas-confetti npm csomag).
- [ ] **Register.tsx éves/havi szinkronizálás** – A step 2 összefoglaló még nem mutatja az éves árat helyesen minden esetben.

### P2 – Középtávú
- [ ] **90 napos marketingterv generálás** – A Strategy oldal jelenleg havi terveket generál. Kell egy „Negyedéves terv" gomb, ami 3 hónapra előre generál prioritásokat és KPI-okat.
- [ ] **Kampány elemek automatikus naptárba kerülése** – Ha egy kampányhoz content ideas-t generál az AI, azok automatikusan kerüljenek be a `content_calendar_items` táblába.
- [ ] **Approval workflow finomítás** – A content_posts `review` státuszban lévő posztokhoz email értesítés küldése a profil tulajdonosának (Resend integráció már megvan).
- [ ] **AI Memory tanulás UI** – Az `ai_memories` tábla már létezik, de nincs UI a tárolt minták megtekintéséhez/törléshez. Kell egy „AI Memória" szekció a Settings-ben.

### P3 – Hosszútávú
- [ ] **Social media közzététel** – A `social_tokens` tábla és `publishing_logs` megvan, de a tényleges API hívások (LinkedIn, Facebook, Instagram) nincsenek implementálva.
- [ ] **Éves előfizetés `mode: "subscription"` váltás** – Jelenleg `mode: "payment"` (egyszeri díj). Visszatérő éves számlázáshoz `mode: "subscription"` + `recurring: { interval: "year" }` kell a `products.ts`-ben.
- [ ] **Inbound email integráció** – A `inbound_emails` tábla és `email_integrations` megvan, de a Gmail/Outlook OAuth flow nincs teljesen implementálva.
- [ ] **Analytics export** – CSV/PDF export gomb az Analytics oldalon.
- [ ] **White label** – Agency csomag feature: saját domain + logo a platform-on.

---

## 10. Kritikus döntések és konvenciók

### Auth rendszer

A projekt **saját email+jelszó auth**-ot használ (`app_users` tábla, JWT cookie `app_token` névvel), **nem** a Manus OAuth-ot (az csak a Manus platform belső használatára van). Az `appAuth.me` tRPC procedure az `app_token` cookie-t olvassa.

### tRPC router méret

A `server/routers.ts` ~2200 soros. Ha tovább nő, split-elni kell `server/routers/` mappába. A `server/routers/appAuth.ts` már ki van emelve mintaként.

### Adatbázis ID-k

Minden tábla `varchar(64)` primary key-t használ (nem auto-increment int), kivéve néhány régebbi tábla. Az ID-k `nanoid()` vagy `crypto.randomUUID()` alapúak.

### Profil kontextus

Minden felhasználóhoz tartozik egy `clientProfile` (az `app_users.profileId` mezőn keresztül). Az onboarding hozza létre. A legtöbb tRPC procedure `profileId`-t vár inputként, amit a frontend a `ProfileContext`-ből olvas.

### Képek és médiatartalmak

A felület statikus képei a repóban, a `client/public/` alatt vannak (pl. `client/public/landing/`, `client/public/brand/illustrations/`), és gyökérrelatív útvonallal hivatkozunk rájuk (`src="/landing/dashboard.svg"`). A build a `dist/public/` alá másolja őket. Külső képtárhelyet (a régi Manus CDN-t sem, mert 403-at ad) nem használunk; ezt a `server/static-assets.test.ts` ellenőrzi. A makettek kézzel kódolt SVG-k, csak kitalált „Minta Cég Kft.” adattal, külső font- és képhivatkozás nélkül.

### Tesztek

```bash
pnpm test        # Vitest futtatás
pnpm db:push     # Schema migráció (drizzle-kit generate + migrate)
pnpm dev         # Dev server (port: 3000)
pnpm build       # Production build
```

Jelenlegi teszt állapot: **53/53 zöld**, TypeScript: **0 hiba**.

---

## 11. Környezeti változók

Automatikusan injektálva (nem kell kézzel beállítani):

```
DATABASE_URL              MySQL/TiDB connection string
JWT_SECRET                Session cookie signing
VITE_APP_ID               Manus OAuth app ID
OAUTH_SERVER_URL          Manus OAuth backend
VITE_OAUTH_PORTAL_URL     Manus login portal (frontend)
BUILT_IN_FORGE_API_URL    Manus built-in API (LLM, storage, stb.)
BUILT_IN_FORGE_API_KEY    Bearer token (server-side)
VITE_FRONTEND_FORGE_API_KEY  Bearer token (frontend)
STRIPE_SECRET_KEY         Stripe secret (auto-injected)
VITE_STRIPE_PUBLISHABLE_KEY  Stripe public key (auto-injected)
STRIPE_WEBHOOK_SECRET     Stripe webhook signing secret
RESEND_API_KEY            Email küldés
```

---

### Google-adatforrások (GA4, Search Console, Google Ads)

Env-változók (értéket ide soha ne írj; Railway → Variables):

```
GOOGLE_OAUTH_CLIENT_ID       Google OAuth webes kliens azonosítója
GOOGLE_OAUTH_CLIENT_SECRET   A kliens titka (csak szerveren; naplóba, kliensre nem kerül)
GOOGLE_OAUTH_REDIRECT_URL    <APP_URL>/api/oauth/google/callback (a Google Cloudban is pontosan ez)
LIVE_METRIC_PLATFORMS        Élő platformok vesszővel: ga4,search_console,google_ads (alapból üres → mintaadat)
GOOGLE_ADS_DEVELOPER_TOKEN   Google Ads API developer token (csak szerveren; nélküle a Google Ads „nincs beállítva”)
GOOGLE_ADS_LOGIN_CUSTOMER_ID Opcionális: a kezelői (MCC) fiók 10 jegyű azonosítója (kötőjellel vagy anélkül)
```

A három `GOOGLE_OAUTH_*` vagy a `JWT_SECRET` hiányában a Google-csatlakozás ki van kapcsolva: a `/api/oauth/google/start` és a `/callback` Google-hívás nélkül a `/riportok?google=unavailable` címre irányít, a Riportok → Adatforrások gombja letiltva, „A Google-csatlakozás még nincs beállítva.” szöveggel (a kliens csak egy `googleConfigured` booleant kap). A `LIVE_METRIC_PLATFORMS`-ban megadott `meta_ads` figyelmeztetéssel kimarad (nincs adapter), így a mintaadata DEMO-jelöléssel marad, és az éjszakai szinkron sem húzza. A Google Ads-hez ezen felül a `GOOGLE_ADS_DEVELOPER_TOKEN` is kell: nélküle a `/api/oauth/google/start?platform=google_ads` Google-hívás nélkül a `/riportok?google=unavailable&platform=google_ads` címre irányít, a gomb letiltva, „A Google Ads-csatlakozás még nincs beállítva.” szöveggel (a kliens csak a `googleAdsConfigured` booleant kapja).

Google Cloud-beállítás lépései:

1. Google Cloud Console → projekt a Growth Engine-nek.
2. APIs & Services → Library: engedélyezd a **Google Analytics Data API**-t, a **Google Analytics Admin API**-t, a **Google Search Console API**-t és (Google Ads-hez) a **Google Ads API**-t.
3. OAuth consent screen: „External”, alkalmazásnév, támogatási e-mail, a domain; scope-ok: `https://www.googleapis.com/auth/analytics.readonly` és `https://www.googleapis.com/auth/webmasters.readonly` (csak olvasó), Google Ads-hez `https://www.googleapis.com/auth/adwords`. A scope-ot platformonként külön kéri a kód (`scopesFor`, `server/reports/google/oauth.ts`): a GA4/GSC csatlakozás csak a két olvasó scope-ot, a Google Ads csak az `adwords`-öt. Az `adwords` scope-nak nincs csak olvasó változata; az alkalmazás kizárólag olvas (`customers:listAccessibleCustomers`, `googleAds:searchStream`), módosító hívás a kódban nincs. Ezek érzékeny scope-ok: éles használathoz a Google **app-verifikációja** kell (adatvédelmi nyilatkozat, domain-ellenőrzés, a használat bemutatása). Addig „Testing” állapotban csak a felvett tesztfelhasználók csatlakozhatnak, és a refresh tokenjük 7 nap után lejár (a kapcsolat ekkor „Nincs csatlakoztatva” lesz, újra kell csatlakozni).
4. Credentials → Create credentials → OAuth client ID → **Web application**; Authorized redirect URI: `<APP_URL>/api/oauth/google/callback` (= `GOOGLE_OAUTH_REDIRECT_URL`).
5. Az azonosítót és a titkot a Railway-en állítsd be, soha ne a repóban.
6. Élesítés: `LIVE_METRIC_PLATFORMS=ga4,search_console,google_ads` (vagy ezek bármely része). A kézi és a napi szinkron ekkor a kiválasztott tulajdon / fiók valós adatát húzza; a forrás „mixed”, a DEMO-jelölés marad, amíg a Meta Ads is élő nem lesz. Visszaállás: az env törlése.

#### Google Ads (developer token, MCC)

1. **Kezelői (MCC) fiók:** developer tokent csak kezelői fiók kaphat. Ha még nincs, hozz létre egyet (ads.google.com → kezelői fiók), és kapcsold alá az ügyfelek Google Ads-fiókjait (Fiókok → meglévő fiók kapcsolása; az ügyfél a saját fiókjában elfogadja).
2. **Developer token igénylése:** a kezelői fiókban Eszközök → Beállítás → **API Center**: töltsd ki az űrlapot (cég, weboldal, a használat leírása: csak olvasó riportolás), és fogadd el a feltételeket. Az új token **Test access** szintű: csak tesztfiókokkal működik (élő fiókra `AUTHORIZATION_ERROR/DEVELOPER_TOKEN_NOT_APPROVED` hibakód jön). Éles fiókokhoz ugyanitt **Basic access**-t kell kérni (a Google átnézi, napokig tarthat; napi műveleti kvóta jár hozzá).
3. A tokent a Railway-en (és a Vercelen, ha ott is fut) `GOOGLE_ADS_DEVELOPER_TOKEN` néven állítsd be, soha ne a repóban.
4. **`GOOGLE_ADS_LOGIN_CUSTOMER_ID` (opcionális):** ha a csatlakozó Google-felhasználó a kezelői fiókon keresztül fér hozzá az ügyfélfiókhoz, add meg a kezelői fiók azonosítóját (`123-456-7890` alakban vagy kötőjel nélkül; a kód kötőjel nélkül, `login-customer-id` fejlécként küldi a metrikalekérdezéshez). Ha a felhasználó közvetlenül hozzáfér az ügyfélfiókhoz, hagyd üresen. Érvénytelen (nem 10 számjegyű) értéknél a fejléc nem megy ki.
5. Csatlakozás: Riportok → Adatforrások → „Csatlakozás Google-lel – Google Ads”, majd a fiókválasztóban az ügyfélfiók (a lista a `customers:listAccessibleCustomers` eredménye, névként a formázott azonosító). Az azonosító kötőjel nélkül (`1234567890`) kerül az `externalAccountId`-ba. **Kezelői fiókot ne válassz:** arra a metrikalekérdezés `QUERY_ERROR/REQUESTED_METRICS_FOR_MANAGER` hibakódot ad.

Az adapter (`server/reports/google/ads.ts`) a `googleAds:searchStream` végpontot hívja GAQL-lel (`segments.date`, `customer.currency_code`, `metrics.cost_micros`, `metrics.impressions`, `metrics.clicks`, `metrics.conversions` a `[from, to]` napokra), napi bontásban; `spend = cost_micros / 1 000 000` a fiók pénznemében. 429 / `RESOURCE_EXHAUSTED` esetén legfeljebb 3 újrapróbálás (exponenciális várakozással). Hibánál a naplóba és a kapcsolat `lastSyncError`-jába csak a Google Ads hibakódja kerül (pl. `AUTHORIZATION_ERROR/USER_PERMISSION_DENIED`, ennek híján a HTTP-státusz). A kapcsolat ilyenkor csatlakoztatva marad, a következő sikeres szinkron pedig törli a hibát.

**API-verzió:** a Google Ads API verziója egyetlen konstans, a `GOOGLE_ADS_API_VERSION` a `server/reports/google/ads.ts`-ben (jelenleg `v26`). A Google a verziókat kb. egy év után kivezeti (sunset), ezért időnként frissíteni kell: nézd meg a Google Ads API „Sunset dates” oldalát, írd át a konstanst, és futtasd a teszteket. Kivezetett verzión minden lekérdezés hibát ad.

Működés: a callback a code→token csere után „kiválasztásra vár” sort ír (`externalAccountId = pending:<id>`, `connected = false`; profilonként és platformonként egy sor, a `brandId` újracsatlakozáskor megmarad). **Újracsatlakozáskor a property-t / site-ot újra ki kell választani.** A választóval mentett GA4 `properties/<id>` vagy Search Console-tulajdon után `connected = true`. A tokenek `enc:v1:` (AES-256-GCM, a JWT_SECRET-ből származtatott kulcs) formában a `data_connections.accessToken/refreshToken` oszlopokban vannak — a `drizzle/schema.ts` „plaintext” megjegyzése elavult, de a sémafájlhoz nem nyúltunk. Lejárat előtt 60 mp-cel frissítés; `invalid_grant` vagy frissítés utáni 401 esetén `connected = false`, rövid `lastSyncError`, a szinkron a többi forrással megy tovább. A `reports.connections.list` tokenmentes, explicit mezőlistát ad. A state nonce-a httpOnly sütiben utazik (#160), így több példányon (Railway, Vercel) is működik. **Visszavonás:** a Google-oldali revoke (`revokeGoogleToken`, `https://oauth2.googleapis.com/revoke`) a Google-nél a teljes grantet érintheti, vagyis ugyanannak az OAuth-kliensnek és felhasználónak adott összes scope-ot (az `include_granted_scopes=true` miatt a GA4, a Search Console és a Google Ads hozzáférését együtt), nem csak egy platformét. Ezért a bontás ma csak a helyi kapcsolatsort törli; Google-oldalon a felhasználó a Google-fiókja „Harmadik féltől származó hozzáférés” oldalán vonhatja vissza. Nyitott: Google-oldali visszavonás bontáskor (csak ha a profilnak nincs másik Google-kapcsolata), Meta Ads.


#### Melyik forrás él? (ellenőrző lista a G3-kapuhoz)

`pnpm report:sources` profilonként kiírja, hogy a GA4, a Search Console, a Google Ads és a Social Hub élő adatot ad-e, vagy mintaadatot, és mi hiányzik (pl. „nincs a LIVE_METRIC_PLATFORMS-ban”, „fiókválasztásra vár”, „a profil nincs párosítva”), az utolsó adatnappal. Csak olvas: nem szinkronizál, nem ír, nem hív külső API-t, és titkot vagy fiókazonosítót nem ír ki. Az éles env kell hozzá (pl. `railway run pnpm report:sources`). Kapcsolók: `--json` gépi kimenethez, `--all` az inaktív profilokkal együtt. A döntés logikája: `server/reports/sourceStatus.ts`. A „DEMO-jelölést kap” sor azt mutatja, hogy a riport egésze mintaadatként jelöl-e: ez globális, amíg bármely kapcsolat-platform (a Meta Ads is) nem élő. A Social Hub-párosítást a szkript nem ellenőrzi a Social Hubban, és a GA4/Search Console általános lekérési hibái nem tárolódnak; ezekhez az utolsó adatnapot nézd.

---

## 11/b. Social Hub-kapcsolat és vázlatküldés (G2)

**Állapot:** kész (2026-11-24). A Content Studióból egy poszt vagy egy naptári hónap vázlatként átküldhető a Social Hubba. A „Közzétesz most”, az ütemezés és a közösségi OAuth változatlanul megmarad. A gomb akkor látszik, ha van tároló (`DATABASE_URL`), és a kapcsolat nem hiányzik teljesen (`socialHub.available`). A Beállítások → Integrációk → Social Hub részt csak rendszergazda látja. A tároló a tesztekben hamis adatbázis-kapcsolaton fut, valódi adatbázis ellen még nem futott.

**Feloldási sorrend** (`server/socialHub/config.ts`, `resolveSocialHubConfig` – a metrika-szinkron, a párosítás és a küldés közös feloldója): tárolt kapcsolat > `SOCIAL_HUB_API_URL` / `SOCIAL_HUB_API_KEY` > fail-closed. Olvasási hibánál vagy visszafejthetetlen kulcsnál hiba, nincs env-visszaesés. A kulcs csak `enc:v1:` alakban tárolható, `JWT_SECRET` nélkül a mentés hibát ad.

**SSRF** (`urlGuard.ts`): csak https, hitelesítő adat nélkül, nyilvános címre; mentéskor és a tárolt címre menő minden kérés előtt, DNS után is. Localhost csak `NODE_ENV=development` mellett. Átirányítást a kliens nem követ. Maradék kockázat: DNS-átkötés az ellenőrzés és a kapcsolódás között.

**Végpontok** (tRPC, a közös appRouteren, így Vercelen is): `socialHub.connection.get/save/check/disconnect` (superAdminProcedure), `socialHub.available/previewSend/send/repeat` (a profilosak `assertProfileOwnership`-pel). A csapatmeghívók „viewer” szerepe még nem él (a meghívó elfogadása nincs megírva), ezért külön szerkesztői ellenőrzés egyelőre nem kell; ha elkészül, a küldést ahhoz kell kötni.

**Táblák** (`drizzle/0026_social_hub_send.sql`, csak új táblák; a `server/socialHub/store.ts` kezeli, a webhook-fogadó csak olvassa és zárolja): `social_hub_connection` (egyetlen sor), `social_hub_send_attempts` (idempotencia-kulcs, cél ügyfél, pontos törzs), `social_hub_post_deliveries` (poszt + Social Hub-ügyfél szerint egyedi napló: hash, idő, állapot, azonosító). A két `profileId`-s tábla a profiltörlés kaszkádjában is szerepel.

**Tárolóhibák:** minden művelet egy közös burkolón megy át, amely rögzített, rövid hibát dob (`SocialHubStoreError`, SQL, paraméter és eredeti ok nélkül); a naplóba csak a művelet neve és a MySQL-hibakód kerül. Elérhetetlen adatbázisnál nincs env-visszaesés és nincs HTTP. Ha a 0026-os tábla még hiányzik (1146), a kapcsolat az env-ből jön, így a metrika-szinkron él, a küldés pedig hibát ad `POST /drafts` nélkül. A foglalás `INSERT IGNORE` + `SELECT … FOR UPDATE` + feltételes `UPDATE` egy tranzakcióban; a mysql2 `FOUND_ROWS` miatt a beszúrás `affectedRows`-ára nem épít.

**Idempotencia:** a kulcs és a pontos törzs a hívás előtt tárolódik. Bizonytalan eredmény (időtúllépés, hálózati hiba, 5xx, 429, 409, rossz 2xx, 90 mp-nél régebbi „folyamatban”) csak ugyanazzal a kulccsal és törzzsel ismételhető, 23 órán belül; utána csak külön megerősítéssel, új kulccsal. Végleges 4xx után a poszt újra küldhető. Bizonytalan vagy hozzáférési hiba után a többi darab nem indul el, és folytatható. A 100 karakternél hosszabb pillérnév rövidítve megy.

**Párosítás – csak rendszergazda:** a `profiles.setExternalRef` `superAdminProcedure`, a márkák `socialHubExternalRef` mezőjét a `brands.create` / `brands.update` csak `super_admin`-tól fogadja el (a tulajdonos a nevet továbbra is módosíthatja). Ez dönti el, melyik Social Hub-ügyfél adatai jönnek be, és kihez mennek a vázlatok. A korábban (2026-11-24 előtt) tulajdonos által beállított azonosítók megmaradnak, ezeket érdemes egyszer átnézni.

## 11/c. Social Hub webhook-fogadó (G2)

**Állapot:** kész (2026-11-24). Valódi Social Hubbal és valódi adatbázissal még nem futott; a tesztek memóriabeli hamis adatbázison mennek (`server/social-hub-webhook.test.ts`). A szerződés a socialhub repó `ARCHITECTURE.md` „Webhooks” fejezete.

**Bekötés:** a Beállítások → Integrációk → Social Hub kiírja a webhook-címet (`getPublicAppOrigin()` + `/api/social-hub/webhook`); ezt kell a Social Hubban végpontként felvenni, majd az ott egyszer megjelenő `whsec_…` titkot a Beállításokban megadni. Csak rendszergazda (`socialHub.webhook.get/saveSecret/deleteSecret`). A titok `enc:v1:` alakban tárolódik (`JWT_SECRET` nélkül nem menthető), és soha nem megy vissza a kliensre. Bontáskor és az API-cím cseréjekor ugyanabban a tranzakcióban törlődik, puszta kulcscserénél megmarad. Env-es kapcsolatnál is megadható; ha az env-es címet cseréled, a titkot kézzel kell cserélni.

**Fogadó** (`server/socialHub/webhook.ts`, `registerSocialHubWebhook`): a `server/_core/index.ts` és az `api/[...path].ts` is az `express.json` előtt hívja. Nyers törzs (64 KB, tömörítés nélkül, bármely Content-Type). Sorrend: titok (503) → időbélyeg ±300 mp és HMAC-SHA256 állandó idejű összehasonlítással (401) → JSON → fejléc és törzs azonosítójának, típusának egyezése (400) → ismeretlen típus kihagyva (200) → feldolgozás. Feldolgozási hibánál 503, a Social Hub újraküldi. A válaszban és a naplóban nincs törzs, titok, aláírás.

**Feldolgozás** (`webhookStore.ts`): eseményenként egy tranzakció, külső hívás nélkül. Csak a `social_hub_post_deliveries` sora hat (`socialHubClientId` + `socialHubPostId`, és a poszt profilja is egyezik); minden más 2xx, írás nélkül. A döntést megalapozó olvasások `FOR UPDATE`-ek (a TiDB sima SELECT-je pillanatképet ad). Zárolási sorrend: napló-sor (elsődleges kulcs) → poszt → állapot → értesítés; a küldési kísérletet szándékosan nem zároljuk, mert a `finishSent` fordított sorrendben zárol.

**Szabályok:**
- Állapot (`postState.ts`): csak az események halmazától függ, az érkezési sorrendtől nem. Régebbi nem ír felül újabbat (ezredmásodperc), azonos időnél rangsor; ha a poszt valaha megjelent, a `post.failed` soha nem érvényes.
- A `content_posts`-ot csak a `post.published` írja (`published` + `publishedAt`, a meglévő `publishedAt` marad). Így a régi ütemező (`status='scheduled'`, feltételes foglalás és visszaállítás) nem küldi ki újra; a `scheduled_posts` sorait semmi nem küldi ki.
- Értesítés: `post.failed` és `post.changes_requested`, ha az állapot érvényre jutott; posztonként és állapotonként egy olvasatlan, az aktív profilfelhasználóknak.
- AI-memória: `post.approved` → `approved_pattern`, `post.changes_requested` → `rejected_pattern`, a küldéskori szövegből (sikeres kísérlet törzse, a `sentHash`-sel igazolva; a hash-összetétel a `drafts.ts` `hashDraftContent`-je, nem változhat), legfeljebb 500 karakter. Ha a szöveg nem azonosítható, nem íródik. Ok nincs benne, mert a webhook nem küldi.
- Jelvény: `socialHub.postStates` (`assertProfileOwnership`), a poszt legutóbb sikeresen küldött változatáé; nem hív Social Hubot, hiányzó táblánál üres.

**Táblák** (`drizzle/0027_social_hub_webhook.sql`, csak új táblák): `social_hub_webhook_secret`, `social_hub_webhook_events`, `social_hub_post_states`, `social_hub_memory_marks`. A három `profileId`-s a profiltörlés kaszkádjában is szerepel.

**Ismert korlátok:** az ismeretlen vagy újraküldéssel felülírt `socialHubPostId` eseményei kimaradnak (2xx). Egyszerre egy titok él, titokcserénél a Social Hub is azonnal az újjal ír alá, ezért a két oldalt egymás után kell átállítani (közben 401, amit a Social Hub kb. 2,5 óráig újraküld). A régi ütemezőn éppen kimenő posztot a `post.published` nem állítja meg. A feldolgozott események sorai nem törlődnek maguktól.

## 11/d. Márkaprofil-szinkron a Social Hubba (G2)

**Állapot:** kész (2026-11-24). Valódi Social Hubbal és valódi adatbázissal még nem futott; a tesztek mock HTTP-vel és hamis tárolóval mennek (`server/social-hub-brand.test.ts`, `server/social-hub-brand-store.test.ts`). Szerződés: `PUT /clients/{id}/brand-profile`, a teljes szinkronizált profilt cseréli, ezért mindig a teljes állapot megy.

**Leképezés** (`brandProfile.ts`, tiszta függvények): `voice` = hangnem, stílus, kerülendő és javasolt kulcsszavak szövege; `pillars` = csak az aktív pillérek, vágás után is egyedi névvel; `required_phrases`, `forbidden_phrases`, `required_disclaimer` = kizárólag az új mezők. A Social Hub ezek alapján megállítja a posztot, ezért a `brandVoice.keywords` és `.avoid` soha nem kerülhet a listákba. Ami nem fér bele, arról figyelmeztetés készül (`BRAND_LIMITS`, UTF-16 egység). Az új mezők mentése a korlátot túllépő adatot elutasítja, és azt is, ha egy tiltott kifejezés (kisbetűsítve, részszövegként) kötelezőben vagy a záradékban szerepel.

**Végpontok:** `socialHub.brandRules.get/save/sync` (`assertProfileOwnership`). A `get` nem hív Social Hubot: a függő változást a jelenlegi párosításból, a kapcsolat címének hash-éből és a tárolt tartalomhash-ből számolja.

**Mikor fut:** a `profiles.upsert` után, ha a bemenetben `brandVoice` vagy `contentPillars` van (az új profil ágán is; szerveroldalon más nem ír márkaadatot), és az új mezők mentése után. Csak párosított profilra, olvasható kapcsolattal, különben néma kihagyás. A mentés legfeljebb kb. 2 mp-ig vár (az adatbázis-műveletekkel együtt), a hiba soha nem jut ki. Vercelen a háttérrész megállhat: az elmaradt változást a felület mutatja, a „Szinkronizálás most” pótolja. Önálló háttér-újrapróbálás nincs.

**Tábla** (`drizzle/0028_social_hub_brand_profile.sql`, csak új tábla; csak a `brandStore.ts` kezeli): `social_hub_brand_profiles`, profilonként egy sor: az új mezők, `requestedRev`/`syncedRev`, bérlet (token, lejárat ezredmásodpercben, az adatbázis órájával), a legutóbbi cél (azonosító, ügyfél, címhash), `maybeSent`, tartalomhash, utolsó siker, hibakód. A profiltörlés kaszkádjában szerepel. Sort csak a profilsor zárolásával hoz létre, és a `deleteProfile` is a profilsort zárolja először, így törölt profilhoz nem jön (vissza) sor. Hiányzó táblánál a mentés működik, szinkron nincs.

**Sorrendvédelem:** mentés után nő a `requestedRev`; profilonként egy bérlet. A birtokos a változásszám kiolvasása után olvassa a teljes állapotot; a cél és a kísérlet ténye a PUT előtt, a bérletet és a párosítást ellenőrző egyetlen UPDATE-ben rögzül; közben érkezett mentésnél legfeljebb 3 körig ismétel; lejárt bérlettel nem küld és nem ír. Bizonytalan kimenet (időtúllépés, hálózat, 5xx, rossz 2xx, 429 – a `classifyFailure` szerint) után 60 mp-ig nem indul új küldés. A 400/401/404 biztos hiba, ha ugyanabban a hívásban nem volt előtte 5xx. Teljesen üres profil csak akkor megy ki, ha erre a párosításra már ment (vagy mehetett) valami.

**Ismert korlátok:**
- Az alárkákra (`profile_brands`) nincs szinkron, mert nincs saját márkaprofiljuk.
- Párosítás megszüntetésekor, ügyfél- vagy kapcsolatváltáskor a régi Social Hub-ügyfélnél maradó márkaprofilt nem töröljük. Új párosítás után az első szinkron a következő mentéskor vagy a gombbal indul.
- Ha a Social Hub a védelmi időn túl dolgoz fel egy késve beérő kérést, az felülírhatja az újabbat; a következő mentés vagy a gomb helyreállítja.

**Űrlapok:** a Beállítások → Márka és a profiloldal szerkesztője `activeProfile.id` váltásakor (csak akkor) áll át az új profil adataira, így egyik ügyfél adata nem menthető a másikhoz.

## 11/e. Pillérenkénti teljesítmény-visszacsatolás (G3)

**Hol:** Riportok → „Pillérek teljesítménye” kártya (`reports.pillarPerformance`, alapból az előző naptári hónap), és a havi tartalomterv (`content.generateMonthlyPlan`) promptja.

**Működés:** a profil Social Hubba küldött posztjai (`social_hub_post_deliveries`, a megjelenés ideje a `social_hub_post_states.publishedAtMs`-ből, különben a `published` állapotú poszt `publishedAt`-je) és a Social Hub `GET /clients/{id}/metrics` `posts[]` része (célonként a legutóbbi mérés; a `mock:*` provider kimarad). Az ügyfél-azonosítót a kézbesítési napló adja, márkánként külön ügyfél is lehet. Mérési ablak: a hónap elejétől legfeljebb 91 napig, de legfeljebb ma. Interakció = likes + comments + shares + saves; elérés = reach, ennek híján impressions vagy views. Pillérenként az átlagos interakció/poszt és az összes mért poszt átlagának hányadosa dönt: ≥ 1,2 „növeld” (+5 százalékpont), ≤ 0,8 „csökkentsd” (−5), 2 mért poszt alatt „kevés adat”. A javasolt arányt csak a profil aktív pillérei kapják (aktív pillér híján a mért pillérek); a profil `contentPillars.percentage` értékeiből indul (ezek híján egyenlő elosztás), legalább 5%, összesen 100%. A tervgenerálás a tervezett hónap előtti legutóbbi lezárt hónapot értékeli. A számítás determinisztikus (`server/reports/pillarPerformance.ts`), a modell csak a kész szöveget kapja (`buildPillarPlanHint`).

**Hibakezelés:** csak olvas, nem ír adatbázisba. Kapcsolat híján nincs hívás. A tervgenerálás rövid időkorláttal, újrapróbálás nélkül kéri le (`loadPillarPlanHint`), hiba vagy adat híján a terv a régi módon készül. Séma- és migrációváltozás nincs.

## 12. GitHub repo

```
https://github.com/attilagyorfi/growth_engine
```

Branch: `main` – mindig a legfrissebb, deployolt verzió.

---

## 13. Fontos emlékeztetők

1. **Stripe sandbox igénylés** – 2026. június 29-ig kell igényelni, különben elvész a teszt környezet.
2. **Éves előfizetés billing módja** – Jelenleg `mode: "payment"` (egyszeri díj). Ha visszatérő éves számlázást szeretnél, váltsd `mode: "subscription"`-ra.
3. **routers.ts splitolása** – Ha a fájl 2500 sor fölé nő, split-elni kell `server/routers/` mappába.
4. **AI Memory UI** – Az `ai_memories` tábla tele van adattal, de nincs UI hozzá.
5. **Social publishing** – A `social_tokens` és `publishing_logs` infrastruktúra kész, de az API hívások hiányoznak.

---

*Utolsó frissítés: 2026. május 05. | Verzió: checkpoint `5f973e7c`*
