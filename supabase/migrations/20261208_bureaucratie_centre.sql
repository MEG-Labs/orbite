-- ORBITE · Lot 23 · Bureaucratie du Centre : registre des décisions, dossiers de projets, sceau, rapports
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), APRÈS 20261207_numeros_tickets.sql et AVANT de pousser
-- le code de l’interface. Sans danger à réexécuter (if not exists / create or replace / drop … if exists).
-- Les règles vivent ici (déclencheurs), jamais dans l’interface : numéros attribués par la base, figés, jamais réutilisés;
-- rien ne se supprime (annulation avec motif); chaque acte est signé par la fiche « C’est ma fiche » (le Centre).
--
--   1. decisions / decisions_liens / decisions_compteurs       DCS-AAAA-NNN, séquence annuelle sans trou
--   2. projets (colonnes de dossier) / dossiers_compteurs      PRJ-AAAA-NNN, actes d’ouverture et de clôture, dossier clos = lecture seule
--   3. sceaux_apposes                                          registre des appositions du sceau (ajout seulement)
--   4. rapports                                                RAP-AAAA-T1…T4, RAP-AAAA-A; contenu figé à l’émission
--   5. personnes_grades_historique                             changements de grade (pour les rapports), rempli automatiquement

/* =====================================================================
   0. Le Centre : la fiche « C’est ma fiche » (personnes.est_titulaire)
   ===================================================================== */
create or replace function prive.centre_id() returns uuid
language sql stable security definer set search_path to 'public' as $$
  select id from personnes where est_titulaire limit 1;
$$;

/* =====================================================================
   1. REGISTRE DES DÉCISIONS
   ===================================================================== */
create table if not exists public.decisions_compteurs (
  annee integer primary key,
  dernier integer not null default 0 check (dernier >= 0)
);

