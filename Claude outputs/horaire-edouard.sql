-- ORBITE · Horaire d'Édouard (maternelle) + correction de l'heure de la période 1 d'Isaac et Romie.
-- Données personnelles : à exécuter dans Supabase › SQL Editor, NE PAS mettre dans le dépôt.
-- Sans danger à réexécuter (rien n'est créé en double).
--
-- Heures de l'école (carte) : P1 7:50 · P2 8:50 · P3 10:10 · P4 12:25 · P5 13:45 · le préscolaire se termine à 14:09.
begin;

-- 1. Semaine type d'Édouard : lundi à vendredi, 07:00–14:09, à l'école, jours de classe seulement
--    (même domaine, même lieu et même règle que pour Isaac et Romie).
insert into public.horaires_lignes (personne_id, jours, domaine_id, debut, fin, lieu, compte_travail, selon_calendrier_scolaire, note)
select 'c171b923-ea39-4985-8a33-1b90e012e65d', array[1,2,3,4,5], 'e797ae34-3ffc-4697-a5a1-b1fa1f77460f',
       '07:00', '14:09', 'À l’école', false, true, 'Maternelle · jours de classe selon le calendrier scolaire'
where not exists (select 1 from public.horaires_lignes where personne_id = 'c171b923-ea39-4985-8a33-1b90e012e65d');

-- 2. Cours d'Édouard selon le jour du cycle (remplace ceux déjà inscrits pour lui, s'il y en a).
delete from public.horaires_cours where personne_id = 'c171b923-ea39-4985-8a33-1b90e012e65d';
insert into public.horaires_cours (personne_id, jour_cycle, debut, cours) values
  ('c171b923-ea39-4985-8a33-1b90e012e65d',  1, '10:10', 'Musique'),          -- Jour 1  · P3
  ('c171b923-ea39-4985-8a33-1b90e012e65d',  4, '12:25', 'Éduc. physique'),   -- Jour 4  · P4
  ('c171b923-ea39-4985-8a33-1b90e012e65d',  6, '07:50', 'Éduc. physique'),   -- Jour 6  · P1
  ('c171b923-ea39-4985-8a33-1b90e012e65d', 10, '08:50', 'Éduc. physique');   -- Jour 10 · P2

-- 3. Correction : les cours de période 1 d'Isaac et Romie étaient inscrits à 07:00 au lieu de 07:50 (4 cours).
update public.horaires_cours set debut = '07:50'
where personne_id in ('73515b5f-ea89-48ab-963d-27ed42778bbe', '02467c0b-5f2c-492c-b49a-1a2d4ec4e033') and debut = '07:00';

commit;

-- Vérification (attendu : Édouard 4 cours; plus aucun cours à 07:00) :
-- select p.nom, c.jour_cycle, c.debut, c.cours from horaires_cours c join personnes p on p.id = c.personne_id order by p.nom, c.jour_cycle, c.debut;
