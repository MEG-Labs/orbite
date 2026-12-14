-- ORBITE · Lot 41 · Tour de table (réunion d'équipe : couleurs, fait, à venir)
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code de l'interface.
-- Sans cette migration : pas d'onglet « Tours de table » dans Réunions, pas d'encadré sur l'Accueil; le reste comme avant.
-- Sans danger à réexécuter (if not exists / drop … if exists / create or replace).
--
--   reunions_series.tour_de_table   case « Je fais mon tour de table à cette réunion » dans la fiche de la série.
--                                   Le jour n'est jamais fixé ici : il vient des événements de la série dans l'agenda.
--   tours_de_table                  une ligne par tour de table.
--       · brouillon (fige_le vide) : au plus UN par série; garde les couleurs, les « pourquoi », les lignes décochées
--         et les lignes libres pendant la préparation (même si ORBITE est fermé entre-temps);
--       · figé (fige_le rempli) : la photo de ce qui a été présenté (couleurs + lignes cochées), pour l'historique.
--         La période « fait » du tour suivant commence à fige_le.

alter table public.reunions_series add column if not exists tour_de_table boolean not null default false;
comment on column public.reunions_series.tour_de_table is 'Lot 41 : je fais mon tour de table à cette réunion (couleurs, fait, à venir).';

create table if not exists public.tours_de_table (
  id uuid primary key default gen_random_uuid(),
  serie_id uuid references public.reunions_series(id) on delete set null,
  action_id uuid references public.actions(id) on delete set null,
  date_reunion date,
  sens text,
  occupation text,
  sens_pourquoi text,
  occupation_pourquoi text,
  exclus text[] not null default '{}',
  libres jsonb not null default '{"fait": [], "a_venir": []}',
  periode_debut timestamptz,
  periode_fin timestamptz,
  horizon date,
  fait jsonb not null default '[]',
  a_venir jsonb not null default '[]',
  fige_le timestamptz,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint tours_sens check (sens is null or sens in ('vert', 'jaune', 'rouge')),
  constraint tours_occupation check (occupation is null or occupation in ('vert', 'jaune', 'rouge')),
  constraint tours_fige_complet check (fige_le is null or (sens is not null and occupation is not null and date_reunion is not null))
);
comment on table public.tours_de_table is 'Lot 41 : tours de table de la réunion d''équipe. fige_le vide = brouillon en préparation (un seul par série).';
comment on column public.tours_de_table.sens is 'Comment je me sens dans mon travail : vert (ça va bien), jaune (à surveiller), rouge (ça ne va pas). Choisi à la main.';
comment on column public.tours_de_table.occupation is 'Mon niveau d''occupation : vert (j''ai de la place), jaune (plein, ça tient), rouge (débordé). Choisi à la main.';
comment on column public.tours_de_table.sens_pourquoi is 'Privé : visible en préparation et dans l''historique, jamais dans la vue Lire.';
comment on column public.tours_de_table.exclus is 'Clés « table:id » des lignes décochées (non mentionnées).';
comment on column public.tours_de_table.libres is 'Lignes ajoutées à la main : {"fait": ["…"], "a_venir": ["…"]}.';
comment on column public.tours_de_table.fait is 'Photo au moment de figer : lignes « fait » cochées [{k, num, lib, groupe, quand, type, note}].';
comment on column public.tours_de_table.a_venir is 'Photo au moment de figer : lignes « à venir » cochées (retards compris).';
comment on column public.tours_de_table.horizon is 'Fin de la période « à venir » (prochaine occurrence de la série, ou estimée).';

create unique index if not exists tours_brouillon_unique on public.tours_de_table (serie_id) where fige_le is null;
create index if not exists tours_serie_idx on public.tours_de_table (serie_id, date_reunion desc);

create or replace function prive.tours_maj_le() returns trigger
language plpgsql set search_path to 'public' as $$
begin new.maj_le := now(); return new; end $$;
drop trigger if exists tours_de_table_maj on public.tours_de_table;
create trigger tours_de_table_maj before update on public.tours_de_table for each row execute function prive.tours_maj_le();

-- RLS : comme le reste d'ORBITE, seul le compte propriétaire lit et écrit.
alter table public.tours_de_table enable row level security;
drop policy if exists "proprio tout" on public.tours_de_table;
create policy "proprio tout" on public.tours_de_table for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
grant select, insert, update, delete on public.tours_de_table to authenticated;

-- Vérification après exécution (doit afficher 1 ligne avec rls = true, puis la colonne tour_de_table) :
-- select relname, relrowsecurity as rls from pg_class where relname = 'tours_de_table';
-- select column_name from information_schema.columns where table_name = 'reunions_series' and column_name = 'tour_de_table';
