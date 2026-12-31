import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTopicRanges,
  clearTranscriptCacheForTests,
  decodeUtf8JsonBytes,
  detectEncodingCorruption,
  extractYouTubeVideoId,
  getYouTubeTranscript,
  normalizeTranscriptSegments,
} from './youtube-transcript.mjs';

function jsonResponse(obj, status = 200, headers = {}) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  return new Response(bytes, {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

test('extracts valid 11-character YouTube video IDs across formats and rejects unsafe URLs', () => {
  assert.equal(extractYouTubeVideoId('5RrefUH1Z1c'), '5RrefUH1Z1c');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=42'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/live/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('https://user:pass@youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('javascript:alert(1)'), null);
  assert.equal(extractYouTubeVideoId('http://127.0.0.1:8080/internal'), null);
});

test('decodes UTF-8 JSON with BOM and rejects invalid UTF-8, HTML, and Flight garbage', () => {
  const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('{"text":"भदोही न्यूज़"}')]);
  const ok = decodeUtf8JsonBytes(bom);
  assert.equal(ok.ok, true);
  assert.equal(ok.payload.text, 'भदोही न्यूज़');

  const badUtf8 = new Uint8Array([0xff, 0xfe, 0x80]);
  assert.equal(decodeUtf8JsonBytes(badUtf8).code, 'INVALID_ENCODING');

  const html = new TextEncoder().encode('<html><body>Error</body></html>');
  assert.equal(decodeUtf8JsonBytes(html).code, 'INVALID_PROVIDER_RESPONSE');

  const flight = new TextEncoder().encode('0:{"a":"$@1","b":null}');
  assert.equal(decodeUtf8JsonBytes(flight).code, 'INVALID_PROVIDER_RESPONSE');

  assert.match(detectEncodingCorruption('à¤­à¤¦à¥‹à¤¹à¥€') ?? '', /mojibake/i);
  assert.match(detectEncodingCorruption('broken \uFFFD text') ?? '', /replacement/i);
  assert.equal(detectEncodingCorruption('भदोही में स्वास्थ्य शिविर का आयोजन।'), null);
});

test('normalizes rolling caption overlaps, strips annotations/promo, preserves negation and Hindi', () => {
  const segments = normalizeTranscriptSegments([
    { time: '0:00', seconds: 0, dur: 3, text: '[संगीत] भदोही में आज बैठक हुई' },
    { time: '0:02', seconds: 2, dur: 3, text: 'आज बैठक हुई अधिकारियों ने कोई छूट नहीं दी' },
    { time: '0:04', seconds: 4, dur: 3, text: 'आज बैठक हुई अधिकारियों ने कोई छूट नहीं दी' },
    { time: '0:06', seconds: 6, dur: 3, text: 'चैनल को सब्सक्राइब करें और बेल आइकन दबाएं' },
  ]);

  assert.equal(segments.length, 2);
  assert.equal(segments[0].text, 'भदोही में आज बैठक हुई');
  assert.equal(segments[1].text, 'अधिकारियों ने कोई छूट नहीं दी');
});

test('supports Transcript Guru provider adapter, caching, language fallback, and range selection', async () => {
  clearTranscriptCacheForTests();
  let calls = 0;
  const mockFetch = async (url) => {
    calls++;
    assert.match(url, /^https:\/\/transcriptguru\.io\/api\/v1\/public\/transcript\/5RrefUH1Z1c\?format=json$/);
    return jsonResponse({
      video_id: '5RrefUH1Z1c',
      title: 'Local bulletin',
      channel_name: 'DD News',
      thumbnail_url: 'https://img.youtube.com/vi/5RrefUH1Z1c/mqdefault.jpg',
      duration_secs: 3200,
      language: 'hi',
      available_languages: ['hi'],
      requires_asr: false,
      requires_registration: false,
      is_authenticated: false,
      quality_warning: true,
      segments: [
        { time: '0:05', seconds: 5, dur: 4, text: 'भदोही में पहला समाचार।' },
        { time: '42:00', seconds: 2520, dur: 4, text: 'लखनऊ में अंतिम समाचार।' },
      ],
    });
  };

  const first = await getYouTubeTranscript('https://youtu.be/5RrefUH1Z1c', 'en', {
    fetchImpl: mockFetch,
    userId: 'u-1',
    startSec: 2400,
    endSec: 2700,
  });
  assert.equal(first.status, 200);
  assert.equal(first.body.languageFallback, true);
  assert.equal(first.body.quality, 'needs_review');
  assert.equal(first.body.transcript, 'लखनऊ में अंतिम समाचार।');
  assert.equal(first.body.requires_registration, undefined); // never leaks provider internals
  assert.ok(first.body.topics.length >= 2);
  assert.equal(calls, 1);

  const second = await getYouTubeTranscript('5RrefUH1Z1c', 'en', {
    fetchImpl: mockFetch,
    userId: 'u-1',
  });
  assert.equal(second.status, 200);
  assert.equal(second.body.cached, true);
  assert.equal(calls, 1);
});

test('maps 429, ASR-required, and missing captions to stable error codes', async () => {
  clearTranscriptCacheForTests();
  const limited = await getYouTubeTranscript('dQw4w9WgXcQ', 'hi', {
    fetchImpl: async () => new Response('limit', { status: 429, headers: { 'retry-after': '60' } }),
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
  assert.equal(limited.body.retryAfter, '60');

  clearTranscriptCacheForTests();
  const asr = await getYouTubeTranscript('dQw4w9WgXcQ', 'hi', {
    fetchImpl: async () => jsonResponse({ requires_asr: true, segments: [{ seconds: 0, text: 'x' }] }),
  });
  assert.equal(asr.status, 422);
  assert.equal(asr.body.error.code, 'CAPTIONS_UNAVAILABLE');

  clearTranscriptCacheForTests();
  const missing = await getYouTubeTranscript('dQw4w9WgXcQ', 'hi', {
    fetchImpl: async () => new Response('nope', { status: 404 }),
  });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'CAPTIONS_UNAVAILABLE');

  assert.equal(buildTopicRanges([{ seconds: 10, text: 'Short video' }], 120).length, 0);
});

test('splits multi-story bulletins on real anchor transitions instead of fixed 3-min buckets', () => {
  const bulletin = [
    { seconds: 0, dur: 4, text: 'नमस्कार, भदोही की आज की खबरें।' },
    { seconds: 12, dur: 5, text: 'गोपीगंज में कपड़े के गोदाम में आग लग गई।' },
    { seconds: 25, dur: 5, text: 'स्थानीय लोगों ने आग पर काबू पा लिया।' },
    { seconds: 42, dur: 5, text: 'अगली खबर ज्ञानपुर से है जहाँ जन आशीर्वाद रैली के चलते रूट डायवर्जन लागू रहेगा।' },
    { seconds: 60, dur: 5, text: 'भारी वाहनों को अन्य मार्गों से भेजा जाएगा।' },
    { seconds: 90, dur: 5, text: 'वहीं दूसरी ओर भदोही रेलवे स्टेशन पर नया टिकट काउंटर शुरू किया गया।' },
    { seconds: 105, dur: 4, text: 'यात्रियों ने व्यवस्था की सराहना की।' },
  ];

  const topics = buildTopicRanges(bulletin, 130);
  assert.equal(topics.length, 3);
  assert.equal(topics[0].startSec, 0);
  assert.equal(topics[0].endSec, 42);
  assert.equal(topics[1].startSec, 42);
  assert.equal(topics[1].endSec, 90);
  assert.equal(topics[2].startSec, 90);
  assert.match(topics[1].preview, /अगली खबर|ज्ञानपुर/);
  assert.match(topics[2].preview, /रेलवे स्टेशन|दूसरी ओर/);
});
