-- ===== Messagerie interne de la ferme (style WhatsApp) =====
-- Conversations directes et groupes, messages texte + médias.

create table if not exists public.conversations (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    type text not null check (type in ('direct', 'groupe')),
    name text check (name is null or char_length(name) <= 80),
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
    conversation_id uuid not null references public.conversations(id) on delete cascade,
    user_id uuid not null,
    joined_at timestamptz not null default now(),
    primary key (conversation_id, user_id)
);

create table if not exists public.messages (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid not null references public.conversations(id) on delete cascade,
    sender_id uuid not null,
    kind text not null default 'texte' check (kind in ('texte', 'image', 'video', 'fichier')),
    body text check (body is null or char_length(body) <= 2000),
    media_path text,
    media_name text,
    created_at timestamptz not null default now()
);

create index if not exists messages_conv_idx
    on public.messages (conversation_id, created_at);
create index if not exists conversations_farm_idx
    on public.conversations (farm_id);
create index if not exists conv_members_user_idx
    on public.conversation_members (user_id);

alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

-- conversations : lisibles par leurs membres
create policy conversations_read on public.conversations
    for select to authenticated
    using (
        public.is_member(farm_id)
        and exists (
            select 1 from public.conversation_members cm
            where cm.conversation_id = id and cm.user_id = (select auth.uid())
        )
    );

create policy conversations_insert on public.conversations
    for insert to authenticated
    with check (public.is_member(farm_id) and created_by = (select auth.uid()));

-- conversation_members : visibles par les membres de la ferme,
-- chacun peut s'ajouter ; on ne peut se retirer que soi-même
create policy conv_members_read on public.conversation_members
    for select to authenticated
    using (
        exists (
            select 1 from public.conversations c
            where c.id = conversation_id and public.is_member(c.farm_id)
        )
    );

create policy conv_members_insert on public.conversation_members
    for insert to authenticated
    with check (
        exists (
            select 1 from public.conversations c
            where c.id = conversation_id and public.is_member(c.farm_id)
        )
    );

create policy conv_members_delete on public.conversation_members
    for delete to authenticated
    using (user_id = (select auth.uid()));

-- messages : lisibles par les membres de la conversation,
-- écrits uniquement par soi-même dans une conversation rejoignable
create policy messages_read on public.messages
    for select to authenticated
    using (
        exists (
            select 1
            from public.conversation_members cm
            join public.conversations c on c.id = cm.conversation_id
            where cm.conversation_id = messages.conversation_id
              and cm.user_id = (select auth.uid())
              and public.is_member(c.farm_id)
        )
    );

create policy messages_insert on public.messages
    for insert to authenticated
    with check (
        sender_id = (select auth.uid())
        and exists (
            select 1
            from public.conversation_members cm
            join public.conversations c on c.id = cm.conversation_id
            where cm.conversation_id = messages.conversation_id
              and cm.user_id = (select auth.uid())
              and public.is_member(c.farm_id)
        )
        and (kind = 'texte' or media_path is not null)
    );

grant select, insert, delete on public.conversations to authenticated;
grant select, insert, delete on public.conversation_members to authenticated;
grant select, insert on public.messages to authenticated;

-- ===== Bucket Storage privé pour les médias de discussion =====
insert into storage.buckets (id, name, public)
values ('chat-media', 'chat-media', false)
on conflict (id) do nothing;

-- Le premier segment du chemin est le farm_id : on vérifie l'appartenance
create policy chat_media_insert on storage.objects
    for insert to authenticated
    with check (
        bucket_id = 'chat-media'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );

create policy chat_media_read on storage.objects
    for select to authenticated
    using (
        bucket_id = 'chat-media'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );

create policy chat_media_delete on storage.objects
    for delete to authenticated
    using (
        bucket_id = 'chat-media'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );

-- ===== Temps réel : nouvelles conversations et messages =====
do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        alter publication supabase_realtime add table public.messages;
        alter publication supabase_realtime add table public.conversations;
        alter publication supabase_realtime add table public.conversation_members;
    end if;
exception when duplicate_object then
    null;
end $$;
