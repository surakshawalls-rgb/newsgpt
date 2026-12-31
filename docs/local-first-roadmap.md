# NewsGPT — Local-First, Zero-Paid-AI Architecture Roadmap

**Audit Date:** 31 December 2026  
**Repository:** `D:\All Projects\NewsGPT`  
**Stack:** Angular 21 (standalone + signals + RxJS + SSR), Express 5 Node server, Capacitor 9 Android, Supabase/PostgreSQL 17 (`yfairppdoxbgkpvspbep`), Firebase Cloud Messaging, Tailwind CSS v4, IndexedDB (`NewsDbService`).

## 1. Non-Negotiable Principles
- **Zero paid AI:** No Gemini/OpenAI/Claude APIs, paid translation, embeddings, or trials that can start billing. All core reader features run with deterministic Hindi/English TypeScript logic.
- **No heavy client payloads:** No shipped LLM, vector DB, or large model packs in the default reader bundle. `tesseract.js` is lazy-loaded only inside the staff newsroom studio.
- **Truthful local-first news:** Never relabel national/unrelated stories as the user's selected district. Show honest empty states with Nearby/State options when local coverage is sparse.
- **Privacy by default:** Public reading works without login. Manual location selection works without GPS. No continuous GPS or persistent coordinate storage.
- **Role enforcement server-side:** All admin/reporter mutations and reads enforce Supabase RLS + MFA (`aal2`) inside PostgreSQL.

## 2. Phase 0 Audit Findings (Verified)

### Route Inventory (`src/app/app.routes.ts`)
- **Public (prerendered):** `/`, `/reels`, `/search`, `/saved`, `/login`
- **Admin (client, `adminGuard` + MFA):** `/admin`, `/admin/publish`, `/admin/news`, `/admin/team`, `/admin/notifications`, `/admin/profile`, `/admin/providers` *(currently `ComingSoonComponent`)*
- **Reporter (client, `reporterGuard`):** `/reporter`, `/reporter/publish`, `/reporter/publish/:id`, `/reporter/stories`, `/reporter/profile`, `/reporter/guidelines`, `/reporter/alerts` *(currently `ComingSoonComponent`)*

### Live Supabase Status (`yfairppdoxbgkpvspbep`, Postgres 17.12)
- Synced migrations: `202612050001` → `202612170003`, `202612310001` (`admin_publish_story`), `202612310002` (`newsroom_profiles`).
- Remote-only migrations (present on remote, absent in local git history): `202612210001` (`reporter_signup_admin`), `202612220001` (`reporter_portal`), `202612230001` (`news_provider_settings`), `202612240001` (`admin_mfa_switch`), `202612250001` (`reporter_verification`), `202612260001` (`fix_applicant_upload_policy`), `202612270001` (`reporter_trial_limits`). **Do not run `migration repair --status reverted` on these.**
- New additive migration prepared locally (not pushed yet): `202612310003_geo_areas_and_local_feed.sql`.

### Baseline Build & Test Evidence (Before Phase 1)
- **Unit tests:** `17/17` files, `74/74` passed (`npm test -- --watch=false`).
- **Node server tests:** `3/3` passed (`news-proxy.test.mjs`, `youtube-transcript.test.mjs`).
- **Web production build (`npm run build:web`):** Initial raw `666.76 kB` (`171.46 kB` transfer). Warnings: initial budget > `500 kB`, component styles `home.component.scss` `6.36 kB`, `app.scss` `6.92 kB`, `ai-news-studio.component.scss` `4.98 kB`, `reels.component.scss` `4.79 kB`.

### Production Blockers Identified & Addressed in Phase 0
| Item | Status | Action Taken |
| --- | --- | --- |
| `app.config.ts` hardcoded `https://YOUR-SITE.vercel.app` | Fixed | Replaced with validated runtime resolver (`__NEWSGPT_API_BASE_URL__`) + `isNativeApiConfigured` flag |
| `src/server.ts` hardcoded LAN IP `192.168.31.68` | Fixed | Switched to `ALLOWED_HOSTS` env var defaulting to `localhost,127.0.0.1` |
| `LocationService` opened GPS automatically inside `openPrompt()` & overwrote manual areas | Fixed in Phase 1 | Manual selection vs explicit GPS consent separated; `selectionSource: 'manual'` locked against background overwrite |
| `NewsService` relabeled provider stories blindly with requested district | Fixed in Phase 1 | Evidence-verified location matcher (`area_match` / `nearby_match` / `unverified`) + unified `getScopedFeed()` |
| `HomeComponent` shuffled stories randomly & polled every 60s | Fixed in Phase 1 | Deterministic local-first ranking, active-request race guard, 10-min foreground TTL, non-disruptive `"N new stories"` indicator |
| `NewsAiService` padded reading time (`+140`), unused `cloud` engine label, fake takeaway filler on headline-only stories | Fixed in Phase 1 | Honest `summaryKind` (`headline_only` / `excerpt` / `full`), truthful word-count reading time, removed `cloud` label |

## 3. Phased Execution Plan
1. **Phase 0 & 1 (Current):** Baseline/config hardening, canonical geo registry (UP districts + major pan-India states/metros + Hindi/English aliases + child localities), manual vs GPS consent separation, evidence-verified strict Local/Nearby/State/India/World feed, deterministic ranking, race guards, and grounded AI honesty fixes.
2. **Phase 2 (Next):** Complete `/admin/providers` source registry with licensing/rights tracking, scheduled server-side ingestion (eliminating per-client RSS/GDELT fanout), hardened XML parsing, SSRF guards, deduplication & developing-story clustering, keyset DB pagination.
3. **Phase 3:** Full deterministic Smart Local Engine (extractive 30–60 word briefs, 5W1H extraction, coverage comparison, strict headline-only UX, optional OS voice search).
4. **Phase 4:** `/news/:slugOrId` detail pages for original reporting, `/local/:state/:district` SEO pages, `/history` route, structured civic/public notices with expiry, local news tips, and report-correction flow.
5. **Phase 5:** District-targeted FCM topics (`local_<areaId>_hi/en`), quiet hours, delivery ledger, complete `/reporter/alerts`, editorial verification queue.
6. **Phase 6:** Bundle slimming (< 500 kB initial), normalized IndexedDB v2 byte budget, low-end Android & slow-network benchmarking, quota alerting.
