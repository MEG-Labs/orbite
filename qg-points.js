// ORBITE · Lot 53 : points électriques du QG du Centre (migration supabase/migrations/20270101_qg_points.sql).
//
//   Local → point (015-P03) → circuit (PP-14) → panneau. Onglet « Points électriques » de qg.js, qui prête ses aides (h).
//   Le numéro d'un point est attribué par la base, définitif. Le circuit, lui, peut changer : l'étiquette est alors à réimprimer.
//   Tournée : un disjoncteur coupé, on touche les points morts. Le relevé en cours est gardé sur l'appareil (localStorage)
//   jusqu'à « Terminer », pour survivre à une fermeture. Il faut le réseau pour ajouter un point ou enregistrer.
import { etiquettesPoints, telechargerBlob } from './etiquette.js';

export const TYPES = { P: 'Prise', L: 'Luminaire', I: 'Interrupteur', C: 'Chauffage', T: 'Thermostat', E: 'Appareil branché en direct', D: 'Détecteur de fumée', R: 'Prise réseau', V: 'Caméra' };
const FACULTATIF = 'RVD';                       // réseau, caméra, détecteur à piles : pas de circuit exigé
const COMMANDE = { I: 'LPE', T: 'CE' };         // ce qu'un contrôle peut commander
const SANS_CIRCUIT = { R: 'RÉSEAU', V: 'CAMÉRA', D: 'DÉTECTEUR' };
const PAGES = [['plan', 'Plan'], ['tournee', 'Tournée'], ['liste', 'Liste'], ['etiquettes', 'Étiquettes'], ['verifier', 'À vérifier']];
const SENSIBLE = /frigo|r[ée]frig|cong[ée]l|pompe|sump|septique|logement|g[ée]n[ée]ratrice|hydro/i;
const CLE = 'orbite-qg-tournee';
const MSG = 'Cette section demande sa migration : dans Supabase › SQL Editor, exécute <code>supabase/migrations/20270101_qg_points.sql</code>, puis recharge ORBITE.';

