import assert from 'node:assert/strict';
import test from 'node:test';
import { extractYouTubeVideoId, getYouTubeTranscript } from './youtube-transcript.mjs';

test('extracts valid 11-character YouTube video IDs across formats', () => {
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=42'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/live/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('rejects invalid or non-YouTube URLs safely', async () => {
  assert.equal(extractYouTubeVideoId('https://evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('javascript:alert(1)'), null);
  assert.equal(extractYouTubeVideoId('http://127.0.0.1:8080/internal'), null);

  const result = await getYouTubeTranscript('https://evil.example/foo', 'hi');
  assert.equal(result.status, 400);
});
