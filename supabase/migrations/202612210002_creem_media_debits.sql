begin;
create table if not exists public.creem_media_debits (
  request_id text primary key,
  user_id uuid not null references auth.users(id),
  wallet_id text not null,
  moderation_id text not null,
  debit_id text,
  provider_request_id text unique,
  credits integer not null check (credits > 0),
  status text not null check (status in ('pending', 'debited', 'completed', 'reversed')),
  created_at timestamptz not null default now()
);
create index if not exists creem_media_debits_user_idx on public.creem_media_debits(user_id, created_at desc);
alter table public.creem_media_debits enable row level security;
revoke all on public.creem_media_debits from public, anon, authenticated;
commit;
