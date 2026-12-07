-- Artikel-Erfassung: einmalig im Supabase-Dashboard unter "SQL Editor" ausführen.
-- Legt Tabelle, Foto-Speicher und Zugriffsregeln an. Zugriff nur für angemeldete Nutzer.

create table if not exists public.artikel (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  ean text,
  artnr text,
  wmm real not null,
  hmm real not null,
  img text not null,
  created_by uuid default auth.uid(),
  created_by_email text,
  extra text
);

-- Für bestehende Installationen: Spalte für das eigene Feld nachrüsten
alter table public.artikel add column if not exists extra text;

alter table public.artikel enable row level security;

drop policy if exists "artikel lesen" on public.artikel;
drop policy if exists "artikel anlegen" on public.artikel;
drop policy if exists "artikel aendern" on public.artikel;
drop policy if exists "artikel loeschen" on public.artikel;
create policy "artikel lesen"    on public.artikel for select to authenticated using (true);
create policy "artikel anlegen"  on public.artikel for insert to authenticated with check (true);
create policy "artikel aendern"  on public.artikel for update to authenticated using (true) with check (true);
create policy "artikel loeschen" on public.artikel for delete to authenticated using (true);

-- Privater Foto-Speicher
insert into storage.buckets (id, name, public) values ('fotos', 'fotos', false)
on conflict (id) do nothing;

drop policy if exists "fotos lesen" on storage.objects;
drop policy if exists "fotos hochladen" on storage.objects;
drop policy if exists "fotos loeschen" on storage.objects;
create policy "fotos lesen"     on storage.objects for select to authenticated using (bucket_id = 'fotos');
create policy "fotos hochladen" on storage.objects for insert to authenticated with check (bucket_id = 'fotos');
create policy "fotos loeschen"  on storage.objects for delete to authenticated using (bucket_id = 'fotos');

-- Namen: wer hat was erfasst / geändert
alter table public.artikel add column if not exists created_by_name text;
alter table public.artikel add column if not exists updated_at timestamptz;
alter table public.artikel add column if not exists updated_by_name text;

-- Ordner für die Liste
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

-- Live-Aktualisierung der Liste
do $$ begin
  alter publication supabase_realtime add table public.artikel;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.ordner;
exception when duplicate_object then null; end $$;

-- Firmen-Design
create table if not exists public.firma (
  id int primary key default 1 check (id = 1),
  name text,
  color text,
  logo text,
  xl boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.firma enable row level security;
drop policy if exists "firma lesen" on public.firma;
drop policy if exists "firma anlegen" on public.firma;
drop policy if exists "firma aendern" on public.firma;
create policy "firma lesen"   on public.firma for select to authenticated using (true);
create policy "firma anlegen" on public.firma for insert to authenticated with check (id = 1);
create policy "firma aendern" on public.firma for update to authenticated using (true) with check (id = 1);

-- Ansichtsfotos ohne Maßstab
alter table public.artikel add column if not exists massstab boolean not null default true;
