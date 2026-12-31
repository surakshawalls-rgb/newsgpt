import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canonicalizeArticleUrl,
  clusterStories,
  isSafePublicUrl,
  isSafeXmlPayload,
} from './feed-safety.mjs';

test('canonicalizeArticleUrl strips tracking params and keeps meaningful params', () => {
  const clean = canonicalizeArticleUrl(
    'https://example.com/news/story/?utm_source=x&utm_medium=social&id=42&fbclid=abc#top',
  );
  assert.equal(clean, 'https://example.com/news/story?id=42');
});

test('isSafePublicUrl blocks loopback, RFC1918 private IPs, and cloud metadata', () => {
  assert.equal(isSafePublicUrl('https://news.example.com/rss.xml'), true);
  assert.equal(isSafePublicUrl('http://127.0.0.1:8080/admin'), false);
  assert.equal(isSafePublicUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafePublicUrl('http://192.168.1.10/feed'), false);
  assert.equal(isSafePublicUrl('http://10.0.0.5/internal'), false);
  assert.equal(isSafePublicUrl('http://localhost/rss'), false);
  assert.equal(isSafePublicUrl('file:///etc/passwd'), false);
});

test('isSafeXmlPayload rejects DTD and ENTITY expansion attacks', () => {
  assert.equal(isSafeXmlPayload('<rss><channel><title>OK</title></channel></rss>'), true);
  assert.equal(isSafeXmlPayload('<!DOCTYPE foo [<!ENTITY xxe "boom">]><rss/>'), false);
});

test('clusterStories dedupes tracker URLs, clusters same event, and keeps distinct events separate', () => {
  const clusters = clusterStories([
    {
      headline: 'Bhadohi carpet weavers export growth reaches record high - Amar Ujala',
      url: 'https://a.example.com/1?utm_source=a',
      source: 'Amar Ujala',
      language: 'en',
      publishedAt: '2026-12-30T08:00:00Z',
    },
    {
      headline: 'Bhadohi carpet weavers export growth reaches record high',
      url: 'https://a.example.com/1?utm_source=b',
      source: 'Amar Ujala',
      language: 'en',
      publishedAt: '2026-12-30T08:05:00Z',
    },
    {
      headline: 'Bhadohi carpet weavers celebrate record export growth - Dainik Jagran',
      url: 'https://b.example.com/2',
      source: 'Dainik Jagran',
      language: 'en',
      publishedAt: '2026-12-30T09:00:00Z',
    },
    {
      headline: 'Bhadohi traffic diversion announced near railway crossing',
      url: 'https://c.example.com/3',
      source: 'Hindustan',
      language: 'en',
      publishedAt: '2026-12-30T10:00:00Z',
    },
  ]);

  assert.equal(clusters.length, 2);
  assert.equal(clusters[0].sourceCount, 2);
  assert.equal(clusters[1].sourceCount, 1);
});
