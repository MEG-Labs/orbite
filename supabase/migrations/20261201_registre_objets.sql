-- ORBITE · Lot 17 · Registre des objets numérotés
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code de l'interface
-- (sans la migration, le module Registre affiche seulement un message qui renvoie ici).
-- Sans danger à réexécuter (if not exists / drop … if exists / create or replace).
--
-- UN SEUL registre pour tout ce qui porte un numéro. Le dépôt ne connaît que le MÉCANISME :
-- aucune famille, sous-famille, division, préfixe ou champ métier n'est créé ici. Tout se saisit dans
-- ORBITE › Réglages › Registre.
--
--   divisions            code de 3 chiffres + nom (le site / la division). Code figé dès qu'un objet l'utilise.
--   registre_familles    familles ET sous-familles (parent_id non nul = sous-famille, un seul niveau).
--                        Préfixe unique sur toute la table (familles et sous-familles confondues), en majuscules,
--                        figé dès que la (sous-)famille a un objet. champs_specifiques = définition des champs
--                        propres (jsonb, tableau). Une sous-famille hérite des champs de sa famille.
--   registre_compteurs   dernier NNN attribué pour chaque couple ((sous-)famille + division). Écrit seulement par
--                        le déclencheur (aucune écriture directe depuis l'interface), jamais décrémenté.
--   registre_objets      une fiche = un objet. numero_enregistrement = PRÉFIXE-DIVISION-NNN, formé par la base
--                        à l'insertion, figé ensuite. Famille et division ne changent plus après la création.
--                        Une fiche ne se supprime pas : on l'archive (etat = 'archive'). Son numéro reste pris.
--   liens_objets         liens orientés source → cible avec un type (prédéfini ou libre). Cascade à la suppression
--                        d'une fiche (cas qui ne survient qu'en SQL, voir plus bas). L'archivage garde les liens.
--
-- Conventions ORBITE suivies (au lieu de created_at / updated_at de la spécification) : cree_le / maj_le,
-- politique RLS « proprio tout » via prive.est_proprietaire(), fonctions de déclencheur dans le schéma prive.

/* ---------- 1. Divisions ---------- */
create table if not exists public.divisions (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  nom text not null,
  archivee boolean not null default false,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint divisions_code_unique unique (code),
  constraint divisions_code_format check (code ~ '^[0-9]{3}$'),
  constraint divisions_nom_rempli check (btrim(nom) <> '')
);
comment on table public.divisions is 'Divisions / sites du registre : code de 3 chiffres (segment du milieu des numéros) + nom. Saisies dans Réglages.';
comment on column public.divisions.code is 'Exactement 3 chiffres. Figé dès qu''un objet du registre utilise la division.';

/* ---------- 2. Familles et sous-familles ---------- */
create table if not exists public.registre_familles (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.registre_familles(id) on delete restrict,
  nom text not null,
  prefixe text not null,
  description text,
  libelle_reference text,
  libelle_verification text,
  libelle_echeance text,
  champs_specifiques jsonb not null default '[]'::jsonb,
  archivee boolean not null default false,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint registre_familles_nom_unique unique (nom),
  constraint registre_familles_prefixe_unique unique (prefixe),
  constraint registre_familles_prefixe_format check (prefixe ~ '^[A-Z][A-Z0-9]{0,9}$'),
  constraint registre_familles_nom_rempli check (btrim(nom) <> ''),
  constraint registre_familles_champs_tableau check (jsonb_typeof(champs_specifiques) = 'array'),
  constraint registre_familles_pas_soi check (parent_id is null or parent_id <> id)
);
comment on table public.registre_familles is 'Familles du registre (parent_id nul) et sous-familles (parent_id = famille). Données saisies dans Réglages, jamais dans le code.';
comment on column public.registre_familles.prefixe is 'Préfixe des numéros, unique (familles et sous-familles confondues), majuscules. Figé dès le premier objet.';
comment on column public.registre_familles.libelle_reference is 'Libellé de la référence externe pour cette famille (ex. « N° de série »). Vide = hérité de la famille parente, sinon « Référence externe ».';
comment on column public.registre_familles.libelle_verification is 'Libellé de date_derniere_verification pour cette famille. Vide = hérité, sinon « Dernière vérification ».';
comment on column public.registre_familles.libelle_echeance is 'Libellé de date_echeance pour cette famille (ex. « Prochaine inspection »). Vide = hérité, sinon « Échéance ».';
comment on column public.registre_familles.champs_specifiques is 'Tableau de champs : {"cle","libelle","type":"texte|date|nombre|liste|lien","obligatoire":bool,"options":[…]}. Une sous-famille hérite des champs de sa famille.';
create index if not exists registre_familles_parent_idx on public.registre_familles (parent_id);

