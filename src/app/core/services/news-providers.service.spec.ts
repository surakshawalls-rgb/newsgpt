import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { NewsProvidersService, isValidPublicFeedUrl } from './news-providers.service';

describe('NewsProvidersService', () => {
  it('blocks private/loopback/metadata feed URLs and requires verified trust for auto-publish', async () => {
    expect(isValidPublicFeedUrl('https://district.example.com/rss.xml')).toBe(true);
    expect(isValidPublicFeedUrl('http://127.0.0.1/rss')).toBe(false);
    expect(isValidPublicFeedUrl('http://169.254.169.254/meta')).toBe(false);
    expect(isValidPublicFeedUrl('http://192.168.0.1/feed')).toBe(false);

    TestBed.configureTestingModule({ providers: [NewsProvidersService] });
    const service = TestBed.inject(NewsProvidersService);

    const badUrl = await service.saveSource({
      id: null,
      name: 'Local Test',
      feed_url: 'http://localhost:3000/rss',
      source_type: 'rss',
      language: 'hi',
      allowed_areas: ['in-up-bhadohi'],
      trust_state: 'pending_review',
      excerpt_allowed: true,
      image_allowed: false,
      auto_publish: false,
      enabled: false,
      poll_interval_minutes: 30,
      license_note: null,
    });
    expect(badUrl.ok).toBe(false);

    const badAuto = await service.saveSource({
      id: null,
      name: 'Unverified Feed',
      feed_url: 'https://news.example.com/rss',
      source_type: 'rss',
      language: 'hi',
      allowed_areas: ['in-up-bhadohi'],
      trust_state: 'pending_review',
      excerpt_allowed: true,
      image_allowed: false,
      auto_publish: true,
      enabled: false,
      poll_interval_minutes: 30,
      license_note: null,
    });
    expect(badAuto.ok).toBe(false);
  });
});
