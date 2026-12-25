-- ORBITE · Lot 26 · Registre : objets « miroirs » des modules (véhicules, livres, achats durables) + familles neutres
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), APRÈS 20261206_registre_tags_verifications.sql et
-- 20261207_numeros_tickets.sql (indépendante de 20261209_horaires.sql), et AVANT de pousser le code de l’interface. Sans danger à réexécuter.
--
-- Principe : un module reste la SOURCE de ses données; le registre en tient un objet numéroté (PRÉFIXE-DIVISION-NNN)
-- avec ce que seul le registre sait faire : état, propriétaire (à qui c’est prêté), vérifications, tag NFC, liens, échéance.
--   registre_miroirs                 configuration : quelle table source → quelle (sous-)famille et quelle division.
--   registre_objets.source_table     table source (vehicules, livres, achats); source_id = sa fiche. Un seul objet par fiche.
--   Déclencheurs sur les tables sources : création, mise à jour (libellé, référence externe, champs de la famille,
--   échéance des achats = fin de garantie) et, si la fiche source est supprimée, archivage de l’objet (le registre ne
--   supprime jamais; son numéro reste pris).
--
-- Correspondances :
--   Véhicules (VEH)        libellé = nom · référence externe = immatriculation · champs : marque, modèle, année, NIV,
--                          motorisation · état : En service → en service, Hors service → en réserve, Vendu → archivé
--                          (seulement quand l’état du véhicule change : un état choisi au registre n’est pas écrasé).
--   Pneus (PNE)            sous-famille de Véhicules, saisie au registre (un objet par jeu), liée au véhicule par un lien.
--   Livres (LIV)           seulement les livres dont la disponibilité est « Possédé » (un livre emprunté, de bibliothèque ou
--                          à trouver n’est pas un bien). libellé = titre · champs : auteur, format, langue.
--                          Prêt = état « Prêté » + propriétaire au registre. Disponibilité changée → objet archivé (et réactivé si
--                          le livre redevient « Possédé »).
--   Biens durables (BIEN)  achats cochés « Bien durable » : libellé = article · référence externe = référence produit ·
--                          champs : magasin, montant payé · échéance = fin de garantie. Décocher archive l’objet.
--   Documents officiels (DOC)  saisis au registre : échéance = expiration. Ne jamais inscrire le numéro du document.
-- Division des objets miroirs : 999.

/* ---------- 1. Achats : bien durable et fin de garantie ---------- */
alter table public.achats
  add column if not exists durable boolean not null default false,
  add column if not exists garantie_jusqu_au date;
comment on column public.achats.durable is 'Bien durable : l’achat a son objet au registre (famille BIEN), avec la fin de garantie comme échéance.';
comment on column public.achats.garantie_jusqu_au is 'Fin de la garantie (échéance de l’objet au registre).';

/* ---------- 2. Lien objet ↔ fiche source ---------- */
alter table public.registre_objets
  add column if not exists source_table text,
  add column if not exists source_id uuid;
alter table public.registre_objets drop constraint if exists registre_objets_source;
alter table public.registre_objets add constraint registre_objets_source
  check ((source_table is null) = (source_id is null) and (source_table is null or source_table in ('vehicules', 'livres', 'achats')));
create unique index if not exists registre_objets_source_unique on public.registre_objets (source_table, source_id) where source_table is not null;
comment on column public.registre_objets.source_table is 'Objet miroir : table du module source (vehicules, livres, achats). Libellé, référence et champs viennent de la fiche source.';