export function installerPoints(h) {
  const { S, sb, esc, toast, parId, norm } = h;
  const F = { page: 'plan', zoom: null, choisi: null, pose: null, deplace: null, circuit: null, q: '', local: '', toutes: false };
  let T = null; // tournée en cours : { circuit, morts: Set }
  try { const x = JSON.parse(localStorage.getItem(CLE) || 'null'); if (x?.circuit) { T = { circuit: x.circuit, morts: new Set(x.morts || []) }; F.page = 'tournee'; } } catch { /* stockage indisponible */ }
  const garder = () => { try { if (T) localStorage.setItem(CLE, JSON.stringify({ circuit: T.circuit, morts: [...T.morts] })); else localStorage.removeItem(CLE); } catch { /* idem */ } };

  /* ---------- Lecture ---------- */
  const pret = () => Array.isArray(S.qgPoints) && Array.isArray(S.qgPointsCircuits);
  const localDe = p => parId(S.qgLocaux, p.local_id);
  const num = p => `${h.court(localDe(p))}-${p.type}${String(p.numero).padStart(2, '0')}`;
  const points = () => pret() ? S.qgPoints.filter(p => p.actif && localDe(p)?.actif).map(p => ({ p, n: num(p) })).sort((a, b) => a.n.localeCompare(b.n, 'fr')).map(x => x.p) : [];
  const trouver = id => id && points().find(p => p.id === id);
  // Un lien vers un disjoncteur retiré du panneau ne compte plus.
  const circuitsDuPoint = p => S.qgPointsCircuits.filter(x => x.point_id === p.id).sort((a, b) => a.rang - b.rang).map(x => h.tous().find(o => o.k.id === x.circuit_id)).filter(Boolean);
  const code = ({ p, d, k }) => `${p.code || h.nomP(p).slice(0, 4).toUpperCase()}-${d.position_debut}${d.position_fin ? '/' + d.position_fin : ''}${h.circuits(d).length > 1 ? k.cote : ''}`;
  const pointsDuCircuit = k => { const ids = new Set(S.qgPointsCircuits.filter(x => x.circuit_id === k.id).map(x => x.point_id)); return points().filter(p => ids.has(p.id)); };
  const exige = p => !FACULTATIF.includes(p.type);
  const orphelin = p => exige(p) && !circuitsDuPoint(p).length;
  const droite = p => { const K = circuitsDuPoint(p); return K.length ? K.map(code) : [SANS_CIRCUIT[p.type] || '?']; };
  const texteEtiquette = p => [num(p), ...droite(p)].join(' ');
  const aImprimer = p => p.etiquette !== texteEtiquette(p) && !orphelin(p);

  /* ---------- Rendu ---------- */
  function html() {
    if (!pret()) return `<section class="bloc"><div class="vide">${MSG}</div></section>`;
    if (T && !h.tous().some(o => o.k.id === T.circuit)) { T = null; garder(); }
    return `<div class="outils"><div class="onglets" role="group" aria-label="Points électriques">${PAGES.map(([k, l]) => `<button type="button" data-pt-page="${k}" aria-pressed="${k === F.page}">${l}</button>`).join('')}</div></div>${{ plan, tournee, liste, etiquettes, verifier }[F.page]()}`;
  }
  const etage = () => { const E = h.etages(); return parId(E, S.filtres.qgEtage) || E.find(e => e.nom === 'Rez-de-chaussée') || E[0]; };
  const locauxIci = e => h.locaux().filter(l => l.etage_id === e.id && l.points);
  const barreEtages = e => `<div class="outils"><div class="onglets" role="group" aria-label="Étage">${h.etages().map(x => `<button type="button" data-pt-etage="${x.id}" aria-pressed="${x.id === e.id}">${esc(x.nom)}</button>`).join('')}</div>${F.zoom ? '<button type="button" class="btn" data-pt-tout>Voir tout l’étage</button>' : ''}</div>`;
  const barrePose = t => `<div class="outils qg-types"><span>${t}</span>${Object.entries(TYPES).map(([k, l]) => `<button type="button" class="btn" data-pt-pose="${k}" aria-pressed="${F.pose === k}" title="${l}" aria-label="${l}">${k}</button>`).join('')}</div>${F.pose ? `<p class="qg-consigne" role="status">Touche le plan à l’endroit exact : <b>${TYPES[F.pose].toLowerCase()}</b>.</p>` : F.deplace ? `<p class="qg-consigne" role="status">Touche le nouvel emplacement de ${num(trouver(F.deplace))}, dans le même local.</p>` : ''}`;
  function carte(e) {
    const L = locauxIci(e), z = F.zoom && L.find(l => l.id === F.zoom);
    let b = e.cadre.split(' ').map(Number);
    if (z) { const X = z.points.map(p => +p[0]), Y = z.points.map(p => -p[1]), m = 1.6; b = [Math.min(...X) - m, Math.min(...Y) - m, Math.max(...X) - Math.min(...X) + 2 * m, Math.max(...Y) - Math.min(...Y) + 2 * m]; }
    const r = Math.max(.42, Math.min(b[2], b[3] * 1.4) * (z ? .036 : .0145)), t = e.trace || {};
    return `<svg class="qg-plan qg-pts ${F.pose || F.deplace ? 'pose' : ''}" viewBox="${b.join(' ')}" role="group" aria-label="Points : ${esc(e.nom)}" data-pt-carte style="--qg-t:${+e.taille_texte * .85}px;--qg-r:${r}px">
      ${['b', 'o', 'p', 'f', 'm'].map(k => h.chemin(t, k)).join('')}
      ${[...L].sort((x, y) => (y.surface_pi2 || 0) - (x.surface_pi2 || 0)).map(l => `<polygon points="${h.contour(l)}" data-pt-local="${l.id}" class="${l === z ? 'choisi' : ''}"/>`).join('')}
      ${z ? '' : L.filter(l => l.etiquette_x != null).map(l => `<text x="${+l.etiquette_x}" y="${+l.etiquette_y}" class="fond">${esc(h.court(l))}</text>`).join('')}
      ${points().filter(p => localDe(p).etage_id === e.id).map(p => {
        const etat = T ? (T.morts.has(p.id) ? 'mort' : S.qgPointsCircuits.some(x => x.point_id === p.id && x.circuit_id === T.circuit) ? 'lie' : '') : F.choisi === p.id ? 'choisi' : '';
        return `<g class="qg-pt ${orphelin(p) ? 'sans' : ''} ${etat}" data-pt="${p.id}" tabindex="0" role="button" ${T ? `aria-pressed="${T.morts.has(p.id)}"` : ''} aria-label="${num(p)}, ${TYPES[p.type]}"><circle cx="${+p.x}" cy="${+p.y}" r="${r * 1.7}" class="cible"/><circle cx="${+p.x}" cy="${+p.y}" r="${r}" class="rond"/><text x="${+p.x}" y="${+p.y + r * .44}">${p.type}</text></g>`; }).join('')}</svg>`;
  }
  const legende = () => `<p class="qg-legende">${Object.entries(TYPES).map(([k, l]) => `<span><b>${k}</b> ${l}</span>`).join('')}<span class="qg-off">Pointillé rouge : sans circuit</span></p>`;
  const etq = p => `<div class="qg-etq"><b>${num(p)}</b><i>${droite(p).map(esc).join('<br>')}</i></div>`;
  function plan() {
    const e = etage(); if (!e) return '<section class="bloc"><div class="vide">Aucun plan chargé.</div></section>';
    return `${barreEtages(e)}${barrePose('Ajouter :')}<div class="qg-corps"><div>${carte(e)}${legende()}</div>${fiche()}</div>`;
  }
  function fiche() {
    const p = trouver(F.choisi);
    if (!p) {
      const l = F.zoom && parId(S.qgLocaux, F.zoom), X = l ? points().filter(q => q.local_id === l.id) : [];
      return `<section class="bloc qg-fiche"><h2>${l ? `${esc(h.court(l))} ${esc(h.nomL(l))}` : 'Choisis un local'}</h2>${l ? X.length ? `<ul class="qg-liste">${X.map(ligne).join('')}</ul>` : '<p class="qg-aide">Aucun point. Choisis un type au-dessus du plan, puis touche l’endroit exact.</p>' : '<p class="qg-aide">Touche une pièce du plan pour l’agrandir.</p>'}</section>`;
    }
    const K = circuitsDuPoint(p), cibles = S.qgPointsCommandes.filter(x => x.controle_id === p.id).map(x => trouver(x.cible_id)).filter(Boolean), par = S.qgPointsCommandes.filter(x => x.cible_id === p.id).map(x => trouver(x.controle_id)).filter(Boolean);
    const lien = q => `<button type="button" class="qg-lien" data-pt-voir="${q.id}">${num(q)} ${esc(q.description || TYPES[q.type])}</button>`;
    return `<section class="bloc qg-fiche"><p class="qg-num">${num(p)}</p><h2>${TYPES[p.type]}</h2><p>${esc(p.description || 'Sans description')}. ${esc(h.nomL(localDe(p)))}.</p>
      <h3>Circuit</h3>${K.length ? K.map((o, i) => `<p>${K.length > 1 ? (i ? 'Bas : ' : 'Haut : ') : ''}<button type="button" class="qg-lien" data-circuit="${o.k.id}"><b>${esc(code(o))}</b> ${esc(h.libCircuit(o.k))}</button>${o.k.amperage ? `, ${o.k.amperage} A` : ''} <span class="qg-v ${o.k.statut_verification}">${h.VERIF[o.k.statut_verification]}</span></p>`).join('') : `<p class="${exige(p) ? 'qg-off' : 'qg-aide'}">${exige(p) ? 'Aucun. Relie-le avec « Modifier », ou pendant une tournée.' : 'Facultatif pour ce type.'}</p>`}
      ${cibles.length ? `<h3>Commande</h3><p>${cibles.map(lien).join('<br>')}</p>` : ''}${par.length ? `<h3>Commandé par</h3><p>${par.map(lien).join('<br>')}</p>` : ''}
      <h3>Étiquette</h3>${etq(p)}<p class="qg-aide">${orphelin(p) ? 'À imprimer une fois le circuit connu.' : aImprimer(p) ? (p.etiquette ? 'À réimprimer : le circuit a changé.' : 'Pas encore imprimée.') : 'Imprimée.'}</p>
      <div class="qg-boutons"><button type="button" class="btn primaire" data-pt-modifier="${p.id}">Modifier</button><button type="button" class="btn" data-pt-deplacer="${p.id}">Déplacer</button><button type="button" class="btn" data-pt-fermer>Tout le local</button></div></section>`;
  }
  const ligne = p => { const K = circuitsDuPoint(p); return `<li><button type="button" data-pt-voir="${p.id}"><span class="qg-num">${num(p)}</span><span>${esc(TYPES[p.type])}${p.description ? ', ' + esc(p.description) : ''} <span class="${orphelin(p) ? 'qg-off' : 'qg-num'}">${K.length ? K.map(o => esc(code(o))).join(', ') : orphelin(p) ? 'sans circuit' : ''}</span></span></button></li>`; };
  const optCircuits = v => h.opt('', 'Aucun', !v) + h.tous().map(o => h.opt(o.k.id, `${code(o)} ${h.libCircuit(o.k)}`, o.k.id === v)).join('');

  /* ---------- Tournée ---------- */
  const circuitChoisi = () => { const A = h.tous(); return A.find(o => o.k.id === F.circuit) || A.find(o => o.k.statut_verification !== 'verifie') || A[0]; };
  function tournee() {
    if (!T) {
      const o = circuitChoisi(); if (!o) return '<section class="bloc"><div class="vide">Aucun circuit. Commence par l’onglet Panneaux.</div></section>';
      const X = pointsDuCircuit(o.k), H = S.qgTournees.filter(t => t.circuit_id === o.k.id).sort((a, b) => b.cree_le.localeCompare(a.cree_le))[0];
      return `<p class="qg-aide">Une tournée = un disjoncteur. Tu le coupes, tu fais le tour, et tu touches chaque point mort sur le plan.</p>
        <section class="bloc qg-fiche"><label class="champ large"><span>Disjoncteur à couper</span><select data-pt-circuit>${h.tous().map(x => h.opt(x.k.id, `${code(x)} ${h.libCircuit(x.k)}${x.k.statut_verification === 'verifie' ? '' : ' (' + h.VERIF[x.k.statut_verification].toLowerCase() + ')'}`, x === o)).join('')}</select></label>
        <h2>${esc(code(o))}, ${esc(h.libCircuit(o.k))}</h2><p>${X.length ? `Déjà reliés : ${X.map(num).join(', ')}.` : 'Aucun point relié pour l’instant.'}${H ? ` Dernière tournée : ${h.jourDate(h.cleJour(H.cree_le))}.` : ''}</p>
        ${SENSIBLE.test(o.k.description || '') ? '<p class="qg-avis">Ce circuit touche un appareil sensible, le logement ou l’alimentation. Préviens et limite la durée.</p>' : ''}
        <p class="qg-aide">Teste chaque prise avec un vérificateur, haut et bas. N’ouvre ni boîte ni plinthe. Garde ton cellulaire sur les données : le Wi-Fi peut tomber.</p>
        <button type="button" class="btn primaire" data-pt-debut="${o.k.id}">J’ai coupé ${esc(code(o))}, commencer</button></section>`;
    }
    const o = h.tous().find(x => x.k.id === T.circuit), e = etage(), n = T.morts.size;
    return `<div class="qg-avis qg-calme" role="status"><b>${esc(code(o))} est coupé.</b> Touche les points morts : ils deviennent verts. ${n} trouvé${n > 1 ? 's' : ''}.</div>${barreEtages(e)}${barrePose('Point absent du plan ? Ajoute-le :')}${carte(e)}
      <p class="qg-aide">Contour bleu : relié à ${esc(code(o))} jusqu’ici. Touche une pièce pour l’agrandir.</p>
      <div class="qg-boutons"><button type="button" class="btn primaire" data-pt-finir>Terminer la tournée</button><button type="button" class="btn" data-pt-abandon>Abandonner</button></div>`;
  }
  function finir() {
    const o = h.tous().find(x => x.k.id === T.circuit), M = [...T.morts].map(trouver).filter(Boolean), a = p => circuitsDuPoint(p), lie = p => a(p).some(x => x.k.id === o.k.id);
    const plus = M.filter(p => !lie(p)), moins = pointsDuCircuit(o.k).filter(p => !T.morts.has(p.id)), autres = plus.filter(p => a(p).length);
    const d = h.dialogue(`<form>${h.entete(`Résultat, ${code(o)}`)}<div class="corps"><dl class="champ large qg-dl"><dt>Morts</dt><dd>${M.map(num).join(', ') || 'aucun'}</dd><dt>Nouveaux liens</dt><dd>${plus.map(num).join(', ') || 'aucun'}</dd><dt>Encore sous tension</dt><dd class="${moins.length ? 'qg-off' : ''}">${moins.length ? moins.map(num).join(', ') + ' : ces points perdront ce circuit' : 'aucun'}</dd></dl>
      ${autres.map(p => { const seul = a(p).length === 1; return p.type === 'P' && seul ? h.champ(`${num(p)} était relié à ${esc(code(a(p)[0]))}`, `<select name="autre-${p.id}">${h.opt('non', 'Toute la prise est morte : remplacer', true)}${h.opt('oui', 'Une seule moitié est morte : garder les deux')}</select>`, 1) : `<p class="champ large">${num(p)} était relié à ${a(p).map(x => esc(code(x))).join(', ')} : il sera déplacé.</p>`; }).join('')}
      ${h.champ('Libellé du circuit', `<input name="description" maxlength="200" value="${esc(o.k.description)}">`, 1)}<p class="champ large qg-aide">Le circuit sera marqué « Vérifié ». Pense à remettre le disjoncteur à ON.</p></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Continuer la tournée</button><button type="submit" class="btn primaire" ${M.length ? '' : 'disabled'}>Enregistrer</button></div></form>`, async fd => {
      const ok = await h.ecrire(sb.rpc('qg_tournee_terminer', { p: { circuit_id: o.k.id, description: h.txt(fd, 'description'), morts: M.map(p => p.id), moities: autres.filter(p => fd.get('autre-' + p.id) === 'oui').map(p => p.id) } }), `${code(o)} vérifié : ${M.length} point${M.length > 1 ? 's' : ''}`);
      if (!ok) return false;
      T = null; garder(); F.pose = null; F.zoom = null; F.circuit = null; h.dessiner(); return true;
    });
    if (!M.length) d.querySelector('.corps').insertAdjacentHTML('beforeend', '<p class="champ large qg-off">Aucun point mort : rien à enregistrer. Si le circuit n’alimente vraiment rien, abandonne la tournée et note-le dans la fiche du disjoncteur.</p>');
  }

  /* ---------- Liste, étiquettes, à vérifier ---------- */
  const filtre = p => !F.q || norm([num(p), TYPES[p.type], p.description, h.nomL(localDe(p)), ...circuitsDuPoint(p).flatMap(o => [code(o), o.k.description])].join(' ')).includes(norm(F.q));
  const resultats = () => { const X = points().filter(filtre); return `<div data-pt-resultats><p class="qg-aide">${X.length} point${X.length > 1 ? 's' : ''}.</p>${X.length ? `<section class="bloc"><ul class="qg-liste">${X.map(ligne).join('')}</ul></section>` : ''}</div>`; };
  const liste = () => `<div class="outils"><input type="search" data-pt-cherche placeholder="Numéro, pièce ou circuit" aria-label="Chercher un point" value="${esc(F.q)}"></div>${resultats()}`;
  const aEtiqueter = () => points().filter(p => (!F.local || p.local_id === F.local) && (F.toutes ? !orphelin(p) : aImprimer(p)));
  function etiquettes() {
    const X = aEtiqueter(), L = h.locaux().filter(l => points().some(p => p.local_id === l.id));
    return `<div class="outils"><label class="qg-projet"><span>Local</span><select data-pt-etq-local>${h.opt('', 'Tous', !F.local)}${L.map(l => h.opt(l.id, `${h.court(l)} ${h.nomL(l)}`, l.id === F.local)).join('')}</select></label><label class="qg-projet"><input type="checkbox" data-pt-toutes ${F.toutes ? 'checked' : ''}><span>Inclure celles déjà imprimées</span></label></div>
      <p class="qg-aide">${X.length ? `${X.length} étiquette${X.length > 1 ? 's' : ''}. ` : ''}Images PNG de 1 po de haut pour la Brother : deux étiquettes de 0,5 po superposées, à couper au milieu. Dix étiquettes par image.</p>
      ${X.length ? `<div class="qg-boutons"><button type="button" class="btn primaire" data-pt-png>⬇ Télécharger ${Math.ceil(X.length / 10)} image${X.length > 10 ? 's' : ''}</button><button type="button" class="btn" data-pt-imprimees>Marquer comme imprimées</button></div><div class="qg-etqs">${X.map(etq).join('')}</div>` : '<section class="bloc"><div class="vide">Aucune étiquette à imprimer. Un point sans circuit attend sa tournée.</div></section>'}`;
  }
  function verifier() {
    const P = points(), A = h.tous(), sans = P.filter(orphelin), vides = A.filter(o => !pointsDuCircuit(o.k).length), seuls = P.filter(p => COMMANDE[p.type] && !S.qgPointsCommandes.some(x => x.controle_id === p.id)), o = circuitChoisi(), X = o ? pointsDuCircuit(o.k) : [];
    const bloc = (t, L, f, v) => `<section class="bloc"><header><h2>${t}</h2><span class="nb">${L.length}</span></header>${L.length ? `<ul class="qg-liste">${L.map(f).join('')}</ul>` : `<div class="vide">${v}</div>`}</section>`;
    return `<div class="qg-trois"><section class="bloc"><header><h2>Si je coupe…</h2><span class="nb">${X.length}</span></header><div class="qg-fiche"><select data-pt-circuit aria-label="Disjoncteur">${A.map(x => h.opt(x.k.id, `${code(x)} ${h.libCircuit(x.k)}`, x === o)).join('')}</select></div>${X.length ? `<ul class="qg-liste">${X.map(ligne).join('')}</ul>` : '<div class="vide">Aucun point relié à ce circuit.</div>'}</section>
      ${bloc('Points sans circuit', sans, ligne, 'Tous les points ont un circuit.')}${bloc('Contrôles sans cible', seuls, ligne, 'Chaque interrupteur et thermostat dit ce qu’il commande.')}
      ${bloc('Circuits sans point', vides, x => `<li><button type="button" data-pt-tourner="${x.k.id}"><span class="qg-num">${esc(code(x))}</span><span>${esc(h.libCircuit(x.k))}</span></button></li>`, 'Tous les circuits ont au moins un point.')}</div>`;
  }

  /* ---------- Gestes ---------- */
  const dans = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + +P[i][0]) c = !c; return c; };
  const redessiner = () => { const y = window.scrollY; h.dessiner(); window.scrollTo(0, y); };
  let occupe = false;
  async function toucher(ev, svg) {
    if (occupe) return;
    const q = svg.createSVGPoint(); q.x = ev.clientX; q.y = ev.clientY;
    const m = q.matrixTransform(svg.getScreenCTM().inverse()), e = etage(), x = Math.round(m.x * 100) / 100, y = Math.round(m.y * 100) / 100;
    const l = locauxIci(e).filter(z => dans(m.x, -m.y, z.points)).sort((a, b) => (a.surface_pi2 || 0) - (b.surface_pi2 || 0))[0];
    if (F.deplace) {
      const p = trouver(F.deplace); if (!l || l.id !== p.local_id) return toast('Reste dans le même local. Pour changer de local, retire le point et crée-en un autre.');
      occupe = true; F.deplace = null; const ok = await h.ecrire(sb.from('qg_points').update({ x, y }).eq('id', p.id), `${num(p)} déplacé`); occupe = false; if (!ok) redessiner(); return;
    }
    if (!l) return F.pose ? toast('Touche l’intérieur d’un local') : null;
    if (F.pose) {
      occupe = true;
      const { data, error } = await sb.from('qg_points').insert({ local_id: l.id, type: F.pose, x, y }).select('*').single();
      if (error) { occupe = false; return toast('Échec, le point n’a pas été ajouté : ' + h.msg(error)); }
      if (T) { T.morts.add(data.id); garder(); } else { F.choisi = data.id; F.pose = null; }
      F.zoom = l.id; await h.rafraichir(); occupe = false;
      const p = trouver(data.id); toast(`${p ? num(p) : 'Point'} ajouté`); if (p && !T) modifier(p); return;
    }
    F.zoom = l.id; F.choisi = null; redessiner();
  }
  function voir(p) {
    if (!p) return;
    S.filtres.qgEtage = localDe(p).etage_id; F.page = 'plan'; F.zoom = p.local_id; F.choisi = p.id; F.pose = F.deplace = null;
    if (S.filtres.sous !== 'points') h.aller('points'); else h.dessiner();
    const f = document.querySelector('.qg .qg-fiche'); if (window.matchMedia('(max-width: 900px)').matches) f?.scrollIntoView({ block: 'start' });
  }
  function modifier(p) {
    const K = circuitsDuPoint(p), types = COMMANDE[p.type] || '', X = points().filter(q => types.includes(q.type) && q.id !== p.id), deja = new Set(S.qgPointsCommandes.filter(x => x.controle_id === p.id).map(x => x.cible_id));
    const ici = X.filter(q => q.local_id === p.local_id || deja.has(q.id)), ailleurs = X.filter(q => !ici.includes(q)), cases = L => L.map(q => `<label><input type="checkbox" name="commandes" value="${q.id}" ${deja.has(q.id) ? 'checked' : ''}> ${num(q)} ${esc(q.description || TYPES[q.type])}</label>`).join('');
    const d = h.dialogue(`<form>${h.entete(`${num(p)}, ${TYPES[p.type]}`)}<div class="corps">${h.champ('Description', `<input name="description" maxlength="160" placeholder="ex. mur du fond, près de la fenêtre" value="${esc(p.description)}">`, 1)}
      ${p.type === 'R' ? '' : h.champ(p.type === 'P' ? 'Circuit (moitié du haut si la prise est séparée)' : 'Circuit', `<select name="c1">${optCircuits(K[0]?.k.id)}</select>`, 1)}${p.type === 'P' ? h.champ('Circuit de la moitié du bas, s’il est différent', `<select name="c2">${optCircuits(K[1]?.k.id)}</select>`, 1) : ''}
      ${types ? `<fieldset class="champ large qg-cases"><legend>Commande</legend>${cases(ici) || '<p class="qg-aide">Place d’abord ce qu’il commande sur le plan.</p>'}${ailleurs.length ? `<details><summary>Dans les autres locaux (${ailleurs.length})</summary>${cases(ailleurs)}</details>` : ''}</fieldset>` : ''}</div>
      ${h.pied('Enregistrer', '<button type="button" class="btn danger gauche" data-retirer>Retirer</button>')}</form>`, async fd => !!await h.ecrire(sb.rpc('qg_point_enregistrer', { p: { id: p.id, description: h.txt(fd, 'description'), circuits: [...new Set([h.txt(fd, 'c1'), h.txt(fd, 'c2')].filter(Boolean))], commandes: fd.getAll('commandes') } }), `${num(p)} enregistré`));
    h.ouiNon(d, '[data-retirer]', 'Confirmer : retirer (son numéro reste pris)', async b => { b.disabled = true; if (await h.ecrire(sb.from('qg_points').update({ actif: false }).eq('id', p.id), 'Point retiré')) { F.choisi = null; T?.morts.delete(p.id); garder(); d.close(); h.dessiner(); } else b.disabled = false; });
  }
  async function telecharger(b) {
    const X = aEtiqueter(); b.disabled = true;
    try {
      const I = await etiquettesPoints(X.map(p => ({ numero: num(p), lignes: droite(p) })));
      for (const [i, blob] of I.entries()) { telechargerBlob(blob, `etiquettes-points-${String(i + 1).padStart(2, '0')}.png`); await new Promise(r => setTimeout(r, 350)); }
      toast(`${I.length} image${I.length > 1 ? 's' : ''} téléchargée${I.length > 1 ? 's' : ''}. Une fois imprimées, touche « Marquer comme imprimées ».`);
    } catch (e) { toast('Étiquettes impossibles à produire : ' + e.message); }
    b.disabled = false;
  }
  function brancher(v) {
    const sur = (s, f) => v.querySelectorAll(s).forEach(x => { x.onclick = e => { e.stopPropagation(); f(x, e); }; });
    sur('[data-pt-page]', x => { F.page = x.dataset.ptPage; F.pose = F.deplace = null; h.dessiner(); });
    sur('[data-pt-etage]', x => { S.filtres.qgEtage = x.dataset.ptEtage; F.zoom = F.choisi = F.deplace = null; redessiner(); });
    sur('[data-pt-tout]', () => { F.zoom = F.choisi = null; redessiner(); });
    sur('[data-pt-fermer]', () => { F.choisi = null; redessiner(); });
    sur('[data-pt-pose]', x => { F.pose = F.pose === x.dataset.ptPose ? null : x.dataset.ptPose; F.deplace = null; redessiner(); });
    sur('[data-pt-carte]', (x, e) => toucher(e, x));
    const toucherPoint = id => { if (T) { if (T.morts.has(id)) T.morts.delete(id); else T.morts.add(id); garder(); redessiner(); } else voir(trouver(id)); };
    // Pendant un ajout ou un déplacement, un point existant ne capte pas le geste.
    v.querySelectorAll('[data-pt]').forEach(x => { x.onclick = e => { if (F.pose || F.deplace) return; e.stopPropagation(); toucherPoint(x.dataset.pt); }; x.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toucherPoint(x.dataset.pt); } }; });
    sur('[data-pt-voir]', x => voir(trouver(x.dataset.ptVoir)));
    sur('[data-pt-modifier]', x => modifier(trouver(x.dataset.ptModifier)));
    sur('[data-pt-deplacer]', x => { F.deplace = x.dataset.ptDeplacer; F.pose = null; redessiner(); v.querySelector('[data-pt-carte]')?.scrollIntoView({ block: 'nearest' }); });
    v.querySelectorAll('[data-pt-circuit]').forEach(x => { x.onchange = () => { F.circuit = x.value; redessiner(); }; });
    sur('[data-pt-debut]', x => { T = { circuit: x.dataset.ptDebut, morts: new Set() }; garder(); F.zoom = F.choisi = null; h.dessiner(); });
    sur('[data-pt-finir]', finir);
    sur('[data-pt-abandon]', x => { if (T.morts.size && !x.dataset.sur) { x.dataset.sur = 1; x.textContent = 'Confirmer : perdre ce relevé'; return; } T = null; garder(); F.pose = null; h.dessiner(); });
    sur('[data-pt-tourner]', x => { F.circuit = x.dataset.ptTourner; F.page = 'tournee'; h.dessiner(); window.scrollTo(0, 0); });
    const q = v.querySelector('[data-pt-cherche]'); if (q) q.oninput = () => { F.q = q.value.trim(); v.querySelector('[data-pt-resultats]').outerHTML = resultats(); sur('[data-pt-voir]', x => voir(trouver(x.dataset.ptVoir))); };
    const l = v.querySelector('[data-pt-etq-local]'); if (l) l.onchange = () => { F.local = l.value; redessiner(); };
    const t = v.querySelector('[data-pt-toutes]'); if (t) t.onchange = () => { F.toutes = t.checked; redessiner(); };
    sur('[data-pt-png]', telecharger);
    sur('[data-pt-imprimees]', x => { x.disabled = true; h.ecrire(sb.rpc('qg_etiquettes_imprimees', { p: aEtiqueter().map(p => ({ id: p.id, texte: texteEtiquette(p) })) }), 'Étiquettes marquées comme imprimées').then(ok => { if (!ok) x.disabled = false; }); });
  }

  /* ---------- Ailleurs dans le QG ---------- */
  const blocLocal = l => { if (!pret()) return ''; const X = points().filter(p => p.local_id === l.id); return `<h3>Points électriques</h3>${X.length ? `<ul class="qg-liste">${X.map(ligne).join('')}</ul>` : '<p class="qg-aide">Aucun point relevé.</p>'}`; };
  const blocCircuit = k => { if (!pret()) return ''; const X = pointsDuCircuit(k); return X.length ? `<p class="champ large qg-aide">Points alimentés : ${X.map(p => `${num(p)}${p.description ? ' ' + esc(p.description) : ''}`).join(', ')}.</p>` : ''; };
  const sources = () => pret() ? [['Points électriques', points(), p => [num(p), p.description, TYPES[p.type], ...circuitsDuPoint(p).map(code)], p => `${num(p)} ${p.description || TYPES[p.type]}`, p => [h.nomL(localDe(p)), ...circuitsDuPoint(p).map(code)].join(', '), voir]] : [];
  return { html, brancher, blocLocal, blocCircuit, sources };
}
