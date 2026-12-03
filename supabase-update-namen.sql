-- Namen: wer hat was erfasst / geändert. Einmalig im Supabase SQL Editor ausführen.
alter table public.artikel add column if not exists created_by_name text;
alter table public.artikel add column if not exists updated_at timestamptz;
alter table public.artikel add column if not exists updated_by_name text;
