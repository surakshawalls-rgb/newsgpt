import { Injectable, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { appConfig } from '../config/app.config';
import { NewsArticle } from '../models/news.models';
import { Language, LanguageService } from './language.service';

export interface AlertSettings {
  breaking: boolean;
  briefings: boolean;
}

const SETTINGS_KEY = 'newsgpt-alerts-v1';
const ALLOWED_KEY = 'newsgpt-alerts-allowed-v1';
const ALLOWED_RECHECK_MS = 5 * 60 * 1000;
const ALL_TOPICS = ['news_hi', 'news_en', 'brief_hi', 'brief_en'] as const;

/** The admin's last known answer, or null if this device has never heard one. */
function cachedAllowed(): boolean | null {
  try {
    const saved = localStorage.getItem(ALLOWED_KEY);
    return saved === 'true' ? true : saved === 'false' ? false : null;
  } catch {
    return null;
  }
}

function savedSettings(): AlertSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    return { breaking: saved.breaking !== false, briefings: saved.briefings !== false };
  } catch {
    return { breaking: true, briefings: true };
  }
}

/** Keeps the Android app subscribed to the reader's alerts and opens the tapped story. */
@Injectable({ providedIn: 'root' })
export class PushNotificationService {
  private readonly lang = inject(LanguageService);
  private readonly router = inject(Router);
  private listening = false;
  // Changes are handled one after another, so the last choice wins.
  private queue = Promise.resolve();

  readonly available = Capacitor.isNativePlatform();
  readonly settings = signal(savedSettings());
  /**
   * The admin switch. true = readers are asked and notified, false = paused for everyone,
   * null = not known yet (nothing is asked or changed until the first answer arrives).
   */
  readonly allowed = signal<boolean | null>(cachedAllowed());
  /** The story from the last tapped notification, shown first in Reels. */
  readonly opened = signal<NewsArticle | null>(null);

  constructor() {
    effect(() => {
      const language = this.lang.language();
      const settings = this.settings();
      const allowed = this.allowed();
      if (!this.lang.selected() || !Capacitor.isNativePlatform()) return;
      this.queue = this.queue
        .then(() => this.subscribe(language, settings, allowed))
        .catch((error) => console.warn('Push notifications are unavailable', error));
    });

    if (Capacitor.isNativePlatform()) {
      void this.refreshAllowed();
      setInterval(() => void this.refreshAllowed(), ALLOWED_RECHECK_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void this.refreshAllowed();
      });
    }
  }

  /** Asks the database whether the admin currently allows notifications. */
  private async refreshAllowed(): Promise<void> {
    try {
      const response = await fetch(`${appConfig.supabaseUrl}/rest/v1/rpc/notifications_enabled`, {
        method: 'POST',
        headers: { apikey: appConfig.supabasePublishableKey, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return;
      const value: unknown = await response.json();
      if (typeof value !== 'boolean') return;
      this.allowed.set(value);
      try {
        localStorage.setItem(ALLOWED_KEY, String(value));
      } catch {
        // Without storage, the answer is simply asked for again next time.
      }
    } catch {
      // Offline or unreachable: keep the last known answer.
    }
  }

  update(change: Partial<AlertSettings>): void {
    this.settings.update((current) => ({ ...current, ...change }));
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings()));
    } catch {
      // Without storage, the choice lasts until the app closes.
    }
  }

  private async open(data: Record<string, string> | undefined): Promise<void> {
    await this.router.navigateByUrl('/reels');
    if (!data?.['url'] || !/^https?:\/\//i.test(data['url'])) return;
    this.opened.set({
      id: data['articleId'],
      headline: data['headline'],
      summary: '',
      category: 'सूचना',
      location: '',
      source: data['source'] ?? '',
      sourceUrl: data['url'],
      publishedAt: data['publishedAt'],
      language: this.lang.language(),
    });
  }

  private async subscribe(
    language: Language,
    settings: AlertSettings,
    allowed: boolean | null,
  ): Promise<void> {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');

    if (!this.listening) {
      await FirebaseMessaging.addListener('notificationActionPerformed', (event) => {
        void this.open(event.notification.data as Record<string, string> | undefined);
      });
      this.listening = true;
    }

    if (allowed === null) return;
    if (!allowed) {
      // Paused by the admin: stop asking and drop every alert subscription.
      for (const topic of ALL_TOPICS) {
        try {
          await FirebaseMessaging.unsubscribeFromTopic({ topic });
        } catch {
          // Not subscribed, or permission was never given.
        }
      }
      return;
    }

    if (settings.breaking || settings.briefings) {
      const permission = await FirebaseMessaging.requestPermissions();
      if (permission.receive !== 'granted') return;
    }

    for (const code of ['hi', 'en'] as const) {
      for (const [topic, on] of [
        [`news_${code}`, settings.breaking],
        [`brief_${code}`, settings.briefings],
      ] as const) {
        if (on && code === language) await FirebaseMessaging.subscribeToTopic({ topic });
        else await FirebaseMessaging.unsubscribeFromTopic({ topic });
      }
    }
  }
}