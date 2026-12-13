-- Each published template version and cash price has its own Dodo fixed-price product.
-- Product creation is performed by the checkout function on first purchase.
begin;

create table if not exists public.template_cash_products (
  template_id uuid not null references public.templates(id),
  version_id uuid not null references public.template_versions(id),
  price_cents integer not null check (price_cents between 199 and 100000),
  mode text not null check (mode in ('live', 'test')),
  dodo_product_id text not null unique,
  created_at timestamptz not null default now(),
  primary key (version_id, price_cents, mode)
);

create index if not exists template_cash_products_template_idx
  on public.template_cash_products(template_id);

alter table public.template_cash_products enable row level security;
revoke all on public.template_cash_products from public, anon, authenticated;

-- The client can wait for its exact paid order, not infer payment success from
-- the account's credit balance (which might include unrelated purchases).
create or replace function public.has_my_template_cash_payment(p_payment_id text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select auth.uid() is not null and exists (
    select 1 from public.template_cash_payments
    where payment_id = p_payment_id and user_id = auth.uid()
  );
$function$;

revoke all on function public.has_my_template_cash_payment(text) from public, anon;
grant execute on function public.has_my_template_cash_payment(text) to authenticated;

commit;
