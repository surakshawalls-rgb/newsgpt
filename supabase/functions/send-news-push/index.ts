import { createClient } from 'npm:@supabase/supabase-js@2';
import { JWT } from 'npm:google-auth-library@9';

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 10 * 60 * 1000;
const STALE_CLAIM_MS = 15 * 60 * 1000;
// News older than this is no longer worth a notification.
// Long enough for alerts held overnight to go out in the morning.
const MAX_AGE_MS = 10 * 60 * 60 * 1000;
const TYPES = ['feed_update', 'briefing'];
// Breaking alerts wait from 10 pm to 7 am India time unless marked urgent.
const isQuietHour = (date: Date) => {
  const hour = new Date(date.getTime() + 5.5 * 60 * 60 * 1000).getUTCHours();
  return hour >= 22 || hour < 7;
};
// Most notifications per language in one run. Set NEWS_PUSH_PER_RUN to change it.
const DEFAULT_PER_RUN = 20;

const json = (body: unknown, status = 200) => Response.json(body, { status });

Deno.serve(async (request) => {
  const secret = Deno.env.get('NEWS_JOB_SECRET');
  if (!secret || request.headers.get('x-job-secret') !== secret) {
    return json({ error: 'Unauthorized' }, 401);
  }
  if (request.method !== 'POST') return json({ error: 'POST required' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const accountJson = Deno.env.get('FCM_SERVICE_ACCOUNT_JSON');
  if (!supabaseUrl || !serviceRoleKey || !accountJson) {
    return json({ error: 'Notification delivery is not configured' }, 503);
  }

  let credentials: { client_email?: string; private_key?: string; project_id?: string };
  try {
    credentials = JSON.parse(accountJson);
  } catch {
    return json({ error: 'FCM service account configuration is invalid' }, 503);
  }
  if (!credentials.client_email || !credentials.private_key || !credentials.project_id) {
    return json({ error: 'FCM service account configuration is incomplete' }, 503);
  }

  const db = createClient(supabaseUrl, serviceRoleKey);
  try {
    // Admin switch: while notifications are paused, send nothing at all.
    const { data: allowed, error: switchError } = await db.rpc('notifications_enabled');
    if (switchError) throw switchError;
    if (allowed !== true) return json({ paused: true, sent: 0, failed: 0 });

    const now = new Date();
    const staleBefore = new Date(now.getTime() - STALE_CLAIM_MS).toISOString();
    const { error: exhaustedError } = await db
      .from('notification_queue')
      .update({
        status: 'failed',
        claimed_at: null,
        processed_at: now.toISOString(),
        last_error: 'Delivery claim expired after the maximum attempts.',
      })
      .in('type', TYPES)
      .eq('status', 'sending')
      .lt('claimed_at', staleBefore)
      .gte('attempt_count', MAX_ATTEMPTS);
    if (exhaustedError) throw exhaustedError;

    const { error: recoveryError } = await db
      .from('notification_queue')
      .update({
        status: 'scheduled',
        claimed_at: null,
        scheduled_at: now.toISOString(),
        last_error: 'Recovered an expired delivery claim.',
      })
      .in('type', TYPES)
      .eq('status', 'sending')
      .lt('claimed_at', staleBefore)
      .lt('attempt_count', MAX_ATTEMPTS);
    if (recoveryError) throw recoveryError;

    const { error: expiredError } = await db
      .from('notification_queue')
      .update({
        status: 'skipped',
        processed_at: now.toISOString(),
        last_error: 'Too old to notify.',
      })
      .in('type', TYPES)
      .eq('status', 'scheduled')
      .lt('created_at', new Date(now.getTime() - MAX_AGE_MS).toISOString());
    if (expiredError) throw expiredError;

    const perRun = Math.max(1, Number(Deno.env.get('NEWS_PUSH_PER_RUN')) || DEFAULT_PER_RUN);
    const { data: queue, error: queueError } = await db
      .from('notification_queue')
      .select('id,type,article_id,payload,created_at,attempt_count')
      .in('type', TYPES)
      .eq('status', 'scheduled')
      .lte('scheduled_at', now.toISOString())
      .lt('attempt_count', MAX_ATTEMPTS)
      .order('created_at', { ascending: true })
      .limit(1000);
    if (queueError) throw queueError;

    const auth = new JWT({
      email: credentials.client_email,
      key: credentials.private_key,
      scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
    });
    const accessToken = await auth.getAccessToken();
    if (!accessToken.token) throw new Error('Unable to obtain an FCM access token.');

    let sent = 0;
    let failed = 0;
    for (const language of ['hi', 'en'] as const) {
      const candidates = (queue ?? []).filter(
        (row) =>
          row.payload?.['language'] === language &&
          (row.type === 'briefing' ||
            !isQuietHour(now) ||
            String(row.payload?.['urgent']) === 'true'),
      );
      // Every queued story gets its own notification, oldest first.
      for (const row of candidates.slice(0, perRun)) {
        const attemptCount = row.attempt_count + 1;
        const claimedAt = new Date().toISOString();
        const { data: claimed, error: claimError } = await db
          .from('notification_queue')
          .update({ status: 'sending', attempt_count: attemptCount, claimed_at: claimedAt })
          .eq('id', row.id)
          .eq('status', 'scheduled')
          .select('id');
        if (claimError) throw claimError;
        if (!claimed?.length) continue;

        const articleId = String(row.article_id);
        const title = String(row.payload?.['title'] ?? 'NewsGPT').slice(0, 180);
        const briefing = row.type === 'briefing';
        const heading = briefing
          ? String(row.payload?.['heading'])
          : language === 'hi'
            ? 'ब्रेकिंग न्यूज़'
            : 'Breaking news';
        let providerResponse: string;
        try {
          // The app needs these to show the tapped story.
          const { data: article, error: articleError } = await db
            .from('news_articles')
            .select('canonical_url,original_source_url,feed_source,original_published_at')
            .eq('id', row.article_id)
            .single();
          if (articleError) throw articleError;
          const response = await fetch(
            `https://fcm.googleapis.com/v1/projects/${credentials.project_id}/messages:send`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken.token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                message: {
                  topic: `${briefing ? 'brief' : 'news'}_${language}`,
                  notification: { title: heading, body: title },
                  data: {
                    articleId,
                    headline: title,
                    url: String(article.canonical_url ?? article.original_source_url ?? ''),
                    source: String(article.feed_source ?? ''),
                    publishedAt: String(article.original_published_at ?? ''),
                  },
                },
              }),
              signal: AbortSignal.timeout(15000),
            },
          );
          providerResponse = await response.text();
          if (!response.ok) {
            throw new Error(`FCM returned ${response.status}: ${providerResponse.slice(0, 1000)}`);
          }
        } catch (error) {
          const message = String(error).slice(0, 2000);
          const retryable = attemptCount < MAX_ATTEMPTS;
          const retryAt = new Date(Date.now() + RETRY_DELAY_MS).toISOString();
          const { error: updateError } = await db
            .from('notification_queue')
            .update({
              status: retryable ? 'scheduled' : 'failed',
              scheduled_at: retryable ? retryAt : claimedAt,
              claimed_at: null,
              processed_at: retryable ? null : new Date().toISOString(),
              last_error: message,
            })
            .eq('id', row.id)
            .eq('status', 'sending');
          if (updateError) throw updateError;

          const { error: logError } = await db.from('notification_logs').insert({
            queue_id: row.id,
            status: 'failed',
            provider_response: { error: message },
          });
          if (logError) throw logError;
          console.error('News notification delivery failed', message);
          failed++;
          continue;
        }

        const completedAt = new Date().toISOString();
        const { error: updateError } = await db
          .from('notification_queue')
          .update({
            status: 'sent',
            scheduled_at: completedAt,
            claimed_at: null,
            processed_at: completedAt,
            last_error: null,
          })
          .eq('id', row.id)
          .eq('status', 'sending');
        if (updateError) throw updateError;

        const { error: logError } = await db.from('notification_logs').insert({
          queue_id: row.id,
          status: 'sent',
          provider_response: { response: providerResponse.slice(0, 2000) },
        });
        if (logError) throw logError;

        sent++;
      }
    }

    return json({ sent, failed });
  } catch (error) {
    console.error('News notification worker failed', String(error));
    return json({ error: 'Notification processing failed' }, 500);
  }
});