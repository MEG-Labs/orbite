// Sauvegarde hebdomadaire dans le stockage privé « sauvegardes » (12 dernières conservées).
// Lot 47 : la liste des tables vient de la base (sauvegarde_inventaire, migration 20261226_sauvegarde_complete.sql) : une nouvelle
// table est sauvegardée d'office. Le fichier contient aussi le schéma complet (schema_sql) : il suffit à reconstruire la base.
// Restauration : outils/restaurer.mjs et docs/RESTAURATION.md.
import { admin, autorise, cors, json, cleJour, lireTout } from './commun.ts';

type Table = { nom: string; cle: string[] | null; colonnes: string[] };

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const sb = admin();
  if (!await autorise(req, sb)) return json({ erreur: 'non autorisé' }, 401);
  const { data: inv, error: eInv } = await sb.rpc('sauvegarde_inventaire');
  // Pas de sauvegarde partielle silencieuse : sans l'inventaire, on arrête et on le dit.
  if (eInv || !inv?.tables?.length) return json({ erreur: `Inventaire impossible (migration 20261226_sauvegarde_complete.sql faite?) : ${eInv?.message || 'vide'}` }, 500);
  const tables = inv.tables as Table[];
  const donnees: Record<string, unknown[]> = {};
  // Six tables à la fois : assez rapide sans surcharger l'API.
  const reste = [...tables], erreurs: string[] = [];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let t = reste.shift(); t; t = reste.shift()) {
      const { nom, cle } = t;
      const { data, error } = await lireTout(() => sb.from(nom).select('*'), cle || []);
      if (error) erreurs.push(`${nom} : ${error.message}`); else donnees[nom] = data!;
    }
  }));
  if (erreurs.length) return json({ erreur: erreurs.join(' · ') }, 500);
  const nom = `orbite-${cleJour(new Date())}.json`;
  const corps = JSON.stringify({ format: 2, genere_le: new Date().toISOString(), exclues: inv.exclues, inventaire: tables, sequences: inv.sequences || [], schema_sql: inv.schema_sql, tables: donnees });
  const { error } = await sb.storage.from('sauvegardes').upload(nom, new Blob([corps], { type: 'application/json' }), { upsert: true, contentType: 'application/json' });
  if (error) return json({ erreur: error.message }, 500);
  const { data: liste } = await sb.storage.from('sauvegardes').list('', { sortBy: { column: 'name', order: 'desc' }, limit: 100 });
  const vieux = (liste || []).filter(f => f.name.startsWith('orbite-')).slice(12).map(f => f.name);
  if (vieux.length) await sb.storage.from('sauvegardes').remove(vieux);
  return json({ fichier: nom, octets: corps.length, nb_tables: tables.length, supprimes: vieux.length, lignes: Object.fromEntries(Object.entries(donnees).map(([k, v]) => [k, v.length])) });
});
