import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AuditLogEntry,
  DEPARTMENT_PRESETS,
  DESIGNATION_PRESETS,
  StaffDirectoryEntry,
} from '../../../core/models/staff.models';
import { StaffProfileService } from '../../../core/services/staff-profile.service';

type TeamTab = 'directory' | 'audit';
type RoleFilter = 'all' | 'admin' | 'reporter' | 'pending' | 'inactive';

@Component({
  selector: 'app-admin-team',
  imports: [FormsModule, DatePipe],
  template: `
    <div class="wrap">
      <div class="tabs">
        <button type="button" [class.active]="tab() === 'directory'" (click)="tab.set('directory')">टीम डायरेक्टरी ({{ staff().length }})</button>
        <button type="button" [class.active]="tab() === 'audit'" (click)="openAudit()">गतिविधि लॉग (Audit)</button>
      </div>

      @if (migrationMissing()) {
        <div class="notice warn">
          टीम प्रबंधन चालू करने के लिए Supabase में <code>202612310002_newsroom_profiles.sql</code> माइग्रेशन लागू करें।
        </div>
      } @else if (tab() === 'directory') {
        <div class="filters">
          @for (f of filters; track f.id) {
            <button type="button" [class.active]="filter() === f.id" (click)="filter.set(f.id)">{{ f.label }}</button>
          }
        </div>

        <div class="grid">
          @for (member of filtered(); track member.user_id) {
            <article class="card" [class.inactive]="!member.is_active">
              <div class="top">
                @if (member.avatar_url) {
                  <img [src]="member.avatar_url" alt="" class="avatar" />
                } @else {
                  <div class="avatar placeholder">{{ member.full_name.slice(0, 2).toUpperCase() }}</div>
                }
                <div class="id">
                  <strong>{{ member.full_name }}</strong>
                  <small>{{ member.designation }} · {{ member.department }}</small>
                  <small class="email">{{ member.email }}</small>
                </div>
                <span class="pill" [attr.data-role]="member.role">{{ member.role }}</span>
              </div>
              <div class="meta">
                <span>प्रकाशित: <strong>{{ member.published_count }}</strong></span>
                <span>लंबित: <strong>{{ member.pending_count }}</strong></span>
                <span class="state" [class.off]="!member.is_active">{{ member.is_active ? 'सक्रिय' : 'निष्क्रिय' }}</span>
              </div>
              <button type="button" class="ui-button ui-button-secondary edit-btn" (click)="openEdit(member)">
                संपादित / पदोन्नत करें
              </button>
            </article>
          } @empty {
            <p class="muted">इस श्रेणी में कोई सदस्य नहीं मिला।</p>
          }
        </div>
      } @else {
        <div class="audit-list">
          @for (log of logs(); track log.id) {
            <div class="audit-item">
              <div>
                <strong>{{ log.actor_name }}</strong>
                <span class="action-tag">{{ log.action }}</span>
              </div>
              <small>{{ log.created_at | date: 'dd MMM, h:mm a' }}</small>
            </div>
          } @empty {
            <p class="muted">अभी कोई गतिविधि लॉग नहीं है।</p>
          }
        </div>
      }

      @if (editing(); as m) {
        <div class="ng-insight-backdrop" (click)="editing.set(null)">
          <section class="ng-insight-sheet animate-fade-up" (click)="$event.stopPropagation()">
            <header class="insight-header">
              <div>
                <span class="badge">{{ m.email }}</span>
                <h3>सदस्य संपादित / पदोन्नत करें</h3>
              </div>
              <button type="button" class="close-topics" (click)="editing.set(null)">×</button>
            </header>

            <div class="form-stack">
              <label>पूरा नाम</label>
              <input class="ui-input" [ngModel]="editName()" (ngModelChange)="editName.set($event)" />

              <label>पदनाम (Designation)</label>
              <input class="ui-input" list="team-desigs" [ngModel]="editDesignation()" (ngModelChange)="editDesignation.set($event)" />
              <datalist id="team-desigs">
                @for (d of designations; track d) { <option [value]="d"></option> }
              </datalist>

              <label>विभाग / डेस्क</label>
              <select class="ui-input" [ngModel]="editDepartment()" (ngModelChange)="editDepartment.set($event)">
                @for (dept of departments; track dept) { <option [value]="dept">{{ dept }}</option> }
              </select>

              <label>कवरेज क्षेत्र</label>
              <input class="ui-input" [ngModel]="editArea()" (ngModelChange)="editArea.set($event)" />

              <label>भूमिका (Role / Promotion)</label>
              <select class="ui-input" [ngModel]="editRole()" (ngModelChange)="editRole.set($event)">
                <option value="reporter">Reporter (रिपोर्टर)</option>
                <option value="admin">Editor / Admin (एडमिन पदोन्नति)</option>
                <option value="pending">Pending (अनुमोदन प्रतीक्षित)</option>
                <option value="suspended">Suspended (निलंबित)</option>
              </select>

              <label class="toggle">
                <input type="checkbox" [ngModel]="editActive()" (ngModelChange)="editActive.set($event)" />
                <span>खाता सक्रिय रखें (Active)</span>
              </label>
              <label class="toggle">
                <input type="checkbox" [ngModel]="editCredit()" (ngModelChange)="editCredit.set($event)" />
                <span>प्रकाशित खबरों पर नाम व क्रेडिट दिखाएँ</span>
              </label>

              @if (saveMsg()) { <p class="notice warn">{{ saveMsg() }}</p> }

              <div class="insight-actions">
                <button type="button" class="ui-button ui-button-secondary" (click)="editing.set(null)">रद्द करें</button>
                <button type="button" class="ui-button ui-button-primary" [disabled]="saving()" (click)="saveEdit()">
                  {{ saving() ? 'सहेज रहे हैं…' : 'बदलाव सहेजें' }}
                </button>
              </div>
            </div>
          </section>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .wrap{max-width:960px;display:grid;gap:14px}
      .tabs,.filters{display:flex;gap:7px;flex-wrap:wrap}
      .tabs button,.filters button{min-height:36px;padding:0 13px;border:1px solid var(--color-border);border-radius:999px;background:var(--color-surface);color:var(--color-muted);font-size:13px;font-weight:700}
      .tabs button.active,.filters button.active{background:var(--color-ink);border-color:var(--color-ink);color:var(--color-surface)}
      .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
      .card{padding:16px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card);display:grid;gap:10px}
      .card.inactive{opacity:.7;border-style:dashed}
      .top{display:flex;align-items:center;gap:12px}
      .avatar{width:46px;height:46px;border-radius:50%;object-fit:cover;flex:none;background:var(--color-primary);color:#fff;display:grid;place-items:center;font-weight:800}
      .id{display:grid;min-width:0;flex:1}
      .id strong{font-size:15px}
      .id small{font-size:12px;color:var(--color-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .pill{padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:var(--color-surface-elevated);text-transform:capitalize}
      .pill[data-role='super_admin'],.pill[data-role='admin']{background:var(--color-tint);color:var(--color-primary)}
      .pill[data-role='reporter']{background:#ecfdf5;color:#047857}
      .meta{display:flex;gap:12px;font-size:12.5px;color:var(--color-muted);align-items:center}
      .state{margin-left:auto;color:#047857;font-weight:700}
      .state.off{color:var(--color-danger)}
      .edit-btn{width:100%}
      .audit-list{display:grid;gap:8px}
      .audit-item{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 14px;border:1px solid var(--color-border);border-radius:12px;background:var(--color-surface)}
      .action-tag{margin-left:8px;padding:2px 8px;border-radius:6px;background:var(--color-ai-soft);color:var(--color-ai);font-size:11.5px;font-weight:700}
      .form-stack{display:grid;gap:8px}
      .form-stack label{font-size:12.5px;font-weight:700}
      .toggle{display:flex;align-items:center;gap:9px;font-weight:600}
      .toggle input{width:18px;height:18px;accent-color:var(--color-primary)}
      .badge{font-size:12px;color:var(--color-muted)}
      .notice{padding:12px;border-left:4px solid var(--color-primary);border-radius:10px;background:var(--color-surface)}
      .notice.warn{border-color:#d97706}
      .muted{color:var(--color-muted)}
      @media(max-width:700px){.grid{grid-template-columns:1fr}}
    `,
  ],
})
export class AdminTeamComponent implements OnInit {
  private readonly service = inject(StaffProfileService);
  readonly designations = DESIGNATION_PRESETS;
  readonly departments = DEPARTMENT_PRESETS;

