-- ===== 0009 : Boutique en ligne (style Neoshop) + taux de ponte auto =====
-- Schéma réellement déployé sur Supabase (vérifié le 2026-… via information_schema).
-- Ce fichier documente l'état cible ; sur une base déjà pourvue, il est un no-op
-- fonctionnel (les objets existent déjà).

-- ---------- Taux de ponte enregistré sur chaque fiche ----------
-- daily_logs.laying_rate : œufs collectés / effectif présent × 100
-- pour les bandes de pondeuses, recalculé par le trigger daily_logs_laying_rate
-- (fonction calc_laying_rate) après chaque insert/update.

alter table public.daily_logs
    add column if not exists laying_rate numeric(5,2);

-- ---------- Boutique ----------

create table if not exists public.shops (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null unique references public.farms(id) on delete cascade,
    name text not null check (char_length(name) between 2 and 80),
    description text check (description is null or char_length(description) <= 500),
    phone text,
    whatsapp text,
    address text,
    logo_path text,
    banner_path text,
    currency text not null default 'FCFA',
    status text not null default 'active' check (status in ('active', 'ferme')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.shop_items (
    id uuid primary key default gen_random_uuid(),
    shop_id uuid not null references public.shops(id) on delete cascade,
    farm_id uuid not null references public.farms(id) on delete cascade,
    name text not null check (char_length(name) between 2 and 120),
    description text check (description is null or char_length(description) <= 500),
    price numeric(12,2) not null check (price >= 0),
    unit_label text not null default 'unité',
    category text,
    image_path text,
    stock_qty numeric check (stock_qty is null or stock_qty >= 0),
    active boolean not null default true,
    sort_order int not null default 0,
    created_at timestamptz not null default now()
);
create index if not exists shop_items_shop_idx on public.shop_items (shop_id, active);
create index if not exists shop_items_farm_idx on public.shop_items (farm_id, active);

create table if not exists public.shop_orders (
    id uuid primary key default gen_random_uuid(),
    farm_id uuid not null references public.farms(id) on delete cascade,
    shop_id uuid not null references public.shops(id) on delete cascade,
    customer_name text not null,
    phone text not null,
    address text,
    note text,
    payment_method text not null default 'livraison'
        check (payment_method in ('especes', 'mobile_money', 'livraison', 'virement')),
    status text not null default 'nouvelle'
        check (status in ('nouvelle', 'confirmee', 'preparee', 'livree', 'annulee')),
    total numeric(12,2) not null check (total >= 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists shop_orders_farm_idx on public.shop_orders (farm_id, created_at desc);
create index if not exists shop_orders_shop_idx on public.shop_orders (shop_id, created_at desc);

create table if not exists public.shop_order_items (
    id uuid primary key default gen_random_uuid(),
    order_id uuid not null references public.shop_orders(id) on delete cascade,
    item_id uuid references public.shop_items(id) on delete set null,
    name text not null,
    quantity numeric not null check (quantity > 0),
    unit_price numeric(12,2) not null check (unit_price >= 0),
    line_total numeric(12,2) not null
);
create index if not exists shop_order_items_order_idx on public.shop_order_items (order_id);

alter table public.shops enable row level security;
alter table public.shop_items enable row level security;
alter table public.shop_orders enable row level security;
alter table public.shop_order_items enable row level security;

-- Lecture publique : boutiques actives + leurs articles actifs
create policy shops_public_read on public.shops
    for select to anon, authenticated
    using (status = 'active');
create policy shops_member_read on public.shops
    for select to authenticated
    using (public.is_member(farm_id));
create policy shops_write on public.shops
    for all to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']))
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));
create policy shops_update on public.shops
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']));
create policy shops_delete on public.shops
    for delete to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']));

create policy shop_items_public_read on public.shop_items
    for select to anon, authenticated
    using (
        active
        and exists (
            select 1 from public.shops s
            where s.id = shop_items.shop_id and s.status = 'active'
        )
    );
create policy shop_items_member_read on public.shop_items
    for select to authenticated
    using (public.is_member(farm_id));
create policy shop_items_write on public.shop_items
    for insert to authenticated
    with check (public.has_role(farm_id, array['proprietaire','gestionnaire']));
create policy shop_items_update on public.shop_items
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']));
create policy shop_items_delete on public.shop_items
    for delete to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']));

-- Commandes : lecture/gestion réservées aux membres de la ferme
create policy shop_orders_member_read on public.shop_orders
    for select to authenticated
    using (public.is_member(farm_id));
create policy shop_orders_member_update on public.shop_orders
    for update to authenticated
    using (public.has_role(farm_id, array['proprietaire','gestionnaire']));
create policy shop_order_items_member_read on public.shop_order_items
    for select to authenticated
    using (
        exists (
            select 1 from public.shop_orders o
            where o.id = shop_order_items.order_id and public.is_member(o.farm_id)
        )
    );
create policy shop_order_items_member_update on public.shop_order_items
    for update to authenticated
    using (
        exists (
            select 1 from public.shop_orders o
            where o.id = shop_order_items.order_id
              and public.has_role(o.farm_id, array['proprietaire','gestionnaire'])
        )
    );

-- Commande publique : prix et total recalculés côté serveur,
-- exécutée en security definer (les anon n'ont aucun droit d'écriture direct).
-- Signature déployée : place_shop_order(p_shop uuid, p_name, p_phone,
--   p_address, p_note, p_method, p_items jsonb) returns jsonb
--   { order_id, total }
create or replace function public.place_shop_order(
    p_shop uuid,
    p_name text,
    p_phone text,
    p_address text,
    p_note text,
    p_method text,
    p_items jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_shop public.shops%rowtype;
    v_item jsonb;
    v_prod record;
    v_order uuid;
    v_total numeric(12,2) := 0;
    v_qty numeric;
    v_line numeric(12,2);
begin
    select * into v_shop from public.shops where id = p_shop;
    if not found or v_shop.status <> 'active' then
        raise exception 'Boutique indisponible';
    end if;
    if p_name is null or btrim(p_name) = '' or p_phone is null or btrim(p_phone) = '' then
        raise exception 'Nom et téléphone requis';
    end if;
    if p_method not in ('especes','mobile_money','livraison','virement') then
        p_method := 'livraison';
    end if;
    if p_items is null or jsonb_array_length(p_items) = 0 then
        raise exception 'Panier vide';
    end if;

    insert into public.shop_orders
        (farm_id, shop_id, customer_name, phone, address, note, payment_method, total)
    values
        (v_shop.farm_id, p_shop, btrim(p_name), btrim(p_phone),
         nullif(btrim(coalesce(p_address,'')),''), nullif(btrim(coalesce(p_note,'')),''),
         p_method, 0)
    returning id into v_order;

    for v_item in select * from jsonb_array_elements(p_items) loop
        v_qty := nullif(v_item->>'quantity','')::numeric;
        if v_qty is null or v_qty <= 0 then continue; end if;
        select id, name, price into v_prod
        from public.shop_items
        where id = (v_item->>'item_id')::uuid
          and shop_id = p_shop and active;
        if not found then continue; end if;
        v_line := round(v_prod.price * v_qty, 2);
        v_total := v_total + v_line;
        insert into public.shop_order_items
            (order_id, item_id, name, quantity, unit_price, line_total)
        values (v_order, v_prod.id, v_prod.name, v_qty, v_prod.price, v_line);
    end loop;

    if v_total = 0 then
        delete from public.shop_orders where id = v_order;
        raise exception 'Aucun article valide dans le panier';
    end if;

    update public.shop_orders set total = v_total, updated_at = now() where id = v_order;
    return jsonb_build_object('order_id', v_order, 'total', v_total);
end;
$$;

revoke all on function public.place_shop_order(uuid,text,text,text,text,text,jsonb) from public;
grant execute on function public.place_shop_order(uuid,text,text,text,text,text,jsonb) to anon, authenticated;

grant select, insert, update, delete on public.shops to authenticated;
grant select on public.shops to anon;
grant select, insert, update, delete on public.shop_items to authenticated;
grant select on public.shop_items to anon;
grant select, update on public.shop_orders to authenticated;
grant select, update on public.shop_order_items to authenticated;

-- ----- Bucket « shop-media » : photos boutique (public en lecture) -----
insert into storage.buckets (id, name, public)
values ('shop-media', 'shop-media', true)
on conflict (id) do nothing;

create policy shop_media_read on storage.objects
    for select to anon, authenticated
    using (bucket_id = 'shop-media');

create policy shop_media_write on storage.objects
    for insert to authenticated
    with check (
        bucket_id = 'shop-media'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );

create policy shop_media_update on storage.objects
    for update to authenticated
    using (
        bucket_id = 'shop-media'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    )
    with check (
        bucket_id = 'shop-media'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );

create policy shop_media_delete on storage.objects
    for delete to authenticated
    using (
        bucket_id = 'shop-media'
        and public.is_member(((storage.foldername(name))[1])::uuid)
    );
