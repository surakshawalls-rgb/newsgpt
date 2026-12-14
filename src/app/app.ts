import { Language, LanguageService } from './core/services/language.service';
import { Component, signal, inject } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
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
  private readonly router = inject(Router);

  /** Admin pages render alone, without the public language/location prompts and navigation. */
  readonly isAdminRoute = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects.startsWith('/admin')),
    ),
    {
      initialValue:
        typeof window !== 'undefined' && window.location.pathname.startsWith('/admin'),
    },
  );

  chooseLanguage(language: Language): void {
    this.lang.choose(language);
    this.location.startInitialDetection();
  }
}