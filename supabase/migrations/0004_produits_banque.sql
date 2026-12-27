-- ===== Produits vendables configurables par la ferme =====
-- L propriétaire gère les produits, leurs prix et leurs unités
-- (œufs au comptant, plateaux, œufs rouges/blancs, cassés, volailles, fientes…).

create table if not exists public.products (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    slug text not null check (char_length(slug) between 2 and 60),
    label text not null check (char_length(label) between 2 and 80),
    unit_label text not null default 'unité'
        check (char_length(unit_label) <= 30),
    kind text not null default 'autre'
        check (kind in ('oeufs', 'volaille', 'fumier', 'autre')),
    default_price bigint not null default 0 check (default_price >= 0),
    active boolean not null default true,
    sort_order int not null default 0,
    created_at timestamptz not null default now(),
    unique (farm_id, slug)
);

alter table public.products enable row level security;

create policy products_read on public.products
    for select to authenticated
    using (public.is_member(farm_id));

create policy products_write on public.products
    for insert to authenticated
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));

create policy products_update on public.products
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']))
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));

create policy products_delete on public.products
    for delete to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']));

grant select, insert, update, delete on public.products to authenticated;

-- ===== Mode de paiement « Dépôt à la banque » =====
alter table public.accounting_journal
    drop constraint if exists accounting_journal_payment_method_check;
alter table public.accounting_journal
    add constraint accounting_journal_payment_method_check
    check (payment_method in
        ('especes','mobile_money','virement','cheque','depot_banque'));

alter table public.payments
    drop constraint if exists payments_payment_method_check;
alter table public.payments
    add constraint payments_payment_method_check
    check (payment_method in
        ('especes','mobile_money','virement','cheque','depot_banque'));

-- ===== Preuve photo sur les ventes =====
alter table public.sales
    add column if not exists attachment_path text;

-- ===== Bucket « preuves » : photos justificatifs des écritures =====
insert into storage.buckets (id, name, public)
values ('preuves', 'preuves', false)
on conflict (id) do nothing;

create policy preuves_insert on storage.objects
    for insert to authenticated
    with check (
        bucket_id = 'preuves'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );

create policy preuves_read on storage.objects
    for select to authenticated
    using (
        bucket_id = 'preuves'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );

create policy preuves_delete on storage.objects
    for delete to authenticated
    using (
        bucket_id = 'preuves'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );
