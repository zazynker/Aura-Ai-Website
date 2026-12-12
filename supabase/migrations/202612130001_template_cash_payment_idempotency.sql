-- Server-verified, idempotent credit grant for a paid single-template checkout.
begin;

create table if not exists public.template_cash_payments (
  payment_id text primary key,
  webhook_event_id text not null,
  user_id uuid not null,
  amount_cents integer not null check (amount_cents >= 199),
  credits_granted integer not null check (credits_granted between 1 and 20000),
  created_at timestamptz not null default now()
);

alter table public.template_cash_payments enable row level security;
revoke all on public.template_cash_payments from public, anon, authenticated;

create or replace function public.credit_template_cash_payment(
  p_user_id uuid,
  p_payment_id text,
  p_event_id text,
  p_price_cents integer,
  p_credits integer,
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_balance integer;
  v_existing public.template_cash_payments%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if nullif(trim(p_payment_id), '') is null or nullif(trim(p_event_id), '') is null
    or p_price_cents < 199 or p_credits not between 1 and 20000 then
    raise exception 'Invalid template payment';
  end if;

  insert into public.template_cash_payments
    (payment_id, webhook_event_id, user_id, amount_cents, credits_granted)
  values (p_payment_id, p_event_id, p_user_id, p_price_cents, p_credits)
  on conflict (payment_id) do nothing;

  if not found then
    select * into v_existing from public.template_cash_payments where payment_id = p_payment_id;
    if v_existing.user_id is distinct from p_user_id then
      raise exception 'Payment belongs to another user';
    end if;
    select credits into v_balance from public.users where id = p_user_id;
    return jsonb_build_object('success', true, 'duplicate', true, 'new_balance', v_balance);
  end if;

  update public.users
  set credits = coalesce(credits, 0) + p_credits
  where id = p_user_id and lower(email) = lower(p_email)
  returning credits into v_balance;
  if not found then
    raise exception 'Payment account could not be verified';
  end if;

  insert into public.purchases
    (user_id, user_email, payment_id, product_type, amount_cents, credits_granted, credits_remaining)
  values
    (p_user_id, p_email, p_payment_id, 'template_single_generation', p_price_cents, p_credits, p_credits);

  return jsonb_build_object('success', true, 'duplicate', false, 'new_balance', v_balance);
end;
$function$;

revoke all on function public.credit_template_cash_payment(uuid,text,text,integer,integer,text) from public, anon, authenticated;
grant execute on function public.credit_template_cash_payment(uuid,text,text,integer,integer,text) to service_role;

commit;
