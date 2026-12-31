const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const TRANSCRIPT_GURU_ORIGIN = 'https://transcriptguru.io';
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB hard cap
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 60;
const MAX_NORMALIZED_CHARS_PER_RANGE = 24_000;
const PER_USER_WINDOW_MS = 60_000;
const PER_USER_MAX_REQUESTS = 6;

const NON_SPEECH_TAG_RE = /\[(music|संगीत|applause|तालियाँ|laughter|हंसी|gasps?|sighs?|cheering|silence|inaudible|__)\]/giu;
const PROMO_LINE_RE =
  /(subscribe\s+to|like\s+and\s+share|press\s+the\s+bell|don't\s+forget\s+to\s+subscribe|follow\s+us\s+on|चैनल\s+को\s+सब्सक्राइब|बेल\s+आइकन|लाइक\s+और\s+शेयर|कमेंट\s+करके\s+बताएं|आप\s*सभी\s*का\s*(बहुत[- ]*बहुत\s*)?स्वागत|सुप्रभात\s*,?\s*आदाब|आप\s*देख\s*रहे\s*हैं|लेकर\s*हाजिर\s*हूं|खबरों\s*में\s*क्या\s*कुछ\s*है|छोटी[- ]*बड़ी\s*फटाफट\s*खबर|देखिए\s*इस\s*बड़ी\s*खबर\s*के\s*साथ|welcome\s+to\s+our|thanks\s+for\s+watching|you\s+are\s+watching|stay\s+tuned)/iu;
const MOJIBAKE_RE = /(?:à¤|à¥|Ã©|Ã¨|â€™|â€œ|â€)/;
const FLIGHT_GARBAGE_RE = /^\s*\d+:\s*\{\s*"[a-z]"\s*:\s*"\$@/i;

// Conservative runtime state (per process; DB RPC provides cross-instance budget when service key exists)
const cache = new Map(); // key -> { savedAt, payload }
const inFlight = new Map(); // key -> Promise<result>
const userHits = new Map(); // userId -> number[]
let activeRequests = 0;
let localDailyDate = '';
let localDailyCount = 0;

function readConfig(env = process.env) {
  return {
    provider: (env['YOUTUBE_TRANSCRIPT_PROVIDER'] ?? 'transcriptguru').toLowerCase(),
    enabled: (env['YOUTUBE_TRANSCRIPT_ENABLED'] ?? 'true').toLowerCase() !== 'false',
    timeoutMs: clampInt(env['YOUTUBE_TRANSCRIPT_TIMEOUT_MS'], 15_000, 3_000, 30_000),
    dailyLimit: clampInt(env['YOUTUBE_TRANSCRIPT_DAILY_LIMIT'], 20, 1, 100),
    maxConcurrent: clampInt(env['YOUTUBE_TRANSCRIPT_MAX_CONCURRENT'], 2, 1, 10),
    apiKey: (env['YOUTUBE_TRANSCRIPT_API_KEY'] ?? '').trim(),
    supabaseUrl: (env['SUPABASE_URL'] ?? 'https://yfairppdoxbgkpvspbep.supabase.co').replace(/\/+$/, ''),
    supabasePublishableKey: (env['SUPABASE_PUBLISHABLE_KEY'] ?? env['SUPABASE_ANON_KEY'] ?? 'sb_publishable_pGIsBhrV4PkmgnykWlv_1A_CxTJJxz8').trim(),
    supabaseServiceRoleKey: (env['SUPABASE_SERVICE_ROLE_KEY'] ?? '').trim(),
  };
}

function clampInt(raw, fallback, min, max) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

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
  if (parsed.username || parsed.password) return null;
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

export function decodeUtf8JsonBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    return { ok: false, code: 'INVALID_PROVIDER_RESPONSE', message: 'Empty response from transcript provider.' };
  }
  if (bytes.byteLength > MAX_RESPONSE_BYTES) {
    return { ok: false, code: 'INVALID_PROVIDER_RESPONSE', message: 'Provider response exceeded size limit.' };
  }

  let jsonText;
  try {
    jsonText = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return { ok: false, code: 'INVALID_ENCODING', message: 'Transcript response contained invalid UTF-8 bytes.' };
  }

  if (FLIGHT_GARBAGE_RE.test(jsonText) || /^\s*</.test(jsonText)) {
    return { ok: false, code: 'INVALID_PROVIDER_RESPONSE', message: 'Transcript provider returned HTML or non-JSON protocol data.' };
  }

  try {
    return { ok: true, payload: JSON.parse(jsonText) };
  } catch {
    return { ok: false, code: 'INVALID_PROVIDER_RESPONSE', message: 'Transcript provider returned malformed JSON.' };
  }
}

