-- ORBITE · Décorations v3 — vérification de la base, SANS RIEN GARDER.
-- À coller dans Supabase › SQL Editor APRÈS la migration 20261205_decorations_v3.sql.
--
-- Tout se passe dans un seul bloc qui se termine par une erreur volontaire : Postgres annule alors TOUT ce que le bloc a
-- écrit (attributions, insignes, compteurs). Aucune ligne n'est conservée, aucun numéro n'est consommé : le registre
-- garde ses lignes et le prochain vrai numéro reste le même qu'avant le test.
-- Les résultats s'affichent comme messages (onglet « Messages » / notices) : « OK … » attendu partout.
-- Le message d'erreur final « Test terminé — tout est annulé » est NORMAL.
--
-- Prérequis : au moins deux fiches personnes avec un N° P- (dont la fiche « C'est ma fiche »).

do $$
declare
  p uuid;       -- une fiche avec N° P-, qui n'est pas « C'est ma fiche »
  t uuid;       -- la fiche « C'est ma fiche » (est_titulaire)
  num text;
  i integer;
begin
  select id into p from personnes where nature = 'Personne' and numero_enregistrement is not null and not coalesce(est_titulaire, false) order by numero_enregistrement limit 1;
  select id into t from personnes where est_titulaire and numero_enregistrement is not null limit 1;
  if p is null or t is null then raise exception 'Prérequis manquant : il faut une fiche « C''est ma fiche » et une autre fiche avec N° P-.'; end if;

  -- 1. Le CHECK refuse un numéro hors catalogue.
  begin
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif) values (p, 'DEC-13', 'personnel', 'test');
    raise notice 'ÉCHEC 1 : DEC-13 accepté';
  exception when others then raise notice 'OK 1 (DEC-13 refusé) : %', sqlerrm; end;

  -- 2. DEC-09 voie ponctuelle (sans période) acceptée — affiche le numéro composé (attendu : …-010 si c'est le 1er de 2026).
  begin
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, date_attribution)
      values (p, 'DEC-09', 'professionnel', 'Danger test', '2026-12-01') returning numero_attribution into num;
    raise notice 'OK 2 (DEC-09 ponctuelle acceptée) : %', num;
  exception when others then raise notice 'ÉCHEC 2 : %', sqlerrm; end;

  -- 3. DEC-09 voie annuelle sous 12 mois refusée.
  begin
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, date_attribution, periode_debut)
      values (p, 'DEC-09', 'professionnel', 'test', '2026-12-01', '2026-03-01');
    raise notice 'ÉCHEC 3 : année de moins de 12 mois acceptée';
  exception when others then raise notice 'OK 3 : %', sqlerrm; end;

  -- 4. DEC-09 : une année acceptée, puis une année qui la chevauche refusée.
  begin
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, date_attribution, periode_debut)
      values (p, 'DEC-09', 'professionnel', 'Année test', '2026-12-01', '2025-01-01') returning numero_attribution into num;
    raise notice 'OK 4a (année d''inspections acceptée) : %', num;
  exception when others then raise notice 'ÉCHEC 4a : %', sqlerrm; end;
  begin
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, date_attribution, periode_debut)
      values (p, 'DEC-09', 'professionnel', 'test', '2026-12-01', '2025-06-01');
    raise notice 'ÉCHEC 4b : chevauchement accepté';
  exception when others then raise notice 'OK 4b : %', sqlerrm; end;

  -- 5. DEC-09 : la 6e attribution (toutes voies) est refusée.
  begin
    for i in 1..3 loop
      insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, date_attribution) values (p, 'DEC-09', 'professionnel', 'Danger test ' || i, '2026-12-01');
    end loop;
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, date_attribution) values (p, 'DEC-09', 'professionnel', 'Danger test 6', '2026-12-01');
    raise notice 'ÉCHEC 5 : 6e DEC-09 acceptée';
  exception when others then raise notice 'OK 5 : %', sqlerrm; end;

  -- 6. DEC-10 : même initiative (casse et espaces différents) refusée; sans initiative refusée.
  begin
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, objet_reference) values (p, 'DEC-10', 'professionnel', 'test', 'Initiative test');
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, objet_reference) values (p, 'DEC-10', 'professionnel', 'test', '  INITIATIVE test ');
    raise notice 'ÉCHEC 6a : doublon d''initiative accepté';
  exception when others then raise notice 'OK 6a : %', sqlerrm; end;
  begin
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif) values (p, 'DEC-10', 'professionnel', 'test');
    raise notice 'ÉCHEC 6b : DEC-10 sans initiative acceptée';
  exception when others then raise notice 'OK 6b : %', sqlerrm; end;

  -- 7. DEC-11 : même événement refusé, événement distinct accepté.
  begin
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, objet_reference) values (p, 'DEC-11', 'professionnel', 'test', 'Étape test');
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, objet_reference) values (p, 'DEC-11', 'professionnel', 'test', 'étape TEST');
    raise notice 'ÉCHEC 7a : même événement accepté';
  exception when others then raise notice 'OK 7a : %', sqlerrm; end;
  begin
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, objet_reference) values (p, 'DEC-11', 'professionnel', 'test', 'Étape test A');
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, objet_reference) values (p, 'DEC-11', 'professionnel', 'test', 'Étape test B');
    raise notice 'OK 7b : deux événements distincts acceptés';
  exception when others then raise notice 'ÉCHEC 7b : %', sqlerrm; end;

  -- 8. DEC-12 : trois accomplissements acceptés, le 4e refusé.
  begin
    for i in 1..3 loop
      insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, objet_reference) values (p, 'DEC-12', 'professionnel', 'test', 'Accomplissement test ' || i);
    end loop;
    insert into decorations_attributions (personne_id, decoration_num, sphere, fait_justificatif, objet_reference) values (p, 'DEC-12', 'professionnel', 'test', 'Accomplissement test 4');
    raise notice 'ÉCHEC 8 : 4e DEC-12 acceptée';
  exception when others then raise notice 'OK 8 : %', sqlerrm; end;

  -- 9. Aiguillette du Centre refusée pour une fiche qui n'est pas « C'est ma fiche ».
  begin
    insert into insignes_fonction (personne_id, modele, mandat_reference, sphere) values (p, 'centre', 'Mandat test', 'professionnel');
    raise notice 'ÉCHEC 9 : Centre accepté hors titulaire';
  exception when others then raise notice 'OK 9 : %', sqlerrm; end;

  -- 10. Aiguillette du Centre acceptée pour la fiche titulaire (numéro AIG composé), une 2e active refusée,
  --     puis acceptée après la clôture du premier mandat; un mandat clôturé ne se rouvre pas.
  begin
    insert into insignes_fonction (personne_id, modele, mandat_reference, sphere, date_debut) values (t, 'centre', 'Mandat test', 'professionnel', '2026-12-01') returning numero_insigne into num;
    raise notice 'OK 10a (Centre accepté) : %', num;
  exception when others then raise notice 'ÉCHEC 10a : %', sqlerrm; end;
  begin
    insert into insignes_fonction (personne_id, modele, mandat_reference, sphere) values (t, 'centre', 'Mandat test 2', 'professionnel');
    raise notice 'ÉCHEC 10b : 2e aiguillette active acceptée';
  exception when others then raise notice 'OK 10b : %', sqlerrm; end;
  begin
    update insignes_fonction set date_fin = '2026-12-01' where numero_insigne = num;
    insert into insignes_fonction (personne_id, modele, mandat_reference, sphere, date_debut) values (t, 'centre', 'Mandat test 2', 'professionnel', '2026-12-01') returning numero_insigne into num;
    raise notice 'OK 10c (nouveau mandat après clôture) : %', num;
  exception when others then raise notice 'ÉCHEC 10c : %', sqlerrm; end;
  begin
    update insignes_fonction set date_fin = null where personne_id = t and mandat_reference = 'Mandat test';
    raise notice 'ÉCHEC 10d : mandat clôturé rouvert';
  exception when others then raise notice 'OK 10d : %', sqlerrm; end;

  -- 11. Fin de mandat avant le début refusée; délégation sans filière refusée.
  begin
    insert into insignes_fonction (personne_id, modele, filiere, mandat_reference, sphere, date_debut, date_fin) values (p, 'delegation', 'execution', 'Mandat test', 'personnel', '2026-12-01', '2026-11-01');
    raise notice 'ÉCHEC 11a : fin avant début acceptée';
  exception when others then raise notice 'OK 11a : %', sqlerrm; end;
  begin
    insert into insignes_fonction (personne_id, modele, mandat_reference, sphere) values (p, 'delegation', 'Mandat test', 'personnel');
    raise notice 'ÉCHEC 11b : délégation sans filière acceptée';
  exception when others then raise notice 'OK 11b : %', sqlerrm; end;

  -- 12. Pas de suppression.
  begin
    delete from insignes_fonction where personne_id = t;
    raise notice 'ÉCHEC 12 : suppression acceptée';
  exception when others then raise notice 'OK 12 : %', sqlerrm; end;

  raise exception 'Test terminé — tout est annulé (erreur volontaire : aucune ligne ni aucun numéro conservé).';
end $$;

-- Ensuite, vérifier que rien n'a bougé (attendu : actives = 9, compteur_2026 = 9, insignes = 0) :
--   select (select count(*) from decorations_attributions where not annulee) as actives,
--          (select dernier from decorations_compteurs where annee = 2026) as compteur_2026,
--          (select count(*) from insignes_fonction) as insignes;
