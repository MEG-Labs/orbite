-- ORBITE · Lot 43 · Annuler (Ctrl+Z) : journal des gestes et fonction d'annulation
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code de l'interface.
-- Sans danger à réexécuter (if not exists / create or replace / drop … if exists).
--
-- Principe
--   · L'interface envoie, avec chaque écriture qui suit un clic ou une touche, l'en-tête HTTP « x-orbite-geste » (un uuid).
--   · Le déclencheur prive.journaliser(), posé sur TOUTES les tables du schéma public, copie l'état avant / après de chaque
--     ligne touchée dans prive.journal, avec ce geste. Les effets des autres déclencheurs et les suppressions en cascade
--     sont aussi journalisés (même requête, même en-tête). Sans en-tête (chargement, fonctions planifiées, SQL Editor) : rien.
--   · public.annuler_geste(uuid) remet ces lignes comme avant, en une seule transaction :
--       - refuse si le geste touche un registre numéroté ou officiel (liste plus bas), fige un tour de table ou traite un
--         compte rendu de réunion;
--       - refuse si une des lignes a été modifiée depuis (rien n'est écrasé);
--       - pendant la remise en état, les déclencheurs « utilisateur » des tables concernées sont suspendus (sinon ils
--         rejoueraient leurs effets : date de statut, occurrence suivante d'une tâche récurrente, mise en service…).
--         Les clés étrangères restent vérifiées.
--   · public.journal_purger() efface les lignes de plus de 2 jours (appelée par l'interface au démarrage).
--
-- Nouvelle table créée plus tard : exécuter « select prive.journal_installer(); » pour lui poser le déclencheur.

create schema if not exists prive;

create table if not exists prive.journal (
  id bigserial primary key,
  geste uuid not null,
  tbl text not null,
  op text not null check (op in ('INSERT', 'UPDATE', 'DELETE')),
  ancien jsonb,
  nouveau jsonb,
  le timestamptz not null default now(),
  annule_le timestamptz
);
create index if not exists journal_geste_idx on prive.journal (geste, id);
create index if not exists journal_le_idx on prive.journal (le);
comment on table prive.journal is 'Lot 43 : état avant / après de chaque ligne écrite par un geste de l''interface (Ctrl+Z). Gardé 2 jours.';
revoke all on prive.journal from anon, authenticated;

-- Déclencheur générique : une ligne de journal par ligne écrite, seulement si la requête porte un geste.
create or replace function prive.journaliser() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare h json; g text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  g := h ->> 'x-orbite-geste';
  if g is null or g !~ '^[0-9a-fA-F-]{36}$' then return null; end if;
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then return null; end if;
  insert into prive.journal (geste, tbl, op, ancien, nouveau)
  values (g::uuid, tg_table_name, tg_op,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;

-- Pose le déclencheur sur toutes les tables du schéma public (réexécutable).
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
  return n;
end $$;
select prive.journal_installer();

-- Colonnes de la clé primaire d'une table du schéma public.
create or replace function prive.cle_primaire(t text) returns text[]
language sql stable set search_path to 'public' as $$
  select array_agg(a.attname::text order by k.ord)
  from pg_index i
  join pg_class c on c.oid = i.indrelid join pg_namespace s on s.oid = c.relnamespace
  cross join lateral unnest(i.indkey) with ordinality as k(attnum, ord)
  join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
  where s.nspname = 'public' and c.relname = t and i.indisprimary
$$;

-- Colonnes modifiables (ni générées, ni supprimées) d'une table, pour les remises en état.
create or replace function prive.colonnes(t text) returns text[]
language sql stable set search_path to 'public' as $$
  select array_agg(a.attname::text order by a.attnum)
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relname = t and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
    and a.attidentity <> 'a'
$$;

create or replace function public.annuler_geste(p_geste uuid) returns json
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare
  -- Registres numérotés ou officiels : un geste qui les touche ne s'annule pas (numérotation sans trou, traçabilité).
  bloques constant text[] := array['decisions', 'decisions_liens', 'sceaux_apposes', 'rapports', 'registre_objets', 'registre_compteurs',
    'registre_verifications', 'registre_proprietaires_historique', 'decorations_attributions', 'decorations_compteurs',
    'insignes_fonction', 'insignes_compteurs', 'personnes_grades_historique', 'push_abonnements', 'reglages'];
  noms constant json := '{"decisions":"registre des décisions","decisions_liens":"registre des décisions","sceaux_apposes":"registre des sceaux","rapports":"rapports","registre_objets":"Registre","registre_compteurs":"Registre","registre_verifications":"vérifications du Registre","registre_proprietaires_historique":"propriétaires du Registre","decorations_attributions":"décorations","decorations_compteurs":"décorations","insignes_fonction":"insignes","insignes_compteurs":"insignes","personnes_grades_historique":"grades","push_abonnements":"notifications","reglages":"réglages"}';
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
$$;
revoke all on function public.journal_purger() from public, anon;
grant execute on function public.journal_purger() to authenticated;

-- Vérification après exécution :
--   select count(*) from pg_trigger where tgname = 'zz_journal';   -- une par table du schéma public
--   select * from prive.journal order by id desc limit 20;          -- après une action dans ORBITE : les lignes du geste