export function detectEncodingCorruption(text) {
  if (!text) return null;
  if (text.includes('\uFFFD')) return 'Replacement character corruption detected in transcript.';
  if (MOJIBAKE_RE.test(text)) return 'Possible mojibake encoding corruption detected in transcript.';
  return null;
}

export function normalizeTextEntities(raw) {
  return String(raw ?? '')
    .normalize('NFC')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const cp = Number.parseInt(code, 16);
      return Number.isFinite(cp) && cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, code) => {
      const cp = Number.parseInt(code, 10);
      return Number.isFinite(cp) && cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripOverlapPrefix(prevTokens, currTokens) {
  const maxOverlap = Math.min(prevTokens.length, currTokens.length, 8);
  for (let size = maxOverlap; size >= 2; size--) {
    let matches = true;
    for (let i = 0; i < size; i++) {
      if (prevTokens[prevTokens.length - size + i].toLowerCase() !== currTokens[i].toLowerCase()) {
        matches = false;
        break;
      }
    }
    if (matches) return currTokens.slice(size);
  }
  return currTokens;
}

/**
 * Validates, sorts, deduplicates adjacent rolling-caption overlaps, and removes
 * unambiguous non-speech markers and promo boilerplate — preserving facts and negation.
 */
export function normalizeTranscriptSegments(rawSegments, options = {}) {
  if (!Array.isArray(rawSegments)) return [];
  const startSec = Number.isFinite(options.startSec) ? Math.max(0, options.startSec) : 0;
  const endSec = Number.isFinite(options.endSec) && options.endSec > startSec ? options.endSec : Number.POSITIVE_INFINITY;

  const valid = [];
  for (const item of rawSegments) {
    if (!item || typeof item !== 'object') continue;
    const seconds = Number(item.seconds);
    const dur = Number.isFinite(Number(item.dur)) && Number(item.dur) >= 0 ? Number(item.dur) : 0;
    if (!Number.isFinite(seconds) || seconds < 0) continue;
    if (seconds < startSec || seconds > endSec) continue;

    let text = normalizeTextEntities(item.text);
    text = text.replace(NON_SPEECH_TAG_RE, ' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (PROMO_LINE_RE.test(text) && text.length < 180) continue;

    valid.push({
      time: typeof item.time === 'string' && item.time.trim() ? item.time.trim() : formatTimestamp(seconds),
      seconds: Math.round(seconds * 100) / 100,
      dur: Math.round(dur * 100) / 100,
      text,
    });
  }

  valid.sort((a, b) => a.seconds - b.seconds);

  const cleaned = [];
  let prevTokens = [];
  let prevRawLower = '';

  for (const seg of valid) {
    const lower = seg.text.toLowerCase();
    if (lower === prevRawLower) continue; // exact consecutive duplicate

    const tokens = seg.text.split(' ').filter(Boolean);
    const dedupedTokens = prevTokens.length > 0 ? stripOverlapPrefix(prevTokens, tokens) : tokens;
    const finalText = dedupedTokens.join(' ').trim();
    if (!finalText) continue;

    cleaned.push({ ...seg, text: finalText });
    prevTokens = tokens;
    prevRawLower = lower;
  }

  return cleaned;
}

export function formatTimestamp(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

const STORY_CUE_RE =
  /(?:^|[\s।.,!?])(अगली\s*खबर|दूसरी\s*खबर|तीसरी\s*खबर|चौथी\s*खबर|एक\s*और\s*खबर|बढ़ते\s*हैं\s*(?:आगे|अगली)|रुख\s*करते\s*हैं|बात\s*करते\s*हैं|वहीं\s*दूसरी\s*ओर|देखिए\s*इस\s*बड़ी\s*खबर|अब\s*खबर|इस\s*बीच|पहली\s*खबर|आखिरी\s*खबर|उधर\s+[क-ह]|next\s+story|moving\s+on|meanwhile|in\s+other\s+news|another\s+update|turning\s+now\s+to|in\s+our\s+top\s+story|finally\s*,)/iu;
const MIN_STORY_SECS = 25;
const MAX_STORY_SECS = 210;
const PAUSE_GAP_SECS = 12; // B-roll pauses can be 3-8s inside the same story; split on big silence >= 12s

function hasSentenceEnd(text) {
  return /[।.?!]\s*$/.test(text);
}

/**
 * Splits a news bulletin transcript along REAL story boundaries (anchor transition
 * cues, major silence gaps >= 12s, and sentence-aware max length caps)
 * instead of blindly cutting at fixed 3-minute intervals.
 */
export function buildTopicRanges(segments, durationSecs = 0) {
  if (!Array.isArray(segments) || segments.length < 2) return [];
  const totalDur = Math.ceil(
    durationSecs > 0 ? durationSecs : (segments[segments.length - 1]?.seconds ?? 0),
  );
  if (totalDur <= 60) return [];

  const groups = [];
  let current = [segments[0]];

  for (let i = 1; i < segments.length; i++) {
    const prev = segments[i - 1];
    const seg = segments[i];
    const groupStart = current[0].seconds;
    const elapsed = seg.seconds - groupStart;
    const prevEnd = prev.seconds + (prev.dur || 0);
    const gap = seg.seconds - prevEnd;

    const cueHit = STORY_CUE_RE.test(seg.text);
    const pauseHit = gap >= PAUSE_GAP_SECS && hasSentenceEnd(prev.text);
    const tooLongHit = elapsed >= MAX_STORY_SECS && hasSentenceEnd(prev.text);

    const shouldSplit =
      (current.length >= 2 && elapsed >= MIN_STORY_SECS && (cueHit || tooLongHit)) ||
      (pauseHit && elapsed >= MIN_STORY_SECS);

    if (shouldSplit) {
      groups.push(current);
      current = [seg];
    } else {
      current.push(seg);
    }
  }
  if (current.length > 0) groups.push(current);

  if (groups.length <= 1) return [];

  return groups.slice(0, 24).map((list, idx) => {
    const start = Math.floor(list[0].seconds);
    const nextStart = groups[idx + 1] ? Math.floor(groups[idx + 1][0].seconds) : totalDur;
    const end = Math.max(start + 1, nextStart);
    const rawPreview = list
      .slice(0, 3)
      .map((s) => s.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const preview =
      rawPreview.length > 76 ? rawPreview.slice(0, 76).replace(/\s+\S*$/, '') + '…' : rawPreview;
    return {
      label: `${formatTimestamp(start)} – ${formatTimestamp(end)}`,
      startSec: start,
      endSec: end,
      preview,
      segmentCount: list.length,
    };
  });
}

function errorResponse(status, code, message, extra = {}) {
  return {
    status,
    body: { error: { code, message }, ...extra },
  };
}

/**
 * Verifies the caller's Supabase access token and checks that the user is an
 * authenticated admin or reporter before any external transcript call.
 */
export async function verifyStaffAuth(authHeader, env = process.env, fetchImpl = fetch) {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { ok: false, code: 'NOT_AUTHORIZED', message: 'Staff sign-in is required to fetch video transcripts.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { ok: false, code: 'NOT_AUTHORIZED', message: 'Missing access token.' };
  }

  const cfg = readConfig(env);
  try {
    const userRes = await fetchImpl(`${cfg.supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: cfg.supabasePublishableKey,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(6_000),
    });
    if (!userRes.ok) {
      return { ok: false, code: 'NOT_AUTHORIZED', message: 'Invalid or expired session.' };
    }
    const user = await userRes.json();
    const userId = typeof user?.id === 'string' ? user.id : null;
    if (!userId) {
      return { ok: false, code: 'NOT_AUTHORIZED', message: 'Could not verify staff account.' };
    }

    // Verify staff role server-side (admin OR reporter) via RPC using the caller's token.
    const roleCheck = await fetchImpl(`${cfg.supabaseUrl}/rest/v1/rpc/get_my_role`, {
      method: 'POST',
      headers: {
        apikey: cfg.supabasePublishableKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(6_000),
    });
    if (roleCheck.ok) {
      const role = await roleCheck.json();
      if (role !== 'admin' && role !== 'reporter') {
        return { ok: false, code: 'NOT_AUTHORIZED', message: 'Only authorized reporters and admins may fetch transcripts.' };
      }
      return { ok: true, userId, role };
    }
    // Fail closed if role verification cannot be confirmed.
    return { ok: false, code: 'NOT_AUTHORIZED', message: 'Could not confirm staff role permissions.' };
  } catch {
    return { ok: false, code: 'PROVIDER_UNAVAILABLE', message: 'Unable to verify session right now.' };
  }
}

async function readBoundedBytes(response, maxBytes) {
  if (!response.body?.getReader) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) throw new Error('SIZE_LIMIT');
    return new Uint8Array(ab);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('SIZE_LIMIT');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function checkPerUserRateLimit(userId, now = Date.now()) {
  if (!userId) return true;
  const recent = (userHits.get(userId) ?? []).filter((t) => now - t < PER_USER_WINDOW_MS);
  if (recent.length >= PER_USER_MAX_REQUESTS) return false;
  recent.push(now);
  userHits.set(userId, recent);
  return true;
}

async function reserveDailyQuota(cfg, fetchImpl) {
  const today = new Date().toISOString().slice(0, 10);
  if (cfg.supabaseServiceRoleKey) {
    try {
      const res = await fetchImpl(`${cfg.supabaseUrl}/rest/v1/rpc/reserve_transcript_quota`, {
        method: 'POST',
        headers: {
          apikey: cfg.supabaseServiceRoleKey,
          Authorization: `Bearer ${cfg.supabaseServiceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_limit: cfg.dailyLimit }),
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.allowed === 'boolean') return data.allowed;
      }
    } catch {
      // Fall back to conservative process-local daily cap.
    }
  }
  if (localDailyDate !== today) {
    localDailyDate = today;
    localDailyCount = 0;
  }
  if (localDailyCount >= cfg.dailyLimit) return false;
  localDailyCount++;
  return true;
}

function setCache(key, payload) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { savedAt: Date.now(), payload });
}

