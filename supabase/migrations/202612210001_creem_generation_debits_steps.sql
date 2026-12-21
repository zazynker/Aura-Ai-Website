-- A workflow can generate more than once within the same template run.
begin;
alter table public.creem_generation_debits
  add column if not exists template_step_id text;
update public.creem_generation_debits
  set template_step_id = 'legacy'
  where template_step_id is null;
alter table public.creem_generation_debits
  alter column template_step_id set not null;
alter table public.creem_generation_debits
  drop constraint if exists creem_generation_debits_pkey;
alter table public.creem_generation_debits
  add primary key (template_run_id, template_step_id);
commit;
