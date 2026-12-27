-- =====================================================================
-- LAM Farm Gestion — Migration initiale
-- Schéma complet + RLS + fonctions RPC + vues de calcul
-- Cible : Supabase PostgreSQL 15+
-- =====================================================================

create extension if not exists pgcrypto;

-- =====================================================================
-- 1. TABLES
-- =====================================================================

create table public.farms (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    location text,
    image_path text,
    owner_id uuid not null references auth.users(id),
    currency text not null default 'XOF',
    eggs_per_tray int not null default 30 check (eggs_per_tray > 0),
    opening_balance bigint not null default 0,
    opening_balance_date date,
    created_at timestamptz not null default now()
);

create table public.farm_members (
    farm_id uuid not null references public.farms(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    role text not null check (role in
        ('proprietaire','gestionnaire','veterinaire','comptable','ouvrier')),
    permissions jsonb not null default '{}'::jsonb,
    invited_by uuid references auth.users(id),
    status text not null default 'invited'
        check (status in ('invited','active','revoked')),
    created_at timestamptz not null default now(),
    primary key (farm_id, user_id)
);

create table public.farm_invitations (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    email text not null,
    role text not null check (role in
        ('gestionnaire','veterinaire','comptable','ouvrier')),
    token text not null unique default encode(gen_random_bytes(24), 'hex'),
    invited_by uuid not null default auth.uid(),
    expires_at timestamptz not null default now() + interval '7 days',
    accepted_at timestamptz,
    created_at timestamptz not null default now(),
    unique (farm_id, email, role)
);

create table public.suppliers (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    name text not null,
    phone text,
    created_at timestamptz not null default now(),
    unique (farm_id, id),
    unique (farm_id, name)
);

create table public.customers (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    name text not null,
    phone text,
    created_at timestamptz not null default now(),
    unique (farm_id, id),
    unique (farm_id, name)
);

create table public.batches (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    code text not null,
    kind text not null check (kind in ('pondeuses','chair','poussins')),
    breed text,
    arrival_date date not null,
    age_days_at_arrival int not null default 0 check (age_days_at_arrival >= 0),
    initial_count int not null check (initial_count > 0),
    purchase_total bigint not null default 0 check (purchase_total >= 0),
    supplier_id uuid,
    status text not null default 'active'
        check (status in ('active','terminee','vendue')),
    closed_at date,
    close_reason text,
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    foreign key (farm_id, supplier_id)
        references public.suppliers (farm_id, id),
    unique (farm_id, code),
    unique (farm_id, id)
);

create table public.feeds (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    name text not null,
    bag_weight_kg numeric(8,2) not null check (bag_weight_kg > 0),
    created_at timestamptz not null default now(),
    unique (farm_id, name),
    unique (farm_id, id)
);

create table public.daily_logs (
    id uuid primary key,
    farm_id uuid not null references public.farms(id) on delete cascade,
    batch_id uuid not null,
    log_date date not null,
    dead_morning int not null default 0 check (dead_morning >= 0),
    dead_evening int not null default 0 check (dead_evening >= 0),
    feed_id uuid,
    feed_kg numeric(10,2) not null default 0 check (feed_kg >= 0),
    water_l numeric(10,2) check (water_l is null or water_l >= 0),
    eggs_collected int not null default 0 check (eggs_collected >= 0),
    eggs_broken int not null default 0 check (eggs_broken >= 0),
    note text check (note is null or char_length(note) <= 500),
    observation_ia text,
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    foreign key (farm_id, batch_id)
        references public.batches (farm_id, id),
    foreign key (farm_id, feed_id)
        references public.feeds (farm_id, id),
    unique (batch_id, log_date),
    check (eggs_broken <= eggs_collected)
);

create index daily_logs_farm_date on public.daily_logs (farm_id, log_date);
create index daily_logs_batch_date on public.daily_logs (batch_id, log_date);

create table public.accounting_journal (
    id uuid primary key,
    farm_id uuid not null references public.farms(id) on delete cascade,
    batch_id uuid,
    entry_date date not null,
    label text not null,
    category text not null,
    direction text not null check (direction in ('recette','depense')),
    amount bigint not null check (amount > 0),
    payment_method text not null default 'especes'
        check (payment_method in ('especes','mobile_money','virement','cheque')),
    attachment_path text,
    reverses_id uuid unique references public.accounting_journal(id),
    reason text,
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    foreign key (farm_id, batch_id)
        references public.batches (farm_id, id),
    check (reverses_id is null or reason is not null)
);

create index journal_farm_date on public.accounting_journal (farm_id, entry_date);
create index journal_batch on public.accounting_journal (batch_id);

create table public.feed_stock_movements (
    id uuid primary key,
    farm_id uuid not null references public.farms(id) on delete cascade,
    feed_id uuid not null,
    move_date date not null,
    kind text not null check (kind in
        ('entree_achat','perte','retour','ajustement')),
    bags int check (bags is null or bags >= 0),
    quantity_kg numeric(12,2) not null,
    total_price bigint not null default 0 check (total_price >= 0),
    amount_paid bigint not null default 0 check (amount_paid >= 0),
    supplier_id uuid,
    reason text,
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    foreign key (farm_id, feed_id)
        references public.feeds (farm_id, id),
    foreign key (farm_id, supplier_id)
        references public.suppliers (farm_id, id),
    check (kind = 'ajustement' or quantity_kg > 0),
    check (amount_paid <= total_price)
);

create index feed_movements_feed on public.feed_stock_movements (feed_id);

create table public.tools_equipment (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    name text not null,
    quantity int not null check (quantity > 0),
    unit_price bigint not null check (unit_price >= 0),
    total_price bigint not null default 0,
    condition text not null default 'neuf'
        check (condition in ('neuf','bon','a_reparer','hors_service')),
    purchase_date date not null,
    useful_months int check (useful_months > 0),
    supplier_id uuid,
    journal_id uuid references public.accounting_journal(id),
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    foreign key (farm_id, supplier_id)
        references public.suppliers (farm_id, id)
);

create table public.sales (
    id uuid primary key,
    farm_id uuid not null references public.farms(id) on delete cascade,
    customer_id uuid,
    batch_id uuid,
    sale_date date not null,
    product text not null,
    quantity numeric(12,2) not null check (quantity > 0),
    unit_price bigint not null check (unit_price > 0),
    total bigint not null check (total > 0),
    due_date date,
    cancelled_at timestamptz,
    cancel_reason text,
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    foreign key (farm_id, customer_id)
        references public.customers (farm_id, id),
    foreign key (farm_id, batch_id)
        references public.batches (farm_id, id),
    unique (farm_id, id)
);

create index sales_farm_date on public.sales (farm_id, sale_date);

create table public.payments (
    id uuid primary key,
    farm_id uuid not null references public.farms(id) on delete cascade,
    sale_id uuid not null,
    journal_id uuid not null references public.accounting_journal(id),
    amount bigint not null check (amount > 0),
    payment_method text not null default 'especes'
        check (payment_method in ('especes','mobile_money','virement','cheque')),
    paid_at date not null,
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    foreign key (farm_id, sale_id)
        references public.sales (farm_id, id)
);

create index payments_sale on public.payments (sale_id);

create table public.health_plans (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    batch_id uuid not null,
    due_date date not null,
    kind text not null,
    product text not null,
    status text not null default 'prevu'
        check (status in ('prevu','fait','annule')),
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    foreign key (farm_id, batch_id)
        references public.batches (farm_id, id)
);

create table public.health_logs (
    id uuid primary key,
    farm_id uuid not null references public.farms(id) on delete cascade,
    batch_id uuid not null,
    plan_id uuid references public.health_plans(id),
    done_at date not null,
    kind text not null check (kind in
        ('vaccin','traitement','vitamine','desinfection')),
    product text not null,
    lot_number text,
    expiry_date date,
    quantity text,
    withdrawal_until date,
    cost bigint not null default 0 check (cost >= 0),
    performed_by text,
    notes text,
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    foreign key (farm_id, batch_id)
        references public.batches (farm_id, id)
);

create table public.weighings (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    batch_id uuid not null,
    weigh_date date not null,
    sample_size int not null check (sample_size > 0),
    average_weight_g int not null check (average_weight_g > 0),
    created_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    foreign key (farm_id, batch_id)
        references public.batches (farm_id, id)
);

create table public.alerts (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    batch_id uuid,
    alert_date date not null default current_date,
    kind text not null,
    severity text not null check (severity in ('critique','elevee','moyenne')),
    message text not null,
    seen_at timestamptz,
    created_at timestamptz not null default now(),
    unique nulls not distinct (farm_id, batch_id, alert_date, kind)
);

create table public.reports (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    period text not null check (period in ('day','week','month','year','batch')),
    start_date date not null,
    end_date date not null,
    batch_id uuid,
    figures jsonb not null default '{}'::jsonb,
    commentary text,
    updated_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    unique nulls not distinct (farm_id, period, start_date, batch_id)
);

create table public.ai_proposals (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    user_id uuid not null default auth.uid(),
    tool text not null,
    arguments jsonb not null,
    status text not null default 'pending'
        check (status in ('pending','executed','cancelled','expired')),
    expires_at timestamptz not null default now() + interval '10 minutes',
    created_at timestamptz not null default now()
);

create table public.ai_audit_logs (
    id bigint generated always as identity primary key,
    farm_id uuid not null references public.farms(id) on delete cascade,
    user_id uuid not null,
    prompt text,
    tool text not null,
    arguments jsonb,
    result jsonb,
    status text not null,
    created_at timestamptz not null default now()
);

create table public.period_closures (
    farm_id uuid not null references public.farms(id) on delete cascade,
    closed_until date not null,
    closed_by uuid not null default auth.uid(),
    created_at timestamptz not null default now(),
    primary key (farm_id, closed_until)
);

-- =====================================================================
-- 2. FONCTIONS UTILITAIRES
-- =====================================================================

create or replace function public.has_role(p_farm uuid, p_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.farm_members m
        where m.farm_id = p_farm
          and m.user_id = (select auth.uid())
          and m.status = 'active'
          and m.role = any(p_roles)
    );
$$;

create or replace function public.is_member(p_farm uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.farm_members m
        where m.farm_id = p_farm
          and m.user_id = (select auth.uid())
          and m.status = 'active'
    );
$$;

-- Trigger : updated_at
create or replace function public.touch_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
    new.updated_at := now();
    return new;
end $$;

create trigger daily_logs_touch
    before update on public.daily_logs
    for each row execute function public.touch_updated_at();

create trigger reports_touch
    before update on public.reports
    for each row execute function public.touch_updated_at();

-- =====================================================================
-- 3. RLS — activation et politiques
-- =====================================================================

alter table public.farms enable row level security;
alter table public.farm_members enable row level security;
alter table public.farm_invitations enable row level security;
alter table public.suppliers enable row level security;
alter table public.customers enable row level security;
alter table public.batches enable row level security;
alter table public.feeds enable row level security;
alter table public.daily_logs enable row level security;
alter table public.accounting_journal enable row level security;
alter table public.feed_stock_movements enable row level security;
alter table public.tools_equipment enable row level security;
alter table public.sales enable row level security;
alter table public.payments enable row level security;
alter table public.health_plans enable row level security;
alter table public.health_logs enable row level security;
alter table public.weighings enable row level security;
alter table public.alerts enable row level security;
alter table public.reports enable row level security;
alter table public.ai_proposals enable row level security;
alter table public.ai_audit_logs enable row level security;
alter table public.period_closures enable row level security;

-- farms : tout membre actif lit ; seul le propriétaire modifie
create policy farms_select on public.farms
    for select to authenticated
    using (owner_id = (select auth.uid()) or public.is_member(id));

create policy farms_update on public.farms
    for update to authenticated
    using (owner_id = (select auth.uid()))
    with check (owner_id = (select auth.uid()));

-- farm_members
create policy members_select on public.farm_members
    for select to authenticated
    using (public.is_member(farm_id)
           or user_id = (select auth.uid()));

create policy members_insert on public.farm_members
    for insert to authenticated
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));

