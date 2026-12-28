import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from './auth.service';
import { ReporterApplyService, classifyUploadError } from './reporter-apply.service';

type Reply = { data?: unknown; error?: { message?: string; code?: string; status?: number; statusCode?: string } | null };

function setup(options: {
  signUp?: Reply;
  rpc?: Record<string, Reply>;
  upload?: Reply;
  session?: { user: { id: string } } | null;
} = {}) {
  const signUp = vi.fn(async (_args: unknown) => ({ data: { session: null }, error: null, ...options.signUp }));
  const upload = vi.fn(async (_path: string, _file: unknown, _options: unknown) => ({ error: null, ...options.upload }));
  const rpc = vi.fn(async (name: string, _args?: unknown) => ({ data: null, error: null, ...(options.rpc?.[name] ?? {}) }));
  const db = {
    auth: {
      signUp,
      getSession: async () => ({ data: { session: options.session === undefined ? { user: { id: 'user-1' } } : options.session } }),
    },
    storage: { from: vi.fn(() => ({ upload })) },
    rpc,
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: { db } }] });
  return { service: TestBed.inject(ReporterApplyService), signUp, upload, rpc, db };
}

const input = { name: 'Ravi', email: 'r@x.in', password: 'longpassword', language: 'hi' as const };
const submitInput = {
  phone: '9876543210', idType: 'voter_id' as const, idNumber: 'ABC1234567', front: 'u/f.jpg', back: 'u/b.jpg',
  selfie: 'u/s.jpg', proof: null, about: null, referral: null, consent: true,
};

describe('reporter application service', () => {
  it('creates the account with the application flag and keeps the session when there is one', async () => {
    const { service, signUp } = setup({ signUp: { data: { session: { access_token: 'x' } } } });
    expect(await service.signUp(input)).toEqual({ ok: 'signed_in' });
    const args = signUp.mock.calls[0][0] as { options: { data: Record<string, string>; captchaToken?: string } };
    expect(args.options.data).toEqual({ reporter_application: 'true', display_name: 'Ravi', preferred_language: 'hi' });
    expect('captchaToken' in args.options).toBe(false);
  });

  it('passes the Turnstile token only when there is one', async () => {
    const { service, signUp } = setup();
    await service.signUp({ ...input, captchaToken: 'tok' });
    expect((signUp.mock.calls[0][0] as { options: { captchaToken: string } }).options.captchaToken).toBe('tok');
  });

  it('asks the person to check their email when there is no session yet', async () => {
    const { service } = setup();
    expect(await service.signUp(input)).toEqual({ ok: 'check_email' });
  });

  it('gives an existing email the same answer, so accounts cannot be found out', async () => {
    const { service } = setup({ signUp: { data: null, error: { code: 'user_already_exists', status: 422 } } });
    expect(await service.signUp(input)).toEqual({ ok: 'check_email' });
  });

  it('explains weak passwords, rate limits, captcha and other failures', async () => {
    expect(await setup({ signUp: { error: { code: 'weak_password' } } }).service.signUp(input)).toEqual({ error: 'weak_password' });
    expect(await setup({ signUp: { error: { status: 429 } } }).service.signUp(input)).toEqual({ error: 'rate_limited' });
    expect(await setup({ signUp: { error: { code: 'captcha_failed' } } }).service.signUp(input)).toEqual({ error: 'captcha' });
    expect(await setup({ signUp: { error: { code: 'unexpected_failure' } } }).service.signUp(input)).toEqual({ error: 'failed' });
  });

  it('reads the selfie code and the application status', async () => {
    const { service } = setup({
      rpc: {
        reporter_get_selfie_code: { data: '4821' },
        reporter_my_verification: { data: { status: 'rejected', reason: 'Photo unclear' } },
      },
    });
    expect(await service.selfieCode()).toBe('4821');
    expect(await service.myVerification()).toEqual({ status: 'rejected', reason: 'Photo unclear' });
  });

  it('returns nothing, not a guess, when the database refuses', async () => {
    const { service } = setup({
      rpc: {
        reporter_get_selfie_code: { error: { message: 'not allowed' } },
        reporter_my_verification: { error: { message: 'x' } },
      },
    });
    expect(await service.selfieCode()).toBeNull();
    expect(await service.myVerification()).toBeNull();
  });

  it('uploads a file into the applicant’s own folder and never overwrites', async () => {
    const { service, upload, db } = setup();
    const path = await service.uploadFile(new Blob(['x']), 'image/jpeg');
    expect(path).toMatch(/^user-1\/[0-9a-f-]{36}\.jpg$/);
    expect(db.storage.from).toHaveBeenCalledWith('reporter-verification');
    expect((upload.mock.calls[0][2] as { upsert: boolean }).upsert).toBe(false);
    expect(await service.uploadFile(new Blob(['x']), 'application/pdf')).toMatch(/\.pdf$/);
  });

  it('does not upload an unknown type, without a session, or after an error', async () => {
    expect(await setup().service.uploadFile(new Blob(['x']), 'text/html')).toBeNull();
    expect(await setup({ session: null }).service.uploadFile(new Blob(['x']), 'image/jpeg')).toBeNull();
    expect(await setup({ upload: { error: { message: 'denied' } } }).service.uploadFile(new Blob(['x']), 'image/jpeg')).toBeNull();
  });

  it('sends everything to the database function and never a status', async () => {
    const { service, rpc } = setup();
    expect(await service.submit(submitInput)).toEqual({ ok: true });
    const [name, args] = rpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(name).toBe('reporter_submit_verification');
    expect(args['p_consent']).toBe(true);
    expect(Object.keys(args).some((key) => key.includes('status'))).toBe(false);
  });

  it('turns database errors into clear cases', async () => {
    const result = await setup({ rpc: { reporter_submit_verification: { error: { message: 'selfie code expired' } } } }).service.submit(submitInput);
    expect(result).toEqual({ ok: false, problem: 'selfie_expired' });
  });

  it('says why an upload failed: a server refusal is not a connection problem', async () => {
    const refused = setup({ upload: { error: { message: 'new row violates row-level security policy', statusCode: '403' } } });
    expect(await refused.service.uploadFile(new Blob(['x']), 'image/jpeg')).toBeNull();
    expect(refused.service.lastUploadProblem()).toBe('refused');

    const good = setup();
    await good.service.uploadFile(new Blob(['x']), 'image/jpeg');
    expect(good.service.lastUploadProblem()).toBeNull();
  });

  it('sorts upload errors into network, too large, refused and other', () => {
    expect(classifyUploadError({ message: 'Failed to fetch' })).toBe('network');
    expect(classifyUploadError({ message: 'The object exceeded the maximum allowed size', statusCode: '413' })).toBe('too_large');
    expect(classifyUploadError({ message: 'Bucket not found', statusCode: '404' })).toBe('refused');
    expect(classifyUploadError({ message: 'permission denied for table x' })).toBe('refused');
    expect(classifyUploadError({ message: 'weird' })).toBe('other');
  });
});
