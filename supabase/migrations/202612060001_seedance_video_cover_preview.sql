-- The catalog card loops the dancing section. The separate published version
-- migration sets the full first-clip + dancing-cat preview; published version
-- bodies are immutable, so only the mutable template listing is changed here.
begin;

update public.templates
set cover_type = 'video',
    cover_url = '/seedance-cats-loop.mp4',
    thumb_url = '/seedance-cats-poster.jpg',
    image_url = '/seedance-cats-poster.jpg',
    preview_url = '/seedance-cats-preview.mp4',
    updated_at = now()
where id = '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600';

commit;
