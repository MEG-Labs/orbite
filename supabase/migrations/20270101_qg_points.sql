-- ORBITE · Lot 53 · QG du Centre : points électriques (prises, lumières, contrôles, chauffage…), tournées et étiquettes
-- À exécuter une fois dans Supabase › SQL Editor, APRÈS 20261231_qg_entretien.sql et AVANT de pousser le code. Réexécutable.
-- N'efface rien. Seule donnée existante touchée : le nouveau code des panneaux (PP, PS, P3), rempli s'il est vide.
-- ⚠ Dépôt PUBLIC : aucune donnée de la maison ici.
--
--   qg_panneaux.code      code court du panneau, imprimé sur les étiquettes (PP-14).
--   qg_points             un point : local, type, numéro dans le local, position sur le plan. Son nom : 015-P03.
--                         Le numéro est attribué par la base, définitif et jamais réutilisé. Retirer = actif false.
--   qg_points_circuits    circuit(s) du point. Deux au maximum (prise séparée : 1 = haut, 2 = bas).
--   qg_points_commandes   ce qu'un interrupteur ou un thermostat commande.
--   qg_tournees           journal des tournées (disjoncteur coupé, points trouvés morts, liens changés).

alter table public.qg_panneaux add column if not exists code text;
alter table public.qg_panneaux drop constraint if exists qg_panneaux_code;
alter table public.qg_panneaux add constraint qg_panneaux_code check (code is null or code ~ '^[A-Z0-9]{1,4}$');
create unique index if not exists qg_panneaux_code_u on public.qg_panneaux (code) where actif and code is not null;
comment on column public.qg_panneaux.code is 'Code court (1 à 4 majuscules ou chiffres), imprimé sur les étiquettes.';
do $$
declare r record; v text;
begin
  for r in select id, nom from public.qg_panneaux where actif and code is null order by ordre, cree_le loop
    v := case when r.nom ilike '%principal%' then 'PP' when r.nom ilike '%secondaire%' then 'PS' else 'P' || substring(r.nom from '[0-9]') end;
    if v is not null and not exists (select 1 from public.qg_panneaux where actif and code = v) then update public.qg_panneaux set code = v where id = r.id; end if;
  end loop;
end $$;

create table if not exists public.qg_points (
  id uuid primary key default gen_random_uuid(),
  local_id uuid not null references public.qg_locaux(id) on delete restrict,
  type text not null constraint qg_points_type check (type in ('P', 'L', 'I', 'C', 'T', 'E', 'D', 'R', 'V')),
  numero integer not null default 0,
  x numeric not null, y numeric not null,
  description text,
  etiquette text,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint qg_points_numero_u unique (local_id, type, numero)
);
comment on column public.qg_points.type is 'P prise, L luminaire, I interrupteur, C chauffage, T thermostat, E appareil branché en direct, D détecteur de fumée, R prise réseau, V caméra.';
comment on column public.qg_points.x is 'Position sur le plan, en pieds, dans le repère SVG du plan (y vers le bas).';
comment on column public.qg_points.etiquette is 'Texte de la dernière étiquette imprimée. Différent du texte actuel = à réimprimer.';

create table if not exists public.qg_points_circuits (
  point_id uuid not null references public.qg_points(id) on delete cascade,
  circuit_id uuid not null references public.qg_circuits(id) on delete cascade,
  rang smallint not null default 1 constraint qg_points_circuits_rang check (rang in (1, 2)),
  cree_le timestamptz not null default now(),
  primary key (point_id, circuit_id),
  constraint qg_points_circuits_rang_u unique (point_id, rang) deferrable initially immediate
);
create index if not exists qg_points_circuits_circuit_idx on public.qg_points_circuits (circuit_id);

create table if not exists public.qg_points_commandes (
  controle_id uuid not null references public.qg_points(id) on delete cascade,
  cible_id uuid not null references public.qg_points(id) on delete cascade,
  cree_le timestamptz not null default now(),
  primary key (controle_id, cible_id),
  constraint qg_points_commandes_pas_soi check (controle_id <> cible_id)
);
create index if not exists qg_points_commandes_cible_idx on public.qg_points_commandes (cible_id);

create table if not exists public.qg_tournees (
  id uuid primary key default gen_random_uuid(),
  circuit_id uuid not null references public.qg_circuits(id) on delete cascade,
  morts uuid[] not null default '{}',
  ajoutes uuid[] not null default '{}',
  retires uuid[] not null default '{}',
  cree_le timestamptz not null default now()
);
create index if not exists qg_tournees_circuit_idx on public.qg_tournees (circuit_id, cree_le desc);

