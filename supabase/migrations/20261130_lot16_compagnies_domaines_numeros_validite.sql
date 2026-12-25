-- ORBITE · Lot 16 · Compagnies et domaines multiples, deux numéros, période de validité
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), PUIS pousser le code de l'interface tout de suite
-- après (le code du lot 15 déjà en ligne lit encore personnes.domaine_id et l'ancien numero_personnel, changés ici).
-- Sans danger à réexécuter (if not exists / drop … if exists / create or replace / where not exists).
-- Après cette migration, NE PLUS réexécuter 20261129_fiches_personnes.sql (elle remettrait l'ancien déclencheur).
--
-- 1. personnes_compagnies : une ligne par compagnie d'une personne, avec son département DANS cette compagnie.
--      principale = true pour une seule ligne par personne. personnes.compagnie_id et personnes.departement_id
--      restent en place et suivent automatiquement la ligne principale (déclencheur), pour que tout le code
--      existant qui les lit continue de fonctionner.
--      Les fiches de contact des compagnies (nature 'Organisation') n'ont pas de ligne ici : elles gardent compagnie_id.
-- 2. personnes.domaine_ids : liste des domaines de la fiche (remplace personnes.domaine_id du lot 15).
--      L'ordre affiché sur la carte suit domaines.ordre, peu importe l'ordre dans la liste.
-- 3. Deux numéros, attribués ensemble au premier enregistrement avec un grade, puis figés pour toujours :
--      numero_enregistrement  'P-0001'… (l'ancien numero_personnel du lot 15, renommé; encodé dans le code-barres)
--      numero_personnel       'RM-AAAA-II-NNN' : RM = Registre, AAAA = année d'enregistrement (heure de l'Est),
--                             II = initiales (prénom puis nom de famille, sans accents; « NOM, Prénom » compris),
--                             NNN = rang global, jamais remis à zéro (001, 002… puis 1000 au-delà de 999).
-- 4. Période de validité de la carte : valide_du / valide_jusqu_au (dernier jour inclus), calculées par la base.
--      Durée selon la classe du grade (plus courte en haut de l'échelle) : I 5 ans · II 3 ans · III 2 ans ·
--      IV 1 an · V 6 mois · VI 3 mois (fonction prive.duree_validite, à garder identique à DUREES_VALIDITE de lot15.js).
--      Redémarre (au jour même) à chaque changement de grade, et quand l'interface change valide_du (« Renouveler la
--      carte »). Toute autre modification des deux dates est ignorée. Sans grade : pas de période.

/* ---------- 1. Compagnies multiples ---------- */
create table if not exists public.personnes_compagnies (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null references public.personnes(id) on delete cascade,
  compagnie_id uuid not null references public.unites(id) on delete cascade,
  departement_id uuid references public.unites(id) on delete set null,
  principale boolean not null default false,
  cree_le timestamptz not null default now(),
  constraint personnes_compagnies_unique unique (personne_id, compagnie_id)
);
comment on table public.personnes_compagnies is 'Compagnies d''une personne (plusieurs possibles), avec son département dans chacune. Une seule principale.';
comment on column public.personnes_compagnies.compagnie_id is 'Unité de catégorie Organisation (la compagnie).';
comment on column public.personnes_compagnies.departement_id is 'Département de la personne dans CETTE compagnie (facultatif).';
comment on column public.personnes_compagnies.principale is 'Compagnie principale : recopiée dans personnes.compagnie_id et personnes.departement_id.';
create unique index if not exists personnes_compagnies_une_principale on public.personnes_compagnies (personne_id) where principale;
create index if not exists personnes_compagnies_compagnie_idx on public.personnes_compagnies (compagnie_id);

-- RLS : comme les autres tables d'ORBITE, seul le compte propriétaire lit et écrit.
alter table public.personnes_compagnies enable row level security;
drop policy if exists "proprio tout" on public.personnes_compagnies;
create policy "proprio tout" on public.personnes_compagnies for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());

-- personnes.compagnie_id / departement_id = la ligne principale (sinon la plus ancienne).
create or replace function prive.personne_compagnie_principale() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  pid uuid;
  cie uuid; dep uuid;
begin
  if tg_op = 'DELETE' then pid := old.personne_id; else pid := new.personne_id; end if;
  select pc.compagnie_id, pc.departement_id into cie, dep
    from personnes_compagnies pc where pc.personne_id = pid
    order by pc.principale desc, pc.cree_le limit 1;
  -- Plus aucune compagnie : on ne touche à rien (l'interface vide elle-même compagnie_id et departement_id).
  if not found then return null; end if;
  update personnes set compagnie_id = cie, departement_id = dep
    where id = pid and nature <> 'Organisation'
      and (compagnie_id is distinct from cie or departement_id is distinct from dep);
  return null;
end $$;

drop trigger if exists personnes_compagnies_principale on public.personnes_compagnies;
create trigger personnes_compagnies_principale after insert or update or delete on public.personnes_compagnies
  for each row execute function prive.personne_compagnie_principale();

-- Reprise des données : la compagnie actuelle de chaque personne devient sa compagnie principale.
-- Une personne rattachée seulement à un département reçoit la compagnie de ce département (en remontant l'arbre).
with recursive chaine as (
  select p.id as pid, u.id as uid, u.parent_id, u.categorie, 0 as n
    from public.personnes p join public.unites u on u.id = coalesce(p.compagnie_id, p.departement_id)
   where p.nature <> 'Organisation'
  union all
  select c.pid, u.id, u.parent_id, u.categorie, c.n + 1
    from chaine c join public.unites u on u.id = c.parent_id
   where c.categorie <> 'Organisation' and c.n < 20
)
insert into public.personnes_compagnies (personne_id, compagnie_id, departement_id, principale)
select distinct on (c.pid) c.pid, c.uid, p.departement_id, true
  from chaine c join public.personnes p on p.id = c.pid
 where c.categorie = 'Organisation'
   and not exists (select 1 from public.personnes_compagnies x where x.personne_id = c.pid)
 order by c.pid, c.n;

/* ---------- 2. Domaines multiples ---------- */
alter table public.personnes add column if not exists domaine_ids uuid[] not null default '{}';
comment on column public.personnes.domaine_ids is 'Domaines de la fiche personne (un ou plusieurs). Carte : une bande de couleur par domaine, à parts égales.';

-- Reprise : l'ancien domaine unique (lot 15) devient le premier de la liste, puis la colonne est retirée.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'personnes' and column_name = 'domaine_id') then
    update public.personnes set domaine_ids = array[domaine_id] where domaine_id is not null and domaine_ids = '{}';
    alter table public.personnes drop column domaine_id;
  end if;
end $$;

create index if not exists personnes_domaine_ids_idx on public.personnes using gin (domaine_ids);

/* ---------- 3. Deux numéros ---------- */
-- L'ancien numero_personnel (P-0001) devient numero_enregistrement.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'personnes' and column_name = 'numero_personnel')
     and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'personnes' and column_name = 'numero_enregistrement') then
    alter table public.personnes rename column numero_personnel to numero_enregistrement;
    alter table public.personnes rename constraint personnes_numero_personnel_key to personnes_numero_enregistrement_key;
  end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'prive' and c.relname = 'numero_personnel_seq')
     and not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'prive' and c.relname = 'numero_enregistrement_seq') then
    alter sequence prive.numero_personnel_seq rename to numero_enregistrement_seq;
  end if;
