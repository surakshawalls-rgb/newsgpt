-- Run only after FCM, device subscriptions and editorial approval are configured.
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare existing_job bigint;
begin
 for existing_job in
  select jobid from cron.job where jobname = 'newsgpt-push'
 loop
  perform cron.unschedule(existing_job);
 end loop;
end $$;

select cron.schedule('newsgpt-push','*/10 * * * *',$job$
select net.http_post(url := (select decrypted_secret from vault.decrypted_secrets where name='news_project_url')||'/functions/v1/send-news-push', headers := jsonb_build_object('Content-Type','application/json','x-job-secret',(select decrypted_secret from vault.decrypted_secrets where name='news_job_secret')), body := '{}'::jsonb);
$job$);
