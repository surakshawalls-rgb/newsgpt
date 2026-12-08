-- Run after creating Vault secrets news_job_secret and news_project_url in Dashboard.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('newsgpt-ingest','*/5 * * * *',$job$
select net.http_post(url := (select decrypted_secret from vault.decrypted_secrets where name='news_project_url')||'/functions/v1/fetch-gdelt', headers := jsonb_build_object('Content-Type','application/json','x-job-secret',(select decrypted_secret from vault.decrypted_secrets where name='news_job_secret')), body := jsonb_build_object('language',lang,'topic',(array['local-news','uttar-pradesh','national','politics','education','jobs','business','agriculture','health','sports'])[1+(floor(extract(epoch from now())/300)::bigint%10)::int])) from (values ('hi'),('en')) as l(lang);
$job$);
select cron.schedule('newsgpt-push','*/10 * * * *',$job$
select net.http_post(url := (select decrypted_secret from vault.decrypted_secrets where name='news_project_url')||'/functions/v1/send-news-push', headers := jsonb_build_object('Content-Type','application/json','x-job-secret',(select decrypted_secret from vault.decrypted_secrets where name='news_job_secret')), body := '{}'::jsonb);
$job$);
