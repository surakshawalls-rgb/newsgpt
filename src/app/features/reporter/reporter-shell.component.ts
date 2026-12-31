import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { LanguageService } from '../../core/services/language.service';

@Component({
  selector: 'app-reporter-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <main class="portal">
      <aside>
        <div class="brand"><span class="mark">N</span><strong>{{ lang.t('रिपोर्टर पोर्टल', 'Reporter portal') }}</strong></div>
        <a routerLink="/reporter" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">{{ lang.t('डैशबोर्ड', 'Dashboard') }}</a>
        <a routerLink="/reporter/publish" routerLinkActive="active">✦ {{ lang.t('AI न्यूज़ स्टूडियो', 'AI News Studio') }}</a>
        <a routerLink="/reporter/stories" routerLinkActive="active">{{ lang.t('मेरी खबरें', 'My stories') }}</a>
        <a routerLink="/reporter/alerts" routerLinkActive="active">{{ lang.t('अलर्ट', 'Alerts') }}</a>
        <a routerLink="/reporter/profile" routerLinkActive="active">{{ lang.t('प्रोफ़ाइल', 'Profile') }}</a>
        <a routerLink="/reporter/guidelines" routerLinkActive="active">{{ lang.t('दिशानिर्देश', 'Guidelines') }}</a>
        <a class="home-link" routerLink="/">{{ lang.t('← सार्वजनिक खबरें', '← Public news') }}</a>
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
        <a routerLink="/reporter/publish" routerLinkActive="active">{{ lang.t('स्टूडियो', 'Studio') }}</a>
        <a routerLink="/reporter/stories" routerLinkActive="active">{{ lang.t('खबरें', 'Stories') }}</a>
        <a routerLink="/reporter/profile" routerLinkActive="active">{{ lang.t('प्रोफ़ाइल', 'Profile') }}</a>
      </nav>
    </main>
  `,
  styles: [
    `
      .portal{min-height:100vh;display:grid;grid-template-columns:236px 1fr;background:var(--color-canvas)}
      aside{display:flex;flex-direction:column;gap:5px;padding:20px 12px;background:#111318;color:#e4e4e7}
      .brand{display:flex;align-items:center;gap:10px;margin:0 8px 18px;color:#fff}
      .mark{width:30px;height:30px;display:grid;place-items:center;border-radius:8px;background:#e11d48;color:#fff;font-weight:800}
      aside a{padding:10px 12px;border-radius:10px;color:#d4d4d8;text-decoration:none;font-size:14px;font-weight:600}
      aside a:hover{background:rgb(255 255 255 / 8%);color:#fff}
      aside a.active{background:#e11d48;color:#fff}
      .home-link{margin-top:auto;border-top:1px solid rgb(255 255 255 / 12%);border-radius:0;padding-top:14px;font-size:13px;color:#a1a1aa}
      section{padding:22px 26px;min-width:0}
      .head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:18px;padding-bottom:12px;border-bottom:1px solid var(--color-border)}
      .home{color:var(--color-primary);text-decoration:none;font-size:14px;font-weight:700}
      .who{display:flex;align-items:center;gap:10px}
      .who small{color:var(--color-muted);overflow-wrap:anywhere}
      .who button{min-height:38px;padding:0 14px;border:0;border-radius:10px;background:var(--color-primary);color:#fff;font-size:13px;font-weight:700}
      .bottom-nav{display:none}
      @media(max-width:760px){
        .portal{grid-template-columns:1fr;padding-bottom:68px}
        aside{display:none}
        section{padding:16px 12px}
        .bottom-nav{position:fixed;left:0;right:0;bottom:0;display:flex;background:#111318;padding:6px 6px calc(6px + env(safe-area-inset-bottom));z-index:20}
        .bottom-nav a{flex:1;text-align:center;padding:10px 2px;border-radius:8px;color:#a1a1aa;text-decoration:none;font-size:12px;font-weight:600}
        .bottom-nav a.active{background:#e11d48;color:#fff}
      }
    `,
  ],
})
export class ReporterShellComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly lang = inject(LanguageService);
  readonly email = this.auth.email;

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }
}
