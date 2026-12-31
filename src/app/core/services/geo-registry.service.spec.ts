import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { GeoRegistryService } from './geo-registry.service';

describe('GeoRegistryService', () => {
  it('resolves Hindi/English aliases including Bhadohi, Sant Ravidas Nagar, and child locality Gyanpur', () => {
    TestBed.configureTestingModule({ providers: [GeoRegistryService] });
    const geo = TestBed.inject(GeoRegistryService);

    expect(geo.resolveLegacy('Bhadohi')?.id).toBe('in-up-bhadohi');
    expect(geo.resolveLegacy('संत रविदास नगर')?.id).toBe('in-up-bhadohi');
    expect(geo.resolveLegacy('Sant Ravidas Nagar')?.id).toBe('in-up-bhadohi');
    expect(geo.resolveLegacy('Gyanpur')?.id).toBe('in-up-bhadohi-gyanpur');
    expect(geo.resolveLegacy('Chennai District', 'Tamil Nadu')?.id).toBe('in-tn-chennai');
  });

  it('searches districts offline in both Hindi and English without network calls', () => {
    TestBed.configureTestingModule({ providers: [GeoRegistryService] });
    const geo = TestBed.inject(GeoRegistryService);

    expect(geo.search('भदोही').map((a) => a.id)).toContain('in-up-bhadohi');
    expect(geo.search('varanasi').map((a) => a.id)).toContain('in-up-varanasi');
    expect(geo.search('banaras').map((a) => a.id)).toContain('in-up-varanasi');
    expect(geo.search('mumbai', 'in-mh').map((a) => a.id)).toContain('in-mh-mumbai');
    expect(geo.search('mumbai', 'in-up')).toEqual([]);
  });

  it('evaluates truthful location evidence and never relabels Mumbai as Bhadohi', () => {
    TestBed.configureTestingModule({ providers: [GeoRegistryService] });
    const geo = TestBed.inject(GeoRegistryService);
    const bhadohi = geo.getById('in-up-bhadohi')!;

    const localMatch = geo.evaluateArticleGeo('भदोही में नई सड़क परियोजना शुरू', '', undefined, bhadohi);
    expect(localMatch.scope).toBe('local');
    expect(localMatch.matchedArea?.id).toBe('in-up-bhadohi');

    const childMatch = geo.evaluateArticleGeo('Gyanpur court update announced', '', undefined, bhadohi);
    expect(childMatch.scope).toBe('local');
    expect(childMatch.matchedArea?.id).toBe('in-up-bhadohi-gyanpur');

    const nearbyMatch = geo.evaluateArticleGeo('Varanasi airport expands terminal', '', undefined, bhadohi);
    expect(nearbyMatch.scope).toBe('nearby');
    expect(nearbyMatch.matchedArea?.id).toBe('in-up-varanasi');

    const mumbaiMismatch = geo.evaluateArticleGeo('Mumbai metro line opens new phase', '', undefined, bhadohi);
    expect(mumbaiMismatch.scope).toBe('india');
    expect(mumbaiMismatch.matchedArea?.id).toBe('in-mh-mumbai');
    expect(mumbaiMismatch.labelEn).not.toContain('Bhadohi');
  });
});
