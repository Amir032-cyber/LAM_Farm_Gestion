-- ===== Bucket « downloads » : APK Android et app Windows =====
-- Lecture publique (liens de téléchargement), écriture réservée au
-- compte de service « telechargements » (id auth.users ci-dessous).
-- NB : auth.uid() n'est pas propagé par l'API Storage ici, on utilise
-- le claim « sub » du JWT.

insert into storage.buckets (id, name, public)
values ('downloads', 'downloads', true)
on conflict (id) do nothing;

update storage.buckets set file_size_limit = 2147483648 where id = 'downloads';

drop policy if exists downloads_insert on storage.objects;
drop policy if exists downloads_update on storage.objects;
drop policy if exists downloads_delete on storage.objects;

create policy downloads_insert on storage.objects
    for insert to authenticated
    with check (
        bucket_id = 'downloads'
        and (auth.jwt() ->> 'sub')::uuid = '091b0a81-0a9f-4f53-ae49-802a081a233a'
    );

create policy downloads_update on storage.objects
    for update to authenticated
    using (
        bucket_id = 'downloads'
        and (auth.jwt() ->> 'sub')::uuid = '091b0a81-0a9f-4f53-ae49-802a081a233a'
    )
    with check (
        bucket_id = 'downloads'
        and (auth.jwt() ->> 'sub')::uuid = '091b0a81-0a9f-4f53-ae49-802a081a233a'
    );

create policy downloads_delete on storage.objects
    for delete to authenticated
    using (
        bucket_id = 'downloads'
        and (auth.jwt() ->> 'sub')::uuid = '091b0a81-0a9f-4f53-ae49-802a081a233a'
    );
