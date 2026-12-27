-- ===== Photos de profil des membres =====
-- avatar_path : chemin dans le bucket « avatars » (lecture publique,
-- écriture réservée au membre concerné dans sa ferme).

alter table public.member_names
    add column if not exists avatar_path text;

-- Bucket public : les avatars sont des photos de profil affichées
-- dans l'équipe ; le chemin reste non devinable (uuid user + ferme).
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

create policy avatars_insert on storage.objects
    for insert to authenticated
    with check (
        bucket_id = 'avatars'
        and public.is_member(((storage.foldername(name))[1])::uuid)
        and storage.filename(name) = (select auth.uid())::text || '.jpg'
    );

create policy avatars_update on storage.objects
    for update to authenticated
    using (
        bucket_id = 'avatars'
        and public.is_member(((storage.foldername(name))[1])::uuid)
        and storage.filename(name) = (select auth.uid())::text || '.jpg'
    )
    with check (
        bucket_id = 'avatars'
        and public.is_member(((storage.foldername(name))[1])::uuid)
        and storage.filename(name) = (select auth.uid())::text || '.jpg'
    );

create policy avatars_delete on storage.objects
    for delete to authenticated
    using (
        bucket_id = 'avatars'
        and public.is_member(((storage.foldername(name))[1])::uuid)
        and storage.filename(name) = (select auth.uid())::text || '.jpg'
    );
