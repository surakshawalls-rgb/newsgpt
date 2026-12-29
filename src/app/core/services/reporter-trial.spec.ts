import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { mapSubmitError } from '../utils/apply-validation';
import { AuthService } from './auth.service';
import { ReporterAdminService } from './reporter-admin.service';
import { ReporterPortalService } from './reporter-portal.service';
import { ReporterService } from './reporter.service';

type Reply = { data?: unknown; error?: { message?: string; code?: string } | null };

function setup(rpc: Record<string, Reply>) {
  const calls = vi.fn(async (name: string, _args?: unknown) => ({ data: null, error: null, ...(rpc[name] ?? {}) }));
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: { db: { rpc: calls } } }] });
  return { calls };
}

const story = {
  id: null, headline: 'A headline here', content: 'x'.repeat(60), category: 'local', area: 'Bhadohi',
  language: 'hi' as const, imagePath: null,
};

describe('trial period', () => {
  it('shows a clear reason when the trial limit stops a submission', async () => {
    setup({ reporter_save_story: { error: { code: 'NG001', message: 'trial limit' } } });
    const result = await TestBed.inject(ReporterService).saveStory(story as never, true);
    expect(result).toEqual({ ok: false, reason: 'trial' });
  });

  it('keeps the other failure reasons as they were', async () => {
    setup({ reporter_save_story: { error: { code: '54000', message: 'daily limit reached' } } });
    expect(await TestBed.inject(ReporterService).saveStory(story as never, true)).toEqual({ ok: false, reason: 'limit' });
  });

  it('reads the trial status for the dashboard', async () => {
    const status = { active: true, lifted: false, waiting: 2, approved: 1, max_waiting: 3, approved_needed: 5, remaining: 1 };
    setup({ reporter_trial_status: { data: status } });
    expect(await TestBed.inject(ReporterPortalService).trial()).toEqual(status);
  });

  it('gives null when the trial status cannot be read, so the dashboard just hides the card', async () => {
    setup({ reporter_trial_status: { error: { message: 'x' } } });
    expect(await TestBed.inject(ReporterPortalService).trial()).toBeNull();
  });

  it('lets an admin lift or restore the limit for one reporter', async () => {
    const { calls } = setup({});
    const api = TestBed.inject(ReporterAdminService);
    expect(await api.setTrialLifted('user-1', true)).toBe(true);
    expect(calls).toHaveBeenCalledWith('admin_set_trial_lifted', { p_user_id: 'user-1', p_lifted: true });
  });

  it('reports a failed lift as false', async () => {
    setup({ admin_set_trial_lifted: { error: { message: 'not authorised' } } });
    expect(await TestBed.inject(ReporterAdminService).setTrialLifted('user-1', false)).toBe(false);
  });

  it('lists the trial numbers for the admin page', async () => {
    const rows = [{ user_id: 'u1', lifted: false, active: true, approved: 2, waiting: 1, approved_needed: 5, max_waiting: 3 }];
    setup({ admin_reporter_trials: { data: rows } });
    expect(await TestBed.inject(ReporterAdminService).trials()).toEqual(rows);
  });
});

describe('application limits', () => {
  it('explains too many applications', () => {
    expect(mapSubmitError('too many attempts')).toBe('too_many');
  });

  it('explains a phone number that cannot be used, without saying who used it', () => {
    expect(mapSubmitError('phone not accepted')).toBe('phone_used');
  });

  it('still maps the older problems', () => {
    expect(mapSubmitError('invalid phone')).toBe('phone');
    expect(mapSubmitError('already submitted')).toBe('already');
    expect(mapSubmitError('something else')).toBe('failed');
  });
});