/* ---------- 3. Compteurs par ((sous-)famille + division) ---------- */
create table if not exists public.registre_compteurs (
  famille_id uuid not null references public.registre_familles(id) on delete cascade,
  division_id uuid not null references public.divisions(id) on delete cascade,
  dernier_numero integer not null default 0 check (dernier_numero >= 0),
  maj_le timestamptz not null default now(),
  primary key (famille_id, division_id)
);
comment on table public.registre_compteurs is 'Dernier NNN attribué par couple ((sous-)famille + division). Écrit seulement par prive.registre_numeroter(); jamais décrémenté.';

/* ---------- 4. Objets ---------- */
create table if not exists public.registre_objets (
  id uuid primary key default gen_random_uuid(),
  famille_id uuid not null references public.registre_familles(id) on delete restrict,
  division_id uuid not null references public.divisions(id) on delete restrict,
  numero_enregistrement text not null,
  libelle text not null,
  reference_externe text,
  localisation text,
  -- ⚠ Liste des états : garder identique à ETATS de lot17.js.
  etat text not null default 'en_service',
  date_enregistrement date not null default ((now() at time zone 'America/Toronto')::date),
  date_derniere_verification date,
  date_echeance date,
  personne_id uuid references public.personnes(id) on delete set null,
  donnees_specifiques jsonb not null default '{}'::jsonb,
  notes text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint registre_objets_numero_unique unique (numero_enregistrement),
  constraint registre_objets_libelle_rempli check (btrim(libelle) <> ''),
  constraint registre_objets_etat check (etat in ('en_service', 'en_reserve', 'en_reparation', 'prete', 'archive')),
  constraint registre_objets_donnees_objet check (jsonb_typeof(donnees_specifiques) = 'object')
);
comment on table public.registre_objets is 'Registre des objets numérotés (équipements, étiquettes, formulaires, formations, procédures… selon les familles saisies).';
comment on column public.registre_objets.numero_enregistrement is 'PRÉFIXE-DIVISION-NNN, formé par la base à l''insertion (NNN sur 3 chiffres, puis 1000 au-delà de 999). Jamais modifié, jamais réutilisé.';
comment on column public.registre_objets.reference_externe is 'Le numéro que l''objet porte déjà : n° de série, d''étiquette, de formulaire, d''attestation, de procédure…';
comment on column public.registre_objets.date_echeance is 'Fin de garantie, prochaine inspection, expiration, recyclage, révision prévue… selon la famille. Alimente les alertes (bientôt ≤ 30 j, expirée).';
comment on column public.registre_objets.etat is 'en_service | en_reserve | en_reparation | prete | archive (archive = retiré : la fiche reste, son numéro reste pris).';
create index if not exists registre_objets_famille_idx on public.registre_objets (famille_id);
create index if not exists registre_objets_division_idx on public.registre_objets (division_id);
create index if not exists registre_objets_echeance_idx on public.registre_objets (date_echeance) where date_echeance is not null;
create index if not exists registre_objets_reference_idx on public.registre_objets (lower(reference_externe));
create index if not exists registre_objets_personne_idx on public.registre_objets (personne_id);

