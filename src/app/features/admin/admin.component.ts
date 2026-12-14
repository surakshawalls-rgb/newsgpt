import { Component, HostListener, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AdminStats, AuthService } from '../../core/services/auth.service';

const IDLE_LIMIT_MS = 15 * 60 * 1000;

@Component({
  selector: 'app-admin',
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.scss',
})
export class AdminComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly email = this.auth.email;
  readonly stats = signal<AdminStats | null>(null);
  readonly statsFailed = signal(false);
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  async ngOnInit(): Promise<void> {
    this.resetIdleTimer();
    const stats = await this.auth.loadStats();
    this.stats.set(stats);
    this.statsFailed.set(stats === null);
  }

  ngOnDestroy(): void {
    clearTimeout(this.idleTimer);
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