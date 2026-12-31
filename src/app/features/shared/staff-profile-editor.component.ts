import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DEPARTMENT_PRESETS,
  DESIGNATION_PRESETS,
  StaffProfile,
} from '../../core/models/staff.models';
import { LanguageService } from '../../core/services/language.service';
import { StaffProfileService } from '../../core/services/staff-profile.service';
import { prepareImage } from '../../core/utils/image-processor';

@Component({
  selector: 'app-staff-profile-editor',
  imports: [FormsModule],
  template: `
    <div class="wrap">
      <header class="page-head">
        <div>
          <span class="badge">{{ role() === 'admin' ? lang.t('एडमिन / एडिटर प्रोफ़ाइल', 'Admin / Editor Profile') : lang.t('रिपोर्टर प्रोफ़ाइल', 'Reporter Profile') }}</span>
          <h1>{{ lang.t('मेरी प्रोफ़ाइल व पासवर्ड', 'My Profile & Security') }}</h1>
        </div>
        @if (profile(); as p) {
          <div class="mini-stats">
            <div><strong>{{ p.published_count }}</strong><small>{{ lang.t('प्रकाशित', 'Published') }}</small></div>
            <div><strong>{{ p.total_stories }}</strong><small>{{ lang.t('कुल खबरें', 'Stories') }}</small></div>
          </div>
        }
      </header>

      @if (loading()) {
        <p class="muted">{{ lang.t('लोड हो रहा है…', 'Loading…') }}</p>
      } @else if (migrationMissing()) {
        <section class="card warn">
          <h2>{{ lang.t('डेटाबेस माइग्रेशन आवश्यक है', 'Database migration needed') }}</h2>
          <p>{{ lang.t('प्रोफ़ाइल और टीम प्रबंधन चालू करने के लिए Supabase में 202612310002_newsroom_profiles.sql लागू करें।', 'Apply supabase/migrations/202612310002_newsroom_profiles.sql in Supabase to enable newsroom profiles.') }}</p>
        </section>
      } @else {
        <!-- Live Reader Byline Preview -->
        <section class="byline-preview">
          <small class="preview-label">{{ lang.t('पाठकों को खबर पर ऐसा क्रेडिट दिखेगा', 'Live reader byline preview') }}</small>
          <div class="byline-row">
            @if (avatarPreview(); as src) {
              <img [src]="src" alt="" class="avatar" />
            } @else {
              <div class="avatar placeholder">{{ initials() }}</div>
            }
            <div>
              <strong>{{ showPublicCredit() ? (fullName() || 'NewsGPT Staff') : 'NewsGPT Desk' }}</strong>
              <span>{{ showPublicCredit() ? (designation() || 'Reporter') : 'Editorial Desk' }}@if (coverageArea()) { · {{ coverageArea() }} }</span>
            </div>
          </div>
        </section>

        <form class="card" (submit)="saveProfile(); $event.preventDefault()">
          <h2>{{ lang.t('व्यक्तिगत पहचान व फोटो', 'Identity & Photo') }}</h2>

          <div class="photo-row">
            @if (avatarPreview(); as src) {
              <img [src]="src" alt="" class="avatar lg" />
            } @else {
              <div class="avatar lg placeholder">{{ initials() }}</div>
            }
            <div class="photo-actions">
              <label class="ui-button ui-button-secondary">
                📷 {{ avatarBusy() ? lang.t('अपलोड…', 'Preparing…') : lang.t('फोटो बदलें', 'Upload photo') }}
                <input type="file" accept="image/jpeg,image/png,image/webp" hidden (change)="onAvatar($event)" [disabled]="avatarBusy() || saving()" />
              </label>
              @if (avatarPreview()) {
                <button type="button" class="link-btn" (click)="removeAvatar()">{{ lang.t('हटाएँ', 'Remove') }}</button>
              }
              <small>{{ lang.t('JPG/PNG/WebP। EXIF डेटा स्वतः हट जाता है।', 'JPG/PNG/WebP. EXIF metadata is stripped automatically.') }}</small>
            </div>
          </div>

          <div class="two-col">
            <div>
              <label for="pf-name">{{ lang.t('पूरा नाम', 'Full Name') }}</label>
              <input id="pf-name" class="ui-input" maxlength="80" [ngModel]="fullName()" (ngModelChange)="fullName.set($event)" name="fullName" required />
            </div>
            <div>
              <label for="pf-desig">{{ lang.t('पदनाम (Designation)', 'Designation') }}</label>
              <input id="pf-desig" class="ui-input" maxlength="80" list="designation-presets" [ngModel]="designation()" (ngModelChange)="designation.set($event)" name="designation" required />
              <datalist id="designation-presets">
                @for (d of designations; track d) { <option [value]="d"></option> }
              </datalist>
            </div>
          </div>

          <div class="two-col">
            <div>
              <label for="pf-dept">{{ lang.t('विभाग / डेस्क', 'Department / Desk') }}</label>
              <select id="pf-dept" class="ui-input" [ngModel]="department()" (ngModelChange)="department.set($event)" name="department">
                @for (dept of departments; track dept) { <option [value]="dept">{{ dept }}</option> }
              </select>
            </div>
            <div>
              <label for="pf-area">{{ lang.t('कवरेज क्षेत्र (जिला)', 'Coverage Area') }}</label>
              <input id="pf-area" class="ui-input" maxlength="80" [ngModel]="coverageArea()" (ngModelChange)="coverageArea.set($event)" name="coverageArea" />
            </div>
          </div>

          <div class="two-col">
            <div>
              <label for="pf-phone">{{ lang.t('फ़ोन (केवल टीम के लिए)', 'Phone (internal only)') }}</label>
              <input id="pf-phone" class="ui-input" type="tel" maxlength="24" [ngModel]="phone()" (ngModelChange)="phone.set($event)" name="phone" />
            </div>
            <div>
              <label for="pf-lang">{{ lang.t('पसंदीदा भाषा', 'Preferred Language') }}</label>
              <select id="pf-lang" class="ui-input" [ngModel]="preferredLanguage()" (ngModelChange)="preferredLanguage.set($event)" name="preferredLanguage">
                <option value="hi">हिन्दी</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>

          <label for="pf-bio">{{ lang.t('संक्षिप्त परिचय (Bio)', 'Short Bio') }}</label>
          <textarea id="pf-bio" class="ui-input" rows="3" maxlength="400" [ngModel]="bio()" (ngModelChange)="bio.set($event)" name="bio" [placeholder]="lang.t('अपने अनुभव और बीट के बारे में 2 वाक्य लिखें…', 'Briefly describe your reporting beat & experience…')"></textarea>

          <label class="toggle-row">
            <input type="checkbox" [ngModel]="showPublicCredit()" (ngModelChange)="showPublicCredit.set($event)" name="showPublicCredit" />
            <span>{{ lang.t('मेरे द्वारा प्रकाशित खबरों पर मेरा नाम, फोटो और पदनाम (क्रेडिट) दिखाएँ', 'Show my name, photo & designation credit on stories I post') }}</span>
          </label>

          <div class="actions">
            <button type="submit" class="ui-button ui-button-primary" [disabled]="saving() || avatarBusy() || fullName().trim().length < 2">
              {{ saving() ? lang.t('सहेजा जा रहा है…', 'Saving…') : lang.t('प्रोफ़ाइल सहेजें', 'Save Profile') }}
            </button>
          </div>
          @if (profileMsg()) {
            <p [class]="profileErr() ? 'msg error' : 'msg ok'" role="status">{{ profileMsg() }}</p>
          }
        </form>

        <!-- Change Password Card -->
        <form class="card" (submit)="changePassword(); $event.preventDefault()">
          <h2>{{ lang.t('पासवर्ड बदलें', 'Change Password') }}</h2>
          <p class="muted">{{ lang.t('कम से कम 8 अक्षरों का मज़बूत पासवर्ड चुनें।', 'Use at least 8 characters with letters and numbers.') }}</p>
          <div class="two-col">
            <div>
              <label for="pw-new">{{ lang.t('नया पासवर्ड', 'New Password') }}</label>
              <input id="pw-new" class="ui-input" type="password" autocomplete="new-password" [ngModel]="newPassword()" (ngModelChange)="newPassword.set($event)" name="newPassword" />
            </div>
            <div>
              <label for="pw-confirm">{{ lang.t('पासवर्ड दोहराएं', 'Confirm Password') }}</label>
              <input id="pw-confirm" class="ui-input" type="password" autocomplete="new-password" [ngModel]="confirmPassword()" (ngModelChange)="confirmPassword.set($event)" name="confirmPassword" />
            </div>
          </div>
          <div class="actions">
            <button type="submit" class="ui-button ui-button-secondary" [disabled]="pwBusy() || newPassword().length < 8">
              {{ pwBusy() ? lang.t('बदल रहा है…', 'Updating…') : lang.t('पासवर्ड अपडेट करें', 'Update Password') }}
            </button>
          </div>
          @if (pwMsg()) {
            <p [class]="pwErr() ? 'msg error' : 'msg ok'" role="status">{{ pwMsg() }}</p>
          }
        </form>
      }
    </div>
  `,
  styles: [
    `
      .wrap{max-width:780px;display:grid;gap:14px}
      .page-head{display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:12px}
      .badge{display:inline-block;padding:2px 9px;border-radius:999px;background:var(--color-tint);color:var(--color-primary);font-size:11px;font-weight:800;margin-bottom:4px}
      h1{margin:0;font-size:24px;font-weight:800;color:var(--color-ink)}
      h2{margin:0 0 8px;font-size:17px;font-weight:800;color:var(--color-ink)}
      .mini-stats{display:flex;gap:10px}
      .mini-stats div{padding:8px 14px;border:1px solid var(--color-border);border-radius:12px;background:var(--color-surface);display:grid;text-align:center}
      .mini-stats strong{font-size:18px;font-weight:800}
      .mini-stats small{font-size:11px;color:var(--color-muted)}
      .byline-preview,.card{padding:18px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card);display:grid;gap:10px}
      .card.warn{border-color:#d97706}
      .preview-label{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--color-muted);font-weight:700}
      .byline-row{display:flex;align-items:center;gap:12px}
      .byline-row strong{display:block;font-size:15px}
      .byline-row span{font-size:12.5px;color:var(--color-muted)}
      .avatar{width:46px;height:46px;border-radius:50%;object-fit:cover;flex:none;background:var(--color-primary);color:#fff;display:grid;place-items:center;font-weight:800;font-size:16px}
      .avatar.lg{width:72px;height:72px;font-size:22px}
      .photo-row{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
      .photo-actions{display:grid;gap:4px;justify-items:start}
      .photo-actions label{cursor:pointer}
      .photo-actions small,.muted{color:var(--color-muted);font-size:12px;margin:0}
      .link-btn{border:0;background:transparent;color:var(--color-danger);font-size:12.5px;font-weight:700;padding:0}
      .two-col{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      label{display:block;font-size:12.5px;font-weight:700;color:var(--color-ink);margin-bottom:4px}
      .toggle-row{display:flex;align-items:center;gap:10px;font-weight:600;margin-top:4px;cursor:pointer}
      .toggle-row input{width:18px;height:18px;accent-color:var(--color-primary)}
      .actions{display:flex;gap:10px;margin-top:4px}
      .msg{padding:9px 12px;border-radius:9px;font-size:13px;margin:0;border-left:4px solid}
      .msg.ok{border-color:#10b981;background:#ecfdf5;color:#047857}
      .msg.error{border-color:var(--color-danger);background:var(--color-danger-surface);color:var(--color-danger)}
      @media(max-width:600px){.two-col{grid-template-columns:1fr}}
    `,
  ],
})
export class StaffProfileEditorComponent implements OnInit, OnDestroy {
  readonly role = input<'admin' | 'reporter'>('reporter');
  private readonly service = inject(StaffProfileService);
  readonly lang = inject(LanguageService);

