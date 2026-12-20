import { Component, inject } from '@angular/core';
import { LanguageService } from '../../core/services/language.service';

@Component({
  selector: 'app-reporter-guidelines',
  template: `
    <article class="box">
      <h1>{{ lang.t('रिपोर्टर दिशानिर्देश', 'Reporter guidelines') }}</h1>
      <ul>
        <li>{{ lang.t('केवल वही लिखें जो आपने खुद देखा या जिसकी पुष्टि की है।', 'Write only what you saw yourself or have confirmed.') }}</li>
        <li>{{ lang.t('हर खबर प्रकाशन से पहले एडमिन की समीक्षा से गुज़रती है।', 'Every story is reviewed by an admin before it is published.') }}</li>
        <li>{{ lang.t('सिर्फ अपनी खींची या उपयोग की अनुमति वाली फोटो लगाएँ। फोटो से स्थान/कैमरा की जानकारी अपने-आप हट जाती है।', 'Use only photos you took or may use. Location and camera data is removed from the photo automatically.') }}</li>
        <li>{{ lang.t('किसी की निजी जानकारी, अफवाह या भड़काऊ सामग्री न डालें।', 'No private details about people, rumours or inflammatory content.') }}</li>
        <li>{{ lang.t('अस्वीकृत खबर में कारण दिखेगा; सुधारकर फिर भेज सकते हैं।', 'A rejected story shows the reason; fix it and send it again.') }}</li>
      </ul>
    </article>
  `,
  styles: [
    `.box{padding:20px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card)}h1{margin:0 0 12px;font-size:22px;color:var(--color-ink)}li{margin:8px 0;line-height:1.6;color:var(--color-muted)}`,
  ],
})
export class ReporterGuidelinesComponent {
  readonly lang = inject(LanguageService);
}
