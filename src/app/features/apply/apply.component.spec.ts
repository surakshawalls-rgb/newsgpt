import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { LanguageService } from '../../core/services/language.service';
import { ReporterApplyService } from '../../core/services/reporter-apply.service';
import { ApplyComponent } from './apply.component';

type Verification = { status: string; reason: string | null } | null;

function setup(options: {
  session?: boolean;
  role?: string;
  verification?: Verification;
  signUp?: unknown;
  upload?: (blob: Blob, type: string) => string | null;
  submit?: unknown;
  problem?: string;
} = {}) {
  const apply = {
    signUp: vi.fn(async () => options.signUp ?? { ok: 'signed_in' }),
    selfieCode: vi.fn(async () => '4821'),
    myVerification: vi.fn(async () => options.verification ?? { status: 'none', reason: null }),
    lastUploadProblem: signal<string | null>(options.problem ?? null),
    uploadFile: vi.fn(async (blob: Blob, type: string) => (options.upload ? options.upload(blob, type) : `u/${Math.random()}.jpg`)),
    submit: vi.fn(async () => options.submit ?? { ok: true }),
  };
  const auth = {
    db: { auth: { getSession: async () => ({ data: { session: options.session ? { user: { id: 'u' } } : null } }) } },
    getRole: vi.fn(async () => options.role ?? 'reporter_pending'),
    signOut: vi.fn(async () => undefined),
  };
  // jsdom has no picture previews; the real browser does.
  Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:test', configurable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: () => undefined, configurable: true });
  TestBed.configureTestingModule({
    imports: [ApplyComponent],
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: auth },
      { provide: ReporterApplyService, useValue: apply },
      { provide: LanguageService, useValue: { language: signal('en'), t: (_: string, en: string) => en } },
    ],
  });
  const fixture = TestBed.createComponent(ApplyComponent);
  const component = fixture.componentInstance;
  // ngOnInit awaits several promises; give them time, then draw the screen.
  const ready = async () => {
    fixture.detectChanges();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
  };
  const photo = () => new Blob(['x'], { type: 'image/jpeg' });
  const fillAll = () => {
    component.mode.set('wizard');
    component.accountReady.set(true);
    component.phone.set('98765 43210');
    component.idNumber.set('abc-1234567');
    component.setFront(photo());
    component.setBack(photo());
    component.setSelfie(photo());
    component.selfieCode.set('4821');
    component.consent.set(true);
  };
  return { component, fixture, apply, auth, ready, fillAll, photo };
}