/* ---------- 3. Familles neutres (créées seulement si le préfixe n’existe pas encore) ---------- */
insert into public.registre_familles (nom, prefixe, description, libelle_reference, champs_specifiques)
values
  ('Véhicules', 'VEH', 'Véhicules du module Véhicules (miroir automatique).', 'Immatriculation',
   '[{"cle":"marque","libelle":"Marque","type":"texte","obligatoire":false},{"cle":"modele","libelle":"Modèle","type":"texte","obligatoire":false},{"cle":"annee","libelle":"Année","type":"nombre","obligatoire":false},{"cle":"niv","libelle":"NIV","type":"texte","obligatoire":false},{"cle":"motorisation","libelle":"Motorisation","type":"texte","obligatoire":false}]'::jsonb),
  ('Livres', 'LIV', 'Livres possédés de la bibliothèque (miroir automatique). Prêt : état « Prêté » et propriétaire = à qui il est prêté.', null,
   '[{"cle":"auteur","libelle":"Auteur","type":"texte","obligatoire":false},{"cle":"format","libelle":"Format","type":"texte","obligatoire":false},{"cle":"langue","libelle":"Langue","type":"texte","obligatoire":false}]'::jsonb),
  ('Biens durables', 'BIEN', 'Achats cochés « Bien durable » (miroir automatique). Échéance = fin de garantie.', 'Référence produit',
   '[{"cle":"magasin","libelle":"Magasin","type":"texte","obligatoire":false},{"cle":"montant_paye","libelle":"Montant payé (CAD)","type":"nombre","obligatoire":false}]'::jsonb),
  ('Documents officiels', 'DOC', 'Passeport, permis, assurances, immatriculation… Échéance = expiration. Ne jamais inscrire le numéro du document : seulement la date.', 'Émis par',
   '[{"cle":"type_document","libelle":"Type de document","type":"liste","obligatoire":true,"options":["Passeport","Permis de conduire","Assurance","Immatriculation","Carte d’assurance maladie","Autre"]}]'::jsonb)
on conflict (prefixe) do nothing;
update public.registre_familles set libelle_echeance = coalesce(libelle_echeance, 'Fin de garantie') where prefixe = 'BIEN';
update public.registre_familles set libelle_echeance = coalesce(libelle_echeance, 'Expiration') where prefixe = 'DOC';
insert into public.registre_familles (nom, prefixe, parent_id, description, champs_specifiques)
select 'Pneus', 'PNE', f.id, 'Un objet par jeu de pneus, lié à son véhicule (lien « fait partie de »). Échéance = prochain changement ou remplacement.',
  '[{"cle":"saison","libelle":"Saison","type":"liste","obligatoire":false,"options":["Été","Hiver","4 saisons"]},{"cle":"dimensions","libelle":"Dimensions","type":"texte","obligatoire":false},{"cle":"marque_pneus","libelle":"Marque","type":"texte","obligatoire":false}]'::jsonb
from public.registre_familles f where f.prefixe = 'VEH'
on conflict (prefixe) do nothing;

/* ---------- 4. Configuration des miroirs ---------- */
create table if not exists public.registre_miroirs (
  source_table text primary key,
  famille_id uuid not null references public.registre_familles(id) on delete restrict,
  division_id uuid not null references public.divisions(id) on delete restrict,
  constraint registre_miroirs_table check (source_table in ('vehicules', 'livres', 'achats'))
);
comment on table public.registre_miroirs is 'Quelle (sous-)famille et quelle division reçoivent les objets miroirs de chaque module.';
insert into public.registre_miroirs (source_table, famille_id, division_id)
select t.s, f.id, d.id from (values ('vehicules', 'VEH'), ('livres', 'LIV'), ('achats', 'BIEN')) t(s, p)
join public.registre_familles f on f.prefixe = t.p
join public.divisions d on d.code = '999'
on conflict (source_table) do nothing;

/* ---------- 5. Synchronisation ---------- */
-- Contenu de l’objet tiré de la fiche source.
drop function if exists prive.miroir_contenu(text, jsonb);
create or replace function prive.miroir_contenu(t text, r jsonb, out libelle text, out reference text, out donnees jsonb, out cles text[], out echeance date, out actif boolean)
language plpgsql stable as $$
begin
  actif := true; echeance := null;
  if t = 'vehicules' then
    cles := array['marque', 'modele', 'annee', 'niv', 'motorisation'];
    libelle := coalesce(nullif(btrim(r->>'nom'), ''), 'Véhicule');
    reference := nullif(btrim(r->>'immatriculation'), '');
    donnees := jsonb_strip_nulls(jsonb_build_object('marque', nullif(r->>'marque', ''), 'modele', nullif(r->>'modele', ''),
      'annee', (r->>'annee')::int, 'niv', nullif(r->>'niv', ''), 'motorisation', nullif(r->>'motorisation', '')));
  elsif t = 'livres' then
    cles := array['auteur', 'format', 'langue'];
    libelle := coalesce(nullif(btrim(r->>'titre'), ''), 'Livre');
    reference := null;
    donnees := jsonb_strip_nulls(jsonb_build_object('auteur', nullif(r->>'auteur', ''), 'format', nullif(r->>'format', ''), 'langue', nullif(r->>'langue', '')));
    actif := coalesce(r->>'disponibilite', '') = 'Possédé';
  elsif t = 'achats' then
    cles := array['magasin', 'montant_paye'];
    libelle := coalesce(nullif(btrim(r->>'item'), ''), 'Bien');
    reference := nullif(btrim(r->>'reference'), '');
    donnees := jsonb_strip_nulls(jsonb_build_object('magasin', nullif(r->>'magasin', ''), 'montant_paye', (r->>'montant_paye')::numeric));
    echeance := (r->>'garantie_jusqu_au')::date;
    actif := coalesce((r->>'durable')::boolean, false);
  end if;
