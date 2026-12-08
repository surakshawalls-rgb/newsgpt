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
supabase functions deploy fetch-gdelt
```

Review `supabase/migrations/202612050001_initial_schema.sql` before applying it. Store privileged service credentials only in Supabase secrets; never in Angular or the Android project.

## News ingestion

News requests go through the same-origin `/api/news` endpoint to avoid browser CORS errors. GDELT is the primary keyless provider; if it is rate-limited or unavailable, the server falls back to Google News RSS. Successful responses are cached for five minutes and provider requests are paced. The feeds provide headlines and publisher links, not full authorized articles; preserve publisher attribution.

`npm start` launches the Angular dev server and its local news proxy. The production `/api/news` handler is provided for Vercel deployments.

The home-page category tabs run separate GDELT searches for Bhadohi, Uttar Pradesh, India-wide news, and topic areas such as politics, education, jobs, business, agriculture, health, and sports. Search results link to the original publisher.

## Deployment

`vercel.json` is prepared for a production web build. Configure the final domain, environment variables, AdSense, legal pages, Firebase, and notification credentials before deployment.
