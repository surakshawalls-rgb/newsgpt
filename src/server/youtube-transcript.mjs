const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const FETCH_TIMEOUT_MS = 8_000;

export function extractYouTubeVideoId(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (VIDEO_ID_RE.test(trimmed)) return trimmed;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    return VIDEO_ID_RE.test(id) ? id : null;
  }

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = parsed.searchParams.get('v') ?? '';
    if (VIDEO_ID_RE.test(v)) return v;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
      return VIDEO_ID_RE.test(parts[1]) ? parts[1] : null;
    }
  }

  return null;
}

export async function getYouTubeTranscript(rawUrl, preferredLang = 'hi') {
  const videoId = extractYouTubeVideoId(rawUrl);
  if (!videoId) {
    return { status: 400, body: { error: 'Please enter a valid YouTube video URL.' } };
  }

  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const fallbackThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  let title = '';
  let author = 'YouTube';
  let thumbnailUrl = fallbackThumb;

  // 1. Metadata via official oEmbed
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
    const metaRes = await fetch(oembedUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (metaRes.ok) {
      const meta = await metaRes.json();
      if (typeof meta?.title === 'string') title = meta.title.trim();
      if (typeof meta?.author_name === 'string') author = meta.author_name.trim();
      if (typeof meta?.thumbnail_url === 'string' && /^https:\/\//i.test(meta.thumbnail_url)) {
        thumbnailUrl = meta.thumbnail_url;
      }
    }
  } catch {
    // Continue to caption extraction even if oEmbed times out.
  }

  // 2. Attempt caption track extraction from public watch page
  let transcript = '';
  let captionLanguage = preferredLang;
  let hasCaptions = false;

  try {
    const pageRes = await fetch(watchUrl, {
      headers: {
        'Accept-Language': preferredLang === 'hi' ? 'hi,en;q=0.8' : 'en,hi;q=0.8',
        'User-Agent': 'Mozilla/5.0 (compatible; NewsGPTBot/1.0)',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (pageRes.ok) {
      const html = await pageRes.text();
      if (!title) {
        const titleMatch = html.match(/<meta\s+name=["']title["']\s+content=["']([^"']+)["']/i);
        if (titleMatch?.[1]) title = decodeEntities(titleMatch[1]);
      }

      const tracks = extractCaptionTracks(html);
      const selected = selectTrack(tracks, preferredLang);
      if (selected?.baseUrl && isAllowedCaptionUrl(selected.baseUrl)) {
        captionLanguage = selected.languageCode || preferredLang;
        const capRes = await fetch(selected.baseUrl, {
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (capRes.ok) {
          const xml = await capRes.text();
          transcript = parseCaptionXml(xml);
          hasCaptions = transcript.length > 0;
        }
      }
    }
  } catch {
    // Gracefully return metadata without crashing when captions are blocked/unavailable.
  }

  return {
    status: 200,
    body: {
      videoId,
      watchUrl,
      title: title || `YouTube Video (${videoId})`,
      author,
      thumbnailUrl,
      language: captionLanguage,
      transcript,
      hasCaptions,
    },
  };
}

function extractCaptionTracks(html) {
  const match = html.match(/"captionTracks":\s*(\[[\s\S]*?\])/);
  if (!match?.[1]) return [];
  try {
    const parsed = JSON.parse(match[1]);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function selectTrack(tracks, preferredLang) {
  if (!Array.isArray(tracks) || tracks.length === 0) return null;
  const pref = tracks.find(
    (t) => typeof t?.languageCode === 'string' && t.languageCode.toLowerCase().startsWith(preferredLang),
  );
  if (pref) return pref;
  const en = tracks.find(
    (t) => typeof t?.languageCode === 'string' && t.languageCode.toLowerCase().startsWith('en'),
  );
  return en ?? tracks[0];
}

function isAllowedCaptionUrl(value) {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname.endsWith('.youtube.com') || parsed.hostname === 'youtube.com')
    );
  } catch {
    return false;
  }
}

function parseCaptionXml(xml) {
  const chunks = [...xml.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)].map((m) =>
    decodeEntities(m[1]).replace(/\s+/g, ' ').trim(),
  );
  return chunks.filter(Boolean).join(' ').slice(0, 12_000);
}

function decodeEntities(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