end $$;
create sequence if not exists prive.numero_enregistrement_seq;
create sequence if not exists prive.numero_rm_seq;
comment on column public.personnes.numero_enregistrement is 'N° d''enregistrement P-0001… (code-barres), attribué au premier grade enregistré. Jamais modifié.';

alter table public.personnes add column if not exists numero_personnel text;
alter table public.personnes drop constraint if exists personnes_numero_personnel_key;
alter table public.personnes add constraint personnes_numero_personnel_key unique (numero_personnel);
comment on column public.personnes.numero_personnel is 'N° personnel RM-AAAA-II-NNN (année d''enregistrement, initiales, rang global). Jamais modifié.';

-- Initiales : 1re lettre du prénom + 1re lettre du nom de famille, sans accents. « Marc Gauthier » et « GAUTHIER, Marc » → MG.
-- « Jean-Sébastien Tremblay-Côté » → JT. Un seul mot → 1re lettre + X.
create or replace function prive.initiales(nom text) returns text
language plpgsql immutable set search_path to 'public' as $$
declare
  t text := upper(translate(coalesce(nom, ''),
    'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝ',
    'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUY'));
  mots text[]; prenom text; famille text;
begin
  if position(',' in t) > 0 then
    famille := btrim(split_part(t, ',', 1)); prenom := btrim(split_part(t, ',', 2));
  else
    mots := regexp_split_to_array(btrim(t), '\s+');
    prenom := mots[1];
    famille := case when coalesce(array_length(mots, 1), 0) > 1 then mots[array_length(mots, 1)] else '' end;
  end if;
  return coalesce(nullif(left(regexp_replace(prenom, '[^A-Z]', '', 'g'), 1), ''), 'X')
      || coalesce(nullif(left(regexp_replace(famille, '[^A-Z]', '', 'g'), 1), ''), 'X');
