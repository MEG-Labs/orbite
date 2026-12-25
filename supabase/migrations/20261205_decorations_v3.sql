-- ORBITE · Lot 19 · Décorations attribuables — EXTENSION V3
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), APRÈS 20261203_decorations.sql et AVANT de pousser le
-- code de l'interface v3 (sans elle, DEC-09 à DEC-12 sont refusées par la base et les insignes affichent un message).
-- Sans danger à réexécuter (if not exists / drop … if exists / create or replace).
--
-- STRICTEMENT ADDITIVE : aucune ligne existante n'est modifiée, renumérotée ou supprimée.
--   · decorations_attributions : le CHECK de decoration_num passe de DEC-01…DEC-08 à DEC-01…DEC-12 (aucune colonne
--     nouvelle); le déclencheur de validation reprend TOUTES les règles de la v2, à l'identique, et ajoute :
--       DEC-09 Croix de la Vigilance     periode_debut optionnel (nul = fait ponctuel, renseigné = année d'inspections :
--                                        ≥ 12 mois, sans chevauchement des années), objet_reference optionnel, max 5
--       DEC-10 Croix de l'Initiative     objet_reference obligatoire (initiative), unique par personne, max 4
--       DEC-11 Médaille commémorative    objet_reference obligatoire (événement), unique par personne, sans plafond
--       DEC-12 Fourragère d'équipe       objet_reference obligatoire (accomplissement), unique par personne, max 3
--   · decorations_compteurs : non touchée (la séquence annuelle continue : prochain numéro 2026 = 010).
--   · insignes_fonction + insignes_compteurs : NOUVELLES tables (aiguillettes, numéros AIG-AAAA-NNN composés par la base,
--     compteur propre, distinct de celui des décorations).
--
-- ⚠ Les valeurs numériques (12 mois, plafonds 5 / 4 / 3) existent AUSSI dans la constante DECORATIONS de lot19.js :
--   modifier les deux ensemble.
-- Aucune donnée : insignes_fonction et insignes_compteurs partent vides; aucune attribution n'est créée.
-- Conventions ORBITE (lot 17) : cree_le / maj_le, RLS via prive.est_proprietaire(), fonctions de déclencheur dans prive.

/* =====================================================================
   A. DÉCORATIONS — catalogue porté à 12
   ===================================================================== */
alter table public.decorations_attributions drop constraint if exists decorations_num_valide;
alter table public.decorations_attributions add constraint decorations_num_valide check (decoration_num in
  ('DEC-01','DEC-02','DEC-03','DEC-04','DEC-05','DEC-06','DEC-07','DEC-08','DEC-09','DEC-10','DEC-11','DEC-12'));
comment on table public.decorations_attributions is 'Registre d''attribution des décorations (catalogue fixe DEC-01 à DEC-12 dans lot19.js). Pas de suppression : annulation seulement.';
comment on column public.decorations_attributions.periode_debut is 'DEC-01 : entrée dans le cercle · DEC-02 : début de la période de 12 mois · DEC-07 : début de la responsabilité · DEC-09 : début de l''année d''inspections (nul = fait ponctuel). Nul pour les autres. Figé.';
comment on column public.decorations_attributions.objet_reference is 'DEC-04 : dossier · DEC-05 : domaine · DEC-06 : événement · DEC-09 : référence du danger (facultatif) · DEC-10 : initiative · DEC-11 : événement déclaré · DEC-12 : accomplissement. Nul pour les autres. Figé. Sert aussi de texte aux agrafes nominatives (DEC-04, 06, 10, 11).';

-- Unicité par objet des nouvelles décorations (filet de sécurité derrière le déclencheur, qui donne le message lisible).
create unique index if not exists decorations_objet_unique_v3 on public.decorations_attributions (personne_id, decoration_num, lower(btrim(objet_reference)))
  where decoration_num in ('DEC-10', 'DEC-11', 'DEC-12') and not annulee;

