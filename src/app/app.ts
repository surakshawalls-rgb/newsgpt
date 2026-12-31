import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, HostListener, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { appConfig } from './core/config/app.config';
import type { GeoArea } from './core/data/geo-areas';
import { NEWS_CATEGORIES, NEWS_CATEGORY_LABELS_EN, NEWS_TOPIC_KEYS } from './core/models/news.models';
import { GeoRegistryService } from './core/services/geo-registry.service';
import { Language, LanguageService } from './core/services/language.service';
import { LocalNewsArea, LocationService, PRESET_LOCAL_AREAS } from './core/services/location.service';
import { NewsAiService } from './core/services/news-ai.service';
import { PushNotificationService } from './core/services/push-notification.service';
import { ThemeService } from './core/services/theme.service';

/** Pages that render without the public top bar and prompts. */
function isStandalonePath(path: string): boolean {
  return /^\/(admin|reporter|login)(?:[/?#]|$)/.test(path);
}

@Component({
  selector: 'app-root',
  imports: [NgTemplateOutlet, FormsModule, RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class NewsApp {
  readonly sections = NEWS_CATEGORIES.slice(1).map((hi, i) => ({
    hi,
    en: NEWS_CATEGORY_LABELS_EN[i + 1],
    key: NEWS_TOPIC_KEYS[i + 1],
  }));
  readonly links = [
    { path: '/', hi: 'होम', en: 'Home', icon: 'M3 10l9-7 9 7v11h-6v-7H9v7H3z' },
    { path: '/reels', hi: 'रील्स', en: 'Reels', icon: 'M4 3h16v18H4z M10 8l6 4-6 4z' },
    { path: '/search', hi: 'खोज', en: 'Search', icon: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6' },
    { path: '/saved', hi: 'सहेजी', en: 'Saved', icon: 'M5 3h14v18l-7-5-7 5z' },
  ];
  readonly presetAreas = PRESET_LOCAL_AREAS;

  readonly lang = inject(LanguageService);
  readonly location = inject(LocationService);
  readonly geo = inject(GeoRegistryService);
  readonly theme = inject(ThemeService);
  readonly ai = inject(NewsAiService);

  readonly areaQuery = signal('');
  readonly areaStateFilter = signal<string | null>(null);
  readonly geoStates = this.geo.getStates();
  readonly filteredAreas = computed(() =>
    this.geo.search(this.areaQuery(), this.areaStateFilter(), 12),
  );

  protected readonly title = signal(appConfig.hindiName);
  private readonly push = inject(PushNotificationService);
  private readonly router = inject(Router);

  /** Admin, reporter and login pages render alone, without the public language/location prompts and navigation. */
  readonly isAdminRoute = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => isStandalonePath(event.urlAfterRedirects)),
    ),
    {
      initialValue: typeof window !== 'undefined' && isStandalonePath(window.location.pathname),
    },
  );

  private readonly drawer = viewChild<ElementRef<HTMLDialogElement>>('drawer');

  @HostListener('window:resize')
  closeMobileMenuOnDesktop(): void {
    const menu = this.drawer()?.nativeElement;
    if (menu?.open && window.matchMedia('(min-width: 901px)').matches) menu.close();
  }

  ifBackdrop(event: MouseEvent, drawer: HTMLDialogElement): void {
    if (event.target === drawer) drawer.close();
  }

  chooseLanguage(language: Language): void {
    this.lang.choose(language);
    this.location.startInitialDetection();
  }

  pickPresetArea(area: LocalNewsArea): void {
    if (typeof this.location.setManualArea === 'function') {
      this.location.setManualArea(area);
      this.areaQuery.set('');
    }
  }

  pickGeoArea(area: GeoArea): void {
    if (typeof this.location.selectGeoArea === 'function') {
      this.location.selectGeoArea(area);
    } else if (typeof this.location.setManualArea === 'function') {
      this.location.setManualArea({
        district: this.lang.language() === 'hi' ? area.nameHi : area.nameEn,
        state: this.geo.stateName(area, this.lang.language()),
        areaId: area.id,
      });
    }
    this.areaQuery.set('');
  }
}
