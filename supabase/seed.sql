-- =====================================================================
-- Seed de démonstration — À exécuter APRÈS la migration et la création
-- d'un compte utilisateur (dans Supabase Dashboard > Authentication).
-- La ferme de démo est rattachée au premier utilisateur créé.
-- =====================================================================

do $$
declare
    v_user uuid;
    v_farm uuid;
    v_batch uuid;
    v_feed uuid;
    v_cust uuid;
begin
    select id into v_user from auth.users order by created_at limit 1;
    if v_user is null then
        raise notice 'Aucun utilisateur : créez d''abord un compte.';
        return;
    end if;

    -- Ferme de démonstration
    insert into public.farms
        (name, location, owner_id, currency, eggs_per_tray,
         opening_balance, opening_balance_date)
    values ('Ferme Démo LAM', 'Bobo-Dioulasso', v_user, 'XOF', 30,
            500000, current_date - 60)
    on conflict do nothing
    returning id into v_farm;

    if v_farm is null then
        select id into v_farm from public.farms
        where name = 'Ferme Démo LAM';
    end if;

    insert into public.farm_members (farm_id, user_id, role, status)
    values (v_farm, v_user, 'proprietaire', 'active')
    on conflict do nothing;

    -- Aliments
    insert into public.feeds (farm_id, name, bag_weight_kg)
    values (v_farm, 'Provende pondeuse', 50),
           (v_farm, 'Provende croissance', 50),
           (v_farm, 'Aliment démarrage', 40)
    on conflict do nothing;

    select id into v_feed from public.feeds
    where farm_id = v_farm and name = 'Provende pondeuse';

    -- Client comptant
    insert into public.customers (farm_id, name, phone)
    values (v_farm, 'Client comptant', null)
    on conflict do nothing
    returning id into v_cust;
    if v_cust is null then
        select id into v_cust from public.customers
        where farm_id = v_farm and name = 'Client comptant';
    end if;

    -- Bande de démonstration : 1600 poussins à 1 600 000 F
    insert into public.batches
        (farm_id, code, kind, breed, arrival_date, age_days_at_arrival,
         initial_count, purchase_total)
    values (v_farm, 'B-01', 'pondeuses', 'ISA Brown',
            current_date - 45, 1, 1600, 1600000)
    on conflict do nothing
    returning id into v_batch;
    if v_batch is null then
        select id into v_batch from public.batches
        where farm_id = v_farm and code = 'B-01';
    end if;

    -- Achat des poussins (dépense)
    insert into public.accounting_journal
        (id, farm_id, batch_id, entry_date, label, category, direction,
         amount, payment_method)
    values (gen_random_uuid(), v_farm, v_batch, current_date - 45,
            'Achat de 1600 poussins ponte (commande)', 'achat_poussins',
            'depense', 1600000, 'especes')
    on conflict do nothing;

    -- 10 jours de registre de démonstration
    insert into public.daily_logs
        (id, farm_id, batch_id, log_date, dead_morning, dead_evening,
         feed_id, feed_kg, water_l, eggs_collected, eggs_broken, note,
         created_by)
    select gen_random_uuid(), v_farm, v_batch,
           current_date - d,
           case when d <= 3 then 2 else 1 end,
           case when d = 1 then 1 else 0 end,
           v_feed,
           145 + (d % 10),
           320 + (d % 5) * 20,
           case when d <= 7 then 0 else 900 + (d * 13) % 200 end,
           case when d = 2 then 12 else 5 end,
           case when d = 4 then 'Un peu d''agitation le matin' else null end,
           v_user
    from generate_series(1, 10) as d
    on conflict (batch_id, log_date) do nothing;

    -- Quelques écritures
    insert into public.accounting_journal
        (id, farm_id, entry_date, label, category, direction, amount,
         payment_method)
    values
        (gen_random_uuid(), v_farm, current_date - 8,
         'Achat aliment : Provende pondeuse (20 sacs)', 'aliment',
         'depense', 290000, 'especes'),
        (gen_random_uuid(), v_farm, current_date - 3,
         'Vente de 30 plateaux', 'vente_plateaux', 'recette', 75000,
         'mobile_money'),
        (gen_random_uuid(), v_farm, current_date - 1,
         'Vaccin Newcastle', 'veterinaire', 'depense', 45000, 'especes')
    on conflict do nothing;
end $$;