create policy members_update on public.farm_members
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire']))
    with check (public.has_role(farm_id, array['proprietaire']));

create policy members_delete on public.farm_members
    for delete to authenticated
    using (public.has_role(farm_id, array['proprietaire']));

-- farm_invitations : gérées par propriétaire et gestionnaire
create policy invitations_all on public.farm_invitations
    for all to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']))
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));

-- suppliers / customers : P, G, C lisent ; P, G écrivent (clients : C aussi)
create policy suppliers_read on public.suppliers
    for select to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire','comptable']));
create policy suppliers_write on public.suppliers
    for insert to authenticated
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));
create policy suppliers_update on public.suppliers
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']))
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));

create policy customers_read on public.customers
    for select to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire','comptable']));
create policy customers_write on public.customers
    for insert to authenticated
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire','comptable']));
create policy customers_update on public.customers
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire','comptable']))
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire','comptable']));

-- batches : tous lisent ; P et G écrivent
create policy batches_read on public.batches
    for select to authenticated
    using (public.is_member(farm_id));
create policy batches_insert on public.batches
    for insert to authenticated
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));
create policy batches_update on public.batches
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']))
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));

-- feeds : tous lisent (noms et poids, pas de prix) ; P et G écrivent
create policy feeds_read on public.feeds
    for select to authenticated
    using (public.is_member(farm_id));
