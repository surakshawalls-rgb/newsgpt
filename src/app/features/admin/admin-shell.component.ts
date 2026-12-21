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
        <strong>NewsGPT Admin</strong>
        <a routerLink="/admin" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">डैशबोर्ड</a>
        <a routerLink="/admin/news" routerLinkActive="active">खबर प्रबंधन</a>
        <a routerLink="/admin/notifications" routerLinkActive="active">सूचनाएँ</a>
        <a routerLink="/admin/reporters" routerLinkActive="active">रिपोर्टर</a>
        <a routerLink="/admin/providers" routerLinkActive="active">न्यूज़ प्रदाता</a>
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
        <a routerLink="/admin/news" routerLinkActive="active">खबर</a>
        <a routerLink="/admin/notifications" routerLinkActive="active">सूचनाएँ</a>
        <a routerLink="/admin/reporters" routerLinkActive="active">रिपोर्टर</a>
        <a routerLink="/admin/providers" routerLinkActive="active">प्रदाता</a>
      </nav>
    </main>
  `,
  styles: [
    `
      .admin-page{min-height:100vh;display:grid;grid-template-columns:220px 1fr;background:var(--color-canvas)}
      aside{display:flex;flex-direction:column;gap:6px;padding:24px 14px;background:var(--color-brand);color:white}
      aside strong{margin:0 10px 18px}
      aside a{padding:10px 12px;border-radius:8px;color:#c4d0da;text-decoration:none;cursor:pointer}
      aside a.active{background:rgba(32,201,151,.15);color:white}
      section{padding:28px;min-width:0}
      .head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}
      .head h1{margin:0}
      .who{display:flex;align-items:center;gap:10px}
      .who small{color:var(--color-muted)}
      .who button{min-height:40px;padding:0 14px;border:0;border-radius:var(--radius-control);background:var(--color-primary);color:#fff;cursor:pointer}
      .bottom-nav{display:none}
      @media(max-width:700px){
        .admin-page{grid-template-columns:1fr;padding-bottom:68px}
        aside{display:none}
        section{padding:18px 12px}
        .bottom-nav{position:fixed;left:0;right:0;bottom:0;display:flex;background:var(--color-brand);padding:8px 6px}
        .bottom-nav a{flex:1;text-align:center;padding:10px 4px;border-radius:8px;color:#c4d0da;text-decoration:none;font-size:13px}
        .bottom-nav a.active{background:rgba(32,201,151,.15);color:white}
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
    await this.router.navigateByUrl('/admin/login', { replaceUrl: true });
  }
}