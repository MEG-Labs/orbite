-- ORBITE · Décisions rétroactives 2026 — À EXÉCUTER UNE SEULE FOIS dans Supabase › SQL Editor.
-- ⚠ NE PAS METTRE CE FICHIER DANS LE DÉPÔT GITHUB (contenu de travail). Le garder hors du dossier orbite.
-- Prérequis : migration 20261208_bureaucratie_centre.sql exécutée, et ta fiche cochée « C’est ma fiche » (signature).
-- Les numéros DCS sont attribués par la base dans l’ordre des insertions ci-dessous (ordre chronologique) :
--   DCS-2026-001 · 2026-11-30 · registre des objets
--   DCS-2026-002 · 2026-12-01 · PMP
--   DCS-2026-003 · 2026-12-01 · plastron
--   DCS-2026-004 · 2026-12-03 · rachats le lundi
-- ⚠ RELIS LES JUSTIFICATIONS AVANT D’EXÉCUTER : elles sont rédigées à partir de ce que je sais; remplace-les par tes
--   vrais motifs si besoin (une décision fait foi). Après l’insertion, la date reste modifiable dans la même année,
--   le titre et la justification aussi; le numéro, lui, est figé.
-- Sans danger à relancer : une décision déjà présente (même titre) n’est pas insérée deux fois.

insert into public.decisions (date_decision, titre, justification, portee)
select v.date_decision::date, v.titre, v.justification, v.portee
from (values
  (1, '2026-11-30', 'Numéroter les objets du registre selon PRÉFIXE-DIVISION-NNN',
      'Un numéro lisible dit d’un coup la famille et la division de l’objet. Un compteur propre à chaque famille et division évite les doublons et ne se réutilise jamais.',
      'les_deux'),
  (2, '2026-12-01', 'Mettre la certification PMP de côté',
      'Le temps disponible va d’abord aux projets en cours. La certification sera réévaluée quand la charge le permettra.',
      'professionnel'),
  (3, '2026-12-01', 'Placer la rangée incomplète du plastron en haut',
      'Convention de port retenue : les rangées complètes forment la base et la rangée incomplète se place en haut, centrée.',
      'personnel'),
  (4, '2026-12-03', 'Déployer les rachats le lundi plutôt que le vendredi',
      'Un déploiement le vendredi laisse les utilisateurs sans soutien la fin de semaine. Le lundi, l’équipe est présente toute la semaine pour corriger.',
      'professionnel')
) as v(ordre, date_decision, titre, justification, portee)
where not exists (select 1 from public.decisions d where d.titre = v.titre)
order by v.ordre;

-- Vérification :
--   select numero, date_decision, titre, portee, statut from public.decisions order by annee, sequence;
