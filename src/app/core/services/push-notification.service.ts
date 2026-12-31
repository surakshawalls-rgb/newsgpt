import { Injectable, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { appConfig } from '../config/app.config';
import { NewsArticle } from '../models/news.models';
import { Language, LanguageService } from './language.service';
import { LocationService } from './location.service';

export interface AlertSettings {
  breaking: boolean;
  briefings: boolean;
  localBreaking: boolean;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  maxPerDay: number;
}

const SETTINGS_KEY = 'newsgpt-alerts-v1';
const ALLOWED_KEY = 'newsgpt-alerts-allowed-v1';
const LAST_LOCAL_TOPIC_KEY = 'newsgpt-alerts-local-topic-v1';
const ALLOWED_RECHECK_MS = 5 * 60 * 1000;
const ALL_TOPICS = ['news_hi', 'news_en', 'brief_hi', 'brief_en'] as const;

/**
 * Builds a Firebase-safe topic name for district-level alerts: `local_<areaId>_<lang>`.
 * Returns null if the area ID is missing or cannot be sanitized cleanly.
 */
export function buildLocalTopicName(areaId: string | null | undefined, language: Language): string | null {
  if (!areaId) return null;
  const safe = areaId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!safe || safe.length > 80) return null;
  return `local_${safe}_${language}`;
}

/**
 * Returns true when `now` falls inside the configured HH:MM quiet-hours window
 * (supports overnight spans such as 22:00 -> 07:00).
 */
export function isWithinQuietHours(now: Date, startHHMM: string, endHHMM: string): boolean {
  const parseMinutes = (value: string): number | null => {
    const match = /^(\d{2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h > 23 || m > 59) return null;
    return h * 60 + m;
  };
  const start = parseMinutes(startHHMM);
  const end = parseMinutes(endHHMM);
  if (start === null || end === null || start === end) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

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
    const max = typeof saved.maxPerDay === 'number' ? Math.min(20, Math.max(1, Math.round(saved.maxPerDay))) : 5;
    return {
      breaking: saved.breaking !== false,
      briefings: saved.briefings !== false,
      localBreaking: saved.localBreaking !== false,
      quietHoursEnabled: saved.quietHoursEnabled === true,
      quietStart: typeof saved.quietStart === 'string' ? saved.quietStart : '22:00',
      quietEnd: typeof saved.quietEnd === 'string' ? saved.quietEnd : '07:00',
      maxPerDay: max,
    };
  } catch {
    return {
      breaking: true,
      briefings: true,
      localBreaking: true,
      quietHoursEnabled: false,
      quietStart: '22:00',
      quietEnd: '07:00',
      maxPerDay: 5,
    };
  }
}

/** Keeps the Android app subscribed to language + district alerts and opens the tapped story. */
@Injectable({ providedIn: 'root' })
export class PushNotificationService {
  private readonly lang = inject(LanguageService);
  private readonly location = inject(LocationService);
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
      const areaId = this.location.canonicalAreaId();
      const settings = this.settings();
      const allowed = this.allowed();
      if (!this.lang.selected() || !Capacitor.isNativePlatform()) return;
      this.queue = this.queue
        .then(() => this.subscribe(language, areaId, settings, allowed))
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
    this.settings.update((current) => {
      const next = { ...current, ...change };
      next.maxPerDay = Math.min(20, Math.max(1, Math.round(next.maxPerDay || 5)));
      return next;
    });
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings()));
    } catch {
      // Without storage, the choice lasts until the app closes.
    }
  }

  isQuietNow(now = new Date()): boolean {
    const s = this.settings();
    return s.quietHoursEnabled && isWithinQuietHours(now, s.quietStart, s.quietEnd);
  }

  private readLastLocalTopic(): string | null {
    try {
      return localStorage.getItem(LAST_LOCAL_TOPIC_KEY);
    } catch {
      return null;
    }
  }

  private writeLastLocalTopic(topic: string | null): void {
    try {
      if (topic) localStorage.setItem(LAST_LOCAL_TOPIC_KEY, topic);
      else localStorage.removeItem(LAST_LOCAL_TOPIC_KEY);
    } catch {
      // Best-effort topic tracking.
    }
  }

  private async open(data: Record<string, string> | undefined): Promise<void> {
    if (data?.['articleId']) {
      await this.router.navigate(['/news', data['articleId']]);
    } else {
      await this.router.navigateByUrl('/reels');
    }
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
    areaId: string | null,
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

    const previousLocalTopic = this.readLastLocalTopic();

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
      if (previousLocalTopic) {
        try {
          await FirebaseMessaging.unsubscribeFromTopic({ topic: previousLocalTopic });
        } catch {
          // Ignore if already removed.
        }
        this.writeLastLocalTopic(null);
      }
      return;
    }

    const wantsAny = settings.breaking || settings.briefings || settings.localBreaking;
    if (wantsAny) {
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

    const desiredLocalTopic = settings.localBreaking ? buildLocalTopicName(areaId, language) : null;
    if (previousLocalTopic && previousLocalTopic !== desiredLocalTopic) {
      try {
        await FirebaseMessaging.unsubscribeFromTopic({ topic: previousLocalTopic });
      } catch {
        // Ignore stale unsubscribe errors.
      }
    }
    if (desiredLocalTopic && desiredLocalTopic !== previousLocalTopic) {
      await FirebaseMessaging.subscribeToTopic({ topic: desiredLocalTopic });
    }
    this.writeLastLocalTopic(desiredLocalTopic);
  }
}
