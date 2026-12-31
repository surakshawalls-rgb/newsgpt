import { Injectable, inject, signal } from '@angular/core';
import type { NewsArticle } from '../models/news.models';
import { NewsDbService } from './news-db.service';

export type FeedLayoutTemplateId = 'swipe' | 'magazine' | 'compact';
export type StoryCardTemplateId = 'breaking-alert' | 'photo-feature' | 'briefing-note' | 'scheme-explainer';

export interface FeedLayoutTemplate {
  id: FeedLayoutTemplateId;
  version: number;
  labelHi: string;
  labelEn: string;
  descriptionHi: string;
  descriptionEn: string;
  badgeHi: string;
  badgeEn: string;
}

export interface ReporterStoryTemplate {
  id: string;
  version: number;
  category: string;
  labelHi: string;
  labelEn: string;
  descriptionHi: string;
  descriptionEn: string;
  headlineHi: string;
  headlineEn: string;
  bodyHi: string;
  bodyEn: string;
  tipHi: string;
  tipEn: string;
}

export const FEED_LAYOUT_TEMPLATES: readonly FeedLayoutTemplate[] = [
  {
    id: 'swipe',
    version: 1,
    labelHi: 'स्वाइप कार्ड',
    labelEn: 'Swipe Deck',
    descriptionHi: 'एक बार में एक बड़ी खबर, AI सार और ऑडियो के साथ।',
    descriptionEn: 'One focused story at a time with AI summary & audio.',
    badgeHi: 'मोबाइल बेस्ट',
    badgeEn: 'Mobile Best',
  },
  {
    id: 'magazine',
    version: 1,
    labelHi: 'मैगज़ीन',
    labelEn: 'Magazine',
    descriptionHi: 'मुख्य हीरो स्टोरी और नीचे तेज़ कार्ड ग्रिड।',
    descriptionEn: 'Hero lead story paired with a visual grid below.',
    badgeHi: 'नया',
    badgeEn: 'New',
  },
  {
    id: 'compact',
    version: 1,
    labelHi: 'कॉम्पैक्ट वायर',
    labelEn: 'Compact Wire',
    descriptionHi: 'कम डेटा में ज़्यादा सुर्खियां तेज़ी से स्कैन करें।',
    descriptionEn: 'Fast-scan dense headlines built for quick reading.',
    badgeHi: 'लाइट',
    badgeEn: 'Light',
  },
];

