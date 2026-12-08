-- ORBITE · Lots 29 à 35 · Gestion de projet complète (refonte du module Projets)
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code de l’interface.
-- Sans la migration, ORBITE garde l’ancienne page projet (le code détecte l’absence des tables).
-- Sans danger à réexécuter (if not exists / create or replace / drop … if exists).
--
-- Contenu :
--   1. Projets : gabarit (Léger / Standard / Complet), charte, limite de travail en cours, référence de départ,
--      archivage (la suppression est refusée par la base, comme pour le Registre).
--   2. Parties prenantes : influence, intérêt, attitude, stratégie, canal de communication.
--   3. Plan : phases, livrables (LVB-NNNN), lien tâche → livrable, matrice RACI.
--   4. RAID : risques (RSQ), bloquants (BLQ) et leurs liens, hypothèses, dépendances.
--   5. Décisions à prendre (deviennent DCS une fois tranchées), demandes de changement (DMC).
--   6. Réunions : séries, réunions (une par événement EVT), présences, éléments créés, sujets reportés.
--   7. Mêlée perso du matin, leçons apprises (LEC).
--   8. Point du lundi : liens vers le bloquant, le risque et la décision à prendre créés.
--   9. Migration des motifs de blocage (texte) en bloquants.
--  10. Vue projets_suivi : nouvelles colonnes ajoutées à la fin.
--  11. RLS : seul le compte propriétaire lit et écrit (prive.est_proprietaire()).
--
-- Numéros (format PRÉFIXE-NNNN, comme le lot 22) : attribués par la base, jamais modifiés, jamais réutilisés.

/* =====================================================================
   0. Utilitaires
   ===================================================================== */
create or replace function prive.gp_maj_le() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  new.maj_le := now();
  return new;
end $$;

-- Date du jour à Toronto (les dates d’ORBITE sont locales).
create or replace function prive.gp_aujourdhui() returns date
language sql stable as $$ select (now() at time zone 'America/Toronto')::date $$;

/* =====================================================================
   1. Projets
   ===================================================================== */
alter table public.projets add column if not exists gabarit text;
alter table public.projets add column if not exists probleme text;
alter table public.projets add column if not exists perimetre_inclus text;
alter table public.projets add column if not exists perimetre_exclu text;
alter table public.projets add column if not exists contraintes text;
alter table public.projets add column if not exists gouvernance text;
alter table public.projets add column if not exists approbateur_id uuid references public.personnes(id) on delete set null;
alter table public.projets add column if not exists limite_en_cours smallint not null default 3;
alter table public.projets add column if not exists reference jsonb;
alter table public.projets add column if not exists reference_le timestamptz;
alter table public.projets add column if not exists archive_le timestamptz;

