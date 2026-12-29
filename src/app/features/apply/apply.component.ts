import { Component, ElementRef, OnDestroy, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { appConfig } from '../../core/config/app.config';
import { AuthService } from '../../core/services/auth.service';
import { LanguageService } from '../../core/services/language.service';
import { ReporterApplyService, SignUpResult, SubmitResult } from '../../core/services/reporter-apply.service';
import {
  APPLY_LIMITS,
  ID_TYPES,
  ID_TYPE_LABELS,
  IdType,
  SubmitProblem,
  buildAbout,
  isValidEmail,
  isValidIdNumber,
  isValidPhone,
  normalizeIdNumber,
  normalizePhone,
  sniffProofType,
} from '../../core/utils/apply-validation';
import { ImageError, prepareImage } from '../../core/utils/image-processor';
import { TurnstileApi, loadTurnstile, turnstileEnabled } from '../../core/utils/turnstile';
import { CameraCaptureComponent } from './camera-capture.component';

type Mode = 'loading' | 'wizard' | 'check_email' | 'waiting' | 'approved' | 'blocked';
type Step = 1 | 2 | 3 | 4;

interface Proof {
  blob: Blob;
  type: string;
  name: string;
}

/**
 * Verified reporter application: a 4-step wizard (details, ID, live photo, optional press
 * proof). Anyone can apply, but only an admin's decision makes a reporter. A signed-in
 * pending reporter sees the status, and can send better photos or apply again.
 */
@Component({
  selector: 'app-apply',
  imports: [FormsModule, RouterLink, CameraCaptureComponent],
  templateUrl: './apply.component.html',
  styleUrl: './apply.component.scss',
})
export class ApplyComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly apply = inject(ReporterApplyService);
  private readonly router = inject(Router);
  readonly lang = inject(LanguageService);

  readonly limits = APPLY_LIMITS;
  readonly idTypes = ID_TYPES;
  readonly idTypeLabel = (type: IdType) => ID_TYPE_LABELS[type][this.lang.language() === 'hi' ? 0 : 1];
  readonly captchaOn = turnstileEnabled();

  readonly mode = signal<Mode>('loading');
  readonly step = signal<Step>(1);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly progress = signal('');
  /** Set when an admin asked for better photos or rejected the last application. */
  readonly redo = signal<{ kind: 'needs_better_photo' | 'rejected'; reason: string } | null>(null);
  readonly accountReady = signal(false);

  // Step 1
  readonly name = signal('');
  readonly email = signal('');
  readonly password = signal('');
  readonly language = signal<'hi' | 'en'>('hi');
  readonly phone = signal('');
  readonly captchaToken = signal('');
  readonly captchaProblem = signal(false);
  // Step 2
  readonly idType = signal<IdType>('voter_id');
  readonly idNumber = signal('');
  readonly front = signal<Blob | null>(null);
  readonly back = signal<Blob | null>(null);
  // Step 3
  readonly selfie = signal<Blob | null>(null);
  readonly selfieCode = signal('');
  readonly consent = signal(false);
  // Step 4 (all optional)
  readonly proof = signal<Proof | null>(null);
  readonly links = signal('');
  readonly about = signal('');
  readonly area = signal('');
  readonly referral = signal('');

  readonly step1Valid = computed(() =>
    this.accountReady()
      ? isValidPhone(this.phone())
      : this.name().trim().length >= APPLY_LIMITS.nameMin &&
        isValidEmail(this.email()) &&
        this.password().length >= APPLY_LIMITS.passwordMin &&
        isValidPhone(this.phone()) &&
        (!this.captchaOn || this.captchaToken() !== ''),
  );
  readonly step2Valid = computed(() => isValidIdNumber(this.idNumber()) && !!this.front() && !!this.back());
  readonly step3Valid = computed(() => !!this.selfie() && this.selfieCode() !== '' && this.consent());
  readonly canNext = computed(() => {
    switch (this.step()) {
      case 1:
        return this.step1Valid();
      case 2:
        return this.step2Valid();
      case 3:
        return this.step3Valid();
      default:
        return true;
    }
  });

  private readonly captchaBox = viewChild<ElementRef<HTMLElement>>('captchaBox');
  private captcha: TurnstileApi | null = null;
  private captchaWidget: string | null = null;
  private captchaHost: HTMLElement | null = null;
  // Files already uploaded in this try, so a retry does not upload them twice.
  private uploaded: { front?: string; back?: string; selfie?: string; proof?: string } = {};

  constructor() {
    effect(() => {
      const box = this.captchaBox()?.nativeElement;
      if (box && this.captchaOn && box !== this.captchaHost) void this.renderCaptcha(box);
    });
  }

  async ngOnInit(): Promise<void> {
    this.language.set(this.lang.language());
    const { data } = await this.auth.db.auth.getSession();
    if (!data.session) return void this.mode.set('wizard');

    const role = await this.auth.getRole();
    if (role === 'reporter') return void (await this.router.navigateByUrl('/reporter', { replaceUrl: true }));
    if (role !== 'reporter_pending') return void this.mode.set('blocked');

    this.accountReady.set(true);
    const verification = await this.apply.myVerification();
    switch (verification?.status) {
      case 'submitted':
        return void this.mode.set('waiting');
      case 'approved':
        return void this.mode.set('approved');
      case 'needs_better_photo':
      case 'rejected':
        this.redo.set({ kind: verification.status, reason: verification.reason ?? '' });
        return void this.mode.set('wizard');
      default:
        this.step.set(1);
        return void this.mode.set('wizard');
    }
  }

  ngOnDestroy(): void {
    if (this.captchaWidget) this.captcha?.remove(this.captchaWidget);
    this.password.set('');
    this.idNumber.set('');
  }

  // ---- Navigation -------------------------------------------------------------------

  async next(): Promise<void> {
    if (this.busy() || !this.canNext()) return;
    this.error.set('');
    switch (this.step()) {
      case 1:
        return this.accountReady() ? this.go(2) : this.createAccount();
      case 2:
        return this.go(3);
      case 3:
        return this.go(4);
      default:
        return this.submit();
    }
  }

  previous(): void {
    this.error.set('');
    if (this.step() > 1) this.step.update((value) => (value - 1) as Step);
  }

  private go(step: Step): void {
    this.step.set(step);
    this.error.set('');
    if (step === 3) void this.loadSelfieCode();
  }

  /** Starts again from the ID step after "better photo" or a rejection. */
  startAgain(): void {
    this.redo.set(null);
    this.uploaded = {};
    this.front.set(null);
    this.back.set(null);
    this.selfie.set(null);
    this.selfieCode.set('');
    this.go(2);
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  // ---- Step 1 -----------------------------------------------------------------------

  private async createAccount(): Promise<void> {
    this.busy.set(true);
    try {
      const result = await this.apply.signUp({
        name: this.name().trim(),
        email: this.email().trim().toLowerCase(),
        password: this.password(),
        language: this.language(),
        captchaToken: this.captchaToken() || undefined,
      });
      this.password.set('');
      if ('error' in result) {
        this.error.set(this.signUpMessage(result));
        this.resetCaptcha();
        return;
      }
      if (result.ok === 'check_email') return void this.mode.set('check_email');

      if ((await this.auth.getRole()) !== 'reporter_pending') {
        await this.auth.signOut();
        return void this.error.set(this.t('आवेदन शुरू नहीं हो सका। बाद में प्रयास करें।', 'Could not start the application. Try again later.'));
      }
      this.accountReady.set(true);
      this.go(2);
    } catch {
      this.error.set(this.t('आवेदन शुरू नहीं हो सका। बाद में प्रयास करें।', 'Could not start the application. Try again later.'));
    } finally {
      this.busy.set(false);
    }
  }

  private signUpMessage(result: Extract<SignUpResult, { error: string }>): string {
    switch (result.error) {
      case 'weak_password':
        return this.t('पासवर्ड कमज़ोर है। अक्षर, अंक और चिह्न मिलाकर लंबा पासवर्ड चुनें।', 'That password is too weak. Use a longer one that mixes letters, digits and symbols.');
      case 'rate_limited':
        return this.t('बहुत अधिक प्रयास। कुछ देर बाद फिर प्रयास करें।', 'Too many attempts. Please try again in a while.');
      case 'captcha':
        return this.t('सुरक्षा जाँच पूरी नहीं हुई। फिर प्रयास करें।', 'The security check did not pass. Please try again.');
      default:
        return this.t('आवेदन शुरू नहीं हो सका। बाद में प्रयास करें।', 'Could not start the application. Try again later.');
    }
  }

  // ---- Turnstile (skipped when no site key is set) ------------------------------------

  async renderCaptcha(box: HTMLElement): Promise<void> {
    this.captchaHost = box;
    this.captchaProblem.set(false);
    this.captcha ??= await loadTurnstile();
    if (!this.captcha) return void this.captchaProblem.set(true);
    if (this.captchaWidget) this.captcha.remove(this.captchaWidget);
    this.captchaWidget = this.captcha.render(box, {
      sitekey: (appConfig as { turnstileSiteKey?: string }).turnstileSiteKey ?? '',
      callback: (token) => this.captchaToken.set(token),
      'expired-callback': () => this.captchaToken.set(''),
      'error-callback': () => this.captchaToken.set(''),
    });
  }

  retryCaptcha(): void {
    const box = this.captchaBox()?.nativeElement;
    if (box) void this.renderCaptcha(box);
  }

  private resetCaptcha(): void {
    this.captchaToken.set('');
    if (this.captchaWidget) this.captcha?.reset(this.captchaWidget);
  }

  // ---- Photos and files ---------------------------------------------------------------

  setFront(blob: Blob | null): void {
    this.uploaded.front = undefined;
    this.front.set(blob);
  }

  setBack(blob: Blob | null): void {
    this.uploaded.back = undefined;
    this.back.set(blob);
  }

  setSelfie(blob: Blob | null): void {
    this.uploaded.selfie = undefined;
    this.selfie.set(blob);
  }

  private async loadSelfieCode(): Promise<void> {
    if (this.selfieCode()) return;
    const code = await this.apply.selfieCode();
    if (code) this.selfieCode.set(code);
    else this.error.set(this.t('कोड नहीं मिल सका। फिर प्रयास करें।', 'Could not get your code. Try again.'));
  }

  retryCode(): void {
    this.error.set('');
    void this.loadSelfieCode();
  }

  async onProof(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.error.set('');
    this.uploaded.proof = undefined;
    try {
      const kind = sniffProofType(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
      if (!kind) throw new ImageError('type');
      if (kind === 'pdf') {
        if (file.size > APPLY_LIMITS.proofMaxBytes) throw new ImageError('size');
        this.proof.set({ blob: file, type: 'application/pdf', name: file.name.slice(0, 60) });
      } else {
        this.proof.set({ blob: await prepareImage(file), type: 'image/jpeg', name: file.name.slice(0, 60) });
      }
    } catch (error) {
      const reason = error instanceof ImageError ? error.reason : 'decode';
      this.error.set(
        reason === 'type'
          ? this.t('फोटो (JPG, PNG, WebP) या PDF चुनें।', 'Choose a photo (JPG, PNG, WebP) or a PDF.')
          : reason === 'size'
            ? this.t('फ़ाइल 3 MB से बड़ी है।', 'That file is larger than 3 MB.')
            : this.t('यह फ़ाइल पढ़ी नहीं जा सकी।', 'That file could not be read.'),
      );
    }
  }

  removeProof(): void {
    this.uploaded.proof = undefined;
    this.proof.set(null);
  }

  // ---- Submit -------------------------------------------------------------------------

  private async submit(): Promise<void> {
    const front = this.front();
    const back = this.back();
    const selfie = this.selfie();
    if (!front || !back || !selfie || !this.consent()) return;

    this.busy.set(true);
    this.error.set('');
    try {
      const proof = this.proof();
      const total = proof ? 4 : 3;
      let done = 0;
      const send = async (key: 'front' | 'back' | 'selfie' | 'proof', blob: Blob, type: string) => {
        this.progress.set(this.t(`अपलोड हो रहा है ${done + 1}/${total}…`, `Uploading ${done + 1} of ${total}…`));
        this.uploaded[key] ??= (await this.apply.uploadFile(blob, type)) ?? undefined;
        done += 1;
        return this.uploaded[key];
      };
      const frontPath = await send('front', front, 'image/jpeg');
      const backPath = frontPath && (await send('back', back, 'image/jpeg'));
      const selfiePath = backPath && (await send('selfie', selfie, 'image/jpeg'));
      const proofPath = selfiePath && proof ? await send('proof', proof.blob, proof.type) : null;
      if (!frontPath || !backPath || !selfiePath || (proof && !proofPath)) {
        return void this.error.set(this.uploadText());
      }

      this.progress.set(this.t('आवेदन भेजा जा रहा है…', 'Sending your application…'));
      const result = await this.apply.submit({
        phone: normalizePhone(this.phone()),
        idType: this.idType(),
        idNumber: normalizeIdNumber(this.idNumber()),
        front: frontPath,
        back: backPath,
        selfie: selfiePath,
        proof: proofPath ?? null,
        about: buildAbout({ area: this.area(), links: this.links(), about: this.about() }),
        referral: this.referral().trim() || null,
        consent: this.consent(),
      });
      await this.afterSubmit(result);
    } catch {
      this.error.set(this.problemText('failed'));
    } finally {
      this.busy.set(false);
      this.progress.set('');
    }
  }

  private async afterSubmit(result: SubmitResult): Promise<void> {
    if (result.ok) {
      // Nothing sensitive stays in memory once the application is in.
      this.idNumber.set('');
      this.front.set(null);
      this.back.set(null);
      this.selfie.set(null);
      this.proof.set(null);
      this.uploaded = {};
      return void this.mode.set('waiting');
    }
    this.error.set(this.problemText(result.problem));
    switch (result.problem) {
      case 'phone':
        return void this.step.set(1);
      case 'id_type':
      case 'id_number':
        return void this.step.set(2);
      case 'selfie_expired':
        this.setSelfie(null);
        this.selfieCode.set('');
        this.step.set(3);
        return void (await this.loadSelfieCode());
      case 'files':
        this.uploaded = {};
        return;
      case 'consent':
        return void this.step.set(3);
      case 'already':
        return void this.mode.set('waiting');
      default:
        return;
    }
  }

  private uploadText(): string {
    switch (this.apply.lastUploadProblem?.()) {
      case 'too_large':
        return this.t('फ़ाइल बहुत बड़ी है (3 MB तक)। छोटी फोटो लें।', 'The file is too large (3 MB at most). Take a smaller photo.');
      case 'refused':
        return this.t('सर्वर ने फ़ाइल लेने से मना कर दिया। यह हमारी तरफ़ की सेटअप समस्या हो सकती है; कृपया एडमिन को बताएँ।', 'The server refused the file. This may be a setup problem on our side; please tell the admin.');
      case 'network':
        return this.t('इंटरनेट की समस्या के कारण फ़ाइल अपलोड नहीं हो सकी। जाँचकर "भेजें" फिर दबाएँ।', 'The file could not be uploaded because of a connection problem. Check it and press Submit again.');
      default:
        return this.t('फ़ाइल अपलोड नहीं हो सकी। "भेजें" फिर दबाएँ।', 'A file could not be uploaded. Press Submit again.');
    }
  }

  private problemText(problem: SubmitProblem): string {
    switch (problem) {
      case 'phone':
        return this.t('फ़ोन नंबर सही नहीं है। 10 अंकों का मोबाइल नंबर डालें।', 'The phone number is not valid. Enter a 10-digit mobile number.');
      case 'id_type':
      case 'id_number':
        return this.t('पहचान पत्र का नंबर जाँचें।', 'Please check the ID number.');
      case 'selfie_expired':
        return this.t('सेल्फ़ी का कोड पुराना हो गया। नया कोड लेकर सेल्फ़ी फिर खींचें।', 'Your selfie code expired. Take the selfie again with the new code.');
      case 'files':
        return this.t('फ़ाइलें नहीं मिलीं। "भेजें" फिर दबाएँ।', 'Some files were not found. Press Submit again.');
      case 'consent':
        return this.t('आगे बढ़ने के लिए सहमति ज़रूरी है।', 'Your consent is needed to continue.');
      case 'not_allowed':
        return this.t('यह खाता आवेदन नहीं कर सकता। फिर से साइन इन करें।', 'This account cannot apply. Please sign in again.');
      case 'too_many':
        return this.t('आपने कई बार आवेदन भेज दिया है। 7 दिन बाद फिर कोशिश करें, या हमसे संपर्क करें।', 'You have sent too many applications. Please try again after 7 days, or contact us.');
      case 'phone_used':
        return this.t('इस फ़ोन नंबर से अभी नया आवेदन नहीं लिया जा सकता। अगर आपने पहले आवेदन किया है तो हमारे फ़ोन का इंतज़ार करें।', 'This phone number cannot be used for a new application right now. If you applied before, please wait for our call.');
      default:
        return this.t('आवेदन नहीं भेजा जा सका। थोड़ी देर बाद फिर प्रयास करें।', 'Your application could not be sent. Please try again shortly.');
    }
  }

  private t(hi: string, en: string): string {
    return this.lang.t(hi, en);
  }
}
