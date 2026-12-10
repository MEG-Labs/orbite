-- ORBITE · Lot 38 · Module SST (santé et sécurité du travail)
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code de l’interface.
-- Sans la migration, ORBITE fonctionne comme avant : le module SST affiche seulement la marche à suivre.
-- Sans danger à réexécuter (if not exists / create or replace / drop … if exists).
--
-- Le module ne contient AUCUNE donnée de site : rondes, secteurs, fiches et membres se saisissent dans
-- SST › Configuration (ou se chargent par un script SQL tenu hors du dépôt).
--
-- Contenu :
--   1. sst_compteurs      séquences annuelles des numéros (RND, ENQ, SD, MC, EPI, CAD, CSS).
--   2. sst_secteurs       zones du site (listes déroulantes des demandes, enquêtes et fiches).
--   3. sst_rondes         rondes d’inspection : fréquence, sections (points + vérifications) en jsonb.
--   4. sst_passages       passages de ronde RND-AAAA-NNN (résultats par section en jsonb).
--   5. sst_demandes       situations dangereuses SD, mesures correctives MC, demandes d’EPI EPI (AAAA-NNN).
--   6. sst_enquetes       enquêtes d’événement ENQ-AAAA-NNN, arbre des causes en jsonb.
--   7. sst_fiches_cad     fiches de cadenassage par équipement.
--   8. sst_cadenassages   registre de cadenassage CAD-AAAA-NNN.
--   9. sst_membres        membres du comité SST (fiches Parties prenantes).
--  10. sst_reunions       réunions du comité CSS-AAAA-NNN (ordre du jour, présences).
--  11. sst_dossiers       dossiers suivis par le comité.
--  12. Numéros            attribués par la base, jamais modifiés.
--  13. Demandes ↔ Actions chaque demande crée une Action liée; statut, titre, priorité et échéance synchronisés.
--  14. Rondes ↔ Actions   chaque ronde active a une Action « Ronde · … » à son échéance (Agenda, 7 prochains jours).
--                           Terminer cette Action à la main = passage « sans détail »; l’annuler = sauter cette fois.
--  15. RLS                seul le compte propriétaire lit et écrit (prive.est_proprietaire()).

/* =====================================================================
   1. Compteurs
   ===================================================================== */
create table if not exists public.sst_compteurs (
  prefixe text not null,
  annee integer not null,
  dernier integer not null default 0 check (dernier >= 0),
  primary key (prefixe, annee)
);

/* =====================================================================
   2. Secteurs
   ===================================================================== */
create table if not exists public.sst_secteurs (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  ordre integer not null default 0,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  constraint sst_secteurs_nom check (btrim(nom) <> '')
);

/* =====================================================================
   3. Rondes
   ===================================================================== */
