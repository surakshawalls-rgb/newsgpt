import { Component, HostListener, OnDestroy, OnInit, inject, signal } from '@angular/core';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';

const IDLE_LIMIT_MS = 15 * 60 * 1000;

@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <main class="admin-page">
      <aside>
        <div class="brand"><span class="mark">N</span><strong>NewsGPT Admin</strong></div>
        <a routerLink="/admin" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">डैशबोर्ड</a>
        <a routerLink="/admin/publish" routerLinkActive="active">✦ AI न्यूज़ स्टूडियो</a>
        <a routerLink="/admin/news" routerLinkActive="active">खबर प्रबंधन</a>
        <a routerLink="/admin/review" routerLinkActive="active">समीक्षा कतार</a>
        <a routerLink="/admin/team" routerLinkActive="active">टीम व पदोन्नति</a>
        <a routerLink="/admin/notifications" routerLinkActive="active">सूचनाएँ</a>
        <a routerLink="/admin/profile" routerLinkActive="active">मेरी प्रोफ़ाइल</a>
        <a routerLink="/admin/providers" routerLinkActive="active">न्यूज़ प्रदाता</a>
        <a class="public-link" routerLink="/">← सार्वजनिक फ़ीड</a>
      </aside>

      <section>
        <header class="head">
          <h1>{{ heading() }}</h1>
          <div class="who">
            <small>{{ email() }}</small>
            <button type="button" (click)="signOut()">Sign out</button>
          </div>
        </header>
        <router-outlet />
      </section>

      <nav class="bottom-nav">
        <a routerLink="/admin" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">डैशबोर्ड</a>
        <a routerLink="/admin/publish" routerLinkActive="active">स्टूडियो</a>
        <a routerLink="/admin/news" routerLinkActive="active">समीक्षा</a>
        <a routerLink="/admin/team" routerLinkActive="active">टीम</a>
        <a routerLink="/admin/profile" routerLinkActive="active">प्रोफ़ाइल</a>
      </nav>
    </main>
  `,
  styles: [
    `
      .admin-page{min-height:100vh;display:grid;grid-template-columns:236px 1fr;background:var(--color-canvas)}
      aside{display:flex;flex-direction:column;gap:5px;padding:20px 12px;background:#111318;color:#e4e4e7}
      .brand{display:flex;align-items:center;gap:10px;margin:0 8px 18px;color:#fff}
      .mark{width:30px;height:30px;display:grid;place-items:center;border-radius:8px;background:#e11d48;color:#fff;font-weight:800}
      aside a{padding:10px 12px;border-radius:10px;color:#d4d4d8;text-decoration:none;font-size:14px;font-weight:600}
      aside a:hover{background:rgb(255 255 255 / 8%);color:#fff}
      aside a.active{background:#e11d48;color:#fff}
      .public-link{margin-top:auto;border-top:1px solid rgb(255 255 255 / 12%);border-radius:0;padding-top:14px;font-size:13px;color:#a1a1aa}
      section{padding:24px 28px;min-width:0}
      .head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:20px;padding-bottom:14px;border-bottom:1px solid var(--color-border)}
      .head h1{margin:0;font-size:24px;font-weight:800;letter-spacing:-0.02em;color:var(--color-ink)}
      .who{display:flex;align-items:center;gap:10px}
      .who small{color:var(--color-muted)}
      .who button{min-height:38px;padding:0 14px;border:0;border-radius:10px;background:var(--color-primary);color:#fff;font-size:13px;font-weight:700}
      .bottom-nav{display:none}
      @media(max-width:760px){
        .admin-page{grid-template-columns:1fr;padding-bottom:68px}
        aside{display:none}
        section{padding:16px 12px}
        .bottom-nav{position:fixed;left:0;right:0;bottom:0;display:flex;background:#111318;padding:6px 6px calc(6px + env(safe-area-inset-bottom));z-index:20}
        .bottom-nav a{flex:1;text-align:center;padding:10px 4px;border-radius:8px;color:#a1a1aa;text-decoration:none;font-size:12.5px;font-weight:600}
        .bottom-nav a.active{background:#e11d48;color:#fff}
      }
    `,
  ],
})
export class AdminShellComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly email = this.auth.email;
  readonly heading = signal('Dashboard');
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  ngOnInit(): void {
    this.resetIdleTimer();
    this.updateHeading();
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => this.updateHeading());
  }

  ngOnDestroy(): void {
    clearTimeout(this.idleTimer);
  }

  private updateHeading(): void {
    let current = this.route;
    while (current.firstChild) current = current.firstChild;
    this.heading.set((current.snapshot.data['heading'] as string | undefined) ?? 'Admin');
  }

  @HostListener('document:pointerdown')
  @HostListener('document:keydown')
  resetIdleTimer(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => void this.signOut(), IDLE_LIMIT_MS);
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }
}
