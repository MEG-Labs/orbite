// ORBITE · Lot 54 : Réglages › Agenda › Tablette cuisine (page cuisine.html, fonction Supabase « cuisine »,
// migration supabase/migrations/20270102_tablette_cuisine.sql).
// Le jeton n'est jamais dans la table reglages (chargée avec ORBITE) : il se lit par la fonction cuisine_jeton, propriétaire seulement.
export function installerCuisine(c) {
  const { sb, esc, toast, reglage, ecrireReglage, S } = c;
  const adresse = j => new URL('cuisine.html', location.href.split('#')[0].split('?')[0]).href + '#jeton=' + j;
  const cals = () => (reglage('calendriers_ics') || []).map(x => x.nom);
  const contenu = () => {
    const choisis = reglage('cuisine_calendriers') || [], mots = reglage('cuisine_mots') || [], m = reglage('cuisine_meteo');
    return `<div class="reglage">
      <p>Agenda familial, transports et école sur une tablette au mur, sans session ORBITE. Dans Fully Kiosk, colle cette adresse dans <b>Web Content Settings › Start URL</b>.</p>
      <div id="cuiLien"><p class="aide">Lecture du lien…</p></div>
      <p class="aide">Toute personne qui a ce lien voit l’horaire de la famille et peut attribuer un transport. Renouveler le lien coupe l’ancien tout de suite.</p>
      <p><b>Calendriers affichés avec leur titre</b></p>
      <div class="rangee">${cals().map(n => `<label><input type="checkbox" data-cui-cal="${esc(n)}" ${choisis.includes(n) ? 'checked' : ''}> ${esc(n)}</label>`).join('') || '<span class="aide">Aucun calendrier importé.</span>'}</div>
      <p class="aide">Les autres calendriers n’apparaissent que comme « occupé », sans titre.</p>
      <label class="champ"><span>Mots qui masquent un titre (« Rendez-vous » s’affiche à la place)</span><textarea id="cuiMots" rows="4">${esc(mots.join(', '))}</textarea></label>
      <p class="aide">Séparés par des virgules. « dent* » couvre dentiste et dentaire; sans étoile, le mot exact. Accents et majuscules ignorés.</p>
      <div class="rangee"><button class="btn" id="cuiMotsOk">Enregistrer les mots</button></div>
      <div class="rangee"><label class="champ"><span>Ville pour la météo</span><input id="cuiVille" value="${esc(m?.ville || '')}" placeholder="Nom de la ville"></label><button class="btn" id="cuiVilleOk">Enregistrer la ville</button></div></div>`;
  };
  async function dessinerLien(v, jeton) {
    const z = v.querySelector('#cuiLien'); if (!z) return;
    if (jeton === undefined) {
      const { data, error } = await sb.rpc('cuisine_jeton', { p_geste: 'lire' });
      if (error) { z.innerHTML = `<p class="aide">${/cuisine_jeton/.test(error.message) ? 'Ce bloc demande la migration <code>20270102_tablette_cuisine.sql</code> (Supabase › SQL Editor).' : 'Lien illisible : ' + esc(error.message)}</p>`; return; }
      jeton = data;
    }
    z.innerHTML = jeton
      ? `<div class="rangee"><input readonly id="cuiAdr" value="${esc(adresse(jeton))}" aria-label="Adresse de la tablette"><button class="btn primaire" id="cuiCopier">Copier</button></div>
         <div class="rangee"><button class="btn" id="cuiNouveau">Renouveler le lien</button><button class="btn discret" id="cuiRetirer">Désactiver la tablette</button></div>`
      : '<div class="rangee"><button class="btn primaire" id="cuiNouveau">Créer le lien</button></div>';
    const geste = async (g, msg) => { const { data, error } = await sb.rpc('cuisine_jeton', { p_geste: g }); if (error) return toast('Échec : ' + error.message); toast(msg); dessinerLien(v, data || null); };
    // Deux touches pour ce qui coupe la tablette en place.
    const confirmer = (b, faire) => { if (b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Confirmer : la tablette sera coupée'; return; } b.disabled = true; faire(); };
    const q = s => z.querySelector(s);
    if (q('#cuiCopier')) q('#cuiCopier').onclick = async () => { try { await navigator.clipboard.writeText(q('#cuiAdr').value); toast('Adresse copiée'); } catch { q('#cuiAdr').select(); } };
    q('#cuiNouveau').onclick = e => jeton ? confirmer(e.target, () => geste('renouveler', 'Lien renouvelé : colle-le dans la tablette')) : geste('renouveler', 'Lien créé');
    if (q('#cuiRetirer')) q('#cuiRetirer').onclick = e => confirmer(e.target, () => geste('retirer', 'Tablette désactivée'));
  }
  const ecrire = async (cle, valeur, msg) => {
    if (!await ecrireReglage(cle, valeur)) return;
    const r = S.reglages.find(x => x.cle === cle); if (r) r.valeur = valeur; else S.reglages.push({ cle, valeur });
    toast(msg);
  };
  function brancher(v) {
    dessinerLien(v);
    v.querySelectorAll('[data-cui-cal]').forEach(x => x.onchange = () => ecrire('cuisine_calendriers', [...v.querySelectorAll('[data-cui-cal]:checked')].map(y => y.dataset.cuiCal), 'Calendriers de la tablette enregistrés'));
    v.querySelector('#cuiMotsOk').onclick = () => ecrire('cuisine_mots', [...new Set(v.querySelector('#cuiMots').value.split(/[,\n]/).map(x => x.trim()).filter(Boolean))], 'Mots enregistrés');
    v.querySelector('#cuiVilleOk').onclick = async e => {
      const nom = v.querySelector('#cuiVille').value.trim(), b = e.target;
      if (!nom) return ecrire('cuisine_meteo', {}, 'Météo retirée');
      b.disabled = true;
      try {
        const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(nom)}&count=10&language=fr`);
        const l = (await r.json()).results || [], x = l.find(y => y.country_code === 'CA') || l[0];
        if (!x) toast('Ville introuvable');
        else { await ecrire('cuisine_meteo', { ville: x.name, lat: x.latitude, lon: x.longitude }, `Météo : ${[x.name, x.admin1].filter(Boolean).join(', ')}`); v.querySelector('#cuiVille').value = x.name; }
      } catch { toast('Recherche de la ville impossible pour l’instant'); }
      b.disabled = false;
    };
  }
  return { contenu, brancher };
}
