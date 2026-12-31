import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import {
  NewsStudioService,
  cleanSourceTitleForHeadline,
  parseSubtitleContent,
} from './news-studio.service';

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

  it('supports breaking and trending draft styles without inventing Bhadohi when area is blank', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), NewsStudioService],
    });
    const studio = TestBed.inject(NewsStudioService);

    const breaking = await studio.draftFromSource({
      sourceMode: 'image',
      draftStyle: 'breaking',
      rawText: 'Lucknow metro opens new station on Monday. Officials shared updated commuter timings for morning trains.',
      language: 'en',
      area: '',
      sourceLabel: 'Official Press Release',
    });

    expect(breaking.body).toContain('Key updates:');
    expect(breaking.body).toContain('Official Press Release');
    expect(breaking.body.toLowerCase()).not.toContain('bhadohi');
    expect(breaking.locations).toContain('लखनऊ');
    expect(breaking.needsLocationConfirmation).toBe(false);

    const noLoc = await studio.draftFromSource({
      sourceMode: 'image',
      rawText: 'Local committee announces free drinking water stalls for commuters this week.',
      language: 'en',
      area: '',
    });
    expect(noLoc.needsLocationConfirmation).toBe(true);
  });

  it('cleans YouTube hashtag/pipe spam from headline titles and parses SRT/VTT subtitles', () => {
    expect(
      cleanSourceTitleForHeadline('BHADOHI जिले की आज की खबरें | #भदोही #NEWS | SATYAM TV'),
    ).toBe('BHADOHI जिले की आज की खबरें');

    const srt = '1\n00:00:01,000 --> 00:00:03,000\nभदोही में स्वास्थ्य शिविर।\n\n2\n00:00:03,100 --> 00:00:05,000\nभदोही में स्वास्थ्य शिविर।\n\n3\n00:00:05,100 --> 00:00:07,000\nनिःशुल्क जांच उपलब्ध।';
    expect(parseSubtitleContent(srt, 'srt')).toBe('भदोही में स्वास्थ्य शिविर। निःशुल्क जांच उपलब्ध।');
  });

  it('picks the actual event sentence over weak background intro and never duplicates the lead in the body', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), NewsStudioService],
    });
    const studio = TestBed.inject(NewsStudioService);

    const draft = await studio.draftFromSource({
      sourceMode: 'youtube',
      rawText:
        'गोपीगंज के गोपुर रेलवे फाटक पर गेटमैन के पद पर तैनात है। परिवार के लोग गोपीगंज में ही रहते हैं। 24 दिसंबर को वह भी बेटे के पास चले गए थे। सुबह 11:00 बजे घर लौटे तो मुख्य चैनल गेट का ताला टूटा देख दंग रह गए। अंदर तीन कमरे, अलमारी और बक्सों के ताले भी टूटे थे। घर का सामान बिखरा पड़ा था।',
      language: 'hi',
      area: 'भदोही',
      sourceLabel: 'Authorized source',
    });

    expect(draft.headlines[0]).toContain('ताला टूटा');
    expect(draft.headlines[0]).not.toContain('गेटमैन के पद पर तैनात है');
    // Lead sentence should appear only once in body, and ONLY coherent burglary details follow.
    const occurrences = draft.body.split('मुख्य चैनल गेट का ताला टूटा').length - 1;
    expect(occurrences).toBe(1);
    expect(draft.body).toContain('अंदर तीन कमरे, अलमारी और बक्सों के ताले भी टूटे थे');
    expect(draft.body).toContain('घर का सामान बिखरा पड़ा था');
    expect(draft.consistency.ok).toBe(true);
  });
});
