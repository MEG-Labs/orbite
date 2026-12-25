-- ORBITE · Lot 25 · Horaires : semaine type, exceptions datées, calendrier scolaire et cours selon le jour du cycle
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), APRÈS 20261208_bureaucratie_centre.sql et AVANT de
-- pousser le code de l’interface. Sans danger à réexécuter (if not exists / create or replace / drop … if exists).
-- Sans cette migration, le module Horaires affiche la marche à suivre et le reste d’ORBITE fonctionne comme avant
-- (barre de charge 8 h–17 h, mode hors travail à l’heure de fermeture, conflits de trajets avec l’agenda seulement).
--
--   1. horaires_lignes        La semaine type : une ligne = une personne, des jours de la semaine, des heures, un lieu.
--   2. horaires_exceptions    Un ou plusieurs jours qui remplacent la semaine type (vacances, congé, maladie,
--                             horaire modifié, lieu modifié). Numéro HOR-AAAA-NNN attribué par la base.
--   3. calendrier_scolaire    Un jour = son jour du cycle (1 à 10) ou son statut (pédagogique, congé…). Les données
--                             d’une année scolaire se chargent par un script SQL gardé HORS du dépôt (données personnelles).
--   4. horaires_cours         Les cours « spéciaux » d’une personne selon le jour du cycle (ex. Éduc. physique, jour 4, 7:00).
--
-- Les lieux (Au bureau, Télétravail…) et le lien entre les responsables des trajets et les personnes sont des réglages
-- (table reglages, clés horaires_lieux et horaires_responsables), modifiables dans Réglages › Horaires.

/* =====================================================================
   1. SEMAINE TYPE
   ===================================================================== */
create table if not exists public.horaires_lignes (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null references public.personnes(id) on delete cascade,
  jours smallint[] not null,                       -- jours ISO : 1 = lundi … 7 = dimanche
  domaine_id uuid references public.domaines(id) on delete set null,
  debut time not null,
  fin time not null,
  lieu text not null,
  valide_du date,                                  -- facultatif : horaire d’été, session, transition
  valide_au date,
  compte_travail boolean not null default true,    -- compte pour MA journée de travail (charge, mode hors travail)
  selon_calendrier_scolaire boolean not null default false, -- seulement les jours de classe (jour du cycle)
  note text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint horaires_lignes_jours check (cardinality(jours) between 1 and 7 and jours <@ array[1,2,3,4,5,6,7]::smallint[]),
  constraint horaires_lignes_heures check (fin > debut),
  constraint horaires_lignes_lieu check (btrim(lieu) <> ''),
  constraint horaires_lignes_validite check (valide_du is null or valide_au is null or valide_au >= valide_du)
);
comment on table public.horaires_lignes is 'Semaine type : une ligne = une personne, des jours (ISO 1 = lundi), des heures, un domaine, un lieu. Une exception datée la remplace un jour donné.';
create index if not exists horaires_lignes_personne_idx on public.horaires_lignes (personne_id);

/* =====================================================================
   2. EXCEPTIONS DATÉES (HOR-AAAA-NNN)
   ===================================================================== */
create table if not exists public.horaires_compteurs (
  annee integer primary key,
  dernier integer not null default 0 check (dernier >= 0)
);

create table if not exists public.horaires_exceptions (
  id uuid primary key default gen_random_uuid(),
  numero text not null,
  annee integer not null,
  sequence integer not null,
  personne_ids uuid[] not null,
  du date not null,
  au date not null,
  type text not null,
  lieu text,                                       -- horaire ou lieu modifié : lieu ce jour-là
  debut time,                                      -- horaire ou lieu modifié : heures ce jour-là (sinon celles de la semaine type)
  fin time,
  note text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint horaires_exceptions_numero_unique unique (numero),
  constraint horaires_exceptions_sequence_unique unique (annee, sequence),
  constraint horaires_exceptions_personnes check (cardinality(personne_ids) >= 1),
  constraint horaires_exceptions_dates check (au >= du),
  constraint horaires_exceptions_type check (type in ('vacances', 'conge', 'maladie', 'horaire', 'lieu')),
  constraint horaires_exceptions_heures check (debut is null or fin is null or fin > debut)
);
comment on table public.horaires_exceptions is 'Jours qui remplacent la semaine type. Numéro HOR-AAAA-NNN attribué par la base (année du premier jour), jamais modifié, jamais réutilisé.';
create index if not exists horaires_exceptions_dates_idx on public.horaires_exceptions (du, au);

