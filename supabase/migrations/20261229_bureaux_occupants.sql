-- ORBITE · Lot 50 · Bureaux : occupants des locaux
-- À exécuter une fois dans Supabase › SQL Editor, AVANT de pousser le code (demande 20261228_bureaux.sql). Réexécutable.
-- Ne modifie aucun bureau existant.
--
--   bureaux.suivi          vrai : statut déclaré, jeton et carte (ma fiche, les IA). Faux : simple occupant d'un local, son nom sur
--                          le plan, sans statut (personne ne le tiendrait à jour).
--   bureaux_amenager()     accepte aussi « occupants » : crée ou réactive des bureaux, dans le même appel que les places.
alter table public.bureaux add column if not exists suivi boolean not null default true;
comment on column public.bureaux.suivi is 'Vrai : statut déclaré, jeton et carte. Faux : simple occupant du local.';

-- p = { "occupants": [{ "id", "personne_id", "role", "couleur", "suivi" }], "places": […], "meubles": […], "sieges": […] }
create or replace function public.bureaux_amenager(p jsonb) returns json
language plpgsql security invoker set search_path to 'public' as $$
declare no_ integer := 0; np integer := 0; nm integer := 0; ns integer := 0;
begin
  if not prive.est_proprietaire() then raise exception 'Accès refusé'; end if;
  if jsonb_array_length(coalesce(p -> 'occupants', '[]'::jsonb)) > 0 then
    insert into bureaux as b (id, personne_id, role, couleur, suivi, actif, ordre)
      select x.id, x.personne_id, x.role, coalesce(x.couleur, '#8a8578'), coalesce(x.suivi, false), true,
             (select coalesce(max(ordre), 0) from bureaux) + row_number() over ()
      from jsonb_to_recordset(p -> 'occupants') x(id uuid, personne_id uuid, role text, couleur text, suivi boolean)
    on conflict (personne_id) do update set actif = true, suivi = excluded.suivi, role = coalesce(b.role, excluded.role);
    get diagnostics no_ = row_count;
  end if;
  if jsonb_array_length(coalesce(p -> 'places', '[]'::jsonb)) > 0 then
    -- On libère d'abord, on place ensuite : un échange de locaux ne se heurte jamais à « une personne par local ».
    update bureaux b set local_id = null
      from jsonb_to_recordset(p -> 'places') x(id uuid, local_id uuid) where b.id = x.id and b.local_id is not null;
    update bureaux b set local_id = x.local_id
      from jsonb_to_recordset(p -> 'places') x(id uuid, local_id uuid) where b.id = x.id and x.local_id is not null;
    get diagnostics np = row_count;
  end if;
  if jsonb_array_length(coalesce(p -> 'meubles', '[]'::jsonb)) > 0 then
    insert into bureaux_meubles as m (id, etage_id, type, x, y, rotation, miroir, echelle, largeur, profondeur, couleur, ordre, actif)
      select x.id, x.etage_id, x.type, x.x, x.y, coalesce(x.rotation, 0), coalesce(x.miroir, false), coalesce(x.echelle, 1),
             x.largeur, x.profondeur, x.couleur, coalesce(x.ordre, 0), coalesce(x.actif, true)
      from jsonb_to_recordset(p -> 'meubles') x(id uuid, etage_id uuid, type text, x numeric, y numeric, rotation numeric, miroir boolean,
             echelle numeric, largeur numeric, profondeur numeric, couleur text, ordre integer, actif boolean)
    on conflict (id) do update set x = excluded.x, y = excluded.y, rotation = excluded.rotation, miroir = excluded.miroir, echelle = excluded.echelle,
      largeur = excluded.largeur, profondeur = excluded.profondeur, couleur = excluded.couleur, ordre = excluded.ordre, actif = excluded.actif;
    get diagnostics nm = row_count;
  end if;
  if jsonb_array_length(coalesce(p -> 'sieges', '[]'::jsonb)) > 0 then
    update bureaux_locaux l set siege_x = x.x, siege_y = x.y
      from jsonb_to_recordset(p -> 'sieges') x(id uuid, x numeric, y numeric) where l.id = x.id;
    get diagnostics ns = row_count;
  end if;
  return json_build_object('occupants', no_, 'places', np, 'meubles', nm, 'sieges', ns);
end $$;
revoke all on function public.bureaux_amenager(jsonb) from public, anon;
grant execute on function public.bureaux_amenager(jsonb) to authenticated;

select prive.journal_installer();
notify pgrst, 'reload schema';

-- Vérification : une ligne « suivi » attendue.
select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = 'bureaux' and column_name = 'suivi';