export const REPORTER_TEMPLATES: readonly ReporterStoryTemplate[] = [
  {
    id: 'tpl-breaking-flash',
    version: 1,
    category: 'local-news',
    labelHi: 'ब्रेकिंग फ़्लैश',
    labelEn: 'Breaking Flash',
    descriptionHi: 'तुरंत घटित महत्वपूर्ण घटना के लिए संक्षिप्त प्रारूप',
    descriptionEn: 'Fast, verified format for urgent developing events',
    headlineHi: 'भदोही में [घटना का संक्षिप्त विवरण]: [मुख्य प्रभाव]',
    headlineEn: '[Location]: [Key event] impacts [who/what]',
    bodyHi:
      'क्या हुआ:\n[घटना का स्पष्ट, तथ्यपरक विवरण लिखें।]\n\nकब और कहाँ:\n[तारीख, समय और सटीक स्थान लिखें।]\n\nप्रशासन / स्रोत का बयान:\n[अधिकारी या प्रत्यक्षदर्शी का आधिकारिक बयान।]\n\nताज़ा स्थिति:\n[अगला कदम या आम लोगों के लिए महत्वपूर्ण सूचना।]',
    bodyEn:
      'What happened:\n[Clear, verified summary of the event.]\n\nWhen & where:\n[Exact date, time, and locality.]\n\nOfficial statement:\n[Quote from authorities or verified eyewitnesses.]\n\nCurrent status:\n[Next steps and important public guidance.]',
    tipHi: 'तथ्यों और आधिकारिक स्रोत की पुष्टि करके ही ब्रेकिंग टैग इस्तेमाल करें।',
    tipEn: 'Verify facts and official attribution before submitting breaking news.',
  },
  {
    id: 'tpl-district-report',
    version: 1,
    category: 'local-news',
    labelHi: 'जिला रिपोर्ट',
    labelEn: 'District Report',
    descriptionHi: 'स्थानीय विकास, सड़क, बिजली, स्कूल या जनसमस्या रिपोर्ट',
    descriptionEn: 'Local civic, infrastructure, school, or community update',
    headlineHi: '[इलाका/ब्लॉक]: [समस्या या विकास कार्य] से स्थानीय लोगों को [राहत/असर]',
    headlineEn: '[Locality]: [Civic issue or update] brings [impact] to residents',
    bodyHi:
      'मुख्य बिंदु:\n[खबर का सारांश 2 वाक्यों में लिखें।]\n\nपृष्ठभूमि:\n[यह मुद्दा या परियोजना कब से चल रही है और कितने लोग प्रभावित हैं।]\n\nस्थानीय प्रतिक्रिया:\n[नागरिकों या जनप्रतिनिधियों के विचार।]\n\nआगे क्या होगा:\n[अपेक्षित समयसीमा और संबंधित विभाग की कार्रवाई।]',
    bodyEn:
      'Key takeaway:\n[Two-sentence summary of the local development.]\n\nBackground:\n[How long this has been underway and who is affected.]\n\nCommunity voice:\n[Observations from residents or local representatives.]\n\nWhat happens next:\n[Expected timeline and department response.]',
    tipHi: 'सटीक ब्लॉक/वार्ड और संबंधित विभाग का नाम जोड़ने से खबर अधिक उपयोगी बनती है।',
    tipEn: 'Including exact ward/block and department names improves reader trust.',
  },
  {
    id: 'tpl-scheme-explainer',
    version: 1,
    category: 'government-schemes',
    labelHi: 'सरकारी योजना गाइड',
    labelEn: 'Scheme Explainer',
    descriptionHi: 'पात्रता, दस्तावेज़ और आवेदन प्रक्रिया को आसान भाषा में बताएं',
    descriptionEn: 'Explain eligibility, required documents, and application steps',
    headlineHi: '[योजना का नाम]: किसे मिलेगा लाभ और कैसे करें ऑनलाइन आवेदन?',
    headlineEn: '[Scheme Name]: Eligibility, benefits, and how to apply',
    bodyHi:
      'योजना का लाभ:\n[कितनी राशि या कौन-सी सुविधा मिलेगी।]\n\nकौन पात्र है:\n[आयु, आय या श्रेणी से जुड़ी शर्तें।]\n\nजरूरी दस्तावेज़:\n- आधार कार्ड\n- निवास / आय प्रमाणपत्र\n- बैंक खाता विवरण\n\nआवेदन प्रक्रिया:\n[आधिकारिक पोर्टल या नज़दीकी केंद्र पर आवेदन के चरण।]',
    bodyEn:
      'Benefits:\n[Financial support or services provided under the scheme.]\n\nEligibility:\n[Age, income, residency, or category criteria.]\n\nDocuments needed:\n- Aadhaar card\n- Residence / income certificate\n- Bank account details\n\nHow to apply:\n[Step-by-step instructions via official portal or local office.]',
    tipHi: 'हमेशा आधिकारिक पोर्टल की जानकारी और अंतिम तारीख दोबारा जांचें।',
    tipEn: 'Double-check official portal URLs and application deadlines.',
  },
  {
    id: 'tpl-education-jobs',
    version: 1,
    category: 'jobs',
    labelHi: 'शिक्षा व रोजगार अलर्ट',
    labelEn: 'Jobs & Exam Alert',
    descriptionHi: 'भर्ती, परिणाम, प्रवेश परीक्षा या छात्रवृत्ति सूचना',
    descriptionEn: 'Recruitment, exam results, admissions, or scholarships',
    headlineHi: '[संस्था/बोर्ड] ने जारी किया [भर्ती/परिणाम]: [पदों की संख्या], अंतिम तिथि [तारीख]',
    headlineEn: '[Board/Agency] announces [recruitment/result]: [count/key date]',
    bodyHi:
      'मुख्य विवरण:\n[भर्ती या परीक्षा का नाम और विभाग।]\n\nमहत्वपूर्ण तिथियां:\n- आवेदन शुरू:\n- अंतिम तिथि:\n- परीक्षा तिथि:\n\nयोग्यता और चयन प्रक्रिया:\n[शैक्षणिक योग्यता और परीक्षा का पैटर्न।]\n\nकैसे जांचें:\n[आधिकारिक वेबसाइट से आवेदन या परिणाम देखने का तरीका।]',
    bodyEn:
      'Overview:\n[Name of the exam, scholarship, or recruitment drive.]\n\nImportant dates:\n- Opens:\n- Last date:\n- Exam/Result date:\n\nEligibility & selection:\n[Required qualification and selection stages.]\n\nHow to check:\n[Clear steps on the official portal.]',
    tipHi: 'छात्रों के लिए अंतिम तिथि और आधिकारिक वेबसाइट का स्पष्ट उल्लेख रखें।',
    tipEn: 'Always highlight the closing date and official verification portal.',
  },
  {
    id: 'tpl-sports-brief',
    version: 1,
    category: 'sports',
    labelHi: 'खेल समाचार संक्षेप',
    labelEn: 'Sports Brief',
    descriptionHi: 'मैच परिणाम, प्रमुख प्रदर्शन और अगला मुकाबला',
    descriptionEn: 'Match scoreline, standout performers, and next fixture',
    headlineHi: '[टीम/खिलाड़ी] की शानदार जीत: [मुख्य प्रदर्शन] के दम पर [विरोधी] को हराया',
    headlineEn: '[Team/Player] clinches win against [opponent] after [key moment]',
    bodyHi:
      'मैच परिणाम:\n[अंतिम स्कोर और मुख्य मोड़।]\n\nस्टार प्रदर्शन:\n[शीर्ष खिलाड़ियों के आंकड़े और योगदान।]\n\nमैच का रुख:\n[वह ओवर, गोल या पल जिसने नतीजा बदल दिया।]\n\nअगला मुकाबला:\n[आगामी मैच की तारीख और स्थान।]',
    bodyEn:
      'Result:\n[Final scoreline and margin of victory.]\n\nStandout performers:\n[Top player stats and contributions.]\n\nTurning point:\n[The over, goal, or rally that changed the match.]\n\nUp next:\n[Next fixture date and venue.]',
    tipHi: 'स्कोर, स्थान और खिलाड़ी का नाम पहले दो वाक्यों में दें।',
    tipEn: 'Lead with the final score, venue, and standout performer.',
  },
];

