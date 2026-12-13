import { Language, LanguageService } from './core/services/language.service';
import { Component, signal, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { RouterLink } from '@angular/router';
import { appConfig } from './core/config/app.config';
import { LocationService } from './core/services/location.service';
import { PushNotificationService } from './core/services/push-notification.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  readonly lang = inject(LanguageService);
  readonly location = inject(LocationService);
  protected readonly title = signal(appConfig.hindiName);
  private readonly push = inject(PushNotificationService);

  chooseLanguage(language: Language): void {
    this.lang.choose(language);
    this.location.startInitialDetection();
  }
}