import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appConfig } from '../config/app.config';
import { CivicService } from './civic.service';

describe('CivicService', () => {
  let service: CivicService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), CivicService],
    });
    service = TestBed.inject(CivicService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('filters out expired civic notices even if returned by server', async () => {
    const promise = service.getActiveNotices('in-up-bhadohi', 'hi');
    const req = http.expectOne((r) => r.url.includes('/rest/v1/civic_notices'));
    req.flush([
      {
        id: 'live',
        area_id: 'in-up-bhadohi',
        category: 'water',
        title: 'Water maintenance notice',
        body: 'Supply paused 10am-1pm',
        authority: 'Nagar Palika',
        official_url: null,
        language: 'hi',
        issued_at: '2026-12-30T05:00:00Z',
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      },
      {
        id: 'old',
        area_id: 'in-up-bhadohi',
        category: 'power',
        title: 'Old notice',
        body: 'Already over',
        authority: 'DISCOM',
        official_url: null,
        language: 'hi',
        issued_at: '2026-12-01T05:00:00Z',
        expires_at: '2026-12-02T05:00:00Z',
      },
    ]);
    const notices = await promise;
    expect(notices.map((n) => n.id)).toEqual(['live']);
  });

  it('rejects tips without consent or short details before calling network', async () => {
    const noConsent = await service.submitTip({
      areaId: 'in-up-bhadohi',
      title: 'Road repair',
      description: 'Large pothole near station road needs urgent repair.',
      consent: false,
    });
    expect(noConsent.ok).toBe(false);

    const okPromise = service.submitTip({
      areaId: 'in-up-bhadohi',
      title: 'Station road repair',
      description: 'Large pothole near station road needs urgent repair.',
      consent: true,
    });
    const req = http.expectOne(`${appConfig.supabaseUrl}/rest/v1/rpc/submit_news_tip`);
    expect(req.request.body.p_consent).toBe(true);
    req.flush('tip-123');
    expect(await okPromise).toEqual({ ok: true, id: 'tip-123' });
  });

  it('validates correction reference URLs before submitting', async () => {
    const bad = await service.submitCorrection({
      articleId: 'a1',
      issueType: 'wrong_location',
      note: 'This happened in Varanasi not Bhadohi.',
      sourceUrl: 'javascript:alert(1)',
    });
    expect(bad.ok).toBe(false);

    const goodPromise = service.submitCorrection({
      articleId: 'a1',
      issueType: 'wrong_location',
      note: 'This happened in Varanasi not Bhadohi.',
      sourceUrl: 'https://example.com/proof',
    });
    const req = http.expectOne(`${appConfig.supabaseUrl}/rest/v1/rpc/submit_article_correction`);
    req.flush('corr-1');
    expect(await goodPromise).toEqual({ ok: true, id: 'corr-1' });
  });
});
