begin;

alter function public.complete_template_run_step(uuid, text, uuid)
  rename to complete_template_run_step_legacy;
revoke all on function public.complete_template_run_step_legacy(uuid, text, uuid)
  from public, anon, authenticated;

create function public.complete_template_run_step(
  p_run_id uuid,
  p_step_id text,
  p_generation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_user_id uuid := auth.uid();
  v_generation public.generations%rowtype;
  v_step public.template_run_steps%rowtype;
  v_run public.template_runs%rowtype;
  v_debit public.creem_generation_debits%rowtype;
  v_video_url text;
  v_next integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select * into v_generation from public.generations
  where id = p_generation_id and user_id = v_user_id;

  if v_generation.capability is distinct from 'video.seedance_reference' then
    perform public.complete_template_run_step_legacy(p_run_id, p_step_id, p_generation_id);
    return jsonb_build_object('status', 'completed');
  end if;

  select * into v_run from public.template_runs
  where id = p_run_id and user_id = v_user_id for update;
  if not found then raise exception 'Workflow run not found'; end if;

  select * into v_step from public.template_run_steps
  where run_id = p_run_id and step_id = p_step_id for update;
  if not found then raise exception 'Workflow step not found'; end if;

  select * into v_debit from public.creem_generation_debits
  where request_id = v_generation.request_id and user_id = v_user_id;
  if not found then
    perform public.complete_template_run_step_legacy(p_run_id, p_step_id, p_generation_id);
    return jsonb_build_object('status', 'completed');
  end if;

  select video_url into v_video_url from public.seedance_reference_jobs
  where request_id = v_debit.request_id and user_id = v_user_id and template_run_id = p_run_id;

  if v_debit.template_run_id is distinct from p_run_id
     or v_debit.template_step_id is distinct from p_step_id
     or v_debit.debit_id is null
     or v_debit.status <> 'completed'
     or v_generation.template_run_id is distinct from p_run_id
     or v_generation.template_id is distinct from v_run.template_id
     or v_video_url is null
     or v_generation.video_url is distinct from v_video_url then
    raise exception 'Completed Creem settlement or archived video does not match this workflow step';
  end if;

  if v_step.status = 'completed' then
    if v_step.generation_id is distinct from p_generation_id then
      raise exception 'Workflow step already completed with a different generation';
    end if;
    return jsonb_build_object('status', 'completed', 'alreadyCompleted', true);
  end if;
  if v_run.status <> 'started' or v_step.status not in ('active', 'failed') then
    raise exception 'Workflow step is no longer active';
  end if;

  update public.template_run_steps
  set status = 'completed', execution_mode = 'generated', generation_id = p_generation_id,
      result_url = v_video_url, credits_used = v_debit.credits, error_code = null,
      completed_at = now(), updated_at = now()
  where run_id = p_run_id and step_id = p_step_id;

  select coalesce(min(step_order) filter (where step_order > v_step.step_order), min(step_order))
  into v_next from public.template_run_steps
  where run_id = p_run_id and status in ('pending', 'active', 'failed');

  if v_next is not null then
    update public.template_run_steps
    set status = 'active', error_code = null, started_at = coalesce(started_at, now()),
        completed_at = null, updated_at = now()
    where run_id = p_run_id and step_order = v_next;
  end if;

  update public.template_runs
  set current_step = coalesce(v_next, v_step.step_order),
      total_credits_used = (select coalesce(sum(credits_used), 0) from public.template_run_steps where run_id = p_run_id),
      status = case when v_next is null then 'completed' else status end,
      completed_at = case when v_next is null then coalesce(completed_at, now()) else completed_at end,
      updated_at = now()
  where id = p_run_id;

  if v_next is null then
    update public.templates set use_count = coalesce(use_count, 0) + 1
    where id = v_run.template_id and creator_id is distinct from v_user_id;
  end if;
  return jsonb_build_object('runId', p_run_id, 'stepId', p_step_id, 'status', 'completed', 'nextStep', v_next);
end;
$function$;

revoke all on function public.complete_template_run_step(uuid, text, uuid) from public, anon;
grant execute on function public.complete_template_run_step(uuid, text, uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