create table if not exists public.sst_rondes (
  id uuid primary key default gen_random_uuid(),
  code text,                                   -- clé stable facultative (scripts de chargement)
  nom text not null,
  court text,
  frequence text not null default 'mensuelle',
  reference text,
  unite text not null default 'emplacement',
  actif boolean not null default true,
  ordre integer not null default 0,
  sections jsonb not null default '[]'::jsonb, -- [{id, nom, points:[{l, q}], items:[texte]}]
  reprise date,                                -- dernière inspection faite hors ORBITE (point de départ du calcul)
  action_id uuid references public.actions(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint sst_rondes_nom check (btrim(nom) <> ''),
  constraint sst_rondes_freq check (frequence in ('hebdomadaire', 'mensuelle', 'trimestrielle', 'semestrielle', 'annuelle'))
);
create unique index if not exists sst_rondes_code_u on public.sst_rondes (code) where code is not null;
comment on column public.sst_rondes.sections is 'Sections de la ronde : [{id, nom, points:[{l, q}], items:[texte de vérification]}].';
comment on column public.sst_rondes.action_id is 'Action « Ronde · … » ouverte à l’échéance de la ronde (gérée par la base).';

/* =====================================================================
   4. Passages
   ===================================================================== */
create table if not exists public.sst_passages (
  id uuid primary key default gen_random_uuid(),
  numero text, annee integer, sequence integer,
  ronde_id uuid not null references public.sst_rondes(id) on delete cascade,
  statut text not null default 'en_cours',
  debut timestamptz not null default now(),
  fin timestamptz,
  date date,                                   -- date de la ronde terminée (calcul de la prochaine échéance)
  inspecteur_ids uuid[] not null default '{}',
  secteurs jsonb not null default '{}'::jsonb, -- {section_id: {nom, fait, items:[{q, r:C|NC|NA, note}], nc:[{l, note}], com, le}}
  nb_nc integer not null default 0,
  non_faits text[] not null default '{}',
  commentaires text,
  sans_detail boolean not null default false,  -- marquée faite depuis Actions
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint sst_passages_statut check (statut in ('en_cours', 'terminee', 'abandonnee'))
);
create index if not exists sst_passages_ronde_idx on public.sst_passages (ronde_id, date);

/* =====================================================================
   5. Demandes (SD, MC, EPI)
   ===================================================================== */
create table if not exists public.sst_demandes (
  id uuid primary key default gen_random_uuid(),
  numero text, annee integer, sequence integer,
  type text not null default 'danger',
  titre text not null,
  description text,
  zone text,
  priorite text not null default 'moyenne',
  statut text not null default 'nouvelle',
  responsable_id uuid references public.personnes(id) on delete set null,
  echeance date,
  source_type text not null default 'manuel',
  source_id uuid,
  source_point text,                           -- point de l’ordre du jour (action du comité)
  niveau text,                                 -- hiérarchie des mesures (MC)
  epi jsonb,                                   -- {article, taille, quantite, pour_id}
  resolution text,
  historique jsonb not null default '[]'::jsonb,
  suivis jsonb not null default '{}'::jsonb,   -- avancements notés : {reunion_id | "h-<horodatage>": {note, date}}
  complete_le date,
  action_id uuid references public.actions(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint sst_demandes_titre check (btrim(titre) <> ''),
  constraint sst_demandes_type check (type in ('danger', 'mesure', 'epi')),
  constraint sst_demandes_prio check (priorite in ('critique', 'haute', 'moyenne', 'basse')),
  constraint sst_demandes_statut check (statut in ('nouvelle', 'en_cours', 'en_attente', 'completee', 'annulee')),
  constraint sst_demandes_source check (source_type in ('manuel', 'ronde', 'enquete', 'comite'))
);
create index if not exists sst_demandes_action_idx on public.sst_demandes (action_id);
create index if not exists sst_demandes_source_idx on public.sst_demandes (source_type, source_id);

/* =====================================================================
   6. Enquêtes
   ===================================================================== */
create table if not exists public.sst_enquetes (
  id uuid primary key default gen_random_uuid(),
  numero text, annee integer, sequence integer,
  titre text,
  titre_auto boolean not null default true,
  date_evenement date not null,
  heure time,
  gravite text not null default 'quasi',
  zone text,
  lieu text,
  personne_ids uuid[] not null default '{}',
  poste text,
  siege text,
  nature text,
  produit text,
  temoin_ids uuid[] not null default '{}',
  enqueteur_ids uuid[] not null default '{}',
  jours_perdus integer,
  description text,
  faits jsonb not null default '[]'::jsonb,    -- [{id, texte, type: ''|inhabituel|permanent, causes:[id], final}]
  statut text not null default 'ouverte',
  conclusion text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint sst_enquetes_grav check (gravite in ('quasi', 'materiel', 'ps', 'sm', 'asa', 'at', 'aaa')),
  constraint sst_enquetes_statut check (statut in ('ouverte', 'analyse', 'mesures', 'fermee'))
);

/* =====================================================================
   7. Fiches de cadenassage
   ===================================================================== */
create table if not exists public.sst_fiches_cad (
  id uuid primary key default gen_random_uuid(),
  equipement text not null,
  code text,
  secteur text,
  energies text[] not null default '{}',
  points text[] not null default '{}',
  etapes text,
  epi text,
  revise date,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint sst_fiches_cad_eq check (btrim(equipement) <> '')
);

/* =====================================================================
   8. Cadenassages
   ===================================================================== */
create table if not exists public.sst_cadenassages (
  id uuid primary key default gen_random_uuid(),
  numero text, annee integer, sequence integer,
  fiche_id uuid references public.sst_fiches_cad(id) on delete set null,
  equipement text not null,
  code text,
  secteur text,
  motif text,
  travaux text,
  responsable_id uuid references public.personnes(id) on delete set null,
  points jsonb not null default '[]'::jsonb,   -- [{l, fait}]
  cadenas jsonb not null default '[]'::jsonb,  -- [{id, personne_id, nom, numero, pose, retire, force:{motif, autorise, le}}]
  verif jsonb,                                 -- {fait, methode, le}
  statut text not null default 'en_cours',
  debut timestamptz not null default now(),
  fin timestamptz,
  remise jsonb,                                -- {fait, le}
  notes text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint sst_cad_statut check (statut in ('en_cours', 'termine'))
);

/* =====================================================================
   9. Membres du comité
   ===================================================================== */
create table if not exists public.sst_membres (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null references public.personnes(id) on delete cascade,
  partie text not null default 'employeur',
  role text,
  actif boolean not null default true,
  ordre integer not null default 0,
  cree_le timestamptz not null default now(),
  constraint sst_membres_partie check (partie in ('employeur', 'travailleurs', 'externe')),
  constraint sst_membres_unique unique (personne_id)
);

/* =====================================================================
   10. Réunions du comité
   ===================================================================== */
create table if not exists public.sst_reunions (
  id uuid primary key default gen_random_uuid(),
  numero text, annee integer, sequence integer,
  date date not null,
  heure time,
  lieu text,
  statut text not null default 'convoquee',
  odj jsonb not null default '[]'::jsonb,      -- [{id, kind, titre, points:[], notes, decisions, reporte, reporte_vers, reporte_de}]
  convoque_ids uuid[] not null default '{}',
  presences jsonb not null default '{}'::jsonb,-- {personne_id: present | absent | excuse}
  periode_debut date,
  periode_fin date,
  prochaine date,
  prochaine_heure time,
  prochaine_lieu text,
  notes text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint sst_reunions_statut check (statut in ('convoquee', 'cloturee'))
);

/* =====================================================================
   11. Dossiers du comité
   ===================================================================== */
create table if not exists public.sst_dossiers (
  id uuid primary key default gen_random_uuid(),
  titre text not null,
  responsable_id uuid references public.personnes(id) on delete set null,
  points text[] not null default '{}',
  statut text not null default 'en_cours',
  ordre integer not null default 0,
  ferme_le date,
  ferme_reunion uuid references public.sst_reunions(id) on delete set null,
  suivis jsonb not null default '{}'::jsonb,   -- {reunion_id | "h-<horodatage>": {note, date}}
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint sst_dossiers_titre check (btrim(titre) <> ''),
  constraint sst_dossiers_statut check (statut in ('en_cours', 'ferme'))
);

/* =====================================================================
   12. Numéros (PRÉFIXE-AAAA-NNN), attribués par la base et figés
   ===================================================================== */
-- Arguments du déclencheur : préfixe (ou 'TYPE' pour les demandes), colonne de date qui donne l’année (facultative).
create or replace function prive.sst_numeroter() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare p text := tg_argv[0]; col text := tg_argv[1]; d date; n integer;
begin
  if p = 'TYPE' then p := case new.type when 'mesure' then 'MC' when 'epi' then 'EPI' else 'SD' end; end if; -- seulement sst_demandes
  if col is not null then d := (to_jsonb(new) ->> col)::date; end if;
  new.annee := extract(year from coalesce(d, (now() at time zone 'America/Toronto')::date))::int;
  insert into sst_compteurs as c (prefixe, annee, dernier) values (p, new.annee, 1)
    on conflict (prefixe, annee) do update set dernier = c.dernier + 1 returning c.dernier into n;
  new.sequence := n;
  new.numero := p || '-' || new.annee || '-' || lpad(n::text, 3, '0');
  return new;
end $$;

create or replace function prive.sst_fige() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  new.numero := old.numero; new.annee := old.annee; new.sequence := old.sequence;
  new.cree_le := old.cree_le; new.maj_le := now();
  return new;
end $$;

create or replace function prive.sst_maj_le() returns trigger
language plpgsql set search_path to 'public' as $$
begin new.maj_le := now(); return new; end $$;

drop trigger if exists sst_passages_num on public.sst_passages;
create trigger sst_passages_num before insert on public.sst_passages for each row execute function prive.sst_numeroter('RND', 'debut');
drop trigger if exists sst_demandes_num on public.sst_demandes;
create trigger sst_demandes_num before insert on public.sst_demandes for each row execute function prive.sst_numeroter('TYPE');
drop trigger if exists sst_enquetes_num on public.sst_enquetes;
create trigger sst_enquetes_num before insert on public.sst_enquetes for each row execute function prive.sst_numeroter('ENQ', 'date_evenement');
drop trigger if exists sst_cad_num on public.sst_cadenassages;
create trigger sst_cad_num before insert on public.sst_cadenassages for each row execute function prive.sst_numeroter('CAD', 'debut');
drop trigger if exists sst_reunions_num on public.sst_reunions;
create trigger sst_reunions_num before insert on public.sst_reunions for each row execute function prive.sst_numeroter('CSS', 'date');

do $$
declare t text;
begin
  foreach t in array array['sst_passages', 'sst_demandes', 'sst_enquetes', 'sst_cadenassages', 'sst_reunions'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_fige', t);
    execute format('create trigger %I before update on public.%I for each row execute function prive.sst_fige()', t || '_fige', t);
  end loop;
  foreach t in array array['sst_rondes', 'sst_fiches_cad', 'sst_dossiers'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_maj_le', t);
    execute format('create trigger %I before update on public.%I for each row execute function prive.sst_maj_le()', t || '_maj_le', t);
  end loop;
end $$;

/* =====================================================================
   13. Demandes ↔ Actions
   ===================================================================== */
-- Domaine des actions créées par le module : premier domaine de travail (réglage domaines_travail), sinon « Travail ».
create or replace function prive.sst_domaine() returns uuid
language plpgsql stable security definer set search_path to 'public' as $$
declare d uuid;
begin
  begin
    select (valeur ->> 0)::uuid into d from reglages where cle = 'domaines_travail' and jsonb_typeof(valeur) = 'array';
  exception when others then d := null; end;
  if d is null then select id into d from domaines where nom = 'Travail' limit 1; end if;
  return d;
end $$;

create or replace function prive.sst_aujourdhui() returns date
language sql stable as $$ select (now() at time zone 'America/Toronto')::date $$;

create or replace function prive.sst_prio_action(p text) returns integer
language sql immutable as $$ select case p when 'critique' then 1 when 'haute' then 2 when 'moyenne' then 3 else 4 end $$;

create or replace function prive.sst_statut_action(s text) returns text
language sql immutable as $$
  select case s when 'en_cours' then 'En cours' when 'en_attente' then 'En attente' when 'completee' then 'Terminé'
                when 'annulee' then 'Annulé' else 'À faire' end $$;

create or replace function prive.sst_titre_action(d public.sst_demandes) returns text
language sql immutable as $$ select d.numero || ' · ' || d.titre $$;

-- Avant insertion d’une demande : échéance selon la priorité si vide, puis Action liée.
create or replace function prive.sst_demande_avant_insert() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare a uuid;
begin
  new.echeance := coalesce(new.echeance, prive.sst_aujourdhui() + case new.priorite when 'critique' then 1 when 'haute' then 7 when 'moyenne' then 30 else 60 end);
  if new.historique = '[]'::jsonb then new.historique := jsonb_build_array(jsonb_build_object('le', now(), 'msg', 'Demande créée')); end if;
  if new.statut = 'completee' then new.complete_le := coalesce(new.complete_le, prive.sst_aujourdhui()); end if;
  insert into actions (titre, type, statut, priorite, echeance, domaine_id, hors_projet, notes)
    values (left(prive.sst_titre_action(new), 500), 'Tâche', prive.sst_statut_action(new.statut), prive.sst_prio_action(new.priorite),
            new.echeance, prive.sst_domaine(), true,
            'Créée par le module SST (' || new.numero || '). Terminer cette action complète la demande.' ||
            coalesce(E'\n\n' || nullif(new.description, ''), ''))
    returning id into a;
  new.action_id := a;
  return new;
end $$;
drop trigger if exists sst_demandes_action on public.sst_demandes;
-- « zz » : passe après sst_demandes_num (ordre alphabétique des déclencheurs), le numéro est donc déjà connu.
drop trigger if exists sst_demandes_zz_action on public.sst_demandes;
create trigger sst_demandes_zz_action before insert on public.sst_demandes for each row execute function prive.sst_demande_avant_insert();

-- Avant modification : date de complétion et historique des statuts.
create or replace function prive.sst_demande_avant_update() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if new.statut is distinct from old.statut then
    new.complete_le := case when new.statut = 'completee' then coalesce(new.complete_le, prive.sst_aujourdhui()) else null end;
    new.historique := coalesce(new.historique, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('le', now(), 'msg', 'Statut : ' || new.statut));
  end if;
  return new;
end $$;
drop trigger if exists sst_demandes_zz_statut on public.sst_demandes;
create trigger sst_demandes_zz_statut before update on public.sst_demandes for each row execute function prive.sst_demande_avant_update();

-- Après modification d’une demande : l’Action suit (titre, statut, priorité, échéance).
create or replace function prive.sst_demande_vers_action() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.action_id is null then return null; end if;
  update actions set
      titre = left(prive.sst_titre_action(new), 500),
      statut = case when prive.sst_statut_action(new.statut) = 'À faire' and statut in ('À traiter', 'À faire', 'En pause', 'Bloqué') then statut
                    else prive.sst_statut_action(new.statut) end,
      priorite = prive.sst_prio_action(new.priorite),
      echeance = new.echeance
    where id = new.action_id
      and (titre is distinct from left(prive.sst_titre_action(new), 500)
        or priorite is distinct from prive.sst_prio_action(new.priorite)
        or echeance is distinct from new.echeance
        or (statut is distinct from prive.sst_statut_action(new.statut)
            and not (prive.sst_statut_action(new.statut) = 'À faire' and statut in ('À traiter', 'À faire', 'En pause', 'Bloqué'))));
  return null;
end $$;
drop trigger if exists sst_demandes_vers_action on public.sst_demandes;
create trigger sst_demandes_vers_action after update on public.sst_demandes for each row execute function prive.sst_demande_vers_action();

-- Demande supprimée : son Action encore ouverte est supprimée aussi.
create or replace function prive.sst_demande_supprimee() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if old.action_id is not null then
    delete from actions where id = old.action_id and statut not in ('Terminé', 'Annulé', 'Abandonné');
  end if;
  return null;
end $$;
drop trigger if exists sst_demandes_suppr on public.sst_demandes;
create trigger sst_demandes_suppr after delete on public.sst_demandes for each row execute function prive.sst_demande_supprimee();

/* =====================================================================
   14. Rondes ↔ Actions
   ===================================================================== */
-- Échéance d’une ronde : dernière date (passage terminé ou reprise) + fréquence; aujourd’hui si jamais faite.
create or replace function prive.sst_ronde_echeance(r public.sst_rondes) returns date
language plpgsql stable security definer set search_path to 'public' as $$
declare dernier date; base date;
begin
  select max(date) into dernier from sst_passages where ronde_id = r.id and statut = 'terminee';
  base := greatest(dernier, r.reprise);
  if base is null then return prive.sst_aujourdhui(); end if;
  return (base + case r.frequence when 'hebdomadaire' then interval '7 days' when 'mensuelle' then interval '1 month'
                                  when 'trimestrielle' then interval '3 months' when 'semestrielle' then interval '6 months'
                                  else interval '1 year' end)::date;
end $$;

-- Une ronde active a toujours une Action ouverte à son échéance; inactive, son Action ouverte est annulée.
create or replace function prive.sst_ronde_synchro(rid uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare r sst_rondes; ech date; v_titre text; a actions; nid uuid;
begin
  select * into r from sst_rondes where id = rid; if not found then return; end if;
  if r.action_id is not null then select * into a from actions where id = r.action_id; end if;
  if not r.actif then
    if a.id is not null then
      update sst_rondes set action_id = null where id = rid;
      update actions set statut = 'Annulé' where id = a.id and statut not in ('Terminé', 'Annulé', 'Abandonné');
    end if;
    return;
  end if;
  ech := prive.sst_ronde_echeance(r);
  v_titre := 'Ronde · ' || coalesce(nullif(r.court, ''), r.nom);
  if a.id is not null and a.statut not in ('Terminé', 'Annulé', 'Abandonné') then
    update actions set echeance = ech, titre = v_titre where id = a.id and (echeance is distinct from ech or titre is distinct from v_titre);
    return;
  end if;
  insert into actions (titre, type, statut, priorite, echeance, domaine_id, hors_projet, notes)
    values (v_titre, 'Tâche', 'À faire', 2, ech, prive.sst_domaine(), true,
            'Ronde d’inspection (module SST). Fais-la dans SST › Rondes › Tournée. La cocher ici la note comme faite sans détail; l’annuler saute cette fois.')
    returning id into nid;
  update sst_rondes set action_id = nid where id = rid;
end $$;

create or replace function prive.sst_ronde_apres() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin perform prive.sst_ronde_synchro(new.id); return null; end $$;
drop trigger if exists sst_rondes_synchro on public.sst_rondes;
create trigger sst_rondes_synchro after insert or update of actif, frequence, reprise, nom, court on public.sst_rondes
  for each row execute function prive.sst_ronde_apres();

-- Passage terminé (ou annulé après coup) : l’Action en cours est fermée et la suivante créée à la nouvelle échéance.
create or replace function prive.sst_passage_apres() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare aid uuid;
begin
  if tg_op = 'UPDATE' and new.statut is not distinct from old.statut and new.date is not distinct from old.date then return null; end if;
  if new.statut = 'terminee' then
    select action_id into aid from sst_rondes where id = new.ronde_id;
    update sst_rondes set action_id = null where id = new.ronde_id;   -- délié d’abord : le déclencheur des actions l’ignore
    if aid is not null then update actions set statut = 'Terminé' where id = aid and statut not in ('Terminé', 'Annulé', 'Abandonné'); end if;
  end if;
  perform prive.sst_ronde_synchro(new.ronde_id);
  return null;
end $$;
drop trigger if exists sst_passages_apres on public.sst_passages;
create trigger sst_passages_apres after insert or update of statut, date on public.sst_passages for each row execute function prive.sst_passage_apres();

create or replace function prive.sst_passage_supprime() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin perform prive.sst_ronde_synchro(old.ronde_id); return null; end $$;
drop trigger if exists sst_passages_suppr on public.sst_passages;
create trigger sst_passages_suppr after delete on public.sst_passages for each row execute function prive.sst_passage_supprime();

-- Action modifiée hors du module (Accueil, Actions…) :
--   Action d’une demande  → le statut de la demande suit;
--   Action d’une ronde    → Terminé : passage « sans détail » daté d’aujourd’hui; Annulé/Abandonné : cette fois est sautée.
create or replace function prive.sst_action_apres() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare d sst_demandes; r sst_rondes; ns text;
begin
  if new.statut is not distinct from old.statut then return null; end if;
  select * into d from sst_demandes where action_id = new.id;
  if found then
    ns := case new.statut when 'Terminé' then 'completee' when 'Annulé' then 'annulee' when 'Abandonné' then 'annulee'
                          when 'En cours' then 'en_cours' when 'En attente' then 'en_attente' when 'Bloqué' then 'en_attente'
                          when 'En pause' then 'en_attente'
                          else case when d.statut in ('completee', 'annulee') then 'en_cours' else d.statut end end;
    if ns is distinct from d.statut then update sst_demandes set statut = ns where id = d.id; end if;
    return null;
  end if;
  select * into r from sst_rondes where action_id = new.id;
  if found and new.statut in ('Terminé', 'Annulé', 'Abandonné') then
    if new.statut = 'Terminé' then
      insert into sst_passages (ronde_id, statut, debut, fin, date, sans_detail, commentaires)
        values (r.id, 'terminee', now(), now(), prive.sst_aujourdhui(), true, 'Marquée faite depuis Actions (sans détail).');
    else
      update sst_rondes set action_id = null, reprise = coalesce(new.echeance, prive.sst_aujourdhui()) where id = r.id;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists actions_sst on public.actions;
create trigger actions_sst after update of statut on public.actions for each row execute function prive.sst_action_apres();

/* =====================================================================
   15. RLS : comme le reste d’ORBITE, seul le compte propriétaire lit et écrit
   ===================================================================== */
do $$
declare t text;
begin
  foreach t in array array['sst_compteurs', 'sst_secteurs', 'sst_rondes', 'sst_passages', 'sst_demandes', 'sst_enquetes',
                           'sst_fiches_cad', 'sst_cadenassages', 'sst_membres', 'sst_reunions', 'sst_dossiers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "proprio tout" on public.%I', t);
    execute format('create policy "proprio tout" on public.%I for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
