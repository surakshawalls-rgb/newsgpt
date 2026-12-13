import { Injectable, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { Language, LanguageService } from './language.service';

/** Subscribes the Android app to news in the reader's language and opens Reels on a tap. */
@Injectable({ providedIn: 'root' })
export class PushNotificationService {
  private readonly lang = inject(LanguageService);
  private readonly router = inject(Router);
  private listening = false;
  // Language changes are handled one after another, so the last choice wins.
  private queue = Promise.resolve();

  constructor() {
    effect(() => {
      const language = this.lang.language();
      if (!this.lang.selected() || !Capacitor.isNativePlatform()) return;
      this.queue = this.queue
        .then(() => this.subscribe(language))
        .catch((error) => console.warn('Push notifications are unavailable', error));
    });
  }

  private async subscribe(language: Language): Promise<void> {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');

    if (!this.listening) {
      await FirebaseMessaging.addListener('notificationActionPerformed', () => {
        void this.router.navigateByUrl('/reels');
      });
      this.listening = true;
    }

    const permission = await FirebaseMessaging.requestPermissions();
    if (permission.receive !== 'granted') return;

    await FirebaseMessaging.unsubscribeFromTopic({ topic: `news_${language === 'hi' ? 'en' : 'hi'}` });
    await FirebaseMessaging.subscribeToTopic({ topic: `news_${language}` });
  }
}