/* ---------- Règles ---------- */
create or replace function prive.qg_point_regles() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
begin
  new.description := nullif(btrim(coalesce(new.description, '')), '');
  if tg_op = 'INSERT' then
    perform 1 from qg_locaux where id = new.local_id for update; -- deux ajouts simultanés : l'un attend l'autre
    select coalesce(max(numero), 0) + 1 into new.numero from qg_points where local_id = new.local_id and type = new.type;
  elsif (new.local_id, new.type, new.numero) is distinct from (old.local_id, old.type, old.numero) then
    raise exception 'Le local, le type et le numéro d''un point ne changent pas : retire-le et crée-en un autre.';
  end if;
  return new;
end $$;
drop trigger if exists qg_points_regles on public.qg_points;
create trigger qg_points_regles before insert or update on public.qg_points for each row execute function prive.qg_point_regles();
revoke all on function prive.qg_point_regles() from public, anon, authenticated;

/* ---------- Opérations tout ou rien ---------- */
-- p = { "id", "description", "circuits": [haut ou unique, bas?], "commandes": [uuid…] }
create or replace function public.qg_point_enregistrer(p jsonb) returns uuid
language plpgsql security invoker set search_path to 'public' as $$
declare i uuid := (p ->> 'id')::uuid; k uuid[]; m uuid[];
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  update qg_points set description = p ->> 'description' where id = i;
  if not found then raise exception 'Point introuvable.'; end if;
  select coalesce(array_agg(x::uuid order by n), '{}') into k from jsonb_array_elements_text(coalesce(p -> 'circuits', '[]'::jsonb)) with ordinality t(x, n);
  if cardinality(k) > 2 then raise exception 'Deux circuits au maximum par point.'; end if;
  if (select array_agg(circuit_id order by rang) from qg_points_circuits where point_id = i) is distinct from nullif(k, '{}') then
    delete from qg_points_circuits where point_id = i;
    insert into qg_points_circuits (point_id, circuit_id, rang) select i, x, n from unnest(k) with ordinality t(x, n);
  end if;
  select coalesce(array_agg(x::uuid), '{}') into m from jsonb_array_elements_text(coalesce(p -> 'commandes', '[]'::jsonb)) x;
  delete from qg_points_commandes where controle_id = i and cible_id <> all (m);
  insert into qg_points_commandes (controle_id, cible_id) select i, x from unnest(m) x on conflict do nothing;
  return i;
end $$;

-- Terminer une tournée. p = { "circuit_id", "description", "morts": [uuid…], "moities": [uuid…] }
--   mort et pas encore relié → relié (remplace l'ancien circuit, ou s'y ajoute si le point est dans « moities » : prise séparée);
--   relié mais encore sous tension → délié. Le circuit devient « Vérifié », les locaux des points morts lui sont ajoutés.
create or replace function public.qg_tournee_terminer(p jsonb) returns uuid
language plpgsql security invoker set search_path to 'public' as $$
declare c uuid := (p ->> 'circuit_id')::uuid; morts_ uuid[]; moities_ uuid[]; plus uuid[]; moins uuid[]; t uuid; q uuid;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  if not exists (select 1 from qg_circuits k join qg_disjoncteurs d on d.id = k.disjoncteur_id and d.actif where k.id = c) then raise exception 'Circuit introuvable ou retiré.'; end if;
  select coalesce(array_agg(distinct x.id), '{}') into morts_ from jsonb_array_elements_text(coalesce(p -> 'morts', '[]'::jsonb)) j join qg_points x on x.id = j::uuid and x.actif;
  select coalesce(array_agg(j::uuid), '{}') into moities_ from jsonb_array_elements_text(coalesce(p -> 'moities', '[]'::jsonb)) j;
  select coalesce(array_agg(x), '{}') into plus from unnest(morts_) x where not exists (select 1 from qg_points_circuits y where y.point_id = x and y.circuit_id = c);
  select coalesce(array_agg(y.point_id), '{}') into moins from qg_points_circuits y join qg_points x on x.id = y.point_id and x.actif where y.circuit_id = c and y.point_id <> all (morts_);
  delete from qg_points_circuits where circuit_id = c and point_id = any (moins);
  -- Il ne reste que la moitié du bas : elle devient le circuit du point.
  update qg_points_circuits y set rang = 1 where y.point_id = any (moins) and y.rang = 2;
  foreach q in array plus loop
    if q = any (moities_) and (select count(*) from qg_points_circuits where point_id = q) = 1 then
      insert into qg_points_circuits (point_id, circuit_id, rang) select q, c, 3 - rang from qg_points_circuits where point_id = q;
    else
      delete from qg_points_circuits where point_id = q;
      insert into qg_points_circuits (point_id, circuit_id, rang) values (q, c, 1);
    end if;
  end loop;
  insert into qg_circuits_locaux (circuit_id, local_id) select distinct c, local_id from qg_points where id = any (morts_) on conflict do nothing;
  update qg_circuits set description = coalesce(nullif(btrim(p ->> 'description'), ''), description), statut_verification = 'verifie', verifie_le = now(),
    methode_verification = 'Tournée : disjoncteur coupé, ' || cardinality(morts_) || case when cardinality(morts_) > 1 then ' points morts' else ' point mort' end where id = c;
  insert into qg_tournees (circuit_id, morts, ajoutes, retires) values (c, morts_, plus, moins) returning id into t;
  return t;
