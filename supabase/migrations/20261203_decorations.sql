-- ORBITE · Lot 19 · Décorations attribuables
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), APRÈS les migrations du lot 17 et AVANT de pousser le
-- code de l'interface (sans la migration, la vue Décorations affiche seulement un message qui renvoie ici).
-- Sans danger à réexécuter (if not exists / drop … if exists / create or replace).
--
-- Le CATALOGUE des 8 décorations (DEC-01 à DEC-08) n'est pas en base : c'est la constante DECORATIONS de lot19.js,
-- fixe, comme l'échelle des grades. La base ne connaît que le registre d'attribution :
--
--   decorations_attributions  une ligne = une attribution, numérotée par la base DEC-0X-AAAA-NNN
--                             (0X = n° de la décoration, AAAA = année de date_attribution, NNN = rang global de l'année,
--                             3 chiffres puis 1000 au-delà de 999). Figée, jamais réutilisée. Le titulaire est une fiche
--                             personne existante (public.personnes, nature « Personne », avec un N° P-).
--                             Pas de suppression : une attribution erronée s'ANNULE (motif obligatoire); sa ligne et son
--                             numéro restent. Champs structurants figés : correction = annuler + recréer.
--   decorations_compteurs     dernier NNN attribué par année civile. Écrit seulement par le déclencheur, jamais décrémenté,
--                             même après une annulation.
--
-- Règles vérifiées ici (le formulaire fait les mêmes vérifications avant l'envoi; la base reste le garde-fou) :
-- champs requis par décoration, seuils de durée (DEC-01, DEC-02, DEC-07), progression d'échelon (DEC-01), périodes
-- DEC-02 sans chevauchement, plafonds (DEC-02 : 5, DEC-03 : 11, DEC-04 : 4, DEC-06 : 4), règle des 5 ans et du domaine
-- (DEC-05), unicités (DEC-07, DEC-08 par personne, DEC-08 par année, dossier DEC-04, événement DEC-06).
-- Les attributions annulées sont exclues de tous les contrôles.
-- Les messages de refus commencent par « DECORATION: » et sont lisibles tels quels : l'interface les affiche.
--
-- ⚠ Les valeurs numériques (seuils 3 / 7 / 15 ans, 12 mois, 5 ans, plafonds 5 / 11 / 4 / 4) existent AUSSI dans la
--   constante DECORATIONS de lot19.js : modifier les deux ensemble.
--
-- Aucune donnée : les deux tables partent vides.
-- Conventions ORBITE (lot 17) : cree_le / maj_le, RLS via prive.est_proprietaire(), fonctions de déclencheur dans prive.

/* ---------- 1. Attributions ---------- */
create table if not exists public.decorations_attributions (
  id uuid primary key default gen_random_uuid(),
  numero_attribution text not null,
  personne_id uuid not null references public.personnes(id) on delete restrict,
  decoration_num text not null,
  date_attribution date not null default ((now() at time zone 'America/Toronto')::date),
  sphere text not null,
  fait_justificatif text not null,
  periode_debut date,
  objet_reference text,
  echelon text,
  notes text,
  annulee boolean not null default false,
  annulee_le timestamptz,
  motif_annulation text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint decorations_numero_unique unique (numero_attribution),
  constraint decorations_num_valide check (decoration_num in ('DEC-01','DEC-02','DEC-03','DEC-04','DEC-05','DEC-06','DEC-07','DEC-08')),
  constraint decorations_sphere_valide check (sphere in ('personnel', 'professionnel')),
  constraint decorations_fait_rempli check (length(btrim(fait_justificatif)) > 0),
  constraint decorations_echelon_valide check (echelon is null or echelon in ('bronze', 'argent', 'or')),
  constraint decorations_motif_annulation check (not annulee or length(btrim(coalesce(motif_annulation, ''))) > 0)
);
comment on table public.decorations_attributions is 'Registre d''attribution des décorations (catalogue fixe DEC-01 à DEC-08 dans lot19.js). Pas de suppression : annulation seulement.';
comment on column public.decorations_attributions.numero_attribution is 'DEC-0X-AAAA-NNN, composé par la base à l''insertion (NNN = séquence globale de l''année de date_attribution). Figé, jamais réutilisé.';
comment on column public.decorations_attributions.personne_id is 'Titulaire : fiche personne (public.personnes, nature Personne, avec un N° P-). Figé.';
comment on column public.decorations_attributions.sphere is 'Sphère du fait : personnel ou professionnel (une seule, celle du milieu où le fait a eu lieu). Figée.';
comment on column public.decorations_attributions.fait_justificatif is 'Fait précis et daté qui justifie l''attribution. Seul champ modifiable avec notes (correction de rédaction).';
comment on column public.decorations_attributions.periode_debut is 'DEC-01 : entrée dans le cercle · DEC-02 : début de la période de 12 mois · DEC-07 : début de la responsabilité. Nul pour les autres. Figé.';
comment on column public.decorations_attributions.objet_reference is 'DEC-04 : dossier · DEC-05 : domaine du savoir transmis · DEC-06 : événement. Nul pour les autres. Figé.';
comment on column public.decorations_attributions.echelon is 'DEC-01 seulement : bronze, argent ou or. Nul pour les autres (le rang des renouvelables est calculé, jamais stocké). Figé.';
comment on column public.decorations_attributions.annulee is 'Annulation : false → true seulement, irréversible. La ligne et son numéro restent; exclue de tous les contrôles et calculs.';

create index if not exists decorations_personne_idx on public.decorations_attributions (personne_id, decoration_num);
create index if not exists decorations_date_idx on public.decorations_attributions (date_attribution desc);

-- Index uniques partiels : filet de sécurité derrière le déclencheur de validation (qui donne le message lisible).
create unique index if not exists decorations_dec07_personne on public.decorations_attributions (personne_id)
  where decoration_num = 'DEC-07' and not annulee;
create unique index if not exists decorations_dec08_personne on public.decorations_attributions (personne_id)
  where decoration_num = 'DEC-08' and not annulee;
create unique index if not exists decorations_dec08_annee on public.decorations_attributions ((extract(year from date_attribution)))
  where decoration_num = 'DEC-08' and not annulee;
create unique index if not exists decorations_dec01_echelon on public.decorations_attributions (personne_id, echelon)
  where decoration_num = 'DEC-01' and not annulee;
create unique index if not exists decorations_objet_unique on public.decorations_attributions (personne_id, decoration_num, lower(btrim(objet_reference)))
  where decoration_num in ('DEC-04', 'DEC-06') and not annulee;

/* ---------- 2. Compteurs par année ---------- */
create table if not exists public.decorations_compteurs (
  annee integer primary key,
  dernier integer not null default 0 check (dernier >= 0),
  maj_le timestamptz not null default now()
);
comment on table public.decorations_compteurs is 'Dernier NNN attribué par année civile aux numéros DEC-0X-AAAA-NNN. Écrit seulement par prive.decoration_numeroter(); jamais décrémenté.';

/* ---------- 3. Validation à l'insertion ---------- */
-- ⚠ Valeurs numériques à garder identiques à DECORATIONS (lot19.js) :
--   DEC-01 seuils 3 / 7 / 15 ans · DEC-02 période 12 mois, max 5 · DEC-03 max 11 · DEC-04 max 4 · DEC-05 délai 5 ans ·
--   DEC-06 max 4 · DEC-07 minimum 12 mois.
create or replace function prive.decoration_valider() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  pers record;
  nom_deco text;
  n integer;
  rang_demande integer; rang_actuel integer;
  seuil_ans integer;
  e record;
begin
  new.fait_justificatif := btrim(coalesce(new.fait_justificatif, ''));
  new.objet_reference := nullif(btrim(coalesce(new.objet_reference, '')), '');
  new.annulee := false; new.annulee_le := null; new.motif_annulation := null;   -- une attribution naît valide

  nom_deco := case new.decoration_num
    when 'DEC-01' then 'la Médaille de la Présence'      when 'DEC-02' then 'la Médaille de la Fiabilité'
    when 'DEC-03' then 'la Médaille du Service rendu'    when 'DEC-04' then 'la Médaille de l''Engagement'
    when 'DEC-05' then 'la Médaille de la Transmission'  when 'DEC-06' then 'la Médaille de l''Entraide'
    when 'DEC-07' then 'la Médaille de la Confiance'     when 'DEC-08' then 'la Distinction du Centre' end;
  if nom_deco is null then raise exception 'DECORATION: Décoration inconnue (DEC-01 à DEC-08 seulement).'; end if;

  -- Titulaire : une personne du répertoire qui a une fiche (N° P-).
  select p.nature, p.numero_enregistrement into pers from personnes p where p.id = new.personne_id;
  if not found then raise exception 'DECORATION: Titulaire introuvable : choisis une personne du répertoire.'; end if;
  if pers.nature is distinct from 'Personne' then raise exception 'DECORATION: Seule une personne (pas une équipe ni une compagnie) peut recevoir une décoration.'; end if;
  if pers.numero_enregistrement is null then raise exception 'DECORATION: Cette personne n''a pas encore de fiche (N° P-) : attribue-lui d''abord un grade, puis la décoration.'; end if;
  if new.sphere is null or new.sphere not in ('personnel', 'professionnel') then raise exception 'DECORATION: Choisis la sphère du fait : personnel ou professionnel.'; end if;
  if new.fait_justificatif = '' then raise exception 'DECORATION: Le fait justificatif est obligatoire : un fait précis et daté.'; end if;
  if new.date_attribution is null then raise exception 'DECORATION: La date d''attribution est obligatoire.'; end if;

  -- Champs propres à chaque décoration.
  if new.decoration_num in ('DEC-01', 'DEC-02', 'DEC-07') then
    if new.periode_debut is null then
      raise exception 'DECORATION: %', case new.decoration_num when 'DEC-01' then 'La date d''entrée dans le cercle est obligatoire pour la Médaille de la Présence.'
        when 'DEC-02' then 'Le début de la période de 12 mois est obligatoire pour la Médaille de la Fiabilité.'
        else 'Le début de la responsabilité est obligatoire pour la Médaille de la Confiance.' end;
    end if;
  else new.periode_debut := null; end if;
  if new.decoration_num in ('DEC-04', 'DEC-05', 'DEC-06') then
    if new.objet_reference is null then
      raise exception 'DECORATION: %', case new.decoration_num when 'DEC-04' then 'Le dossier est obligatoire pour la Médaille de l''Engagement.'
        when 'DEC-05' then 'Le domaine du savoir transmis est obligatoire pour la Médaille de la Transmission.'
        else 'L''événement est obligatoire pour la Médaille de l''Entraide.' end;
    end if;
  else new.objet_reference := null; end if;
  if new.decoration_num = 'DEC-01' then
    if new.echelon is null then raise exception 'DECORATION: L''échelon (bronze, argent ou or) est obligatoire pour la Médaille de la Présence.'; end if;
  else new.echelon := null; end if;

  -- Une seule validation à la fois pour une même personne et une même décoration (et pour toute DEC-08) :
  -- deux attributions simultanées ne peuvent pas franchir ensemble un plafond.
  perform pg_advisory_xact_lock(hashtextextended(case when new.decoration_num = 'DEC-08' then 'DEC-08' else new.personne_id::text || new.decoration_num end, 0));

  select count(*) into n from decorations_attributions a
   where a.personne_id = new.personne_id and a.decoration_num = new.decoration_num and not a.annulee;

  case new.decoration_num
  when 'DEC-01' then
    rang_demande := case new.echelon when 'bronze' then 1 when 'argent' then 2 else 3 end;
    seuil_ans := case new.echelon when 'bronze' then 3 when 'argent' then 7 else 15 end;
    if new.date_attribution < (new.periode_debut + make_interval(years => seuil_ans))::date then
      raise exception 'DECORATION: Seuil non atteint : l''échelon % de la Médaille de la Présence demande % ans dans le cercle (à partir du %).',
        new.echelon, seuil_ans, to_char((new.periode_debut + make_interval(years => seuil_ans))::date, 'YYYY-MM-DD');
    end if;
    select max(case a.echelon when 'bronze' then 1 when 'argent' then 2 else 3 end) into rang_actuel
      from decorations_attributions a where a.personne_id = new.personne_id and a.decoration_num = 'DEC-01' and not a.annulee;
    if rang_actuel is not null and rang_demande <= rang_actuel then
      raise exception 'DECORATION: Progression : la Médaille de la Présence de cette personne est déjà à l''échelon %; seul un échelon supérieur peut être décerné.',
        case rang_actuel when 1 then 'bronze' when 2 then 'argent' else 'or' end;
    end if;
  when 'DEC-02' then
    if new.date_attribution < (new.periode_debut + interval '12 months')::date then
      raise exception 'DECORATION: Seuil non atteint : la période de 12 mois commencée le % se termine le %.',
        to_char(new.periode_debut, 'YYYY-MM-DD'), to_char((new.periode_debut + interval '12 months')::date, 'YYYY-MM-DD');
    end if;
    if n >= 5 then raise exception 'DECORATION: Plafond atteint : la Médaille de la Fiabilité compte déjà 5 périodes pour cette personne (losange or).'; end if;
    for e in select a.periode_debut from decorations_attributions a
              where a.personne_id = new.personne_id and a.decoration_num = 'DEC-02' and not a.annulee loop
      if new.periode_debut < (e.periode_debut + interval '12 months')::date and e.periode_debut < (new.periode_debut + interval '12 months')::date then
        raise exception 'DECORATION: Chevauchement : cette période chevauche celle commencée le % (elle se termine le %).',
          to_char(e.periode_debut, 'YYYY-MM-DD'), to_char((e.periode_debut + interval '12 months')::date, 'YYYY-MM-DD');
      end if;
    end loop;
  when 'DEC-03' then
    if n >= 11 then raise exception 'DECORATION: Plafond atteint : la Médaille du Service rendu compte déjà 11 faits pour cette personne.'; end if;
  when 'DEC-04', 'DEC-06' then
    if exists (select 1 from decorations_attributions a where a.personne_id = new.personne_id and a.decoration_num = new.decoration_num
                and not a.annulee and lower(btrim(a.objet_reference)) = lower(new.objet_reference)) then
      raise exception 'DECORATION: %', case new.decoration_num when 'DEC-04' then 'Ce dossier a déjà valu la Médaille de l''Engagement à cette personne.'
        else 'Cet événement a déjà valu la Médaille de l''Entraide à cette personne.' end;
    end if;
    if n >= 4 then
      raise exception 'DECORATION: %', case new.decoration_num when 'DEC-04' then 'Plafond atteint : la Médaille de l''Engagement compte déjà 4 dossiers pour cette personne.'
        else 'Plafond atteint : la Médaille de l''Entraide compte déjà 4 événements pour cette personne.' end;
    end if;
  when 'DEC-05' then
    for e in select a.date_attribution, a.objet_reference from decorations_attributions a
              where a.personne_id = new.personne_id and a.decoration_num = 'DEC-05' and not a.annulee loop
      if lower(btrim(e.objet_reference)) = lower(new.objet_reference) then
        raise exception 'DECORATION: Domaine déjà décoré : la Médaille de la Transmission a déjà été décernée à cette personne pour « % ».', e.objet_reference;
      end if;
      if new.date_attribution < (e.date_attribution + interval '5 years')::date then
        raise exception 'DECORATION: Délai non atteint : une nouvelle Médaille de la Transmission demande 5 ans après celle du % (possible à partir du %).',
          to_char(e.date_attribution, 'YYYY-MM-DD'), to_char((e.date_attribution + interval '5 years')::date, 'YYYY-MM-DD');
      end if;
    end loop;
  when 'DEC-07' then
    if n >= 1 then raise exception 'DECORATION: Unicité : cette personne a déjà la Médaille de la Confiance (une seule par personne).'; end if;
    if new.date_attribution < (new.periode_debut + interval '12 months')::date then
      raise exception 'DECORATION: Seuil non atteint : la Médaille de la Confiance demande 12 mois dans la responsabilité (à partir du %).',
        to_char((new.periode_debut + interval '12 months')::date, 'YYYY-MM-DD');
    end if;
  when 'DEC-08' then
    if n >= 1 then raise exception 'DECORATION: Unicité : cette personne a déjà reçu la Distinction du Centre (une seule par personne).'; end if;
    if exists (select 1 from decorations_attributions a where a.decoration_num = 'DEC-08' and not a.annulee
                and extract(year from a.date_attribution) = extract(year from new.date_attribution)) then
      raise exception 'DECORATION: Unicité : la Distinction du Centre a déjà été décernée en % (au plus une par année civile).', extract(year from new.date_attribution)::integer;
    end if;
  end case;
  return new;
end $$;

/* ---------- 4. Numérotation à l'insertion ---------- */
-- L'insert … on conflict do update verrouille la ligne de l'année : deux créations simultanées attendent leur tour et ne
-- reçoivent jamais le même numéro. Une attribution antidatée prend la séquence de SON année. Le numéro envoyé par
-- l'interface est toujours écrasé. (Un refus annule la transaction : le compteur n'avance pas pour rien.)
create or replace function prive.decoration_numeroter() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  an integer := extract(year from new.date_attribution)::integer;
  k integer;
