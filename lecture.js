// ORBITE · Lot 47 : lecture complète d'une table.
// L'API Supabase renvoie au plus 1000 lignes par requête, sans erreur ni avertissement. tout() lit par pages de 1000, dans un
// ordre stable (la clé départage les égalités), jusqu'à la fin ou jusqu'à « max » lignes.
//   tout(() => sb.from('actions').select('*').order('cree_le'))
//   tout(() => sb.from('reglages').select('*'), { cle: ['cle'] })
// « faire » doit recréer la requête à chaque appel. Réponse : { data, error }, comme Supabase.
export const PAGE = 1000;
export async function tout(faire, { cle = ['id'], max = Infinity } = {}) {
  const lignes = [];
  while (lignes.length < max) {
    let q = faire();
    for (const k of cle) q = q.order(k);
    const n = Math.min(PAGE, max - lignes.length);
    const { data, error } = await q.range(lignes.length, lignes.length + n - 1);
    if (error) return { data: null, error };
    lignes.push(...data);
    if (data.length < n) break;
  }
  return { data: lignes, error: null };
}

// Lot 48 : une table facultative absente (migration pas encore faite) donne null. Toute autre erreur, une panne réseau surtout,
// est conservée : avant, elle vidait le module à l'écran comme si la migration manquait.
const absente = e => ['42P01', 'PGRST205', 'PGRST202'].includes(e?.code) || /does not exist|schema cache/i.test(e?.message || '');
export const facultative = r => r.error && absente(r.error) ? { data: null, error: null } : r;
export { absente };
