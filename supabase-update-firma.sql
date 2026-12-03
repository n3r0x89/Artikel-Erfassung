-- Firmen-Design (Name, Logo, Farbe) für alle Nutzer: einmalig im Supabase SQL Editor ausführen.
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
