-- ORBITE · Présence requise aux événements
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite). Sans danger à réexécuter (if not exists).
-- Sans cette migration, la case « Ma présence est requise » n'apparaît simplement pas.
--
--   actions.presence_requise   true par défaut (comportement d'avant). false = événement où ma présence n'est pas
--                              requise (invitation pour information, réunion facultative) : il est dessiné en hachuré
--                              dans la barre de charge de l'accueil, sans compter comme occupé (ni dans le temps en
--                              rendez-vous, ni pour les plages libres, ni pour « Placer mes actions », ni comme conflit
--                              avec un trajet). La synchro Outlook ne touche jamais à cette colonne.

alter table public.actions add column if not exists presence_requise boolean not null default true;
comment on column public.actions.presence_requise is 'Événement : ma présence est-elle requise? false = hachuré dans la barre de charge, pas compté comme occupé.';