/* ---------- 5. Liens entre objets ---------- */
create table if not exists public.liens_objets (
  id uuid primary key default gen_random_uuid(),
  objet_source_id uuid not null references public.registre_objets(id) on delete cascade,
  objet_cible_id uuid not null references public.registre_objets(id) on delete cascade,
  type_lien text not null,
  notes text,
  cree_le timestamptz not null default now(),
  constraint liens_objets_pas_soi check (objet_source_id <> objet_cible_id),
  constraint liens_objets_type_rempli check (btrim(type_lien) <> ''),
  constraint liens_objets_unique unique (objet_source_id, objet_cible_id, type_lien)
);
comment on table public.liens_objets is 'Liens orientés entre objets du registre (source → cible, type prédéfini ou libre). Affichés sur les deux fiches; un seul enregistrement par lien.';
create index if not exists liens_objets_cible_idx on public.liens_objets (objet_cible_id);

/* ---------- 6. Règles (déclencheurs) ---------- */

-- Divisions : code figé dès qu'un objet l'utilise.
create or replace function prive.registre_division_regles() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.code is distinct from old.code and exists (select 1 from registre_objets o where o.division_id = old.id) then
    raise exception 'Le code de la division % ne peut plus changer : des objets du registre portent déjà ce code dans leur numéro.', old.code;
  end if;
  new.maj_le := now();
  return new;
end $$;
drop trigger if exists divisions_regles on public.divisions;
create trigger divisions_regles before update on public.divisions for each row execute function prive.registre_division_regles();

-- Familles : préfixe en majuscules, figé dès le premier objet; un seul niveau de sous-famille.
create or replace function prive.registre_famille_regles() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  new.prefixe := upper(btrim(new.prefixe));
  new.nom := btrim(new.nom);
  if new.parent_id is not null then
    if exists (select 1 from registre_familles p where p.id = new.parent_id and p.parent_id is not null) then
      raise exception 'Une sous-famille ne peut pas avoir elle-même de sous-familles (un seul niveau).';
    end if;
    if tg_op = 'UPDATE' and exists (select 1 from registre_familles e where e.parent_id = new.id) then
      raise exception 'Cette famille a des sous-familles : elle ne peut pas devenir une sous-famille.';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if new.prefixe is distinct from old.prefixe and exists (select 1 from registre_objets o where o.famille_id = old.id) then
      raise exception 'Le préfixe % ne peut plus changer : des objets du registre le portent déjà dans leur numéro.', old.prefixe;
    end if;
    new.maj_le := now();
  end if;
  return new;
end $$;
drop trigger if exists registre_familles_regles on public.registre_familles;
create trigger registre_familles_regles before insert or update on public.registre_familles for each row execute function prive.registre_famille_regles();

-- Objets, à l'insertion : numéro PRÉFIXE-DIVISION-NNN attribué dans la même transaction.
-- L'insert … on conflict do update verrouille la ligne du compteur : deux créations simultanées attendent
-- leur tour et ne reçoivent jamais le même numéro. Le numéro envoyé par l'interface est toujours ignoré.
create or replace function prive.registre_numeroter() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  pre text; fam_archivee boolean; div_code text; div_archivee boolean; n integer;
begin
  select f.prefixe, f.archivee into pre, fam_archivee from registre_familles f where f.id = new.famille_id;
  if not found then raise exception 'Famille inconnue.'; end if;
  if fam_archivee then raise exception 'La famille % est archivée : on ne peut plus y créer d''objet.', pre; end if;
  select d.code, d.archivee into div_code, div_archivee from divisions d where d.id = new.division_id;
  if not found then raise exception 'Division inconnue.'; end if;
  if div_archivee then raise exception 'La division % est archivée : on ne peut plus y créer d''objet.', div_code; end if;

  insert into registre_compteurs as c (famille_id, division_id, dernier_numero)
    values (new.famille_id, new.division_id, 1)
    on conflict (famille_id, division_id) do update set dernier_numero = c.dernier_numero + 1, maj_le = now()
    returning c.dernier_numero into n;

  new.numero_enregistrement := pre || '-' || div_code || '-' || case when n < 1000 then lpad(n::text, 3, '0') else n::text end;
  new.cree_le := now(); new.maj_le := now();
  return new;
