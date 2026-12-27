-- ===== Preuve photo sur les ventes =====
alter table public.sales
    add column if not exists attachment_path text;