create table if not exists public.decisions (
  id uuid primary key default gen_random_uuid(),
  numero text not null,
  annee integer not null,
  sequence integer not null,
  date_decision date not null,
  titre text not null,
  justification text not null,
  portee text not null,
  remplace_id uuid references public.decisions(id) on delete restrict,
  statut text not null default 'en_vigueur',
  motif_annulation text,
  annulee_le timestamptz,
  signe_par uuid references public.personnes(id) on delete set null,
  note_id uuid references public.notes(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint decisions_numero_unique unique (numero),
  constraint decisions_sequence_unique unique (annee, sequence),
  constraint decisions_titre_rempli check (btrim(titre) <> ''),
  constraint decisions_justification_remplie check (btrim(justification) <> ''),
  constraint decisions_portee check (portee in ('personnel', 'professionnel', 'les_deux')),
  constraint decisions_statut check (statut in ('en_vigueur', 'remplacee', 'annulee')),
  constraint decisions_motif_annulation check (statut <> 'annulee' or btrim(coalesce(motif_annulation, '')) <> ''),
  constraint decisions_pas_soi check (remplace_id is null or remplace_id <> id)
);
comment on table public.decisions is 'Registre des décisions du Centre. Numéro DCS-AAAA-NNN attribué par la base (année de la décision, séquence sans trou). Rien ne se supprime : une décision s’annule (motif) ou se remplace.';
create index if not exists decisions_date_idx on public.decisions (date_decision desc);
create index if not exists decisions_remplace_idx on public.decisions (remplace_id);

create table if not exists public.decisions_liens (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references public.decisions(id) on delete cascade,
  type_cible text not null,
  cible_id uuid not null,
  cree_le timestamptz not null default now(),
  constraint decisions_liens_type check (type_cible in ('projet', 'personne', 'objet', 'action')),
  constraint decisions_liens_unique unique (decision_id, type_cible, cible_id)
);
comment on table public.decisions_liens is 'Ce que la décision concerne : projet, personne, objet du registre ou action.';
create index if not exists decisions_liens_cible_idx on public.decisions_liens (type_cible, cible_id);

-- Avant insertion : numéro, signature; contrôle du remplacement.
create or replace function prive.decision_numeroter() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare n integer; st text;
begin
  new.annee := extract(year from new.date_decision)::int;
  -- Ligne du compteur verrouillée : deux créations simultanées attendent leur tour. Si l’insertion échoue ensuite,
  -- toute la transaction (compteur compris) est annulée : la séquence reste sans trou.
  insert into decisions_compteurs as c (annee, dernier) values (new.annee, 1)
    on conflict (annee) do update set dernier = c.dernier + 1
    returning c.dernier into n;
  new.sequence := n;
  new.numero := 'DCS-' || new.annee || '-' || lpad(n::text, 3, '0');
  new.signe_par := coalesce(new.signe_par, prive.centre_id());
  new.statut := 'en_vigueur'; new.motif_annulation := null; new.annulee_le := null;
  new.titre := btrim(new.titre); new.justification := btrim(new.justification);
  new.cree_le := now(); new.maj_le := now();
  if new.remplace_id is not null then
    select statut into st from decisions where id = new.remplace_id;
    if st is null then raise exception 'Décision remplacée introuvable.'; end if;
    if st <> 'en_vigueur' then raise exception 'On ne remplace qu’une décision en vigueur.'; end if;
  end if;
  return new;
end $$;
drop trigger if exists decisions_numeroter on public.decisions;
create trigger decisions_numeroter before insert on public.decisions for each row execute function prive.decision_numeroter();

-- Avant modification : numéro, année, séquence, signature figés; date dans la même année; annulation irréversible.
create or replace function prive.decision_regles() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare st text;
begin
  new.numero := old.numero; new.annee := old.annee; new.sequence := old.sequence;
  new.signe_par := old.signe_par; new.cree_le := old.cree_le; new.maj_le := now();
  if extract(year from new.date_decision)::int <> old.annee then
    raise exception 'La date d’une décision reste dans son année (%) : son numéro en dépend. Pour une autre année, annule-la et crée-en une nouvelle.', old.annee;
  end if;
  if old.statut = 'annulee' and (new.statut <> 'annulee' or new.motif_annulation is distinct from old.motif_annulation) then
    raise exception 'Une décision annulée le reste (motif compris).';
  end if;
  if new.statut = 'annulee' and old.statut <> 'annulee' then new.annulee_le := now(); end if;
  if new.statut = 'remplacee' and old.statut <> 'remplacee' and pg_trigger_depth() = 1 then
    raise exception 'Une décision passe « remplacée » quand une nouvelle décision la remplace (champ Remplace).';
  end if;
  if new.statut = 'en_vigueur' and old.statut = 'remplacee' and pg_trigger_depth() = 1 then
    raise exception 'Une décision remplacée revient en vigueur seulement si sa remplaçante est annulée.';
  end if;
  if new.remplace_id is distinct from old.remplace_id and new.remplace_id is not null then
    select statut into st from decisions where id = new.remplace_id;
    if st <> 'en_vigueur' then raise exception 'On ne remplace qu’une décision en vigueur.'; end if;
  end if;
  return new;
end $$;
drop trigger if exists decisions_regles on public.decisions;
create trigger decisions_regles before update on public.decisions for each row execute function prive.decision_regles();

-- Après insertion / modification : la décision remplacée passe « remplacee »; elle revient « en_vigueur » si sa
-- remplaçante est annulée ou ne la remplace plus.
create or replace function prive.decision_remplacement() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' and old.remplace_id is not null
     and (new.remplace_id is distinct from old.remplace_id or (new.statut = 'annulee' and old.statut <> 'annulee')) then
    update decisions set statut = 'en_vigueur' where id = old.remplace_id and statut = 'remplacee'
      and not exists (select 1 from decisions x where x.remplace_id = old.remplace_id and x.id <> new.id and x.statut <> 'annulee');
  end if;
  if new.remplace_id is not null and new.statut <> 'annulee' then
    update decisions set statut = 'remplacee' where id = new.remplace_id and statut = 'en_vigueur';
  end if;
  return new;
end $$;
drop trigger if exists decisions_remplacement on public.decisions;
create trigger decisions_remplacement after insert or update on public.decisions for each row execute function prive.decision_remplacement();

-- Pas de suppression (comme le registre des objets). Exceptionnellement, dans le SQL Editor seulement :
--   begin; set local orbite.decision_suppression = 'oui'; delete from decisions where …; commit;  (laisse un trou)
create or replace function prive.decision_pas_de_suppression() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('orbite.decision_suppression', true), '') <> 'oui' then
    raise exception 'Une décision ne se supprime pas : annule-la (motif obligatoire). Son numéro reste dans la séquence.';
  end if;
  return old;