begin
  insert into decorations_compteurs as c (annee, dernier) values (an, 1)
    on conflict (annee) do update set dernier = c.dernier + 1, maj_le = now()
    returning c.dernier into k;
  new.numero_attribution := 'DEC-' || right(new.decoration_num, 2) || '-' || an || '-' || case when k < 1000 then lpad(k::text, 3, '0') else k::text end;
  new.cree_le := now(); new.maj_le := now();
  return new;
end $$;

-- Les déclencheurs BEFORE s'exécutent par ordre alphabétique de nom : « 1_valider » avant « 2_numeroter ».
drop trigger if exists decorations_1_valider on public.decorations_attributions;
create trigger decorations_1_valider before insert on public.decorations_attributions for each row execute function prive.decoration_valider();
drop trigger if exists decorations_2_numeroter on public.decorations_attributions;
create trigger decorations_2_numeroter before insert on public.decorations_attributions for each row execute function prive.decoration_numeroter();

/* ---------- 5. Modification : champs figés, annulation irréversible ---------- */
create or replace function prive.decoration_figee() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if new.personne_id is distinct from old.personne_id or new.decoration_num is distinct from old.decoration_num
     or new.date_attribution is distinct from old.date_attribution or new.sphere is distinct from old.sphere
     or new.periode_debut is distinct from old.periode_debut or new.objet_reference is distinct from old.objet_reference
     or new.echelon is distinct from old.echelon then
    raise exception 'DECORATION: Titulaire, décoration, date, sphère, échelon, début de période et objet ne changent pas après l''attribution : annule-la (motif obligatoire) et crée-en une nouvelle.';
  end if;
  if old.annulee and not new.annulee then
    raise exception 'DECORATION: Une annulation est irréversible : crée une nouvelle attribution.';
  end if;
  if old.annulee then
    if new.motif_annulation is distinct from old.motif_annulation then raise exception 'DECORATION: Le motif d''une annulation ne change plus.'; end if;
    new.annulee_le := old.annulee_le;
  elsif new.annulee then
    if length(btrim(coalesce(new.motif_annulation, ''))) = 0 then raise exception 'DECORATION: Le motif de l''annulation est obligatoire.'; end if;
    new.motif_annulation := btrim(new.motif_annulation);
    new.annulee_le := now();
  else
    new.motif_annulation := null; new.annulee_le := null;
  end if;
  if length(btrim(coalesce(new.fait_justificatif, ''))) = 0 then raise exception 'DECORATION: Le fait justificatif ne peut pas être vidé.'; end if;
  new.numero_attribution := old.numero_attribution;
  new.cree_le := old.cree_le;
  new.maj_le := now();
  return new;