describe('Reporter apply wizard', () => {
  it('starts at step 1 for a visitor and asks for everything before the first Next', async () => {
    const { component, ready } = setup();
    await ready();
    expect(component.mode()).toBe('wizard');
    expect(component.step()).toBe(1);
    expect(component.canNext()).toBe(false);
    component.name.set('Ravi Kumar');
    component.email.set('ravi@example.com');
    component.password.set('longpassword');
    component.phone.set('9876543210');
    expect(component.canNext()).toBe(true);
    component.phone.set('12345');
    expect(component.canNext()).toBe(false);
  });

  it('creates the account on the first Next and goes to step 2', async () => {
    const { component, apply, ready } = setup();
    await ready();
    component.name.set('Ravi Kumar');
    component.email.set(' Ravi@Example.com ');
    component.password.set('longpassword');
    component.phone.set('9876543210');
    await component.next();
    expect(apply.signUp).toHaveBeenCalledOnce();
    expect(apply.signUp.mock.calls[0]).toEqual([expect.objectContaining({ email: 'ravi@example.com', name: 'Ravi Kumar' })]);
    expect(component.step()).toBe(2);
    expect(component.accountReady()).toBe(true);
    expect(component.password()).toBe('');
  });

  it('shows the same "check your email" screen when no session comes back', async () => {
    const { component, ready } = setup({ signUp: { ok: 'check_email' } });
    await ready();
    component.name.set('Ravi Kumar');
    component.email.set('ravi@example.com');
    component.password.set('longpassword');
    component.phone.set('9876543210');
    await component.next();
    expect(component.mode()).toBe('check_email');
    expect(component.password()).toBe('');
  });

  it('stays on step 1 with a message when sign-up fails', async () => {
    const { component, ready } = setup({ signUp: { error: 'weak_password' } });
    await ready();
    component.name.set('Ravi Kumar');
    component.email.set('ravi@example.com');
    component.password.set('password1');
    component.phone.set('9876543210');
    await component.next();
    expect(component.step()).toBe(1);
    expect(component.error()).toContain('weak');
  });

  it('continues a signed-in pending reporter who has not sent documents (phone only, then ID)', async () => {
    const { component, apply, ready } = setup({ session: true });
    await ready();
    expect(component.accountReady()).toBe(true);
    expect(component.step()).toBe(1);
    component.phone.set('9876543210');
    await component.next();
    expect(apply.signUp).not.toHaveBeenCalled();
    expect(component.step()).toBe(2);
  });

  it('shows a waiting screen once an application is in', async () => {
    const { component, ready } = setup({ session: true, verification: { status: 'submitted', reason: null } });
    await ready();
    expect(component.mode()).toBe('waiting');
  });

  it('shows the reason after a rejection or a better-photo request, and starts again at step 2', async () => {
    const rejected = setup({ session: true, verification: { status: 'rejected', reason: 'ID not readable' } });
    await rejected.ready();
    expect(rejected.component.redo()).toEqual({ kind: 'rejected', reason: 'ID not readable' });
    rejected.component.startAgain();
    expect(rejected.component.redo()).toBeNull();
    expect(rejected.component.step()).toBe(2);

    TestBed.resetTestingModule();
    const better = setup({ session: true, verification: { status: 'needs_better_photo', reason: 'Selfie is dark' } });
    await better.ready();
    expect(better.component.redo()?.kind).toBe('needs_better_photo');
  });

  it('keeps other accounts out and sends reporters to their portal', async () => {
    const admin = setup({ session: true, role: 'admin' });
    await admin.ready();
    expect(admin.component.mode()).toBe('blocked');

    TestBed.resetTestingModule();
    const reporter = setup({ session: true, role: 'reporter' });
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    await reporter.ready();
    expect(navigate).toHaveBeenCalledWith('/reporter', { replaceUrl: true });
  });

  it('needs the ID number and both photos before step 3', () => {
    const { component, photo } = setup();
    component.step.set(2);
    expect(component.canNext()).toBe(false);
    component.idNumber.set('ABCDE1234F');
    component.setFront(photo());
    expect(component.canNext()).toBe(false);
    component.setBack(photo());
    expect(component.canNext()).toBe(true);
  });

  it('needs a live selfie, the code and the consent before step 4', () => {
    const { component, photo } = setup();
    component.step.set(3);
    component.selfieCode.set('4821');
    component.setSelfie(photo());
    expect(component.canNext()).toBe(false);
    component.consent.set(true);
    expect(component.canNext()).toBe(true);
  });

  it('asks for the selfie code when step 3 opens and uses only one code', async () => {
    const { component, apply, ready } = setup({ session: true });
    await ready();
    component.phone.set('9876543210');
    component.setFront(new Blob(['x']));
    component.setBack(new Blob(['x']));
    component.idNumber.set('ABCDE1234F');
    await component.next(); // 1 -> 2
    await component.next(); // 2 -> 3
    await ready();
    expect(component.step()).toBe(3);
    expect(component.selfieCode()).toBe('4821');
    component.step.set(2);
    await component.next();
    await ready();
    expect(apply.selfieCode).toHaveBeenCalledOnce();
  });

  it('uploads the pictures, sends the cleaned numbers and ends on the waiting screen', async () => {
    const { component, apply, fillAll } = setup();
    fillAll();
    component.step.set(4);
    component.area.set('Bhadohi');
    component.referral.set(' REF1 ');
    await component.next();
    expect(apply.uploadFile).toHaveBeenCalledTimes(3);
    const sent = (apply.submit.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(sent['phone']).toBe('9876543210');
    expect(sent['idNumber']).toBe('ABC1234567');
    expect(sent['referral']).toBe('REF1');
    expect(sent['about']).toBe('Area: Bhadohi');
    expect(sent['consent']).toBe(true);
    expect(component.mode()).toBe('waiting');
    expect(component.idNumber()).toBe('');
    expect(component.front()).toBeNull();
    expect(component.selfie()).toBeNull();
  });

  it('does not upload a file twice when the person retries after a failure', async () => {
    let calls = 0;
    const { component, apply, fillAll } = setup({
      upload: () => (++calls === 2 ? null : `u/file${calls}.jpg`),
    });
    fillAll();
    component.step.set(4);
    await component.next();
    expect(component.mode()).toBe('wizard');
    expect(component.error()).toContain('uploaded');
    expect(apply.submit).not.toHaveBeenCalled();
    await component.next();
    // front once, back failed then retried, selfie once = 4 uploads in all.
    expect(apply.uploadFile).toHaveBeenCalledTimes(4);
    expect(component.mode()).toBe('waiting');
  });

  it('asks for a new selfie when the code has expired', async () => {
    const { component, apply, fillAll } = setup({ submit: { ok: false, problem: 'selfie_expired' } });
    fillAll();
    component.step.set(4);
    await component.next();
    expect(component.step()).toBe(3);
    expect(component.selfie()).toBeNull();
    expect(apply.selfieCode).toHaveBeenCalled();
    expect(component.mode()).toBe('wizard');
  });

  it('sends the person back to the phone step when the number is rejected', async () => {
    const { component, fillAll } = setup({ submit: { ok: false, problem: 'phone' } });
    fillAll();
    component.step.set(4);
    await component.next();
    expect(component.step()).toBe(1);
    expect(component.error()).toContain('phone');
  });

  it('does not send anything without consent', async () => {
    const { component, apply, fillAll } = setup();
    fillAll();
    component.consent.set(false);
    component.step.set(4);
    await component.next();
    expect(apply.uploadFile).not.toHaveBeenCalled();
    expect(apply.submit).not.toHaveBeenCalled();
  });

  it('does not blame the internet when the server refuses a file', async () => {
    const { component, fillAll } = setup({ upload: () => null, problem: 'refused' });
    fillAll();
    component.step.set(4);
    await component.next();
    expect(component.error()).toContain('refused');
    expect(component.error()).not.toContain('internet');
  });

  it('says so when the file is too large', async () => {
    const { component, fillAll } = setup({ upload: () => null, problem: 'too_large' });
    fillAll();
    component.step.set(4);
    await component.next();
    expect(component.error()).toContain('too large');
  });
});
