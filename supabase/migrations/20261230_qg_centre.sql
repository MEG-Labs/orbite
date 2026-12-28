-- ORBITE · Lot 51 · QG du Centre : plans et locaux, panneaux de disjoncteurs, fiches d'urgence, photos
-- À exécuter une fois dans Supabase › SQL Editor, AVANT de pousser le code. Réexécutable. Ne modifie aucune donnée existante.
-- Sans elle, l'interface marche comme avant : le module QG du Centre affiche seulement la marche à suivre.
--
-- ⚠ Dépôt PUBLIC : aucun plan, nom de local ni circuit ici. Ils sont chargés par un script gardé hors du dépôt
--    (*HORS_DEPOT*.sql), à exécuter après celui-ci.
--
--   registre_familles     famille LOC (Locaux). Un local EST un objet du Registre : son numéro et son nom viennent de là.
--   qg_etages             un plan : cadre et tracé (murs, portes, fenêtres, mobilier), en JSON. Unité : le pied.
--   qg_locaux             ce que le Registre ne porte pas : définition, contour sur le plan, surface, occupant.
--   qg_panneaux           un panneau électrique (ampérage principal, nombre de positions).
--   qg_disjoncteurs       un disjoncteur physique : une position, ou deux de même parité pour un double.
--   qg_circuits           un circuit par disjoncteur (côté A), deux pour un tandem (A et B) : libellé, ampérage, ON/OFF, vérification.
--   qg_circuits_locaux    quels locaux un circuit alimente.
--   qg_historique         changements d'un circuit ou d'un disjoncteur, écrits par la base.
--   qg_urgences           fiches d'urgence (étapes, une par ligne).
--   qg_fichiers           photos et documents d'un local, d'un panneau ou d'une fiche d'urgence (seau privé « qg »).
-- On retire (actif = false), on ne supprime pas.

/* ---------- 1. Famille du Registre ---------- */
insert into public.registre_familles (nom, prefixe, description)
  select 'Locaux', 'LOC', 'Pièces et espaces de la maison (module QG du Centre).'
  where not exists (select 1 from public.registre_familles where prefixe = 'LOC' or nom = 'Locaux');