  readonly filters: { id: RoleFilter; label: string }[] = [
    { id: 'all', label: 'सभी' },
    { id: 'admin', label: 'एडमिन' },
    { id: 'reporter', label: 'रिपोर्टर' },
    { id: 'pending', label: 'लंबित' },
    { id: 'inactive', label: 'निष्क्रिय' },
  ];

  readonly tab = signal<TeamTab>('directory');
  readonly filter = signal<RoleFilter>('all');
  readonly staff = signal<StaffDirectoryEntry[]>([]);
  readonly logs = signal<AuditLogEntry[]>([]);
  readonly migrationMissing = signal(false);

  readonly editing = signal<StaffDirectoryEntry | null>(null);
  readonly editName = signal('');
  readonly editDesignation = signal('');
  readonly editDepartment = signal('');
  readonly editArea = signal('');
  readonly editRole = signal<'admin' | 'reporter' | 'pending' | 'suspended'>('reporter');
  readonly editActive = signal(true);
  readonly editCredit = signal(true);
  readonly saving = signal(false);
  readonly saveMsg = signal('');

  readonly filtered = computed(() => {
    const f = this.filter();
    return this.staff().filter((m) => {
      if (f === 'all') return true;
      if (f === 'admin') return m.role === 'admin' || m.role === 'super_admin';
      if (f === 'inactive') return !m.is_active || m.role === 'suspended';
      return m.role === f;
    });
  });

