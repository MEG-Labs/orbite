// ORBITE · Lot 16 : plusieurs compagnies par personne (migration supabase/migrations/20261130_compagnies_domaines_multiples.sql).
// Table `personnes_compagnies` : une ligne par compagnie d’une personne, avec son département DANS cette compagnie;
// une seule ligne « principale ». La base recopie la principale dans personnes.compagnie_id / departement_id, donc tout
// le code qui lit encore ces deux colonnes voit la compagnie principale.
// Dans la fiche d’une personne : « Compagnie principale », « Département », « Poste » (inchangés), puis
// « Autres compagnies » : autant de lignes compagnie + département que nécessaire.
// Les fiches de contact des compagnies (nature Organisation) ne sont pas concernées.
// Avant la migration (table absente), tout se comporte comme avant : une seule compagnie.
export function installerLot16(c) {
  const { sb, S, esc, parId } = c;

  const actif = () => Array.isArray(S.liensCies);

  // Compagnies d’une personne : [{ compagnie_id, departement_id, principale }], la principale en premier.
  function liens(p) {
    if (!p?.id && !p?.compagnie_id && !p?.departement_id) return [];
    const l = actif() && p.id ? S.liensCies.filter(x => x.personne_id === p.id) : [];
    if (l.length) return l.slice().sort((a, b) => (b.principale - a.principale) || String(a.cree_le).localeCompare(String(b.cree_le)));
    const cie = p.compagnie_id || (p.departement_id ? c.compagnieDe(p.departement_id)?.id : null);
    return cie ? [{ compagnie_id: cie, departement_id: p.departement_id || null, principale: true }] : [];
  }
  const ids = p => liens(p).map(x => x.compagnie_id);
  // « A (Dép.) · B » : pour les listes et la carte.
  function libelle(p, { departements = true } = {}) {
    return liens(p).map(x => {
      const cie = parId(S.unites, x.compagnie_id)?.nom || 'Compagnie retirée', dep = departements && x.departement_id ? parId(S.unites, x.departement_id)?.nom : null;
      return dep ? `${cie} (${dep})` : cie;
    }).join(' · ');
  }

  /* ---------- Fiche d’une personne : bloc « Autres compagnies » ---------- */
  const departementsDe = cie => S.unites.filter(u => u.categorie !== 'Organisation' && cie && c.compagnieDe(u.id)?.id === cie).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const optsCies = val => `<option value="">— Compagnie</option>` + c.compagnies().concat(S.unites.filter(u => u.id === val && u.actif === false))
    .map(u => `<option value="${u.id}" ${u.id === val ? 'selected' : ''}>${esc(u.nom)}</option>`).join('');
  const optsDeps = (cie, val) => `<option value="">— Département</option>` + departementsDe(cie).map(u => `<option value="${u.id}" ${u.id === val ? 'selected' : ''}>${esc(u.nom)}</option>`).join('');

  function blocAutres(p) {
    if (!actif()) return '';
    return `<div class="champ large autres-cies" data-autres-cies ${p.nature === 'Organisation' ? 'hidden' : ''}>
      <span>Autres compagnies (département dans chacune)</span>
      <div class="lignes-cies"></div>
      <button type="button" class="btn discret" data-ac-ajout>＋ Autre compagnie</button>
    </div>`;
  }

  function brancher(d, p) {
    const bloc = d.querySelector('[data-autres-cies]'); if (!bloc) return;
    const f = d.querySelector('form'), cont = bloc.querySelector('.lignes-cies');
    // État : les compagnies non principales (la principale reste dans les champs habituels).
    const etat = liens(p).filter(x => !x.principale).map(x => ({ compagnie_id: x.compagnie_id, departement_id: x.departement_id }));
    bloc._etat = etat;
    const rendreLignes = () => {
      cont.innerHTML = etat.map((x, i) => `<div class="rangee-cie" data-i="${i}">
        <select data-ac-cie aria-label="Compagnie ${i + 2}">${optsCies(x.compagnie_id)}</select>
        <select data-ac-dep aria-label="Département dans cette compagnie">${optsDeps(x.compagnie_id, x.departement_id)}</select>
        <button type="button" class="btn discret" data-ac-suppr aria-label="Retirer cette compagnie">✕</button></div>`).join('')
        || '<span class="aide">Aucune autre compagnie.</span>';
      cont.querySelectorAll('.rangee-cie').forEach(r => {
        const i = +r.dataset.i;
        r.querySelector('[data-ac-cie]').onchange = e => { etat[i].compagnie_id = e.target.value || null; etat[i].departement_id = null; rendreLignes(); f.dispatchEvent(new Event('change')); };
        r.querySelector('[data-ac-dep]').onchange = e => { etat[i].departement_id = e.target.value || null; f.dispatchEvent(new Event('change')); };
        r.querySelector('[data-ac-suppr]').onclick = () => { etat.splice(i, 1); rendreLignes(); f.dispatchEvent(new Event('change')); };
      });
    };
    bloc.querySelector('[data-ac-ajout]').onclick = () => { etat.push({ compagnie_id: null, departement_id: null }); rendreLignes(); cont.querySelector('.rangee-cie:last-child [data-ac-cie]')?.focus(); };
    const nat = f.elements.nature; if (nat) nat.addEventListener('change', () => { bloc.hidden = nat.value === 'Organisation'; });
    rendreLignes();
  }

  // Compagnies telles qu’elles sont saisies dans le formulaire (aperçu de la carte).
  function lire(d) {
    const f = d.querySelector('form'), bloc = d.querySelector('[data-autres-cies]');
    const cie = f.elements.compagnie_id?.value, dep = f.elements.departement_id?.value || null;
    const out = [], vus = new Set();
    if (cie && cie !== '__nouvelle') { out.push({ compagnie_id: cie, departement_id: dep, principale: true }); vus.add(cie); }
    (bloc?._etat || []).forEach(x => { if (x.compagnie_id && !vus.has(x.compagnie_id)) { vus.add(x.compagnie_id); out.push({ ...x, principale: !out.length }); } });
    return out;
  }

  // Enregistre toutes les compagnies de la personne (après l’enregistrement de la personne). Retourne un message d’erreur ou null.
  async function enregistrer(d, idPers, ligne) {
    if (!actif() || ligne.nature === 'Organisation' || !idPers) return null;
    const bloc = d.querySelector('[data-autres-cies]');
    const voulus = [], vus = new Set();
    let principale = ligne.compagnie_id || (ligne.departement_id ? c.compagnieDe(ligne.departement_id)?.id : null);
    if (principale) { voulus.push({ personne_id: idPers, compagnie_id: principale, departement_id: ligne.departement_id || null, principale: true }); vus.add(principale); }
    (bloc?._etat || []).forEach(x => {
      if (!x.compagnie_id || vus.has(x.compagnie_id)) return;
      vus.add(x.compagnie_id);
      voulus.push({ personne_id: idPers, compagnie_id: x.compagnie_id, departement_id: x.departement_id || null, principale: !voulus.length });
    });
    // Mise à jour par différence (jamais « tout effacer puis tout réinsérer ») : si une étape échoue (réseau, compagnie
    // retirée entre-temps), les liens voulus déjà présents restent en place. Les retraits passent en dernier.
    const lu = await sb.from('personnes_compagnies').select('id, compagnie_id, departement_id, principale').eq('personne_id', idPers);
    if (lu.error) return lu.error.message;
    const existants = lu.data || [];
    if (!existants.length && !voulus.length) return null;
    const parCie = new Map(existants.map(x => [x.compagnie_id, x])), voulu = new Map(voulus.map(v => [v.compagnie_id, v]));
    // 1. La principale qui change perd d’abord son statut (une seule principale par personne : index unique).
    for (const x of existants.filter(x => x.principale && !voulu.get(x.compagnie_id)?.principale)) {
      const r = await sb.from('personnes_compagnies').update({ principale: false }).eq('id', x.id);
      if (r.error) return r.error.message;
    }
    // 2. Liens gardés : département ou statut mis à jour; liens nouveaux : ajoutés.
    for (const v of voulus) {
      const x = parCie.get(v.compagnie_id);
      const r = !x ? await sb.from('personnes_compagnies').insert(v)
        : (x.departement_id || null) !== v.departement_id || !!x.principale !== v.principale
          ? await sb.from('personnes_compagnies').update({ departement_id: v.departement_id, principale: v.principale }).eq('id', x.id) : null;
      if (r?.error) return r.error.message;
    }
    // 3. Liens retirés du formulaire.
    const retires = existants.filter(x => !voulu.has(x.compagnie_id)).map(x => x.id);
    if (retires.length) { const r = await sb.from('personnes_compagnies').delete().in('id', retires); if (r.error) return r.error.message; }
    return null;
  }

  return { actif, liens, ids, libelle, blocAutres, brancher, lire, enregistrer };
}
