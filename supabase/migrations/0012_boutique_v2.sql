-- ===== 0012 : Boutique v2 — stock automatique + suivi de commande =====

-- 1) place_shop_order décrémente désormais le stock des articles suivis.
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
    v_item_ids uuid[] := '{}';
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
        -- Stock suivi : vérifier la disponibilité avant de vendre
        if exists (
            select 1 from public.shop_items i
            where i.id = v_prod.id and i.stock_qty is not null
        ) then
            if (select i.stock_qty from public.shop_items i where i.id = v_prod.id) < v_qty then
                raise exception 'Stock insuffisant pour %', v_prod.name;
            end if;
        end if;
        v_line := round(v_prod.price * v_qty, 2);
        v_total := v_total + v_line;
        insert into public.shop_order_items
            (order_id, item_id, name, quantity, unit_price, line_total)
        values (v_order, v_prod.id, v_prod.name, v_qty, v_prod.price, v_line);
        v_item_ids := v_item_ids || v_prod.id;
    end loop;

    if v_total = 0 then
        delete from public.shop_orders where id = v_order;
        raise exception 'Aucun article valide dans le panier';
    end if;

    update public.shop_orders set total = v_total, updated_at = now() where id = v_order;

    -- Décrémente le stock des articles suivis
    update public.shop_items i
    set stock_qty = i.stock_qty - x.q
    from (
        select (oi.item_id) as item_id, sum(oi.quantity) as q
        from public.shop_order_items oi
        where oi.order_id = v_order and oi.item_id is not null
        group by oi.item_id
    ) x
    where i.id = x.item_id and i.stock_qty is not null;

    return jsonb_build_object('order_id', v_order, 'total', v_total);
end;
$$;

revoke all on function public.place_shop_order(uuid,text,text,text,text,text,jsonb) from public;
grant execute on function public.place_shop_order(uuid,text,text,text,text,text,jsonb) to anon, authenticated;

-- 2) Suivi de commande public : le client entre son téléphone et voit
--    ses commandes (statut, total, articles) sur cette boutique.
create or replace function public.track_shop_order(
    p_shop uuid,
    p_phone text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_tel text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
begin
    if v_tel = '' then
        return '[]'::jsonb;
    end if;
    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', o.id,
            'status', o.status,
            'total', o.total,
            'created_at', o.created_at,
            'items', (
                select jsonb_agg(jsonb_build_object(
                    'name', oi.name, 'quantity', oi.quantity))
                from public.shop_order_items oi
                where oi.order_id = o.id
            )
        ) order by o.created_at desc)
        from public.shop_orders o
        where o.shop_id = p_shop
          and regexp_replace(o.phone, '\D', '', 'g') = v_tel
        limit 20
    ), '[]'::jsonb);
end;
$$;

revoke all on function public.track_shop_order(uuid,text) from public;
grant execute on function public.track_shop_order(uuid,text) to anon, authenticated;