export function clearTranscriptCacheForTests() {
  cache.clear();
  inFlight.clear();
  userHits.clear();
  activeRequests = 0;
  localDailyCount = 0;
  localDailyDate = '';
}

/**
 * Fetches, validates, UTF-8 decodes, and normalizes YouTube captions through
 * the configured free provider adapter (`transcriptguru`).
 * Never leaks raw upstream responses, registration internals, or tokens.
 */
export async function getYouTubeTranscript(rawUrl, preferredLang = 'hi', options = {}) {
  const cfg = readConfig(options.env ?? process.env);
  const fetchImpl = options.fetchImpl ?? fetch;
  const videoId = extractYouTubeVideoId(rawUrl);
  if (!videoId) {
    return errorResponse(400, 'INVALID_URL', 'Please enter a valid YouTube video URL or 11-character video ID.');
  }
  if (!cfg.enabled || cfg.provider !== 'transcriptguru') {
    return errorResponse(
      503,
      'PROVIDER_UNAVAILABLE',
      'Automated YouTube transcript retrieval is currently disabled. Paste authorized transcript text manually.',
    );
  }

  const startSec = Number.isFinite(Number(options.startSec)) ? Math.max(0, Number(options.startSec)) : 0;
  const endSec =
    options.endSec !== undefined && options.endSec !== null && options.endSec !== '' && Number.isFinite(Number(options.endSec))
      ? Number(options.endSec)
      : undefined;
  const cacheKey = `${videoId}:${preferredLang}`;

  if (options.userId && !checkPerUserRateLimit(options.userId)) {
    return errorResponse(429, 'RATE_LIMITED', 'Too many transcript requests. Please wait a minute and try again.');
  }

  const cachedEntry = cache.get(cacheKey);
  if (cachedEntry && Date.now() - cachedEntry.savedAt < CACHE_TTL_MS && !options.skipCache) {
    return formatRangeResponse(cachedEntry.payload, preferredLang, startSec, endSec, true);
  }

  if (activeRequests >= cfg.maxConcurrent) {
    return errorResponse(429, 'RATE_LIMITED', 'Transcript service is busy. Please retry in a few seconds.');
  }

  const existing = inFlight.get(cacheKey);
  if (existing) {
    const shared = await existing;
    return shared.status === 200
      ? formatRangeResponse(shared.rawNormalized, preferredLang, startSec, endSec, true)
      : shared;
  }

  const allowedQuota = await reserveDailyQuota(cfg, fetchImpl);
  if (!allowedQuota) {
    return errorResponse(
      429,
      'RATE_LIMITED',
      'Daily shared transcript budget reached. Paste authorized transcript text or upload a .txt/.srt/.vtt file instead.',
    );
  }

  const promise = (async () => {
    activeRequests++;
    try {
      const upstreamUrl = `${TRANSCRIPT_GURU_ORIGIN}/api/v1/public/transcript/${videoId}?format=json`;
      const headers = { Accept: 'application/json' };
      if (cfg.apiKey) headers['Authorization'] = `Bearer ${cfg.apiKey}`;

      let res;
      try {
        res = await fetchImpl(upstreamUrl, {
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(cfg.timeoutMs),
        });
      } catch (err) {
        const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
        return isTimeout
          ? errorResponse(504, 'TIMEOUT', 'Transcript provider timed out. Please retry or paste notes manually.')
          : errorResponse(502, 'PROVIDER_UNAVAILABLE', 'Could not reach the transcript provider.');
      }

      if (res.status === 429) {
        const retryAfter = res.headers?.get?.('retry-after') ?? null;
        return errorResponse(
          429,
          'RATE_LIMITED',
          'Transcript provider rate limit reached. Please retry later or paste text manually.',
          retryAfter ? { retryAfter } : {},
        );
      }
      if (res.status === 404) {
        return errorResponse(404, 'CAPTIONS_UNAVAILABLE', 'No public captions were found for this video.');
      }
      if (!res.ok) {
        return errorResponse(502, 'PROVIDER_UNAVAILABLE', 'Transcript provider returned an unexpected error.');
      }

      const contentType = (res.headers?.get?.('content-type') ?? '').toLowerCase();
      if (!contentType.includes('json')) {
        return errorResponse(502, 'INVALID_PROVIDER_RESPONSE', 'Transcript provider did not return JSON.');
      }

      let bytes;
      try {
        bytes = await readBoundedBytes(res, MAX_RESPONSE_BYTES);
      } catch (err) {
        return errorResponse(
          502,
          'INVALID_PROVIDER_RESPONSE',
          err?.message === 'SIZE_LIMIT'
            ? 'Transcript response exceeded the 2 MB safety cap.'
            : 'Could not read transcript response stream.',
        );
      }

      const decoded = decodeUtf8JsonBytes(bytes);
      if (!decoded.ok) {
        return errorResponse(502, decoded.code, decoded.message);
      }

      const payload = decoded.payload;
      if (!payload || typeof payload !== 'object' || !Array.isArray(payload.segments)) {
        return errorResponse(502, 'INVALID_PROVIDER_RESPONSE', 'Transcript response did not contain a valid caption list.');
      }

      // Stop cleanly if provider requires ASR, login/registration, or paid processing.
      if (payload.requires_asr === true || payload.requires_registration === true) {
        return errorResponse(
          422,
          'CAPTIONS_UNAVAILABLE',
          'Public captions are unavailable without ASR or registration. Paste authorized notes or import .txt/.srt/.vtt instead.',
        );
      }

      const normalizedSegments = normalizeTranscriptSegments(payload.segments);
      if (normalizedSegments.length === 0) {
        return errorResponse(404, 'CAPTIONS_UNAVAILABLE', 'No usable speech captions were found for this video.');
      }

      const sampleText = normalizedSegments.slice(0, 12).map((s) => s.text).join(' ');
      const corruption = detectEncodingCorruption(sampleText);
      if (corruption) {
        return errorResponse(502, 'INVALID_ENCODING', corruption);
      }

      const detectedLang =
        typeof payload.language === 'string' && payload.language.trim()
          ? payload.language.trim().toLowerCase().slice(0, 10)
          : preferredLang;
      const availableLanguages = Array.isArray(payload.available_languages)
        ? payload.available_languages.filter((l) => typeof l === 'string' && l.trim()).slice(0, 10)
        : [detectedLang];
      const safeThumb =
        typeof payload.thumbnail_url === 'string' && /^https:\/\//i.test(payload.thumbnail_url)
          ? payload.thumbnail_url
          : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      const rawNormalized = {
        videoId,
        watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
        title: typeof payload.title === 'string' ? normalizeTextEntities(payload.title) : `YouTube Video (${videoId})`,
        author: typeof payload.channel_name === 'string' && payload.channel_name.trim() ? normalizeTextEntities(payload.channel_name) : 'YouTube',
        thumbnailUrl: safeThumb,
        durationSecs: Number.isFinite(Number(payload.duration_secs)) ? Number(payload.duration_secs) : 0,
        language: detectedLang,
        requestedLanguage: preferredLang,
        languageFallback: detectedLang !== preferredLang,
        availableLanguages,
        quality: payload.quality_warning === true ? 'needs_review' : 'ok',
        segments: normalizedSegments,
      };

      setCache(cacheKey, rawNormalized);
      return { status: 200, rawNormalized };
    } finally {
      activeRequests = Math.max(0, activeRequests - 1);
      inFlight.delete(cacheKey);
    }
  })();

  inFlight.set(cacheKey, promise);
  const resolved = await promise;
  return resolved.status === 200
    ? formatRangeResponse(resolved.rawNormalized, preferredLang, startSec, endSec, false)
    : resolved;
}

