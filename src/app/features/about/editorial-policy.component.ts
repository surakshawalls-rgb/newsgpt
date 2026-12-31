import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LanguageService } from '../../core/services/language.service';

@Component({
  selector: 'app-editorial-policy',
  imports: [RouterLink],
  template: `
    <main class="policy-page">
      <a class="back" routerLink="/">← {{ lang.t('होम पर वापस', 'Back to feed') }}</a>
      <article class="card">
        <p class="eyebrow">NEWSGPT STANDARDS</p>
        <h1>{{ lang.t('संपादकीय नीति, गोपनीयता व नियम', 'Editorial Policy, Privacy & Terms') }}</h1>

        <section>
          <h2>{{ lang.t('स्थानीय सच्चाई पहले', 'Truthful Local-First Journalism') }}</h2>
          <p>{{ lang.t('हम किसी भी अन्य शहर या राष्ट्रीय खबर को आपके जिले की स्थानीय खबर बताकर नहीं दिखाते। जब पर्याप्त स्थानीय खबरें न हों, तो स्पष्ट रूप से सूचित करते हैं।', 'We never relabel national or unrelated city stories as your district news. When local coverage is sparse, we show an honest empty state with Nearby and State options.') }}</p>
        </section>

        <section>
          <h2>{{ lang.t('शून्य-शुल्क स्थानीय इंजन', 'Zero-Paid-AI & Source Honesty') }}</h2>
          <p>{{ lang.t('संक्षेप, 5W1H मुख्य तथ्य, और खोज पूरी तरह नियम-आधारित स्थानीय कोड से चलते हैं। जहाँ केवल शीर्षक उपलब्ध हो, वहाँ मनगढ़ंत सार नहीं बनाया जाता।', 'Briefings, 5W1H facts, and search use deterministic on-device/local rules — no paid AI APIs. Headline-only stories are always labeled transparently with a link to the original publisher.') }}</p>
        </section>

        <section>
          <h2>{{ lang.t('गोपनीयता और स्थान अनुमति', 'Privacy & Location Consent') }}</h2>
          <p>{{ lang.t('सार्वजनिक खबरें पढ़ने के लिए लॉगिन आवश्यक नहीं है। मैन्युअल जिला चयन के लिए GPS की आवश्यकता नहीं है। बुकमार्क और पठन इतिहास केवल आपके डिवाइस (IndexedDB) पर सहेजे जाते हैं।', 'Reading public news never requires login. Manual district selection never requires GPS. Bookmarks and reading history stay local on your device via IndexedDB.') }}</p>
        </section>

        <section>
          <h2>{{ lang.t('सुधार एवं अधिकार', 'Corrections & Attribution') }}</h2>
          <p>{{ lang.t('किसी भी खबर पर गलत स्थान, टूटा लिंक या सुधार की सूचना देने के लिए खबर के विवरण पेज पर "सुधार / त्रुटि रिपोर्ट करें" बटन का उपयोग करें।', 'To report an error, wrong district label, duplicate, or broken link, open any story detail page and tap "Report issue / correction".') }}</p>
        </section>
      </article>
    </main>
  `,
  styles: [
    `
      .policy-page{max-width:740px;margin:0 auto;padding:20px 14px 96px;display:grid;gap:14px}
      .back{color:var(--color-primary);font-size:13.5px;font-weight:700;text-decoration:none}
      .card{padding:22px;border:1px solid var(--color-border);border-radius:16px;background:var(--color-surface);display:grid;gap:14px}
      .eyebrow{margin:0;font-size:11px;font-weight:800;letter-spacing:.12em;color:var(--color-primary)}
      h1{margin:0;font-size:clamp(22px,4vw,30px);font-weight:800;color:var(--color-ink)}
      h2{margin:0 0 4px;font-size:16px;font-weight:800;color:var(--color-ink)}
      p{margin:0;font-size:14px;line-height:1.65;color:var(--color-muted)}
    `,
  ],
})
export class EditorialPolicyComponent {
  readonly lang = inject(LanguageService);
}
