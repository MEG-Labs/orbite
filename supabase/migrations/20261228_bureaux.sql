-- ORBITE · Lot 49 · Bureaux : plan de l'étage, qui est où, statuts et mobilier
-- À exécuter une fois dans Supabase › SQL Editor, AVANT de pousser le code. Réexécutable. Ne modifie aucune donnée existante.
-- Sans elle, l'interface marche comme avant : le module Bureaux affiche seulement la marche à suivre.
--
-- ⚠ Dépôt PUBLIC : aucun tracé de plan, nom de local ni nom de personne ici. Ils sont chargés par un script gardé hors du
--    dépôt (*HORS_DEPOT*.sql), à exécuter après celui-ci.
--
--   personnes.nature      accepte « IA ». Une IA peut porter un grade : le déclencheur existant attribue alors ses deux numéros
--                         (définitifs) et sa validité, comme pour une personne. Rien n'est attribué sans grade.
--   bureaux_etages        un plan : dimensions et tracé fixe (sols, murs, fenêtres, portes, zones d'agrandissement), en JSON.
--   bureaux_locaux        les locaux du plan. « bureau » et « poste » : une seule personne. « salle » : où va le jeton selon le statut.
--   bureaux_meubles       le mobilier, déplaçable (type du catalogue de bureaux.js, position, rotation, taille, couleur).
--   bureaux               un bureau par personne : local, plaque, couleur, lien, statut déclaré, tâche épinglée.
--   bureaux_amenager()    enregistre un aménagement complet d'un seul coup (places, meubles, place des jetons) : tout ou rien.
-- On retire (actif = false), on ne supprime pas.

/* ---------- 1. Nature « IA » ---------- */
do $$
declare r record;
begin
  -- La contrainte sur nature a pu être créée sans nom choisi : on la retrouve par son contenu.
  for r in select conname from pg_constraint where conrelid = 'public.personnes'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%Organisation%' and pg_get_constraintdef(oid) like '%nature%' loop
    execute format('alter table public.personnes drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.personnes add constraint personnes_nature_check check (nature in ('Personne', 'IA', 'Équipe', 'Organisation'));
alter table public.personnes drop constraint if exists personnes_fiche_personne_seulement;
alter table public.personnes add constraint personnes_fiche_personne_seulement check (grade is null or nature in ('Personne', 'IA'));

/* ---------- 2. Tables ---------- */
create table if not exists public.bureaux_etages (
  id uuid primary key default gen_random_uuid(),
  nom text not null constraint bureaux_etages_nom check (btrim(nom) <> ''),
  largeur numeric not null constraint bureaux_etages_largeur check (largeur > 0),
  hauteur numeric not null constraint bureaux_etages_hauteur check (hauteur > 0),
  trace jsonb not null default '{}'::jsonb,
  ordre integer not null default 0,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
create table if not exists public.bureaux_locaux (
  id uuid primary key default gen_random_uuid(),
  etage_id uuid not null references public.bureaux_etages(id) on delete restrict,
  code text not null,
  nom text not null constraint bureaux_locaux_nom check (btrim(nom) <> ''),
  genre text not null default 'bureau' constraint bureaux_locaux_genre check (genre in ('bureau', 'poste', 'salle')),
  points jsonb not null default '[]'::jsonb,
  siege_x numeric not null, siege_y numeric not null,
  etiquette_x numeric not null, etiquette_y numeric not null,
  statuts text[] not null default '{}',
  ordre integer not null default 0,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint bureaux_locaux_code_u unique (etage_id, code)
);
comment on column public.bureaux_locaux.points is 'Contour du local : [[x, y], …] dans les unités du plan.';
comment on column public.bureaux_locaux.statuts is 'Salles seulement : statuts dont les jetons se placent ici (ex. En réunion).';

create table if not exists public.bureaux_meubles (
  id uuid primary key default gen_random_uuid(),
  etage_id uuid not null references public.bureaux_etages(id) on delete restrict,
  type text not null constraint bureaux_meubles_type check (type ~ '^[a-z0-9_]{1,40}$'),
  x numeric not null, y numeric not null,
  rotation numeric not null default 0,
  miroir boolean not null default false,
  echelle numeric not null default 1 constraint bureaux_meubles_echelle check (echelle between 0.4 and 3),
  largeur numeric constraint bureaux_meubles_largeur check (largeur is null or largeur between 8 and 800),
  profondeur numeric constraint bureaux_meubles_profondeur check (profondeur is null or profondeur between 8 and 800),
  couleur text constraint bureaux_meubles_couleur check (couleur is null or couleur ~ '^#[0-9A-Fa-f]{6}$'),
  ordre integer not null default 0,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
create index if not exists bureaux_meubles_etage_idx on public.bureaux_meubles (etage_id) where actif;

create table if not exists public.bureaux (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null constraint bureaux_personne_u unique references public.personnes(id) on delete cascade,
  local_id uuid references public.bureaux_locaux(id) on delete set null,
  role text,
  couleur text not null default '#5b7fa6' constraint bureaux_couleur check (couleur ~ '^#[0-9A-Fa-f]{6}$'),
  lien text constraint bureaux_lien check (lien is null or lien ~* '^https?://[^[:space:]]+$'),
  statut text not null default 'Hors ligne' constraint bureaux_statut check (statut in ('Au travail', 'En pause', 'En réunion', 'Hors ligne', 'En congé')),
  statut_depuis timestamptz,
  tache_epinglee_id uuid references public.actions(id) on delete set null,
  ordre integer not null default 0,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
comment on column public.bureaux.statut_depuis is 'Moment où le statut a été déclaré ou confirmé. Vide = jamais déclaré.';
-- Une seule personne par local.
create unique index if not exists bureaux_local_u on public.bureaux (local_id) where local_id is not null;
create index if not exists bureaux_tache_idx on public.bureaux (tache_epinglee_id) where tache_epinglee_id is not null;

/* ---------- 3. Règles ---------- */
create or replace function prive.bureaux_regles() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare g text; a boolean;
begin
  new.role := nullif(btrim(coalesce(new.role, '')), '');
  new.lien := nullif(btrim(coalesce(new.lien, '')), '');
  if not new.actif then new.local_id := null; end if; -- un bureau retiré libère son local
  if new.local_id is not null and (tg_op = 'INSERT' or new.local_id is distinct from old.local_id) then
    select genre, actif into g, a from public.bureaux_locaux where id = new.local_id;
    if g = 'salle' then raise exception 'Une salle commune ne s’attribue pas à une personne.'; end if;
    if not a then raise exception 'Ce local a été retiré du plan.'; end if;
  end if;
  return new;
end $$;
revoke all on function prive.bureaux_regles() from public, anon, authenticated;
drop trigger if exists bureaux_regles on public.bureaux;
create trigger bureaux_regles before insert or update on public.bureaux for each row execute function prive.bureaux_regles();

do $$
declare t text;
begin
  foreach t in array array['bureaux_etages', 'bureaux_locaux', 'bureaux_meubles', 'bureaux'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_maj_le', t);
    execute format('create trigger %I before update on public.%I for each row execute function prive.gp_maj_le()', t || '_maj_le', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "proprio tout" on public.%I', t);
    execute format('create policy "proprio tout" on public.%I for all to authenticated using ((select prive.est_proprietaire())) with check ((select prive.est_proprietaire()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

/* ---------- 4. Enregistrer un aménagement (tout ou rien) ---------- */
-- p = { "places":  [{ "id": bureau, "local_id": local ou null }],
--       "meubles": [{ "id", "etage_id", "type", "x", "y", "rotation", "miroir", "echelle", "largeur", "profondeur", "couleur", "ordre", "actif" }],
--       "sieges":  [{ "id": local, "x", "y" }] }     Chaque liste est facultative et ne contient que ce qui a changé.
create or replace function public.bureaux_amenager(p jsonb) returns json
language plpgsql security invoker set search_path to 'public' as $$
declare np integer := 0; nm integer := 0; ns integer := 0;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  if jsonb_array_length(coalesce(p -> 'places', '[]'::jsonb)) > 0 then
    -- On libère d'abord, on place ensuite : un échange de locaux ne se heurte jamais à « une personne par local ».
    update bureaux b set local_id = null
      from jsonb_to_recordset(p -> 'places') x(id uuid, local_id uuid) where b.id = x.id and b.local_id is not null;
    update bureaux b set local_id = x.local_id
      from jsonb_to_recordset(p -> 'places') x(id uuid, local_id uuid) where b.id = x.id and x.local_id is not null;
    get diagnostics np = row_count;
  end if;
  if jsonb_array_length(coalesce(p -> 'meubles', '[]'::jsonb)) > 0 then
    insert into bureaux_meubles as m (id, etage_id, type, x, y, rotation, miroir, echelle, largeur, profondeur, couleur, ordre, actif)
      select x.id, x.etage_id, x.type, x.x, x.y, coalesce(x.rotation, 0), coalesce(x.miroir, false), coalesce(x.echelle, 1),
             x.largeur, x.profondeur, x.couleur, coalesce(x.ordre, 0), coalesce(x.actif, true)
      from jsonb_to_recordset(p -> 'meubles') x(id uuid, etage_id uuid, type text, x numeric, y numeric, rotation numeric, miroir boolean,
             echelle numeric, largeur numeric, profondeur numeric, couleur text, ordre integer, actif boolean)
    on conflict (id) do update set x = excluded.x, y = excluded.y, rotation = excluded.rotation, miroir = excluded.miroir, echelle = excluded.echelle,
      largeur = excluded.largeur, profondeur = excluded.profondeur, couleur = excluded.couleur, ordre = excluded.ordre, actif = excluded.actif;
    get diagnostics nm = row_count;
  end if;
  if jsonb_array_length(coalesce(p -> 'sieges', '[]'::jsonb)) > 0 then
    update bureaux_locaux l set siege_x = x.x, siege_y = x.y
      from jsonb_to_recordset(p -> 'sieges') x(id uuid, x numeric, y numeric) where l.id = x.id;
    get diagnostics ns = row_count;
  end if;
  return json_build_object('places', np, 'meubles', nm, 'sieges', ns);
end $$;
revoke all on function public.bureaux_amenager(jsonb) from public, anon;
grant execute on function public.bureaux_amenager(jsonb) to authenticated;

-- Annuler (lot 43) et lecture différentielle (lot 48) pour les nouvelles tables.
select prive.journal_installer();
notify pgrst, 'reload schema';

-- Vérification : 4 tables attendues.
select count(*) as tables_bureaux from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
  and relname in ('bureaux_etages', 'bureaux_locaux', 'bureaux_meubles', 'bureaux');
