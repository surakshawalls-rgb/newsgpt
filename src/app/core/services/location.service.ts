import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, NgZone, afterNextRender, computed, inject, signal } from '@angular/core';
import { timeout } from 'rxjs';
import type { GeoArea } from '../data/geo-areas';
import { GeoRegistryService } from './geo-registry.service';
import { LanguageService } from './language.service';

const CONSENT_KEY = 'newsgpt-location-consent-v1';
const AREA_KEY = 'newsgpt-local-area-v1';
const AREA_ID_KEY = 'newsgpt-area-id-v2';
const SELECTION_SOURCE_KEY = 'newsgpt-area-source-v2';
const RECENT_IDS_KEY = 'newsgpt-area-recent-v2';
const FOLLOWED_IDS_KEY = 'newsgpt-area-followed-v2';
const LAST_CHECK_KEY = 'newsgpt-location-checked-at-v1';
const MAX_RECENT_AREAS = 6;

export interface LocalNewsArea {
  district: string;
  state: string;
  areaId?: string;
}

export const PRESET_LOCAL_AREAS: readonly LocalNewsArea[] = [
  { district: 'भदोही', state: 'उत्तर प्रदेश', areaId: 'in-up-bhadohi' },
  { district: 'वाराणसी', state: 'उत्तर प्रदेश', areaId: 'in-up-varanasi' },
  { district: 'प्रयागराज', state: 'उत्तर प्रदेश', areaId: 'in-up-prayagraj' },
  { district: 'लखनऊ', state: 'उत्तर प्रदेश', areaId: 'in-up-lucknow' },
  { district: 'जौनपुर', state: 'उत्तर प्रदेश', areaId: 'in-up-jaunpur' },
  { district: 'मिर्ज़ापुर', state: 'उत्तर प्रदेश', areaId: 'in-up-mirzapur' },
  { district: 'New Delhi', state: 'Delhi', areaId: 'in-dl-delhi' },
  { district: 'Mumbai', state: 'Maharashtra', areaId: 'in-mh-mumbai' },
];

type LocationStatus = 'idle' | 'locating' | 'resolving' | 'error';
export type LocationSelectionSource = 'manual' | 'gps' | 'none';

@Injectable({ providedIn: 'root' })
export class LocationService {
  private readonly http = inject(HttpClient);
  private readonly zone = inject(NgZone);
  private readonly lang = inject(LanguageService);
  private readonly registry = inject(GeoRegistryService);
  private requestId = 0;

  readonly ready = signal(false);
  readonly area = signal<LocalNewsArea | null>(null);
  readonly selectedArea = signal<GeoArea | null>(null);
  readonly selectionSource = signal<LocationSelectionSource>('none');
  readonly recentAreaIds = signal<string[]>([]);
  readonly followedAreaIds = signal<string[]>([]);
  readonly promptVisible = signal(false);
  readonly status = signal<LocationStatus>('idle');
  readonly error = signal('');

  readonly canonicalAreaId = computed(() => this.selectedArea()?.id ?? this.area()?.areaId ?? null);

  private storedConsent = '';
  private initialDetectionPending = false;

  constructor() {
    afterNextRender(() => this.restore());
  }

  startInitialDetection(): void {
    this.initialDetectionPending = true;
    this.tryStartInitialDetection();
  }

  /**
   * Opens the location picker WITHOUT automatically starting GPS.
   * Users choose manually from the local offline registry or explicitly tap "Use my location".
   */
  openPrompt(): void {
    this.error.set('');
    this.status.set('idle');
    this.promptVisible.set(true);
  }

  selectGeoArea(geo: GeoArea): void {
    this.requestId++;
    const state = this.registry.stateName(geo, this.lang.language());
    const local: LocalNewsArea = {
      district: this.lang.language() === 'hi' ? geo.nameHi : geo.nameEn,
      state,
      areaId: geo.id,
    };
    this.selectedArea.set(geo);
    this.area.set(local);
    this.selectionSource.set('manual');
    this.promptVisible.set(false);
    this.status.set('idle');
    this.error.set('');

    this.persist(AREA_ID_KEY, geo.id);
    this.persist(SELECTION_SOURCE_KEY, 'manual');
    this.persist(AREA_KEY, JSON.stringify({ district: local.district, state: local.state }));
    this.pushRecentArea(geo.id);
  }

  setManualArea(area: LocalNewsArea): void {
    const resolved =
      (area.areaId ? this.registry.getById(area.areaId) : null) ??
      this.registry.resolveLegacy(area.district, area.state);

    if (resolved) {
      this.selectGeoArea(resolved);
      return;
    }

    this.requestId++;
    const cleaned = { district: area.district.trim(), state: area.state.trim() };
    if (!cleaned.district) return;
    this.selectedArea.set(null);
    this.area.set(cleaned);
    this.selectionSource.set('manual');
    this.promptVisible.set(false);
    this.status.set('idle');
    this.error.set('');
    this.persist(SELECTION_SOURCE_KEY, 'manual');
    this.persist(AREA_KEY, JSON.stringify(cleaned));
  }