/* ---------- 2. Tables ---------- */
create table if not exists public.qg_etages (
  id uuid primary key default gen_random_uuid(),
  nom text not null constraint qg_etages_nom_u unique constraint qg_etages_nom check (btrim(nom) <> ''),
  cadre text not null default '0 0 40 30' constraint qg_etages_cadre check (cadre ~ '^-?[0-9.]+( -?[0-9.]+){3}$'),
  taille_texte numeric not null default 1.5 constraint qg_etages_texte check (taille_texte > 0),
  trace jsonb not null default '{}'::jsonb,
  ordre integer not null default 0,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
comment on column public.qg_etages.cadre is 'viewBox SVG : « x y largeur hauteur », en pieds.';
comment on column public.qg_etages.trace is 'Chemins SVG : b (bâtiment), o (mobilier), p (portes), f (fenêtres), m (murs).';

create table if not exists public.qg_locaux (
  id uuid primary key default gen_random_uuid(),
  objet_id uuid not null constraint qg_locaux_objet_u unique references public.registre_objets(id) on delete restrict,
  etage_id uuid not null references public.qg_etages(id) on delete restrict,
  definition text,
  points jsonb constraint qg_locaux_points check (points is null or (jsonb_typeof(points) = 'array' and jsonb_array_length(points) >= 3)),
  etiquette_x numeric, etiquette_y numeric,
  surface_pi2 numeric constraint qg_locaux_surface check (surface_pi2 is null or surface_pi2 > 0),
  largeur_pi numeric constraint qg_locaux_largeur check (largeur_pi is null or largeur_pi > 0),
  profondeur_pi numeric constraint qg_locaux_profondeur check (profondeur_pi is null or profondeur_pi > 0),
  occupant_id uuid references public.personnes(id) on delete set null,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
comment on column public.qg_locaux.points is 'Contour sur le plan : [[x, y], …] en pieds. Vide = local sans tracé (liste seulement).';
create index if not exists qg_locaux_etage_idx on public.qg_locaux (etage_id);
create index if not exists qg_locaux_occupant_idx on public.qg_locaux (occupant_id) where occupant_id is not null;

create table if not exists public.qg_panneaux (
  id uuid primary key default gen_random_uuid(),
  nom text not null constraint qg_panneaux_nom check (btrim(nom) <> ''),
  amperage_principal integer constraint qg_panneaux_amperage check (amperage_principal is null or amperage_principal between 1 and 1000),
  nb_positions integer not null constraint qg_panneaux_positions check (nb_positions between 1 and 84),
  marque_modele text,
  local_id uuid references public.qg_locaux(id) on delete set null,
  notes text,
  ordre integer not null default 0,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
create unique index if not exists qg_panneaux_nom_u on public.qg_panneaux (lower(nom)) where actif;
create index if not exists qg_panneaux_local_idx on public.qg_panneaux (local_id) where local_id is not null;

create table if not exists public.qg_disjoncteurs (
  id uuid primary key default gen_random_uuid(),
  panneau_id uuid not null references public.qg_panneaux(id) on delete restrict,
  position_debut integer not null,
  position_fin integer,
  calibre_fil text,
  note text,
  interverrouille_avec uuid references public.qg_disjoncteurs(id) on delete set null,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint qg_disjoncteurs_debut check (position_debut >= 1),
  constraint qg_disjoncteurs_double check (position_fin is null or position_fin = position_debut + 2),
  constraint qg_disjoncteurs_pas_soi check (interverrouille_avec is null or interverrouille_avec <> id)
);
comment on column public.qg_disjoncteurs.position_fin is 'Disjoncteur double seulement : deuxième position, même parité (début + 2).';
comment on column public.qg_disjoncteurs.interverrouille_avec is 'Interverrouillage mécanique : ce disjoncteur et l''autre ne peuvent pas être ON ensemble. ORBITE avertit, ne bascule rien seul.';
create index if not exists qg_disjoncteurs_panneau_idx on public.qg_disjoncteurs (panneau_id) where actif;

create table if not exists public.qg_circuits (
  id uuid primary key default gen_random_uuid(),
  disjoncteur_id uuid not null references public.qg_disjoncteurs(id) on delete restrict,
  cote text not null default 'A' constraint qg_circuits_cote check (cote in ('A', 'B')),
  description text,
  amperage integer constraint qg_circuits_amperage check (amperage is null or amperage between 1 and 1000),
  etat text not null default 'ON' constraint qg_circuits_etat check (etat in ('ON', 'OFF')),
  raison_off text,
  statut_verification text not null default 'non_verifie' constraint qg_circuits_verif check (statut_verification in ('non_verifie', 'a_confirmer', 'verifie')),
  verifie_le timestamptz,
  methode_verification text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint qg_circuits_cote_u unique (disjoncteur_id, cote)
);

create table if not exists public.qg_circuits_locaux (
  circuit_id uuid not null references public.qg_circuits(id) on delete cascade,
  local_id uuid not null references public.qg_locaux(id) on delete cascade,
  cree_le timestamptz not null default now(),
  primary key (circuit_id, local_id)
);
create index if not exists qg_circuits_locaux_local_idx on public.qg_circuits_locaux (local_id);

create table if not exists public.qg_historique (
  id uuid primary key default gen_random_uuid(),
  disjoncteur_id uuid not null references public.qg_disjoncteurs(id) on delete cascade,
  cote text,
  champ text not null,
  ancienne_valeur text,
  nouvelle_valeur text,
  cree_le timestamptz not null default clock_timestamp()
);
create index if not exists qg_historique_disj_idx on public.qg_historique (disjoncteur_id, cree_le desc);

create table if not exists public.qg_urgences (
  id uuid primary key default gen_random_uuid(),
  titre text not null constraint qg_urgences_titre check (btrim(titre) <> ''),
  etapes text not null default '',
  local_id uuid references public.qg_locaux(id) on delete set null,
  personne_id uuid references public.personnes(id) on delete set null,
  ordre integer not null default 0,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
comment on column public.qg_urgences.etapes is 'Une étape par ligne. Une ligne qui contient « à compléter » est signalée.';
create index if not exists qg_urgences_local_idx on public.qg_urgences (local_id) where local_id is not null;
create index if not exists qg_urgences_personne_idx on public.qg_urgences (personne_id) where personne_id is not null;

create table if not exists public.qg_fichiers (
  id uuid primary key default gen_random_uuid(),
  chemin text not null constraint qg_fichiers_chemin_u unique,
  nom text not null,
  type_mime text,
  local_id uuid references public.qg_locaux(id) on delete restrict,
  panneau_id uuid references public.qg_panneaux(id) on delete restrict,
  urgence_id uuid references public.qg_urgences(id) on delete restrict,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  constraint qg_fichiers_une_cible check (num_nonnulls(local_id, panneau_id, urgence_id) = 1)
);
create index if not exists qg_fichiers_local_idx on public.qg_fichiers (local_id) where local_id is not null;
create index if not exists qg_fichiers_panneau_idx on public.qg_fichiers (panneau_id) where panneau_id is not null;
create index if not exists qg_fichiers_urgence_idx on public.qg_fichiers (urgence_id) where urgence_id is not null;

/* ---------- 3. Règles ---------- */
-- Une position n'a qu'un disjoncteur en service, dans les limites du panneau. Le verrou sur le panneau fait attendre deux
-- écritures simultanées.
create or replace function prive.qg_disjoncteur_regles() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare nb integer; n integer;
begin
  new.calibre_fil := nullif(btrim(coalesce(new.calibre_fil, '')), '');
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  if not new.actif then return new; end if;
  select nb_positions into nb from qg_panneaux where id = new.panneau_id for update;
  if coalesce(new.position_fin, new.position_debut) > nb then
    raise exception 'La position % dépasse ce panneau (% positions).', coalesce(new.position_fin, new.position_debut), nb;
  end if;
  select d.position_debut into n from qg_disjoncteurs d
    where d.panneau_id = new.panneau_id and d.actif and d.id <> new.id
      and array[d.position_debut, coalesce(d.position_fin, d.position_debut)] && array[new.position_debut, coalesce(new.position_fin, new.position_debut)] limit 1;
  if found then raise exception 'Position déjà occupée par le disjoncteur %.', n; end if;
  if new.position_fin is not null and exists (select 1 from qg_circuits c where c.disjoncteur_id = new.id and c.cote = 'B') then
    raise exception 'Un tandem (côtés A et B) ne peut pas devenir un disjoncteur double.';
  end if;
  return new;
end $$;
drop trigger if exists qg_disjoncteurs_regles on public.qg_disjoncteurs;
create trigger qg_disjoncteurs_regles before insert or update on public.qg_disjoncteurs for each row execute function prive.qg_disjoncteur_regles();

create or replace function prive.qg_circuit_regles() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
begin
  new.description := nullif(btrim(coalesce(new.description, '')), '');
  new.raison_off := case when new.etat = 'OFF' then nullif(btrim(coalesce(new.raison_off, '')), '') end; -- de retour à ON : raison effacée
  new.methode_verification := nullif(btrim(coalesce(new.methode_verification, '')), '');
  if new.statut_verification <> 'verifie' then new.verifie_le := null;
  elsif new.verifie_le is null or (tg_op = 'UPDATE' and old.statut_verification <> 'verifie') then new.verifie_le := now(); end if;
  if new.cote = 'B' and exists (select 1 from qg_disjoncteurs d where d.id = new.disjoncteur_id and d.position_fin is not null) then
    raise exception 'Un disjoncteur double n’a pas de côté B.';
  end if;
  return new;
end $$;
drop trigger if exists qg_circuits_regles on public.qg_circuits;
create trigger qg_circuits_regles before insert or update on public.qg_circuits for each row execute function prive.qg_circuit_regles();

create or replace function prive.qg_panneau_regles() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare n integer;
begin
  if new.nb_positions < old.nb_positions then
    select max(coalesce(position_fin, position_debut)) into n from qg_disjoncteurs where panneau_id = new.id and actif;
    if n > new.nb_positions then raise exception 'La position % est occupée : le panneau ne peut pas passer à % positions.', n, new.nb_positions; end if;
  end if;
  return new;
end $$;
drop trigger if exists qg_panneaux_regles on public.qg_panneaux;
create trigger qg_panneaux_regles before update on public.qg_panneaux for each row execute function prive.qg_panneau_regles();

-- Historique : un changement = une ligne.
create or replace function prive.qg_historiser() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $$
declare a jsonb := to_jsonb(old); n jsonb := to_jsonb(new); k text; champs text[];
begin
  champs := case tg_table_name when 'qg_circuits' then array['description', 'amperage', 'etat', 'raison_off', 'statut_verification', 'methode_verification']
                               else array['position_fin', 'calibre_fil', 'note', 'actif'] end;
  foreach k in array champs loop
    if a -> k is distinct from n -> k then
      insert into qg_historique (disjoncteur_id, cote, champ, ancienne_valeur, nouvelle_valeur)
        values (case tg_table_name when 'qg_circuits' then (n ->> 'disjoncteur_id')::uuid else (n ->> 'id')::uuid end, n ->> 'cote', k, a ->> k, n ->> k);
    end if;
  end loop;
  return null;
end $$;
drop trigger if exists qg_circuits_historique on public.qg_circuits;
create trigger qg_circuits_historique after update on public.qg_circuits for each row execute function prive.qg_historiser();
drop trigger if exists qg_disjoncteurs_historique on public.qg_disjoncteurs;
create trigger qg_disjoncteurs_historique after update on public.qg_disjoncteurs for each row execute function prive.qg_historiser();
revoke all on function prive.qg_disjoncteur_regles(), prive.qg_circuit_regles(), prive.qg_panneau_regles(), prive.qg_historiser() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['qg_etages', 'qg_locaux', 'qg_panneaux', 'qg_disjoncteurs', 'qg_circuits', 'qg_circuits_locaux', 'qg_historique', 'qg_urgences', 'qg_fichiers'] loop
    if t not in ('qg_circuits_locaux', 'qg_historique', 'qg_fichiers') then
      execute format('drop trigger if exists %I on public.%I', t || '_maj_le', t);
      execute format('create trigger %I before update on public.%I for each row execute function prive.gp_maj_le()', t || '_maj_le', t);
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "proprio tout" on public.%I', t);
    execute format('create policy "proprio tout" on public.%I for all to authenticated using ((select prive.est_proprietaire())) with check ((select prive.est_proprietaire()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  -- L'historique s'écrit seulement par la base.
  revoke insert, update, delete on public.qg_historique from authenticated;
end $$;

/* ---------- 4. Opérations tout ou rien ---------- */
-- Créer ou modifier un local : sa fiche du Registre et ses renseignements partent ensemble.
-- p = { "id"?, "nom", "etage_id", "definition", "occupant_id", "surface_pi2", "largeur_pi", "profondeur_pi", "points"?, "etiquette_x"?, "etiquette_y"? }
create or replace function public.qg_local_enregistrer(p jsonb) returns uuid
language plpgsql security invoker set search_path to 'public' as $$
declare l qg_locaux; o uuid; f uuid; d uuid; v_nom text := btrim(coalesce(p ->> 'nom', '')); v_div text;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  if v_nom = '' then raise exception 'Le nom du local est obligatoire.'; end if;
  if p ->> 'id' is null then
    select id into f from registre_familles where prefixe = 'LOC';
    if f is null then raise exception 'La famille LOC est absente du Registre.'; end if;
    -- Division des locaux déjà créés, sinon 999.
    v_div := coalesce((select dv.code from registre_objets r join divisions dv on dv.id = r.division_id where r.famille_id = f order by r.cree_le limit 1), '999');
    select id into d from divisions where code = v_div;
    if d is null then raise exception 'La division % est absente du Registre.', v_div; end if;
    insert into registre_objets (famille_id, division_id, numero_enregistrement, libelle) values (f, d, '', v_nom) returning id into o;
    insert into qg_locaux (objet_id, etage_id, definition, occupant_id, surface_pi2, largeur_pi, profondeur_pi, points, etiquette_x, etiquette_y)
      values (o, (p ->> 'etage_id')::uuid, nullif(btrim(p ->> 'definition'), ''), (p ->> 'occupant_id')::uuid, (p ->> 'surface_pi2')::numeric,
              (p ->> 'largeur_pi')::numeric, (p ->> 'profondeur_pi')::numeric, nullif(p -> 'points', 'null'::jsonb), (p ->> 'etiquette_x')::numeric, (p ->> 'etiquette_y')::numeric)
      returning * into l;
  else
    update qg_locaux set etage_id = (p ->> 'etage_id')::uuid, definition = nullif(btrim(p ->> 'definition'), ''), occupant_id = (p ->> 'occupant_id')::uuid,
      surface_pi2 = (p ->> 'surface_pi2')::numeric, largeur_pi = (p ->> 'largeur_pi')::numeric, profondeur_pi = (p ->> 'profondeur_pi')::numeric
      where id = (p ->> 'id')::uuid returning * into l;
    if not found then raise exception 'Local introuvable.'; end if;
    update registre_objets set libelle = v_nom where id = l.objet_id and libelle <> v_nom;
  end if;
  return l.id;
end $$;

-- Retirer un local : il quitte le plan, sa fiche du Registre est archivée. Son numéro reste pris.
create or replace function public.qg_local_retirer(p_id uuid) returns void
language plpgsql security invoker set search_path to 'public' as $$
declare o uuid;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  update qg_locaux set actif = false where id = p_id returning objet_id into o;
  if not found then raise exception 'Local introuvable.'; end if;
  update registre_objets set etat = 'archive' where id = o;
end $$;

-- Poser un disjoncteur dans une position vide.
create or replace function public.qg_poser(p_panneau uuid, p_position integer, p_tandem boolean default false) returns uuid
language plpgsql security invoker set search_path to 'public' as $$
declare i uuid;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  insert into qg_disjoncteurs (panneau_id, position_debut) values (p_panneau, p_position) returning id into i;
  insert into qg_circuits (disjoncteur_id, cote, amperage, statut_verification) values (i, 'A', 15, 'a_confirmer');
  if p_tandem then insert into qg_circuits (disjoncteur_id, cote, amperage, statut_verification) values (i, 'B', 15, 'a_confirmer'); end if;
  return i;
end $$;

-- Lier un simple au simple voisin (position + 2). Libellés, notes, calibres et raisons différents sont combinés, un OFF l'emporte,
-- le plus grand ampérage est retenu, et le circuit devient « à confirmer ». Le voisin est désactivé, jamais supprimé.
create or replace function public.qg_lier(p_id uuid) returns uuid
language plpgsql security invoker set search_path to 'public' as $$
declare a qg_disjoncteurs; b qg_disjoncteurs; ca qg_circuits; cb qg_circuits; v_off boolean; v_note text;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  select * into a from qg_disjoncteurs where id = p_id and actif for update;
  if not found or a.position_fin is not null then raise exception 'Ce disjoncteur ne peut pas être lié.'; end if;
  select * into b from qg_disjoncteurs where panneau_id = a.panneau_id and position_debut = a.position_debut + 2 and actif for update;
  if not found or b.position_fin is not null then raise exception 'La position % n’a pas de disjoncteur simple à lier.', a.position_debut + 2; end if;
  if exists (select 1 from qg_circuits where disjoncteur_id in (a.id, b.id) and cote = 'B') then raise exception 'Un tandem ne se lie pas.'; end if;
  select * into ca from qg_circuits where disjoncteur_id = a.id and cote = 'A';
  select * into cb from qg_circuits where disjoncteur_id = b.id and cote = 'A';
  v_off := 'OFF' in (ca.etat, cb.etat);
  v_note := case when b.note is not null and b.note is distinct from a.note then concat_ws(' / ', a.note, b.note) else a.note end;
  if ca.amperage is distinct from cb.amperage then
    v_note := concat_ws(' / ', v_note, format('Avant liaison : %s A à la position %s, %s A à la position %s', coalesce(ca.amperage::text, '?'), a.position_debut, coalesce(cb.amperage::text, '?'), b.position_debut));
  end if;
  update qg_disjoncteurs set actif = false where id = b.id;
  update qg_disjoncteurs set position_fin = a.position_debut + 2, note = v_note,
    calibre_fil = case when b.calibre_fil is not null and b.calibre_fil is distinct from a.calibre_fil then concat_ws(' / ', a.calibre_fil, b.calibre_fil) else a.calibre_fil end,
    interverrouille_avec = coalesce(a.interverrouille_avec, b.interverrouille_avec) where id = a.id;
  update qg_disjoncteurs set interverrouille_avec = a.id where interverrouille_avec = b.id and id <> a.id;
  update qg_circuits set
    description = case when cb.description is not null and cb.description is distinct from ca.description then concat_ws(' / ', ca.description, cb.description) else ca.description end,
    amperage = greatest(ca.amperage, cb.amperage), etat = case when v_off then 'OFF' else 'ON' end,
    raison_off = case when cb.raison_off is not null and cb.raison_off is distinct from ca.raison_off then concat_ws(' / ', ca.raison_off, cb.raison_off) else ca.raison_off end,
    statut_verification = 'a_confirmer' where id = ca.id;
  insert into qg_circuits_locaux (circuit_id, local_id) select ca.id, local_id from qg_circuits_locaux where circuit_id = cb.id on conflict do nothing;
  return a.id;
end $$;

-- Délier un double : deux simples qui gardent chacun les données partagées.
create or replace function public.qg_delier(p_id uuid) returns uuid
language plpgsql security invoker set search_path to 'public' as $$
declare a qg_disjoncteurs; ca qg_circuits; i uuid; k uuid;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  select * into a from qg_disjoncteurs where id = p_id and actif for update;
  if not found or a.position_fin is null then raise exception 'Ce disjoncteur n’est pas un double.'; end if;
  select * into ca from qg_circuits where disjoncteur_id = a.id and cote = 'A';
  update qg_disjoncteurs set position_fin = null where id = a.id;
  insert into qg_disjoncteurs (panneau_id, position_debut, calibre_fil, note) values (a.panneau_id, a.position_fin, a.calibre_fil, a.note) returning id into i;
  insert into qg_circuits (disjoncteur_id, cote, description, amperage, etat, raison_off, statut_verification, verifie_le, methode_verification)
    values (i, 'A', ca.description, ca.amperage, ca.etat, ca.raison_off, ca.statut_verification, ca.verifie_le, ca.methode_verification) returning id into k;
  insert into qg_circuits_locaux (circuit_id, local_id) select k, local_id from qg_circuits_locaux where circuit_id = ca.id;
  return i;
end $$;

-- Enregistrer la fiche d'un circuit : circuit, disjoncteur et locaux alimentés.
-- p = { "id": circuit, "description", "amperage", "statut_verification", "methode_verification", "calibre_fil", "note", "locaux": [uuid…] }
create or replace function public.qg_circuit_enregistrer(p jsonb) returns void
language plpgsql security invoker set search_path to 'public' as $$
declare c qg_circuits; v uuid[];
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  update qg_circuits set description = p ->> 'description', amperage = (p ->> 'amperage')::integer,
    statut_verification = p ->> 'statut_verification', methode_verification = p ->> 'methode_verification'
    where id = (p ->> 'id')::uuid returning * into c;
  if not found then raise exception 'Circuit introuvable.'; end if;
  update qg_disjoncteurs set calibre_fil = p ->> 'calibre_fil', note = p ->> 'note' where id = c.disjoncteur_id
    and (coalesce(calibre_fil, '') <> btrim(coalesce(p ->> 'calibre_fil', '')) or coalesce(note, '') <> btrim(coalesce(p ->> 'note', '')));
  select coalesce(array_agg(x::uuid), '{}') into v from jsonb_array_elements_text(coalesce(p -> 'locaux', '[]'::jsonb)) x;
  delete from qg_circuits_locaux where circuit_id = c.id and local_id <> all (v);
  insert into qg_circuits_locaux (circuit_id, local_id) select c.id, x from unnest(v) x on conflict do nothing;
end $$;

do $$
declare f text;
begin
  foreach f in array array['qg_local_enregistrer(jsonb)', 'qg_local_retirer(uuid)', 'qg_poser(uuid, integer, boolean)', 'qg_lier(uuid)', 'qg_delier(uuid)', 'qg_circuit_enregistrer(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

/* ---------- 5. Photos et documents : seau privé ---------- */
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('qg', 'qg', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
  on conflict (id) do nothing;
drop policy if exists "qg proprio lecture" on storage.objects;
create policy "qg proprio lecture" on storage.objects for select to authenticated using (bucket_id = 'qg' and (select prive.est_proprietaire()));
drop policy if exists "qg proprio ajout" on storage.objects;
create policy "qg proprio ajout" on storage.objects for insert to authenticated with check (bucket_id = 'qg' and (select prive.est_proprietaire()));

-- Annuler (lot 43) et lecture différentielle (lot 48) pour les nouvelles tables.
select prive.journal_installer();
notify pgrst, 'reload schema';

-- Vérification : 9 tables attendues.
select count(*) as tables_qg from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'qg\_%';
