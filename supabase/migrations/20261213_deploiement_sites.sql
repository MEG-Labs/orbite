-- ORBITE · Lot 37 · Déploiement par sites (onglet « Déploiement » de la page projet)
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code de l’interface.
-- Sans la migration, ORBITE fonctionne comme avant : la case « Ce projet se déploie sur plusieurs sites » n’apparaît pas.
-- Sans danger à réexécuter (if not exists / create or replace / drop … if exists).
--
-- Un projet « multi-sites » se déploie dans une liste de sites (magasins, succursales, bureaux…), par vagues, avec une
-- liste d’étapes commune à tous ses sites.
--
-- Contenu :
--   1. deploiements          un projet activé (case dans Modifier le projet). actif = false masque l’onglet sans rien effacer.
--   2. deploiement_vagues    groupes de sites avec une date cible.
--   3. deploiement_etapes    étapes communes du projet, dans l’ordre.
--                              portee 'site'  : cochée site par site;
--                              portee 'vague' : cochée une fois pour la vague (ex. un billet par vague), vaut pour ses sites;
--                              auto 'vague_assignee' : jamais cochée à la main, faite dès que le site a une vague;
--                              mise_en_service : cocher cette étape met le site « En déploiement » (une seule par projet);
--                              champ : libellé d’une valeur à saisir en cochant (ex. « N° de billet »).
--   4. deploiement_sites     les sites du projet : numéro, nom, statut, vague, dates.
--                              a_faire → en_deploiement (en service, période de support) → deploye (support fermé, à la main).
--                              na = non applicable, exclu de l’avancement.
--   5. deploiement_coches    une étape faite pour un site OU pour une vague (date, valeur facultative).
--   6. Règles de la base     dates cohérentes avec le statut; mise en service automatique par l’étape marquée.
--   7. RLS                   seul le compte propriétaire lit et écrit (prive.est_proprietaire()).

/* =====================================================================
   1. Projets activés
   ===================================================================== */
