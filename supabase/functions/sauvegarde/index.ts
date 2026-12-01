// Sauvegarde hebdomadaire de toutes les tables dans le stockage privé « sauvegardes » (12 dernières conservées).
import { admin, autorise, cors, json, cleJour } from './commun.ts';

// Toutes les tables de données d'ORBITE. Volontairement exclues : secrets_serveur (clés serveur), proprietaire (compte),
// push_abonnements (appareils, recréés en réactivant les notifications), rappels_envoyes (journal technique des envois).
// ⚠ Une nouvelle table ajoutée par une migration doit être ajoutée ici (et dans FACULTATIVES tant que la migration peut
//   ne pas être faite).
const TABLES = ['actions', 'projets', 'domaines', 'personnes', 'participations', 'vehicules', 'entretiens', 'interventions', 'interventions_entretiens',
  'livres', 'achats', 'abonnements', 'trajets', 'routines', 'notes', 'budget_lignes', 'regles_classement', 'unites', 'postes', 'postes_titulaires', 'reglages', 'journal_jours', 'cahiers',
  // Lot 11 : séances de chrono (feuille de temps) · lot 11 : bacs à sable · lot 13 : cafés · lot 16 : compagnies des personnes.
  'seances', 'bacs_sable', 'bacs_sable_historique', 'cafes', 'personnes_compagnies',
  // Lot 17 : registre des objets (ignorées tant que la migration 20261201_registre_objets.sql n'est pas faite).
  'divisions', 'registre_familles', 'registre_compteurs', 'registre_objets', 'liens_objets', 'registre_proprietaires_historique',
  // Lot 18 : point projets du lundi.
  'projets_points', 'projets_points_semaines',
  // Lot 19 : décorations attribuables (ignorées tant que la migration 20261203_decorations.sql n'est pas faite).
  'decorations_attributions', 'decorations_compteurs',
  // Lot 19 v3 : insignes de fonction (ignorées tant que la migration 20261205_decorations_v3.sql n'est pas faite).
  'insignes_fonction', 'insignes_compteurs'];
const FACULTATIVES = new Set(['seances', 'bacs_sable', 'bacs_sable_historique', 'cafes', 'personnes_compagnies',
  'divisions', 'registre_familles', 'registre_compteurs', 'registre_objets', 'liens_objets', 'registre_proprietaires_historique', 'projets_points', 'projets_points_semaines',
  'decorations_attributions', 'decorations_compteurs', 'insignes_fonction', 'insignes_compteurs']);
// Clé primaire des tables qui n'ont pas de colonne id : sert à lire chaque table page par page dans un ordre stable.
const CLES: Record<string, string[]> = {
  interventions_entretiens: ['intervention_id', 'entretien_id'], postes_titulaires: ['poste_id', 'personne_id'], reglages: ['cle'],
  journal_jours: ['date'], registre_compteurs: ['famille_id', 'division_id'], projets_points_semaines: ['semaine'], decorations_compteurs: ['annee'], insignes_compteurs: ['annee'],
};
// L'API renvoie au plus 1000 lignes par requête (réglage « Max rows ») sans signaler d'erreur : on lit donc par pages.
const PAGE = 1000;

async function lireTable(sb: ReturnType<typeof admin>, t: string) {
  const lignes: unknown[] = [];
  for (let debut = 0; ; debut += PAGE) {
    let q = sb.from(t).select('*');
    for (const k of CLES[t] || ['id']) q = q.order(k, { ascending: true });
    const { data, error } = await q.range(debut, debut + PAGE - 1);
    if (error) return { error };
    lignes.push(...(data || []));
    if (!data || data.length < PAGE) return { data: lignes };
  }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const sb = admin();
  if (!await autorise(req, sb)) return json({ erreur: 'non autorisé' }, 401);
  const donnees: Record<string, unknown[]> = {};
  const absentes: string[] = [];
  for (const t of TABLES) {
    const { data, error } = await lireTable(sb, t);
    if (error && FACULTATIVES.has(t)) { absentes.push(t); continue; }
    if (error) return json({ erreur: `${t} : ${error.message}` }, 500);
    donnees[t] = data!;
  }
  const nom = `orbite-${cleJour(new Date())}.json`;
  const corps = JSON.stringify({ genere_le: new Date().toISOString(), tables: donnees, tables_absentes: absentes });
  const { error } = await sb.storage.from('sauvegardes').upload(nom, new Blob([corps], { type: 'application/json' }), { upsert: true, contentType: 'application/json' });
  if (error) return json({ erreur: error.message }, 500);
  const { data: liste } = await sb.storage.from('sauvegardes').list('', { sortBy: { column: 'name', order: 'desc' }, limit: 100 });
  const vieux = (liste || []).filter(f => f.name.startsWith('orbite-')).slice(12).map(f => f.name);
  if (vieux.length) await sb.storage.from('sauvegardes').remove(vieux);
  return json({ fichier: nom, octets: corps.length, supprimes: vieux.length, lignes: Object.fromEntries(Object.entries(donnees).map(([k, v]) => [k, v.length])), tables_absentes: absentes });
});
