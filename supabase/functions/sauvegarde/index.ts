// Sauvegarde hebdomadaire de toutes les tables dans le stockage privé « sauvegardes » (12 dernières conservées).
import { admin, autorise, cors, json, cleJour } from './commun.ts';

const TABLES = ['actions', 'projets', 'domaines', 'personnes', 'participations', 'vehicules', 'entretiens', 'interventions', 'interventions_entretiens',
  'livres', 'achats', 'abonnements', 'trajets', 'routines', 'notes', 'budget_lignes', 'regles_classement', 'unites', 'postes', 'postes_titulaires', 'reglages', 'journal_jours', 'cahiers',
  // Lot 17 : registre des objets (ignorées tant que la migration 20261201_registre_objets.sql n'est pas faite).
  'divisions', 'registre_familles', 'registre_compteurs', 'registre_objets', 'liens_objets', 'registre_proprietaires_historique',
  // Lot 18 : point projets du lundi.
  'projets_points', 'projets_points_semaines',
  // Lot 19 : décorations attribuables (ignorées tant que la migration 20261203_decorations.sql n'est pas faite).
  'decorations_attributions', 'decorations_compteurs'];
const FACULTATIVES = new Set(['divisions', 'registre_familles', 'registre_compteurs', 'registre_objets', 'liens_objets', 'registre_proprietaires_historique', 'projets_points', 'projets_points_semaines',
  'decorations_attributions', 'decorations_compteurs']);

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const sb = admin();
  if (!await autorise(req, sb)) return json({ erreur: 'non autorisé' }, 401);
  const donnees: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    const { data, error } = await sb.from(t).select('*');
    if (error && FACULTATIVES.has(t)) continue;
    if (error) return json({ erreur: `${t} : ${error.message}` }, 500);
    donnees[t] = data;
  }
  const nom = `orbite-${cleJour(new Date())}.json`;
  const corps = JSON.stringify({ genere_le: new Date().toISOString(), tables: donnees });
  const { error } = await sb.storage.from('sauvegardes').upload(nom, new Blob([corps], { type: 'application/json' }), { upsert: true, contentType: 'application/json' });
  if (error) return json({ erreur: error.message }, 500);
  const { data: liste } = await sb.storage.from('sauvegardes').list('', { sortBy: { column: 'name', order: 'desc' }, limit: 100 });
  const vieux = (liste || []).filter(f => f.name.startsWith('orbite-')).slice(12).map(f => f.name);
  if (vieux.length) await sb.storage.from('sauvegardes').remove(vieux);
  return json({ fichier: nom, octets: corps.length, supprimes: vieux.length });
});
