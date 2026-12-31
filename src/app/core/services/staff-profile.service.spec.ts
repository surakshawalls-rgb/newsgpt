import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { StaffProfileService } from './staff-profile.service';

describe('StaffProfileService', () => {
  it('rejects weak passwords shorter than 8 characters before calling Supabase', async () => {
    TestBed.configureTestingModule({ providers: [StaffProfileService] });
    const service = TestBed.inject(StaffProfileService);

    const res = await service.updatePassword('12345');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.message).toContain('8 characters');
    }
  });
});
