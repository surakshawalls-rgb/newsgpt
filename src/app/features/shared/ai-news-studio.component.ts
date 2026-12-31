import {
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  STORY_LIMITS,
  STORY_TOPIC_KEYS,
  SaveFailure,
  isEditable,
  topicLabel,
} from '../../core/models/story.models';
import { AdminNewsService } from '../../core/services/admin-news.service';
import { LanguageService } from '../../core/services/language.service';
import { NewsAiService } from '../../core/services/news-ai.service';
import {
  NewsStudioService,
  OcrLangMode,
  StudioSourceMode,
  YouTubeTranscriptResult,
} from '../../core/services/news-studio.service';
import { ReporterService } from '../../core/services/reporter.service';
import {
  ReporterStoryTemplate,
  TemplateRegistryService,
} from '../../core/services/template-registry.service';
import { ImageError, prepareImage } from '../../core/utils/image-processor';

@Component({
  selector: 'app-ai-news-studio',
  imports: [FormsModule, RouterLink],
  templateUrl: './ai-news-studio.component.html',
  styleUrl: './ai-news-studio.component.scss',
})
export class AiNewsStudioComponent implements OnInit, OnDestroy {
  readonly role = input<'admin' | 'reporter'>('reporter');

  private readonly reporter = inject(ReporterService);
  private readonly adminNews = inject(AdminNewsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly lang = inject(LanguageService);
  readonly ai = inject(NewsAiService);
  readonly studio = inject(NewsStudioService);
  readonly templates = inject(TemplateRegistryService);

  readonly limits = STORY_LIMITS;
  readonly topics = STORY_TOPIC_KEYS;
  readonly topicLabel = topicLabel;

  readonly modes: { id: StudioSourceMode; hi: string; en: string; icon: string }[] = [
    { id: 'write', hi: 'लिखें', en: 'Write', icon: '✍' },
    { id: 'scan', hi: 'अख़बार स्कैन', en: 'Scan OCR', icon: '📰' },
    { id: 'image', hi: 'फोटो → खबर', en: 'Image AI', icon: '🖼' },
    { id: 'screenshot', hi: 'स्क्रीनशॉट', en: 'Screenshot', icon: '📱' },
    { id: 'youtube', hi: 'YouTube', en: 'YouTube', icon: '▶' },
  ];

  readonly activeMode = signal<StudioSourceMode>('write');
  readonly ocrLang = signal<OcrLangMode>('hin+eng');
  readonly ocrBusy = signal(false);
  readonly ocrProgress = signal(0);
  readonly ocrStage = signal('');
  readonly ocrConfidence = signal<number | null>(null);
  readonly extractedText = signal('');
  readonly extraNotes = signal('');
  readonly aiHeadlines = signal<string[]>([]);
  readonly draftEngine = signal<'on-device' | 'local-nlp'>('local-nlp');
  readonly youtubeUrl = signal('');
  readonly youtubeBusy = signal(false);
  readonly youtubeMeta = signal<YouTubeTranscriptResult | null>(null);
  readonly drafting = signal(false);
  readonly shuffleCount = signal(0);

  // Story form fields
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly imageBusy = signal(false);
  readonly previewing = signal(false);
  readonly locked = signal(false);
  readonly areaFixed = signal(false);
  readonly message = signal('');
  readonly messageIsError = signal(false);
  readonly rejectionReason = signal('');
  readonly imageUrl = signal<string | null>(null);
  readonly activeTemplateTip = signal('');

  readonly headline = signal('');
  readonly content = signal('');
  readonly category = signal('local-news');
  readonly area = signal('भदोही');
  readonly language = signal<'hi' | 'en'>('hi');
  readonly isBreaking = signal(false);
  readonly sourceUrl = signal('');

  private storyId: string | null = null;
  private imagePath: string | null = null;
  private pendingImage: Blob | null = null;
  private objectUrl: string | null = null;

  readonly draftAnalysis = computed(() =>
    this.ai.analyzeDraft(this.headline(), this.content(), this.language()),
  );

  readonly valid = computed(() => {
    const h = this.headline().trim().length;
    const c = this.content().trim().length;
    const a = this.area().trim().length;
    return (
      h >= STORY_LIMITS.headlineMin &&
      h <= STORY_LIMITS.headlineMax &&
      c >= STORY_LIMITS.contentMin &&
      c <= STORY_LIMITS.contentMax &&
      a > 0 &&
      a <= STORY_LIMITS.areaMax
    );
  });

  readonly heading = computed(() => {
    if (this.role() === 'admin') {
      return this.lang.t('AI न्यूज़ स्टूडियो (एडमिन)', 'AI News Studio (Admin)');
    }
    return this.storyId
      ? this.lang.t('खबर संपादित करें', 'Edit story')
      : this.lang.t('AI न्यूज़ स्टूडियो', 'AI News Studio');
  });

  readonly backRoute = computed(() =>
    this.role() === 'admin' ? '/admin/news' : '/reporter/stories',
  );

  async ngOnInit(): Promise<void> {
    const modeParam = this.route.snapshot.queryParamMap.get('mode');
    if (
      modeParam === 'scan' ||
      modeParam === 'image' ||
      modeParam === 'screenshot' ||
      modeParam === 'youtube' ||
      modeParam === 'write'
    ) {
      this.activeMode.set(modeParam);
    }

    this.language.set(this.lang.language());

    if (this.role() === 'reporter') {
      const profile = await this.reporter.myProfile();
      if (profile) {
        this.language.set(profile.preferred_language);
        if (profile.coverage_area) {
          this.area.set(profile.coverage_area);
          this.areaFixed.set(true);
        }
      }

      const id = this.route.snapshot.paramMap.get('id');
      if (id) {
        const story = await this.reporter.getStory(id);
        if (!story) {
          this.notify(this.lang.t('यह खबर नहीं मिली।', 'This story was not found.'), true);
          this.locked.set(true);
        } else {
          this.storyId = story.id;
          this.headline.set(story.headline);
          this.content.set(story.content ?? '');
          this.category.set(story.feed_topic);
          this.language.set(story.language);
          if (!this.areaFixed()) this.area.set(story.area ?? '');
          this.imagePath = story.image_path;
          this.imageUrl.set(story.image_url);
          this.rejectionReason.set(story.rejection_reason ?? '');
          if (!isEditable(story.publication_status)) {
            this.locked.set(true);
            this.notify(
              this.lang.t('यह खबर अब बदली नहीं जा सकती।', 'This story can no longer be edited.'),
              true,
            );
          }
        }
      }
    }

    this.loading.set(false);
  }

  ngOnDestroy(): void {
    this.revokeObjectUrl();
  }

  @HostListener('window:paste', ['$event'])
  onWindowPaste(event: ClipboardEvent): void {
    if (this.activeMode() !== 'screenshot' || this.locked() || this.ocrBusy()) return;
    const item = Array.from(event.clipboardData?.items ?? []).find((i) =>
      i.type.startsWith('image/'),
    );
    const file = item?.getAsFile();
    if (file) {
      event.preventDefault();
      void this.processCapturedImage(file, true);
    }
  }

  setMode(mode: StudioSourceMode): void {
    this.activeMode.set(mode);
    this.message.set('');
  }

  applyTemplate(tpl: ReporterStoryTemplate): void {
    if (this.locked() || this.busy()) return;
    const isHi = this.language() === 'hi';
    this.headline.set(isHi ? tpl.headlineHi : tpl.headlineEn);
    this.content.set(isHi ? tpl.bodyHi : tpl.bodyEn);
    this.category.set(tpl.category);
    this.activeTemplateTip.set(isHi ? tpl.tipHi : tpl.tipEn);
    this.notify(
      this.lang.t(
        `"${tpl.labelHi}" टेम्प्लेट लोड हुआ।`,
        `Loaded "${tpl.labelEn}" template.`,
      ),
      false,
    );
  }

  async onCaptureFile(event: Event, attachAsCover = false): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.processCapturedImage(file, attachAsCover);
  }

