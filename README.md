# NewsGPT

Angular 21, Supabase, and Capacitor application for Bhadohi/Sant Ravidas Nagar news.

## Commands

```powershell
npm install
npm start
npm run build
npm run build:web
npm run build:android
npx cap sync android
npm test
npm run test:server
```

## Android

Temporary package ID: `com.newsgpt.app`

```powershell
npm run build:android
npx cap sync android
cd android
.\gradlew.bat assembleDebug
adb devices
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Finalize the permanent application ID and signing configuration before Play Store publication.

## Supabase

Project reference: `yfairppdoxbgkpvspbep`

```powershell
supabase login
supabase link --project-ref yfairppdoxbgkpvspbep
supabase db push
supabase functions deploy fetch-gdelt --no-verify-jwt
supabase functions deploy send-news-push --no-verify-jwt
```

Review all migrations before applying them. The initial migration creates the schema; later migrations add feed indexes, notification retry metadata and additional topics. Never run migrations or schedules against production without reviewing them. Store the service-role key, job secret and Firebase service account only in Supabase secrets.

The ingestion function imports attributed Google News RSS headlines and creates drafts by default. Set `NEWS_AUTO_PUBLISH=true` only after confirming publisher rights and an editorial policy. Configure `NEWS_JOB_SECRET` in Supabase secrets and store the matching value and project URL in Vault as `news_job_secret` and `news_project_url`.

Seed and review both Hindi and English topics before enabling `supabase/setup/schedule.sql`. The ingestion schedule rotates through 14 topics approximately every 70 minutes. Push scheduling is deliberately separate in `supabase/setup/schedule-push.sql`; do not enable it until Firebase, device subscriptions and editorial approval are ready.

## News ingestion

The application reads published rows from Supabase. If PostgREST reports PGRST205 because `news_articles` is missing, it temporarily falls back to the same-origin `/api/news` provider, using language- and category-specific searches. This fallback is not persisted; the Supabase migrations are still required for database-backed feeds. `fetch-gdelt` is a legacy function name: scheduled ingestion currently uses Google News RSS and stores attributed headlines, publisher links and optional images. It does not fabricate article summaries or fetch full article text.

The feed shows available results rather than forcing every topic to 30 stories. It reads up to 80 published rows from Supabase and reveals 12 cards at a time. Device localStorage provides cache-first startup for up to 24 hours, while the app refreshes every 60 seconds when visible and online. The same-origin provider proxy caches results for five minutes and can serve last-known results for up to 24 hours after expiry during provider outages or rate limits. If Google News returns a valid empty feed while GDELT is rate-limited, the API returns that empty feed instead of a provider error; failed API responses are not cached by clients. Provider fallback results are not written to Supabase; durable storage requires the migrations, Edge Function secrets and scheduled ingestion described above.

The story card's listen button reads its headline and any available summary using the device's text-to-speech voice in Hindi or English. English speech requests the Indian English (`en-IN`) locale. The **Voice** panel always shows separate English and Hindi settings, even when the interface is in Hindi, and saves each choice separately. On Android, install an English (India) voice in the selected text-to-speech engine's voice-data settings for an Indian accent, then use **Refresh installed voices** in the app. A locale request cannot download or synthesize an uninstalled voice. It uses `@capacitor-community/text-to-speech` on Android/iOS and the browser SpeechSynthesis API on web. News headlines do not include full article text, so the reader does not read the linked publisher's full story.

## Deployment

`vercel.json` is prepared for a production web build. Configure the final domain, Firebase, notification credentials, legal pages and consent controls before deployment. Android push notifications, web push, advertisements, authenticated admin tools, and a physical-device test still require their respective credentials, integrations and approvals.