end $$;
drop trigger if exists decorations_figee on public.decorations_attributions;
create trigger decorations_figee before update on public.decorations_attributions for each row execute function prive.decoration_figee();

/* ---------- 6. Pas de suppression ---------- */
create or replace function prive.decoration_pas_de_suppression() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  raise exception 'DECORATION: Une attribution ne se supprime pas : annule-la (motif obligatoire). Sa ligne et son numéro restent au registre.';
end $$;
drop trigger if exists decorations_pas_de_suppression on public.decorations_attributions;
create trigger decorations_pas_de_suppression before delete on public.decorations_attributions for each row execute function prive.decoration_pas_de_suppression();

-- Compteurs : jamais décrémentés, jamais supprimés.
create or replace function prive.decoration_compteur_monte() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'DELETE' then raise exception 'DECORATION: Un compteur de numéros d''attribution ne se supprime pas.'; end if;
  if new.dernier < old.dernier then raise exception 'DECORATION: Un compteur de numéros d''attribution ne recule jamais.'; end if;
  return new;
end $$;
drop trigger if exists decorations_compteurs_monte on public.decorations_compteurs;
create trigger decorations_compteurs_monte before update or delete on public.decorations_compteurs for each row execute function prive.decoration_compteur_monte();

/* ---------- 7. RLS : seul le compte propriétaire lit et écrit; aucune politique DELETE ---------- */
alter table public.decorations_attributions enable row level security;
alter table public.decorations_compteurs enable row level security;