end $$;
drop trigger if exists decisions_pas_de_suppression on public.decisions;
create trigger decisions_pas_de_suppression before delete on public.decisions for each row execute function prive.decision_pas_de_suppression();

/* =====================================================================
   2. DOSSIERS DE PROJETS
   ===================================================================== */
create table if not exists public.dossiers_compteurs (
  annee integer primary key,
  dernier integer not null default 0 check (dernier >= 0)
);

alter table public.projets
  add column if not exists numero_dossier text,
  add column if not exists annee_dossier integer,
  add column if not exists objectif text,
  add column if not exists critere_reussite text,
  add column if not exists date_ouverture date,
  add column if not exists date_cloture date,
  add column if not exists resultat_obtenu text,
  add column if not exists motif_annulation text,
  add column if not exists bilan_marche text,
  add column if not exists bilan_coince text,
  add column if not exists bilan_autrement text,
  add column if not exists reouverture_decision_id uuid references public.decisions(id) on delete set null;
comment on column public.projets.numero_dossier is 'N° de dossier PRJ-AAAA-NNN (année de création, séquence annuelle). Attribué par la base, figé, jamais réutilisé.';
comment on column public.projets.date_cloture is 'Acte de clôture signé : le dossier est clos et en lecture seule. Réouverture = décision DCS (reouverture_decision_id).';

-- Numérotation rétroactive des projets existants, par date de création, une série par année.
do $$
declare r record; n integer;
begin
  for r in select id, extract(year from (cree_le at time zone 'America/Toronto'))::int as an from projets where numero_dossier is null order by cree_le, id loop
    insert into dossiers_compteurs as c (annee, dernier) values (r.an, 1)
      on conflict (annee) do update set dernier = c.dernier + 1 returning c.dernier into n;
    update projets set numero_dossier = 'PRJ-' || r.an || '-' || lpad(n::text, 3, '0'), annee_dossier = r.an,
      date_ouverture = coalesce(date_ouverture, (cree_le at time zone 'America/Toronto')::date) where id = r.id;
  end loop;
end $$;
alter table public.projets alter column numero_dossier set not null;
create unique index if not exists projets_numero_dossier_unique on public.projets (numero_dossier);
alter table public.projets drop constraint if exists projets_cloture_statut;
alter table public.projets add constraint projets_cloture_statut
  check (date_cloture is null or statut in ('Terminé', 'Annulé'));
alter table public.projets drop constraint if exists projets_cloture_contenu;
alter table public.projets add constraint projets_cloture_contenu
  check (date_cloture is null or (statut = 'Annulé' and btrim(coalesce(motif_annulation, '')) <> '')
                              or (statut = 'Terminé' and btrim(coalesce(resultat_obtenu, '')) <> ''));

create or replace function prive.dossier_numeroter() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare n integer; an integer := extract(year from (now() at time zone 'America/Toronto'))::int;
begin
  insert into dossiers_compteurs as c (annee, dernier) values (an, 1)
    on conflict (annee) do update set dernier = c.dernier + 1 returning c.dernier into n;
  new.numero_dossier := 'PRJ-' || an || '-' || lpad(n::text, 3, '0');
  new.annee_dossier := an;
  new.date_ouverture := coalesce(new.date_ouverture, (now() at time zone 'America/Toronto')::date);
  new.date_cloture := null; new.reouverture_decision_id := null;
  return new;
end $$;
drop trigger if exists projets_dossier_numeroter on public.projets;
create trigger projets_dossier_numeroter before insert on public.projets for each row execute function prive.dossier_numeroter();

