import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { NewsArticle } from '../models/news.models';
import { TemplateRegistryService } from './template-registry.service';

describe('TemplateRegistryService', () => {
  it('resolves adaptive card templates from article signals', () => {
    TestBed.configureTestingModule({ providers: [TemplateRegistryService] });
    const registry = TestBed.inject(TemplateRegistryService);

    const base: NewsArticle = {
      id: 't1',
      headline: 'Standard update',
      summary: '',
      category: 'राष्ट्रीय',
      location: '',
      source: 'Wire',
      sourceUrl: 'https://example.com/t1',
      publishedAt: '2026-12-30T10:00:00Z',
      language: 'hi',
    };

    expect(registry.resolveCardTemplate({ ...base, breaking: true })).toBe('breaking-alert');
    expect(registry.resolveCardTemplate({ ...base, category: 'सरकारी योजनाएं' })).toBe('scheme-explainer');
    expect(registry.resolveCardTemplate({ ...base, imageUrl: 'https://example.com/img.jpg' })).toBe('photo-feature');
    expect(registry.resolveCardTemplate(base)).toBe('briefing-note');
  });

  it('switches active feed layout template and exposes reporter templates', () => {
    TestBed.configureTestingModule({ providers: [TemplateRegistryService] });
    const registry = TestBed.inject(TemplateRegistryService);

    registry.setLayout('magazine');
    expect(registry.activeLayout()).toBe('magazine');
    expect(registry.reporterTemplates().length).toBeGreaterThanOrEqual(5);
  });
});
