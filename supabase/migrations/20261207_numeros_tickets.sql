-- ORBITE · Lot 22 · Numéros de tickets
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), AVANT de pousser le code de l’interface
-- (sans la migration, les numéros n’apparaissent simplement pas, sauf ceux des actions qui existent déjà).
-- Sans danger à réexécuter (if not exists / create or replace).
--
-- Format affiché par l’interface (tickets.js) : PRÉFIXE-NNNN (4 chiffres, puis 5 au-delà de 9999).
--   Actions (série commune, colonne actions.ref qui existe déjà, aucune renumérotation) :
--     Tâche TCH · Événement EVT · Jalon JAL · Rappel RAP. (Les routines gardent leur numéro en base, sans l’afficher.)
--     Le préfixe suit le type : une tâche transformée en événement passe de TCH-0386 à EVT-0386, même numéro.
--   Une série par module (nouvelle colonne ref) : projets PRJ · notes NOT · achats ACH · bacs à sable BAC ·
--     trajets TRJ · interventions (véhicules) INT · abonnements ABO · livres LIV.
--
-- Règles :
--   1. Les fiches existantes sont numérotées dans l’ordre de création (cree_le), à partir de 1.
--   2. Une nouvelle fiche reçoit le numéro suivant, attribué par la base (séquence) : jamais par l’interface.
--   3. Un numéro ne change jamais (déclencheur prive.ref_fige) et n’est jamais réutilisé, même si la fiche est supprimée.

/* ---------- 1. Déclencheur commun : le numéro ne change jamais ---------- */
create or replace function prive.ref_fige() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  new.ref := old.ref;
  return new;
end $$;

/* ---------- 2. Actions : la colonne existe déjà; on la fige seulement ---------- */
drop trigger if exists actions_ref_fige on public.actions;
create trigger actions_ref_fige before update of ref on public.actions for each row execute function prive.ref_fige();

/* ---------- 3. Une série par module ---------- */
do $$
declare
  t text;
  seq text;
begin
  foreach t in array array['projets', 'notes', 'achats', 'bacs_sable', 'trajets', 'interventions', 'abonnements', 'livres'] loop
    seq := t || '_ref_seq';
    execute format('alter table public.%I add column if not exists ref integer', t);
    execute format('create sequence if not exists public.%I', seq);
    execute format('alter sequence public.%I owned by public.%I.ref', seq, t);
    -- Numérotation des fiches existantes sans numéro, dans l’ordre de création, après le plus grand numéro déjà donné.
    execute format($f$
      update public.%1$I x set ref = s.n
        from (select id, (select coalesce(max(ref), 0) from public.%1$I) + row_number() over (order by cree_le, id) as n
                from public.%1$I where ref is null) s
       where s.id = x.id$f$, t);
    -- La séquence repart après le plus grand numéro (is_called = true : le prochain sera max + 1; table vide : 1).
    execute format('select setval(%L, greatest((select coalesce(max(ref), 0) from public.%I), 1), (select count(*) > 0 from public.%I))',
      'public.' || seq, t, t);
    execute format('alter table public.%I alter column ref set default nextval(%L)', t, 'public.' || seq);
    execute format('alter table public.%I alter column ref set not null', t);
    execute format('create unique index if not exists %I on public.%I (ref)', t || '_ref_unique', t);
    execute format('grant usage, select on sequence public.%I to authenticated', seq);
    execute format('drop trigger if exists %I on public.%I', t || '_ref_fige', t);
    execute format('create trigger %I before update of ref on public.%I for each row execute function prive.ref_fige()', t || '_ref_fige', t);
    execute format('comment on column public.%I.ref is %L', t, 'Numéro de ticket (affiché avec son préfixe, ex. PRJ-0012). Attribué par la base, jamais modifié, jamais réutilisé.');
  end loop;
end $$;

/* ---------- 4. Vue des projets : on y ajoute ref (en dernière colonne; le reste est identique) ---------- */
create or replace view public.projets_suivi with (security_invoker = true) as
 SELECT p.id,
    p.titre,
    p.statut,
    p.nature,
    p.niveau,
    p.priorite,
    p.debut,
    p.cible,
    p.resultat_attendu,
    p.budget_prevu,
    p.cout_reel,
    p.domaine_id,
    p.parent_id,
    p.responsable_id,
    p.notes,
    p.notion_id,
    p.cree_le,
    p.maj_le,
    count(a.id) FILTER (WHERE (a.type = ANY (ARRAY['Tâche'::text, 'Jalon'::text])) AND a.statut <> 'Annulé'::text) AS nb_taches,
    count(a.id) FILTER (WHERE (a.type = ANY (ARRAY['Tâche'::text, 'Jalon'::text])) AND a.statut = 'Terminé'::text) AS nb_terminees,
    count(a.id) FILTER (WHERE a.statut = ANY (ARRAY['Bloqué'::text, 'En attente'::text])) AS nb_bloquees,
    count(a.id) FILTER (WHERE (a.statut <> ALL (ARRAY['Terminé'::text, 'Annulé'::text])) AND a.echeance < (now() AT TIME ZONE 'America/Toronto'::text)::date) AS nb_retards,
    ( SELECT a2.titre
           FROM actions a2
          WHERE a2.projet_id = p.id AND (a2.type = ANY (ARRAY['Tâche'::text, 'Jalon'::text])) AND (a2.statut = ANY (ARRAY['En cours'::text, 'À faire'::text, 'À traiter'::text]))
          ORDER BY (a2.statut = 'En cours'::text) DESC, a2.echeance, a2.cree_le
         LIMIT 1) AS prochaine_action,
    p.reserve_pct,
    p.ref
   FROM projets p
     LEFT JOIN actions a ON a.projet_id = p.id
  GROUP BY p.id;

-- Vérification après exécution (8 lignes, toutes avec un numéro max = nombre de fiches si aucune n’a été supprimée) :
--   select 'projets' t, count(*), max(ref) from projets union all select 'notes', count(*), max(ref) from notes
--   union all select 'achats', count(*), max(ref) from achats union all select 'bacs_sable', count(*), max(ref) from bacs_sable
--   union all select 'trajets', count(*), max(ref) from trajets union all select 'interventions', count(*), max(ref) from interventions
--   union all select 'abonnements', count(*), max(ref) from abonnements union all select 'livres', count(*), max(ref) from livres;
