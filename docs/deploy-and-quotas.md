# NewsGPT — Deployment, Environment & Quota Guide

## Environment Configuration
- **Web deployment:** Same-origin `/api/news` and `/api/youtube-transcript`.
- **Node SSR server:** Set `ALLOWED_HOSTS` (comma-separated, e.g. `newsgpt.example.com,localhost`) and `PORT` (default `4000`).
- **Android APK (`Capacitor`):** Set runtime origin `globalThis.__NEWSGPT_API_BASE_URL__` to your deployed HTTPS domain before releasing so `/api/news` and `/api/youtube-transcript` resolve properly without hardcoded placeholders.
- **Secrets:** Never commit Supabase `service_role` keys or FCM server credentials into `src/`. Only the public publishable key lives in client code.

## Applied Migrations (`yfairppdoxbgkpvspbep`)
- **Live on Supabase:** `202612050001` → `202612170003`, `202612310001_admin_publish_story.sql`, `202612310002_newsroom_profiles.sql`, `202612310003_geo_areas_and_local_feed.sql`, `202612310004_source_registry_and_clusters.sql`, `202612310005_civic_notices_tips_corrections.sql`, `202612310006_admin_review_actions.sql` (+ 7 pre-existing remote-only migrations `202612210001`–`202612270001`).

## Quota & Resource Guardrails
- **Client refresh cadence:** Conservative 10-minute foreground check (down from unconditional 60s polling).
- **Provider polling:** Configure each source in `/admin/providers` with `poll_interval_minutes` between `15` and `1440`. Active district sources recommended: 15–30 min; low-demand sources: 1–6 hr.
- **IndexedDB budgets:** Caps at 600 cached articles and 120 history records with TTL pruning on `ai_cache`.
- **Nominatim policy:** Removed from automatic background refresh. Only runs on explicit user-initiated GPS click; manual offline search handles 100% of typing without external requests.
