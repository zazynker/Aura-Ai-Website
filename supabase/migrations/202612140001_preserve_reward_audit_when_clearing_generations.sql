-- Generation history is user-facing and may be purged. Keep creator reward
-- accounting rows intact when their associated generation is removed.
alter table public.template_step_rewards
  add column if not exists source_generation_id uuid;

update public.template_step_rewards
set source_generation_id = generation_id
where source_generation_id is null;

alter table public.template_step_rewards
  drop constraint if exists template_step_rewards_generation_id_fkey;

alter table public.template_step_rewards
  alter column generation_id drop not null;

alter table public.template_step_rewards
  add constraint template_step_rewards_generation_id_fkey
  foreign key (generation_id) references public.generations(id) on delete set null;