  async captureScreen(): Promise<void> {
    this.message.set('');
    try {
      const blob = await this.studio.captureScreenBlob();
      if (!blob) {
        this.notify(
          this.lang.t(
            'इस ब्राउज़र में स्क्रीन कैप्चर समर्थित नहीं है — स्क्रीनशॉट अपलोड या पेस्ट करें।',
            'Screen capture is not supported here — upload or paste a screenshot instead.',
          ),
          true,
        );
        return;
      }
      await this.processCapturedImage(blob, true);
    } catch {
      this.notify(
        this.lang.t('स्क्रीन कैप्चर रद्द किया गया।', 'Screen capture was cancelled.'),
        true,
      );
    }
  }

  private async processCapturedImage(source: File | Blob, attachAsCover: boolean): Promise<void> {
    this.message.set('');
    if (attachAsCover) {
      await this.prepareAndAttachImage(source);
    }

    this.ocrBusy.set(true);
    this.ocrProgress.set(5);
    this.ocrConfidence.set(null);
    this.ocrStage.set(this.lang.t('OCR शुरू हो रहा है…', 'Starting OCR…'));
    try {
      const result = await this.studio.runOcr(source, this.ocrLang(), (pct, stage) => {
        this.ocrProgress.set(pct);
        this.ocrStage.set(stage);
      });
      this.extractedText.set(result.text);
      this.ocrConfidence.set(result.confidence);
      if (result.text.length > 0) {
        await this.generateAiDraft(false);
        this.notify(
          this.lang.t(
            `OCR पूर्ण (${result.words} शब्द, ${result.confidence}% सटीकता) और AI ड्राफ्ट तैयार!`,
            `OCR complete (${result.words} words, ${result.confidence}% confidence) — AI draft ready!`,
          ),
          false,
        );
      } else {
        this.notify(
          this.lang.t(
            'फोटो में स्पष्ट टेक्स्ट नहीं मिला। आप नीचे मुख्य बिंदु लिखकर AI ड्राफ्ट बना सकते हैं।',
            'No clear text detected. Add key notes below and tap Generate AI Draft.',
          ),
          true,
        );
      }
    } catch {
      this.notify(
        this.lang.t(
          'OCR लोड नहीं हो सका। आप टेक्स्ट पेस्ट करके भी तुरंत AI ड्राफ्ट बना सकते हैं।',
          'OCR engine could not run right now. Paste text below to generate an AI draft immediately.',
        ),
        true,
      );
    } finally {
      this.ocrBusy.set(false);
    }
  }