end $$;

-- Marquer des étiquettes comme imprimées. p = [{ "id", "texte" }…]
create or replace function public.qg_etiquettes_imprimees(p jsonb) returns integer
language plpgsql security invoker set search_path to 'public' as $$
declare n integer;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  update qg_points x set etiquette = j ->> 'texte' from jsonb_array_elements(p) j where x.id = (j ->> 'id')::uuid and x.etiquette is distinct from j ->> 'texte';
  get diagnostics n = row_count; return n;
end $$;

-- Lier deux disjoncteurs en double (lot 51) : les points du voisin suivent maintenant le circuit gardé.
create or replace function prive.qg_points_suivre() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare garde uuid; perdu uuid;
begin
  if old.position_fin is null and new.position_fin is not null then
    select k.id into garde from qg_circuits k where k.disjoncteur_id = new.id and k.cote = 'A';
    select k.id into perdu from qg_disjoncteurs d join qg_circuits k on k.disjoncteur_id = d.id and k.cote = 'A'
      where d.panneau_id = new.panneau_id and d.position_debut = new.position_fin and not d.actif and d.maj_le = now() order by d.cree_le desc limit 1;
    if garde is not null and perdu is not null then
      delete from qg_points_circuits x where x.circuit_id = perdu and exists (select 1 from qg_points_circuits y where y.point_id = x.point_id and y.circuit_id = garde);
      update qg_points_circuits set circuit_id = garde where circuit_id = perdu;
      update qg_points_circuits y set rang = 1 where y.circuit_id = garde and y.rang = 2 and not exists (select 1 from qg_points_circuits z where z.point_id = y.point_id and z.rang = 1);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists qg_disjoncteurs_points on public.qg_disjoncteurs;
create trigger qg_disjoncteurs_points after update of position_fin on public.qg_disjoncteurs for each row execute function prive.qg_points_suivre();
revoke all on function prive.qg_points_suivre() from public, anon, authenticated;

/* ---------- Droits et suivi ---------- */
do $$
declare t text;
begin
  foreach t in array array['qg_points', 'qg_points_circuits', 'qg_points_commandes', 'qg_tournees'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "proprio tout" on public.%I', t);
    execute format('create policy "proprio tout" on public.%I for all to authenticated using ((select prive.est_proprietaire())) with check ((select prive.est_proprietaire()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  drop trigger if exists qg_points_maj_le on public.qg_points;
  create trigger qg_points_maj_le before update on public.qg_points for each row execute function prive.gp_maj_le();
  foreach t in array array['qg_point_enregistrer(jsonb)', 'qg_tournee_terminer(jsonb)', 'qg_etiquettes_imprimees(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', t);
    execute format('grant execute on function public.%s to authenticated', t);
  end loop;
end $$;
select prive.journal_installer();
notify pgrst, 'reload schema';

-- Vérification : 4 tables, et le code de chaque panneau.
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname in ('qg_points', 'qg_points_circuits', 'qg_points_commandes', 'qg_tournees')) as tables_lot53,
  (select string_agg(coalesce(code, 'SANS CODE') || ' = ' || nom, ', ' order by ordre) from public.qg_panneaux where actif) as panneaux;