create policy feeds_write on public.feeds
    for insert to authenticated
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));
create policy feeds_update on public.feeds
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']))
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));

-- daily_logs
create policy logs_read on public.daily_logs
    for select to authenticated
    using (public.is_member(farm_id));

create policy logs_insert on public.daily_logs
    for insert to authenticated
    with check (created_by = (select auth.uid())
                and public.has_role(farm_id,
                    array['proprietaire','gestionnaire','ouvrier']));

create policy logs_update on public.daily_logs
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire'])
           or (created_by = (select auth.uid())
               and log_date = current_date
               and public.has_role(farm_id, array['ouvrier'])))
    with check (public.has_role(farm_id,
        array['proprietaire','gestionnaire','ouvrier']));

-- accounting_journal : jamais de UPDATE/DELETE
create policy journal_read on public.accounting_journal
    for select to authenticated
    using (public.has_role(farm_id,
        array['proprietaire','gestionnaire','comptable']));

create policy journal_insert on public.accounting_journal
    for insert to authenticated
    with check (created_by = (select auth.uid())
                and public.has_role(farm_id,
                    array['proprietaire','gestionnaire','comptable']));

revoke update, delete on public.accounting_journal
    from anon, authenticated;

-- feed_stock_movements
create policy feed_mov_read on public.feed_stock_movements
    for select to authenticated
    using (public.has_role(farm_id,
        array['proprietaire','gestionnaire','comptable']));
create policy feed_mov_insert on public.feed_stock_movements
    for insert to authenticated
    with check (created_by = (select auth.uid())
                and public.has_role(farm_id,
                    array['proprietaire','gestionnaire']));

-- tools_equipment
create policy tools_read on public.tools_equipment
    for select to authenticated
    using (public.has_role(farm_id,
        array['proprietaire','gestionnaire','comptable']));
create policy tools_insert on public.tools_equipment
    for insert to authenticated
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));
create policy tools_update on public.tools_equipment
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']))
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));

-- sales / payments
create policy sales_read on public.sales
    for select to authenticated
    using (public.has_role(farm_id,
        array['proprietaire','gestionnaire','comptable']));
create policy sales_insert on public.sales
    for insert to authenticated
    with check (public.has_role(farm_id,
        array['proprietaire','gestionnaire','comptable']));
create policy sales_update on public.sales
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']))
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));

create policy payments_read on public.payments
    for select to authenticated
    using (public.has_role(farm_id,
        array['proprietaire','gestionnaire','comptable']));
create policy payments_insert on public.payments
    for insert to authenticated
    with check (public.has_role(farm_id,
        array['proprietaire','gestionnaire','comptable']));

-- santé
create policy health_plans_read on public.health_plans
    for select to authenticated
    using (public.is_member(farm_id));
create policy health_plans_write on public.health_plans
    for insert to authenticated
    with check (public.has_role(farm_id,
        array['proprietaire','gestionnaire','veterinaire']));
create policy health_plans_update on public.health_plans
    for update to authenticated
    using (public.has_role(farm_id,
        array['proprietaire','gestionnaire','veterinaire']))
    with check (public.has_role(farm_id,
        array['proprietaire','gestionnaire','veterinaire']));

create policy health_logs_read on public.health_logs
    for select to authenticated
    using (public.has_role(farm_id,
        array['proprietaire','gestionnaire','veterinaire']));
create policy health_logs_insert on public.health_logs
    for insert to authenticated
    with check (public.has_role(farm_id,
        array['proprietaire','gestionnaire','veterinaire']));

-- weighings : P, G, V, O lisent ; P, G, O écrivent
create policy weighings_read on public.weighings
    for select to authenticated
    using (public.is_member(farm_id));
create policy weighings_write on public.weighings
    for insert to authenticated
    with check (public.has_role(farm_id,
        array['proprietaire','gestionnaire','ouvrier']));

-- alerts : tous les membres lisent ; écriture par les fonctions/cron
create policy alerts_read on public.alerts
    for select to authenticated
    using (public.is_member(farm_id));

-- reports : bilans financiers → P, G, C
create policy reports_read on public.reports
    for select to authenticated
    using (public.has_role(farm_id,
        array['proprietaire','gestionnaire','comptable']));

-- ai_proposals : chacun voit les siennes
create policy proposals_own on public.ai_proposals
    for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid())
                and public.is_member(farm_id));

-- ai_audit_logs : insertion par l'utilisateur connecté, lecture propriétaire
create policy audit_add on public.ai_audit_logs
    for insert to authenticated
    with check (user_id = (select auth.uid())
                and public.is_member(farm_id));
create policy audit_read on public.ai_audit_logs
    for select to authenticated
    using (public.has_role(farm_id, array['proprietaire']));

-- period_closures : lecture membres, écriture propriétaire
create policy closures_read on public.period_closures
    for select to authenticated
    using (public.is_member(farm_id));
create policy closures_insert on public.period_closures
    for insert to authenticated
    with check (public.has_role(farm_id, array['proprietaire']));

