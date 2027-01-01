-- ORBITE · Lot 54 · Tablette de cuisine (cuisine.html + Edge Function « cuisine »)
-- À exécuter une fois dans Supabase › SQL Editor, AVANT de pousser le code. Réexécutable. Ne modifie aucun trajet existant.
--
--   1. prive.trajet_jour_sans_classe() : la semaine type des transports (créée automatiquement chaque samedi soir, ou avec le
--      bouton « Créer la semaine type ») saute les congés, les journées pédagogiques et l'été, selon calendrier_scolaire.
--      Un trajet ajouté à la main n'est jamais bloqué.
--   2. public.cuisine_jeton(geste)     : lit, renouvelle ou retire le jeton de la tablette. Réservée au propriétaire connecté.
--      Le jeton est dans secrets_serveur (illisible pour les clients), jamais dans le dépôt.
--   3. Réglages de départ               : calendriers affichés avec leur titre, mots qui masquent un titre.

-- 1. Semaine type : seulement les jours de classe ------------------------------------------------------------------------
create or replace function prive.trajet_jour_sans_classe() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
declare jour date; st text;
begin
  -- Seuls les trajets de la semaine type, encore vierges, sont visés (une restauration de sauvegarde passe telle quelle).
  if new.cle_occurrence is null or new.cle_occurrence !~ '^\d{4}-\d{2}-\d{2}\|'
     or new.responsable is not null or new.statut <> 'À attribuer' then return new; end if;
  jour := split_part(new.cle_occurrence, '|', 1)::date;
  if jour < (now() at time zone 'America/Toronto')::date then return new; end if;
  if not exists (select 1 from calendrier_scolaire) then return new; end if; -- calendrier non chargé : comme avant
  select statut into st from calendrier_scolaire where date = jour;
  if found then
    if st in ('classe', 'accueil') then return new; end if;
    return null; -- congé, pédagogique, reprise si tempête : pas de trajet
  end if;
  -- Jour absent du calendrier (année suivante pas encore chargée) : on crée par prudence, sauf l'été.
  if extract(month from jour) = 7 or (extract(month from jour) = 8 and extract(day from jour) < 25) then return null; end if;
  return new;
end $f$;
revoke all on function prive.trajet_jour_sans_classe() from public, anon, authenticated;
drop trigger if exists aa_jour_sans_classe on public.trajets;
create trigger aa_jour_sans_classe before insert on public.trajets for each row execute function prive.trajet_jour_sans_classe();

-- 2. Jeton de la tablette --------------------------------------------------------------------------------------------------
create or replace function public.cuisine_jeton(p_geste text default 'lire') returns text
language plpgsql security definer set search_path to 'public' as $f$
declare j text;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  if p_geste = 'renouveler' then
    j := encode(extensions.gen_random_bytes(24), 'hex');
    insert into secrets_serveur (cle, valeur) values ('cuisine', j) on conflict (cle) do update set valeur = excluded.valeur;
    return j;
  elsif p_geste = 'retirer' then
    delete from secrets_serveur where cle = 'cuisine';
    return null;
  elsif p_geste = 'lire' then
    select valeur into j from secrets_serveur where cle = 'cuisine';
    return j;
  end if;
  raise exception 'Geste inconnu : %', p_geste;
end $f$;
revoke all on function public.cuisine_jeton(text) from public, anon;
grant execute on function public.cuisine_jeton(text) to authenticated;

-- 3. Réglages de départ (gardés s'ils existent déjà) ---------------------------------------------------------------------------
insert into public.reglages (cle, valeur) values
  ('cuisine_calendriers', '["Famille"]'::jsonb),
  ('cuisine_mots', '["psy*", "neuro*", "physio*", "ergo*", "ortho*", "thérap*", "tes", "médecin*", "docteur*", "dr", "dre", "md", "clinique*", "hôpital", "clsc", "pédiatre*", "dent*", "optométr*", "vaccin*", "prise de sang", "radio*", "échographie", "pharmacie", "évaluation*"]'::jsonb)
on conflict (cle) do nothing;
