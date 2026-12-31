import { describe, expect, it } from 'vitest';
import { validateCivicNoticeInput } from './admin-review.service';

describe('AdminReviewService validation', () => {
  it('validates civic notice fields, URLs, and future expiry dates', () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(
      validateCivicNoticeInput({
        id: null,
        area_id: 'in-up-bhadohi',
        category: 'water',
        title: 'Water supply maintenance',
        body: 'Supply paused between 10 AM and 1 PM in main market area.',
        authority: 'Nagar Palika Bhadohi',
        official_url: 'https://bhadohi.nic.in/notice',
        language: 'en',
        expires_at: future,
        status: 'published',
      }),
    ).toBeNull();

    expect(
      validateCivicNoticeInput({
        id: null,
        area_id: 'in-up-bhadohi',
        category: 'water',
        title: 'Water supply maintenance',
        body: 'Supply paused between 10 AM and 1 PM in main market area.',
        authority: 'Nagar Palika',
        official_url: 'javascript:alert(1)',
        language: 'en',
        expires_at: future,
        status: 'published',
      }),
    ).toMatch(/http/i);

    expect(
      validateCivicNoticeInput({
        id: null,
        area_id: 'in-up-bhadohi',
        category: 'power',
        title: 'Expired notice',
        body: 'This expiry date is already in the past.',
        authority: 'DISCOM',
        official_url: null,
        language: 'en',
        expires_at: '2020-01-01T00:00:00Z',
        status: 'published',
      }),
    ).toMatch(/future/i);
  });
});