end $$;
drop trigger if exists registre_objets_numeroter on public.registre_objets;
create trigger registre_objets_numeroter before insert on public.registre_objets for each row execute function prive.registre_numeroter();

-- Objets, à la modification : numéro, famille et division figés.
create or replace function prive.registre_objet_fige() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if new.famille_id is distinct from old.famille_id then
    raise exception 'La famille d''un objet ne change pas après sa création : archive la fiche et crée-la dans la bonne famille.';
  end if;
  if new.division_id is distinct from old.division_id then
    raise exception 'La division d''un objet ne change pas après sa création : archive la fiche et crée-la dans la bonne division (lien « remplace »).';
  end if;
  new.numero_enregistrement := old.numero_enregistrement;
  new.cree_le := old.cree_le;
  new.maj_le := now();
  return new;
end $$;
drop trigger if exists registre_objets_fige on public.registre_objets;
create trigger registre_objets_fige before update on public.registre_objets for each row execute function prive.registre_objet_fige();

-- Objets : pas de suppression (décision : archivage seulement). Pour une vraie suppression exceptionnelle,
-- dans le SQL Editor seulement :  begin; set local orbite.registre_suppression = 'oui'; delete from public.registre_objets where …; commit;
-- (ses liens partent alors en cascade; son numéro reste quand même pris, le compteur ne recule jamais).
create or replace function prive.registre_objet_pas_de_suppression() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if coalesce(current_setting('orbite.registre_suppression', true), '') <> 'oui' then
    raise exception 'Une fiche du registre ne se supprime pas : archive-la (état « Retiré / archivé »). Son numéro reste pris.';
  end if;
  return old;
end $$;
drop trigger if exists registre_objets_pas_de_suppression on public.registre_objets;
create trigger registre_objets_pas_de_suppression before delete on public.registre_objets for each row execute function prive.registre_objet_pas_de_suppression();

-- Compteurs : jamais décrémentés.
create or replace function prive.registre_compteur_monte() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if new.dernier_numero < old.dernier_numero then raise exception 'Un compteur du registre ne recule jamais.'; end if;
  return new;
end $$;
drop trigger if exists registre_compteurs_monte on public.registre_compteurs;
create trigger registre_compteurs_monte before update on public.registre_compteurs for each row execute function prive.registre_compteur_monte();

/* ---------- 7. RLS : comme les autres tables d'ORBITE, seul le compte propriétaire lit et écrit ---------- */
alter table public.divisions enable row level security;
alter table public.registre_familles enable row level security;
alter table public.registre_compteurs enable row level security;
alter table public.registre_objets enable row level security;
alter table public.liens_objets enable row level security;

drop policy if exists "proprio tout" on public.divisions;
create policy "proprio tout" on public.divisions for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
drop policy if exists "proprio tout" on public.registre_familles;
create policy "proprio tout" on public.registre_familles for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
drop policy if exists "proprio tout" on public.registre_objets;
create policy "proprio tout" on public.registre_objets for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
drop policy if exists "proprio tout" on public.liens_objets;
create policy "proprio tout" on public.liens_objets for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
-- Compteurs : lecture seulement pour le propriétaire; seul le déclencheur (security definer) écrit.
drop policy if exists "proprio tout" on public.registre_compteurs;
drop policy if exists "proprio lecture" on public.registre_compteurs;
create policy "proprio lecture" on public.registre_compteurs for select to authenticated using (prive.est_proprietaire());

-- Vérification après exécution (doit renvoyer 5 lignes, rowsecurity = true) :
--   select tablename, rowsecurity from pg_tables where schemaname = 'public'
--    and tablename in ('divisions','registre_familles','registre_compteurs','registre_objets','liens_objets');
