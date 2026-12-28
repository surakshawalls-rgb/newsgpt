import { TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { LanguageService } from '../../core/services/language.service';
import { CameraCaptureComponent } from './camera-capture.component';

@Component({
  imports: [CameraCaptureComponent],
  template: `<app-camera-capture label="selfie" facing="user" [value]="value()" (captured)="events.push($event)" />`,
})
class Host {
  readonly value = signal<Blob | null>(null);
  readonly events: (Blob | null)[] = [];
}

function setup() {
  // jsdom has no picture previews; the real browser does.
  Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:test', configurable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: () => undefined, configurable: true });
  TestBed.configureTestingModule({
    providers: [{ provide: LanguageService, useValue: { language: signal('en'), t: (_: string, en: string) => en } }],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const camera = fixture.debugElement.children[0].componentInstance as CameraCaptureComponent;
  return { fixture, camera, host: fixture.componentInstance };
}

describe('camera capture', () => {
  it('offers the phone camera when the live camera is not available', async () => {
    const { fixture, camera } = setup();
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
    await camera.open();
    fixture.detectChanges();
    expect(camera.fallback()).toBe(true);
    expect(fixture.nativeElement.querySelector('input[type=file]')?.getAttribute('capture')).toBe('user');
  });

  it('offers the phone camera when permission is refused', async () => {
    const { camera } = setup();
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => Promise.reject(new Error('NotAllowedError')) },
      configurable: true,
    });
    await camera.open();
    expect(camera.fallback()).toBe(true);
    expect(camera.live()).toBe(false);
  });

  it('tells the parent when the person chooses to retake', () => {
    const { fixture, camera, host } = setup();
    host.value.set(new Blob(['x'], { type: 'image/jpeg' }));
    fixture.detectChanges();
    expect(camera.hasPhoto()).toBe(true);
    camera.retake();
    expect(host.events).toEqual([null]);
  });

  it('refuses a file that is not a photo and says so', async () => {
    const { fixture, camera, host } = setup();
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [new File(['<script>'], 'x.html', { type: 'text/html' })] });
    await camera.onFile({ target: input } as unknown as Event);
    fixture.detectChanges();
    expect(camera.error()).not.toBe('');
    expect(host.events).toEqual([]);
  });
});
