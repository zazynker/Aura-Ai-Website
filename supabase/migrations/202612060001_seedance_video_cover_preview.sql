-- The catalog card loops the dancing section; the modal plays the entire
-- source clip. These lightweight public presentation files are independent
-- of the private 1205.mp4 reference sent to EvoLink during generation.
begin;

update public.templates
set cover_type = 'video',
    cover_url = '/seedance-cats-loop.mp4',
    thumb_url = '/seedance-cats-poster.jpg',
    image_url = '/seedance-cats-poster.jpg',
    preview_url = '/seedance-cats-preview.mp4',
    updated_at = now()
where id = '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600';

update public.template_versions
set cover_type = 'video',
    cover_url = '/seedance-cats-loop.mp4',
    thumb_url = '/seedance-cats-poster.jpg',
    image_url = '/seedance-cats-poster.jpg',
    preview_url = '/seedance-cats-preview.mp4'
where id = 'e7c704b3-8555-4f9d-b4aa-6ca27dbb3e43'
  and template_id = '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600';

commit;