/**
 * Mobile AI Template Registry backed by IndexedDB.
 * Hydrates feed layout templates, adaptive story card templates, and reporter AI writing
 * templates instantly from device storage with versioned upgrades.
 */
@Injectable({ providedIn: 'root' })
export class TemplateRegistryService {
  private readonly db = inject(NewsDbService);

  readonly feedTemplates = signal<FeedLayoutTemplate[]>([...FEED_LAYOUT_TEMPLATES]);
  readonly reporterTemplates = signal<ReporterStoryTemplate[]>([...REPORTER_TEMPLATES]);
  readonly activeLayout = signal<FeedLayoutTemplateId>('swipe');
  readonly templatesReady = signal(false);

  constructor() {
    void this.bootstrap();
  }

  async bootstrap(): Promise<void> {
    // 1. Hydrate feed templates from IndexedDB (or seed them on first run)
    const cachedFeed = await this.db.getTemplatesByKind<FeedLayoutTemplate>('feed');
    if (cachedFeed.length >= FEED_LAYOUT_TEMPLATES.length) {
      const sorted = [...FEED_LAYOUT_TEMPLATES].map((def) => {
        const stored = cachedFeed.find((c) => c.id === def.id);
        return stored && stored.version >= def.version ? stored.payload : def;
      });
      this.feedTemplates.set(sorted);
    } else {
      await Promise.all(
        FEED_LAYOUT_TEMPLATES.map((tpl) =>
          this.db.putTemplate({
            id: tpl.id,
            kind: 'feed',
            version: tpl.version,
            payload: tpl,
            updatedAt: Date.now(),
          }),
        ),
      );
    }

    // 2. Hydrate reporter templates from IndexedDB (or seed them)
    const cachedReporter = await this.db.getTemplatesByKind<ReporterStoryTemplate>('reporter');
    if (cachedReporter.length >= REPORTER_TEMPLATES.length) {
      const sorted = [...REPORTER_TEMPLATES].map((def) => {
        const stored = cachedReporter.find((c) => c.id === def.id);
        return stored && stored.version >= def.version ? stored.payload : def;
      });
      this.reporterTemplates.set(sorted);
    } else {
      await Promise.all(
        REPORTER_TEMPLATES.map((tpl) =>
          this.db.putTemplate({
            id: tpl.id,
            kind: 'reporter',
            version: tpl.version,
            payload: tpl,
            updatedAt: Date.now(),
          }),
        ),
      );
    }

    // 3. Restore user's chosen layout template
    const savedLayout = await this.db.getPreference<FeedLayoutTemplateId>('feed-layout');
    if (savedLayout === 'swipe' || savedLayout === 'magazine' || savedLayout === 'compact') {
      this.activeLayout.set(savedLayout);
    }

    this.templatesReady.set(true);
  }

  setLayout(layout: FeedLayoutTemplateId): void {
    this.activeLayout.set(layout);
    void this.db.setPreference('feed-layout', layout);
  }

  /**
   * Selects the best adaptive card template for an article based on urgency,
   * media availability, and topic category.
   */
  resolveCardTemplate(article: NewsArticle): StoryCardTemplateId {
    if (article.breaking) return 'breaking-alert';
    const text = `${article.category} ${article.headline}`.toLowerCase();
    if (
      text.includes('योजना') ||
      text.includes('scheme') ||
      text.includes('भर्ती') ||
      text.includes('exam') ||
      text.includes('job') ||
      text.includes('रोजगार') ||
      text.includes('शिक्षा')
    ) {
      return 'scheme-explainer';
    }
    if (article.imageUrl) return 'photo-feature';
    return 'briefing-note';
  }
}
