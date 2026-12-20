import { Component, inject } from '@angular/core';
import { LanguageService } from '../../core/services/language.service';
import { PushNotificationService } from '../../core/services/push-notification.service';

@Component({
  selector: 'app-alert-settings',
  template: `
    @if (push.available && push.allowed()) {
      <section class="ui-surface" aria-labelledby="alerts-title">
        <h2 id="alerts-title">{{ lang.t('सूचनाएं', 'Notifications') }}</h2>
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
      </section>
    }
  `,
  styles: `
    section { margin: 0 0 20px; padding: 16px; }
    h2 { margin: 0 0 8px; font-size: 18px; }
    label { display: flex; align-items: center; gap: 12px; min-height: 44px; }
    input { width: 20px; height: 20px; accent-color: var(--color-primary); }
  `,
})
export class AlertSettingsComponent {
  readonly lang = inject(LanguageService);
  readonly push = inject(PushNotificationService);
}