-- Dossier figé : numéro et année ne changent pas; dossier clos = lecture seule, sauf réouverture appuyée par une décision.
create or replace function prive.dossier_regles() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  new.numero_dossier := old.numero_dossier; new.annee_dossier := old.annee_dossier;
  if old.date_cloture is not null then
    if new.date_cloture is null then
      if new.reouverture_decision_id is null or new.reouverture_decision_id is not distinct from old.reouverture_decision_id then
        raise exception 'Le dossier % est clos : sa réouverture doit être consignée par une décision (DCS).', old.numero_dossier;
      end if;
      return new; -- réouverture : le reste de la ligne peut changer (statut, etc.)
    end if;
    -- Toujours clos : seule la colonne technique maj_le peut bouger.
    if (to_jsonb(new) - 'maj_le') is distinct from (to_jsonb(old) - 'maj_le') then
      raise exception 'Le dossier % est clos (lecture seule). Rouvre-le d’abord (décision DCS).', old.numero_dossier;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists projets_dossier_regles on public.projets;
create trigger projets_dossier_regles before update on public.projets for each row execute function prive.dossier_regles();

-- Vue des projets : mêmes colonnes qu’avant + celles du dossier (ajoutées à la fin).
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
    count(a.id) FILTER (WHERE (a.type = ANY (ARRAY['Tâche'::text, 'Jalon'::text])) AND a.statut <> 'Annulé'::text) AS nb_taches,
    count(a.id) FILTER (WHERE (a.type = ANY (ARRAY['Tâche'::text, 'Jalon'::text])) AND a.statut = 'Terminé'::text) AS nb_terminees,
    count(a.id) FILTER (WHERE a.statut = ANY (ARRAY['Bloqué'::text, 'En attente'::text])) AS nb_bloquees,
    count(a.id) FILTER (WHERE (a.statut <> ALL (ARRAY['Terminé'::text, 'Annulé'::text])) AND a.echeance < (now() AT TIME ZONE 'America/Toronto'::text)::date) AS nb_retards,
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
    p.reouverture_decision_id
   FROM projets p
     LEFT JOIN actions a ON a.projet_id = p.id
  GROUP BY p.id;

/* =====================================================================
   3. SCEAU : REGISTRE DES APPOSITIONS (ajout seulement)
   ===================================================================== */
create table if not exists public.sceaux_apposes (
  id uuid primary key default gen_random_uuid(),
  type_acte text not null,
  acte_id uuid,
  numero_acte text not null,
  date_apposition timestamptz not null default now(),
  document text,
  constraint sceaux_type check (type_acte in ('decision', 'rapport', 'attribution', 'cloture', 'document'))
);
comment on table public.sceaux_apposes is 'Chaque apposition du sceau du Centre (impression, PDF, PNG, émission). Ajout seulement : ni modification, ni suppression.';
create index if not exists sceaux_date_idx on public.sceaux_apposes (date_apposition desc);
create or replace function prive.sceau_immuable() returns trigger
language plpgsql as $$
begin
  raise exception 'Le registre des appositions ne se modifie pas.';
end $$;
drop trigger if exists sceaux_immuable on public.sceaux_apposes;
create trigger sceaux_immuable before update or delete on public.sceaux_apposes for each row execute function prive.sceau_immuable();

/* =====================================================================
   4. RAPPORTS
   ===================================================================== */