create table if not exists public.deploiements (
  projet_id uuid primary key references public.projets(id) on delete cascade,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
comment on table public.deploiements is 'Projets qui se déploient sur plusieurs sites (onglet Déploiement). actif = false : onglet masqué, données gardées.';

/* =====================================================================
   2. Vagues
   ===================================================================== */
create table if not exists public.deploiement_vagues (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid not null references public.projets(id) on delete cascade,
  ordre integer not null default 1,
  nom text not null,
  cible date,
  note text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint deploiement_vagues_nom check (btrim(nom) <> '')
);
create index if not exists deploiement_vagues_projet_idx on public.deploiement_vagues (projet_id, ordre);
comment on column public.deploiement_vagues.cible is 'Date cible de mise en service des sites de la vague.';

/* =====================================================================
   3. Étapes
   ===================================================================== */
create table if not exists public.deploiement_etapes (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid not null references public.projets(id) on delete cascade,
  ordre integer not null default 1,
  libelle text not null,
  portee text not null default 'site',
  auto text,
  mise_en_service boolean not null default false,
  champ text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint deploiement_etapes_libelle check (btrim(libelle) <> ''),
  constraint deploiement_etapes_portee check (portee in ('site', 'vague')),
  constraint deploiement_etapes_auto check (auto is null or auto in ('vague_assignee')),
  constraint deploiement_etapes_auto_mes check (not (mise_en_service and auto is not null))
);
create index if not exists deploiement_etapes_projet_idx on public.deploiement_etapes (projet_id, ordre);
-- Une seule étape de mise en service par projet.
create unique index if not exists deploiement_etapes_une_mes on public.deploiement_etapes (projet_id) where mise_en_service;
comment on column public.deploiement_etapes.portee is 'site : cochée pour chaque site · vague : cochée une fois pour la vague, vaut pour tous ses sites.';
comment on column public.deploiement_etapes.auto is 'vague_assignee : faite automatiquement dès que le site est dans une vague (jamais cochée à la main).';
comment on column public.deploiement_etapes.mise_en_service is 'Cocher cette étape met le site En déploiement (date de mise en service = date de l’étape).';
comment on column public.deploiement_etapes.champ is 'Libellé d’une valeur saisie en cochant (ex. N° de billet). NULL = aucune valeur.';

/* =====================================================================
   4. Sites
   ===================================================================== */
create table if not exists public.deploiement_sites (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid not null references public.projets(id) on delete cascade,
  numero text not null,
  nom text not null,
  statut text not null default 'a_faire',
  vague_id uuid references public.deploiement_vagues(id) on delete set null,
  mise_en_service date,
  ferme_le date,
  note text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint deploiement_sites_numero check (btrim(numero) <> ''),
  constraint deploiement_sites_nom check (btrim(nom) <> ''),
  constraint deploiement_sites_statut check (statut in ('a_faire', 'en_deploiement', 'deploye', 'na')),
  constraint deploiement_sites_unique unique (projet_id, numero)
);
create index if not exists deploiement_sites_projet_idx on public.deploiement_sites (projet_id);
create index if not exists deploiement_sites_vague_idx on public.deploiement_sites (vague_id);
comment on column public.deploiement_sites.statut is 'a_faire · en_deploiement (en service, période de support) · deploye (support fermé) · na (non applicable, exclu de l’avancement).';
comment on column public.deploiement_sites.mise_en_service is 'Début de l’utilisation (passage à En déploiement).';
comment on column public.deploiement_sites.ferme_le is 'Fin de la période de support (passage à Déployé).';

/* =====================================================================
   5. Étapes faites
   ===================================================================== */
create table if not exists public.deploiement_coches (
  id uuid primary key default gen_random_uuid(),
  etape_id uuid not null references public.deploiement_etapes(id) on delete cascade,
  site_id uuid references public.deploiement_sites(id) on delete cascade,
  vague_id uuid references public.deploiement_vagues(id) on delete cascade,
  fait_le date default (now() at time zone 'America/Toronto')::date,
  valeur text,
  cree_le timestamptz not null default now(),
  constraint deploiement_coches_cible check (num_nonnulls(site_id, vague_id) = 1)
);
create unique index if not exists deploiement_coches_site_u on public.deploiement_coches (etape_id, site_id) where site_id is not null;
create unique index if not exists deploiement_coches_vague_u on public.deploiement_coches (etape_id, vague_id) where vague_id is not null;
create index if not exists deploiement_coches_site_idx on public.deploiement_coches (site_id);
create index if not exists deploiement_coches_vague_idx on public.deploiement_coches (vague_id);
comment on column public.deploiement_coches.fait_le is 'Date à laquelle l’étape a été faite. NULL = faite, date inconnue (reprise de données).';

/* =====================================================================
   6. Règles de la base
   ===================================================================== */
-- maj_le
drop trigger if exists deploiements_maj_le on public.deploiements;
create trigger deploiements_maj_le before update on public.deploiements for each row execute function prive.gp_maj_le();
drop trigger if exists deploiement_vagues_maj_le on public.deploiement_vagues;
create trigger deploiement_vagues_maj_le before update on public.deploiement_vagues for each row execute function prive.gp_maj_le();
drop trigger if exists deploiement_etapes_maj_le on public.deploiement_etapes;
create trigger deploiement_etapes_maj_le before update on public.deploiement_etapes for each row execute function prive.gp_maj_le();
drop trigger if exists deploiement_sites_maj_le on public.deploiement_sites;
create trigger deploiement_sites_maj_le before update on public.deploiement_sites for each row execute function prive.gp_maj_le();

-- Dates cohérentes avec le statut (l’interface n’a qu’à changer le statut) :
--   a_faire, na       → aucune date;
--   en_deploiement    → mise en service = aujourd’hui si vide; plus de date de fermeture;
--   deploye           → mise en service et fermeture = aujourd’hui si vides.
create or replace function prive.deploiement_site_dates() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if new.statut in ('a_faire', 'na') then
    new.mise_en_service := null; new.ferme_le := null;
  elsif new.statut = 'en_deploiement' then
    new.mise_en_service := coalesce(new.mise_en_service, prive.gp_aujourdhui()); new.ferme_le := null;
  elsif new.statut = 'deploye' then
    new.mise_en_service := coalesce(new.mise_en_service, prive.gp_aujourdhui());
    new.ferme_le := coalesce(new.ferme_le, prive.gp_aujourdhui());
  end if;
  return new;
end $$;
drop trigger if exists deploiement_sites_dates on public.deploiement_sites;
create trigger deploiement_sites_dates before insert or update on public.deploiement_sites for each row execute function prive.deploiement_site_dates();

-- Une étape et sa coche appartiennent au même projet; on ne coche pas une étape automatique,
-- et une étape « vague » se coche sur une vague (une étape « site », sur un site).
create or replace function prive.deploiement_coche_regles() returns trigger
language plpgsql set search_path to 'public' as $$
declare e public.deploiement_etapes; pid uuid;
begin
  select * into e from public.deploiement_etapes where id = new.etape_id;
  if e.auto is not null then raise exception 'L’étape « % » est automatique : elle ne se coche pas à la main.', e.libelle; end if;
  if e.portee = 'vague' and new.vague_id is null then raise exception 'L’étape « % » se coche pour une vague, pas pour un site.', e.libelle; end if;
  if e.portee = 'site' and new.site_id is null then raise exception 'L’étape « % » se coche pour un site, pas pour une vague.', e.libelle; end if;
  if new.site_id is not null then select projet_id into pid from public.deploiement_sites where id = new.site_id;
  else select projet_id into pid from public.deploiement_vagues where id = new.vague_id; end if;
  if pid is distinct from e.projet_id then raise exception 'Étape et site (ou vague) de projets différents.'; end if;
  return new;
end $$;
drop trigger if exists deploiement_coches_regles on public.deploiement_coches;
create trigger deploiement_coches_regles before insert or update on public.deploiement_coches for each row execute function prive.deploiement_coche_regles();

-- Mise en service automatique : cocher l’étape marquée « mise en service » fait passer le site (ou tous les sites À faire
-- de la vague) à En déploiement, avec la date de l’étape. La décocher remet À faire les sites encore En déploiement
-- (un site Déployé n’est jamais touché).
create or replace function prive.deploiement_coche_mes() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare c public.deploiement_coches; mes boolean;
begin
  c := case when tg_op = 'DELETE' then old else new end;
  select mise_en_service into mes from public.deploiement_etapes where id = c.etape_id;
  if not coalesce(mes, false) then return null; end if;
  if tg_op = 'INSERT' then
    update public.deploiement_sites set statut = 'en_deploiement', mise_en_service = coalesce(c.fait_le, prive.gp_aujourdhui())
     where statut = 'a_faire' and (id = c.site_id or (c.vague_id is not null and vague_id = c.vague_id));
  elsif tg_op = 'UPDATE' then
    if new.fait_le is distinct from old.fait_le and new.fait_le is not null then
      update public.deploiement_sites set mise_en_service = new.fait_le
       where statut in ('en_deploiement', 'deploye') and (id = new.site_id or (new.vague_id is not null and vague_id = new.vague_id));
    end if;
  else
    -- Coche retirée par la suppression de sa vague ou de son étape (cascade) : les statuts ne bougent pas.
    -- (Étape supprimée : mes est NULL plus haut et on est déjà sorti.)
    if c.vague_id is not null and not exists (select 1 from public.deploiement_vagues where id = c.vague_id) then return null; end if;
    update public.deploiement_sites set statut = 'a_faire'
     where statut = 'en_deploiement' and (id = c.site_id or (c.vague_id is not null and vague_id = c.vague_id));
  end if;
  return null;
end $$;
drop trigger if exists deploiement_coches_mes on public.deploiement_coches;
create trigger deploiement_coches_mes after insert or update or delete on public.deploiement_coches for each row execute function prive.deploiement_coche_mes();

/* =====================================================================
   7. RLS : comme le reste d’ORBITE, seul le compte propriétaire lit et écrit
   ===================================================================== */
do $$
declare t text;
begin
  foreach t in array array['deploiements', 'deploiement_vagues', 'deploiement_etapes', 'deploiement_sites', 'deploiement_coches'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "proprio tout" on public.%I', t);
    execute format('create policy "proprio tout" on public.%I for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