end $$;

create or replace function prive.miroir_sync() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  cfg record; c record; obj record; etat_v text; etat_change boolean := false;
  t text := tg_table_name;
begin
  select * into cfg from registre_miroirs where source_table = t;
  if not found then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    update registre_objets set etat = 'archive',
      notes = btrim(coalesce(notes, '') || E'\n' || 'Fiche source supprimée le ' || to_char((now() at time zone 'America/Toronto')::date, 'YYYY-MM-DD') || '.')
    where source_table = t and source_id = old.id and etat <> 'archive';
    return old;
  end if;
  select * into c from prive.miroir_contenu(t, to_jsonb(new));
  select * into obj from registre_objets where source_table = t and source_id = new.id;
  if t = 'vehicules' then
    etat_v := case new.etat when 'Vendu' then 'archive' when 'Hors service' then 'en_reserve' else 'en_service' end;
    etat_change := tg_op = 'INSERT' or new.etat is distinct from old.etat;
  end if;
  if obj.id is null then
    if not c.actif then return new; end if; -- achat non durable, livre non possédé : pas d’objet
    insert into registre_objets (famille_id, division_id, libelle, reference_externe, donnees_specifiques, date_echeance, etat, source_table, source_id, date_enregistrement)
    values (cfg.famille_id, cfg.division_id, c.libelle, c.reference, c.donnees, c.echeance, coalesce(etat_v, 'en_service'), t, new.id,
      coalesce((new.cree_le at time zone 'America/Toronto')::date, (now() at time zone 'America/Toronto')::date));
    return new;
  end if;
  update registre_objets o set
    libelle = c.libelle,
    reference_externe = c.reference,
    donnees_specifiques = (o.donnees_specifiques - c.cles) || c.donnees,   -- champ vidé à la source = vidé ici; les autres champs du registre sont gardés
    date_echeance = case when t = 'achats' then c.echeance else o.date_echeance end,
    etat = case
      when t in ('achats', 'livres') and not c.actif then 'archive'
      when t in ('achats', 'livres') and c.actif and o.etat = 'archive' then 'en_service'
      when t = 'vehicules' and etat_change then etat_v
      else o.etat end
  where o.id = obj.id;
  return new;
end $$;

drop trigger if exists vehicules_miroir on public.vehicules;
create trigger vehicules_miroir after insert or update or delete on public.vehicules for each row execute function prive.miroir_sync();
drop trigger if exists livres_miroir on public.livres;
create trigger livres_miroir after insert or update or delete on public.livres for each row execute function prive.miroir_sync();
drop trigger if exists achats_miroir on public.achats;
create trigger achats_miroir after insert or update or delete on public.achats for each row execute function prive.miroir_sync();

/* ---------- 6. Fiches existantes : leurs objets sont créés maintenant (ordre de création) ---------- */
do $$
declare r record;
begin
  for r in select id from public.vehicules where not exists (select 1 from public.registre_objets o where o.source_table = 'vehicules' and o.source_id = vehicules.id) order by cree_le, id loop
    update public.vehicules set nom = nom where id = r.id;   -- déclenche la synchronisation (création de l’objet)
  end loop;
  for r in select id from public.livres where not exists (select 1 from public.registre_objets o where o.source_table = 'livres' and o.source_id = livres.id) order by cree_le, id loop
    update public.livres set titre = titre where id = r.id;   -- seuls les livres « Possédé » reçoivent un objet
  end loop;
  -- Achats : aucun n’est encore coché « Bien durable »; rien à créer.
end $$;

/* ---------- 7. RLS ---------- */
alter table public.registre_miroirs enable row level security;
drop policy if exists "proprio tout" on public.registre_miroirs;
create policy "proprio tout" on public.registre_miroirs for all to authenticated using (prive.est_proprietaire()) with check (prive.est_proprietaire());

-- Vérification :
--   select numero_enregistrement, libelle, source_table, etat from registre_objets where source_table is not null order by numero_enregistrement;
--   (attendu : VEH-999-001 et VEH-999-002 pour les 2 véhicules; aucun livre tant qu’aucun n’est « Possédé »)
