-- One deliberately curated Seedance 2.0 Quick Use template. The prompt and
-- source-video path are also fixed server-side; this row is presentation data.
begin;

-- The generation history has a closed capability allowlist.
alter table public.generations drop constraint if exists generations_capability_check;
alter table public.generations add constraint generations_capability_check
  check (capability is null or capability in (
    'image.text_to_image', 'image.replace_product', 'image.modify',
    'image.change_ratio', 'image.enhance', 'image.upscale',
    'video.image_to_video', 'video.seedance_reference',
    'video.motion_control', 'video.lip_sync_image', 'video.lip_sync_video',
    'audio.text_to_speech'
  ));

create table if not exists public.seedance_reference_jobs (
  request_id text primary key,
  user_id uuid not null references auth.users(id),
  template_run_id uuid not null references public.template_runs(id),
  video_url text,
  created_at timestamptz not null default now()
);
create index if not exists seedance_reference_jobs_user_idx
  on public.seedance_reference_jobs(user_id, created_at desc);
alter table public.seedance_reference_jobs enable row level security;
-- Only the service role reads/writes jobs. Clients use the authenticated API.

do $seed$
declare
  v_owner uuid;
  v_template constant uuid := '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600';
  v_version constant uuid := 'e7c704b3-8555-4f9d-b4aa-6ca27dbb3e43';
  v_source constant uuid := '825b42a3-7e28-4a64-a662-81e90bd68f21';
  v_workflow jsonb;
  v_quick_use jsonb;
begin
  select id into v_owner from public.users where is_admin = true order by id limit 1;
  if v_owner is null then
    raise exception 'Seedance template needs an existing admin user as creator.';
  end if;

  v_workflow := $json${
    "schemaVersion": 1,
    "steps": [{
      "id": "seedance-reference", "order": 1,
      "capability": "video.seedance_reference", "capabilityVersion": 1,
      "title": "Replace the dancing cats", "instruction": "Replace the three little dancing cats in the box with the creatures from the picture.",
      "inputs": [
        {"slot":"reference_image","assetType":"image","source":"user_upload","required":true},
        {"slot":"source_video","assetType":"video","source":"template_asset","required":true,"templateAssetId":"825b42a3-7e28-4a64-a662-81e90bd68f21"}
      ],
      "parameters": {"prompt":"Replace the three little dancing cats in the box with the creatures from the picture.","duration":5,"outputCount":1},
      "output": {"key":"generated_video","assetType":"video"}
    }]
  }$json$::jsonb;
  v_quick_use := $json${
    "schemaVersion":1,
    "title":"Make your creatures dance",
    "subtitle":"Upload one picture. The dancing-cat video and prompt are already set.",
    "replaceableMaterials":[{"binding":{"kind":"workflow_input","stepId":"seedance-reference","slot":"reference_image"}}],
    "editableSettings":[],
    "promptTemplates":[],
    "blocks":[{
      "candidateId":"quick-use:input:seedance-reference:reference_image",
      "order":1,"control":"image_upload","title":"Upload your creature picture",
      "subtitle":"One clear image works best.","primary":true,"required":true,"openByDefault":true
    }],
    "stepReuse":{"enabled":false}
  }$json$::jsonb;

  insert into public.templates (
    id, name, display_name, slug, description, category, tags, is_pro,
    prompt_template, creator_id, template_kind, status, cover_type,
    cover_url, thumb_url, image_url, preview_url, published_at
  ) values (
    v_template, 'Dancing Cats to Your Creatures', 'Dancing Cats to Your Creatures',
    'dancing-cats-to-creatures',
    'Put your creatures into the original dancing-cat clip with Seedance 2.0.',
    'Video', array['Seedance 2.0','Reference to Video'], false,
    'Replace the three little dancing cats in the box with the creatures from the picture.',
    v_owner, 'workflow_video', 'published', 'image',
    '/seedance-cats-cover.jpg', '/seedance-cats-cover.jpg',
    '/seedance-cats-cover.jpg', '/seedance-cats-cover.jpg', now()
  ) on conflict (id) do nothing;

  insert into public.template_versions (
    id, template_id, version_number, schema_version, workflow, quick_use_definition,
    change_summary, created_by, version_status, name, display_name,
    description, image_url, thumb_url, cover_type, cover_url, preview_url
  ) values (
    v_version, v_template, 1, 1, v_workflow, v_quick_use,
    'Launch Seedance reference template', v_owner, 'draft',
    'Dancing Cats to Your Creatures', 'Dancing Cats to Your Creatures',
    'Put your creatures into the original dancing-cat clip with Seedance 2.0.',
    '/seedance-cats-cover.jpg', '/seedance-cats-cover.jpg', 'image',
    '/seedance-cats-cover.jpg', '/seedance-cats-cover.jpg'
  ) on conflict (id) do nothing;

  if not exists (select 1 from public.template_assets where id = v_source) then
    insert into public.template_assets (
      id, template_id, version_id, owner_id, asset_key, asset_type, source_kind,
      storage_bucket, storage_path, mime_type, byte_size, duration_seconds,
      sort_order, is_reusable
    ) values (
      v_source, v_template, v_version, v_owner, 'step-1-material-1', 'video', 'upload',
      'template-assets', '1205.mp4', 'video/mp4', 8401918, 5, 1, false
    );
  end if;

  update public.template_versions set version_status = 'published'
  where id = v_version and version_status = 'draft';

  update public.templates set current_version_id = v_version
  where id = v_template and current_version_id is null;
end;
$seed$;

commit;
notify pgrst, 'reload schema';
