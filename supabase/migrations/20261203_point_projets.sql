-- ORBITE · Lot 18 · Point projets du lundi
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code de l'interface
-- (sans cette migration, le pop-up du lundi ne s'ouvre pas et rien d'autre ne change).
-- Sans danger à réexécuter (if not exists / drop … if exists / create or replace).
--
--   projets_points            une ligne par projet et par semaine : les réponses du point projets.
--                             semaine = le lundi de la semaine (heure de l'Est). Une seule ligne par (semaine, projet) :
--                             revenir sur un projet la même semaine met sa ligne à jour.
--   projets_points_semaines   une ligne par semaine : priorités, charge, projets mis en pause à la fin, et termine_le
--                             (le point est fait : plus de pop-up jusqu'au lundi suivant).
--
-- Les réponses agissent aussi sur le reste d'ORBITE (fait par l'interface, au clic sur « Suivant ») :
--   prochaine action « En faire une tâche » → une tâche « À faire » du projet (tache_id);
--   bloquant « Oui » → une tâche « En attente » de la personne ou compagnie choisie (attente_id, visible dans Délégations);
--   nouvelle date cible, plus de cible ou nouveau statut → mis à jour dans le projet (valeurs d'avant gardées ici).

create table if not exists public.projets_points (
  id uuid primary key default gen_random_uuid(),
  semaine date not null,
  projet_id uuid not null references public.projets(id) on delete cascade,
  passe boolean not null default false,
  meteo text check (meteo in ('vert', 'jaune', 'rouge')),
  meteo_calculee text,
  taches_faites text[] not null default '{}',
  avance text,
  prochaine_action text,
  tache_id uuid references public.actions(id) on delete set null,
  bloquant boolean not null default false,
  bloquant_qui_id uuid references public.personnes(id) on delete set null,
  bloquant_quoi text,
  attente_id uuid references public.actions(id) on delete set null,
  cible_reponse text check (cible_reponse in ('oui', 'nouvelle', 'aucune')),
  cible_avant date,
  cible_apres date,
  decision text,
  statut_avant text,
  statut_apres text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint projets_points_unique unique (semaine, projet_id),
  constraint projets_points_lundi check (extract(isodow from semaine) = 1)
);
comment on table public.projets_points is 'Point projets du lundi : réponses par projet et par semaine (semaine = date du lundi).';
comment on column public.projets_points.meteo is 'vert = sur la bonne voie · jaune = à surveiller · rouge = en difficulté.';
comment on column public.projets_points.meteo_calculee is 'Santé calculée par ORBITE au moment du point (ok, risque, ko, neutre), pour comparer avec la météo choisie.';
comment on column public.projets_points.taches_faites is 'Titres des tâches du projet terminées depuis le lundi précédent (copie au moment du point).';
comment on column public.projets_points.passe is 'Projet passé sans réponse cette semaine.';
create index if not exists projets_points_projet_idx on public.projets_points (projet_id, semaine desc);

create table if not exists public.projets_points_semaines (
  semaine date primary key,
  priorites uuid[] not null default '{}',
  charge text check (charge in ('legere', 'normale', 'chargee')),
  en_pause uuid[] not null default '{}',
  termine_le timestamptz,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint projets_points_semaines_lundi check (extract(isodow from semaine) = 1)
);
comment on table public.projets_points_semaines is 'Point projets du lundi : bilan de la semaine (3 priorités, charge, projets mis en pause, fin du point).';

create or replace function prive.points_maj_le() returns trigger
language plpgsql set search_path to 'public' as $$
begin new.maj_le := now(); return new; end $$;
drop trigger if exists projets_points_maj on public.projets_points;
create trigger projets_points_maj before update on public.projets_points for each row execute function prive.points_maj_le();
drop trigger if exists projets_points_semaines_maj on public.projets_points_semaines;
create trigger projets_points_semaines_maj before update on public.projets_points_semaines for each row execute function prive.points_maj_le();

-- RLS : comme les autres tables d'ORBITE, seul le compte propriétaire lit et écrit.
alter table public.projets_points enable row level security;
alter table public.projets_points_semaines enable row level security;
drop policy if exists "proprio tout" on public.projets_points;
create policy "proprio tout" on public.projets_points for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
drop policy if exists "proprio tout" on public.projets_points_semaines;
create policy "proprio tout" on public.projets_points_semaines for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
