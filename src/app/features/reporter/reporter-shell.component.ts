import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ReporterPortalService } from '../../core/services/reporter-portal.service';
import { LanguageService } from '../../core/services/language.service';

/**
 * Frame of the reporter portal. Its own route tree (/reporter/...) with its own guard.
 * The reporter's login is remembered on purpose, so there is no idle sign-out here.
 */
@Component({
  selector: 'app-reporter-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <main class="portal">
      <aside>
        <strong>{{ lang.t('रिपोर्टर पोर्टल', 'Reporter portal') }}</strong>
        <a routerLink="/reporter" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">{{ lang.t('डैशबोर्ड', 'Dashboard') }}</a>
        <a routerLink="/reporter/publish" routerLinkActive="active">{{ lang.t('खबर प्रकाशित करें', 'Publish news') }}</a>
        <a routerLink="/reporter/stories" routerLinkActive="active">{{ lang.t('मेरी खबरें', 'My stories') }}</a>
        <a routerLink="/reporter/alerts" routerLinkActive="active">{{ lang.t('अलर्ट', 'Alerts') }}@if (portal.unread()) { ({{ portal.unread() }}) }</a>
        <a routerLink="/reporter/profile" routerLinkActive="active">{{ lang.t('प्रोफ़ाइल', 'Profile') }}</a>
        <a routerLink="/reporter/guidelines" routerLinkActive="active">{{ lang.t('दिशानिर्देश', 'Guidelines') }}</a>
      </aside>

      <section>
        <header class="head">
          <a class="home" routerLink="/">{{ lang.t('← खबरें', '← News') }}</a>
          <div class="who">
            <small>{{ email() }}</small>
            <button type="button" (click)="signOut()">{{ lang.t('साइन आउट', 'Sign out') }}</button>
          </div>
        </header>
        <router-outlet />
      </section>

      <nav class="bottom-nav">
        <a routerLink="/reporter" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">{{ lang.t('होम', 'Home') }}</a>
        <a routerLink="/reporter/publish" routerLinkActive="active">{{ lang.t('लिखें', 'Write') }}</a>
        <a routerLink="/reporter/stories" routerLinkActive="active">{{ lang.t('खबरें', 'Stories') }}</a>
        <a routerLink="/reporter/alerts" routerLinkActive="active">{{ lang.t('अलर्ट', 'Alerts') }}@if (portal.unread()) { ({{ portal.unread() }}) }</a>
        <a routerLink="/reporter/profile" routerLinkActive="active">{{ lang.t('प्रोफ़ाइल', 'Profile') }}</a>
      </nav>
    </main>
  `,
  styles: [
    `
      .portal{min-height:100vh;display:grid;grid-template-columns:220px 1fr;background:var(--color-canvas)}
      aside{display:flex;flex-direction:column;gap:6px;padding:24px 14px;background:var(--color-brand);color:white}
      aside strong{margin:0 10px 18px}
      aside a{padding:10px 12px;border-radius:var(--radius-control);color:#c9ded6;text-decoration:none;cursor:pointer}
      aside a.active{background:rgba(32,201,151,.2);color:white}
      section{padding:24px;min-width:0}
      .head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}
      .home{color:var(--color-primary);text-decoration:none;font-size:14px}
      .who{display:flex;align-items:center;gap:10px}
      .who small{color:var(--color-muted);overflow-wrap:anywhere}
      .who button{min-height:40px;padding:0 14px;border:0;border-radius:var(--radius-control);background:var(--color-primary);color:#fff;cursor:pointer}
      .bottom-nav{display:none}
      @media(max-width:700px){
        .portal{grid-template-columns:1fr;padding-bottom:68px}
        aside{display:none}
        section{padding:16px 12px}
        .bottom-nav{position:fixed;left:0;right:0;bottom:0;display:flex;background:var(--color-brand);padding:8px 6px calc(8px + env(safe-area-inset-bottom));z-index:10}
        .bottom-nav a{flex:1;text-align:center;padding:10px 2px;border-radius:8px;color:#c9ded6;text-decoration:none;font-size:12px}
        .bottom-nav a.active{background:rgba(32,201,151,.2);color:white}
      }
    `,
  ],
})
export class ReporterShellComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly lang = inject(LanguageService);
  readonly email = this.auth.email;
  readonly portal = inject(ReporterPortalService);

  constructor() {
    void this.portal.alerts();
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }
}
