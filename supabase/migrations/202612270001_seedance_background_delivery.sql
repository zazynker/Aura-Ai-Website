begin;

alter table public.creem_generation_debits
  add column delivery_completed_at timestamptz,
  add column delivery_retry_at timestamptz,
  add column delivery_result_choices jsonb,
  add column delivery_error text;

alter table public.template_runs add column assembly_lease_until timestamptz;

update public.creem_generation_debits d
set delivery_completed_at = g.created_at
from public.generations g
where g.template_run_id = d.template_run_id and g.user_id = d.user_id
  and g.request_id = 'final-video:' || d.template_run_id::text
  and g.video_url is not null and d.status = 'completed';

create index creem_seedance_pending_delivery_idx
  on public.creem_generation_debits (delivery_retry_at, created_at)
  where delivery_completed_at is null and request_id is not null
    and status in ('submitted', 'completed');

create function public.service_attach_seedance_result(p_request_id text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  debit public.creem_generation_debits%rowtype;
  job public.seedance_reference_jobs%rowtype;
  run public.template_runs%rowtype;
  generation_id uuid;
begin
  select * into strict debit from public.creem_generation_debits
    where request_id = p_request_id and status = 'completed' and debit_id is not null;
  select * into strict job from public.seedance_reference_jobs
    where request_id = p_request_id and template_run_id = debit.template_run_id
      and user_id = debit.user_id and video_url is not null;
  select * into strict run from public.template_runs
    where id = debit.template_run_id and user_id = debit.user_id for update;

  if run.status not in ('started', 'completed') then
    raise exception 'Seedance run cannot be completed in status %', run.status;
  end if;

  if not exists (
    select 1 from public.template_run_steps
    where run_id = run.id and step_id = debit.template_step_id
  ) then
    raise exception 'Seedance run step not found';
  end if;

  select s.generation_id into generation_id from public.template_run_steps s
    where s.run_id = run.id and s.step_id = debit.template_step_id and s.status = 'completed';
  if generation_id is not null then return; end if;

  select g.id into generation_id from public.generations g
    where g.user_id = debit.user_id and g.template_run_id = run.id
      and g.request_id = p_request_id and g.video_url = job.video_url
    order by g.created_at limit 1;
  if generation_id is null then
    insert into public.generations (
      user_id, template_id, template_name, template_run_id, request_id, image_url, video_url,
      media_type, video_mode, capability, credits_used, prompt, input_assets, generation_parameters
    ) values (
      debit.user_id, run.template_id,
      (select coalesce(display_name, name) from public.templates where id = run.template_id),
      run.id, p_request_id, job.video_url, job.video_url,
      'video', 'seedance_reference', 'video.seedance_reference', debit.credits, '',
      '[]'::jsonb, '{}'::jsonb
    ) returning id into generation_id;
  end if;

  perform set_config('request.jwt.claim.sub', debit.user_id::text, true);
  perform public.complete_template_run_step(run.id, debit.template_step_id, generation_id);
end;
$$;

revoke all on function public.service_attach_seedance_result(text) from public, anon, authenticated;
grant execute on function public.service_attach_seedance_result(text) to service_role;

commit;
notify pgrst, 'reload schema';
