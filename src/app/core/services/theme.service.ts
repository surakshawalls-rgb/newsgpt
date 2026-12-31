import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, afterNextRender, inject, signal } from '@angular/core';
import { NewsDbService } from './news-db.service';

export type ThemeMode = 'light' | 'dark' | 'system';

const THEME_STORAGE_KEY = 'newsgpt-theme-v2';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly db = inject(NewsDbService);
  private media?: MediaQueryList;

  readonly mode = signal<ThemeMode>('light');
  readonly resolved = signal<'light' | 'dark'>('light');

  constructor() {
    afterNextRender(() => {
      this.media = window.matchMedia?.('(prefers-color-scheme: dark)');
      this.media?.addEventListener?.('change', () => {
        if (this.mode() === 'system') this.apply('system');
      });
      this.restore();
    });
  }

  setMode(mode: ThemeMode): void {
    this.mode.set(mode);
    this.apply(mode);
    if (this.isBrowser) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, mode);
      } catch {
        // Ignore storage quota / privacy mode errors.
      }
      void this.db.setPreference('theme-v2', mode);
    }
  }

  toggle(): void {
    this.setMode(this.resolved() === 'dark' ? 'light' : 'dark');
  }

  private restore(): void {
    let saved: ThemeMode | null = null;
    try {
      const value = localStorage.getItem(THEME_STORAGE_KEY);
      if (value === 'light' || value === 'dark' || value === 'system') {
        saved = value;
      }
    } catch {
      saved = null;
    }

    const initial = saved ?? 'light';
    this.mode.set(initial);
    this.apply(initial);

    void this.db.getPreference<ThemeMode>('theme-v2').then((idbTheme) => {
      if (idbTheme === 'light' || idbTheme === 'dark' || idbTheme === 'system') {
        this.mode.set(idbTheme);
        this.apply(idbTheme);
      }
    });
  }

  private apply(mode: ThemeMode): void {
    if (!this.isBrowser) return;
    const isDark = mode === 'dark' || (mode === 'system' && Boolean(this.media?.matches));
    this.resolved.set(isDark ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isDark ? '#0c0d10' : '#ffffff');
    }
  }
}
