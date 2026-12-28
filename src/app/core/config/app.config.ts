export const appConfig = {
  name: 'NewsGPT',
  hindiName: 'न्यूज़ जीपीटी',
  tagline: 'कम शब्दों में पूरी खबर',
  supabaseUrl: 'https://yfairppdoxbgkpvspbep.supabase.co',
  supabasePublishableKey: 'sb_publishable_pGIsBhrV4PkmgnykWlv_1A_CxTJJxz8',
  // Deployed website (no trailing slash). The Android app calls /api/news on it.
  webAppUrl: 'https://YOUR-SITE.vercel.app',
  defaultLocation: 'भदोही',
  // Cloudflare Turnstile PUBLIC site key for the reporter apply form. Leave empty to skip the check.
  // (The secret key never goes in the app or the repository.)
  turnstileSiteKey: '',
};