function formatRangeResponse(rawNormalized, preferredLang, startSec, endSec, cached) {
  const hasExplicitEnd = Number.isFinite(endSec) && endSec > startSec;
  const effectiveEnd = hasExplicitEnd ? endSec : Number.POSITIVE_INFINITY;
  // Exclusive upper bound (< effectiveEnd) so boundary segments never leak into adjacent stories!
  const scoped = rawNormalized.segments.filter(
    (s) => s.seconds >= startSec && (hasExplicitEnd ? s.seconds < effectiveEnd : true),
  );
  const joined = scoped.map((s) => s.text).join(' ').trim();
  const partial = joined.length > MAX_NORMALIZED_CHARS_PER_RANGE;
  const transcript = partial ? sliceAtSentenceOrWord(joined, MAX_NORMALIZED_CHARS_PER_RANGE) : joined;
  const words = transcript ? transcript.split(/\s+/).filter(Boolean).length : 0;

  return {
    status: 200,
    body: {
      videoId: rawNormalized.videoId,
      watchUrl: rawNormalized.watchUrl,
      title: rawNormalized.title,
      author: rawNormalized.author,
      thumbnailUrl: rawNormalized.thumbnailUrl,
      durationSecs: rawNormalized.durationSecs,
      language: rawNormalized.language,
      requestedLanguage: preferredLang,
      languageFallback: rawNormalized.language !== preferredLang,
      availableLanguages: rawNormalized.availableLanguages,
      transcript,
      hasCaptions: transcript.length > 0,
      quality: rawNormalized.quality,
      partial,
      range: {
        startSec,
        endSec: Number.isFinite(effectiveEnd) ? effectiveEnd : rawNormalized.durationSecs,
      },
      segments: scoped.slice(0, 180),
      topics: buildTopicRanges(rawNormalized.segments, rawNormalized.durationSecs),
      totalWords: words,
      cached,
    },
  };
}

function sliceAtSentenceOrWord(text, maxChars) {
  const cut = text.slice(0, maxChars);
  const sentenceBreak = Math.max(cut.lastIndexOf('।'), cut.lastIndexOf('.'), cut.lastIndexOf('?'));
  if (sentenceBreak > maxChars * 0.65) return cut.slice(0, sentenceBreak + 1).trim();
  const spaceBreak = cut.lastIndexOf(' ');
  return (spaceBreak > maxChars * 0.7 ? cut.slice(0, spaceBreak) : cut).trim();
}