drop policy if exists "proprio tout" on public.decorations_attributions;
drop policy if exists "proprio lecture" on public.decorations_attributions;
drop policy if exists "proprio ajout" on public.decorations_attributions;
drop policy if exists "proprio modification" on public.decorations_attributions;
create policy "proprio lecture" on public.decorations_attributions for select to authenticated using (prive.est_proprietaire());
create policy "proprio ajout" on public.decorations_attributions for insert to authenticated with check (prive.est_proprietaire());
create policy "proprio modification" on public.decorations_attributions for update to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());

-- Compteurs : lecture seulement pour le propriétaire; seul le déclencheur (security definer) écrit.
drop policy if exists "proprio tout" on public.decorations_compteurs;
drop policy if exists "proprio lecture" on public.decorations_compteurs;
create policy "proprio lecture" on public.decorations_compteurs for select to authenticated using (prive.est_proprietaire());

-- Vérification après exécution (doit renvoyer 2 lignes, rowsecurity = true) :
--   select tablename, rowsecurity from pg_tables where schemaname = 'public'
--    and tablename in ('decorations_attributions', 'decorations_compteurs');
-- Depuis l'interface, un DELETE n'a aucun effet (aucune politique DELETE : 0 ligne touchée). Dans le SQL Editor, il échoue :
--   delete from public.decorations_attributions where numero_attribution = 'DEC-03-2026-001';
--   → DECORATION: Une attribution ne se supprime pas…
