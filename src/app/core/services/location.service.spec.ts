import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { LocationService } from './location.service';
import { LanguageService } from './language.service';

describe('LocationService', () => {
  let service: LocationService;
  let http: HttpTestingController;
  let resolvePosition: ((position: GeolocationPosition) => void) | undefined;
  let originalGeolocation: Geolocation | undefined;

  beforeEach(() => {
    localStorage.clear();
    originalGeolocation = navigator.geolocation;
    resolvePosition = undefined;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (success: (position: GeolocationPosition) => void) => {
          resolvePosition = success;
        },
      },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(LocationService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: originalGeolocation,
    });
    localStorage.clear();
  });

  it('uses consented coordinates to resolve and save only the district', () => {
    TestBed.inject(LanguageService).choose('en');
    service.requestLocation();
    resolvePosition?.(position(25.32, 82.97));

    const request = http.expectOne(
      (req) => req.url === 'https://nominatim.openstreetmap.org/reverse',
    );
    expect(request.request.params.get('lat')).toBe('25.32');
    expect(request.request.params.get('lon')).toBe('82.97');
    expect(request.request.headers.get('Accept-Language')).toBe('en');
    request.flush({ address: { county: 'Varanasi', state: 'Uttar Pradesh' } });

    expect(service.area()).toEqual({
      district: 'Varanasi',
      state: 'Uttar Pradesh',
      areaId: 'in-up-varanasi',
    });
    expect(service.promptVisible()).toBe(false);
    expect(localStorage.getItem('newsgpt-local-area-v1')).toBe(
      '{"district":"Varanasi","state":"Uttar Pradesh"}',
    );
    expect(localStorage.getItem('newsgpt-location-consent-v1')).toBe('granted');
    expect(localStorage.getItem('newsgpt-local-area-v1')).not.toContain('25.32');
  });

  it('continues with the default area when location is declined', () => {
    service.skipLocation();

    expect(service.area()).toBeNull();
    expect(service.promptVisible()).toBe(false);
    expect(localStorage.getItem('newsgpt-location-consent-v1')).toBe('declined');
    http.expectNone('https://nominatim.openstreetmap.org/reverse');
  });

  it('starts location detection automatically after language selection', () => {
    service.ready.set(true);
    service.startInitialDetection();

    expect(service.status()).toBe('locating');
    expect(resolvePosition).toBeDefined();
  });

  it('never starts GPS when opening the picker and never overwrites a manual selection', () => {
    service.openPrompt();
    expect(service.promptVisible()).toBe(true);
    expect(service.status()).toBe('idle');
    expect(resolvePosition).toBeUndefined();

    service.setManualArea({ district: 'Bhadohi', state: 'Uttar Pradesh' });
    expect(service.selectionSource()).toBe('manual');
    expect(service.canonicalAreaId()).toBe('in-up-bhadohi');

    // Silent background GPS refresh must NOT overwrite manual selection
    service.requestLocation(false);
    expect(resolvePosition).toBeUndefined();
    expect(service.area()?.district).toBe('भदोही');
  });
});

function position(latitude: number, longitude: number): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude,
      accuracy: 10,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON: () => ({}),
    },
    timestamp: Date.now(),
    toJSON: () => ({}),
  };
}
