-- ORBITE · Lot 27 · Statut « Abandonné » pour les tâches et actions, les projets et les achats.
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code. Sans danger à réexécuter.
--
-- Sens : Annulé = on décide de ne pas le faire; Abandonné = commencé, puis laissé tomber. Les deux sont « fermés » :
-- hors des listes ouvertes, des retards, des agendas et des budgets. Un projet abandonné se clôt comme un projet annulé :
-- acte de clôture avec un motif (colonne motif_annulation, libellée « Motif d’abandon »).

/* ---------- 1. Valeurs permises ---------- */
alter table public.actions drop constraint if exists actions_statut_check;
alter table public.actions add constraint actions_statut_check
  check (statut = any (array['À traiter', 'À faire', 'En cours', 'En pause', 'En attente', 'Bloqué', 'Terminé', 'Annulé', 'Abandonné']));

alter table public.projets drop constraint if exists projets_statut_check;
alter table public.projets add constraint projets_statut_check
  check (statut = any (array['À envisager', 'À planifier', 'Actif', 'En pause', 'Terminé', 'Annulé', 'Abandonné']));

alter table public.achats drop constraint if exists achats_statut_check;
alter table public.achats add constraint achats_statut_check
  check (statut = any (array['À compléter', 'À acheter', 'Commandé', 'Partiellement reçu', 'Reçu', 'Annulé', 'Abandonné']));

/* ---------- 2. Clôture des dossiers de projets (lot 23) ---------- */
alter table public.projets drop constraint if exists projets_cloture_statut;
alter table public.projets add constraint projets_cloture_statut
  check (date_cloture is null or statut = any (array['Terminé', 'Annulé', 'Abandonné']));
alter table public.projets drop constraint if exists projets_cloture_contenu;
alter table public.projets add constraint projets_cloture_contenu
  check (date_cloture is null
    or (statut = any (array['Annulé', 'Abandonné']) and btrim(coalesce(motif_annulation, '')) <> '')
    or (statut = 'Terminé' and btrim(coalesce(resultat_obtenu, '')) <> ''));

/* ---------- 3. Vue de suivi des projets : une tâche abandonnée ne compte plus (comme une annulée) ---------- */
create or replace view public.projets_suivi with (security_invoker = true) as
 select p.id, p.titre, p.statut, p.nature, p.niveau, p.priorite, p.debut, p.cible, p.resultat_attendu, p.budget_prevu, p.cout_reel,
    p.domaine_id, p.parent_id, p.responsable_id, p.notes, p.notion_id, p.cree_le, p.maj_le,
    count(a.id) filter (where a.type = any (array['Tâche', 'Jalon']) and a.statut <> all (array['Annulé', 'Abandonné'])) as nb_taches,
    count(a.id) filter (where a.type = any (array['Tâche', 'Jalon']) and a.statut = 'Terminé') as nb_terminees,
    count(a.id) filter (where a.statut = any (array['Bloqué', 'En attente'])) as nb_bloquees,
    count(a.id) filter (where a.statut <> all (array['Terminé', 'Annulé', 'Abandonné']) and a.echeance < (now() at time zone 'America/Toronto')::date) as nb_retards,
    (select a2.titre from public.actions a2
      where a2.projet_id = p.id and a2.type = any (array['Tâche', 'Jalon']) and a2.statut = any (array['En cours', 'À faire', 'À traiter'])
      order by (a2.statut = 'En cours') desc, a2.echeance, a2.cree_le limit 1) as prochaine_action,
    p.reserve_pct, p.ref, p.numero_dossier, p.annee_dossier, p.objectif, p.critere_reussite, p.date_ouverture, p.date_cloture,
    p.resultat_obtenu, p.motif_annulation, p.bilan_marche, p.bilan_coince, p.bilan_autrement, p.reouverture_decision_id
   from public.projets p
     left join public.actions a on a.projet_id = p.id
  group by p.id;

/* ---------- 4. Budget : un achat abandonné ne compte pas (comme un annulé) ---------- */
create or replace function prive.recalculer_budget_ligne(lid uuid)
 returns void language plpgsql security definer set search_path to 'public' as $function$
declare tx numeric; nb int; nb_recus int; nb_engages int; eng numeric; pay numeric;
begin
  if lid is null then return; end if;
  select 1 + coalesce(taxes_pct, 14.975) / 100 into tx from public.budget_lignes where id = lid;
  select count(*),
         count(*) filter (where statut = 'Reçu'),
         count(*) filter (where statut in ('Commandé','Partiellement reçu','Reçu')),
         sum(coalesce(montant_paye, coalesce(quantite,1) * prix_unitaire * tx)) filter (where statut in ('Commandé','Partiellement reçu','Reçu')),
         sum(case when statut = 'Reçu' then coalesce(montant_paye, coalesce(quantite,1) * prix_unitaire * tx)
                  when statut = 'Partiellement reçu' then coalesce(montant_paye, coalesce(quantite_recue,0) * prix_unitaire * tx) end)
    into nb, nb_recus, nb_engages, eng, pay
  from public.achats where budget_ligne_id = lid and statut not in ('Annulé', 'Abandonné');
  if nb = 0 then return; end if;
  update public.budget_lignes set
    engage_ttc = round(eng, 2), paye_ttc = round(pay, 2),
    statut = case when nb_recus = nb then 'Payé' when nb_engages > 0 then 'Engagé' else statut end
  where id = lid;
end $function$;

/* ---------- 5. Événements passés : un événement abandonné ne repasse pas à « Terminé » ---------- */
create or replace function prive.terminer_evenements_passes()
 returns integer language sql security definer set search_path to 'public' as $function$
  with maj as (
    update public.actions set statut = 'Terminé'
    where type = 'Événement' and statut not in ('Terminé', 'Annulé', 'Abandonné')
      and case
        when planifie_debut is null then echeance < (now() at time zone 'America/Toronto')::date
        when journee_entiere then ((coalesce(planifie_fin, planifie_debut) at time zone 'America/Toronto')::date) < (now() at time zone 'America/Toronto')::date
        else coalesce(planifie_fin, planifie_debut) < now()
      end
    returning 1)
  select count(*)::int from maj;
$function$;
