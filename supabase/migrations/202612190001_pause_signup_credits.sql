-- Pauses default new-signup credits without changing any existing user's balance.
-- The separately deployed ensure_user_profile() RPC must also be inspected
-- before claiming that new signups receive zero credits.
begin;

alter table public.users alter column credits set default 0;
alter table public.users alter column max_credits set default 0;

commit;
