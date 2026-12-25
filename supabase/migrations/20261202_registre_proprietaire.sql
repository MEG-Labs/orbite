-- ORBITE · Lot 17 (suite) · Propriétaire des objets du registre
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), APRÈS 20261201_registre_objets.sql et AVANT de
-- pousser le code de l'interface (sans cette migration, le champ Propriétaire n'apparaît simplement pas).
-- Sans danger à réexécuter (if not exists / drop … if exists / create or replace).
--
--   registre_objets.proprietaire_id        à qui appartient l'objet : une fiche de Parties prenantes
--                                          (personne, équipe ou compagnie — table personnes). Facultatif, toutes familles.
--   registre_objets.proprietaire_depuis    date depuis laquelle ce propriétaire possède l'objet. Remplie au jour même
--                                          quand le propriétaire change (sauf si l'interface envoie une autre date).
--   registre_proprietaires_historique      propriétaires précédents, remplie automatiquement quand le propriétaire
--                                          change (même mécanique que bacs_sable_historique). Le nom est copié au
--                                          moment du changement : il reste lisible si la fiche est supprimée.

alter table public.registre_objets
  add column if not exists proprietaire_id uuid references public.personnes(id) on delete set null,
  add column if not exists proprietaire_depuis date;
comment on column public.registre_objets.proprietaire_id is 'À qui appartient l''objet : fiche de Parties prenantes (personne, équipe ou compagnie). Facultatif.';
comment on column public.registre_objets.proprietaire_depuis is 'Depuis quand ce propriétaire possède l''objet. Mise au jour même à chaque changement de propriétaire, sauf date fournie.';
create index if not exists registre_objets_proprietaire_idx on public.registre_objets (proprietaire_id);

create table if not exists public.registre_proprietaires_historique (
  id uuid primary key default gen_random_uuid(),
  objet_id uuid not null references public.registre_objets(id) on delete cascade,
  proprietaire_id uuid references public.personnes(id) on delete set null,
  proprietaire_nom text,           -- copie du nom au moment du changement
  debut date,
  fin date not null,
  cree_le timestamptz not null default now()
);
comment on table public.registre_proprietaires_historique is 'Propriétaires précédents des objets du registre, ajoutés automatiquement à chaque changement de propriétaire.';
create index if not exists registre_proprietaires_historique_objet_idx on public.registre_proprietaires_historique (objet_id, fin desc);

-- Changement de propriétaire : l'ancien passe à l'historique, la date « depuis » repart au jour même.
create or replace function prive.registre_objet_passation() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  auj date := (now() at time zone 'America/Toronto')::date;
  -- Date du changement : la nouvelle date « depuis » si l'interface en fournit une (ex. vendu le 15), sinon aujourd'hui.
  quand date;
begin
  if tg_op = 'INSERT' then
    if new.proprietaire_id is null then new.proprietaire_depuis := null;
    elsif new.proprietaire_depuis is null then new.proprietaire_depuis := auj; end if;
    return new;
  end if;
  if new.proprietaire_id is distinct from old.proprietaire_id then
    quand := case when new.proprietaire_id is not null and new.proprietaire_depuis is not null
                   and new.proprietaire_depuis is distinct from old.proprietaire_depuis then new.proprietaire_depuis else auj end;
    if old.proprietaire_id is not null then
      insert into registre_proprietaires_historique (objet_id, proprietaire_id, proprietaire_nom, debut, fin)
      values (old.id, old.proprietaire_id, (select nom from personnes where id = old.proprietaire_id), old.proprietaire_depuis, quand);
    end if;
    if new.proprietaire_id is null then new.proprietaire_depuis := null;
    elsif new.proprietaire_depuis is not distinct from old.proprietaire_depuis or new.proprietaire_depuis is null then new.proprietaire_depuis := auj; end if;
  elsif new.proprietaire_id is null then
    new.proprietaire_depuis := null;
  end if;
  return new;
end $$;
drop trigger if exists registre_objets_passation on public.registre_objets;
create trigger registre_objets_passation before insert or update on public.registre_objets
  for each row execute function prive.registre_objet_passation();

-- RLS : comme les autres tables d'ORBITE, seul le compte propriétaire lit et écrit.
alter table public.registre_proprietaires_historique enable row level security;
drop policy if exists "proprio tout" on public.registre_proprietaires_historique;
create policy "proprio tout" on public.registre_proprietaires_historique for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());
