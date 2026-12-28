-- ===== 0013 : Articles vedettes de la boutique =====
alter table public.shop_items
    add column if not exists featured boolean not null default false;