do $$ begin
  alter table public.projets add constraint projets_gabarit check (gabarit is null or gabarit in ('leger', 'standard', 'complet'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.projets add constraint projets_limite_en_cours check (limite_en_cours between 1 and 20);
exception when duplicate_object then null; end $$;

comment on column public.projets.gabarit is 'Niveau de rigueur : leger, standard, complet. NULL = projet existant pas encore classé (ORBITE propose, je confirme).';
comment on column public.projets.limite_en_cours is 'Nombre maximal de tâches « En cours » en même temps dans ce projet (Kanban). 3 par défaut.';
comment on column public.projets.reference is 'Référence de départ (photo figée à l’approbation de la charte) : cible, budget, livrables, périmètre.';
comment on column public.projets.archive_le is 'Projet archivé (masqué des listes). La suppression est refusée : on archive.';

-- Archivage seulement : la base refuse la suppression d’un projet.
create or replace function prive.projet_pas_de_suppression() returns trigger
language plpgsql as $$
begin
  raise exception 'Un projet ne se supprime pas : archive-le (bouton « Archiver »). Numéro % conservé.', old.numero_dossier;
end $$;
drop trigger if exists projets_pas_de_suppression on public.projets;
create trigger projets_pas_de_suppression before delete on public.projets for each row execute function prive.projet_pas_de_suppression();

-- Dossier clos (lot 23) : il reste en lecture seule, sauf l’archivage et le gabarit (classement), qui ne touchent pas au contenu.
create or replace function prive.dossier_regles() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  new.numero_dossier := old.numero_dossier; new.annee_dossier := old.annee_dossier;
  if old.date_cloture is not null then
    if new.date_cloture is null then
      if new.reouverture_decision_id is null or new.reouverture_decision_id is not distinct from old.reouverture_decision_id then
        raise exception 'Le dossier % est clos : sa réouverture doit être consignée par une décision (DCS).', old.numero_dossier;
      end if;
      return new; -- réouverture : le reste de la ligne peut changer (statut, etc.)
    end if;
    -- Toujours clos : seules les colonnes techniques (maj_le) et de classement (archive_le, gabarit) peuvent bouger.
    if (to_jsonb(new) - 'maj_le' - 'archive_le' - 'gabarit') is distinct from (to_jsonb(old) - 'maj_le' - 'archive_le' - 'gabarit') then
      raise exception 'Le dossier % est clos (lecture seule). Rouvre-le d’abord (décision DCS).', old.numero_dossier;
    end if;
  end if;
  return new;
end $function$;

/* =====================================================================
   2. Parties prenantes du projet (table participations existante)
   ===================================================================== */
alter table public.participations add column if not exists influence smallint;
alter table public.participations add column if not exists interet smallint;
alter table public.participations add column if not exists attitude text;
alter table public.participations add column if not exists strategie text;
alter table public.participations add column if not exists canal text;
do $$ begin
  alter table public.participations add constraint participations_influence check (influence is null or influence between 1 and 3);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.participations add constraint participations_interet check (interet is null or interet between 1 and 3);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.participations add constraint participations_attitude check (attitude is null or attitude in ('soutien', 'neutre', 'prudent', 'resistant'));
exception when duplicate_object then null; end $$;
comment on column public.participations.influence is '1 faible · 2 moyenne · 3 élevée';
comment on column public.participations.interet is '1 faible · 2 moyen · 3 élevé';

/* =====================================================================
   3. Plan : phases, livrables, RACI
   ===================================================================== */
create table if not exists public.phases (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid not null references public.projets(id) on delete cascade,
  ordre integer not null default 1,
  nom text not null,
  debut date,
  fin date,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint phases_nom check (btrim(nom) <> ''),
  constraint phases_dates check (fin is null or debut is null or fin >= debut)
);
create index if not exists phases_projet_idx on public.phases (projet_id, ordre);

create table if not exists public.livrables (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid not null references public.projets(id) on delete cascade,
  phase_id uuid references public.phases(id) on delete set null,
  ordre integer not null default 1,
  titre text not null,
  description text,
  critere_acceptation text,
  date_cible date,
  statut text not null default 'a_faire',
  accepte_le date,
  accepte_par uuid references public.personnes(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint livrables_titre check (btrim(titre) <> ''),
  constraint livrables_statut check (statut in ('a_faire', 'en_cours', 'livre', 'accepte', 'refuse'))
);
create index if not exists livrables_projet_idx on public.livrables (projet_id, ordre);
create index if not exists livrables_phase_idx on public.livrables (phase_id);

-- Une tâche (ou un jalon) peut appartenir à un livrable.
alter table public.actions add column if not exists livrable_id uuid references public.livrables(id) on delete set null;
create index if not exists actions_livrable_idx on public.actions (livrable_id);

create table if not exists public.raci (
  id uuid primary key default gen_random_uuid(),
  livrable_id uuid not null references public.livrables(id) on delete cascade,
  personne_id uuid not null references public.personnes(id) on delete cascade,
  lettre text not null,
  cree_le timestamptz not null default now(),
  constraint raci_lettre check (lettre in ('R', 'A', 'C', 'I')),
  constraint raci_unique unique (livrable_id, personne_id)
);
create index if not exists raci_personne_idx on public.raci (personne_id);
comment on table public.raci is 'Matrice RACI : une lettre par (livrable, partie prenante). Règles affichées par l’interface : un seul A et au moins un R par livrable.';

/* =====================================================================
   4. RAID : bloquants, risques, hypothèses, dépendances
   ===================================================================== */
create table if not exists public.bloquants (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid references public.projets(id) on delete cascade,
  titre text not null,
  impact text,
  attendu_de_id uuid references public.personnes(id) on delete set null,
  attendu_de_moi boolean not null default false,
  origine text not null default 'saisie',
  escalade smallint not null default 1,
  levee_visee date,
  ouvert_le date not null default prive.gp_aujourdhui(),
  leve_le date,
  notes text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint bloquants_titre check (btrim(titre) <> ''),
  constraint bloquants_origine check (origine in ('saisie', 'point', 'melee', 'reunion', 'kanban', 'risque', 'migration')),
  constraint bloquants_escalade check (escalade between 1 and 3),
  constraint bloquants_dates check (leve_le is null or leve_le >= ouvert_le)
);
create index if not exists bloquants_projet_idx on public.bloquants (projet_id);
create index if not exists bloquants_ouverts_idx on public.bloquants (projet_id) where leve_le is null;
comment on column public.bloquants.escalade is '1 relance · 2 sponsor · 3 décision';

create table if not exists public.bloquants_liens (
  id uuid primary key default gen_random_uuid(),
  bloquant_id uuid not null references public.bloquants(id) on delete cascade,
  action_id uuid references public.actions(id) on delete cascade,
  livrable_id uuid references public.livrables(id) on delete cascade,
  cree_le timestamptz not null default now(),
  constraint bloquants_liens_cible check (num_nonnulls(action_id, livrable_id) = 1)
);
create unique index if not exists bloquants_liens_action_unique on public.bloquants_liens (bloquant_id, action_id) where action_id is not null;
create unique index if not exists bloquants_liens_livrable_unique on public.bloquants_liens (bloquant_id, livrable_id) where livrable_id is not null;
create index if not exists bloquants_liens_action_idx on public.bloquants_liens (action_id);

create table if not exists public.risques (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid not null references public.projets(id) on delete cascade,
  titre text not null,
  description text,
  probabilite smallint not null default 3,
  impact smallint not null default 3,
  score smallint generated always as (probabilite * impact) stored,
  strategie text not null default 'reduire',
  proprietaire_id uuid references public.personnes(id) on delete set null,
  declencheur text,
  reponse text,
  revue_le date,
  statut text not null default 'ouvert',
  bloquant_id uuid references public.bloquants(id) on delete set null,
  origine text not null default 'saisie',
  notes text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint risques_titre check (btrim(titre) <> ''),
  constraint risques_probabilite check (probabilite between 1 and 5),
  constraint risques_impact check (impact between 1 and 5),
  constraint risques_strategie check (strategie in ('eviter', 'reduire', 'transferer', 'accepter')),
  constraint risques_statut check (statut in ('ouvert', 'clos', 'survenu')),
  constraint risques_origine check (origine in ('saisie', 'point', 'reunion', 'creation'))
);
create index if not exists risques_projet_idx on public.risques (projet_id);
comment on column public.risques.score is 'Probabilité × impact (1 à 25) : 1-6 faible, 8-12 modéré, 15+ élevé.';

create table if not exists public.hypotheses (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid not null references public.projets(id) on delete cascade,
  enonce text not null,
  verifier_avant date,
  statut text not null default 'a_verifier',
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint hypotheses_enonce check (btrim(enonce) <> ''),
  constraint hypotheses_statut check (statut in ('a_verifier', 'confirmee', 'infirmee'))
);
create index if not exists hypotheses_projet_idx on public.hypotheses (projet_id);

create table if not exists public.dependances (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid references public.projets(id) on delete cascade,
  amont_type text not null,
  amont_id uuid not null,
  aval_type text not null,
  aval_id uuid not null,
  cree_le timestamptz not null default now(),
  constraint dependances_types check (amont_type in ('action', 'livrable', 'projet', 'bloquant') and aval_type in ('action', 'livrable', 'projet')),
  constraint dependances_pas_soi check (amont_id <> aval_id),
  constraint dependances_unique unique (amont_type, amont_id, aval_type, aval_id)
);
create index if not exists dependances_aval_idx on public.dependances (aval_type, aval_id);
create index if not exists dependances_amont_idx on public.dependances (amont_type, amont_id);
create index if not exists dependances_projet_idx on public.dependances (projet_id);
comment on table public.dependances is 'Type « finit → commence » : l’élément aval attend la fin (ou la levée) de l’élément amont.';

/* =====================================================================
   5. Décisions à prendre, demandes de changement
   ===================================================================== */
create table if not exists public.decisions_a_prendre (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid references public.projets(id) on delete cascade,
  livrable_id uuid references public.livrables(id) on delete set null,
  question text not null,
  options text,
  tranche_par_id uuid references public.personnes(id) on delete set null,
  date_limite date,
  statut text not null default 'en_attente',
  decision_id uuid references public.decisions(id) on delete set null,
  origine text not null default 'saisie',
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint dap_question check (btrim(question) <> ''),
  constraint dap_statut check (statut in ('en_attente', 'tranchee', 'abandonnee')),
  constraint dap_origine check (origine in ('saisie', 'point', 'reunion')),
  constraint dap_tranchee check (statut <> 'tranchee' or decision_id is not null)
);
create index if not exists dap_projet_idx on public.decisions_a_prendre (projet_id);
comment on table public.decisions_a_prendre is 'Questions en attente d’arbitrage. Une fois tranchée, la décision reçoit son numéro DCS (registre sans trou) : une question abandonnée ne laisse aucun trou.';

create table if not exists public.demandes_changement (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid not null references public.projets(id) on delete cascade,
  objet text not null,
  avant text,
  apres text,
  apres_date date,
  apres_montant numeric,
  justification text not null,
  statut text not null default 'soumise',
  decision_id uuid references public.decisions(id) on delete set null,
  decide_le date,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint dmc_objet check (objet in ('cible', 'budget', 'perimetre', 'livrable')),
  constraint dmc_justification check (btrim(justification) <> ''),
  constraint dmc_statut check (statut in ('soumise', 'approuvee', 'refusee'))
);
create index if not exists dmc_projet_idx on public.demandes_changement (projet_id);

/* =====================================================================
   6. Réunions
   ===================================================================== */
create table if not exists public.reunions_series (
  id uuid primary key default gen_random_uuid(),
  titre text not null,
  type text not null default 'revue',
  projet_id uuid references public.projets(id) on delete set null,
  personne_id uuid references public.personnes(id) on delete set null,
  participants uuid[] not null default '{}',
  frequence text,
  duree_min integer,
  lieu text,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint series_titre check (btrim(titre) <> ''),
  constraint series_type check (type in ('melee', 'revue', 'retro', 'tete', 'libre'))
);

create table if not exists public.reunions (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references public.actions(id) on delete cascade,
  serie_id uuid references public.reunions_series(id) on delete set null,
  type text not null default 'revue',
  projet_id uuid references public.projets(id) on delete set null,
  statut text not null default 'prevue',
  resume text,
  note_id uuid references public.notes(id) on delete set null,
  traite_le timestamptz,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint reunions_action_unique unique (action_id),
  constraint reunions_type check (type in ('melee', 'revue', 'retro', 'tete', 'libre')),
  constraint reunions_statut check (statut in ('prevue', 'traitee', 'sans_cr'))
);
create index if not exists reunions_serie_idx on public.reunions (serie_id);
create index if not exists reunions_projet_idx on public.reunions (projet_id);
comment on column public.reunions.resume is 'Résumé Plaud VALIDÉ seulement (la transcription complète reste dans Plaud).';

create table if not exists public.reunions_presences (
  id uuid primary key default gen_random_uuid(),
  reunion_id uuid not null references public.reunions(id) on delete cascade,
  personne_id uuid not null references public.personnes(id) on delete cascade,
  present boolean not null default true,
  constraint presences_unique unique (reunion_id, personne_id)
);

create table if not exists public.reunions_elements (
  id uuid primary key default gen_random_uuid(),
  reunion_id uuid not null references public.reunions(id) on delete cascade,
  type text not null,
  cible_table text,
  cible_id uuid,
  libelle text,
  repris boolean not null default false,
  cree_le timestamptz not null default now(),
  constraint elements_type check (type in ('decision', 'tache', 'delegation', 'promesse', 'bloquant', 'risque', 'reporte', 'suivi', 'lecon', 'participant'))
);
create index if not exists elements_reunion_idx on public.reunions_elements (reunion_id);
create index if not exists elements_reportes_idx on public.reunions_elements (reunion_id) where type = 'reporte' and not repris;
comment on table public.reunions_elements is 'Traçabilité : ce que chaque réunion a créé ou modifié. Type « reporte » = sujet reporté à la prochaine occurrence de la série.';

/* =====================================================================
   7. Mêlée perso, leçons apprises
   ===================================================================== */
create table if not exists public.melees_perso (
  id uuid primary key default gen_random_uuid(),
  jour date not null,
  faits text,
  priorites uuid[] not null default '{}',
  bloquants_revus jsonb not null default '[]',
  passee boolean not null default false,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint melees_jour_unique unique (jour)
);

create table if not exists public.lecons (
  id uuid primary key default gen_random_uuid(),
  projet_id uuid references public.projets(id) on delete set null,
  texte text not null,
  categorie text not null default 'autre',
  source text not null default 'saisie',
  reunion_id uuid references public.reunions(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint lecons_texte check (btrim(texte) <> ''),
  constraint lecons_categorie check (categorie in ('planification', 'fournisseurs', 'communication', 'technique', 'securite', 'autre')),
  constraint lecons_source check (source in ('retro', 'cloture', 'saisie'))
);
create index if not exists lecons_projet_idx on public.lecons (projet_id);

/* =====================================================================
   7 bis. Kanban : depuis quand une tâche est dans sa colonne, et quand elle est passée « En cours »
   (âge des cartes et temps de cycle). Remplis par un déclencheur; les tâches existantes partent de maj_le.
   ===================================================================== */
alter table public.actions add column if not exists statut_depuis timestamptz;
alter table public.actions add column if not exists en_cours_le timestamptz;
update public.actions set statut_depuis = maj_le where statut_depuis is null;
update public.actions set en_cours_le = maj_le where en_cours_le is null and statut = 'En cours';
alter table public.actions alter column statut_depuis set default now();
comment on column public.actions.statut_depuis is 'Moment du dernier changement de statut (âge de la carte dans sa colonne du Kanban).';
comment on column public.actions.en_cours_le is 'Premier passage à « En cours » (temps de cycle = realisee_le − en_cours_le).';

create or replace function prive.action_statut_depuis() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    new.statut_depuis := coalesce(new.statut_depuis, now());
    if new.statut = 'En cours' and new.en_cours_le is null then new.en_cours_le := now(); end if;
  elsif new.statut is distinct from old.statut then
    new.statut_depuis := now();
    if new.statut = 'En cours' and old.en_cours_le is null then new.en_cours_le := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists actions_statut_depuis on public.actions;
create trigger actions_statut_depuis before insert or update of statut on public.actions for each row execute function prive.action_statut_depuis();

/* =====================================================================
   8. Point du lundi (lot 18) : liens vers ce qu’il a créé
   ===================================================================== */
alter table public.projets_points add column if not exists bloquant_reg_id uuid references public.bloquants(id) on delete set null;
alter table public.projets_points add column if not exists risque_id uuid references public.risques(id) on delete set null;
alter table public.projets_points add column if not exists risque_texte text;
alter table public.projets_points add column if not exists decision_ap_id uuid references public.decisions_a_prendre(id) on delete set null;

/* =====================================================================
   Numéros : LVB, RSQ, BLQ, DMC, LEC (même mécanique que le lot 22)
   ===================================================================== */
do $$
declare
  t text;
  seq text;
begin
  foreach t in array array['livrables', 'risques', 'bloquants', 'demandes_changement', 'lecons'] loop
    seq := t || '_ref_seq';
    execute format('alter table public.%I add column if not exists ref integer', t);
    execute format('create sequence if not exists public.%I', seq);
    execute format('alter sequence public.%I owned by public.%I.ref', seq, t);
    execute format($f$
      update public.%1$I x set ref = s.n
        from (select id, (select coalesce(max(ref), 0) from public.%1$I) + row_number() over (order by cree_le, id) as n
                from public.%1$I where ref is null) s
       where s.id = x.id$f$, t);
    execute format('select setval(%L, greatest((select coalesce(max(ref), 0) from public.%I), 1), (select count(*) > 0 from public.%I))',
      'public.' || seq, t, t);
    execute format('alter table public.%I alter column ref set default nextval(%L)', t, 'public.' || seq);
    execute format('alter table public.%I alter column ref set not null', t);
    execute format('create unique index if not exists %I on public.%I (ref)', t || '_ref_unique', t);
    execute format('grant usage, select on sequence public.%I to authenticated', seq);
    execute format('drop trigger if exists %I on public.%I', t || '_ref_fige', t);
    execute format('create trigger %I before update of ref on public.%I for each row execute function prive.ref_fige()', t || '_ref_fige', t);
  end loop;
end $$;

/* =====================================================================
   maj_le automatique
   ===================================================================== */
do $$
declare t text;
begin
  foreach t in array array['phases', 'livrables', 'bloquants', 'risques', 'hypotheses', 'decisions_a_prendre', 'demandes_changement',
                           'reunions_series', 'reunions', 'melees_perso', 'lecons'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_maj_le', t);
    execute format('create trigger %I before update on public.%I for each row execute function prive.gp_maj_le()', t || '_maj_le', t);
  end loop;
end $$;

/* =====================================================================
   9. Migration des motifs de blocage (texte libre) en bloquants
   Une seule fois par action : seulement les actions « Bloqué » avec un motif, sans bloquant lié.
   Le texte de motif_blocage est conservé tel quel (rien n’est effacé).
   ===================================================================== */
do $$
declare
  r record;
  nouveau uuid;
begin
  for r in
    select a.id, a.projet_id, left(btrim(a.motif_blocage), 300) as motif, a.en_attente_de_id,
           least(coalesce((a.maj_le at time zone 'America/Toronto')::date, prive.gp_aujourdhui()), prive.gp_aujourdhui()) as depuis
      from public.actions a
     where a.statut = 'Bloqué' and btrim(coalesce(a.motif_blocage, '')) <> ''
       and not exists (select 1 from public.bloquants_liens l where l.action_id = a.id)
  loop
    insert into public.bloquants (projet_id, titre, attendu_de_id, origine, ouvert_le, notes)
    values (r.projet_id, r.motif, r.en_attente_de_id, 'migration', r.depuis,
            'Créé par la migration du ' || to_char(prive.gp_aujourdhui(), 'YYYY-MM-DD') || ' à partir du motif de blocage de la tâche.')
    returning id into nouveau;
    insert into public.bloquants_liens (bloquant_id, action_id) values (nouveau, r.id);
  end loop;
end $$;

/* =====================================================================
   10. Vue des projets : nouvelles colonnes ajoutées à la fin (le reste est identique)
   ===================================================================== */
create or replace view public.projets_suivi with (security_invoker = true) as
 SELECT p.id,
    p.titre,
    p.statut,
    p.nature,
    p.niveau,
    p.priorite,
    p.debut,
    p.cible,
    p.resultat_attendu,
    p.budget_prevu,
    p.cout_reel,
    p.domaine_id,
    p.parent_id,
    p.responsable_id,
    p.notes,
    p.notion_id,
    p.cree_le,
    p.maj_le,
    count(a.id) FILTER (WHERE (a.type = ANY (ARRAY['Tâche'::text, 'Jalon'::text])) AND (a.statut <> ALL (ARRAY['Annulé'::text, 'Abandonné'::text]))) AS nb_taches,
    count(a.id) FILTER (WHERE (a.type = ANY (ARRAY['Tâche'::text, 'Jalon'::text])) AND a.statut = 'Terminé'::text) AS nb_terminees,
    count(a.id) FILTER (WHERE a.statut = ANY (ARRAY['Bloqué'::text, 'En attente'::text])) AS nb_bloquees,
    count(a.id) FILTER (WHERE (a.statut <> ALL (ARRAY['Terminé'::text, 'Annulé'::text, 'Abandonné'::text])) AND a.echeance < (now() AT TIME ZONE 'America/Toronto'::text)::date) AS nb_retards,
    ( SELECT a2.titre
           FROM actions a2
          WHERE a2.projet_id = p.id AND (a2.type = ANY (ARRAY['Tâche'::text, 'Jalon'::text])) AND (a2.statut = ANY (ARRAY['En cours'::text, 'À faire'::text, 'À traiter'::text]))
          ORDER BY (a2.statut = 'En cours'::text) DESC, a2.echeance, a2.cree_le
         LIMIT 1) AS prochaine_action,
    p.reserve_pct,
    p.ref,
    p.numero_dossier,
    p.annee_dossier,
    p.objectif,
    p.critere_reussite,
    p.date_ouverture,
    p.date_cloture,
    p.resultat_obtenu,
    p.motif_annulation,
    p.bilan_marche,
    p.bilan_coince,
    p.bilan_autrement,
    p.reouverture_decision_id,
    p.gabarit,
    p.probleme,
    p.perimetre_inclus,
    p.perimetre_exclu,
    p.contraintes,
    p.gouvernance,
    p.approbateur_id,
    p.limite_en_cours,
    p.reference,
    p.reference_le,
    p.archive_le
   FROM projets p
     LEFT JOIN actions a ON a.projet_id = p.id
  GROUP BY p.id;

/* =====================================================================
   11. RLS : comme le reste d’ORBITE, seul le compte propriétaire lit et écrit
   ===================================================================== */
do $$
declare t text;
begin
  foreach t in array array['phases', 'livrables', 'raci', 'bloquants', 'bloquants_liens', 'risques', 'hypotheses', 'dependances',
                           'decisions_a_prendre', 'demandes_changement', 'reunions_series', 'reunions', 'reunions_presences',
                           'reunions_elements', 'melees_perso', 'lecons'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "proprio tout" on public.%I', t);
    execute format('create policy "proprio tout" on public.%I for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Vérification après exécution (doit afficher 16 lignes, toutes avec rls = true) :
-- select relname, relrowsecurity as rls from pg_class where relname in ('phases','livrables','raci','bloquants','bloquants_liens','risques',
--   'hypotheses','dependances','decisions_a_prendre','demandes_changement','reunions_series','reunions','reunions_presences',
--   'reunions_elements','melees_perso','lecons') order by 1;
