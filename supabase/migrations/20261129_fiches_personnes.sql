-- ORBITE · Lot 15 · Fiches personnes (grade, domaine, niveau de sécurité)
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code de l'interface.
-- Sans danger à réexécuter (if not exists / drop … if exists / create or replace).
-- ⚠ Remplacée en partie par 20261130_lot16_compagnies_domaines_numeros_validite.sql : une fois celle-ci exécutée,
--    NE PLUS réexécuter ce fichier (il remettrait l'ancien déclencheur de numérotation).
--
-- Une fiche n'est pas une nouvelle table : c'est la personne du répertoire (public.personnes), enrichie.
-- Toutes les nouvelles colonnes sont facultatives : les personnes existantes restent valides telles quelles.
--
--   personnes.grade             1 à 20 (échelle fixe, définie dans lot15.js). Vide = pas de fiche.
--   personnes.domaine_id        domaine de vie (public.domaines, la même liste que les tâches et projets).
--   personnes.sphere            'personnel' | 'professionnel' | 'les_deux'.
--   personnes.relation_role     texte libre (ex. « Voisin, prête sa remorque »).
--   personnes.est_titulaire     true pour UNE seule fiche : la mienne. Seule fiche qui peut porter le grade 20.
--   personnes.numero_personnel  'P-0001', 'P-0002'… attribué par le déclencheur ci-dessous au premier
--                               enregistrement avec un grade. Ne change plus ensuite (même si le grade est retiré).
--   domaines.couleur            couleur du bandeau des fiches (#RRGGBB), modifiable dans Réglages › Domaines de vie.
--
-- Le niveau de sécurité (NS-0 à NS-5) n'est PAS une colonne : il est toujours calculé depuis le grade.
-- RLS : la politique existante « proprio tout » de personnes et de domaines couvre déjà les nouvelles colonnes.

/* ---------- 1. Couleur des domaines ---------- */
alter table public.domaines add column if not exists couleur text;
alter table public.domaines drop constraint if exists domaines_couleur_check;
alter table public.domaines add constraint domaines_couleur_check check (couleur is null or couleur ~ '^#[0-9A-Fa-f]{6}$');
comment on column public.domaines.couleur is 'Couleur du bandeau des fiches personnes (#RRGGBB). Vide = gris.';

-- Couleurs de départ (seulement si aucune couleur n'est encore choisie). Les domaines non nommés ici restent gris.
update public.domaines set couleur = case nom
    when 'Personnel'                   then '#e8e4d8'
    when 'Famille et relations'        then '#5b7fa6'
    when 'Maison et biens'             then '#5d7a63'
    when 'Santé et bien-être'          then '#7d4453'
    when 'Finances et administration'  then '#a63a2e'
    when 'Travail'                     then '#33566e'
    when 'Apprentissage et création'   then '#c9971f'
    when 'Loisirs et voyages'          then '#7a6a9f'
    when 'Études & formation'          then '#8a8578'
  end
  where couleur is null;

/* ---------- 2. Colonnes de la fiche ---------- */
alter table public.personnes
  add column if not exists numero_personnel text,
  add column if not exists domaine_id uuid references public.domaines(id) on delete set null,
  add column if not exists sphere text,
  add column if not exists grade smallint,
  add column if not exists relation_role text,
  add column if not exists est_titulaire boolean not null default false;

comment on column public.personnes.numero_personnel is 'N° personnel P-0001… attribué au premier grade enregistré (déclencheur personnes_numero). Jamais modifié.';
comment on column public.personnes.domaine_id is 'Domaine de vie de la fiche personne (couleur du bandeau).';
comment on column public.personnes.sphere is 'Sphère de la fiche : personnel, professionnel ou les_deux.';
comment on column public.personnes.grade is 'Grade de la fiche personne, 1 à 20. Le niveau de sécurité en est déduit (jamais stocké).';
comment on column public.personnes.relation_role is 'Relation ou rôle de la personne pour moi (texte libre).';
comment on column public.personnes.est_titulaire is 'Ma propre fiche (une seule). Seule fiche autorisée au grade 20.';

alter table public.personnes drop constraint if exists personnes_numero_personnel_key;
alter table public.personnes add constraint personnes_numero_personnel_key unique (numero_personnel);

alter table public.personnes drop constraint if exists personnes_grade_check;
alter table public.personnes add constraint personnes_grade_check check (grade is null or grade between 1 and 20);

alter table public.personnes drop constraint if exists personnes_sphere_check;
alter table public.personnes add constraint personnes_sphere_check check (sphere is null or sphere in ('personnel', 'professionnel', 'les_deux'));

-- Le grade 20 (Centre) est réservé à la fiche titulaire.
alter table public.personnes drop constraint if exists personnes_grade_20_reserve;
alter table public.personnes add constraint personnes_grade_20_reserve check (grade is distinct from 20 or est_titulaire);

-- Fiches réservées aux personnes (pas aux équipes ni aux fiches de contact de compagnie).
alter table public.personnes drop constraint if exists personnes_fiche_personne_seulement;
alter table public.personnes add constraint personnes_fiche_personne_seulement check (grade is null or nature = 'Personne');
alter table public.personnes drop constraint if exists personnes_titulaire_personne;
alter table public.personnes add constraint personnes_titulaire_personne check (not est_titulaire or nature = 'Personne');

-- Une seule fiche titulaire.
create unique index if not exists personnes_un_seul_titulaire on public.personnes (est_titulaire) where est_titulaire;

create index if not exists personnes_grade_idx on public.personnes (grade) where grade is not null;

/* ---------- 3. Numéro personnel ---------- */
create sequence if not exists prive.numero_personnel_seq;

create or replace function prive.personne_numero() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  -- Un numéro déjà attribué ne change jamais (ni à la main, ni en retirant le grade).
  if tg_op = 'UPDATE' and old.numero_personnel is not null then
    new.numero_personnel := old.numero_personnel;
    return new;
  end if;
  -- Premier grade enregistré : on attribue le numéro suivant.
  if new.grade is not null and new.numero_personnel is null then
    new.numero_personnel := 'P-' || lpad(nextval('prive.numero_personnel_seq')::text, 4, '0');
  end if;
  return new;
end $$;

drop trigger if exists personnes_numero on public.personnes;
create trigger personnes_numero before insert or update on public.personnes
  for each row execute function prive.personne_numero();