-- Avant insertion : numéro selon l’année du premier jour (séquence annuelle).
create or replace function prive.horaire_exception_numeroter() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare n integer;
begin
  new.annee := extract(year from new.du)::int;
  insert into horaires_compteurs as c (annee, dernier) values (new.annee, 1)
    on conflict (annee) do update set dernier = c.dernier + 1
    returning c.dernier into n;
  new.sequence := n;
  new.numero := 'HOR-' || new.annee || '-' || lpad(n::text, 3, '0');
  new.cree_le := now(); new.maj_le := now();
  return new;
end $$;
drop trigger if exists horaires_exceptions_numeroter on public.horaires_exceptions;
create trigger horaires_exceptions_numeroter before insert on public.horaires_exceptions for each row execute function prive.horaire_exception_numeroter();

-- Avant modification : le numéro ne change jamais (même si les dates changent d’année).
create or replace function prive.horaire_exception_fige() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  new.numero := old.numero; new.annee := old.annee; new.sequence := old.sequence;
  new.cree_le := old.cree_le; new.maj_le := now();
  return new;
end $$;
drop trigger if exists horaires_exceptions_fige on public.horaires_exceptions;
create trigger horaires_exceptions_fige before update on public.horaires_exceptions for each row execute function prive.horaire_exception_fige();

-- Une ligne de semaine type modifiée : date de mise à jour.
create or replace function prive.horaire_ligne_maj() returns trigger
language plpgsql set search_path to 'public' as $$
begin new.maj_le := now(); new.cree_le := old.cree_le; return new; end $$;
drop trigger if exists horaires_lignes_maj on public.horaires_lignes;
create trigger horaires_lignes_maj before update on public.horaires_lignes for each row execute function prive.horaire_ligne_maj();

/* =====================================================================
   3. CALENDRIER SCOLAIRE
   ===================================================================== */
create table if not exists public.calendrier_scolaire (
  date date primary key,
  jour_cycle smallint,                             -- 1 à 10 les jours de classe; vide sinon
  statut text not null default 'classe',
  note text,                                       -- ex. « Relâche », « 100e jour d’école », « Bulletin (date max.) »
  constraint calendrier_scolaire_cycle check (jour_cycle is null or jour_cycle between 1 and 10),
  constraint calendrier_scolaire_statut check (statut in ('classe', 'pedagogique', 'conge', 'reprise_tempete', 'accueil')),
  constraint calendrier_scolaire_classe check ((statut = 'classe') = (jour_cycle is not null))
);
comment on table public.calendrier_scolaire is 'Calendrier scolaire : jour du cycle (1 à 10) les jours de classe, sinon statut (pédagogique, congé, reprise en cas de tempête). Chargé par un script hors dépôt.';

/* =====================================================================
   4. COURS SELON LE JOUR DU CYCLE
   ===================================================================== */
create table if not exists public.horaires_cours (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null references public.personnes(id) on delete cascade,
  jour_cycle smallint not null,
  debut time not null,
  cours text not null,
  cree_le timestamptz not null default now(),
  constraint horaires_cours_cycle check (jour_cycle between 1 and 10),
  constraint horaires_cours_nom check (btrim(cours) <> ''),
  constraint horaires_cours_unique unique (personne_id, jour_cycle, debut)
);
comment on table public.horaires_cours is 'Cours « spéciaux » d’une personne selon le jour du cycle (affichés dans Horaires et sur l’accueil).';

/* =====================================================================
   5. SÉCURITÉ (même règle que le reste d’ORBITE : seul le propriétaire)
   ===================================================================== */
do $$
declare t text;
begin
  foreach t in array array['horaires_lignes', 'horaires_exceptions', 'horaires_compteurs', 'calendrier_scolaire', 'horaires_cours'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "proprio tout" on public.%I', t);
    execute format('drop policy if exists "proprio lecture" on public.%I', t);
  end loop;
end $$;
create policy "proprio tout" on public.horaires_lignes for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
create policy "proprio tout" on public.horaires_exceptions for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
create policy "proprio tout" on public.calendrier_scolaire for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
create policy "proprio tout" on public.horaires_cours for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
create policy "proprio lecture" on public.horaires_compteurs for select to authenticated using (prive.est_proprietaire());
