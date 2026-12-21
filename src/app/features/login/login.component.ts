import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService, TotpEnrollment } from '../../core/services/auth.service';
import { ReporterAdminService } from '../../core/services/reporter-admin.service';
import { LanguageService } from '../../core/services/language.service';

type Step = 'credentials' | 'verify' | 'enroll' | 'pending' | 'apply';

/**
 * One login for everyone. The database says who the account is (admin, reporter,
 * reporter_pending or none) and this page only follows that answer.
 */
@Component({
  selector: 'app-login',
  imports: [FormsModule, NgTemplateOutlet, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent implements OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly lang = inject(LanguageService);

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
  private readonly reporters = inject(ReporterAdminService);
  name = '';
  preferred: 'hi' | 'en' = 'hi';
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
      switch (result.status) {
        case 'denied':
          return this.fail(this.lang.t('अमान्य ईमेल या पासवर्ड।', 'Invalid email or password.'));
        case 'pending':
          this.failures = 0;
          return void this.step.set('pending');
        case 'reporter':
          this.failures = 0;
          return void (await this.router.navigateByUrl('/reporter', { replaceUrl: true }));
        case 'done':
          this.failures = 0;
          return void (await this.openAdmin());
        case 'verify':
          this.failures = 0;
          this.factorId = result.factorId;
          return void this.step.set('verify');
        case 'enroll': {
          this.failures = 0;
          const enrollment = await this.auth.startEnrollment();
          if (!enrollment) {
            return this.fail(
              this.lang.t('दो-चरणीय सेटअप शुरू नहीं हो सका। फिर प्रयास करें।', 'Could not start two-step setup. Try again.'),
            );
          }
          this.factorId = enrollment.factorId;
          this.enrollment.set(enrollment);
          return void this.step.set('enroll');
        }
      }
    } catch {
      this.fail(this.lang.t('साइन-इन अभी उपलब्ध नहीं है। थोड़ी देर बाद प्रयास करें।', 'Sign-in is unavailable right now. Try again shortly.'));
    } finally {
      this.busy.set(false);
    }
  }

  openApply(): void {
    this.error.set('');
    this.password = '';
    this.step.set('apply');
  }

  async submitApplication(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || this.locked()) return;
    const name = this.name.trim();
    const email = this.email.trim().toLowerCase();
    if (name.length < 2 || !email || this.password.length < 8) {
      return void this.error.set(
        this.lang.t('नाम, ईमेल और कम से कम 8 अक्षर का पासवर्ड भरें।', 'Enter your name, email and a password of at least 8 characters.'),
      );
    }
    this.busy.set(true);
    this.error.set('');
    const failed = this.lang.t('आवेदन नहीं भेजा जा सका। बाद में प्रयास करें।', 'Could not send the application. Try again later.');
    try {
      if (await this.reporters.apply(name, email, this.password, this.preferred)) {
        this.password = '';
        this.step.set('pending');
      } else {
        this.fail(failed);
      }
    } catch {
      this.fail(failed);
    } finally {
      this.busy.set(false);
    }
  }

  async submitCode(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || this.locked()) return;
    const code = this.code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) {
      return void this.error.set(this.lang.t('6 अंकों का कोड दर्ज करें।', 'Enter the 6-digit code.'));
    }

    this.busy.set(true);
    this.error.set('');
    try {
      const ok = await this.auth.verifyCode(this.factorId, code);
      this.code = '';
      if (!ok) return this.fail(this.lang.t('कोड गलत है या समाप्त हो चुका है।', 'That code is not valid or has expired.'));
      await this.openAdmin();
    } catch {
      this.fail(this.lang.t('सत्यापन अभी उपलब्ध नहीं है। थोड़ी देर बाद प्रयास करें।', 'Verification is unavailable right now. Try again shortly.'));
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

  private async openAdmin(): Promise<void> {
    if (await this.auth.isAdminVerified()) {
      await this.router.navigateByUrl('/admin', { replaceUrl: true });
    } else {
      await this.auth.signOut();
      this.fail(this.lang.t('यह खाता अधिकृत नहीं है।', 'This account is not authorised.'));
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
