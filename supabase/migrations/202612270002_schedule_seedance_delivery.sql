begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;
create extension if not exists pgcrypto with schema extensions;

create table public.seedance_delivery_tokens (
  token_hash bytea primary key,
  expires_at timestamptz not null
);
alter table public.seedance_delivery_tokens enable row level security;
revoke all on public.seedance_delivery_tokens from public, anon, authenticated;

-- Each request has a short-lived, single-use credential. Vercel verifies it
-- using the Supabase service connection it already has.
create function public.service_claim_seedance_delivery_token(p_token text)
returns boolean language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  delete from public.seedance_delivery_tokens
    where token_hash = extensions.digest(p_token, 'sha256') and expires_at > now();
  return found;
end;
$$;

revoke all on function public.service_claim_seedance_delivery_token(text)
  from public, anon, authenticated;
grant execute on function public.service_claim_seedance_delivery_token(text) to service_role;

select cron.schedule('dogmilk-seedance-delivery', '*/2 * * * *', $job$
  do $dispatch$
  declare
    v_token text;
  begin
    delete from public.seedance_delivery_tokens where expires_at <= now();
    if not exists (
      select 1 from public.creem_generation_debits
      where delivery_completed_at is null and request_id is not null
        and status in ('submitted', 'completed')
        and (delivery_retry_at is null or delivery_retry_at <= now())
    ) then
      return;
    end if;

    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    insert into public.seedance_delivery_tokens values (
      extensions.digest(v_token, 'sha256'), now() + interval '2 minutes'
    );
    perform net.http_get(
      url := 'https://www.dogmilkai.com/api/finalize-workflow-video',
      headers := jsonb_build_object('Authorization', 'Bearer delivery_' || v_token),
      timeout_milliseconds := 300000
    );
  end;
  $dispatch$;
$job$);

commit;
notify pgrst, 'reload schema';
