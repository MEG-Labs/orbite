-- ORBITE · Lot 48 · Synchronisation rapide, et Annuler qui protège les numéros SST, HOR et PRJ
-- À exécuter une fois dans Supabase › SQL Editor, AVANT de pousser le code. Réexécutable. Ne modifie aucune donnée d'ORBITE.
-- Sans elle, l'interface marche quand même : elle recharge simplement tout, comme avant.
--
-- Principe : chaque écriture (interface, autre appareil, tâche planifiée) laisse une trace dans prive.versions. L'interface
-- demande l'état des tables (etat_tables, une seule requête) et ne recharge que celles qui ont changé.

create table if not exists prive.versions (
  id bigserial primary key,
  tbl text not null,
  le timestamptz not null default now()
);
create index if not exists versions_tbl_idx on prive.versions (tbl, id);
create index if not exists versions_le_idx on prive.versions (le);
comment on table prive.versions is 'Lot 48 : une ligne par écriture (nom de la table seulement). Gardé 2 jours.';
revoke all on prive.versions from public, anon, authenticated;

-- Une instruction qui ne touche aucune ligne (ex. tâche planifiée sans rien à faire) ne laisse pas de trace.
create or replace function prive.versionner() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
begin
  if exists (select 1 from lignes) then insert into prive.versions (tbl) values (tg_table_name); end if;
  return null;
end $$;

create or replace function prive.versions_installer() returns integer
language plpgsql set search_path to 'public', 'prive' as $$
declare t record; n integer := 0;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
             and c.relname not in ('rappels_envoyes', 'secrets_serveur', 'proprietaire') loop
    execute format('drop trigger if exists zz_version_i on public.%I', t.relname);
    execute format('drop trigger if exists zz_version_u on public.%I', t.relname);
    execute format('drop trigger if exists zz_version_d on public.%I', t.relname);
    execute format('create trigger zz_version_i after insert on public.%I referencing new table as lignes for each statement execute function prive.versionner()', t.relname);
    execute format('create trigger zz_version_u after update on public.%I referencing new table as lignes for each statement execute function prive.versionner()', t.relname);
    execute format('create trigger zz_version_d after delete on public.%I referencing old table as lignes for each statement execute function prive.versionner()', t.relname);
    n := n + 1;
  end loop;
  return n;
end $$;

-- « select prive.journal_installer(); », à la fin de chaque migration qui crée une table, pose maintenant les deux suivis.
create or replace function prive.journal_installer() returns integer
language plpgsql set search_path to 'public', 'prive' as $$
declare t record; n integer := 0;
begin
  for t in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where s.nspname = 'public' and c.relkind in ('r', 'p') loop
    execute format('drop trigger if exists zz_journal on public.%I', t.relname);
    execute format('create trigger zz_journal after insert or update or delete on public.%I for each row execute function prive.journaliser()', t.relname);
    n := n + 1;
  end loop;
  perform prive.versions_installer();
  return n;
end $$;
revoke all on function prive.versionner(), prive.versions_installer(), prive.journal_installer() from public, anon, authenticated;
select prive.journal_installer();

-- État des tables. Une table absente de « suivies » (déclencheurs jamais posés) est rechargée à chaque fois par l'interface.
create or replace function public.etat_tables() returns json
language plpgsql stable security definer set search_path to 'public', 'prive' as $$
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  return json_build_object(
    'versions', coalesce((select json_object_agg(tbl, v) from (select tbl, max(id) || '.' || count(*) as v from prive.versions group by tbl) x), '{}'::json),
    'suivies', (select json_agg(distinct c.relname) from pg_trigger t join pg_class c on c.oid = t.tgrelid where t.tgname = 'zz_version_u' and t.tgenabled <> 'D'),
    -- Tables dont dépend chaque vue (projets_suivi compte les actions…).
    'vues', (select json_object_agg(vue, sources) from (
        select v.relname as vue, json_agg(distinct s.relname) as sources
        from pg_class v join pg_rewrite r on r.ev_class = v.oid
          join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = r.oid and d.refclassid = 'pg_class'::regclass
          join pg_class s on s.oid = d.refobjid and s.relkind = 'r'
        where v.relnamespace = 'public'::regnamespace and v.relkind = 'v' group by v.relname) y),
    -- Change dès qu'une migration ajoute ou retire une colonne : l'interface recharge alors tout.
    'schema', (select count(*) || '.' || coalesce(sum(a.attnum), 0) from pg_attribute a join pg_class c on c.oid = a.attrelid
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped));
end $$;
revoke all on function public.etat_tables() from public, anon;
grant execute on function public.etat_tables() to authenticated;

