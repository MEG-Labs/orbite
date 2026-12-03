-- ORBITE · Lot 21 · Tags NFC et vérifications des objets du registre
-- À exécuter une fois dans Supabase › SQL Editor (projet orbite), APRÈS 20261201_registre_objets.sql et
-- 20261202_registre_proprietaire.sql, et AVANT de pousser le code de l’interface (sans cette migration, les sections
-- « Tag NFC » et « Vérifications » n’apparaissent simplement pas, et la page du tag affiche un message).
-- Sans danger à réexécuter (if not exists / drop … if exists / create or replace).
--
--   registre_familles.frequence_verification_jours   tous les combien de jours on vérifie les objets de la famille
--                                                    (ex. 30). Vide sur une sous-famille = celle de la famille parente.
--                                                    Vide partout = pas d’échéance automatique.
--   registre_objets.tag_ecrit_le                     quand le tag NFC de l’objet a été écrit (vide = pas de tag).
--   registre_objets.tag_numero_serie                 n° de série de la puce (lu juste après l’écriture), pour repérer
--                                                    un tag remplacé. Vide si la relecture n’a pas pu se faire.
--   registre_verifications                           une ligne par vérification : date, résultat (conforme / probleme),
--                                                    commentaire, source (tag = tap sur le tag; app = depuis la fiche),
--                                                    Action créée pour un problème.
--
-- Règles appliquées par la base à chaque vérification (déclencheurs, l’interface n’a rien à calculer) :
--   1. Un objet archivé (« Retiré / archivé ») ne se vérifie plus : refusé.
--   2. « Problème » exige un commentaire (la description du problème).
--   3. date_derniere_verification de l’objet = date de la vérification (si elle est la plus récente).
--   4. Conforme + fréquence connue → date_echeance = date de la vérification + fréquence (jours).
--      Exemple : fréquence 30, vérifié conforme le 3 déc. 2026 → échéance le 2 janv. 2027.
--   5. Problème → état « En réparation ». Conforme sur un objet « En réparation » → remis « En service ».
--   Les règles 3 à 5 ne s’appliquent que si la vérification est la plus récente de l’objet (une vérification
--   saisie après coup pour une date passée garde son historique sans écraser l’état actuel).

/* ---------- 1. Colonnes ajoutées ---------- */
alter table public.registre_familles
  add column if not exists frequence_verification_jours integer;
alter table public.registre_familles drop constraint if exists registre_familles_frequence_valide;
alter table public.registre_familles add constraint registre_familles_frequence_valide
  check (frequence_verification_jours is null or frequence_verification_jours between 1 and 3650);
comment on column public.registre_familles.frequence_verification_jours is 'Fréquence de vérification en jours (1 à 3650). Une vérification conforme repousse l''échéance de l''objet d''autant. Vide sur une sous-famille = celle de la famille parente.';

alter table public.registre_objets
  add column if not exists tag_ecrit_le timestamptz,
  add column if not exists tag_numero_serie text;
comment on column public.registre_objets.tag_ecrit_le is 'Date et heure d''écriture du tag NFC de l''objet (vide = aucun tag). Le tag contient equipement.html?n=<numéro>, sans aucun secret.';
comment on column public.registre_objets.tag_numero_serie is 'N° de série de la puce NFC (ex. 04:a2:3f:…), lu juste après l''écriture. Vide si la relecture n''a pas pu se faire.';

/* ---------- 2. Historique des vérifications ---------- */
create table if not exists public.registre_verifications (
  id uuid primary key default gen_random_uuid(),
  objet_id uuid not null references public.registre_objets(id) on delete cascade,
  date_verification date not null default ((now() at time zone 'America/Toronto')::date),
  resultat text not null,
  commentaire text,
  source text not null default 'app',
  action_id uuid references public.actions(id) on delete set null,
  cree_le timestamptz not null default now(),
  constraint registre_verifications_resultat check (resultat in ('conforme', 'probleme')),
  constraint registre_verifications_source check (source in ('tag', 'app')),
  constraint registre_verifications_probleme_decrit check (resultat <> 'probleme' or btrim(coalesce(commentaire, '')) <> '')
);
comment on table public.registre_verifications is 'Vérifications des objets du registre (tap sur le tag NFC ou bouton de la fiche). Met à jour l''objet par déclencheur.';
comment on column public.registre_verifications.resultat is 'conforme | probleme';
comment on column public.registre_verifications.source is 'tag = tap sur le tag NFC (page equipement.html) | app = bouton de la fiche dans ORBITE';
comment on column public.registre_verifications.action_id is 'Action d''ORBITE créée pour un problème (facultatif).';
create index if not exists registre_verifications_objet_idx on public.registre_verifications (objet_id, date_verification desc, cree_le desc);

/* ---------- 3. Règles ---------- */
-- Avant l’insertion : objet archivé refusé.
create or replace function prive.registre_verification_controle() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare et text; num text;
begin
  select o.etat, o.numero_enregistrement into et, num from registre_objets o where o.id = new.objet_id;
  if not found then raise exception 'Objet du registre introuvable.'; end if;
  if et = 'archive' then raise exception 'L''objet % est retiré / archivé : il ne se vérifie plus.', num; end if;
  new.commentaire := nullif(btrim(coalesce(new.commentaire, '')), '');
  new.cree_le := now();
  return new;
end $$;
drop trigger if exists registre_verifications_controle on public.registre_verifications;
create trigger registre_verifications_controle before insert on public.registre_verifications
  for each row execute function prive.registre_verification_controle();

-- Après l’insertion : dernière vérification, échéance automatique, état.
create or replace function prive.registre_verification_appliquer() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  freq integer;
  derniere date;
begin
  -- Fréquence : celle de la (sous-)famille, sinon celle de la famille parente.
  select coalesce(f.frequence_verification_jours, p.frequence_verification_jours) into freq
    from registre_objets o
    join registre_familles f on f.id = o.famille_id
    left join registre_familles p on p.id = f.parent_id
   where o.id = new.objet_id;
  select o.date_derniere_verification into derniere from registre_objets o where o.id = new.objet_id;
  -- Vérification saisie pour une date antérieure à la dernière connue : historique seulement.
  if derniere is not null and new.date_verification < derniere then return new; end if;
  update registre_objets o set
    date_derniere_verification = new.date_verification,
    date_echeance = case when new.resultat = 'conforme' and freq is not null then new.date_verification + freq else o.date_echeance end,
    etat = case
      when new.resultat = 'probleme' and o.etat <> 'archive' then 'en_reparation'
      when new.resultat = 'conforme' and o.etat = 'en_reparation' then 'en_service'
      else o.etat end
  where o.id = new.objet_id;
  return new;
end $$;
drop trigger if exists registre_verifications_appliquer on public.registre_verifications;
create trigger registre_verifications_appliquer after insert on public.registre_verifications
  for each row execute function prive.registre_verification_appliquer();

/* ---------- 4. RLS : comme les autres tables d'ORBITE, seul le compte propriétaire lit et écrit ---------- */
alter table public.registre_verifications enable row level security;
drop policy if exists "proprio tout" on public.registre_verifications;
create policy "proprio tout" on public.registre_verifications for all to authenticated
  using (prive.est_proprietaire()) with check (prive.est_proprietaire());

-- Vérification après exécution (doit renvoyer 1 ligne, rowsecurity = true) :
--   select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename = 'registre_verifications';
-- Et les 3 colonnes ajoutées :
--   select table_name, column_name from information_schema.columns where table_schema = 'public'
--    and column_name in ('frequence_verification_jours', 'tag_ecrit_le', 'tag_numero_serie');
