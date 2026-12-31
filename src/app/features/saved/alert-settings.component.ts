import { Component, inject } from '@angular/core';
import { LanguageService } from '../../core/services/language.service';
import { LocationService } from '../../core/services/location.service';
import { PushNotificationService } from '../../core/services/push-notification.service';

@Component({
  selector: 'app-alert-settings',
  template: `
    @if (push.available && push.allowed()) {
      <section class="ui-surface" aria-labelledby="alerts-title">
        <h2 id="alerts-title">{{ lang.t('सूचनाएं', 'Notifications') }}</h2>
        <label>
          <input type="checkbox" [checked]="push.settings().localBreaking"
            (change)="push.update({ localBreaking: $any($event.target).checked })" />
          {{ lang.t('मेरे जिले की ताज़ा खबरें', 'My district alerts') }}
          @if (location.area(); as a) { <small class="muted">({{ a.district }})</small> }
        </label>
        <label>
          <input type="checkbox" [checked]="push.settings().breaking"
            (change)="push.update({ breaking: $any($event.target).checked })" />
          {{ lang.t('ब्रेकिंग न्यूज़', 'Breaking news') }}
        </label>
        <label>
          <input type="checkbox" [checked]="push.settings().briefings"
            (change)="push.update({ briefings: $any($event.target).checked })" />
          {{ lang.t('सुबह और शाम की खबर', 'Morning and evening briefings') }}
        </label>
        <label>
          <input type="checkbox" [checked]="push.settings().quietHoursEnabled"
            (change)="push.update({ quietHoursEnabled: $any($event.target).checked })" />
          {{ lang.t('रात्रि शांत समय (22:00 – 07:00)', 'Quiet hours (22:00 – 07:00)') }}
        </label>
      </section>
    }
  `,
  styles: `
    section { margin: 0 0 20px; padding: 16px; }
    h2 { margin: 0 0 8px; font-size: 18px; }
    label { display: flex; align-items: center; gap: 12px; min-height: 44px; font-size: 14px; }
    input { width: 20px; height: 20px; accent-color: var(--color-primary); }
    .muted { color: var(--color-muted); }
  `,
})
export class AlertSettingsComponent {
  readonly lang = inject(LanguageService);
  readonly location = inject(LocationService);
  readonly push = inject(PushNotificationService);
}
