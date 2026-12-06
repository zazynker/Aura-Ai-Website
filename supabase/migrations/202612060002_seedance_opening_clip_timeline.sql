-- Version 2: a fixed, reusable opening clip followed by the newly generated
-- Seedance result. The opening is never sent to EvoLink or charged as AI work.
-- Upload seedance-firstclip-480p.mp4 to private template-assets before running.
begin;

do $seedance_opening$
declare
  v_template constant uuid := '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600';
  v_old_version constant uuid := 'e7c704b3-8555-4f9d-b4aa-6ca27dbb3e43';
  v_new_version constant uuid := '66c3c854-d274-4b8e-baa1-1c517b78c977';
  v_old_source constant uuid := '825b42a3-7e28-4a64-a662-81e90bd68f21';
  v_new_source constant uuid := '2e549ea0-6b0d-4eb8-9848-cee95a0a89e3';
  v_opening constant uuid := 'db8eb15d-03df-447a-bd5b-faf91795264f';
  v_current uuid;
  v_old public.template_versions%rowtype;
  v_number integer;
  v_workflow jsonb;
  v_quick_use jsonb;
begin
  select current_version_id into v_current
  from public.templates where id = v_template for update;
  if v_current = v_new_version then return; end if;
  if v_current is distinct from v_old_version then
    raise exception 'Seedance template changed since the opening clip was prepared.';
  end if;
  if not exists (
    select 1 from storage.objects
    where bucket_id = 'template-assets'
      and name = 'seedance-firstclip-480p.mp4'
  ) then
    raise exception 'Upload seedance-firstclip-480p.mp4 to template-assets first.';
  end if;
  select * into strict v_old from public.template_versions
  where id = v_old_version and template_id = v_template;
  if (v_old.workflow #>> '{steps,0,inputs,1,templateAssetId}')
      is distinct from v_old_source::text then
    raise exception 'Seedance source-video binding differs from the audited version.';
  end if;

  select coalesce(max(version_number), 0) + 1 into v_number
  from public.template_versions where template_id = v_template;
  v_workflow := jsonb_set(
    v_old.workflow, '{steps,0,inputs,1,templateAssetId}',
    to_jsonb(v_new_source::text), false
  );
  v_quick_use := jsonb_set(
    v_old.quick_use_definition, '{timeline}',
    $timeline${
      "enabled": true,
      "preserveVideoAudio": true,
      "videoClips": [
        {"id":"fixed-opening","source":{"kind":"template_asset","assetKey":"opening-clip"}},
        {"id":"generated-dance","source":{"kind":"step_result","stepId":"seedance-reference"}}
      ],
      "audioClips": []
    }$timeline$::jsonb, true
  );

  insert into public.template_versions (
    id, template_id, version_number, schema_version, workflow,
    quick_use_definition, change_summary, created_by, version_status,
    name, display_name, description, image_url, thumb_url, cover_type,
    cover_url, preview_url
  ) values (
    v_new_version, v_template, v_number, v_old.schema_version, v_workflow,
    v_quick_use, 'Add fixed opening and final-video timeline',
    v_old.created_by, 'draft', v_old.name, v_old.display_name,
    v_old.description, '/seedance-cats-poster.jpg',
    '/seedance-cats-poster.jpg', 'video', '/seedance-cats-loop.mp4',
    '/seedance-cats-preview.mp4'
  );

  insert into public.template_assets (
    id, template_id, version_id, owner_id, asset_key, asset_type,
    source_kind, generation_id, storage_bucket, storage_path, public_url,
    mime_type, byte_size, width, height, duration_seconds, sort_order,
    is_reusable
  )
  select v_new_source, template_id, v_new_version, owner_id, asset_key,
    asset_type, source_kind, generation_id, storage_bucket, storage_path,
    public_url, mime_type, byte_size, width, height, duration_seconds,
    sort_order, is_reusable
  from public.template_assets
  where id = v_old_source and template_id = v_template
    and version_id = v_old_version;
  if not found then raise exception 'The original cat reference asset is missing.'; end if;

  insert into public.template_assets (
    id, template_id, version_id, owner_id, asset_key, asset_type,
    source_kind, storage_bucket, storage_path, mime_type, byte_size,
    width, height, duration_seconds, sort_order, is_reusable
  ) values (
    v_opening, v_template, v_new_version, v_old.created_by,
    'opening-clip', 'video', 'upload', 'template-assets',
    'seedance-firstclip-480p.mp4', 'video/mp4', 493999,
    480, 854, 3.57, 0, true
  );

  update public.template_versions set version_status = 'published'
  where id = v_new_version;
  update public.templates
  set current_version_id = v_new_version,
      cover_type = 'video',
      cover_url = '/seedance-cats-loop.mp4',
      thumb_url = '/seedance-cats-poster.jpg',
      image_url = '/seedance-cats-poster.jpg',
      preview_url = '/seedance-cats-preview.mp4',
      updated_at = now()
  where id = v_template;
end;
$seedance_opening$;

commit;
