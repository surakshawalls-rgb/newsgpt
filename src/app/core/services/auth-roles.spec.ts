import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from './auth.service';

type Reply = { data: unknown; error: unknown };

/** A stand-in for the Supabase client. rpcs maps a function name to its answer. */
function fakeClient(rpcs: Record<string, Reply>, signInError: unknown = null) {
  const signOut = vi.fn().mockResolvedValue({});
  return {
    signOut,
    client: {
      auth: {
        signInWithPassword: vi.fn().mockResolvedValue({ error: signInError }),
        signOut,
        getSession: vi.fn().mockResolvedValue({ data: { session: { user: { email: 'a@b.c' } } } }),
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({ data: { currentLevel: 'aal1' } }),
          listFactors: vi.fn().mockResolvedValue({ data: { totp: [{ id: 'f1', status: 'verified' }] } }),
        },
      },
      rpc: vi.fn((name: string) => Promise.resolve(rpcs[name] ?? { data: null, error: { code: '42883' } })),
    },
  };
}

function serviceWith(client: unknown): AuthService {
  const service = TestBed.inject(AuthService);
  (service as unknown as { supabase: unknown }).supabase = client;
  return service;
}

describe('role routing after sign-in', () => {
  it('sends an approved reporter in with the password only', async () => {
    const { client } = fakeClient({ get_my_role: { data: 'reporter', error: null } });
    const result = await serviceWith(client).signIn('r@x.in', 'pw');
    expect(result).toEqual({ status: 'reporter' });
  });

  it('asks an admin for the authenticator code', async () => {
    const { client } = fakeClient({ get_my_role: { data: 'admin', error: null } });
    const result = await serviceWith(client).signIn('a@x.in', 'pw');
    expect(result).toEqual({ status: 'verify', factorId: 'f1' });
  });

  it('signs a pending reporter out and reports it', async () => {
    const { client, signOut } = fakeClient({ get_my_role: { data: 'reporter_pending', error: null } });
    const result = await serviceWith(client).signIn('p@x.in', 'pw');
    expect(result).toEqual({ status: 'pending' });
    expect(signOut).toHaveBeenCalled();
  });

  it('gives accounts with no role the same answer as a wrong password', async () => {
    const none = fakeClient({ get_my_role: { data: 'none', error: null } });
    expect(await serviceWith(none.client).signIn('n@x.in', 'pw')).toEqual({ status: 'denied' });
    expect(none.signOut).toHaveBeenCalled();

    const wrong = fakeClient({}, { message: 'Invalid login credentials' });
    expect(await serviceWith(wrong.client).signIn('n@x.in', 'bad')).toEqual({ status: 'denied' });
  });

  it('ignores any role the database does not know about', async () => {
    const { client } = fakeClient({ get_my_role: { data: 'super-user', error: null } });
    expect(await serviceWith(client).signIn('n@x.in', 'pw')).toEqual({ status: 'denied' });
  });

  it('still lets admins in if the new role function is not installed yet', async () => {
    const { client } = fakeClient({ has_admin_role: { data: true, error: null } });
    expect(await serviceWith(client).getRole()).toBe('admin');
    const noRole = fakeClient({ has_admin_role: { data: false, error: null } });
    expect(await serviceWith(noRole.client).getRole()).toBe('none');
  });

  it('treats a reporter session as reporter only when the database says so', async () => {
    const reporter = fakeClient({ get_my_role: { data: 'reporter', error: null } });
    expect(await serviceWith(reporter.client).isReporterVerified()).toBe(true);
    const admin = fakeClient({ get_my_role: { data: 'admin', error: null } });
    expect(await serviceWith(admin.client).isReporterVerified()).toBe(false);
  });

  it('lets an admin in with the password only while the two-step check is paused', async () => {
    const { client } = fakeClient({
      get_my_role: { data: 'admin', error: null },
      admin_mfa_required: { data: false, error: null },
    });
    expect(await serviceWith(client).signIn('a@x.in', 'pw')).toEqual({ status: 'done' });
  });

  it('keeps the two-step check on when the switch says so or cannot be read', async () => {
    const on = fakeClient({
      get_my_role: { data: 'admin', error: null },
      admin_mfa_required: { data: true, error: null },
    });
    expect(await serviceWith(on.client).signIn('a@x.in', 'pw')).toEqual({ status: 'verify', factorId: 'f1' });

    // Function missing (migration not applied): treated as required.
    const missing = fakeClient({ get_my_role: { data: 'admin', error: null } });
    expect(await serviceWith(missing.client).signIn('a@x.in', 'pw')).toEqual({ status: 'verify', factorId: 'f1' });
  });

  it('keeps a pending reporter signed in when the application screen asks for it', async () => {
    const { client, signOut } = fakeClient({ get_my_role: { data: 'reporter_pending', error: null } });
    const result = await serviceWith(client).signIn('p@x.in', 'pw', true);
    expect(result).toEqual({ status: 'pending' });
    expect(signOut).not.toHaveBeenCalled();
  });
});
