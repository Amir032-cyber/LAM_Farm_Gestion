-- ===== 0014 : Avis clients sur les commandes boutique =====

alter table public.shop_orders
    add column if not exists rating smallint
        check (rating between 1 and 5),
    add column if not exists rated_at timestamptz;

-- Le client note sa commande livrée (une seule fois, téléphone vérifié).
create or replace function public.rate_shop_order(
    p_order uuid,
    p_phone text,
    p_rating int
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_tel text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
    v_order public.shop_orders%rowtype;
begin
    if p_rating is null or p_rating < 1 or p_rating > 5 then
        raise exception 'Note invalide (1 à 5)';
    end if;
    select * into v_order from public.shop_orders where id = p_order;
    if not found then
        raise exception 'Commande introuvable';
    end if;
    if regexp_replace(v_order.phone, '\D', '', 'g') <> v_tel then
        raise exception 'Numéro incorrect';
    end if;
    if v_order.status <> 'livree' then
        raise exception 'Seule une commande livrée peut être notée';
    end if;
    if v_order.rating is not null then
        raise exception 'Commande déjà notée';
    end if;
    update public.shop_orders
    set rating = p_rating, rated_at = now(), updated_at = now()
    where id = p_order;
    return jsonb_build_object('ok', true, 'rating', p_rating);
end;
$$;

revoke all on function public.rate_shop_order(uuid,text,int) from public;
grant execute on function public.rate_shop_order(uuid,text,int) to anon, authenticated;

-- Note moyenne publique d'une boutique (pour l'affichage vitrine).
create or replace function public.shop_rating(p_shop uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_avg numeric;
    v_count int;
begin
    select avg(rating), count(*) into v_avg, v_count
    from public.shop_orders
    where shop_id = p_shop and rating is not null;
    return jsonb_build_object(
        'avg', round(coalesce(v_avg, 0), 1),
        'count', coalesce(v_count, 0)
    );
end;
$$;

revoke all on function public.shop_rating(uuid) from public;
grant execute on function public.shop_rating(uuid) to anon, authenticated;

-- track_shop_order expose aussi la note pour proposer l'avis client.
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
            'rating', o.rating,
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
