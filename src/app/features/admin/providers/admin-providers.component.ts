import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';

interface Provider {
  slug: string; name: string; enabled: boolean; error: string | null;
  last: { status: string; fetched_count: number; inserted_count: number; created_at: string } | null;
}
interface Topic { topic: string; enabled: boolean; interval_minutes: number; }

@Component({
  selector: 'app-admin-providers',
  imports: [DatePipe],
  template: `
    <p role="status">{{ message() }}</p>
    <h2>प्रदाता</h2>
    @for (p of providers(); track p.slug; let first = $first) {
      <article>
        <strong>{{ $index + 1 }}. {{ p.name }} — {{ p.enabled ? 'चालू' : 'बंद' }}</strong>
        @if (p.last; as l) {
          <small>{{ l.created_at | date: 'dd MMM, h:mm a' : '+0530' }} · {{ l.status }} · fetched {{ l.fetched_count }} · inserted {{ l.inserted_count }}</small>
        } @else {
          <small>अभी कोई रन नहीं</small>
        }
        @if (p.error) { <small>आख़िरी त्रुटि: {{ p.error }}</small> }
        <button type="button" (click)="provider(p, p.enabled ? 'off' : 'on')">{{ p.enabled ? 'बंद करें' : 'चालू करें' }}</button>
        @if (!first) { <button type="button" (click)="provider(p, 'first')">ऊपर करें</button> }
      </article>
    }
    <h2>विषय</h2>
    @for (t of topics(); track t.topic) {
      <article>
        <label><input #on type="checkbox" [checked]="t.enabled" (change)="topic(t, on.checked, t.interval_minutes)" /> {{ t.topic }}</label>
        <label>कम से कम कितने मिनट बाद
          <input #mins type="number" min="0" max="1440" [value]="t.interval_minutes" (change)="topic(t, on.checked, +mins.value)" />
        </label>
      </article>
    }
  `,
  styles: `
    article{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px;margin-bottom:8px;background:var(--color-surface);border:1px solid var(--color-border);border-radius:var(--radius-card)}
    article strong,article small{flex-basis:100%;overflow-wrap:anywhere}
    button,input[type=number]{min-height:40px;padding:0 12px;border:1px solid var(--color-border);border-radius:var(--radius-control)}
  `,
})
export class AdminProvidersComponent implements OnInit {
  private readonly auth = inject(AuthService);
  readonly providers = signal<Provider[]>([]);
  readonly topics = signal<Topic[]>([]);
  readonly message = signal('');

  ngOnInit(): Promise<void> {
    return this.load();
  }

  provider(p: Provider, action: string): Promise<void> {
    return this.save('admin_set_provider', { p_slug: p.slug, p_action: action });
  }

  topic(t: Topic, enabled: boolean, minutes: number): Promise<void> {
    return this.save('admin_set_topic', { p_topic: t.topic, p_enabled: enabled, p_interval: Math.round(minutes) });
  }

  private async save(fn: string, args: Record<string, unknown>): Promise<void> {
    const { error } = await this.auth.db.rpc(fn, args);
    this.message.set(error ? 'बदलाव सहेजा नहीं गया।' : 'सहेजा गया।');
    await this.load();
  }

  private async load(): Promise<void> {
    const { data, error } = await this.auth.db.rpc('admin_news_overview');
    if (error) return void this.message.set('सेटिंग लोड नहीं हो सकी।');
    this.providers.set(data.providers ?? []);
    this.topics.set(data.topics ?? []);
  }
}
