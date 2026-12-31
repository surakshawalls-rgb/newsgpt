const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'si',
  'ref',
  'ref_src',
]);

const STOP_WORDS = new Set(
  (
    'the a an of to in on for and or is are was were with at by from as after over says new news ' +
    'today live update updates india uttar pradesh ' +
    'का की के को में से पर ने और या है हैं था थे लिए बाद साथ भी नहीं एक यह वह हुआ हुई हुए ' +
    'किया गया गई गए कर करने होगा समाचार खबर आज भारत उत्तर प्रदेश लाइव'
  ).split(' '),
);

/**
 * Strips known ad/tracking query parameters while keeping semantic parameters
 * (such as article IDs or YouTube `v` tokens).
 */
export function canonicalizeArticleUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  parsed.hash = '';
  for (const key of [...parsed.searchParams.keys()]) {
    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) {
      parsed.searchParams.delete(key);
    }
  }
  // Normalize trailing slash (keep root '/')
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1);
  }
  parsed.searchParams.sort();
  return parsed.toString();
}

/**
 * SSRF safety guard: permits only public HTTP(S) hostnames, blocking loopback,
 * RFC1918 private networks, cloud metadata endpoints, and internal TLDs.
 */
export function isSafePublicUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }
  // IPv6 loopback / unique local / link-local
  if (host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return false;
  }
  // IPv4 private / loopback / link-local / metadata ranges
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false; // cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a >= 224) return false;
  }
  return true;
}

/**
 * Rejects dangerous XML entity expansion (XXE/billion laughs) and enforces max byte size.
 */
export function isSafeXmlPayload(xml, maxBytes = 2_000_000) {
  if (typeof xml !== 'string') return false;
  if (Buffer.byteLength(xml, 'utf8') > maxBytes) return false;
  if (/<!DOCTYPE\b|<!ENTITY\b/i.test(xml)) return false;
  return true;
}

export function normalizeHeadlineTokens(headline) {
  const title = String(headline ?? '').replace(/\s[-|–—]\s[^-|–—]+$/u, '');
  return new Set(
    title
      .normalize('NFD')
      .replace(/\u093C/g, '')
      .replace(/\u0901/g, '\u0902')
      .replace(/[ङञणनम]\u094D(?=[क-ह])/g, '\u0902')
      .normalize('NFC')
      .toLowerCase()
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .filter((w) => w.length > 1 && !STOP_WORDS.has(w)),
  );
}

/**
 * Deduplicates canonical URLs and groups near-duplicate stories within a 48h window
 * into multi-source clusters without falsely merging unrelated same-day incidents.
 */
export function clusterStories(articles, windowMs = 48 * 60 * 60 * 1000) {
  const seenUrls = new Set();
  const unique = [];
  for (const article of articles) {
    const canonicalUrl = canonicalizeArticleUrl(article.url ?? article.sourceUrl);
    if (!canonicalUrl || seenUrls.has(canonicalUrl)) continue;
    seenUrls.add(canonicalUrl);
    unique.push({ ...article, canonicalUrl });
  }

  const clusters = [];
  for (const article of unique) {
    const time = Date.parse(article.publishedAt ?? article.seendate ?? '') || 0;
    const tokens = normalizeHeadlineTokens(article.headline ?? article.title);

    let matched = null;
    for (const cluster of clusters) {
      if (cluster.language && article.language && cluster.language !== article.language) continue;
      if (time && cluster.latestTime && Math.abs(time - cluster.latestTime) > windowMs) continue;
      const shared = [...tokens].filter((t) => cluster.tokens.has(t)).length;
      const minSize = Math.min(tokens.size, cluster.tokens.size);
      if (shared >= 3 && minSize > 0 && shared / minSize >= 0.45) {
        matched = cluster;
        break;
      }
    }

    if (matched) {
      matched.items.push(article);
      if (article.source || article.domain) matched.sources.add(article.source ?? article.domain);
      if (time > matched.latestTime) matched.latestTime = time;
    } else {
      clusters.push({
        lead: article,
        items: [article],
        tokens,
        sources: new Set([article.source ?? article.domain ?? 'unknown']),
        language: article.language ?? null,
        latestTime: time,
      });
    }
  }

  return clusters.map((c) => ({
    lead: c.lead,
    sourceCount: c.sources.size,
    sources: [...c.sources],
    members: c.items,
  }));
}