  readonly designations = DESIGNATION_PRESETS;
  readonly departments = DEPARTMENT_PRESETS;

  readonly loading = signal(true);
  readonly migrationMissing = signal(false);
  readonly profile = signal<StaffProfile | null>(null);

  readonly fullName = signal('');
  readonly designation = signal('Reporter');
  readonly department = signal('Local Desk');
  readonly coverageArea = signal('');
  readonly phone = signal('');
  readonly bio = signal('');
  readonly preferredLanguage = signal<'hi' | 'en'>('hi');
  readonly showPublicCredit = signal(true);
  readonly avatarPreview = signal<string | null>(null);
  readonly avatarBusy = signal(false);
  readonly saving = signal(false);
  readonly profileMsg = signal('');
  readonly profileErr = signal(false);

  readonly newPassword = signal('');
  readonly confirmPassword = signal('');
  readonly pwBusy = signal(false);
  readonly pwMsg = signal('');
  readonly pwErr = signal(false);

  private avatarPath: string | null = null;
  private pendingAvatar: Blob | null = null;
  private objectUrl: string | null = null;

  readonly initials = computed(() =>
    (this.fullName().trim() || 'NG')
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? '')
      .join(''),
  );

  async ngOnInit(): Promise<void> {
    const res = await this.service.loadMyProfile();
    this.migrationMissing.set(res.migrationMissing);
    if (res.profile) {
      this.applyProfile(res.profile);
    }
    this.loading.set(false);
  }

  ngOnDestroy(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
  }

  private applyProfile(p: StaffProfile): void {
    this.profile.set(p);
    this.fullName.set(p.full_name);
    this.designation.set(p.designation);
    this.department.set(p.department);
    this.coverageArea.set(p.coverage_area ?? '');
    this.phone.set(p.phone ?? '');
    this.bio.set(p.bio ?? '');
    this.preferredLanguage.set(p.preferred_language);
    this.showPublicCredit.set(p.show_public_credit);
    this.avatarPath = p.avatar_path;
    this.avatarPreview.set(p.avatar_url);
  }

  async onAvatar(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.avatarBusy.set(true);
    try {
      const blob = await prepareImage(file);
      if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = URL.createObjectURL(blob);
      this.pendingAvatar = blob;
      this.avatarPreview.set(this.objectUrl);
    } catch {
      this.profileErr.set(true);
      this.profileMsg.set(this.lang.t('फोटो तैयार नहीं हो सकी।', 'Could not prepare that image.'));
    } finally {
      this.avatarBusy.set(false);
    }
  }

  removeAvatar(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
    this.pendingAvatar = null;
    this.avatarPath = null;
    this.avatarPreview.set(null);
  }

  async saveProfile(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.profileMsg.set('');
    try {
      if (this.pendingAvatar) {
        const path = await this.service.uploadAvatar(this.pendingAvatar);
        if (!path) {
          this.profileErr.set(true);
          this.profileMsg.set(this.lang.t('फोटो अपलोड नहीं हो सकी।', 'Avatar upload failed.'));
          return;
        }
        this.avatarPath = path;
        this.pendingAvatar = null;
      }

      const res = await this.service.saveMyProfile({
        full_name: this.fullName().trim(),
        designation: this.designation().trim(),
        department: this.department(),
        bio: this.bio().trim() || null,
        coverage_area: this.coverageArea().trim() || null,
        preferred_language: this.preferredLanguage(),
        avatar_path: this.avatarPath,
        phone: this.phone().trim() || null,
        show_public_credit: this.showPublicCredit(),
      });
      if (!res.ok) {
        this.profileErr.set(true);
        this.profileMsg.set(this.lang.t('प्रोफ़ाइल सहेजी नहीं जा सकी।', 'Could not save profile.'));
        return;
      }
      this.applyProfile(res.profile);
      this.profileErr.set(false);
      this.profileMsg.set(this.lang.t('✓ प्रोफ़ाइल सहेजी गई!', '✓ Profile saved!'));
    } finally {
      this.saving.set(false);
    }
  }

  async changePassword(): Promise<void> {
    if (this.newPassword() !== this.confirmPassword()) {
      this.pwErr.set(true);
      this.pwMsg.set(this.lang.t('दोनों पासवर्ड मेल नहीं खाते।', 'Passwords do not match.'));
      return;
    }
    this.pwBusy.set(true);
    this.pwMsg.set('');
    try {
      const res = await this.service.updatePassword(this.newPassword());
      if (!res.ok) {
        this.pwErr.set(true);
        this.pwMsg.set(res.message);
        return;
      }
      this.newPassword.set('');
      this.confirmPassword.set('');
      this.pwErr.set(false);
      this.pwMsg.set(this.lang.t('✓ पासवर्ड सफलतापूर्वक बदल गया!', '✓ Password updated successfully!'));
    } finally {
      this.pwBusy.set(false);
    }
  }
}
