-- ORBITE · Lot 45 · Achats : magasins et départements ordonnés
-- Fichier RECONSTITUÉ au lot 47 à partir de la base en service (l'original n'avait jamais été poussé). Déjà exécuté en
-- production : rien à refaire. Sert de trace et à remonter une base. Réexécutable.
create table if not exists public.achats_magasins (
  id uuid primary key default gen_random_uuid(),
  nom text not null constraint achats_magasins_nom check (btrim(nom) <> ''),
  ordre integer not null default 0,
  archive boolean not null default false,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
create unique index if not exists achats_magasins_nom_u on public.achats_magasins (lower(btrim(nom)));
create table if not exists public.achats_departements (
  id uuid primary key default gen_random_uuid(),
  magasin_id uuid not null references public.achats_magasins(id) on delete cascade,
  nom text not null constraint achats_departements_nom check (btrim(nom) <> ''),
  ordre integer not null default 0,
  archive boolean not null default false,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
create unique index if not exists achats_departements_nom_u on public.achats_departements (magasin_id, lower(btrim(nom)));
create index if not exists achats_departements_magasin_idx on public.achats_departements (magasin_id, ordre);
alter table public.achats add column if not exists magasin_id uuid references public.achats_magasins(id) on delete restrict;
alter table public.achats add column if not exists departement_id uuid references public.achats_departements(id) on delete restrict;
create index if not exists achats_magasin_idx on public.achats (magasin_id);
create index if not exists achats_departement_idx on public.achats (departement_id);

-- Garde le texte (magasin, departement) et les liens d'accord; un nom inconnu est créé à la fin de l'ordre.
create or replace function prive.achats_lieux() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $function$
declare
  t text;
  m_id uuid; m_nom text;
  d_id uuid; d_nom text; d_mag uuid;
begin
  /* ---- Magasin ---- */
  if new.magasin_id is not null then
    select nom into m_nom from public.achats_magasins where id = new.magasin_id;
    new.magasin := m_nom;
  else
    t := nullif(btrim(coalesce(new.magasin, '')), '');
    if t is not null and tg_op = 'UPDATE' and old.magasin_id is not null and new.magasin is not distinct from old.magasin then
      new.magasin := null; -- magasin retiré de la fiche
    elsif t is not null then
      select id, nom into m_id, m_nom from public.achats_magasins
        where lower(btrim(nom)) = lower(t) order by archive, ordre limit 1;
      if m_id is null then
        insert into public.achats_magasins (nom, ordre)
          values (t, coalesce((select max(ordre) from public.achats_magasins), 0) + 1)
          returning id, nom into m_id, m_nom;
      end if;
      new.magasin_id := m_id; new.magasin := m_nom;
    else
      new.magasin := null;
    end if;
  end if;

  /* ---- Département ---- */
  if new.departement_id is not null then
    select magasin_id, nom into d_mag, d_nom from public.achats_departements where id = new.departement_id;
    if new.magasin_id is null then
      new.magasin_id := d_mag;
      select nom into new.magasin from public.achats_magasins where id = d_mag;
    elsif d_mag is distinct from new.magasin_id then
      if tg_op = 'UPDATE' and new.departement_id = old.departement_id then
        new.departement_id := null; new.departement := null; -- magasin changé : le département de l’ancien magasin est retiré
        return new;
      end if;
      raise exception 'Ce département n’appartient pas au magasin choisi.';
    end if;
    new.departement := d_nom;
  else
    t := nullif(btrim(coalesce(new.departement, '')), '');
    if t is not null and tg_op = 'UPDATE' and old.departement_id is not null and new.departement is not distinct from old.departement then
      new.departement := null; -- département retiré de la fiche
    elsif t is not null and new.magasin_id is not null then
      select id, nom into d_id, d_nom from public.achats_departements
        where magasin_id = new.magasin_id and lower(btrim(nom)) = lower(t) order by archive, ordre limit 1;
      if d_id is null then
        insert into public.achats_departements (magasin_id, nom, ordre)
          values (new.magasin_id, t, coalesce((select max(ordre) from public.achats_departements where magasin_id = new.magasin_id), 0) + 1)
          returning id, nom into d_id, d_nom;
      end if;
      new.departement_id := d_id; new.departement := d_nom;
    elsif t is null then
      new.departement := null;
    end if;
    -- t non vide sans magasin : texte libre gardé tel quel.
  end if;
  return new;
end $function$;

create or replace function prive.achats_magasin_renomme() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $function$
begin
  if new.nom is distinct from old.nom then
    update public.achats set magasin = new.nom where magasin_id = new.id;
  end if;
  return new;
end $function$;
create or replace function prive.achats_departement_renomme() returns trigger
language plpgsql security definer set search_path to 'public', 'prive' as $function$
begin
  if new.nom is distinct from old.nom then
    update public.achats set departement = new.nom where departement_id = new.id;
  end if;
  return new;
end $function$;

drop trigger if exists achats_lieux on public.achats;
create trigger achats_lieux before insert or update on public.achats for each row execute function prive.achats_lieux();
drop trigger if exists achats_magasins_renomme on public.achats_magasins;
create trigger achats_magasins_renomme after update of nom on public.achats_magasins for each row execute function prive.achats_magasin_renomme();
drop trigger if exists achats_departements_renomme on public.achats_departements;
create trigger achats_departements_renomme after update of nom on public.achats_departements for each row execute function prive.achats_departement_renomme();
drop trigger if exists achats_magasins_maj_le on public.achats_magasins;
create trigger achats_magasins_maj_le before update on public.achats_magasins for each row execute function prive.gp_maj_le();
drop trigger if exists achats_departements_maj_le on public.achats_departements;
create trigger achats_departements_maj_le before update on public.achats_departements for each row execute function prive.gp_maj_le();

alter table public.achats_magasins enable row level security;
alter table public.achats_departements enable row level security;
drop policy if exists "proprio tout" on public.achats_magasins;
create policy "proprio tout" on public.achats_magasins for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
drop policy if exists "proprio tout" on public.achats_departements;
create policy "proprio tout" on public.achats_departements for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());

-- Achats existants : le déclencheur crée les magasins et départements à partir du texte.
update public.achats set magasin = magasin where magasin_id is null and nullif(btrim(coalesce(magasin, '')), '') is not null;
select prive.journal_installer();
