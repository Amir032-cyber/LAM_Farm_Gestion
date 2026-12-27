-- ===== Annuaire d'équipe : noms et fonctions affichés dans l'app =====
-- Chaque membre peut renseigner son nom affiché et sa fonction
-- (ex. « Vétérinaire », « Chef d'équipe »). Utilisé par les @mentions.

create table if not exists public.member_names (
    farm_id uuid not null references public.farms(id) on delete cascade,
    user_id uuid not null,
    display_name text check (display_name is null or char_length(display_name) <= 80),
    fonction text check (fonction is null or char_length(fonction) <= 80),
    updated_at timestamptz not null default now(),
    primary key (farm_id, user_id)
);

alter table public.member_names enable row level security;

create policy member_names_read on public.member_names
    for select to authenticated
    using (public.is_member(farm_id));

create policy member_names_insert on public.member_names
    for insert to authenticated
    with check (user_id = (select auth.uid()) and public.is_member(farm_id));

create policy member_names_update on public.member_names
    for update to authenticated
    using (user_id = (select auth.uid()) and public.is_member(farm_id))
    with check (user_id = (select auth.uid()) and public.is_member(farm_id));

grant select, insert, update on public.member_names to authenticated;
