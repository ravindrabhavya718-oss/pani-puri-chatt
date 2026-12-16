-- Optional pg_cron job for automatic hourly rolling expiration sweeps.
-- Wrapped safely so local Postgres instances without pg_cron still migrate cleanly
-- (and can rely on on-scan timestamp checks + the `expire-stamps` Edge Function).

do $$
begin
  create extension if not exists pg_cron with schema extensions;

  perform cron.unschedule('expire-pani-puri-stamps')
  where exists (
    select 1 from cron.job where jobname = 'expire-pani-puri-stamps'
  );

  perform cron.schedule(
    'expire-pani-puri-stamps',
    '0 * * * *',
    $cmd$select public.expire_all_stale_stamps();$cmd$
  );
exception
  when others then
    raise notice 'pg_cron not enabled on this Postgres instance (%). On-scan expiration checks and expire-stamps Edge Function remain active.', sqlerrm;
end;
$$;
