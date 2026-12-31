import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { NewsStudioService } from './news-studio.service';

describe('NewsStudioService', () => {
  it('drafts dynamic headlines and weaves extra user context into the news body', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), NewsStudioService],
    });
    const studio = TestBed.inject(NewsStudioService);

    const first = await studio.draftFromSource({
      sourceMode: 'screenshot',
      rawText: 'Bhadohi district launches solar street light upgrade across 40 wards. Officials confirm installation starts Monday.',
      language: 'en',
      area: 'Bhadohi',
      extraNotes: 'Residents welcomed the project near Gyanpur market.',
      shuffleSeed: 0,
    });

    const shuffled = await studio.draftFromSource({
      sourceMode: 'screenshot',
      rawText: 'Bhadohi district launches solar street light upgrade across 40 wards. Officials confirm installation starts Monday.',
      language: 'en',
      area: 'Bhadohi',
      extraNotes: 'Residents welcomed the project near Gyanpur market.',
      shuffleSeed: 2,
    });

    expect(first.headlines).toHaveLength(3);
    expect(shuffled.headlines[0]).not.toBe(first.headlines[0]);
    expect(first.body).toContain('Residents welcomed the project near Gyanpur market.');
    expect(first.body).toContain('Bhadohi');
  });

  it('drafts Hindi news stories from YouTube transcript metadata with attribution', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), NewsStudioService],
    });
    const studio = TestBed.inject(NewsStudioService);

    const draft = await studio.draftFromSource({
      sourceMode: 'youtube',
      rawText: 'वाराणसी में नई मेट्रो योजना को लेकर बैठक हुई। अधिकारियों ने समयसीमा की जानकारी दी।',
      language: 'hi',
      area: 'वाराणसी',
      sourceTitle: 'वाराणसी मेट्रो परियोजना ताज़ा अपडेट',
      sourceLabel: 'UP News Channel (YouTube)',
    });

    expect(draft.headlines.length).toBe(3);
    expect(draft.body).toContain('UP News Channel');
    expect(draft.body).toContain('वाराणसी');
  });
});
