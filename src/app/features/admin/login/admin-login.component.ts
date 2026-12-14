import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService, TotpEnrollment } from '../../../core/services/auth.service';

type Step = 'credentials' | 'verify' | 'enroll';

@Component({
  selector: 'app-admin-login',
  imports: [FormsModule, NgTemplateOutlet],
  templateUrl: './admin-login.component.html',
  styleUrl: './admin-login.component.scss',
})
export class AdminLoginComponent implements OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly step = signal<Step>('credentials');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly enrollment = signal<TotpEnrollment | null>(null);
  readonly waitSeconds = signal(0);
  readonly locked = computed(() => this.waitSeconds() > 0);

  email = '';
  password = '';
  code = '';

  private factorId = '';
  private failures = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  ngOnDestroy(): void {
    clearInterval(this.timer);
    this.password = '';
  }

  async submitCredentials(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || this.locked()) return;
    const email = this.email.trim().toLowerCase();
    if (!email || !this.password) return;

    this.busy.set(true);
    this.error.set('');
    try {
      const result = await this.auth.signIn(email, this.password);
      this.password = '';
      if (result.status === 'denied') return this.fail('Invalid email or password.');
      this.failures = 0;
      if (result.status === 'done') return void (await this.openPanel());
      if (result.status === 'verify') {
        this.factorId = result.factorId;
        this.step.set('verify');
      } else {
        const enrollment = await this.auth.startEnrollment();
        if (!enrollment) return this.fail('Could not start two-step setup. Try again.');
        this.factorId = enrollment.factorId;
        this.enrollment.set(enrollment);
        this.step.set('enroll');
      }
    } catch {
      this.fail('Sign-in is unavailable right now. Try again shortly.');
    } finally {
      this.busy.set(false);
    }
  }

  async submitCode(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || this.locked()) return;
    const code = this.code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) return void this.error.set('Enter the 6-digit code.');

    this.busy.set(true);
    this.error.set('');
    try {
      const ok = await this.auth.verifyCode(this.factorId, code);
      this.code = '';
      if (!ok) return this.fail('That code is not valid or has expired.');
      await this.openPanel();
    } catch {
      this.fail('Verification is unavailable right now. Try again shortly.');
    } finally {
      this.busy.set(false);
    }
  }

  async cancel(): Promise<void> {
    await this.auth.signOut();
    this.enrollment.set(null);
    this.code = '';
    this.error.set('');
    this.step.set('credentials');
  }

  private async openPanel(): Promise<void> {
    if (await this.auth.isAdminVerified()) {
      await this.router.navigateByUrl('/admin', { replaceUrl: true });
    } else {
      await this.auth.signOut();
      this.fail('This account is not authorised.');
    }
  }

  /** Friendly client-side slow-down; Supabase enforces its own rate limits on the server. */
  private fail(message: string): void {
    this.error.set(message);
    this.failures += 1;
    if (this.failures < 3) return;
    this.waitSeconds.set(Math.min(300, 2 ** (this.failures - 1)));
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      this.waitSeconds.update((s) => Math.max(0, s - 1));
      if (this.waitSeconds() === 0) clearInterval(this.timer);
    }, 1000);
  }
}