create table if not exists public.rapports (
  id uuid primary key default gen_random_uuid(),
  numero text not null,
  type text not null,
  annee integer not null,
  trimestre integer,
  periode_debut date not null,
  periode_fin date not null,
  date_emission date,
  contenu jsonb not null default '{}'::jsonb,
  mot_du_centre text,
  statut text not null default 'brouillon',
  signe_par uuid references public.personnes(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint rapports_numero_unique unique (numero),
  constraint rapports_type check (type in ('trimestriel', 'annuel')),
  constraint rapports_trimestre check ((type = 'trimestriel' and trimestre between 1 and 4) or (type = 'annuel' and trimestre is null)),
  constraint rapports_statut check (statut in ('brouillon', 'emis')),
  constraint rapports_emis_date check (statut = 'brouillon' or date_emission is not null)
);
comment on table public.rapports is 'Rapports du Centre : RAP-AAAA-T1…T4 (trimestriels) et RAP-AAAA-A (annuel). Le contenu compilé est figé à l’émission; un rapport émis ne se modifie plus et ne se supprime pas.';

create or replace function prive.rapport_regles() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'DELETE' then
    if old.statut = 'emis' then raise exception 'Le rapport % est émis : il ne se supprime pas.', old.numero; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.statut = 'emis' then
    raise exception 'Le rapport % est émis : il ne se modifie plus (un erratum serait une nouvelle pièce).', old.numero;
  end if;
  -- Numéro et période calculés par la base, jamais saisis.
  new.numero := 'RAP-' || new.annee || '-' || case when new.type = 'annuel' then 'A' else 'T' || new.trimestre end;
  if new.type = 'annuel' then
    new.periode_debut := make_date(new.annee, 1, 1); new.periode_fin := make_date(new.annee, 12, 31);
  else
    new.periode_debut := make_date(new.annee, (new.trimestre - 1) * 3 + 1, 1);
    new.periode_fin := (make_date(new.annee, (new.trimestre - 1) * 3 + 1, 1) + interval '3 months' - interval '1 day')::date;
  end if;
  if new.statut = 'emis' then
    new.date_emission := coalesce(new.date_emission, (now() at time zone 'America/Toronto')::date);
    new.signe_par := coalesce(new.signe_par, prive.centre_id());
    if new.date_emission <= new.periode_fin then
      raise exception 'Le rapport % ne s’émet qu’après la fin de sa période (%).', new.numero, new.periode_fin;
    end if;
  end if;
  new.maj_le := now();
  return new;
end $$;
drop trigger if exists rapports_regles on public.rapports;
create trigger rapports_regles before insert or update or delete on public.rapports for each row execute function prive.rapport_regles();

/* =====================================================================
   5. HISTORIQUE DES GRADES (pour la section « Grades » des rapports)
   ===================================================================== */
create table if not exists public.personnes_grades_historique (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null references public.personnes(id) on delete cascade,
  ancien_grade smallint,
  nouveau_grade smallint,
  change_le timestamptz not null default now()
);
comment on table public.personnes_grades_historique is 'Changements de grade, ajoutés automatiquement (historique à partir de la migration 20261208).';
create index if not exists grades_hist_idx on public.personnes_grades_historique (change_le desc);
create or replace function prive.grade_historiser() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.grade is distinct from old.grade then
    insert into personnes_grades_historique (personne_id, ancien_grade, nouveau_grade) values (new.id, old.grade, new.grade);
  end if;
  return new;
end $$;
drop trigger if exists personnes_grade_historiser on public.personnes;
create trigger personnes_grade_historiser after update of grade on public.personnes for each row execute function prive.grade_historiser();

/* =====================================================================
   6. RLS : comme le reste d’ORBITE, seul le compte propriétaire lit et écrit
   ===================================================================== */
do $$
declare t text;
begin
  foreach t in array array['decisions', 'decisions_liens', 'decisions_compteurs', 'dossiers_compteurs', 'sceaux_apposes', 'rapports', 'personnes_grades_historique'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "proprio tout" on public.%I', t);
    execute format('drop policy if exists "proprio lecture" on public.%I', t);
  end loop;
end $$;
create policy "proprio tout" on public.decisions for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
create policy "proprio tout" on public.decisions_liens for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
create policy "proprio tout" on public.sceaux_apposes for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
create policy "proprio tout" on public.rapports for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
-- Compteurs et historique des grades : lecture seule (seuls les déclencheurs écrivent).
create policy "proprio lecture" on public.decisions_compteurs for select to authenticated using (prive.est_proprietaire());
create policy "proprio lecture" on public.dossiers_compteurs for select to authenticated using (prive.est_proprietaire());
create policy "proprio lecture" on public.personnes_grades_historique for select to authenticated using (prive.est_proprietaire());

-- Vérification après exécution :
--   select numero_dossier, titre from projets order by numero_dossier;      -- PRJ-2026-001 … dans l’ordre de création
--   select tablename, rowsecurity from pg_tables where schemaname = 'public'
--    and tablename in ('decisions','decisions_liens','sceaux_apposes','rapports','personnes_grades_historique');