  async loadYoutube(): Promise<void> {
    const url = this.youtubeUrl().trim();
    if (!url || this.youtubeBusy()) return;
    this.youtubeBusy.set(true);
    this.message.set('');
    this.youtubeMeta.set(null);
    try {
      const data = await this.studio.fetchYoutubeTranscript(url, this.language());
      this.youtubeMeta.set(data);
      this.sourceUrl.set(data.watchUrl);
      if (data.hasCaptions && data.transcript) {
        this.extractedText.set(data.transcript);
        await this.generateAiDraft(false);
        this.notify(
          this.lang.t(
            'YouTube ट्रांसक्रिप्ट प्राप्त हुआ और AI ड्राफ्ट तैयार है!',
            'YouTube transcript fetched and AI news draft generated!',
          ),
          false,
        );
      } else {
        this.extractedText.set('');
        this.notify(
          this.lang.t(
            'वीडियो मिला, पर ऑटो-कैप्शन उपलब्ध नहीं हैं। नीचे ट्रांसक्रिप्ट/नोट्स पेस्ट कर AI ड्राफ्ट बनाएं।',
            'Video loaded, but captions are unavailable. Paste transcript notes below to generate an AI draft.',
          ),
          true,
        );
      }
    } catch {
      this.notify(
        this.lang.t(
          'कृपया सही YouTube वीडियो URL दर्ज करें या इंटरनेट जांचें।',
          'Please enter a valid YouTube URL or check your connection.',
        ),
        true,
      );
    } finally {
      this.youtubeBusy.set(false);
    }
  }

