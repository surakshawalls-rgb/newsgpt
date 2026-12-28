import { appConfig } from '../config/app.config';

/** The small part of Cloudflare Turnstile that the apply form uses. */
export interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      'expired-callback': () => void;
      'error-callback': () => void;
    },
  ): string;
  reset(widgetId?: string): void;
  remove(widgetId?: string): void;
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** True only when a Turnstile site key has been put in app.config.ts. Otherwise the check is skipped. */
export function turnstileEnabled(): boolean {
  return Boolean((appConfig as { turnstileSiteKey?: string }).turnstileSiteKey);
}

let loading: Promise<TurnstileApi | null> | null = null;

/** Loads the Turnstile script once. Gives null if it cannot load (offline, blocked). */
export function loadTurnstile(): Promise<TurnstileApi | null> {
  const existing = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
  if (existing) return Promise.resolve(existing);
  loading ??= new Promise<TurnstileApi | null>((resolve) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve((window as unknown as { turnstile?: TurnstileApi }).turnstile ?? null);
    script.onerror = () => {
      loading = null;
      resolve(null);
    };
    document.head.appendChild(script);
  });
  return loading;
}