end $$;

/* ---------- 4. Période de validité ---------- */
alter table public.personnes
  add column if not exists valide_du date,
  add column if not exists valide_jusqu_au date;
comment on column public.personnes.valide_du is 'Début de validité de la carte (jour du dernier changement de grade ou renouvellement).';
comment on column public.personnes.valide_jusqu_au is 'Dernier jour de validité de la carte (inclus) : valide_du + durée de la classe − 1 jour.';
create index if not exists personnes_valide_jusqu_au_idx on public.personnes (valide_jusqu_au) where valide_jusqu_au is not null;

create or replace function prive.duree_validite(g int) returns interval
language sql immutable as $$
  select case
    when g >= 19 then interval '3 months'
    when g >= 16 then interval '6 months'
    when g >= 13 then interval '1 year'
    when g >= 9  then interval '2 years'
    when g >= 5  then interval '3 years'
    else interval '5 years' end
$$;

-- Déclencheur de la fiche (remplace celui du lot 15, même nom) : numéros et validité.
create or replace function prive.personne_numero() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  auj date := (now() at time zone 'America/Toronto')::date;
  nouvelle_periode boolean := false;
begin
  -- Numéros déjà attribués : figés (ni à la main, ni en retirant le grade, ni en corrigeant le nom).
  if tg_op = 'UPDATE' then
    if old.numero_enregistrement is not null then new.numero_enregistrement := old.numero_enregistrement; end if;
    if old.numero_personnel is not null then new.numero_personnel := old.numero_personnel; end if;
  end if;
  -- Premier grade enregistré : les deux numéros.
  if new.grade is not null and new.numero_enregistrement is null then
    new.numero_enregistrement := 'P-' || lpad(nextval('prive.numero_enregistrement_seq')::text, 4, '0');
  end if;
  if new.grade is not null and new.numero_personnel is null then
    new.numero_personnel := 'RM-' || to_char(auj, 'YYYY') || '-' || prive.initiales(new.nom) || '-'
                         || lpad(nextval('prive.numero_rm_seq')::text, 3, '0');
  end if;

  -- Validité.
  if new.grade is null then
    new.valide_du := null; new.valide_jusqu_au := null;
    return new;
  end if;
  if tg_op = 'INSERT' then
    nouvelle_periode := true;
  elsif old.grade is distinct from new.grade or old.valide_du is null then
    nouvelle_periode := true;                                  -- changement de grade (ou première période)
  elsif new.valide_du is distinct from old.valide_du then
    nouvelle_periode := true;                                  -- « Renouveler la carte »
  end if;
  if nouvelle_periode then
    new.valide_du := auj;
    new.valide_jusqu_au := (auj + prive.duree_validite(new.grade) - interval '1 day')::date;
  else
    new.valide_du := old.valide_du; new.valide_jusqu_au := old.valide_jusqu_au;   -- dates non modifiables à la main
  end if;
  return new;
end $$;

drop trigger if exists personnes_numero on public.personnes;
create trigger personnes_numero before insert or update on public.personnes
  for each row execute function prive.personne_numero();

-- Reprise : fiches déjà gradées sans n° personnel ou sans période (le déclencheur les complète).
update public.personnes set grade = grade where grade is not null and (numero_personnel is null or valide_du is null);
