import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LanguageService } from '../../core/services/language.service';
import { ReporterService } from '../../core/services/reporter.service';
import {
  SaveFailure,
  STORY_LIMITS,
  STORY_TOPIC_KEYS,
  isEditable,
  topicLabel,
} from '../../core/models/story.models';
import { ImageError, prepareImage } from '../../core/utils/image-processor';

/**
 * Write, preview, save as draft or send for review. The same page edits an existing draft
 * or rejected story (/reporter/publish/:id). Story text is only ever shown as plain text.
 */
@Component({
  selector: 'app-reporter-publish',
  imports: [FormsModule, RouterLink],
  templateUrl: './reporter-publish.component.html',
  styleUrl: './reporter-publish.component.scss',
})
export class ReporterPublishComponent implements OnInit, OnDestroy {
  private readonly reporter = inject(ReporterService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly lang = inject(LanguageService);

  readonly limits = STORY_LIMITS;
  readonly topics = STORY_TOPIC_KEYS;
  readonly topicLabel = topicLabel;

  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly imageBusy = signal(false);
  readonly previewing = signal(false);
  readonly locked = signal(false);
  readonly areaFixed = signal(false);
  readonly message = signal('');
  readonly messageIsError = signal(true);
  readonly rejectionReason = signal('');
  readonly imageUrl = signal<string | null>(null);

  readonly headline = signal('');
  readonly content = signal('');
  readonly category = signal('local-news');
  readonly area = signal('');
  readonly language = signal<'hi' | 'en'>('hi');

  readonly valid = computed(() => {
    const headline = this.headline().trim().length;
    const content = this.content().trim().length;
    const area = this.area().trim().length;
    return (
      headline >= STORY_LIMITS.headlineMin &&
      headline <= STORY_LIMITS.headlineMax &&
      content >= STORY_LIMITS.contentMin &&
      content <= STORY_LIMITS.contentMax &&
      area > 0 &&
      area <= STORY_LIMITS.areaMax
    );
  });

  private storyId: string | null = null;

  /** Page heading: a new story or an edit of an existing one. */
  heading(): string {
    return this.storyId
      ? this.lang.t('खबर संपादित करें', 'Edit story')
      : this.lang.t('खबर प्रकाशित करें', 'Publish news');
  }

  private imagePath: string | null = null;
  private pendingImage: Blob | null = null;
  private objectUrl: string | null = null;

  async ngOnInit(): Promise<void> {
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
        this.fail(this.lang.t('यह खबर नहीं मिली।', 'This story was not found.'));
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
          this.fail(this.lang.t('यह खबर अब बदली नहीं जा सकती।', 'This story can no longer be edited.'));
        }
      }
    }
    this.loading.set(false);
  }

  ngOnDestroy(): void {
    this.revokeObjectUrl();
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.imageBusy()) return;

    this.imageBusy.set(true);
    this.message.set('');
    try {
      const blob = await prepareImage(file);
      this.revokeObjectUrl();
      this.objectUrl = URL.createObjectURL(blob);
      this.pendingImage = blob;
      this.imageUrl.set(this.objectUrl);
    } catch (error) {
      const reason = error instanceof ImageError ? error.reason : 'decode';
      this.fail(this.imageMessage(reason));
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

  async save(submit: boolean): Promise<void> {
    if (this.busy() || this.locked()) return;
    if (!this.valid()) {
      return this.fail(this.failureMessage('invalid'));
    }

    this.busy.set(true);
    this.message.set('');
    try {
      if (this.pendingImage) {
        const path = await this.reporter.uploadImage(this.pendingImage);
        if (!path) {
          return this.fail(this.lang.t('फोटो अपलोड नहीं हो सकी। फिर प्रयास करें।', 'The photo could not be uploaded. Try again.'));
        }
        this.imagePath = path;
        this.pendingImage = null;
      }

      const result = await this.reporter.saveStory(
        {
          id: this.storyId,
          headline: this.headline().trim(),
          content: this.content().trim(),
          category: this.category(),
          area: this.area().trim(),
          language: this.language(),
          imagePath: this.imagePath,
        },
        submit,
      );

      if (!result.ok) return this.fail(this.failureMessage(result.reason));

      this.storyId = result.id;
      if (submit) {
        await this.router.navigateByUrl('/reporter/stories');
      } else {
        this.messageIsError.set(false);
        this.message.set(this.lang.t('ड्राफ्ट सहेजा गया।', 'Draft saved.'));
      }
    } catch {
      this.fail(this.failureMessage('failed'));
    } finally {
      this.busy.set(false);
    }
  }

  private fail(text: string): void {
    this.messageIsError.set(true);
    this.message.set(text);
  }

  private revokeObjectUrl(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
  }

  private imageMessage(reason: string): string {
    switch (reason) {
      case 'type':
        return this.lang.t('केवल JPG, PNG या WebP फोटो चुनें।', 'Choose a JPG, PNG or WebP photo.');
      case 'size':
        return this.lang.t('फोटो बहुत बड़ी है (25 MB से कम चुनें)।', 'That photo is too large (choose one under 25 MB).');
      case 'compress':
        return this.lang.t('फोटो को छोटा नहीं किया जा सका। दूसरी फोटो चुनें।', 'The photo could not be made small enough. Choose another.');
      default:
        return this.lang.t('यह फोटो पढ़ी नहीं जा सकी।', 'That photo could not be read.');
    }
  }

  private failureMessage(reason: SaveFailure): string {
    switch (reason) {
      case 'invalid':
        return this.lang.t(
          'शीर्षक (5–200 अक्षर), पूरा पाठ (50–20,000 अक्षर), श्रेणी और क्षेत्र जाँचें।',
          'Check the heading (5–200 characters), full text (50–20,000 characters), category and area.',
        );
      case 'locked':
        return this.lang.t('यह खबर अब बदली नहीं जा सकती।', 'This story can no longer be edited.');
      case 'limit':
        return this.lang.t('आज की सीमा पूरी हो गई। कल फिर कोशिश करें।', 'You have reached today’s limit. Try again tomorrow.');
      case 'trial':
        return this.lang.t(
          'ट्रायल अवधि में एक समय पर 3 खबरें ही समीक्षा में रह सकती हैं। किसी एक का फ़ैसला होने तक इसे ड्राफ़्ट में सहेजें। 5 खबरें स्वीकृत होने पर यह सीमा हट जाती है।',
          'During your trial you can have only 3 stories in review at a time. Save this as a draft until one is decided. The limit lifts after 5 approved stories.',
        );
      case 'denied':
        return this.lang.t('आपके खाते को लिखने की अनुमति नहीं है।', 'Your account is not allowed to write stories.');
      default:
        return this.lang.t('खबर सहेजी नहीं जा सकी। थोड़ी देर बाद फिर प्रयास करें।', 'The story could not be saved. Try again shortly.');
    }
  }
}
