-- Only server-side generation handlers may use this table. Creem remains the
-- source of truth for wallet balances; this records per-run settlement state.
begin;

create table if not exists public.creem_generation_debits (
  template_run_id uuid primary key references public.template_runs(id),
  user_id uuid not null references auth.users(id),
  wallet_id text not null check (wallet_id like 'cca_%'),
  credits integer not null check (credits between 1 and 20000),
  debit_id text unique check (debit_id is null or debit_id like 'cct_%'),
  request_id text unique,
  status text not null default 'pending' check (status in ('pending', 'debited', 'submitted', 'completed', 'reversed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists creem_generation_debits_user_idx
  on public.creem_generation_debits(user_id, created_at desc);

alter table public.creem_generation_debits enable row level security;
revoke all on public.creem_generation_debits from public, anon, authenticated;

commit;
