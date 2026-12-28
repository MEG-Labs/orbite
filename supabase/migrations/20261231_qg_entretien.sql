-- ORBITE · Lot 52 · QG du Centre : équipements par local, entretien, listes saisonnières, achats à prévoir
-- À exécuter une fois dans Supabase › SQL Editor, APRÈS 20261230_qg_centre.sql et AVANT de pousser le code. Réexécutable.
-- Ne modifie aucune donnée existante. Sans elle, le QG garde ses sections du lot 51 et les nouvelles affichent la marche à suivre.
--
-- ⚠ Dépôt PUBLIC : aucune donnée de la maison ici (script *HORS_DEPOT*.sql, à exécuter après celui-ci).
--
--   qg_equipements        relie un objet du Registre (MAI, INC…) à un local. Le numéro et le nom restent au Registre.
--   qg_panneaux.objet_id  fiche du Registre d'un panneau (pour son tag NFC), facultative.
--   qg_entretiens         programme : quoi, où, tous les combien de mois, prochaine échéance. action_id = l'Action ouverte, s'il y en a une.
--   qg_realisations       ce qui a été fait : date, coût, par qui, note.
--   qg_listes (+ items)   listes à cocher qui reviennent chaque année à la même date.
--   qg_achats_prevus      achats à prévoir par année; « Envoyer aux Achats » crée la ligne dans Achats.
--
-- Lien avec les Actions (type Tâche, projet = réglage qg_projet) :
--   · l'Action est créée « avance_jours » avant l'échéance, chaque matin et dès qu'un entretien est enregistré;
--   · Action terminée → réalisation inscrite, prochaine échéance = date du jour + intervalle;
--   · Action annulée, abandonnée ou supprimée → ce tour est sauté, l'échéance avance d'un intervalle;
--   · Action rouverte (tant que la suivante n'existe pas) → la réalisation est retirée et l'échéance revient.

/* ---------- 1. Tables ---------- */
create table if not exists public.qg_equipements (
  objet_id uuid primary key references public.registre_objets(id) on delete cascade,
  local_id uuid references public.qg_locaux(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
create index if not exists qg_equipements_local_idx on public.qg_equipements (local_id) where local_id is not null;
alter table public.qg_panneaux add column if not exists objet_id uuid references public.registre_objets(id) on delete set null;
create unique index if not exists qg_panneaux_objet_u on public.qg_panneaux (objet_id) where objet_id is not null and actif;

create table if not exists public.qg_entretiens (
  id uuid primary key default gen_random_uuid(),
  titre text not null constraint qg_entretiens_titre check (btrim(titre) <> ''),
  local_id uuid references public.qg_locaux(id) on delete set null,
  objet_id uuid references public.registre_objets(id) on delete set null,
  intervalle_mois integer not null default 12 constraint qg_entretiens_intervalle check (intervalle_mois between 1 and 240),
  prochaine_le date,
  avance_jours integer not null default 14 constraint qg_entretiens_avance check (avance_jours between 0 and 365),
  notes text,
  action_id uuid references public.actions(id) on delete set null,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
comment on column public.qg_entretiens.prochaine_le is 'Vide = à démarrer : aucune Action tant qu''une date n''est pas inscrite.';
create unique index if not exists qg_entretiens_action_u on public.qg_entretiens (action_id) where action_id is not null;
create index if not exists qg_entretiens_local_idx on public.qg_entretiens (local_id) where local_id is not null;
create index if not exists qg_entretiens_objet_idx on public.qg_entretiens (objet_id) where objet_id is not null;

create table if not exists public.qg_realisations (
  id uuid primary key default gen_random_uuid(),
  entretien_id uuid not null references public.qg_entretiens(id) on delete cascade,
  fait_le date not null,
  cout numeric constraint qg_realisations_cout check (cout is null or cout >= 0),
  personne_id uuid references public.personnes(id) on delete set null,
  note text,
  action_id uuid references public.actions(id) on delete set null,
  echeance_avant date,
  cree_le timestamptz not null default now()
);
comment on column public.qg_realisations.personne_id is 'Qui l''a fait (Parties prenantes). Vide = moi.';
create index if not exists qg_realisations_entretien_idx on public.qg_realisations (entretien_id, fait_le desc);
create index if not exists qg_realisations_action_idx on public.qg_realisations (action_id) where action_id is not null;

create table if not exists public.qg_listes (
  id uuid primary key default gen_random_uuid(),
  titre text not null constraint qg_listes_titre check (btrim(titre) <> ''),
  prochaine_le date not null,
  duree_jours integer not null default 21 constraint qg_listes_duree check (duree_jours between 0 and 180),
  derniere_le date,
  action_id uuid references public.actions(id) on delete set null,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
comment on column public.qg_listes.prochaine_le is 'Date de création de l''Action, chaque année le même jour. Échéance de l''Action = cette date + duree_jours.';
create unique index if not exists qg_listes_action_u on public.qg_listes (action_id) where action_id is not null;
create table if not exists public.qg_listes_items (
  id uuid primary key default gen_random_uuid(),
  liste_id uuid not null references public.qg_listes(id) on delete cascade,
  texte text not null constraint qg_listes_items_texte check (btrim(texte) <> ''),
  fait_le timestamptz,
  ordre integer not null default 0,
  actif boolean not null default true,
  cree_le timestamptz not null default now()
);
create index if not exists qg_listes_items_liste_idx on public.qg_listes_items (liste_id) where actif;

create table if not exists public.qg_achats_prevus (
  id uuid primary key default gen_random_uuid(),
  titre text not null constraint qg_achats_prevus_titre check (btrim(titre) <> ''),
  local_id uuid references public.qg_locaux(id) on delete set null,
  annee integer constraint qg_achats_prevus_annee check (annee is null or annee between 2020 and 2100),
  budget numeric constraint qg_achats_prevus_budget check (budget is null or budget >= 0),
  priorite text not null default 'Normale' constraint qg_achats_prevus_priorite check (priorite in ('Haute', 'Normale', 'Basse')),
  lien text constraint qg_achats_prevus_lien check (lien is null or lien ~* '^https?://[^[:space:]]+$'),
  notes text,
  achat_id uuid references public.achats(id) on delete set null,
  envoye_le timestamptz,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
create index if not exists qg_achats_prevus_local_idx on public.qg_achats_prevus (local_id) where local_id is not null;
create index if not exists qg_achats_prevus_achat_idx on public.qg_achats_prevus (achat_id) where achat_id is not null;

/* ---------- 2. Actions créées et suivies ---------- */
create or replace function prive.qg_aujourdhui() returns date language sql stable as $$ select (now() at time zone 'America/Toronto')::date $$;

-- Crée les Actions dues. Appelée chaque matin (pg_cron) et après chaque enregistrement. Une seule Action ouverte par entretien ou liste.
create or replace function prive.qg_creer_actions() returns integer
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare r record; a uuid; p uuid; n integer := 0; j date := prive.qg_aujourdhui(); d text;
begin
  select x.id into p from projets x join reglages g on g.cle = 'qg_projet' and g.valeur #>> '{}' = x.id::text;
  for r in select e.*, o.numero_enregistrement as num, lo.libelle as lieu from qg_entretiens e
             left join registre_objets o on o.id = e.objet_id
             left join qg_locaux l on l.id = e.local_id left join registre_objets lo on lo.id = l.objet_id
           where e.actif and e.action_id is null and e.prochaine_le is not null and e.prochaine_le - e.avance_jours <= j
           for update of e skip locked loop
    insert into actions (titre, type, statut, priorite, echeance, projet_id, hors_projet, dans_perimetre, contexte, lieu, reference_externe, notes)
      values (r.titre, 'Tâche', 'À faire', 3, r.prochaine_le, p, p is null, true, array['Maison'], r.lieu, r.num, r.notes) returning id into a;
    update qg_entretiens set action_id = a where id = r.id; n := n + 1;
  end loop;
  for r in select * from qg_listes where actif and action_id is null and prochaine_le <= j for update skip locked loop
    update qg_listes_items set fait_le = null where liste_id = r.id and fait_le is not null; -- nouvelle année : tout est à refaire
    select string_agg('- ' || texte, E'\n' order by ordre, cree_le) into d from qg_listes_items where liste_id = r.id and actif;
    insert into actions (titre, type, statut, priorite, echeance, projet_id, hors_projet, dans_perimetre, contexte, notes)
      values (r.titre, 'Tâche', 'À faire', 3, r.prochaine_le + r.duree_jours, p, p is null, true, array['Maison'],
              'Liste à cocher dans QG du Centre › Saisons.' || coalesce(E'\n' || d, '')) returning id into a;
    update qg_listes set action_id = a where id = r.id; n := n + 1;
  end loop;
  return n;
end $$;

create or replace function prive.qg_action_suivie() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare e qg_entretiens; l qg_listes; r qg_realisations; s text; j date := prive.qg_aujourdhui();
begin
  if tg_op = 'UPDATE' and new.statut is not distinct from old.statut then return null; end if;
  s := case when tg_op = 'DELETE' then 'Annulé' else new.statut end;
  if s in ('Terminé', 'Annulé', 'Abandonné') then
    select * into e from qg_entretiens where action_id = old.id for update;
    if found then
      if s = 'Terminé' then
        insert into qg_realisations (entretien_id, fait_le, action_id, echeance_avant) values (e.id, j, old.id, e.prochaine_le);
        update qg_entretiens set action_id = null, prochaine_le = (j + make_interval(months => e.intervalle_mois))::date where id = e.id;
      else
        update qg_entretiens set action_id = null, prochaine_le = (greatest(e.prochaine_le, j) + make_interval(months => e.intervalle_mois))::date where id = e.id;
      end if;
    end if;
    select * into l from qg_listes where action_id = old.id for update;
    if found then
      update qg_listes set action_id = null, derniere_le = case when s = 'Terminé' then j else derniere_le end, prochaine_le = (l.prochaine_le + interval '1 year')::date where id = l.id;
    end if;
  elsif tg_op = 'UPDATE' and old.statut = 'Terminé' then
    -- Rouverte : on défait la réalisation, sauf si l'Action suivante existe déjà.
    select x.* into r from qg_realisations x join qg_entretiens y on y.id = x.entretien_id and y.action_id is null and y.actif where x.action_id = old.id order by x.cree_le desc limit 1;
    if found then
      delete from qg_realisations where id = r.id;
      update qg_entretiens set action_id = old.id, prochaine_le = r.echeance_avant where id = r.entretien_id;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists actions_qg on public.actions;
create trigger actions_qg after update of statut on public.actions for each row execute function prive.qg_action_suivie();
create or replace function prive.qg_action_supprimee() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
begin
  update qg_entretiens set action_id = null, prochaine_le = (greatest(prochaine_le, prive.qg_aujourdhui()) + make_interval(months => intervalle_mois))::date where action_id = old.id;
  update qg_listes set action_id = null, prochaine_le = (prochaine_le + interval '1 year')::date where action_id = old.id;
  return old;
end $$;
drop trigger if exists actions_qg_supprimee on public.actions;
create trigger actions_qg_supprimee before delete on public.actions for each row execute function prive.qg_action_supprimee();
revoke all on function prive.qg_creer_actions(), prive.qg_action_suivie(), prive.qg_action_supprimee(), prive.qg_aujourdhui() from public, anon, authenticated;

/* ---------- 3. Opérations tout ou rien ---------- */
-- Enregistrer un entretien. p = { "id"?, "titre", "local_id", "objet_id", "intervalle_mois", "prochaine_le", "avance_jours", "notes" }
create or replace function public.qg_entretien_enregistrer(p jsonb) returns uuid
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare i uuid := (p ->> 'id')::uuid; e qg_entretiens;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  if i is null then
    insert into qg_entretiens (titre, local_id, objet_id, intervalle_mois, prochaine_le, avance_jours, notes)
      values (btrim(p ->> 'titre'), (p ->> 'local_id')::uuid, (p ->> 'objet_id')::uuid, (p ->> 'intervalle_mois')::int, (p ->> 'prochaine_le')::date, (p ->> 'avance_jours')::int, nullif(btrim(p ->> 'notes'), '')) returning * into e;
  else
    update qg_entretiens set titre = btrim(p ->> 'titre'), local_id = (p ->> 'local_id')::uuid, objet_id = (p ->> 'objet_id')::uuid, intervalle_mois = (p ->> 'intervalle_mois')::int,
      prochaine_le = (p ->> 'prochaine_le')::date, avance_jours = (p ->> 'avance_jours')::int, notes = nullif(btrim(p ->> 'notes'), '') where id = i returning * into e;
    if not found then raise exception 'Entretien introuvable.'; end if;
    -- L'Action ouverte suit le titre et l'échéance.
    if e.action_id is not null then
      update actions set titre = e.titre, echeance = coalesce(e.prochaine_le, echeance) where id = e.action_id and (titre <> e.titre or echeance is distinct from coalesce(e.prochaine_le, echeance));
    end if;
  end if;
  perform prive.qg_creer_actions();
  return e.id;
end $$;

-- Inscrire une réalisation, terminer l'Action ouverte et calculer la prochaine échéance.
create or replace function public.qg_entretien_fait(p jsonb) returns date
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare e qg_entretiens; f date := (p ->> 'fait_le')::date; suivante date;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  if f is null or f > prive.qg_aujourdhui() then raise exception 'La date de réalisation ne peut pas être vide ni dans le futur.'; end if;
  select * into e from qg_entretiens where id = (p ->> 'id')::uuid and actif for update;
  if not found then raise exception 'Entretien introuvable.'; end if;
  insert into qg_realisations (entretien_id, fait_le, cout, personne_id, note, action_id, echeance_avant)
    values (e.id, f, (p ->> 'cout')::numeric, (p ->> 'personne_id')::uuid, nullif(btrim(p ->> 'note'), ''), e.action_id, e.prochaine_le);
  -- Une vieille réalisation inscrite après coup n'écrase pas une plus récente.
  select (max(fait_le) + make_interval(months => e.intervalle_mois))::date into suivante from qg_realisations where entretien_id = e.id;
  update qg_entretiens set action_id = null, prochaine_le = suivante where id = e.id;
  if e.action_id is not null then update actions set statut = 'Terminé' where id = e.action_id and statut not in ('Terminé', 'Annulé', 'Abandonné'); end if;
  perform prive.qg_creer_actions();
  return suivante;
end $$;

-- Retirer un entretien ou une liste : son Action ouverte est annulée.
create or replace function public.qg_programme_retirer(p_table text, p_id uuid) returns void
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare a uuid;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  if p_table = 'entretien' then
    select action_id into a from qg_entretiens where id = p_id; update qg_entretiens set actif = false, action_id = null where id = p_id;
  elsif p_table = 'liste' then
    select action_id into a from qg_listes where id = p_id; update qg_listes set actif = false, action_id = null where id = p_id;
  else raise exception 'Type inconnu.'; end if;
  if a is not null then update actions set statut = 'Annulé' where id = a and statut not in ('Terminé', 'Annulé', 'Abandonné'); end if;
end $$;

-- Enregistrer une liste saisonnière. p = { "id"?, "titre", "prochaine_le", "duree_jours", "items": [{ "id"?, "texte" }…] } dans l'ordre voulu.
create or replace function public.qg_liste_enregistrer(p jsonb) returns uuid
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare l qg_listes; r record; garde uuid[] := '{}'; k uuid;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  if p ->> 'id' is null then
    insert into qg_listes (titre, prochaine_le, duree_jours) values (btrim(p ->> 'titre'), (p ->> 'prochaine_le')::date, (p ->> 'duree_jours')::int) returning * into l;
  else
    update qg_listes set titre = btrim(p ->> 'titre'), prochaine_le = (p ->> 'prochaine_le')::date, duree_jours = (p ->> 'duree_jours')::int where id = (p ->> 'id')::uuid returning * into l;
    if not found then raise exception 'Liste introuvable.'; end if;
  end if;
  for r in select x ->> 'id' as id, btrim(x ->> 'texte') as texte, n from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) with ordinality t(x, n) loop
    if r.texte = '' then continue; end if;
    if r.id is null then insert into qg_listes_items (liste_id, texte, ordre) values (l.id, r.texte, r.n) returning id into k;
    else update qg_listes_items set texte = r.texte, ordre = r.n where id = r.id::uuid and liste_id = l.id and (texte <> r.texte or ordre <> r.n); k := r.id::uuid; end if;
    garde := garde || k;
  end loop;
  update qg_listes_items set actif = false where liste_id = l.id and actif and id <> all (garde);
  perform prive.qg_creer_actions();
  return l.id;
end $$;

-- Cocher ou décocher une ligne. Quand tout est coché, l'Action ouverte se termine (et la liste repart pour l'an prochain).
create or replace function public.qg_cocher(p_id uuid, p_fait boolean) returns boolean
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare l uuid; a uuid;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  update qg_listes_items set fait_le = case when p_fait then now() end where id = p_id and actif returning liste_id into l;
  if not found then raise exception 'Ligne introuvable.'; end if;
  if exists (select 1 from qg_listes_items where liste_id = l and actif and fait_le is null) then return false; end if;
  select action_id into a from qg_listes where id = l;
  if a is not null then update actions set statut = 'Terminé' where id = a; end if;
  return true;
end $$;

-- Créer un équipement (fiche du Registre) ou relier une fiche existante à un local. La localisation du Registre suit le nom du local.
-- p = { "objet_id"? , "famille_id", "libelle", "reference_externe", "notes", "local_id" }
create or replace function public.qg_equipement_enregistrer(p jsonb) returns uuid
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare o uuid := (p ->> 'objet_id')::uuid; l uuid := (p ->> 'local_id')::uuid; d uuid; v_nom text;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  select r.libelle into v_nom from qg_locaux x join registre_objets r on r.id = x.objet_id where x.id = l;
  if o is null then
    if btrim(coalesce(p ->> 'libelle', '')) = '' then raise exception 'Le nom de l’équipement est obligatoire.'; end if;
    -- Même division que les locaux.
    select r.division_id into d from qg_locaux x join registre_objets r on r.id = x.objet_id order by x.cree_le limit 1;
    if d is null then select id into d from divisions where code = '999'; end if;
    if d is null then raise exception 'La division 999 est absente du Registre.'; end if;
    insert into registre_objets (famille_id, division_id, numero_enregistrement, libelle, reference_externe, localisation, notes)
      values ((p ->> 'famille_id')::uuid, d, '', btrim(p ->> 'libelle'), nullif(btrim(p ->> 'reference_externe'), ''), v_nom, nullif(btrim(p ->> 'notes'), '')) returning id into o;
  else
    update registre_objets set localisation = v_nom where id = o and localisation is distinct from v_nom and v_nom is not null;
  end if;
  insert into qg_equipements (objet_id, local_id) values (o, l) on conflict (objet_id) do update set local_id = excluded.local_id;
  return o;
end $$;

-- Envoyer un achat prévu dans Achats.
create or replace function public.qg_achat_envoyer(p_id uuid) returns uuid
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare x qg_achats_prevus; a uuid; p uuid;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  select * into x from qg_achats_prevus where id = p_id and actif for update;
  if not found then raise exception 'Achat introuvable.'; end if;
  if x.achat_id is not null then raise exception 'Déjà envoyé aux Achats.'; end if;
  select y.id into p from projets y join reglages g on g.cle = 'qg_projet' and g.valeur #>> '{}' = y.id::text;
  insert into achats (item, statut, quantite, prix_unitaire, priorite, lien, notes, projet_id)
    values (x.titre, 'À acheter', 1, x.budget, case x.priorite when 'Haute' then '2 — Bientôt' else '3 — Quand possible' end, x.lien, concat_ws(E'\n', x.notes, 'Prévu dans le QG du Centre.'), p) returning id into a;
  update qg_achats_prevus set achat_id = a, envoye_le = now() where id = x.id;
  return a;
end $$;

/* ---------- 4. Droits, suivi, tâche du matin ---------- */
do $$
declare t text;
begin
  foreach t in array array['qg_equipements', 'qg_entretiens', 'qg_realisations', 'qg_listes', 'qg_listes_items', 'qg_achats_prevus'] loop
    if t not in ('qg_realisations', 'qg_listes_items') then
      execute format('drop trigger if exists %I on public.%I', t || '_maj_le', t);
      execute format('create trigger %I before update on public.%I for each row execute function prive.gp_maj_le()', t || '_maj_le', t);
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "proprio tout" on public.%I', t);
    execute format('create policy "proprio tout" on public.%I for all to authenticated using ((select prive.est_proprietaire())) with check ((select prive.est_proprietaire()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  foreach t in array array['qg_entretien_enregistrer(jsonb)', 'qg_entretien_fait(jsonb)', 'qg_programme_retirer(text, uuid)', 'qg_liste_enregistrer(jsonb)', 'qg_cocher(uuid, boolean)', 'qg_equipement_enregistrer(jsonb)', 'qg_achat_envoyer(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', t);
    execute format('grant execute on function public.%s to authenticated', t);
  end loop;
  -- 10 h UTC = 5 h ou 6 h à Montréal, avant le résumé du matin.
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('orbite-qg-entretiens', '0 10 * * *', 'select prive.qg_creer_actions()');
  end if;
end $$;

select prive.journal_installer();
notify pgrst, 'reload schema';

-- Vérification : 6 nouvelles tables, et la tâche du matin.
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
  and relname in ('qg_equipements', 'qg_entretiens', 'qg_realisations', 'qg_listes', 'qg_listes_items', 'qg_achats_prevus')) as tables_lot52;
