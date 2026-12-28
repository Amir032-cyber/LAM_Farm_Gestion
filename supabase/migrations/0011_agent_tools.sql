-- ===== 0011 : Avicult IA « agent » — nouveaux outils d'action =====
-- Étend execute_proposal() avec :
--   record_revenue        : recette au journal
--   record_stock_movement : perte / retour / ajustement d'aliment
--   upsert_feed           : créer un aliment
--   upsert_product        : créer ou modifier un produit de vente
--   create_shop_item      : ajouter un article à la boutique

create or replace function public.execute_proposal(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    p public.ai_proposals;
    a jsonb;
    v_result uuid;
    v_id uuid;
    v_shop uuid;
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
        when 'record_revenue' then
            v_result := public.record_journal_entry(
                p.id, p.farm_id, (a->>'date')::date, a->>'label',
                coalesce(a->>'category','autre_vente'), 'recette',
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
        when 'record_stock_movement' then
            v_result := public.record_stock_movement(
                p.id, p.farm_id, (a->>'feed_id')::uuid,
                (a->>'date')::date, a->>'kind',
                (a->>'quantity_kg')::numeric, a->>'reason');
        when 'upsert_feed' then
            -- Alimente existant (par nom) ou création
            select id into v_id from public.feeds
            where farm_id = p.farm_id
              and lower(name) = lower(btrim(a->>'name'))
            limit 1;
            if v_id is null then
                insert into public.feeds (farm_id, name, bag_weight_kg)
                values (
                    p.farm_id, btrim(a->>'name'),
                    coalesce((a->>'bag_weight_kg')::numeric, 50))
                returning id into v_id;
            end if;
            v_result := v_id;
        when 'upsert_product' then
            -- Produit de vente : mise à jour si le slug existe, sinon création
            select id into v_id from public.products
            where farm_id = p.farm_id and slug = a->>'slug'
            limit 1;
            if v_id is null then
                insert into public.products
                    (farm_id, slug, label, unit_label, kind,
                     default_price, active, sort_order)
                values (
                    p.farm_id, a->>'slug', a->>'label',
                    coalesce(a->>'unit_label','unité'),
                    coalesce(a->>'kind','autre'),
                    coalesce((a->>'default_price')::bigint, 0),
                    coalesce((a->>'active')::boolean, true),
                    coalesce((a->>'sort_order')::int, 99))
                returning id into v_id;
            else
                update public.products set
                    label = coalesce(a->>'label', label),
                    unit_label = coalesce(a->>'unit_label', unit_label),
                    default_price = coalesce(
                        (a->>'default_price')::bigint, default_price),
                    active = coalesce((a->>'active')::boolean, active)
                where id = v_id;
            end if;
            v_result := v_id;
        when 'create_shop_item' then
            select id into v_shop from public.shops
            where farm_id = p.farm_id limit 1;
            if v_shop is null then
                raise exception 'Aucune boutique pour cette ferme';
            end if;
            insert into public.shop_items
                (shop_id, farm_id, name, description, price,
                 unit_label, category, stock_qty, active)
            values (
                v_shop, p.farm_id, a->>'name',
                nullif(a->>'description',''),
                coalesce((a->>'price')::numeric, 0),
                coalesce(a->>'unit_label','unité'),
                nullif(a->>'category',''),
                nullif(a->>'stock_qty','')::numeric,
                coalesce((a->>'active')::boolean, true))
            returning id into v_result;
        else
            raise exception 'Outil non pris en charge : %', p.tool;
    end case;

    update public.ai_proposals set status = 'executed' where id = p.id;
    insert into public.ai_audit_logs
        (farm_id, user_id, tool, arguments, result, status)
    values (p.farm_id, p.user_id, p.tool, a,
            jsonb_build_object('id', v_result), 'executed');
    return jsonb_build_object('ok', true, 'id', v_result);
end;
$$;
