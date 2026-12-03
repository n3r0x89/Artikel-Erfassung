-- Einmalig im Supabase SQL Editor ausführen (für das selbst beschriftete Feld)
alter table public.artikel add column if not exists extra text;
