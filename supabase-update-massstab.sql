-- Einmalig im Supabase SQL Editor ausführen: Ansichtsfotos ohne Maßstab
alter table public.artikel add column if not exists massstab boolean not null default true;