  async ngOnInit(): Promise<void> {
    await this.loadDirectory();
  }

  async loadDirectory(): Promise<void> {
    const res = await this.service.listDirectory();
    this.migrationMissing.set(res.migrationMissing);
    this.staff.set(res.staff);
  }

  async openAudit(): Promise<void> {
    this.tab.set('audit');
    this.logs.set(await this.service.loadAuditLogs(40));
  }

  openEdit(member: StaffDirectoryEntry): void {
    this.editing.set(member);
    this.editName.set(member.full_name);
    this.editDesignation.set(member.designation);
    this.editDepartment.set(member.department);
    this.editArea.set(member.coverage_area ?? '');
    this.editRole.set(
      member.role === 'super_admin' || member.role === 'admin'
        ? 'admin'
        : member.role === 'pending'
          ? 'pending'
          : member.role === 'suspended'
            ? 'suspended'
            : 'reporter',
    );
    this.editActive.set(member.is_active);
    this.editCredit.set(member.show_public_credit);
    this.saveMsg.set('');
  }

  async saveEdit(): Promise<void> {
    const target = this.editing();
    if (!target || this.saving()) return;
    this.saving.set(true);
    this.saveMsg.set('');
    try {
      const res = await this.service.adminUpdateStaff({
        target_user_id: target.user_id,
        full_name: this.editName().trim(),
        designation: this.editDesignation().trim(),
        department: this.editDepartment(),
        coverage_area: this.editArea().trim() || null,
        bio: target.bio,
        is_active: this.editActive(),
        show_public_credit: this.editCredit(),
        role: target.role === 'super_admin' ? null : this.editRole(),
      });
      if (!res.ok) {
        this.saveMsg.set(res.error || 'Could not update member profile.');
        return;
      }
      this.editing.set(null);
      await this.loadDirectory();
    } finally {
      this.saving.set(false);
    }
  }
}