  async generateAiDraft(shuffle = false): Promise<void> {
    const raw = this.extractedText().trim();
    const extra = this.extraNotes().trim();
    const yt = this.youtubeMeta();
    if (!raw && !extra && !yt?.title) {
      this.notify(
        this.lang.t(
          'कृपया पहले स्कैन, फोटो, स्क्रीनशॉट, YouTube URL या कुछ नोट्स जोड़ें।',
          'Scan, upload, paste a YouTube URL, or add notes first.',
        ),
        true,
      );
      return;
    }

    if (shuffle) this.shuffleCount.update((c) => c + 1);
    this.drafting.set(true);
    try {
      const sourceLabel =
        this.activeMode() === 'youtube' && yt
          ? `${yt.author} (YouTube: ${yt.watchUrl})`
          : this.activeMode() === 'scan'
            ? this.lang.t('अख़बार OCR स्कैन', 'Newspaper OCR scan')
            : this.activeMode() === 'screenshot'
              ? this.lang.t('मोबाइल स्क्रीनशॉट रिपोर्ट', 'Screenshot submission')
              : undefined;

      const draft = await this.studio.draftFromSource({
        sourceMode: this.activeMode(),
        rawText: raw || extra,
        language: this.language(),
        area: this.area(),
        extraNotes: extra,
        sourceLabel,
        sourceTitle: yt?.title,
        shuffleSeed: this.shuffleCount(),
      });

      this.aiHeadlines.set(draft.headlines);
      this.draftEngine.set(draft.engine);
      if (draft.headlines[0]) this.headline.set(draft.headlines[0]);
      if (!shuffle || !this.content().trim()) {
        this.content.set(draft.body);
      } else if (extra) {
        this.content.set(draft.body);
      }
      if (draft.suggestedCategory) this.category.set(draft.suggestedCategory);
    } finally {
      this.drafting.set(false);
    }
  }

  pickHeadline(option: string): void {
    this.headline.set(option);
  }

  applySuggestedCategory(): void {
    const suggested = this.draftAnalysis().suggestedCategory;
    if (suggested) this.category.set(suggested);
  }

