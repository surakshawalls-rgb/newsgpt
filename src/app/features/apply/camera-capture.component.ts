import { Component, ElementRef, OnDestroy, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { LanguageService } from '../../core/services/language.service';
import { ImageError, prepareImage } from '../../core/utils/image-processor';

const MAX_SIDE = 1600;

/**
 * Takes a photo with the phone's camera. It opens the live camera inside the page, so the
 * picture is taken now (no gallery). If the camera cannot be opened (permission refused, no
 * camera), it offers the phone's own camera button instead. Every picture is redrawn as a
 * fresh JPEG, which removes location and camera details.
 */
@Component({
  selector: 'app-camera-capture',
  template: `
    @if (value(); as photo) {
      <img class="shot" [src]="previewUrl()" [alt]="label()" />
      <button type="button" class="ghost" (click)="retake()">{{ lang.t('दोबारा खींचें', 'Retake') }}</button>
    } @else if (live()) {
      <video #video class="video" [class.mirror]="facing() === 'user'" playsinline muted autoplay></video>
      <div class="row">
        <button type="button" class="main" (click)="take()">{{ lang.t('फोटो खींचें', 'Take photo') }}</button>
        <button type="button" class="ghost" (click)="close()">{{ lang.t('रद्द करें', 'Cancel') }}</button>
      </div>
    } @else {
      <button type="button" class="main" [disabled]="busy()" (click)="open()">
        {{ lang.t('कैमरा खोलें: ', 'Open camera: ') + label() }}
      </button>
      @if (fallback()) {
        <p class="note">
          {{ lang.t('कैमरा सीधे नहीं खुल सका। नीचे फ़ोन के कैमरा से फोटो लें।', 'The camera could not be opened here. Use your phone camera below.') }}
        </p>
        <input class="file" type="file" accept="image/*" [attr.capture]="facing()" [attr.aria-label]="label()" (change)="onFile($event)" />
      }
    }
    @if (error()) {
      <p class="err" role="alert">{{ error() }}</p>
    }
  `,
  styles: [
    `
      :host{display:block}
      .video,.shot{display:block;width:100%;max-height:300px;object-fit:cover;border-radius:10px;background:#0b1a12}
      .mirror{transform:scaleX(-1)}
      .row{display:flex;gap:8px;margin-top:8px}
      button{min-height:44px;padding:10px 14px;border-radius:10px;font:inherit;font-weight:600;cursor:pointer}
      .main{border:0;background:var(--color-primary);color:var(--color-surface)}
      .ghost{margin-top:8px;border:1px solid var(--color-border);background:var(--color-surface);color:var(--color-ink)}
      .row .ghost{margin-top:0}
      button[disabled]{opacity:.6;cursor:not-allowed}
      .note,.err{margin:8px 0 0;font-size:13px}
      .note{color:var(--color-muted)}
      .err{color:#8a1f1f}
      .file{margin-top:8px;width:100%}
    `,
  ],
})
export class CameraCaptureComponent implements OnDestroy {
  readonly lang = inject(LanguageService);

  readonly facing = input<'user' | 'environment'>('environment');
  readonly label = input.required<string>();
  /** The picture taken so far (kept by the parent, so it survives going between steps). */
  readonly value = input<Blob | null>(null);
  /** A new picture, or null when the person chose to retake. */
  readonly captured = output<Blob | null>();

  readonly live = signal(false);
  readonly busy = signal(false);
  readonly fallback = signal(false);
  readonly error = signal('');
  readonly previewUrl = signal<string | null>(null);
  readonly hasPhoto = computed(() => this.value() !== null);

  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private stream: MediaStream | null = null;
  private objectUrl: string | null = null;

  constructor() {
    effect(() => {
      const blob = this.value();
      if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = blob ? URL.createObjectURL(blob) : null;
      this.previewUrl.set(this.objectUrl);
    });
    effect(() => {
      const element = this.video()?.nativeElement;
      if (element && this.stream && element.srcObject !== this.stream) {
        element.srcObject = this.stream;
        void element.play().catch(() => undefined);
      }
    });
  }

  ngOnDestroy(): void {
    this.stopStream();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
  }

  async open(): Promise<void> {
    this.error.set('');
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!media?.getUserMedia) {
      this.fallback.set(true);
      return;
    }
    this.busy.set(true);
    try {
      this.stream = await media.getUserMedia({
        video: { facingMode: { ideal: this.facing() }, width: { ideal: 1920 } },
        audio: false,
      });
      this.live.set(true);
    } catch {
      this.fallback.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  take(): void {
    const element = this.video()?.nativeElement;
    if (!element || !element.videoWidth) return;
    const scale = Math.min(1, MAX_SIDE / Math.max(element.videoWidth, element.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(element.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(element.videoHeight * scale));
    canvas.getContext('2d')?.drawImage(element, 0, 0, canvas.width, canvas.height);
    const finish = (blob: Blob | null) => {
      if (!blob) return void this.error.set(this.lang.t('फोटो नहीं बन सकी। फिर प्रयास करें।', 'The photo could not be taken. Try again.'));
      this.close();
      this.captured.emit(blob);
    };
    canvas.toBlob(
      (first) => (first && first.size > 2_000_000 ? canvas.toBlob(finish, 'image/jpeg', 0.7) : finish(first)),
      'image/jpeg',
      0.85,
    );
  }

  close(): void {
    this.stopStream();
    this.live.set(false);
  }

  retake(): void {
    this.captured.emit(null);
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.error.set('');
    try {
      this.captured.emit(await prepareImage(file));
    } catch (error) {
      const type = error instanceof ImageError && error.reason === 'type';
      this.error.set(
        type
          ? this.lang.t('केवल JPG, PNG या WebP फोटो चुनें।', 'Choose a JPG, PNG or WebP photo.')
          : this.lang.t('यह फोटो पढ़ी नहीं जा सकी। फिर प्रयास करें।', 'That photo could not be read. Try again.'),
      );
    }
  }

  private stopStream(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }
}
