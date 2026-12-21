import { createClient } from 'npm:@supabase/supabase-js@2';

const topics: Record<string, [string, string]> = {
  'local-news': ['भदोही', 'Bhadohi'],
  'uttar-pradesh': ['उत्तर प्रदेश', 'Uttar Pradesh'],
  national: ['भारत', 'India'],
  international: ['अंतरराष्ट्रीय समाचार', 'international news'],
  politics: ['भारत राजनीति', 'India politics'],
  education: ['भारत शिक्षा', 'India education'],
  jobs: ['भारत भर्ती', 'India recruitment'],
  business: ['भारत व्यापार', 'India business'],
  agriculture: ['भारत कृषि', 'India agriculture'],
  health: ['भारत स्वास्थ्य', 'India health'],
  sports: ['भारत खेल', 'India sports'],
  technology: ['भारत प्रौद्योगिकी', 'India technology'],
  entertainment: ['भारत मनोरंजन', 'India entertainment'],
  'government-schemes': ['भारत सरकारी योजनाएं', 'India government schemes'],
};

const json = (body: unknown, status = 200) => Response.json(body, { status });

function decode(value: string): string {
  return value
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function tag(xml: string, name: string): string {
  return decode(xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i'))?.[1] ?? '');
}

Deno.serve(async (request) => {
  const secret = Deno.env.get('NEWS_JOB_SECRET');
  if (!secret || request.headers.get('x-job-secret') !== secret) {
    return json({ error: 'Unauthorized' }, 401);
  }
  if (request.method !== 'POST') return json({ error: 'POST required' }, 405);

  let input: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return json({ error: 'Invalid JSON body' }, 400);
    }
    input = body as Record<string, unknown>;
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const language =
    input['language'] === 'en'
      ? 'en'
      : input['language'] === 'hi' || input['language'] === undefined
        ? 'hi'
        : null;
  if (!language) return json({ error: 'Invalid language' }, 400);

  const topic = typeof input['topic'] === 'string' ? input['topic'] : 'local-news';
  if (!Object.hasOwn(topics, topic)) return json({ error: 'Invalid topic' }, 400);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: 'News ingestion is not configured' }, 503);
  }
  const db = createClient(supabaseUrl, serviceRoleKey);

  // Admin settings. Any read error leaves today's behaviour: collect.
  const { data: provider } = await db
    .from('news_providers').select('id,enabled').eq('slug', 'google-news-rss').maybeSingle();
  const { data: setting } = await db
    .from('news_topics').select('enabled,interval_minutes,last_hi,last_en').eq('topic', topic).maybeSingle();
  const lastColumn = language === 'hi' ? 'last_hi' : 'last_en';
  const last = setting?.[lastColumn] ? Date.parse(setting[lastColumn]) : 0;
  if (
    provider?.enabled === false ||
    setting?.enabled === false ||
    (setting && Date.now() - last < setting.interval_minutes * 60_000)
  ) {
    return json({ fetched: 0, inserted: 0, topic, language, skipped: true });
  }
  const providerId = provider?.id ?? null;

  try {
    const query = topics[topic][language === 'hi' ? 0 : 1];
    const params = new URLSearchParams({
      q: `${query} when:2d`,
      hl: language,
      gl: 'IN',
      ceid: `IN:${language}`,
    });
    const url = `https://news.google.com/rss/search?${params}`;
    const fetchFeed = () => fetch(url, { signal: AbortSignal.timeout(15000) });
    let response = await fetchFeed();
    if (!response.ok && [429, 500, 502, 503, 504].includes(response.status)) {
      await new Promise((resolve) => setTimeout(resolve, 750));
      response = await fetchFeed();
    }
    if (!response.ok) throw new Error(`Google News RSS returned ${response.status}`);

    const xml = await response.text();
    const rows = [];
    for (const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
      const item = match[1];
      const sourceUrl = tag(item, 'link');
      const headline = tag(item, 'title');
      const publishedAt = Date.parse(tag(item, 'pubDate'));
      if (!/^https:\/\//i.test(sourceUrl) || !headline || !Number.isFinite(publishedAt)) continue;

      const hash = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(`${language}|${sourceUrl}`),
          ),
        ),
      )
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
      const image = item.match(/<media:(?:content|thumbnail)\b[^>]*\burl=["']([^"']+)["']/i)?.[1];

      rows.push({
        slug: `feed-${hash}`,
        headline,
        canonical_url: sourceUrl,
        original_source_url: sourceUrl,
        language,
        feed_topic: topic,
        feed_source: tag(item, 'source') || 'Google News',
        original_published_at: new Date(publishedAt).toISOString(),
        published_at: new Date(publishedAt).toISOString(),
        publication_status: Deno.env.get('NEWS_AUTO_PUBLISH') === 'true' ? 'published' : 'draft',
        verification_status: 'pending',
        content_hash: hash,
        image_url: image && /^https:\/\//i.test(image) ? decode(image) : null,
      });
    }

    const uniqueRows = [...new Map(rows.map((row) => [row.slug, row])).values()];
    let insertedCount = 0;
    if (uniqueRows.length > 0) {
      const { data, error } = await db
        .from('news_articles')
        .upsert(uniqueRows, { onConflict: 'slug', ignoreDuplicates: true })
        .select('id');
      if (error) throw error;
      insertedCount = data?.length ?? 0;
    }

    const { error: logError } = await db.from('news_ingestion_logs').insert({
      provider_id: providerId,
      status: 'success',
      fetched_count: rows.length,
      inserted_count: insertedCount,
    });
    if (logError) throw logError;
    await db.from('news_topics').update({ [lastColumn]: new Date().toISOString() }).eq('topic', topic);

    return json({ fetched: rows.length, inserted: insertedCount, topic, language });
  } catch (error) {
    const message = String(error).slice(0, 2000);
    const { error: logError } = await db
      .from('news_ingestion_logs')
      .insert({ provider_id: providerId, status: 'error', error_message: message });
    if (logError) console.error('Unable to write news ingestion failure log', logError);
    console.error('News ingestion failed', message);
    return json({ error: 'News ingestion failed' }, 502);
  }
});