  async onCoverFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.imageBusy()) return;
    await this.prepareAndAttachImage(file);
  }

  private async prepareAndAttachImage(source: File | Blob): Promise<void> {
    this.imageBusy.set(true);
    try {
      const file =
        source instanceof File
          ? source
          : new File([source], 'capture.jpg', { type: source.type || 'image/jpeg' });
      const blob = await prepareImage(file);
      this.revokeObjectUrl();
      this.objectUrl = URL.createObjectURL(blob);
      this.pendingImage = blob;
      this.imageUrl.set(this.objectUrl);
    } catch (error) {
      const reason = error instanceof ImageError ? error.reason : 'decode';
      this.notify(
        reason === 'type'
          ? this.lang.t('केवल JPG, PNG या WebP चुनें।', 'Choose JPG, PNG or WebP.')
          : reason === 'size'
            ? this.lang.t('फोटो 25 MB से कम चुनें।', 'Choose a photo under 25 MB.')
            : this.lang.t('फोटो पढ़ी नहीं जा सकी।', 'That photo could not be read.'),
        true,
      );
    } finally {
      this.imageBusy.set(false);
    }
  }

  removeImage(): void {
    this.revokeObjectUrl();
    this.pendingImage = null;
    this.imagePath = null;
    this.imageUrl.set(null);
  }

  async save(primaryAction: boolean): Promise<void> {
    if (this.busy() || this.locked()) return;
    if (!this.valid()) {
      this.notify(
        this.lang.t(
          'शीर्षक (5–200 अक्षर), पूरा पाठ (50–20,000 अक्षर), श्रेणी और क्षेत्र जाँचें।',
          'Check heading (5–200 chars), body (50–20,000 chars), category and area.',
        ),
        true,
      );
      return;
    }

    this.busy.set(true);
    this.message.set('');
    try {
      if (this.pendingImage) {
        const path =
          this.role() === 'admin'
            ? await this.adminNews.uploadImage(this.pendingImage)
            : await this.reporter.uploadImage(this.pendingImage);
        if (!path) {
          this.notify(
            this.lang.t('फोटो अपलोड नहीं हो सकी। फिर प्रयास करें।', 'Could not upload photo. Try again.'),
            true,
          );
          return;
        }
        this.imagePath = path;
        this.pendingImage = null;
      }

      if (this.role() === 'admin') {
        const res = await this.adminNews.publishStory({
          headline: this.headline().trim(),
          content: this.content().trim(),
          category: this.category(),
          area: this.area().trim(),
          language: this.language(),
          imagePath: this.imagePath,
          sourceUrl: this.sourceUrl().trim() || null,
          isBreaking: this.isBreaking(),
          publish: primaryAction,
        });
        if (!res.ok) {
          this.notify(
            res.reason === 'migration-missing'
              ? this.lang.t(
                  'Supabase में `202612310001_admin_publish_story.sql` माइग्रेशन लागू करें ताकि एडमिन सीधे प्रकाशित कर सके।',
                  'Apply `202612310001_admin_publish_story.sql` in Supabase to enable direct admin publishing.',
                )
              : this.lang.t('खबर प्रकाशित नहीं हो सकी।', 'Story could not be published.'),
            true,
          );
          return;
        }
        this.notify(
          primaryAction
            ? this.lang.t('✓ खबर सीधे प्रकाशित हो गई!', '✓ Story published live!')
            : this.lang.t('✓ ड्राफ्ट सहेजा गया।', '✓ Draft saved.'),
          false,
        );
        if (primaryAction) {
          this.headline.set('');
          this.content.set('');
          this.extractedText.set('');
          this.extraNotes.set('');
          this.aiHeadlines.set([]);
          this.removeImage();
          this.isBreaking.set(false);
        }
        return;
      }

      const res = await this.reporter.saveStory(
        {
          id: this.storyId,
          headline: this.headline().trim(),
          content: this.content().trim(),
          category: this.category(),
          area: this.area().trim(),
          language: this.language(),
          imagePath: this.imagePath,
        },
        primaryAction,
      );
      if (!res.ok) {
        this.notify(this.reporterFailureMessage(res.reason), true);
        return;
      }
      this.storyId = res.id;
      if (primaryAction) {
        await this.router.navigateByUrl('/reporter/stories');
      } else {
        this.notify(this.lang.t('✓ ड्राफ्ट सहेजा गया।', '✓ Draft saved.'), false);
      }
    } finally {
      this.busy.set(false);
    }
  }

  private notify(text: string, isError: boolean): void {
    this.messageIsError.set(isError);
    this.message.set(text);
  }

  private revokeObjectUrl(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
  }

  private reporterFailureMessage(reason: SaveFailure): string {
    switch (reason) {
      case 'invalid':
        return this.lang.t(
          'शीर्षक, पूरा पाठ (कम से कम 50 अक्षर), श्रेणी और क्षेत्र जाँचें।',
          'Check heading, body (min 50 chars), category and area.',
        );
      case 'locked':
        return this.lang.t('यह खबर अब बदली नहीं जा सकती।', 'This story can no longer be edited.');
      case 'limit':
        return this.lang.t('आज की सीमा पूरी हो गई।', 'Daily limit reached.');
      case 'denied':
        return this.lang.t('लिखने की अनुमति नहीं है।', 'Not allowed to write stories.');
      default:
        return this.lang.t('खबर सहेजी नहीं जा सकी।', 'Could not save story.');
    }
  }
}