  toggleFollowArea(areaId: string): void {
    const current = this.followedAreaIds();
    const next = current.includes(areaId)
      ? current.filter((id) => id !== areaId)
      : [...current, areaId];
    this.followedAreaIds.set(next);
    this.persist(FOLLOWED_IDS_KEY, JSON.stringify(next));
  }

  clearRecentAreas(): void {
    this.recentAreaIds.set([]);
    try {
      localStorage.removeItem(RECENT_IDS_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  /**
   * Explicit user-initiated GPS lookup. Never overwrites a manually selected location
   * when invoked silently (`showErrors = false`).
   */
  requestLocation(showErrors = true): void {
    if (!showErrors && this.selectionSource() === 'manual') {
      return;
    }

    const requestId = ++this.requestId;
    this.error.set('');
    this.status.set('locating');

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      this.fail(
        this.lang.t(
          'इस डिवाइस पर स्थान की सुविधा उपलब्ध नहीं है।',
          'Location is not available on this device.',
        ),
        showErrors,
      );
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        this.zone.run(() => {
          if (requestId !== this.requestId) return;
          this.status.set('resolving');
          this.lookupArea(position.coords.latitude, position.coords.longitude, requestId, showErrors);
        });
      },
      (error: GeolocationPositionError) => {
        this.zone.run(() => {
          if (requestId !== this.requestId) return;
          const message =
            error.code === error.PERMISSION_DENIED
              ? this.lang.t(
                  'स्थान की अनुमति नहीं मिली। नीचे से अपना जिला स्वयं चुनें।',
                  'Location permission was denied. Choose your district manually below.',
                )
              : this.lang.t(
                  'आपका स्थान नहीं मिल सका। फिर प्रयास करें या जिला स्वयं चुनें।',
                  'Could not determine your location. Retry or choose your district manually.',
                );
          this.fail(message, showErrors);
        });
      },
      { enableHighAccuracy: false, maximumAge: 15 * 60 * 1000, timeout: 10_000 },
    );
  }

  skipLocation(): void {
    this.requestId++;
    this.area.set(null);
    this.selectedArea.set(null);
    this.selectionSource.set('none');
    this.promptVisible.set(false);
    this.status.set('idle');
    this.error.set('');
    this.persist(CONSENT_KEY, 'declined');
    this.removeStoredArea();
  }

  keepCurrentArea(): void {
    if (!this.area()) {
      this.skipLocation();
      return;
    }
    this.requestId++;
    this.promptVisible.set(false);
    this.status.set('idle');
    this.error.set('');
  }

  private pushRecentArea(areaId: string): void {
    const next = [areaId, ...this.recentAreaIds().filter((id) => id !== areaId)].slice(
      0,
      MAX_RECENT_AREAS,
    );
    this.recentAreaIds.set(next);
    this.persist(RECENT_IDS_KEY, JSON.stringify(next));
  }

  private restore(): void {
    let consent = '';
    let savedArea: LocalNewsArea | null = null;
    let savedAreaId = '';
    let savedSource: LocationSelectionSource = 'none';
    try {
      consent = localStorage.getItem(CONSENT_KEY) ?? '';
      savedArea = this.parseSavedArea(localStorage.getItem(AREA_KEY));
      savedAreaId = localStorage.getItem(AREA_ID_KEY) ?? '';
      const src = localStorage.getItem(SELECTION_SOURCE_KEY);
      if (src === 'manual' || src === 'gps') savedSource = src;
      const recents = JSON.parse(localStorage.getItem(RECENT_IDS_KEY) ?? '[]');
      if (Array.isArray(recents)) {
        this.recentAreaIds.set(recents.filter((id): id is string => typeof id === 'string'));
      }
      const followed = JSON.parse(localStorage.getItem(FOLLOWED_IDS_KEY) ?? '[]');
      if (Array.isArray(followed)) {
        this.followedAreaIds.set(followed.filter((id): id is string => typeof id === 'string'));
      }
    } catch {
      consent = '';
    }

    // Resolve canonical area (migrating legacy district/state preferences safely)
    const canonical =
      (savedAreaId ? this.registry.getById(savedAreaId) : null) ??
      (savedArea ? this.registry.resolveLegacy(savedArea.district, savedArea.state) : null);

    if (canonical) {
      this.selectedArea.set(canonical);
      this.area.set({
        district: savedArea?.district ?? (this.lang.language() === 'hi' ? canonical.nameHi : canonical.nameEn),
        state: savedArea?.state ?? this.registry.stateName(canonical, this.lang.language()),
        areaId: canonical.id,
      });
    } else {
      this.area.set(savedArea);
    }

    this.selectionSource.set(savedArea || canonical ? (savedSource === 'none' ? 'manual' : savedSource) : 'none');
    this.storedConsent = consent;
    const hasArea = Boolean(savedArea || canonical);
    this.promptVisible.set(consent !== 'declined' && !hasArea);
    this.ready.set(true);

    if (this.lang.selected() && consent !== 'declined' && !hasArea) {
      this.initialDetectionPending = true;
    }
    this.tryStartInitialDetection();
  }

  private tryStartInitialDetection(): void {
    if (!this.initialDetectionPending || !this.ready()) return;
    this.initialDetectionPending = false;
    if (this.storedConsent === 'declined' || this.area() || this.selectionSource() === 'manual') {
      return;
    }
    this.promptVisible.set(true);
    this.requestLocation();
  }

  private lookupArea(
    latitude: number,
    longitude: number,
    requestId: number,
    showErrors: boolean,
  ): void {
    const params = new HttpParams()
      .set('format', 'jsonv2')
      .set('lat', String(latitude))
      .set('lon', String(longitude))
      .set('zoom', '10')
      .set('addressdetails', '1');

    this.http
      .get<unknown>('https://nominatim.openstreetmap.org/reverse', {
        params,
        headers: { 'Accept-Language': this.lang.language() },
      })
      .pipe(timeout(10_000))
      .subscribe({
        next: (response) => {
          if (requestId !== this.requestId) return;
          const area = this.parseArea(response);
          if (!area) {
            this.fail(
              this.lang.t(
                'आपके जिले का नाम नहीं मिल सका। नीचे से अपना जिला चुनें।',
                'Could not identify your district. Please select it below.',
              ),
              showErrors,
            );
            return;
          }

          const canonical = this.registry.resolveLegacy(area.district, area.state);
          this.selectedArea.set(canonical);
          this.area.set(canonical ? { ...area, areaId: canonical.id } : area);
          this.selectionSource.set('gps');
          this.promptVisible.set(false);
          this.status.set('idle');
          this.error.set('');
          this.persist(CONSENT_KEY, 'granted');
          this.persist(SELECTION_SOURCE_KEY, 'gps');
          this.persist(AREA_KEY, JSON.stringify({ district: area.district, state: area.state }));
          if (canonical) {
            this.persist(AREA_ID_KEY, canonical.id);
            this.pushRecentArea(canonical.id);
          }
          this.persist(LAST_CHECK_KEY, String(Date.now()));
        },
        error: () => {
          if (requestId !== this.requestId) return;
          this.fail(
            this.lang.t(
              'जिले की जानकारी नहीं मिल सकी। नीचे से अपना जिला स्वयं चुनें।',
              'Could not look up your district. Select your district manually below.',
            ),
            showErrors,
          );
        },
      });
  }

  private parseArea(value: unknown): LocalNewsArea | null {
    if (typeof value !== 'object' || value === null || !('address' in value)) return null;
    const address = value.address;
    if (typeof address !== 'object' || address === null) return null;

    const district = this.firstAddressValue(address, [
      'county',
      'city_district',
      'municipality',
      'state_district',
      'city',
      'town',
      'village',
    ]);
    if (!district) return null;

    return {
      district,
      state: this.firstAddressValue(address, ['state']) ?? '',
    };
  }

  private parseSavedArea(value: string | null): LocalNewsArea | null {
    if (!value) return null;
    try {
      const saved: unknown = JSON.parse(value);
      if (typeof saved !== 'object' || saved === null) return null;
      const district = 'district' in saved ? saved.district : undefined;
      const state = 'state' in saved ? saved.state : undefined;
      if (typeof district !== 'string' || typeof state !== 'string' || !district.trim()) return null;
      return { district: district.trim(), state: state.trim() };
    } catch {
      return null;
    }
  }

  private firstAddressValue(address: object, keys: string[]): string | null {
    for (const key of keys) {
      const value = (address as Record<string, unknown>)[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return null;
  }

  private fail(message: string, showError: boolean): void {
    this.status.set('error');
    if (showError) this.error.set(message);
  }

  private persist(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Location selection remains available for the current app session.
    }
  }

  private removeStoredArea(): void {
    try {
      localStorage.removeItem(AREA_KEY);
      localStorage.removeItem(AREA_ID_KEY);
      localStorage.removeItem(SELECTION_SOURCE_KEY);
      localStorage.removeItem(LAST_CHECK_KEY);
    } catch {
      // Ignore storage errors.
    }
  }
}
