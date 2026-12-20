import { Language, LanguageService } from './core/services/language.service';
import { Component, signal, inject } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { RouterLink } from '@angular/router';
import { appConfig } from './core/config/app.config';
import { LocationService } from './core/services/location.service';
import { PushNotificationService } from './core/services/push-notification.service';

/** Pages that render without the public top bar and prompts. */
function isStandalonePath(path: string): boolean {
  return /^\/(admin|reporter|login)(?:[/?#]|$)/.test(path);
}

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

  /** Admin, reporter and login pages render alone, without the public language/location prompts and navigation. */
  readonly isAdminRoute = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => isStandalonePath(event.urlAfterRedirects)),
    ),
    {
      initialValue:
        typeof window !== 'undefined' && isStandalonePath(window.location.pathname),
    },
  );

  openLogin(): void {
    void this.router.navigateByUrl('/login');
  }

  chooseLanguage(language: Language): void {
    this.lang.choose(language);
    this.location.startInitialDetection();
  }
}