-- =====================================================================
-- 4. VUES DE CALCUL (security_invoker : RLS de l'utilisateur appliquée)
-- =====================================================================

-- Solde de caisse courant par écriture
create view public.v_journal_balance
with (security_invoker = true) as
select j.*,
    f.opening_balance + sum(
        case when j.direction = 'recette' then j.amount
             else -j.amount end
    ) over (
        partition by j.farm_id
        order by j.entry_date, j.created_at, j.id
        rows between unbounded preceding and current row
    ) as balance
from public.accounting_journal j
join public.farms f on f.id = j.farm_id;

-- Mortalité par bande
create view public.v_batch_mortality
with (security_invoker = true) as
select b.id as batch_id, b.farm_id, b.initial_count,
    coalesce(sum(d.dead_morning + d.dead_evening), 0) as dead_total,
    round(100.0 * coalesce(sum(d.dead_morning + d.dead_evening), 0)
        / b.initial_count, 2) as mortality_pct
from public.batches b
left join public.daily_logs d on d.batch_id = b.id
group by b.id, b.farm_id, b.initial_count;

-- Stock d'aliment : entrées - pertes - consommations du registre
create view public.v_feed_stock
with (security_invoker = true) as
select f.farm_id, f.id as feed_id, f.name, f.bag_weight_kg,
    coalesce((select sum(
            case when m.kind = 'perte' then -m.quantity_kg
                 when m.kind = 'ajustement' then m.quantity_kg
                 else m.quantity_kg end)
        from public.feed_stock_movements m
        where m.feed_id = f.id), 0)
    - coalesce((select sum(d.feed_kg)
        from public.daily_logs d
        where d.feed_id = f.id), 0) as stock_kg,
    (select case when sum(m.quantity_kg) > 0
            then round(sum(m.total_price)::numeric / sum(m.quantity_kg))
            else null end
        from public.feed_stock_movements m
        where m.feed_id = f.id
          and m.kind = 'entree_achat'
          and m.total_price > 0) as price_per_kg
from public.feeds f;

-- Effectif présent par bande (morts cumulés ; les sorties sont gérées à la clôture)
create view public.v_batch_effectif
with (security_invoker = true) as
select b.id as batch_id, b.farm_id, b.code, b.kind, b.status,
    b.initial_count,
    coalesce(sum(d.dead_morning + d.dead_evening), 0) as dead_total,
    b.initial_count - coalesce(sum(d.dead_morning + d.dead_evening), 0)
        as effectif_present
from public.batches b
left join public.daily_logs d on d.batch_id = b.id
group by b.id, b.farm_id, b.code, b.kind, b.status, b.initial_count;

-- =====================================================================
-- 5. FONCTIONS MÉTIER (RPC)
-- =====================================================================

-- Création de ferme + propriétaire en une transaction
create or replace function public.create_farm(
    p_name text,
    p_location text default null,
    p_currency text default 'XOF',
    p_eggs_per_tray int default 30,
    p_opening_balance bigint default 0,
    p_opening_balance_date date default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
    if auth.uid() is null then
        raise exception 'Connexion requise';
    end if;
    if coalesce(trim(p_name), '') = '' then
        raise exception 'Nom de ferme obligatoire';
    end if;
    insert into public.farms
        (name, location, owner_id, currency, eggs_per_tray,
         opening_balance, opening_balance_date)
    values (trim(p_name), p_location, auth.uid(), p_currency,
            p_eggs_per_tray, p_opening_balance, p_opening_balance_date)
    returning id into v_id;

    insert into public.farm_members (farm_id, user_id, role, status)
    values (v_id, auth.uid(), 'proprietaire', 'active');
    return v_id;
end $$;

revoke execute on function public.create_farm(text, text, text, int, bigint, date)
    from public, anon;
grant execute on function public.create_farm(text, text, text, int, bigint, date)
    to authenticated;

-- Accepter une invitation (l'utilisateur connecté rejoint la ferme)
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_inv public.farm_invitations;
begin
    if auth.uid() is null then
        raise exception 'Connexion requise';
    end if;
    select * into v_inv from public.farm_invitations
    where token = p_token
      and accepted_at is null
      and expires_at > now()
    for update;
    if not found then
        raise exception 'Invitation invalide ou expirée';
    end if;
    if lower(v_inv.email) <> lower(
        (select email from auth.users where id = auth.uid())) then
        raise exception 'Cette invitation est destinée à une autre adresse';
    end if;
    insert into public.farm_members (farm_id, user_id, role, status)
    values (v_inv.farm_id, auth.uid(), v_inv.role, 'active')
    on conflict (farm_id, user_id) do update
        set role = excluded.role, status = 'active';
    update public.farm_invitations set accepted_at = now()
    where id = v_inv.id;
    return v_inv.farm_id;
end $$;

revoke execute on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;

-- Saisie / complément du registre journalier (idempotent par batch+date)
create or replace function public.upsert_daily_log(
    p_op uuid,
    p_farm uuid,
    p_batch uuid,
    p_date date,
    p_dead_morning int default 0,
    p_dead_evening int default 0,
    p_feed_id uuid default null,
    p_feed_kg numeric default 0,
    p_water_l numeric default null,
    p_eggs_collected int default 0,
    p_eggs_broken int default 0,
    p_note text default null
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare v_id uuid;
begin
    if not public.has_role(p_farm,
        array['proprietaire','gestionnaire','ouvrier']) then
        raise exception 'Rôle insuffisant pour le registre';
    end if;
    if p_date is null or p_date > current_date then
        raise exception 'Date invalide';
    end if;
    if p_eggs_broken > p_eggs_collected then
        raise exception 'Plus d''oeufs cassés que collectés';
    end if;
    if not exists (select 1 from public.batches b
                   where b.id = p_batch and b.farm_id = p_farm
                     and b.status = 'active'
                     and p_date >= b.arrival_date) then
        raise exception 'Bande introuvable, clôturée ou date avant l''arrivée';
    end if;

    -- RG02 : les morts cumulés ne dépassent jamais la quantité initiale
    declare
        v_existing int;
        v_dead int;
        v_initial int;
    begin
        select coalesce(dead_morning + dead_evening, 0) into v_existing
        from public.daily_logs
        where batch_id = p_batch and log_date = p_date;
        select coalesce(sum(dead_morning + dead_evening), 0) into v_dead
        from public.daily_logs where batch_id = p_batch;
        select initial_count into v_initial from public.batches
        where id = p_batch;
        if v_dead - coalesce(v_existing, 0)
           + p_dead_morning + p_dead_evening > v_initial then
            raise exception 'Mortalité supérieure à l''effectif de la bande';
        end if;
    end;

    insert into public.daily_logs
        (id, farm_id, batch_id, log_date,
         dead_morning, dead_evening, feed_id, feed_kg, water_l,
         eggs_collected, eggs_broken, note)
    values (p_op, p_farm, p_batch, p_date,
            p_dead_morning, p_dead_evening, p_feed_id, p_feed_kg, p_water_l,
            p_eggs_collected, p_eggs_broken, p_note)
    on conflict (batch_id, log_date) do update set
        dead_morning = excluded.dead_morning,
        dead_evening = excluded.dead_evening,
        feed_id = excluded.feed_id,
        feed_kg = excluded.feed_kg,
        water_l = excluded.water_l,
        eggs_collected = excluded.eggs_collected,
        eggs_broken = excluded.eggs_broken,
        note = excluded.note
    returning id into v_id;
    return v_id;
end $$;

revoke execute on function public.upsert_daily_log(uuid, uuid, uuid, date,
    int, int, uuid, numeric, numeric, int, int, text) from public, anon;
grant execute on function public.upsert_daily_log(uuid, uuid, uuid, date,
    int, int, uuid, numeric, numeric, int, int, text) to authenticated;

-- Écriture comptable manuelle (recette ou dépense) — idempotent par p_op
create or replace function public.record_journal_entry(
    p_op uuid,
    p_farm uuid,
    p_date date,
    p_label text,
    p_category text,
    p_direction text,
    p_amount bigint,
    p_method text default 'especes',
    p_batch uuid default null,
    p_attachment text default null
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare v_id uuid;
begin
    if not public.has_role(p_farm,
        array['proprietaire','gestionnaire','comptable']) then
        raise exception 'Rôle insuffisant pour la comptabilité';
    end if;
    if p_direction not in ('recette','depense') then
        raise exception 'Direction invalide';
    end if;
    if p_amount is null or p_amount <= 0 then
        raise exception 'Montant invalide';
    end if;
    if coalesce(trim(p_label), '') = '' then
        raise exception 'Libellé obligatoire';
    end if;

    insert into public.accounting_journal
        (id, farm_id, batch_id, entry_date, label, category,
         direction, amount, payment_method, attachment_path)
    values (p_op, p_farm, p_batch, p_date, trim(p_label), p_category,
            p_direction, p_amount, p_method, p_attachment)
    on conflict (id) do nothing
    returning id into v_id;
    return v_id;
end $$;

revoke execute on function public.record_journal_entry(uuid, uuid, date,
    text, text, text, bigint, text, uuid, text) from public, anon;
grant execute on function public.record_journal_entry(uuid, uuid, date,
    text, text, text, bigint, text, uuid, text) to authenticated;

-- Achat d'aliment : mouvement de stock + dépense dans la même transaction
create or replace function public.record_feed_purchase(
    p_op uuid,
    p_farm uuid,
    p_feed uuid,
    p_date date,
    p_bags int,
    p_unit_price bigint,
    p_paid bigint,
    p_supplier uuid default null,
    p_method text default 'especes'
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
    v_feed public.feeds;
    v_total bigint;
    v_kg numeric;
    v_feed_name text;
begin
    if not public.has_role(p_farm, array['proprietaire','gestionnaire']) then
        raise exception 'Rôle insuffisant';
    end if;
    select * into v_feed from public.feeds
    where id = p_feed and farm_id = p_farm;
    if not found then
        raise exception 'Aliment introuvable';
    end if;
    if p_bags is null or p_bags <= 0 or p_unit_price is null
       or p_unit_price <= 0 or p_paid is null or p_paid < 0 then
        raise exception 'Valeurs d''achat invalides';
    end if;

    v_total := p_bags * p_unit_price;
    if p_paid > v_total then
        raise exception 'Montant payé supérieur au total';
    end if;
    v_kg := p_bags * v_feed.bag_weight_kg;
    v_feed_name := v_feed.name;

    insert into public.feed_stock_movements
        (id, farm_id, feed_id, move_date, kind, bags, quantity_kg,
         total_price, amount_paid, supplier_id)
    values (p_op, p_farm, p_feed, p_date, 'entree_achat',
            p_bags, v_kg, v_total, p_paid, p_supplier)
    on conflict (id) do nothing;
    if not found then
        return p_op; -- déjà traité (retry idempotent)
    end if;

    if p_paid > 0 then
        insert into public.accounting_journal
            (id, farm_id, entry_date, label, category, direction,
             amount, payment_method)
        values (p_op, p_farm, p_date,
                'Achat d''aliment : ' || v_feed_name || ' (' || p_bags
                    || ' sacs)',
                'aliment', 'depense', p_paid, p_method);
    end if;
    return p_op;
end $$;

revoke execute on function public.record_feed_purchase(uuid, uuid, uuid, date,
    int, bigint, bigint, uuid, text) from public, anon;
grant execute on function public.record_feed_purchase(uuid, uuid, uuid, date,
    int, bigint, bigint, uuid, text) to authenticated;

-- Autre mouvement de stock (perte, retour, ajustement) — pas de caisse pour perte
create or replace function public.record_stock_movement(
    p_op uuid,
    p_farm uuid,
    p_feed uuid,
    p_date date,
    p_kind text,
    p_kg numeric,
    p_reason text default null
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
begin
    if not public.has_role(p_farm, array['proprietaire','gestionnaire']) then
        raise exception 'Rôle insuffisant';
    end if;
    if p_kind not in ('perte','retour','ajustement') then
        raise exception 'Type de mouvement invalide';
    end if;
    if p_kind = 'perte' and coalesce(trim(p_reason), '') = '' then
        raise exception 'Motif obligatoire pour une perte';
    end if;
    insert into public.feed_stock_movements
        (id, farm_id, feed_id, move_date, kind, quantity_kg, reason)
    values (p_op, p_farm, p_feed, p_date, p_kind, p_kg, p_reason)
    on conflict (id) do nothing;
    return p_op;
end $$;

revoke execute on function public.record_stock_movement(uuid, uuid, uuid, date,
    text, numeric, text) from public, anon;
grant execute on function public.record_stock_movement(uuid, uuid, uuid, date,
    text, numeric, text) to authenticated;

-- Achat d'outil : fiche équipement + dépense dans la même transaction
create or replace function public.record_tool_purchase(
    p_op uuid,
    p_farm uuid,
    p_name text,
    p_quantity int,
    p_unit_price bigint,
    p_date date,
    p_condition text default 'neuf',
    p_useful_months int default null,
    p_supplier uuid default null,
    p_paid bigint default null,
    p_method text default 'especes'
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
    v_paid bigint;
    v_total bigint;
    v_id uuid;
begin
    if not public.has_role(p_farm, array['proprietaire','gestionnaire']) then
        raise exception 'Rôle insuffisant';
    end if;
    if p_quantity is null or p_quantity <= 0 or p_unit_price is null
       or p_unit_price < 0 then
        raise exception 'Valeurs invalides';
    end if;
    v_total := p_quantity * p_unit_price;
    v_paid := coalesce(p_paid, v_total);
    if v_paid < 0 or v_paid > v_total then
        raise exception 'Montant payé invalide';
    end if;

    insert into public.tools_equipment
        (id, farm_id, name, quantity, unit_price, total_price, condition,
         purchase_date, useful_months, supplier_id)
    values (p_op, p_farm, trim(p_name), p_quantity, p_unit_price, v_total,
            p_condition, p_date, p_useful_months, p_supplier)
    on conflict (id) do nothing
    returning id into v_id;
    if v_id is null then
        return p_op;
    end if;

    if v_paid > 0 then
        insert into public.accounting_journal
            (id, farm_id, entry_date, label, category, direction,
             amount, payment_method)
        values (p_op, p_farm, p_date,
                'Achat d''outillage : ' || trim(p_name),
                'outillage', 'depense', v_paid, p_method);
        update public.tools_equipment set journal_id = p_op where id = p_op;
    end if;
    return p_op;
end $$;

revoke execute on function public.record_tool_purchase(uuid, uuid, text, int,
    bigint, date, text, int, uuid, bigint, text) from public, anon;
grant execute on function public.record_tool_purchase(uuid, uuid, text, int,
    bigint, date, text, int, uuid, bigint, text) to authenticated;

-- Vente : crée la vente ; si payé > 0, encaissement + recette
create or replace function public.record_sale(
    p_op uuid,
    p_farm uuid,
    p_customer uuid,
    p_batch uuid,
    p_date date,
    p_product text,
    p_qty numeric,
    p_price bigint,
    p_paid bigint,
    p_due date default null,
    p_method text default 'especes'
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
    v_total bigint;
    v_id uuid;
begin
    if not public.has_role(p_farm,
        array['proprietaire','gestionnaire','comptable']) then
        raise exception 'Rôle insuffisant';
    end if;
    if p_qty is null or p_qty <= 0 or p_price is null or p_price <= 0 then
        raise exception 'Quantité ou prix invalide';
    end if;
    if p_paid is null or p_paid < 0 then
        raise exception 'Montant reçu invalide';
    end if;
    v_total := round(p_qty * p_price);
    if p_paid > v_total then
        raise exception 'Montant reçu supérieur au total';
    end if;

    insert into public.sales
        (id, farm_id, customer_id, batch_id, sale_date, product,
         quantity, unit_price, total, due_date)
    values (p_op, p_farm, p_customer, p_batch, p_date, p_product,
            p_qty, p_price, v_total, p_due)
    on conflict (id) do nothing
    returning id into v_id;
    if v_id is null then
        return p_op;
    end if;

    if p_paid > 0 then
        perform public.record_payment(p_op, p_op, p_paid, p_date, p_method);
    end if;
    return p_op;
end $$;

revoke execute on function public.record_sale(uuid, uuid, uuid, uuid, date,
    text, numeric, bigint, bigint, date, text) from public, anon;
grant execute on function public.record_sale(uuid, uuid, uuid, uuid, date,
    text, numeric, bigint, bigint, date, text) to authenticated;

-- Encaissement (total ou partiel) d'une vente à crédit
create or replace function public.record_payment(
    p_op uuid,
    p_sale uuid,
    p_amount bigint,
    p_date date,
    p_method text default 'especes'
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
    v_sale public.sales;
    v_paid bigint;
begin
    if p_amount is null or p_amount <= 0 then
        raise exception 'Montant invalide';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(p_sale::text, 0));
    if exists (select 1 from public.payments where id = p_op) then
        return p_op;
    end if;
    select * into v_sale from public.sales where id = p_sale;
    if not found or v_sale.cancelled_at is not null then
        raise exception 'Vente introuvable ou annulée';
    end if;
    if not public.has_role(v_sale.farm_id,
        array['proprietaire','gestionnaire','comptable']) then
        raise exception 'Rôle insuffisant';
    end if;
    select coalesce(sum(p.amount), 0) into v_paid
    from public.payments p
    where p.sale_id = p_sale
      and not exists (select 1 from public.accounting_journal r
                      where r.reverses_id = p.journal_id);
    if v_paid + p_amount > v_sale.total then
        raise exception 'Montant supérieur au reste dû';
    end if;

    insert into public.accounting_journal
        (id, farm_id, entry_date, label, category, direction, amount,
         payment_method)
    values (p_op, v_sale.farm_id, p_date,
            'Encaissement : ' || v_sale.product,
            'vente_' || v_sale.product, 'recette', p_amount, p_method);

    insert into public.payments
        (id, farm_id, sale_id, journal_id, amount, payment_method, paid_at)
    values (p_op, v_sale.farm_id, p_sale, p_op, p_amount, p_method, p_date);
    return p_op;
end $$;

revoke execute on function public.record_payment(uuid, uuid, bigint, date,
    text) from public, anon;
grant execute on function public.record_payment(uuid, uuid, bigint, date,
    text) to authenticated;

-- Annulation d'écriture : écriture inverse, motif obligatoire, jamais de delete
create or replace function public.cancel_entry(
    p_op uuid,
    p_entry uuid,
    p_reason text
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare e public.accounting_journal;
begin
    select * into e from public.accounting_journal where id = p_entry;
    if not found then
        raise exception 'Écriture introuvable';
    end if;
    if not public.has_role(e.farm_id,
        array['proprietaire','gestionnaire','comptable']) then
        raise exception 'Rôle insuffisant';
    end if;
    if e.reverses_id is not null then
        raise exception 'Une annulation ne s''annule pas';
    end if;
    if exists (select 1 from public.accounting_journal r
               where r.reverses_id = e.id) then
        raise exception 'Écriture déjà annulée';
    end if;
    if coalesce(trim(p_reason), '') = '' then
        raise exception 'Motif obligatoire';
    end if;
    insert into public.accounting_journal
        (id, farm_id, batch_id, entry_date, label, category, direction,
         amount, payment_method, reverses_id, reason)
    values (p_op, e.farm_id, e.batch_id, current_date,
            'Annulation : ' || e.label, e.category,
            case e.direction when 'recette' then 'depense'
                             else 'recette' end,
            e.amount, e.payment_method, e.id, trim(p_reason));
    return p_op;
end $$;

revoke execute on function public.cancel_entry(uuid, uuid, text)
    from public, anon;
grant execute on function public.cancel_entry(uuid, uuid, text)
    to authenticated;

-- Soin vétérinaire : fiche santé + dépense optionnelle en une transaction
create or replace function public.record_health_event(
    p_op uuid,
    p_farm uuid,
    p_batch uuid,
    p_date date,
    p_kind text,
    p_product text,
    p_plan uuid default null,
    p_lot text default null,
    p_expiry date default null,
    p_quantity text default null,
    p_withdrawal date default null,
    p_cost bigint default 0,
    p_performed_by text default null,
    p_notes text default null
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare v_id uuid;
begin
    if not public.has_role(p_farm,
        array['proprietaire','gestionnaire','veterinaire']) then
        raise exception 'Rôle insuffisant';
    end if;
    if p_kind not in ('vaccin','traitement','vitamine','desinfection') then
        raise exception 'Type de soin invalide';
    end if;
    if coalesce(trim(p_product), '') = '' then
        raise exception 'Produit obligatoire';
    end if;
    if p_expiry is not null and p_expiry < p_date then
        raise exception 'Produit périmé';
    end if;
    if p_cost is not null and p_cost < 0 then
        raise exception 'Coût invalide';
    end if;

    insert into public.health_logs
        (id, farm_id, batch_id, plan_id, done_at, kind, product,
         lot_number, expiry_date, quantity, withdrawal_until, cost,
         performed_by, notes)
    values (p_op, p_farm, p_batch, p_plan, p_date, p_kind, trim(p_product),
            p_lot, p_expiry, p_quantity, p_withdrawal,
            coalesce(p_cost, 0), p_performed_by, p_notes)
    on conflict (id) do nothing
    returning id into v_id;
    if v_id is null then
        return p_op;
    end if;

    if p_plan is not null then
        update public.health_plans set status = 'fait'
        where id = p_plan and farm_id = p_farm;
    end if;
    if coalesce(p_cost, 0) > 0 then
        insert into public.accounting_journal
            (id, farm_id, batch_id, entry_date, label, category,
             direction, amount, payment_method)
        values (gen_random_uuid(), p_farm, p_batch, p_date,
                'Soin : ' || trim(p_product), 'veterinaire',
                'depense', p_cost, 'especes');
    end if;
    return p_op;
end $$;

revoke execute on function public.record_health_event(uuid, uuid, uuid, date,
    text, text, uuid, text, date, text, date, bigint, text, text)
    from public, anon;
grant execute on function public.record_health_event(uuid, uuid, uuid, date,
    text, text, uuid, text, date, text, date, bigint, text, text)
    to authenticated;

-- Clôture de bande : propriétaire uniquement, effectif justifié
create or replace function public.close_batch(
    p_batch uuid,
    p_sold int default 0,
    p_reformed int default 0,
    p_reason text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
    b public.batches;
    v_dead int;
begin
    select * into b from public.batches where id = p_batch for update;
    if not found then
        raise exception 'Bande introuvable';
    end if;
    if not public.has_role(b.farm_id, array['proprietaire']) then
        raise exception 'Seul le propriétaire peut clôturer une bande';
    end if;
    if b.status <> 'active' then
        raise exception 'Bande déjà clôturée';
    end if;
    select coalesce(sum(dead_morning + dead_evening), 0)
        into v_dead
    from public.daily_logs where batch_id = p_batch;
    if v_dead + coalesce(p_sold, 0) + coalesce(p_reformed, 0)
       <> b.initial_count then
        raise exception 'Effectif non justifié : morts %, vendus %, réformés %',
            v_dead, coalesce(p_sold, 0), coalesce(p_reformed, 0);
    end if;
    perform set_config('app.batch_admin', 'on', true);
    update public.batches
    set status = 'terminee', closed_at = current_date,
        close_reason = p_reason
    where id = p_batch;
end $$;

revoke execute on function public.close_batch(uuid, int, int, text)
    from public, anon;
grant execute on function public.close_batch(uuid, int, int, text)
    to authenticated;

-- Réouverture de bande clôturée : propriétaire, motif obligatoire
create or replace function public.reopen_batch(p_batch uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare b public.batches;
begin
    select * into b from public.batches where id = p_batch for update;
    if not found then
        raise exception 'Bande introuvable';
    end if;
    if not public.has_role(b.farm_id, array['proprietaire']) then
        raise exception 'Seul le propriétaire peut rouvrir une bande';
    end if;
    if b.status = 'active' then
        raise exception 'Bande déjà active';
    end if;
    if coalesce(trim(p_reason), '') = '' then
        raise exception 'Motif obligatoire';
    end if;
    perform set_config('app.batch_admin', 'on', true);
    update public.batches
    set status = 'active', closed_at = null
    where id = p_batch;
end $$;

revoke execute on function public.reopen_batch(uuid, text) from public, anon;
grant execute on function public.reopen_batch(uuid, text) to authenticated;

-- Clôture de période comptable
create or replace function public.close_period(
    p_farm uuid,
    p_until date
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
    if not public.has_role(p_farm, array['proprietaire','comptable']) then
        raise exception 'Rôle insuffisant';
    end if;
    insert into public.period_closures (farm_id, closed_until, closed_by)
    values (p_farm, p_until, auth.uid())
    on conflict (farm_id, closed_until) do nothing;
end $$;

revoke execute on function public.close_period(uuid, date) from public, anon;
grant execute on function public.close_period(uuid, date) to authenticated;

-- Verrouillage des écritures antidatées dans une période clôturée
create or replace function public.block_closed_period()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
    if exists (select 1 from public.period_closures c
               where c.farm_id = new.farm_id
                 and new.entry_date <= c.closed_until) then
        raise exception 'Période clôturée';
    end if;
    return new;
end $$;

create trigger journal_period_lock
    before insert on public.accounting_journal
    for each row execute function public.block_closed_period();

-- Garde-fou : une bande clôturée est en lecture seule (RG04) et le statut
-- ne change que via close_batch / reopen_batch (qui posent app.batch_admin).
create or replace function public.guard_batch_status()
returns trigger
language plpgsql set search_path = ''
as $$
begin
    if current_setting('app.batch_admin', true) = 'on' then
        return new;
    end if;
    if old.status <> 'active'
       or new.status is distinct from old.status then
        raise exception 'Bande clôturée : lecture seule';
    end if;
    return new;
end $$;

create trigger batches_guard
    before update on public.batches
    for each row execute function public.guard_batch_status();

-- =====================================================================
-- 6. LAM.AI — propositions et exécution
-- =====================================================================

-- Créer une bande + dépense d'achat en une transaction
create or replace function public.create_batch_purchase(
    p_op uuid,
    p_farm uuid,
    p_code text,
    p_kind text,
    p_breed text,
    p_arrival date,
    p_age_days int,
    p_count int,
    p_total bigint,
    p_paid bigint,
    p_supplier uuid default null,
    p_method text default 'especes'
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
    v_id uuid;
    v_label text;
begin
    if not public.has_role(p_farm, array['proprietaire','gestionnaire']) then
        raise exception 'Rôle insuffisant';
    end if;
    if coalesce(trim(p_code), '') = '' then
        raise exception 'Code de bande obligatoire';
    end if;
    if p_kind not in ('pondeuses','chair','poussins') then
        raise exception 'Type de bande invalide';
    end if;
    if p_count is null or p_count <= 0 then
        raise exception 'Quantité invalide';
    end if;
    if p_arrival is null or p_arrival > current_date then
        raise exception 'Date d''arrivée invalide';
    end if;
    if p_total is null or p_total < 0 or p_paid is null or p_paid < 0
       or p_paid > p_total then
        raise exception 'Montants invalides';
    end if;

    insert into public.batches
        (id, farm_id, code, kind, breed, arrival_date,
         age_days_at_arrival, initial_count, purchase_total, supplier_id)
    values (p_op, p_farm, trim(p_code), p_kind, p_breed, p_arrival,
            coalesce(p_age_days, 0), p_count, p_total, p_supplier)
    on conflict (id) do nothing
    returning id into v_id;
    if v_id is null then
        return p_op;
    end if;

    if p_paid > 0 then
        v_label := 'Achat de ' || p_count || ' ' ||
            case p_kind when 'pondeuses' then 'pondeuses'
                        when 'chair' then 'poussins de chair'
                        else 'poussins' end ||
            ' (' || trim(p_code) || ')';
        insert into public.accounting_journal
            (id, farm_id, batch_id, entry_date, label, category,
             direction, amount, payment_method)
        values (gen_random_uuid(), p_farm, p_op, p_arrival, v_label,
                'achat_poussins', 'depense', p_paid, p_method);
    end if;
    return p_op;
end $$;

revoke execute on function public.create_batch_purchase(uuid, uuid, text,
    text, text, date, int, int, bigint, bigint, uuid, text)
    from public, anon;
grant execute on function public.create_batch_purchase(uuid, uuid, text,
    text, text, date, int, int, bigint, bigint, uuid, text) to authenticated;

-- Exécution d'une proposition IA confirmée (verrou + expiration + audit)
create or replace function public.execute_proposal(p_id uuid)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
    p public.ai_proposals;
    a jsonb;
    v_result uuid;
begin
    select * into p from public.ai_proposals
    where id = p_id and user_id = (select auth.uid())
    for update;
    if not found or p.status <> 'pending' or p.expires_at < now() then
        raise exception 'Proposition non valable ou expirée';
    end if;
    a := p.arguments;

    case p.tool
        when 'save_daily_log' then
            v_result := public.upsert_daily_log(
                p.id, p.farm_id, (a->>'batch_id')::uuid,
                (a->>'date')::date,
                coalesce((a->>'dead_morning')::int, 0),
                coalesce((a->>'dead_evening')::int, 0),
                nullif(a->>'feed_id','')::uuid,
                coalesce((a->>'feed_kg')::numeric, 0),
                nullif(a->>'water_l','')::numeric,
                coalesce((a->>'eggs_collected')::int, 0),
                coalesce((a->>'eggs_broken')::int, 0),
                a->>'note');
        when 'record_feed_purchase' then
            v_result := public.record_feed_purchase(
                p.id, p.farm_id, (a->>'feed_id')::uuid,
                (a->>'date')::date, (a->>'bags')::int,
                (a->>'unit_price')::bigint, (a->>'amount_paid')::bigint,
                nullif(a->>'supplier_id','')::uuid,
                coalesce(a->>'payment_method','especes'));
        when 'record_expense' then
            v_result := public.record_journal_entry(
                p.id, p.farm_id, (a->>'date')::date, a->>'label',
                coalesce(a->>'category','divers'), 'depense',
                (a->>'amount')::bigint,
                coalesce(a->>'payment_method','especes'),
                nullif(a->>'batch_id','')::uuid, null);
        when 'record_sale' then
            v_result := public.record_sale(
                p.id, p.farm_id, nullif(a->>'customer_id','')::uuid,
                nullif(a->>'batch_id','')::uuid, (a->>'date')::date,
                a->>'product', (a->>'quantity')::numeric,
                (a->>'unit_price')::bigint, (a->>'amount_paid')::bigint,
                nullif(a->>'due_date','')::date,
                coalesce(a->>'payment_method','especes'));
        when 'record_payment' then
            v_result := public.record_payment(
                p.id, (a->>'sale_id')::uuid, (a->>'amount')::bigint,
                (a->>'date')::date,
                coalesce(a->>'payment_method','especes'));
        when 'cancel_entry' then
            v_result := public.cancel_entry(
                p.id, (a->>'entry_id')::uuid, a->>'reason');
        when 'record_health_event' then
            v_result := public.record_health_event(
                p.id, p.farm_id, (a->>'batch_id')::uuid,
                (a->>'date')::date, a->>'kind', a->>'product',
                nullif(a->>'plan_id','')::uuid, a->>'lot_number',
                nullif(a->>'expiry_date','')::date, a->>'quantity',
                nullif(a->>'withdrawal_until','')::date,
                coalesce((a->>'cost')::bigint, 0), a->>'performed_by',
                a->>'notes');
        when 'create_batch' then
            v_result := public.create_batch_purchase(
                p.id, p.farm_id, a->>'code', a->>'kind', a->>'breed',
                (a->>'arrival_date')::date,
                coalesce((a->>'age_days_at_arrival')::int, 0),
                (a->>'initial_count')::int,
                coalesce((a->>'purchase_total')::bigint, 0),
                coalesce((a->>'amount_paid')::bigint, 0),
                nullif(a->>'supplier_id','')::uuid,
                coalesce(a->>'payment_method','especes'));
        else
            raise exception 'Outil non pris en charge : %', p.tool;
    end case;

    update public.ai_proposals set status = 'executed' where id = p.id;
    insert into public.ai_audit_logs
        (farm_id, user_id, tool, arguments, result, status)
    values (p.farm_id, p.user_id, p.tool, a,
            jsonb_build_object('id', v_result), 'executed');
    return jsonb_build_object('ok', true, 'id', v_result);
end $$;

revoke execute on function public.execute_proposal(uuid) from public, anon;
grant execute on function public.execute_proposal(uuid) to authenticated;

-- Annulation d'une proposition IA
create or replace function public.cancel_proposal(p_id uuid)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
    update public.ai_proposals set status = 'cancelled'
    where id = p_id and user_id = (select auth.uid())
      and status = 'pending';
end $$;

revoke execute on function public.cancel_proposal(uuid) from public, anon;
grant execute on function public.cancel_proposal(uuid) to authenticated;
