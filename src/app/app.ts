import { LanguageService } from './core/services/language.service';
import { Component, signal, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { RouterLink } from '@angular/router';
import { appConfig } from './core/config/app.config';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  readonly lang = inject(LanguageService);
  protected readonly title = signal(appConfig.hindiName);
}
