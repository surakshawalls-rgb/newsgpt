import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, NgZone, afterNextRender, inject, signal } from '@angular/core';
import { timeout } from 'rxjs';
import { LanguageService } from './language.service';

const CONSENT_KEY = 'newsgpt-location-consent-v1';
const AREA_KEY = 'newsgpt-local-area-v1';
const LAST_CHECK_KEY = 'newsgpt-location-checked-at-v1';
const LOCATION_REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;

export interface LocalNewsArea {
  district: string;
  state: string;
}

type LocationStatus = 'idle' | 'locating' | 'resolving' | 'error';

@Injectable({ providedIn: 'root' })
export class LocationService {
  private readonly http = inject(HttpClient);
  private readonly zone = inject(NgZone);
  private readonly lang = inject(LanguageService);
  private requestId = 0;

  readonly ready = signal(false);
  readonly area = signal<LocalNewsArea | null>(null);
  readonly promptVisible = signal(false);
  readonly status = signal<LocationStatus>('idle');
  readonly error = signal('');
  private storedConsent = '';
  private initialDetectionPending = false;

  constructor() {
    afterNextRender(() => this.restore());
  }

  startInitialDetection(): void {
    this.initialDetectionPending = true;
    this.tryStartInitialDetection();
  }

  openPrompt(): void {
    this.error.set('');
    this.status.set('idle');
    this.promptVisible.set(true);
    this.requestLocation();
  }

  requestLocation(showErrors = true): void {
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
                  'स्थान की अनुमति नहीं मिली। अनुमति दें या डिफ़ॉल्ट स्थानीय खबरें जारी रखें।',
                  'Location permission was denied. Allow it or continue with default local news.',
                )
              : this.lang.t(
                  'आपका स्थान नहीं मिल सका। फिर प्रयास करें या डिफ़ॉल्ट स्थानीय खबरें जारी रखें।',
                  'Could not determine your location. Retry or continue with default local news.',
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

  private restore(): void {
    let consent = '';
    let savedArea: LocalNewsArea | null = null;
    let lastCheckedAt = 0;
    try {
      consent = localStorage.getItem(CONSENT_KEY) ?? '';
      savedArea = this.parseSavedArea(localStorage.getItem(AREA_KEY));
      lastCheckedAt = Number(localStorage.getItem(LAST_CHECK_KEY) ?? 0);
    } catch {
      consent = '';
    }

    this.area.set(savedArea);
    this.storedConsent = consent;
    this.promptVisible.set(consent !== 'declined' && !(consent === 'granted' && savedArea));
    this.ready.set(true);

    if (
      this.lang.selected() &&
      consent !== 'declined' &&
      !(consent === 'granted' && savedArea)
    ) {
      this.initialDetectionPending = true;
    }
    this.tryStartInitialDetection();

    if (
      consent === 'granted' &&
      savedArea &&
      Date.now() - lastCheckedAt >= LOCATION_REFRESH_INTERVAL_MS
    ) {
      this.requestLocation(false);
    }
  }

  private tryStartInitialDetection(): void {
    if (!this.initialDetectionPending || !this.ready()) return;
    this.initialDetectionPending = false;
    if (this.storedConsent === 'declined' || (this.storedConsent === 'granted' && this.area())) {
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
                'आपके जिले का नाम नहीं मिल सका। फिर प्रयास करें या डिफ़ॉल्ट खबरें जारी रखें।',
                'Could not identify your district. Retry or continue with default news.',
              ),
              showErrors,
            );
            return;
          }

          this.area.set(area);
          this.promptVisible.set(false);
          this.status.set('idle');
          this.error.set('');
          this.persist(CONSENT_KEY, 'granted');
          this.persist(AREA_KEY, JSON.stringify(area));
          this.persist(LAST_CHECK_KEY, String(Date.now()));
        },
        error: () => {
          if (requestId !== this.requestId) return;
          this.fail(
            this.lang.t(
              'जिले की जानकारी अभी नहीं मिल सकी। इंटरनेट जाँचें या डिफ़ॉल्ट खबरें जारी रखें।',
              'Could not look up your district. Check your connection or continue with default news.',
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
      localStorage.removeItem(LAST_CHECK_KEY);
    } catch {
      // Location selection remains available for the current app session.
    }
  }
}
