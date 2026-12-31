export interface AppRuntimeConfig {
  readonly name: string;
  readonly hindiName: string;
  readonly tagline: string;
  readonly supabaseUrl: string;
  readonly supabasePublishableKey: string;
  /** Deployed HTTPS web origin (no trailing slash). Empty string when unconfigured. */
  readonly webAppUrl: string;
  /** True only when webAppUrl is a real HTTPS origin (not a placeholder). */
  readonly isNativeApiConfigured: boolean;
  readonly defaultLocation: string;
  readonly defaultAreaId: string;
}

function resolveWebAppUrl(): string {
  const fromGlobal =
    typeof globalThis !== 'undefined' &&
    typeof (globalThis as { __NEWSGPT_API_BASE_URL__?: unknown }).__NEWSGPT_API_BASE_URL__ ===
      'string'
      ? ((globalThis as { __NEWSGPT_API_BASE_URL__?: string }).__NEWSGPT_API_BASE_URL__ ?? '')
      : '';
  const candidate = fromGlobal.trim().replace(/\/+$/, '');
  if (!candidate || /YOUR-SITE\.vercel\.app/i.test(candidate)) return '';
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return parsed.origin;
    }
    return '';
  } catch {
    return '';
  }
}

const resolvedWebAppUrl = resolveWebAppUrl();

export const appConfig: AppRuntimeConfig = {
  name: 'NewsGPT',
  hindiName: 'न्यूज़ जीपीटी',
  tagline: 'कम शब्दों में पूरी खबर',
  supabaseUrl: 'https://yfairppdoxbgkpvspbep.supabase.co',
  supabasePublishableKey: 'sb_publishable_pGIsBhrV4PkmgnykWlv_1A_CxTJJxz8',
  webAppUrl: resolvedWebAppUrl,
  isNativeApiConfigured: resolvedWebAppUrl.length > 0,
  defaultLocation: 'भदोही',
  defaultAreaId: 'in-up-bhadohi',
};