-- Validation à l'insertion — remplace la fonction de la v2 (mêmes règles DEC-01 à DEC-08, inchangées) + DEC-09 à DEC-12.
-- ⚠ Valeurs numériques à garder identiques à DECORATIONS (lot19.js) :
--   DEC-01 seuils 3 / 7 / 15 ans · DEC-02 période 12 mois, max 5 · DEC-03 max 11 · DEC-04 max 4 · DEC-05 délai 5 ans ·
--   DEC-06 max 4 · DEC-07 minimum 12 mois · DEC-09 année 12 mois, max 5 · DEC-10 max 4 · DEC-12 max 3.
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
    when 'DEC-07' then 'la Médaille de la Confiance'     when 'DEC-08' then 'la Distinction du Centre'
    when 'DEC-09' then 'la Croix de la Vigilance'        when 'DEC-10' then 'la Croix de l''Initiative'
    when 'DEC-11' then 'la Médaille commémorative du cercle' when 'DEC-12' then 'la Fourragère d''équipe' end;
  if nom_deco is null then raise exception 'DECORATION: Décoration inconnue (DEC-01 à DEC-12 seulement).'; end if;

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
  elsif new.decoration_num = 'DEC-09' then
    null;   -- facultatif : nul = voie ponctuelle (fait), renseigné = voie annuelle (année d'inspections)
  else new.periode_debut := null; end if;
  if new.decoration_num in ('DEC-04', 'DEC-05', 'DEC-06', 'DEC-10', 'DEC-11', 'DEC-12') then
    if new.objet_reference is null then
      raise exception 'DECORATION: %', case new.decoration_num when 'DEC-04' then 'Le dossier est obligatoire pour la Médaille de l''Engagement.'
        when 'DEC-05' then 'Le domaine du savoir transmis est obligatoire pour la Médaille de la Transmission.'
        when 'DEC-06' then 'L''événement est obligatoire pour la Médaille de l''Entraide.'
        when 'DEC-10' then 'L''initiative est obligatoire pour la Croix de l''Initiative.'
        when 'DEC-11' then 'L''événement est obligatoire pour la Médaille commémorative du cercle.'
        else 'L''accomplissement est obligatoire pour la Fourragère d''équipe.' end;
    end if;
  elsif new.decoration_num = 'DEC-09' then
    null;   -- référence du danger : facultative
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
  when 'DEC-04', 'DEC-06', 'DEC-10', 'DEC-11', 'DEC-12' then
    if exists (select 1 from decorations_attributions a where a.personne_id = new.personne_id and a.decoration_num = new.decoration_num
                and not a.annulee and lower(btrim(a.objet_reference)) = lower(new.objet_reference)) then
      raise exception 'DECORATION: %', case new.decoration_num
        when 'DEC-04' then 'Ce dossier a déjà valu la Médaille de l''Engagement à cette personne.'
        when 'DEC-06' then 'Cet événement a déjà valu la Médaille de l''Entraide à cette personne.'
        when 'DEC-10' then 'Cette initiative a déjà valu la Croix de l''Initiative à cette personne.'
        when 'DEC-11' then 'Cet événement a déjà valu la Médaille commémorative du cercle à cette personne.'
        else 'Cet accomplissement a déjà valu la Fourragère d''équipe à cette personne.' end;
    end if;
    if new.decoration_num in ('DEC-04', 'DEC-06', 'DEC-10') and n >= 4 then
      raise exception 'DECORATION: %', case new.decoration_num
        when 'DEC-04' then 'Plafond atteint : la Médaille de l''Engagement compte déjà 4 dossiers pour cette personne.'
        when 'DEC-06' then 'Plafond atteint : la Médaille de l''Entraide compte déjà 4 événements pour cette personne.'
        else 'Plafond atteint : la Croix de l''Initiative compte déjà 4 initiatives pour cette personne.' end;
    end if;
    if new.decoration_num = 'DEC-12' and n >= 3 then
      raise exception 'DECORATION: Plafond atteint : la Fourragère d''équipe compte déjà 3 accomplissements (3 torsades) pour cette personne.';
    end if;
    -- DEC-11 : aucun plafond d'événements.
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
  when 'DEC-09' then
    if n >= 5 then raise exception 'DECORATION: Plafond atteint : la Croix de la Vigilance compte déjà 5 attributions pour cette personne.'; end if;
    if new.periode_debut is not null then
      -- Voie annuelle : 12 mois complets, et les années d'inspections d'une même personne ne se chevauchent pas.
      -- Les attributions ponctuelles (periode_debut nul) ne créent ni ne subissent de chevauchement.
      if new.date_attribution < (new.periode_debut + interval '12 months')::date then
        raise exception 'DECORATION: Seuil non atteint : l''année d''inspections commencée le % se termine le %.',
          to_char(new.periode_debut, 'YYYY-MM-DD'), to_char((new.periode_debut + interval '12 months')::date, 'YYYY-MM-DD');
      end if;
      for e in select a.periode_debut from decorations_attributions a
                where a.personne_id = new.personne_id and a.decoration_num = 'DEC-09' and not a.annulee and a.periode_debut is not null loop
        if new.periode_debut < (e.periode_debut + interval '12 months')::date and e.periode_debut < (new.periode_debut + interval '12 months')::date then
          raise exception 'DECORATION: Chevauchement : cette année d''inspections chevauche celle commencée le % (elle se termine le %).',
            to_char(e.periode_debut, 'YYYY-MM-DD'), to_char((e.periode_debut + interval '12 months')::date, 'YYYY-MM-DD');
        end if;
      end loop;
    end if;
  end case;
  return new;
end $$;
-- Les déclencheurs decorations_1_valider / decorations_2_numeroter / decorations_figee / decorations_pas_de_suppression de
-- la v2 restent en place : ils appellent les fonctions par leur nom, la nouvelle version est prise automatiquement.

/* =====================================================================
   B. INSIGNES DE FONCTION (aiguillettes) — règle 6 : ils suivent le mandat
   ===================================================================== */
create table if not exists public.insignes_fonction (
  id uuid primary key default gen_random_uuid(),
  numero_insigne text not null,
  personne_id uuid not null references public.personnes(id) on delete restrict,
  modele text not null,
  filiere text,
  mandat_reference text not null,
  sphere text not null,
  date_debut date not null default ((now() at time zone 'America/Toronto')::date),
  date_fin date,
  notes text,
  annulee boolean not null default false,
  annulee_le timestamptz,
  motif_annulation text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint insignes_numero_unique unique (numero_insigne),
  constraint insignes_modele_valide check (modele in ('centre', 'delegation')),
  constraint insignes_filiere_valide check (filiere is null or filiere in ('execution', 'direction')),
  constraint insignes_filiere_selon_modele check ((modele = 'centre' and filiere is null) or (modele = 'delegation' and filiere is not null)),
  constraint insignes_mandat_rempli check (length(btrim(mandat_reference)) > 0),
  constraint insignes_sphere_valide check (sphere in ('personnel', 'professionnel')),
  constraint insignes_dates check (date_fin is null or date_fin >= date_debut),
  constraint insignes_motif_annulation check (not annulee or length(btrim(coalesce(motif_annulation, ''))) > 0)
);
comment on table public.insignes_fonction is 'Insignes de fonction (aiguillettes, épaule droite). Portés pendant le mandat seulement (date_fin nulle); la ligne reste comme historique. Pas de suppression : annulation seulement (erreurs).';
comment on column public.insignes_fonction.numero_insigne is 'AIG-AAAA-NNN, composé par la base à l''insertion (AAAA = année de date_debut, NNN = séquence propre aux insignes). Figé, jamais réutilisé.';
comment on column public.insignes_fonction.modele is 'centre (or, double torsade; réservé à la fiche est_titulaire) ou delegation (argent si filière execution, or si direction). Figé.';
comment on column public.insignes_fonction.date_fin is 'Fin du mandat : nul = en cours. Se renseigne une fois (clôture) et ne se rouvre pas; un nouveau mandat = une nouvelle ligne.';

create index if not exists insignes_personne_idx on public.insignes_fonction (personne_id);
-- Au plus une aiguillette ACTIVE par personne et par modèle (active = mandat en cours, non annulée).
create unique index if not exists insignes_actif_unique on public.insignes_fonction (personne_id, modele)
  where date_fin is null and not annulee;

create table if not exists public.insignes_compteurs (
  annee integer primary key,
  dernier integer not null default 0 check (dernier >= 0),
  maj_le timestamptz not null default now()
);
comment on table public.insignes_compteurs is 'Dernier NNN attribué par année aux numéros AIG-AAAA-NNN (séquence propre, distincte des décorations). Écrit seulement par prive.insigne_numeroter(); jamais décrémenté.';

-- Validation à l'insertion.
create or replace function prive.insigne_valider() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  pers record;
begin
  new.mandat_reference := btrim(coalesce(new.mandat_reference, ''));
  new.annulee := false; new.annulee_le := null; new.motif_annulation := null;
  select p.nature, p.numero_enregistrement, p.est_titulaire into pers from personnes p where p.id = new.personne_id;
  if not found then raise exception 'INSIGNE: Titulaire introuvable : choisis une personne du répertoire.'; end if;
  if pers.nature is distinct from 'Personne' then raise exception 'INSIGNE: Seule une personne (pas une équipe ni une compagnie) peut porter un insigne de fonction.'; end if;
  if pers.numero_enregistrement is null then raise exception 'INSIGNE: Cette personne n''a pas encore de fiche (N° P-) : attribue-lui d''abord un grade.'; end if;
  if new.modele is null or new.modele not in ('centre', 'delegation') then raise exception 'INSIGNE: Choisis le modèle : Centre ou Délégation.'; end if;
  if new.modele = 'centre' then
    if not coalesce(pers.est_titulaire, false) then raise exception 'INSIGNE: L''aiguillette du Centre est réservée à ta propre fiche (« C''est ma fiche »).'; end if;
    new.filiere := null;
  elsif new.filiere is null or new.filiere not in ('execution', 'direction') then
    raise exception 'INSIGNE: La filière (exécution ou direction) est obligatoire pour une aiguillette de délégation.';
  end if;
  if new.mandat_reference = '' then raise exception 'INSIGNE: Le mandat est obligatoire : la référence ou le libellé du mandat écrit.'; end if;
  if new.sphere is null or new.sphere not in ('personnel', 'professionnel') then raise exception 'INSIGNE: Choisis la sphère du mandat : personnel ou professionnel.'; end if;
  if new.date_debut is null then raise exception 'INSIGNE: La date de début du mandat est obligatoire.'; end if;
  if new.date_fin is not null and new.date_fin < new.date_debut then raise exception 'INSIGNE: La fin du mandat ne peut pas précéder son début.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('AIG' || new.personne_id::text || new.modele, 0));
  if new.date_fin is null and exists (select 1 from insignes_fonction i where i.personne_id = new.personne_id and i.modele = new.modele
                                       and i.date_fin is null and not i.annulee) then
    raise exception 'INSIGNE: Cette personne porte déjà une aiguillette % active : clôture d''abord le mandat en cours.',
      case new.modele when 'centre' then 'du Centre' else 'de délégation' end;
  end if;
  return new;
end $$;

create or replace function prive.insigne_numeroter() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  an integer := extract(year from new.date_debut)::integer;
  k integer;
begin
  insert into insignes_compteurs as c (annee, dernier) values (an, 1)
    on conflict (annee) do update set dernier = c.dernier + 1, maj_le = now()
    returning c.dernier into k;
  new.numero_insigne := 'AIG-' || an || '-' || case when k < 1000 then lpad(k::text, 3, '0') else k::text end;
  new.cree_le := now(); new.maj_le := now();
  return new;
end $$;

drop trigger if exists insignes_1_valider on public.insignes_fonction;
create trigger insignes_1_valider before insert on public.insignes_fonction for each row execute function prive.insigne_valider();
drop trigger if exists insignes_2_numeroter on public.insignes_fonction;
create trigger insignes_2_numeroter before insert on public.insignes_fonction for each row execute function prive.insigne_numeroter();

-- Modification : champs figés, clôture une seule fois, annulation irréversible.
create or replace function prive.insigne_figee() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if new.personne_id is distinct from old.personne_id or new.modele is distinct from old.modele or new.filiere is distinct from old.filiere
     or new.mandat_reference is distinct from old.mandat_reference or new.sphere is distinct from old.sphere
     or new.date_debut is distinct from old.date_debut then
    raise exception 'INSIGNE: Titulaire, modèle, filière, mandat, sphère et début ne changent pas : annule l''insigne (motif obligatoire) et crée-en un nouveau.';
  end if;
  if old.date_fin is not null and new.date_fin is distinct from old.date_fin then
    raise exception 'INSIGNE: Un mandat clôturé ne se rouvre pas : un nouveau mandat = un nouvel insigne.';
  end if;
  if new.date_fin is not null and new.date_fin < new.date_debut then raise exception 'INSIGNE: La fin du mandat ne peut pas précéder son début.'; end if;
  if old.annulee and new.date_fin is distinct from old.date_fin then raise exception 'INSIGNE: Un insigne annulé ne se clôture plus.'; end if;
  if old.annulee and not new.annulee then raise exception 'INSIGNE: Une annulation est irréversible : crée un nouvel insigne.'; end if;
  if old.annulee then
    if new.motif_annulation is distinct from old.motif_annulation then raise exception 'INSIGNE: Le motif d''une annulation ne change plus.'; end if;
    new.annulee_le := old.annulee_le;
  elsif new.annulee then
    if length(btrim(coalesce(new.motif_annulation, ''))) = 0 then raise exception 'INSIGNE: Le motif de l''annulation est obligatoire.'; end if;
    new.motif_annulation := btrim(new.motif_annulation);
    new.annulee_le := now();
  else
    new.motif_annulation := null; new.annulee_le := null;
  end if;
  new.numero_insigne := old.numero_insigne;
  new.cree_le := old.cree_le;
  new.maj_le := now();
  return new;
end $$;
drop trigger if exists insignes_figee on public.insignes_fonction;
create trigger insignes_figee before update on public.insignes_fonction for each row execute function prive.insigne_figee();

create or replace function prive.insigne_pas_de_suppression() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  raise exception 'INSIGNE: Un insigne de fonction ne se supprime pas : clôture le mandat, ou annule-le en cas d''erreur (motif obligatoire).';
end $$;
drop trigger if exists insignes_pas_de_suppression on public.insignes_fonction;
create trigger insignes_pas_de_suppression before delete on public.insignes_fonction for each row execute function prive.insigne_pas_de_suppression();

create or replace function prive.insigne_compteur_monte() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'DELETE' then raise exception 'INSIGNE: Un compteur de numéros d''insigne ne se supprime pas.'; end if;
  if new.dernier < old.dernier then raise exception 'INSIGNE: Un compteur de numéros d''insigne ne recule jamais.'; end if;
  return new;
end $$;
drop trigger if exists insignes_compteurs_monte on public.insignes_compteurs;
create trigger insignes_compteurs_monte before update or delete on public.insignes_compteurs for each row execute function prive.insigne_compteur_monte();

-- RLS : seul le compte propriétaire lit et écrit; aucune politique DELETE; compteurs en lecture seule.
alter table public.insignes_fonction enable row level security;
alter table public.insignes_compteurs enable row level security;
drop policy if exists "proprio lecture" on public.insignes_fonction;
drop policy if exists "proprio ajout" on public.insignes_fonction;
drop policy if exists "proprio modification" on public.insignes_fonction;
create policy "proprio lecture" on public.insignes_fonction for select to authenticated using (prive.est_proprietaire());
create policy "proprio ajout" on public.insignes_fonction for insert to authenticated with check (prive.est_proprietaire());
create policy "proprio modification" on public.insignes_fonction for update to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
drop policy if exists "proprio lecture" on public.insignes_compteurs;
create policy "proprio lecture" on public.insignes_compteurs for select to authenticated using (prive.est_proprietaire());

/* =====================================================================
   C. VÉRIFICATION APRÈS EXÉCUTION (lecture seule — à lancer avant tout test)
   ===================================================================== */
-- Attendu : actives = 9, compteur_2026 = 9, check_num mentionne DEC-12, insignes = 0.
--   select (select count(*) from decorations_attributions where not annulee) as actives,
--          (select dernier from decorations_compteurs where annee = 2026) as compteur_2026,
--          (select pg_get_constraintdef(oid) from pg_constraint where conname = 'decorations_num_valide') as check_num,
--          (select count(*) from insignes_fonction) as insignes;
-- La prochaine attribution 2026 recevra un numéro se terminant par 010.
