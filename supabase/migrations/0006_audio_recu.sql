-- ===== Messages vocaux =====
alter table public.messages
    drop constraint if exists messages_kind_check;
alter table public.messages
    add constraint messages_kind_check
    check (kind in ('texte', 'image', 'video', 'fichier', 'audio'));

-- ===== Informations entreprise pour les reçus =====
alter table public.farms
    add column if not exists phone text,
    add column if not exists address text,
    add column if not exists rc_number text,
    add column if not exists signature_path text;

-- ===== Bucket signatures : signature électronique des reçus =====
insert into storage.buckets (id, name, public)
values ('signatures', 'signatures', false)
on conflict (id) do nothing;

create policy signatures_insert on storage.objects
    for insert to authenticated
    with check (
        bucket_id = 'signatures'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );

create policy signatures_read on storage.objects
    for select to authenticated
    using (
        bucket_id = 'signatures'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );

create policy signatures_update on storage.objects
    for update to authenticated
    using (
        bucket_id = 'signatures'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );

create policy signatures_delete on storage.objects
    for delete to authenticated
    using (
        bucket_id = 'signatures'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );
