-- ORBITE · Lot 38 b · Rondes retirées du module SST (elles ne se font pas dans ORBITE).
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite). Sans danger à réexécuter.
--   1. Les rondes passent inactives : la base annule leur action « Ronde · … » encore ouverte (Accueil, Agenda).
--   2. Les rondes et leurs passages sont supprimés.
-- Les tables sst_rondes et sst_passages restent (vides), comme leurs règles : rien d’autre n’en dépend.
begin;
update public.sst_rondes set actif = false where actif;
delete from public.sst_rondes;   -- les passages suivent (on delete cascade)
commit;