create or replace function public.annuler_geste(p_geste uuid) returns json
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare
  -- Registres numérotés ou officiels : un geste qui les touche ne s'annule pas (numérotation sans trou, traçabilité).
  bloques constant text[] := array['decisions', 'decisions_liens', 'sceaux_apposes', 'rapports', 'registre_objets', 'registre_compteurs',
    'registre_verifications', 'registre_proprietaires_historique', 'decorations_attributions', 'decorations_compteurs',
    'insignes_fonction', 'insignes_compteurs', 'personnes_grades_historique', 'push_abonnements', 'reglages'];
  noms constant json := '{"decisions":"registre des décisions","decisions_liens":"registre des décisions","sceaux_apposes":"registre des sceaux","rapports":"rapports","registre_objets":"Registre","registre_compteurs":"Registre","registre_verifications":"vérifications du Registre","registre_proprietaires_historique":"propriétaires du Registre","decorations_attributions":"décorations","decorations_compteurs":"décorations","insignes_fonction":"insignes","insignes_compteurs":"insignes","personnes_grades_historique":"grades","push_abonnements":"notifications","reglages":"réglages"}';
  -- Lot 48 : tables numérotées (SD, MC, EPI, ENQ, CAD, CSS, HOR, PRJ). Créer ou supprimer une ligne ne s'annule pas (le numéro
  -- serait réattribué); modifier une ligne existante s'annule toujours.
  numerotees constant text[] := array['sst_demandes', 'sst_enquetes', 'sst_cadenassages', 'sst_reunions', 'horaires_exceptions', 'projets'];
  r record; t text; pk text[]; cols text[]; cle jsonb; cur jsonb; n integer := 0; tables text[];
  restants bigint[]; encore bigint[]; progres boolean; e record; liste text;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  if not exists (select 1 from prive.journal where geste = p_geste) then
    return json_build_object('ok', false, 'definitif', true, 'message', 'Rien à annuler : cette action n’a pas été enregistrée dans le journal (ou date de plus de 2 jours).');
  end if;
  if exists (select 1 from prive.journal where geste = p_geste and annule_le is not null) then
    return json_build_object('ok', false, 'definitif', true, 'message', 'Cette action est déjà annulée.');
  end if;

  -- 1. Registres numérotés ou officiels, gestes « figer » : refus définitif.
  select string_agg(distinct coalesce(noms ->> tbl, tbl), ', ') into liste from prive.journal where geste = p_geste and tbl = any(bloques);
  if liste is not null then
    return json_build_object('ok', false, 'definitif', true, 'message', format('Cette action ne s’annule pas : elle touche %s (numérotation ou registre officiel). Corrige-la par la voie normale.', liste));
  end if;
  if exists (select 1 from prive.journal where geste = p_geste and tbl = any(numerotees) and op in ('INSERT', 'DELETE')) then
    return json_build_object('ok', false, 'definitif', true, 'message', 'Cette action ne s’annule pas : elle crée ou supprime un élément numéroté, et son numéro serait réutilisé. Corrige-la par la voie normale.');
  end if;
  if exists (select 1 from prive.journal where geste = p_geste and tbl = 'tours_de_table' and op = 'UPDATE' and ancien ->> 'fige_le' is null and nouveau ->> 'fige_le' is not null) then
    return json_build_object('ok', false, 'definitif', true, 'message', 'Un tour de table figé ne s’annule pas.');
  end if;
  if exists (select 1 from prive.journal where geste = p_geste and tbl = 'reunions' and coalesce(nouveau ->> 'statut', '') = 'traitee' and coalesce(ancien ->> 'statut', '') <> 'traitee') then
    return json_build_object('ok', false, 'definitif', true, 'message', 'Un compte rendu de réunion traité ne s’annule pas (il peut avoir créé des décisions et des tâches numérotées).');
  end if;

  -- 2. Rien n'a bougé depuis : chaque ligne doit être exactement dans l'état laissé par la DERNIÈRE écriture du geste.
  for r in select distinct on (j.tbl, j.cle) j.* from (
             select jj.*, (select jsonb_object_agg(k, coalesce(jj.nouveau, jj.ancien) -> k) from unnest(prive.cle_primaire(jj.tbl)) k) as cle
             from prive.journal jj where jj.geste = p_geste) j
           order by j.tbl, j.cle, j.id desc loop
    if r.cle is null then
      return json_build_object('ok', false, 'definitif', true, 'message', format('Table « %s » sans clé primaire : annulation impossible.', r.tbl));
    end if;
    execute format('select to_jsonb(x) from public.%I x where to_jsonb(x) @> $1', r.tbl) into cur using r.cle;
    if (r.op = 'DELETE' and cur is not null) or (r.op <> 'DELETE' and cur is distinct from r.nouveau) then
      return json_build_object('ok', false, 'definitif', true, 'message', format('Annulation impossible : une ligne de « %s » a été modifiée depuis cette action. Rien n’a été changé.', r.tbl));
    end if;
  end loop;

  -- 3. Remise en état, de la dernière écriture à la première, déclencheurs utilisateur suspendus.
  select array_agg(distinct tbl) into tables from prive.journal where geste = p_geste;
  foreach t in array tables loop execute format('alter table public.%I disable trigger user', t); end loop;
  select array_agg(id order by id desc) into restants from prive.journal where geste = p_geste;
  -- Une remise peut dépendre d'une autre (ex. ligne enfant supprimée en cascade, à remettre après son parent) :
  -- les remises refusées par une clé étrangère sont reprises tant qu'il y a du progrès.
  loop
    encore := '{}'; progres := false;
    for e in select * from prive.journal where id = any(restants) order by id desc loop
      pk := prive.cle_primaire(e.tbl); cols := prive.colonnes(e.tbl);
      cle := (select jsonb_object_agg(k, coalesce(e.nouveau, e.ancien) -> k) from unnest(pk) k);
      begin
        if e.op = 'INSERT' then
          execute format('delete from public.%I x where to_jsonb(x) @> $1', e.tbl) using cle;
        elsif e.op = 'UPDATE' then
          execute format('update public.%I x set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1) y) where to_jsonb(x) @> $2',
            e.tbl, (select string_agg(format('%I', c), ', ') from unnest(cols) c), (select string_agg(format('y.%I', c), ', ') from unnest(cols) c), e.tbl)
            using e.ancien, cle;
        else
          execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) y on conflict do nothing',
            e.tbl, (select string_agg(format('%I', c), ', ') from unnest(cols) c), (select string_agg(format('y.%I', c), ', ') from unnest(cols) c), e.tbl)
            using e.ancien;
        end if;
        progres := true;
      exception when foreign_key_violation then
        encore := encore || e.id;
      end;
    end loop;
    exit when cardinality(encore) = 0;
    if not progres then raise exception 'Annulation impossible : liens entre les lignes introuvables (clé étrangère).'; end if;
    restants := encore;
  end loop;
  foreach t in array tables loop execute format('alter table public.%I enable trigger user', t); end loop;

  -- Lot 48 : les déclencheurs étaient suspendus, donc on signale nous-mêmes les tables remises en état.
  insert into prive.versions (tbl) select unnest(tables);
  update prive.journal set annule_le = now() where geste = p_geste;
  get diagnostics n = row_count;
  delete from prive.journal where le < now() - interval '2 days';
  return json_build_object('ok', true, 'n', n);
end $$;
revoke all on function public.annuler_geste(uuid) from public, anon;
grant execute on function public.annuler_geste(uuid) to authenticated;

create or replace function public.journal_purger() returns void
language sql security definer set search_path to 'prive' as $$
  delete from prive.journal where le < now() - interval '2 days';
  delete from prive.versions where le < now() - interval '2 days';
$$;
revoke all on function public.journal_purger() from public, anon;
grant execute on function public.journal_purger() to authenticated;

notify pgrst, 'reload schema';

-- Vérification : tables suivies (92 attendues : les 95 moins 3 tables du serveur).
select count(*) as tables_suivies from pg_trigger where tgname = 'zz_version_u';
