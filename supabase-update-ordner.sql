-- Ordner für die Artikel-Liste: einmalig im Supabase-Dashboard unter "SQL Editor" ausführen.
create table if not exists public.ordner (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  created_by_email text
);
alter table public.artikel add column if not exists ordner_id uuid references public.ordner(id) on delete set null;

alter table public.ordner enable row level security;
drop policy if exists "ordner lesen" on public.ordner;
drop policy if exists "ordner anlegen" on public.ordner;
drop policy if exists "ordner aendern" on public.ordner;
drop policy if exists "ordner loeschen" on public.ordner;
create policy "ordner lesen"    on public.ordner for select to authenticated using (true);
create policy "ordner anlegen"  on public.ordner for insert to authenticated with check (true);
create policy "ordner aendern"  on public.ordner for update to authenticated using (true) with check (true);
create policy "ordner loeschen" on public.ordner for delete to authenticated using (true);

do $$ begin
  alter publication supabase_realtime add table public.ordner;
exception when duplicate_object then null; end $$;
