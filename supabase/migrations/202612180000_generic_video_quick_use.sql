begin;

do $generic$
declare
  v_owner uuid;
  v_template constant uuid := '3af71db4-5e28-4ec3-91bc-8e6072cf7654';
  v_version constant uuid := '53c2e4e2-f9d7-4714-9134-8ed886a90e81';
  v_workflow jsonb;
  v_quick_use jsonb;
begin
  select id into v_owner from public.users where is_admin = true order by id limit 1;
  if v_owner is null then
    raise exception 'Generic video template needs an existing admin user as creator.';
  end if;

  v_workflow := $json${
    "schemaVersion":1,
    "steps":[{
      "id":"edit-video","order":1,"capability":"video.seedance_reference","capabilityVersion":1,
      "title":"Edit your video","instruction":"Edit @video1 according to these instructions: Edit the uploaded video as requested.",
      "inputs":[
        {"slot":"source_video","assetType":"video","source":"user_upload","required":true},
        {"slot":"reference_image","assetType":"image","source":"user_upload","required":false},
        {"slot":"reference_image_2","assetType":"image","source":"user_upload","required":false},
        {"slot":"reference_image_3","assetType":"image","source":"user_upload","required":false}
      ],
      "parameters":{"prompt":"Edit @video1 according to these instructions: Edit the uploaded video as requested.","duration":5,"quality":"480p","aspectRatio":"adaptive","generateAudio":true,"outputCount":1},
      "output":{"key":"generated_video","assetType":"video"}
    }]
  }$json$::jsonb;
  v_quick_use := $json${
    "schemaVersion":1,
    "title":"Edit your video",
    "subtitle":"Upload one 4–15 second video, optionally add up to 3 reference images, then describe the changes you want.",
    "replaceableMaterials":[
      {"binding":{"kind":"workflow_input","stepId":"edit-video","slot":"source_video"}},
      {"binding":{"kind":"workflow_input","stepId":"edit-video","slot":"reference_image"}},
      {"binding":{"kind":"workflow_input","stepId":"edit-video","slot":"reference_image_2"}},
      {"binding":{"kind":"workflow_input","stepId":"edit-video","slot":"reference_image_3"}}
    ],
    "editableSettings":[{"kind":"workflow_parameter","stepId":"edit-video","parameterKey":"duration"}],
    "promptTemplates":[{
      "stepId":"edit-video","parameterKey":"prompt","template":"Edit @video1 according to these instructions: {{quick_use.instructions}}",
      "variables":[{"key":"instructions","label":"What should change?","defaultValue":"Edit the uploaded video as requested.","inputKind":"textarea","required":true}]
    }],
    "blocks":[
      {"candidateId":"quick-use:input:edit-video:source_video","order":1,"control":"video_upload","title":"Upload your original video","subtitle":"MP4 or MOV · 4–15 seconds · up to 25 MB","primary":true,"required":true,"openByDefault":true},
      {"candidateId":"quick-use:input:edit-video:reference_image","order":2,"control":"image_upload","title":"Reference image 1","subtitle":"Optional · JPG, PNG or WebP · under 10 MB","primary":false,"required":false,"openByDefault":true},
      {"candidateId":"quick-use:input:edit-video:reference_image_2","order":3,"control":"image_upload","title":"Reference image 2","subtitle":"Optional · JPG, PNG or WebP · under 10 MB","primary":false,"required":false,"openByDefault":true},
      {"candidateId":"quick-use:input:edit-video:reference_image_3","order":4,"control":"image_upload","title":"Reference image 3","subtitle":"Optional · JPG, PNG or WebP · under 10 MB","primary":false,"required":false,"openByDefault":true},
      {"candidateId":"quick-use:prompt:edit-video:prompt:instructions","order":5,"control":"textarea","title":"Describe the changes","placeholder":"What should be changed in the video?","primary":false,"required":true,"openByDefault":true},
      {"candidateId":"quick-use:setting:edit-video:duration","order":6,"control":"number","title":"Output duration","defaultValue":5,"primary":false,"required":true,"openByDefault":false}
    ],
    "stepReuse":{"enabled":false}
  }$json$::jsonb;

  insert into public.templates (
    id, name, display_name, slug, description, category, tags, is_pro,
    prompt_template, creator_id, template_kind, status, cover_type,
    cover_url, thumb_url, image_url, preview_url, published_at
  ) values (
    v_template, 'Edit Your Video', 'Edit Your Video', 'edit-your-video',
    'Upload an original video, add up to three reference images, and describe the changes.',
    'Video', array['Seedance 2.0','Video Editing'], false,
    'Edit @video1 according to these instructions: Edit the uploaded video as requested.', v_owner, 'workflow_video', 'published', 'image',
    '/generic-video-cover.svg', '/generic-video-cover.svg', '/generic-video-cover.svg', '/generic-video-cover.svg', now()
  ) on conflict (id) do nothing;

  insert into public.template_versions (
    id, template_id, version_number, schema_version, workflow, quick_use_definition,
    change_summary, created_by, version_status, name, display_name,
    description, image_url, thumb_url, cover_type, cover_url, preview_url
  ) values (
    v_version, v_template, 1, 1, v_workflow, v_quick_use,
    'Launch generic video edit template', v_owner, 'draft',
    'Edit Your Video', 'Edit Your Video',
    'Upload one original video and optionally up to three reference images.',
    '/generic-video-cover.svg', '/generic-video-cover.svg', 'image',
    '/generic-video-cover.svg', '/generic-video-cover.svg'
  ) on conflict (id) do nothing;

  update public.template_versions set version_status = 'published'
  where id = v_version and version_status = 'draft';
  update public.templates set current_version_id = v_version
  where id = v_template and current_version_id is null;
end;
$generic$;

commit;
notify pgrst, 'reload schema';
