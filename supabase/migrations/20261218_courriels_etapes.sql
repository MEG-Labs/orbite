-- ORBITE · Lot 44 · Courriels d’étape du déploiement + annuaire des plants
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code de l’interface.
-- Sans la migration, ORBITE fonctionne comme avant : pas de bouton ✉, pas d’annuaire, pas de modèle dans « Étapes… ».
-- Sans danger à réexécuter (if not exists / create or replace / drop … if exists).
--
-- Contenu :
--   1. annuaire_plants      un plant (magasin, succursale…) : numéro + nom. Commun à TOUS les projets.
--                             Le lien avec les sites d’un projet se fait par le numéro (deploiement_sites.numero),
--                             sans tenir compte des majuscules ni des espaces autour.
--   2. annuaire_contacts    les contacts d’un plant : rôle (texte libre, ex. Directeur), nom, courriel.
--                             Un même courriel une seule fois par plant.
--   3. deploiement_etapes   + modèle de courriel de l’étape : objet, corps (texte avec **gras**, _italique_, listes « - »
--                             et variables {projet}, {plants}, {tableau_plants}…), Cc fixes, rôles visés.
--   4. RLS                  seul le compte propriétaire lit et écrit (prive.est_proprietaire()), comme le reste d’ORBITE.
--   5. Journal (Ctrl+Z)     pose le déclencheur du journal d’annulation sur les nouvelles tables (si le lot 43 est installé).
--
-- La signature des courriels est un réglage (table reglages, clé « courriel_signature ») : aucune table à créer.

/* =====================================================================
   1. Plants
   ===================================================================== */
create table if not exists public.annuaire_plants (
  id uuid primary key default gen_random_uuid(),
  numero text not null,
  nom text not null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint annuaire_plants_numero check (btrim(numero) <> ''),
  constraint annuaire_plants_nom check (btrim(nom) <> '')
);
create unique index if not exists annuaire_plants_numero_u on public.annuaire_plants (lower(btrim(numero)));
comment on table public.annuaire_plants is 'Lot 44 : annuaire des plants (commun à tous les projets). Lien aux sites de déploiement par le numéro.';

/* =====================================================================
   2. Contacts
   ===================================================================== */
create table if not exists public.annuaire_contacts (
  id uuid primary key default gen_random_uuid(),
  plant_id uuid not null references public.annuaire_plants(id) on delete cascade,
  role text,
  nom text,
  courriel text not null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint annuaire_contacts_courriel check (courriel ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);
create unique index if not exists annuaire_contacts_u on public.annuaire_contacts (plant_id, lower(btrim(courriel)));
create index if not exists annuaire_contacts_plant_idx on public.annuaire_contacts (plant_id);
comment on column public.annuaire_contacts.role is 'Rôle libre (ex. Directeur, Gérant). Sert au filtre « rôles visés » des modèles.';

drop trigger if exists annuaire_plants_maj_le on public.annuaire_plants;
create trigger annuaire_plants_maj_le before update on public.annuaire_plants for each row execute function prive.gp_maj_le();
drop trigger if exists annuaire_contacts_maj_le on public.annuaire_contacts;
create trigger annuaire_contacts_maj_le before update on public.annuaire_contacts for each row execute function prive.gp_maj_le();

/* =====================================================================
   3. Modèle de courriel des étapes
   ===================================================================== */
alter table public.deploiement_etapes add column if not exists courriel_objet text;
alter table public.deploiement_etapes add column if not exists courriel_corps text;
alter table public.deploiement_etapes add column if not exists courriel_cc text;
alter table public.deploiement_etapes add column if not exists courriel_roles text;
comment on column public.deploiement_etapes.courriel_objet is 'Lot 44 : objet du courriel d’étape (variables entre accolades).';
comment on column public.deploiement_etapes.courriel_corps is 'Lot 44 : texte du courriel d’étape (**gras**, _italique_, listes « - », variables). Vide = pas de modèle.';
comment on column public.deploiement_etapes.courriel_cc is 'Lot 44 : adresses toujours en Cc, séparées par « ; » ou « , ».';
comment on column public.deploiement_etapes.courriel_roles is 'Lot 44 : rôles visés dans l’annuaire, séparés par « , » (vide = tous les contacts).';

/* =====================================================================
   4. RLS
   ===================================================================== */
do $$
declare t text;
begin
  foreach t in array array['annuaire_plants', 'annuaire_contacts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "proprio tout" on public.%I', t);
    execute format('create policy "proprio tout" on public.%I for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

/* =====================================================================
   5. Journal d’annulation (lot 43) : déclencheur sur les nouvelles tables
   ===================================================================== */
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'prive' and p.proname = 'journal_installer') then
    perform prive.journal_installer();
  end if;
end $$;
