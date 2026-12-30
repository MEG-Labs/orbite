// ORBITE · Lot 51 : QG du Centre (migration supabase/migrations/20261230_qg_centre.sql).
//
//   Gestion de la maison : plans et locaux, panneaux de disjoncteurs, fiches d'urgence.
//   Dépôt PUBLIC : le tracé, les locaux et les circuits ne sont que dans la base. Ce fichier n'est qu'un moteur d'affichage.
//
//   Locaux     un local est un objet du Registre (famille LOC) : numéro et nom viennent du Registre; qg_locaux porte le reste.
//   Panneaux   position → disjoncteur (simple, double sur deux positions, tandem A/B) → circuit. Une position sans disjoncteur est vide.
//              L'état est CONSIGNÉ, pas mesuré : ORBITE ne commande rien et ne bascule jamais un circuit tout seul.
//   Lot 52     équipements par local, entretien, listes saisonnières, achats à prévoir (migration 20261231_qg_entretien.sql).
//              Les Actions sont créées, suivies et refermées par la base : ce fichier ne calcule aucune échéance.
//   Navigation S.filtres.sous (apercu, plans, panneaux…) : chaque onglet est une étape du bouton Précédent (lot 43).
import { boutonPdf } from './pdf.js';
import { numero } from './tickets.js';
import { installerPoints } from './qg-points.js'; // lot 53 : points électriques

const ONGLETS = [['apercu', 'Vue d’ensemble'], ['plans', 'Plans et locaux'], ['panneaux', 'Panneaux'], ['points', 'Points électriques'], ['entretien', 'Entretien'], ['saisons', 'Saisons'], ['equipements', 'Équipements'], ['achats', 'Achats à prévoir'], ['urgence', 'Urgence']];
const VERIF = { non_verifie: 'Non vérifié', a_confirmer: 'À confirmer', verifie: 'Vérifié' };
const FILTRES = ['Tous', 'Impairs', 'Pairs', 'Tandems', 'Doubles', 'OFF', 'À confirmer', 'Vides'];
const CHAMPS = { description: 'Description', amperage: 'Ampérage', etat: 'État', raison_off: 'Raison', statut_verification: 'Vérification', methode_verification: 'Méthode', position_fin: 'Deuxième position', calibre_fil: 'Calibre de fil', note: 'Note', actif: 'En service' };
const TYPES_FICHIER = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';
const MAX_FICHIER = 10 * 1024 * 1024;
const MSG_MIGRATION = 'Le QG du Centre demande sa migration : dans Supabase › SQL Editor, exécute <code>supabase/migrations/20261230_qg_centre.sql</code>, puis le script de données gardé hors du dépôt, et recharge ORBITE.';
const MSG_LOT52 = 'Cette section demande sa migration : dans Supabase › SQL Editor, exécute <code>supabase/migrations/20261231_qg_entretien.sql</code>, puis le script de données gardé hors du dépôt, et recharge ORBITE.';
const aCompleter = t => /à compléter/i.test(t || '');
const norm = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function installerQg(c) {
  const { sb, S, esc, toast, parId, dialogue, jourDate, cleJour, fmtHeure, aujourdhui, plusJours } = c;
  const F = { q: '', filtre: 'Tous' };
  let racine = null;

  /* ================= Lecture ================= */
  const actif = () => Array.isArray(S.qgEtages) && Array.isArray(S.qgPanneaux);
  const parOrdre = (a, b) => (a.ordre || 0) - (b.ordre || 0);
  const etages = () => S.qgEtages.filter(e => e.actif).sort(parOrdre);
  const objet = l => parId(S.regObjets || [], l.objet_id);
  const nomL = l => objet(l)?.libelle || 'Local';
  const numL = l => objet(l)?.numero_enregistrement || '';
  const court = l => numL(l).split('-').pop();
  const locaux = () => S.qgLocaux.filter(l => l.actif).sort((a, b) => numL(a).localeCompare(numL(b), 'fr', { numeric: true }));
  const panneaux = () => S.qgPanneaux.filter(p => p.actif).sort(parOrdre);
  const nomP = p => p.nom.replace(/^Panneau (?=[a-zà-ÿ])/, '').replace(/^./, m => m.toUpperCase()); // « Panneau principal » → « Principal »
  const disjoncteurs = p => S.qgDisjoncteurs.filter(d => d.actif && d.panneau_id === p.id).sort((a, b) => a.position_debut - b.position_debut);
  const circuits = d => S.qgCircuits.filter(k => k.disjoncteur_id === d.id).sort((a, b) => a.cote.localeCompare(b.cote));
  const pos = (d, k) => d.position_debut + (d.position_fin ? '–' + d.position_fin : '') + (k && circuits(d).length > 1 ? k.cote : '');
  const tous = () => panneaux().flatMap(p => disjoncteurs(p).flatMap(d => circuits(d).map(k => ({ p, d, k }))));
  const inconnu = k => !k.description || /^\?+$/.test(k.description.trim());
  const douteux = k => k.statut_verification === 'a_confirmer' || (inconnu(k) && k.statut_verification !== 'verifie');
  const locauxDe = k => { const ids = new Set(S.qgCircuitsLocaux.filter(x => x.circuit_id === k.id).map(x => x.local_id)); return locaux().filter(l => ids.has(l.id)); };
  const circuitsDe = l => { const ids = new Set(S.qgCircuitsLocaux.filter(x => x.local_id === l.id).map(x => x.circuit_id)); return tous().filter(x => ids.has(x.k.id)); };
  const nombre = v => v == null ? '' : Number(v).toLocaleString('fr-CA', { maximumFractionDigits: 1 });
  const libCircuit = k => k.description || 'Description à identifier';
  const lot52 = () => Array.isArray(S.qgEntretiens) && Array.isArray(S.qgEquipements);
  const fJour = new Intl.DateTimeFormat('fr-CA', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
  const jour = d => fJour.format(new Date(d + 'T12:00:00Z')); // avec l'année : les échéances vont loin
  const ecart = d => Math.round((new Date(d + 'T12:00:00Z') - new Date(aujourdhui() + 'T12:00:00Z')) / 864e5);
  const argent = v => v == null ? '' : Number(v).toLocaleString('fr-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 2, minimumFractionDigits: Number(v) % 1 ? 2 : 0 });
  const equipements = () => lot52() ? S.qgEquipements.map(x => ({ x, o: parId(S.regObjets || [], x.objet_id) })).filter(y => y.o && y.o.etat !== 'archive').sort((a, b) => a.o.numero_enregistrement.localeCompare(b.o.numero_enregistrement, 'fr', { numeric: true })) : [];
  const entretiens = () => lot52() ? S.qgEntretiens.filter(e => e.actif) : [];
  const faits = e => S.qgRealisations.filter(r => r.entretien_id === e.id).sort((a, b) => b.fait_le.localeCompare(a.fait_le) || b.cree_le.localeCompare(a.cree_le));
  const conflit = d => { const a = d.interverrouille_avec && parId(S.qgDisjoncteurs, d.interverrouille_avec); return a?.actif ? a : null; };

  /* ================= Écriture ================= */
  const msg = e => /qg_panneaux_nom_u/.test(e?.message) ? 'un panneau porte déjà ce nom' : /qg_panneaux_code_u/.test(e?.message) ? 'un panneau porte déjà ce code' : /qg_disjoncteurs_double/.test(e?.message) ? 'un double occupe deux positions de même parité' : e?.message || String(e);
  async function ecrire(promesse, ok) {
    const { error, data } = await promesse;
    if (error) { toast('Échec, rien n’a été enregistré : ' + msg(error)); return false; }
    toast(ok); await c.rafraichir(); return data || true; // une fonction « void » renvoie une réponse vide : c’est un succès
  }
  const majCircuit = (k, p, ok) => ecrire(sb.from('qg_circuits').update(p).eq('id', k.id), ok);

  /* ================= Vue ================= */
  const sous = () => ONGLETS.some(([k]) => k === S.filtres.sous) ? S.filtres.sous : 'apercu';
  function aller(k, plus = {}) { S.vue = 'qg'; S.filtres = { ...S.filtres, ...plus, sous: k }; history.replaceState(null, '', '#qg'); c.rendre(); window.scrollTo(0, 0); }
  function vueQg(v) {
    racine = v;
    if (!actif()) { v.innerHTML = `<div class="entete-vue"><div><h1>QG du Centre</h1></div></div><section class="bloc"><div class="vide">${MSG_MIGRATION}</div></section>`; return; }
    dessiner();
  }
  function dessiner() {
    const s = sous(), v = racine;
    v.innerHTML = `<div class="qg"><div class="entete-vue"><div><h1>QG du Centre</h1><p class="sous-titre">La maison : locaux, panneaux, entretien et achats.</p></div></div>
      <div class="outils"><div class="onglets" role="group" aria-label="Sections du QG">${ONGLETS.map(([k, l]) => `<button type="button" data-sous="${k}" aria-pressed="${k === s}">${l}</button>`).join('')}</div></div>
      ${{ apercu, plans, panneaux: panneauxHtml, points: PT.html, urgence, entretien: entretienHtml, saisons, equipements: equipementsHtml, achats }[s]()}</div>`;
    brancher(v); if (s === 'points') PT.brancher(v); vignettes(v);
  }
  const sur = (v, sel, f) => v.querySelectorAll(sel).forEach(x => { x.onclick = e => { e.stopPropagation(); f(x); }; });
  function brancher(v) {
    sur(v, '[data-sous]', x => aller(x.dataset.sous));
    sur(v, '[data-circuit]', x => { const o = tous().find(y => y.k.id === x.dataset.circuit); if (!o) return; F.q = ''; F.filtre = 'Tous'; aller('panneaux', { qgPanneau: o.p.id }); montrer(o.d.id); });
    sur(v, '[data-etage]', x => { S.filtres.qgEtage = x.dataset.etage; S.filtres.qgLocal = null; dessiner(); });
    sur(v, '[data-local]', x => choisir(x.dataset.local));
    v.querySelectorAll('svg [data-local]').forEach(x => { x.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); choisir(x.dataset.local); } }; });
    sur(v, '[data-modifier-local]', x => ficheLocal(parId(S.qgLocaux, x.dataset.modifierLocal)));
    sur(v, '[data-registre]', x => { const l = parId(S.qgLocaux, x.dataset.registre), o = l && objet(l); if (o) c.ouvrirObjet(o); });
    sur(v, '[data-personne]', x => { const p = parId(S.personnes, x.dataset.personne); if (p) c.ouvrirPersonne(p); });
    sur(v, '[data-fichier]', x => ajouterFichier(x.dataset.fichier, x.dataset.id));
    sur(v, '[data-retirer-fichier]', x => retirerFichier(x.dataset.retirerFichier));
    sur(v, '[data-urgence]', x => ficheUrgence(parId(S.qgUrgences, x.dataset.urgence)));
    sur(v, '[data-panneau]', x => { S.filtres.qgPanneau = x.dataset.panneau; F.q = ''; F.filtre = 'Tous'; dessiner(); });
    sur(v, '[data-modifier-panneau]', x => fichePanneau(parId(S.qgPanneaux, x.dataset.modifierPanneau)));
    sur(v, '[data-filtre]', x => { F.filtre = x.dataset.filtre; dessiner(); });
    sur(v, '[data-nouveau]', x => ({ entretien: () => ficheEntretien(null), equipement: () => ficheEquipement(null), liste: () => ficheListe(null), achat: () => ficheAchat(null), local: () => ficheLocal(null), panneau: () => fichePanneau(null), urgence: () => ficheUrgence(null) })[x.dataset.nouveau]());
    sur(v, '[data-fait]', x => inscrire(parId(S.qgEntretiens, x.dataset.fait)));
    sur(v, '[data-entretien]', x => ficheEntretien(parId(S.qgEntretiens, x.dataset.entretien)));
    sur(v, '[data-entretien-pour]', x => { const y = parId(equipements().map(z => ({ id: z.x.objet_id, ...z })), x.dataset.entretienPour); ficheEntretien(null, { objet_id: y.id, local_id: y.x.local_id }); });
    sur(v, '[data-action]', x => { const a = parId(S.actions, x.dataset.action); if (a) c.ouvrirAction(a); });
    sur(v, '[data-objet]', x => { const o = parId(S.regObjets, x.dataset.objet); if (o) c.ouvrirObjet(o); });
    sur(v, '[data-assigner]', x => ficheEquipement(x.dataset.assigner));
    sur(v, '[data-liste]', x => ficheListe(parId(S.qgListes, x.dataset.liste)));
    v.querySelectorAll('[data-qg-coche]').forEach(x => { x.onchange = async () => { x.disabled = true; const r = await sb.rpc('qg_cocher', { p_id: x.dataset.qgCoche, p_fait: x.checked }); if (r.error) { x.checked = !x.checked; x.disabled = false; return toast('Échec, rien n’a été enregistré : ' + msg(r.error)); } toast(r.data ? 'Liste terminée' : x.checked ? 'Coché' : 'Décoché'); await c.rafraichir(); }; });
    sur(v, '[data-prevu]', x => ficheAchat(parId(S.qgAchats, x.dataset.prevu)));
    sur(v, '[data-envoyer]', x => { x.disabled = true; ecrire(sb.rpc('qg_achat_envoyer', { p_id: x.dataset.envoyer }), 'Envoyé aux Achats').then(ok => { if (!ok) x.disabled = false; }); });
    sur(v, '[data-achat]', x => c.ouvrirSource('achats', x.dataset.achat));
    const pr = v.querySelector('[data-projet]'); if (pr) pr.onchange = () => ecrire(sb.from('reglages').upsert({ cle: 'qg_projet', valeur: pr.value || '' }), 'Projet des prochaines Actions enregistré');
    const q = v.querySelector('[data-cherche]'); if (q) q.oninput = () => { F.q = q.value.trim(); v.querySelector('.qg-pan').outerHTML = grille(panneauActif()); brancherGrille(v); };
    brancherGrille(v);
  }
  function brancherGrille(v) {
    sur(v, '[data-bascule]', x => basculer(x.dataset.bascule));
    sur(v, '[data-editer]', x => ficheCircuit(x.dataset.editer));
    sur(v, '[data-poser]', x => poser(+x.dataset.poser));
  }
  const montrer = id => requestAnimationFrame(() => { const x = racine?.querySelector(`[data-disj="${id}"]`); if (x) { x.scrollIntoView({ block: 'center' }); x.classList.add('vise'); } });

  /* ---------- Vue d'ensemble ---------- */
  const ligneCircuit = ({ p, d, k }) => `<li><button type="button" data-circuit="${k.id}"><span class="qg-num">${esc(nomP(p))} ${pos(d, k)}</span><span>${esc(libCircuit(k))}${k.etat === 'OFF' ? ` <span class="qg-off">OFF${k.raison_off ? ' : ' + esc(k.raison_off) : ''}</span>` : ''}</span></button></li>`;
  function apercu() {
    const T = tous(), off = T.filter(x => x.k.etat === 'OFF'), co = T.filter(x => douteux(x.k)), ok = T.filter(x => x.k.statut_verification === 'verifie');
    const U = S.qgUrgences.filter(u => u.actif), trous = U.filter(u => aCompleter(u.etapes));
    const liste = (titre, l, vide) => `<section class="bloc"><header><h2>${titre}</h2><span class="nb">${l.length}</span></header>${l.length ? `<ul class="qg-liste">${l.map(ligneCircuit).join('')}</ul>` : `<div class="vide">${vide}</div>`}</section>`;
    const conflits = panneaux().flatMap(disjoncteurs).filter(d => { const a = conflit(d); return a && d.id < a.id && circuits(d)[0]?.etat === 'ON' && circuits(a)[0]?.etat === 'ON'; });
    return `${conflits.map(d => avisConflit(d)).join('')}<div class="qg-corps"><div class="qg-pile">${lot52() ? `<section class="bloc"><header><h2>Entretien à faire</h2><span class="nb">${dus().length}</span></header>${dus().length ? `<ul class="qg-rangs">${dus().map(rangEntretien).join('')}</ul>` : '<div class="vide">Rien à faire pour l’instant.</div>'}</section>` : ''}${liste('Circuits OFF', off, 'Aucun circuit consigné OFF.')}${liste('Circuits à confirmer', co, 'Tous les libellés sont confirmés.')}</div>
      <section class="bloc qg-fiche"><h2>État du QG</h2><dl><dt>Locaux</dt><dd>${locaux().length}</dd><dt>Panneaux</dt><dd>${panneaux().length}</dd><dt>Circuits vérifiés</dt><dd>${ok.length} sur ${T.length}</dd><dt>Fiches d’urgence</dt><dd>${U.length}${trous.length ? `, dont ${trous.length} à compléter` : ''}</dd></dl>
      <button type="button" class="btn primaire" data-sous="urgence">Ouvrir les fiches d’urgence</button></section></div>`;
  }

  /* ---------- Plans et locaux ---------- */
  function choisir(id) {
    const l = parId(S.qgLocaux, id); if (!l) return;
    S.filtres.sous = 'plans'; // depuis une fiche d'urgence, on passe aux plans
    S.filtres.qgLocal = id; S.filtres.qgEtage = l.etage_id; const y = window.scrollY; dessiner();
    const f = racine.querySelector('.qg-fiche');
    if (window.matchMedia('(max-width: 900px)').matches) f?.scrollIntoView({ block: 'start' }); else window.scrollTo(0, y);
  }
  const contour = l => (l.points || []).map(([x, y]) => `${+x},${-y}`).join(' ');
  const chemin = (t, k) => t?.[k] && /^[\dMLZ .,-]+$/.test(t[k]) ? `<path class="qg-${k}" d="${t[k]}"/>` : '';
  function plans() {
    const E = etages(), L = locaux();
    const plus = '<button type="button" class="btn" data-nouveau="local">＋ Ajouter un local</button>';
    if (!E.length) return '<section class="bloc"><div class="vide">Aucun plan chargé. Les plans se chargent par le script de données gardé hors du dépôt.</div></section>';
    const e = parId(E, S.filtres.qgEtage) || E.find(x => L.some(l => l.etage_id === x.id && l.points)) || E[0];
    const ici = L.filter(l => l.etage_id === e.id), l = ici.find(x => x.id === S.filtres.qgLocal) || ici[0];
    // Le plus grand contour en premier : un petit local posé sur un grand (terrasse sur terrain) reste touchable.
    const traces = ici.filter(x => x.points).sort((a, b) => (b.surface_pi2 || 0) - (a.surface_pi2 || 0));
    const t = e.trace || {}, taille = +e.taille_texte || 1.5;
    return `<div class="outils"><div class="onglets" role="group" aria-label="Plan">${E.map(x => `<button type="button" data-etage="${x.id}" aria-pressed="${x.id === e.id}">${esc(x.nom)}</button>`).join('')}</div>${plus}</div>
      <div class="qg-corps"><div><div class="qg-defile"><svg class="qg-plan" viewBox="${esc(e.cadre)}" role="group" aria-label="Plan : ${esc(e.nom)}" style="--qg-t:${taille}px">
        ${chemin(t, 'b')}${chemin(t, 'o')}${chemin(t, 'p')}${chemin(t, 'f')}${chemin(t, 'm')}
        ${traces.map(x => `<polygon points="${contour(x)}" data-local="${x.id}" class="${x === l ? 'choisi' : ''}" tabindex="0" role="button" aria-label="${esc(numL(x) + ', ' + nomL(x))}"/>`).join('')}
        ${traces.map(x => x.etiquette_x == null ? '' : `<text x="${+x.etiquette_x}" y="${+x.etiquette_y + taille / 3}">${esc(court(x))}</text>`).join('')}</svg></div>
        ${l ? `<p class="qg-aide">Touche un local pour ouvrir sa fiche. Le plan montre la fin du numéro : ${esc(court(l))} = ${esc(numL(l))}.</p>` : ''}</div>
        ${l ? ficheLocalHtml(l) : '<section class="bloc"><div class="vide">Aucun local sur ce plan.</div></section>'}</div>
      ${E.map(x => { const y = L.filter(z => z.etage_id === x.id); return y.length ? `<section class="bloc qg-groupe"><header><h2>${esc(x.nom)}</h2><span class="nb">${y.length}</span></header><ul class="qg-liste">${y.map(z => `<li><button type="button" data-local="${z.id}" aria-pressed="${z === l}"><span class="qg-num">${esc(numL(z))}</span><span>${esc(nomL(z))}</span></button></li>`).join('')}</ul></section>` : ''; }).join('')}`;
  }
  function ficheLocalHtml(l) {
    const K = circuitsDe(l), occ = l.occupant_id && parId(S.personnes, l.occupant_id), P = panneaux().filter(p => p.local_id === l.id);
const EQ = equipements().filter(y => y.x.local_id === l.id), EN = entretiens().filter(e => e.local_id === l.id || EQ.some(y => y.x.objet_id === e.objet_id));
    return `<section class="bloc qg-fiche"><p class="qg-num">${esc(numL(l))}</p><h2>${esc(nomL(l))}</h2>${l.definition ? `<p>${esc(l.definition)}</p>` : ''}
      <dl>${l.surface_pi2 ? `<dt>Surface</dt><dd>${nombre(l.surface_pi2)} pi²</dd>` : ''}${l.largeur_pi && l.profondeur_pi ? `<dt>Dimensions</dt><dd>${nombre(l.largeur_pi)} × ${nombre(l.profondeur_pi)} pi</dd>` : ''}
      ${occ ? `<dt>Occupant</dt><dd><button type="button" class="qg-lien" data-personne="${occ.id}">${esc(occ.nom)}</button></dd>` : ''}${P.length ? `<dt>Panneau</dt><dd>${P.map(p => esc(p.nom)).join(', ')}</dd>` : ''}</dl>
      <div class="qg-boutons"><button type="button" class="btn" data-modifier-local="${l.id}">Modifier</button><button type="button" class="btn" data-registre="${l.id}">Fiche du Registre</button></div>
      <h3>Circuits</h3>${K.length ? `<ul class="qg-liste">${K.map(ligneCircuit).join('')}</ul>${K.some(x => x.k.statut_verification !== 'verifie') ? '<p class="qg-aide">Certains liens viennent de libellés non vérifiés.</p>' : ''}` : '<p class="qg-aide">Aucun circuit relié. Les locaux se cochent dans la fiche d’un circuit.</p>'}
${lot52() ? `<h3>Équipements</h3>${EQ.length ? `<ul class="qg-liste">${EQ.map(({ o }) => `<li><button type="button" data-objet="${o.id}"><span class="qg-num">${esc(o.numero_enregistrement)}</span><span>${esc(o.libelle)}</span></button></li>`).join('')}</ul>` : '<p class="qg-aide">Aucun équipement dans ce local.</p>'}
      <h3>Entretien</h3>${EN.length ? `<ul class="qg-liste">${EN.map(e => `<li><button type="button" data-entretien="${e.id}"><span>${esc(e.titre)}${e.prochaine_le ? `, ${jour(e.prochaine_le)}` : ''}</span></button></li>`).join('')}</ul>` : '<p class="qg-aide">Aucun entretien prévu.</p>'}` : ''}
      ${PT.blocLocal(l)}${fichiersHtml('local', l.id)}</section>`;
  }
  const ouiNon = (d, bouton, texte, f) => { const b = d.querySelector(bouton); if (b) b.onclick = () => { if (b.dataset.sur) return f(b); b.dataset.sur = 1; b.textContent = texte; }; };
  const entete = t => `<div class="tete-d"><h2>${esc(t)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>`;
  const pied = (ok, gauche = '') => `<div class="pied">${gauche}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">${ok}</button></div>`;
  const champ = (l, html, large) => `<label class="champ ${large ? 'large' : ''}"><span>${l}</span>${html}</label>`;
  const opt = (v, l, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(l)}</option>`;
  const optsLocaux = v => opt('', '—', !v) + locaux().map(l => opt(l.id, `${numL(l)} ${nomL(l)}`, l.id === v)).join('');
  const optsPersonnes = v => opt('', '—', !v) + S.personnes.filter(p => (p.actif && p.nature === 'Personne') || p.id === v).map(p => opt(p.id, p.nom, p.id === v)).join('');
  const txt = (fd, k) => (fd.get(k) || '').trim() || null;
  const nb = (fd, k) => { const v = txt(fd, k); return v == null ? null : +v.replace(',', '.'); };
  function ficheLocal(l) {
    const d = dialogue(`<form>${entete(l ? `${numL(l)}, ${nomL(l)}` : 'Ajouter un local')}<div class="corps">
      ${champ('Nom', `<input name="nom" required maxlength="120" value="${esc(l ? nomL(l) : '')}" ${l ? '' : 'autofocus'}>`, 1)}${champ('Définition (à quoi sert le local)', `<textarea name="definition" maxlength="600">${esc(l?.definition)}</textarea>`, 1)}
      ${champ('Plan', `<select name="etage_id">${etages().map(e => opt(e.id, e.nom, e.id === (l?.etage_id || S.filtres.qgEtage))).join('')}</select>`)}${champ('Occupant (Parties prenantes)', `<select name="occupant_id">${optsPersonnes(l?.occupant_id)}</select>`)}
      ${champ('Surface (pi²)', `<input name="surface" type="number" min="0.1" step="0.1" value="${l?.surface_pi2 ?? ''}">`)}${champ('Largeur (pi)', `<input name="largeur" type="number" min="0.1" step="0.1" value="${l?.largeur_pi ?? ''}">`)}${champ('Profondeur (pi)', `<input name="profondeur" type="number" min="0.1" step="0.1" value="${l?.profondeur_pi ?? ''}">`)}
      ${l ? '' : '<p class="champ large qg-aide">Le local reçoit le prochain numéro LOC du Registre. Ce numéro est définitif. Il paraît dans la liste, sans contour sur le plan.</p>'}</div>
      ${pied(l ? 'Enregistrer' : 'Ajouter', l ? '<button type="button" class="btn danger gauche" data-retirer>Retirer</button>' : '')}</form>`, async fd => {
      const p = { id: l?.id || null, nom: txt(fd, 'nom'), definition: txt(fd, 'definition'), etage_id: fd.get('etage_id'), occupant_id: txt(fd, 'occupant_id'), surface_pi2: nb(fd, 'surface'), largeur_pi: nb(fd, 'largeur'), profondeur_pi: nb(fd, 'profondeur') };
      const r = await ecrire(sb.rpc('qg_local_enregistrer', { p }), l ? 'Local enregistré' : 'Local ajouté');
      if (r && !l) choisir(r); return !!r;
    });
    if (l) ouiNon(d, '[data-retirer]', 'Confirmer : archiver ce local', async b => { b.disabled = true; if (await ecrire(sb.rpc('qg_local_retirer', { p_id: l.id }), 'Local retiré, son numéro reste pris')) d.close(); else b.disabled = false; });
  }

  /* ---------- Panneaux ---------- */
  const panneauActif = () => { const P = panneaux(); return P.find(p => p.id === S.filtres.qgPanneau) || P[0] || null; };
  const avisConflit = d => { const a = conflit(d); return `<div class="qg-avis" role="note"><b>${esc(libCircuit(circuits(d)[0]))} (${pos(d)}) et ${esc(libCircuit(circuits(a)[0]))} (${pos(a)}) sont tous deux consignés ON.</b> L’interverrouillage mécanique l’empêche : mets à OFF celui qui l’est réellement.</div>`; };
  function panneauxHtml() {
    const P = panneaux(), p = panneauActif();
    const barre = `<div class="outils">${P.length ? `<div class="onglets" role="group" aria-label="Panneau">${P.map(x => `<button type="button" data-panneau="${x.id}" aria-pressed="${x === p}">${esc(nomP(x))}${x.amperage_principal ? ` ${x.amperage_principal} A` : ''}</button>`).join('')}</div>` : ''}<button type="button" class="btn" data-nouveau="panneau">＋ Ajouter un panneau</button></div>`;
    if (!p) return barre + '<section class="bloc"><div class="vide">Aucun panneau. Commence par « Ajouter un panneau ».</div></section>';
    const D = disjoncteurs(p), K = D.flatMap(circuits), prises = D.reduce((n, d) => n + (d.position_fin ? 2 : 1), 0), off = K.filter(k => k.etat === 'OFF').length, l = p.local_id && parId(S.qgLocaux, p.local_id);
    const conflits = D.filter(d => { const a = conflit(d); return a && d.id < a.id && circuits(d)[0]?.etat === 'ON' && circuits(a)[0]?.etat === 'ON'; });
    return `${barre}<p class="qg-resume">${p.marque_modele ? esc(p.marque_modele) + '. ' : ''}${l ? `Local : ${esc(nomL(l))}. ` : ''}${p.nb_positions} positions, ${p.nb_positions - prises} vides, ${off} circuit${off > 1 ? 's' : ''} OFF, ${K.filter(k => k.statut_verification === 'verifie').length} vérifié${K.filter(k => k.statut_verification === 'verifie').length > 1 ? 's' : ''} sur ${K.length}.</p>
      ${p.notes ? `<p class="qg-resume">${esc(p.notes)}</p>` : ''}${conflits.map(avisConflit).join('')}
      <div class="outils qg-filtres"><input type="search" data-cherche placeholder="Numéro ou mot-clé" aria-label="Chercher un circuit" value="${esc(F.q)}">${FILTRES.map(f => `<button type="button" class="btn" data-filtre="${f}" aria-pressed="${f === F.filtre}">${f}${f === 'OFF' ? ` (${off})` : ''}</button>`).join('')}</div>
      ${grille(p)}
      <p class="qg-aide">L’état affiché est consigné, pas mesuré. Vérifie l’absence de tension avant de toucher un conducteur.</p>
      <div class="qg-boutons"><button type="button" class="btn" data-modifier-panneau="${p.id}">Modifier le panneau</button><span class="qg-repertoire">Répertoire ${boutonPdf('qg_panneaux', p.id)}</span></div>
      <section class="bloc qg-fiche">${fichiersHtml('panneau', p.id)}</section>`;
  }
  function garde(n, d, K) {
    if (F.q) {
      const s = norm(F.q);
      if (/^\d+$/.test(s)) { if (!(+s === n || d?.position_fin === +s)) return false; }
      else if (!d || !norm([d.note, ...K.flatMap(k => [k.description, k.raison_off, ...locauxDe(k).map(nomL)])].join(' ')).includes(s)) return false;
    }
    return { Tous: true, Impairs: n % 2 === 1, Pairs: n % 2 === 0, Tandems: K.length > 1, Doubles: !!d?.position_fin, OFF: K.some(k => k.etat === 'OFF'), 'À confirmer': K.some(douteux), Vides: !d }[F.filtre];
  }
  function grille(p) {
    const D = disjoncteurs(p), place = F.filtre === 'Tous' && !F.q;
    const H = []; for (let n = 1; n <= p.nb_positions; n++) {
      const d = D.find(x => x.position_debut === n); if (!d && D.some(x => x.position_fin === n)) continue;
      const K = d ? circuits(d) : []; if (!garde(n, d, K)) continue;
      const st = place ? `style="grid-column:${n % 2 ? 1 : 2};grid-row:${Math.ceil(n / 2)}/span ${d?.position_fin ? 2 : 1}"` : '';
      H.push(d ? carte(d, K, st) : `<div class="qg-pos vide" ${st}><span class="no">${n}</span><button type="button" class="qg-ed" data-poser="${n}">Vide</button></div>`);
    }
    return `<div class="qg-pan">${H.join('') || '<p class="qg-aide">Aucune position trouvée. Change le filtre ou le mot-clé.</p>'}</div>`;
  }
  function carte(d, K, st) {
    const type = d.position_fin ? 'double' : K.length > 1 ? 'tandem' : 'simple', a = conflit(d);
    return `<div class="qg-pos ${K.some(k => k.etat === 'OFF') ? 'off' : ''}" data-disj="${d.id}" ${st}><span class="no">${d.position_debut}${d.position_fin ? `<i aria-hidden="true"></i>${d.position_fin}` : ''}</span><div>${K.map((k, i) => {
      const L = locauxDe(k), off = k.etat === 'OFF';
      return `<div class="qg-ci"><div><button type="button" class="qg-ed" data-editer="${k.id}">${K.length > 1 ? k.cote + '. ' : ''}${esc(libCircuit(k))}</button>
        <small>${k.amperage ? k.amperage + ' A, ' : ''}${type}${d.calibre_fil && !i ? `, fil ${esc(d.calibre_fil)}` : ''} <span class="qg-v ${k.statut_verification}">${VERIF[k.statut_verification]}</span></small>
        ${off ? `<small class="qg-off">OFF : ${esc(k.raison_off || 'sans raison inscrite')}</small>` : ''}${L.length ? `<small>${L.map(l => esc(nomL(l))).join(', ')}</small>` : ''}${!i && d.note ? `<small>${esc(d.note)}</small>` : ''}${!i && a ? `<small class="qg-verrou">Interverrouillé avec ${pos(a)}</small>` : ''}</div>
        <button type="button" class="qg-sw ${off ? 'off' : ''}" data-bascule="${k.id}" aria-label="Position ${pos(d, k)}, ${esc(libCircuit(k))} : ${k.etat}. Changer.">${k.etat}</button></div>`;
    }).join('')}</div></div>`;
  }
  const trouver = id => tous().find(x => x.k.id === id);
  function basculer(id) {
    const o = trouver(id); if (!o) return; const { d, k } = o, nom = `${pos(d, k)}, ${libCircuit(k)}`;
    if (k.etat === 'ON') {
      dialogue(`<form>${entete(`Consigner OFF : ${nom}`)}<div class="corps">${champ('Raison (facultative)', '<input name="raison" maxlength="200" autofocus>', 1)}</div>${pied('Consigner OFF')}</form>`,
        async fd => !!await majCircuit(k, { etat: 'OFF', raison_off: txt(fd, 'raison') }, `${pos(d, k)} consigné OFF`));
      return;
    }
    const a = conflit(d), ka = a && circuits(a).find(x => x.etat === 'ON');
    if (!ka) return majCircuit(k, { etat: 'ON' }, `${pos(d, k)} consigné ON`);
    const dlg = dialogue(`<form>${entete('Interverrouillage')}<div class="corps"><p class="champ large">${esc(libCircuit(ka))} (${pos(a)}) est encore consigné ON. L’interverrouillage mécanique empêche les deux d’être ON ensemble.</p></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="button" class="btn" data-deux>Garder les deux ON</button><button type="submit" class="btn primaire">Mettre ${esc(libCircuit(ka))} à OFF</button></div></form>`, async () => {
      const r = await sb.from('qg_circuits').update({ etat: 'OFF', raison_off: 'Interverrouillage' }).eq('id', ka.id);
      if (r.error) { toast('Échec, rien n’a été enregistré : ' + msg(r.error)); return false; }
      return !!await majCircuit(k, { etat: 'ON' }, `${pos(d, k)} ON, ${pos(a)} OFF`);
    });
    dlg.querySelector('[data-deux]').onclick = async e => { e.target.disabled = true; if (await majCircuit(k, { etat: 'ON' }, `${pos(d, k)} consigné ON`)) dlg.close(); else e.target.disabled = false; };
  }
  function poser(n) {
    const p = panneauActif();
    dialogue(`<form>${entete(`Position ${n}`)}<div class="corps">${champ('Type de disjoncteur', '<select name="type"><option value="simple">Simple</option><option value="tandem">Tandem (côtés A et B)</option></select>', 1)}<p class="champ large qg-aide">Pour un double, ajoute deux simples voisins de même parité, puis lie-les dans la fiche.</p></div>${pied('Ajouter le disjoncteur')}</form>`,
      async fd => { const id = await ecrire(sb.rpc('qg_poser', { p_panneau: p.id, p_position: n, p_tandem: fd.get('type') === 'tandem' }), `Disjoncteur ajouté à la position ${n}`);
        if (!id) return false; const k = S.qgCircuits.find(x => x.disjoncteur_id === id && x.cote === 'A'); if (k) setTimeout(() => ficheCircuit(k.id), 0); });
  }
  function ficheCircuit(id) {
    const o = trouver(id); if (!o) return; const { p, d, k } = o, K = circuits(d), mes = new Set(locauxDe(k).map(l => l.id));
    const voisin = !d.position_fin && K.length === 1 && disjoncteurs(p).find(x => x.position_debut === d.position_debut + 2 && !x.position_fin && circuits(x).length === 1);
    const h = (S.qgHistorique || []).filter(x => x.disjoncteur_id === d.id && (!x.cote || x.cote === k.cote)).sort((a, b) => b.cree_le.localeCompare(a.cree_le)).slice(0, 15);
    const val = (ch, v) => v == null ? 'vide' : ch === 'statut_verification' ? VERIF[v] || v : ch === 'actif' ? (v === 'true' ? 'oui' : 'non') : v;
    const dlg = dialogue(`<form>${entete(`${p.nom}, position ${pos(d, k)}`)}<div class="corps">
      ${champ('Description', `<input name="description" maxlength="200" value="${esc(k.description)}">`, 1)}${champ('Ampérage (A)', `<input name="amperage" type="number" min="1" max="1000" value="${k.amperage ?? ''}">`)}${champ('Calibre de fil', `<input name="calibre" maxlength="30" placeholder="ex. 14/2" value="${esc(d.calibre_fil)}">`)}
      ${champ('Note', `<input name="note" maxlength="400" value="${esc(d.note)}">`, 1)}
      ${champ('Vérification', `<select name="verif">${Object.entries(VERIF).map(([v, l]) => opt(v, l, v === k.statut_verification)).join('')}</select>`)}${champ('Méthode', `<input name="methode" maxlength="200" placeholder="ex. disjoncteur coupé, prises mortes" value="${esc(k.methode_verification)}">`)}
      ${k.verifie_le ? `<p class="champ large qg-aide">Vérifié le ${jourDate(cleJour(k.verifie_le))} à ${fmtHeure.format(new Date(k.verifie_le))}.</p>` : ''}
      <fieldset class="champ large qg-cases"><legend>Locaux alimentés</legend>${locaux().map(l => `<label><input type="checkbox" name="locaux" value="${l.id}" ${mes.has(l.id) ? 'checked' : ''}> ${esc(court(l))} ${esc(nomL(l))}</label>`).join('')}</fieldset>
      ${PT.blocCircuit(k)}<div class="champ large qg-boutons">${voisin ? `<button type="button" class="btn" data-lier>Lier à la position ${d.position_debut + 2}</button>` : ''}${d.position_fin ? '<button type="button" class="btn" data-delier>Délier le double</button>' : ''}<button type="button" class="btn danger" data-vider>Marquer la position vide</button></div>
      ${h.length ? `<details class="champ large"><summary>Historique (${h.length})</summary><ul class="qg-histo">${h.map(x => `<li>${jourDate(cleJour(x.cree_le))} ${fmtHeure.format(new Date(x.cree_le))}, ${CHAMPS[x.champ] || x.champ} : ${esc(val(x.champ, x.ancienne_valeur))} → ${esc(val(x.champ, x.nouvelle_valeur))}</li>`).join('')}</ul></details>` : ''}
      </div>${pied('Enregistrer')}</form>`, async fd => !!await ecrire(sb.rpc('qg_circuit_enregistrer', { p: { id: k.id, description: txt(fd, 'description'), amperage: nb(fd, 'amperage'), calibre_fil: txt(fd, 'calibre'), note: txt(fd, 'note'), statut_verification: fd.get('verif'), methode_verification: txt(fd, 'methode'), locaux: fd.getAll('locaux') } }), `Position ${pos(d, k)} enregistrée`));
    const b = dlg.querySelector('[data-lier]'); if (b) b.onclick = () => { dlg.close(); lier(d, k, voisin); };
    ouiNon(dlg, '[data-delier]', `Confirmer : deux simples, ${d.position_debut} et ${d.position_fin}, avec les mêmes données`, async x => { x.disabled = true; if (await ecrire(sb.rpc('qg_delier', { p_id: d.id }), 'Double délié')) dlg.close(); else x.disabled = false; });
    ouiNon(dlg, '[data-vider]', `Confirmer : vider la position ${pos(d)}${K.length > 1 ? ' (côtés A et B)' : ''}`, async x => { x.disabled = true; if (await ecrire(sb.from('qg_disjoncteurs').update({ actif: false }).eq('id', d.id), `Position ${pos(d)} vide`)) dlg.close(); else x.disabled = false; });
  }
  // Aperçu de la fusion, avant d'écrire. Mêmes règles que qg_lier() dans la base.
  function lier(d, k, v) {
    const m = circuits(v)[0], union = (a, b) => [...new Set([a, b].filter(Boolean))].join(' / '), off = [k, m].some(x => x.etat === 'OFF');
    dialogue(`<form>${entete(`Lier ${d.position_debut} et ${v.position_debut} en double`)}<div class="corps"><dl class="champ large qg-dl"><dt>Description</dt><dd>${esc(union(k.description, m.description) || 'vide')}</dd>
      <dt>Ampérage</dt><dd>${k.amperage === m.amperage ? `${k.amperage ?? '?'} A` : `${Math.max(k.amperage || 0, m.amperage || 0)} A retenu (${k.amperage ?? '?'} A et ${m.amperage ?? '?'} A, gardés en note)`}</dd>
      <dt>État</dt><dd>${off ? 'OFF' + (union(k.raison_off, m.raison_off) ? ' : ' + esc(union(k.raison_off, m.raison_off)) : '') : 'ON'}</dd>${union(d.note, v.note) ? `<dt>Note</dt><dd>${esc(union(d.note, v.note))}</dd>` : ''}<dt>Vérification</dt><dd>À confirmer</dd></dl></div>${pied('Lier en double')}</form>`,
      async () => !!await ecrire(sb.rpc('qg_lier', { p_id: d.id }), `Positions ${d.position_debut} et ${v.position_debut} liées`));
  }
  function fichePanneau(p) {
    const d = dialogue(`<form>${entete(p ? p.nom : 'Ajouter un panneau')}<div class="corps">${champ('Nom', `<input name="nom" required maxlength="80" placeholder="ex. Panneau n° 3" value="${esc(p?.nom)}" ${p ? '' : 'autofocus'}>`, 1)}
      ${'code' in (p || S.qgPanneaux[0] || {}) ? champ('Code sur les étiquettes', `<input name="code" maxlength="4" pattern="[A-Za-z0-9]{1,4}" title="1 à 4 lettres ou chiffres" placeholder="ex. P3" value="${esc(p?.code)}">`) : ''}${champ('Ampérage principal (A)', `<input name="amperage" type="number" min="1" max="1000" value="${p?.amperage_principal ?? ''}">`)}${champ('Nombre de positions', `<input name="positions" type="number" min="1" max="84" required value="${p?.nb_positions ?? 12}">`)}
      ${champ('Marque et modèle', `<input name="marque" maxlength="80" value="${esc(p?.marque_modele)}">`)}${champ('Local', `<select name="local_id">${optsLocaux(p?.local_id)}</select>`)}${lot52() ? champ('Fiche du Registre (pour son tag NFC)', `<select name="objet_id">${optsEquip(p?.objet_id)}</select>`, 1) : ''}${champ('Notes', `<textarea name="notes" maxlength="600">${esc(p?.notes)}</textarea>`, 1)}</div>
      ${pied(p ? 'Enregistrer' : 'Ajouter', p ? '<button type="button" class="btn danger gauche" data-retirer>Retirer</button>' : '')}</form>`, async fd => {
      const x = { nom: txt(fd, 'nom'), amperage_principal: nb(fd, 'amperage'), nb_positions: nb(fd, 'positions'), marque_modele: txt(fd, 'marque'), local_id: txt(fd, 'local_id'), notes: txt(fd, 'notes'), ...(lot52() ? { objet_id: txt(fd, 'objet_id') } : {}), ...(fd.has('code') ? { code: txt(fd, 'code')?.toUpperCase() || null } : {}) };
      if (p) return !!await ecrire(sb.from('qg_panneaux').update(x).eq('id', p.id), 'Panneau enregistré');
      const r = await ecrire(sb.from('qg_panneaux').insert({ ...x, ordre: Math.max(0, ...S.qgPanneaux.map(y => y.ordre)) + 1 }).select('*').single(), 'Panneau ajouté');
      if (r?.id) aller('panneaux', { qgPanneau: r.id }); return !!r;
    });
    if (p) ouiNon(d, '[data-retirer]', 'Confirmer : retirer ce panneau', async b => { b.disabled = true; if (await ecrire(sb.from('qg_panneaux').update({ actif: false }).eq('id', p.id), 'Panneau retiré, ses circuits sont gardés')) d.close(); else b.disabled = false; });
  }

  /* ================= Lot 52 ================= */
  const absent = () => `<section class="bloc"><div class="vide">${MSG_LOT52}</div></section>`;
  const optsEquip = v => opt('', '—', !v) + equipements().map(({ o }) => opt(o.id, `${o.numero_enregistrement} ${o.libelle}`, o.id === v)).join('');
  const frequence = m => m % 12 === 0 ? (m === 12 ? 'chaque année' : `aux ${m / 12} ans`) : m === 1 ? 'chaque mois' : `aux ${m} mois`;
  const quandDu = d => { const n = ecart(d); return n < 0 ? `En retard de ${-n} jour${n < -1 ? 's' : ''}` : n === 0 ? 'Dû aujourd’hui' : `Dû le ${jour(d)}, dans ${n} jour${n > 1 ? 's' : ''}`; };
  const lienAction = a => a ? `<button type="button" class="qg-lien" data-action="${a.id}">Action ${esc(numero('actions', a))}</button>` : '';

  /* ---------- Entretien ---------- */
  // Les vérifications du Registre (fréquence par famille) sont affichées avec le reste, sans être dupliquées.
  const verifications = () => equipements().filter(({ o }) => o.date_echeance).map(({ x, o }) => ({ verif: true, id: o.id, titre: `Vérifier : ${o.libelle}`, objet_id: o.id, local_id: x.local_id, prochaine_le: o.date_echeance, avance_jours: 30, dernier: o.date_derniere_verification }));
  const programme = () => [...entretiens(), ...verifications()].sort((a, b) => (a.prochaine_le || '9').localeCompare(b.prochaine_le || '9') || a.titre.localeCompare(b.titre, 'fr'));
  const estDu = e => e.prochaine_le && (!!e.action_id || ecart(e.prochaine_le) <= e.avance_jours);
  const dus = () => programme().filter(estDu);
  function rangEntretien(e) {
    const l = e.local_id && parId(S.qgLocaux, e.local_id), o = e.objet_id && parId(S.regObjets || [], e.objet_id), a = e.action_id && parId(S.actions, e.action_id), der = e.verif ? null : faits(e)[0];
    const infos = [l && nomL(l), o && (e.verif ? o.numero_enregistrement : `${o.numero_enregistrement} ${o.libelle}`), e.verif ? 'au Registre' : frequence(e.intervalle_mois), der && `fait le ${jour(der.fait_le)}`, e.dernier && `vérifié le ${jour(e.dernier)}`].filter(Boolean);
    return `<li><div><b>${esc(e.titre)}</b><small>${infos.map(esc).join(', ')}</small><small class="${e.prochaine_le && ecart(e.prochaine_le) < 0 ? 'qg-off' : estDu(e) ? 'qg-bientot' : ''}">${e.prochaine_le ? quandDu(e.prochaine_le) + '.' : 'Inscris la dernière fois, ou une échéance, pour le démarrer.'} ${a ? lienAction(a) : e.prochaine_le && !e.verif && !estDu(e) ? `Action créée le ${jour(plusJours(e.prochaine_le, -e.avance_jours))}.` : ''}</small></div>
      <div class="qg-boutons">${e.verif ? `<button type="button" class="btn" data-objet="${e.id}">Vérifier</button>` : `<button type="button" class="btn ${estDu(e) ? 'primaire' : ''}" data-fait="${e.id}">Fait</button><button type="button" class="btn" data-entretien="${e.id}">Modifier</button>`}</div></li>`;
  }
  function entretienHtml() {
    if (!lot52()) return absent();
    const P = programme(), an = e => ecart(e.prochaine_le) <= 365;
    const G = [['À faire', P.filter(estDu)], ['Dans l’année', P.filter(e => e.prochaine_le && !estDu(e) && an(e))], ['Plus tard', P.filter(e => e.prochaine_le && !estDu(e) && !an(e))], ['À démarrer', P.filter(e => !e.prochaine_le)]];
    const pid = S.reglages.find(r => r.cle === 'qg_projet')?.valeur || '';
    return `<div class="outils"><button type="button" class="btn" data-nouveau="entretien">＋ Ajouter un entretien</button><label class="qg-projet"><span>Projet des Actions</span><select data-projet>${opt('', 'Hors projet', !pid)}${S.projets.filter(p => (!p.archive_le && !['Terminé', 'Annulé', 'Abandonné'].includes(p.statut)) || p.id === pid).map(p => opt(p.id, p.titre, p.id === pid)).join('')}</select></label></div>
      ${P.length ? G.filter(g => g[1].length).map(([t, L]) => `<section class="bloc qg-groupe"><header><h2>${t}</h2><span class="nb">${L.length}</span></header><ul class="qg-rangs">${L.map(rangEntretien).join('')}</ul></section>`).join('') : '<section class="bloc"><div class="vide">Aucun entretien. Commence par « Ajouter un entretien ».</div></section>'}
      <p class="qg-aide">Terminer l’Action inscrit l’entretien comme fait. L’annuler ou la supprimer saute ce tour.</p>`;
  }
  function inscrire(e) {
    if (!e) return;
    dialogue(`<form>${entete(e.titre)}<div class="corps">${champ('Fait le', `<input name="fait_le" type="date" required value="${aujourdhui()}" max="${aujourdhui()}">`)}${champ('Coût ($)', '<input name="cout" type="number" min="0" step="0.01" inputmode="decimal">')}
      ${champ('Fait par', `<select name="personne_id">${opt('', 'Moi', true)}${S.personnes.filter(p => p.actif && p.nature !== 'IA' && !p.est_titulaire).map(p => opt(p.id, p.nom)).join('')}</select>`, 1)}${champ('Note', '<textarea name="note" maxlength="1000"></textarea>', 1)}
      <p class="champ large qg-aide">Prochaine échéance : ${frequence(e.intervalle_mois)}, à partir de cette date.${e.action_id ? ' L’Action liée sera terminée.' : ''}</p></div>${pied('Inscrire')}</form>`, async fd => {
      const r = await sb.rpc('qg_entretien_fait', { p: { id: e.id, fait_le: fd.get('fait_le'), cout: nb(fd, 'cout'), personne_id: txt(fd, 'personne_id'), note: txt(fd, 'note') } });
      if (r.error) { toast('Échec, rien n’a été enregistré : ' + msg(r.error)); return false; }
      toast(`Fait. Prochaine échéance : ${jour(r.data)}`); await c.rafraichir(); return true;
    });
  }
  function ficheEntretien(e, defaut = {}) {
    const x = e || { intervalle_mois: 12, avance_jours: 14, ...defaut }, H = e ? faits(e) : [], total = H.reduce((s, r) => s + (+r.cout || 0), 0);
    const d = dialogue(`<form>${entete(e ? 'Modifier l’entretien' : 'Ajouter un entretien')}<div class="corps">${champ('Quoi', `<input name="titre" required maxlength="160" value="${esc(x.titre)}" ${e ? '' : 'autofocus'}>`, 1)}
      ${champ('Local', `<select name="local_id">${optsLocaux(x.local_id)}</select>`)}${champ('Équipement', `<select name="objet_id">${optsEquip(x.objet_id)}</select>`)}
      ${champ('Tous les combien de mois', `<input name="intervalle" type="number" min="1" max="240" required value="${x.intervalle_mois}">`)}${champ('Prochaine échéance', `<input name="prochaine_le" type="date" value="${x.prochaine_le || ''}">`)}
      ${champ('Créer l’Action combien de jours avant', `<input name="avance" type="number" min="0" max="365" required value="${x.avance_jours}">`)}${champ('Notes (copiées dans l’Action)', `<textarea name="notes" maxlength="1000">${esc(x.notes)}</textarea>`, 1)}
      ${H.length ? `<div class="champ large"><span>Historique${total ? `, ${argent(total)} au total` : ''}</span><ul class="qg-histo">${H.map(r => `<li>${jour(r.fait_le)}${r.cout != null ? ', ' + argent(r.cout) : ''}${r.personne_id ? ', ' + esc(parId(S.personnes, r.personne_id)?.nom || '') : ''}${r.note ? ' : ' + esc(r.note) : ''}</li>`).join('')}</ul></div>` : ''}</div>
      ${pied(e ? 'Enregistrer' : 'Ajouter', e ? '<button type="button" class="btn danger gauche" data-retirer>Retirer</button>' : '')}</form>`, async fd => !!await ecrire(sb.rpc('qg_entretien_enregistrer', { p: { id: e?.id || null, titre: txt(fd, 'titre'), local_id: txt(fd, 'local_id'), objet_id: txt(fd, 'objet_id'), intervalle_mois: nb(fd, 'intervalle'), prochaine_le: txt(fd, 'prochaine_le'), avance_jours: nb(fd, 'avance'), notes: txt(fd, 'notes') } }), 'Entretien enregistré'));
    if (e) ouiNon(d, '[data-retirer]', 'Confirmer : retirer, et annuler son Action', async b => { b.disabled = true; if (await ecrire(sb.rpc('qg_programme_retirer', { p_table: 'entretien', p_id: e.id }), 'Entretien retiré')) d.close(); else b.disabled = false; });
  }

  /* ---------- Listes saisonnières ---------- */
  const itemsDe = l => S.qgListesItems.filter(i => i.liste_id === l.id && i.actif).sort((a, b) => a.ordre - b.ordre || a.cree_le.localeCompare(b.cree_le));
  function saisons() {
    if (!lot52()) return absent();
    const L = S.qgListes.filter(l => l.actif).sort((a, b) => (b.action_id ? 1 : 0) - (a.action_id ? 1 : 0) || a.prochaine_le.localeCompare(b.prochaine_le));
    return `<div class="outils"><button type="button" class="btn" data-nouveau="liste">＋ Ajouter une liste</button></div>${L.length ? `<div class="qg-trois">${L.map(l => {
      const I = itemsDe(l), n = I.filter(i => i.fait_le).length, a = l.action_id && parId(S.actions, l.action_id);
      return `<section class="bloc qg-fiche"><h2>${esc(l.titre)}</h2><p>${a ? `En cours, à terminer d’ici le ${jour(a.echeance || l.prochaine_le)}. ${lienAction(a)}` : `Prochaine fois : ${jour(l.prochaine_le)}.`}${l.derniere_le ? ` Terminée le ${jour(l.derniere_le)}.` : ''}</p>
        ${I.length ? `<div class="qg-jauge" role="img" aria-label="${n} sur ${I.length}"><i style="width:${n / I.length * 100}%"></i></div><p class="qg-aide">${n} sur ${I.length}</p>` : ''}
        ${I.map(i => `<label class="qg-coche ${i.fait_le ? 'ok' : ''}"><input type="checkbox" data-qg-coche="${i.id}" ${i.fait_le ? 'checked' : ''}><span>${esc(i.texte)}</span></label>`).join('')}
        <div class="qg-boutons"><button type="button" class="btn" data-liste="${l.id}">Modifier la liste</button></div></section>`; }).join('')}</div>` : '<section class="bloc"><div class="vide">Aucune liste. Commence par « Ajouter une liste ».</div></section>'}
      <p class="qg-aide">Chaque liste revient tous les ans à la même date, avec une seule Action. Tout cocher la termine. Les coches s’effacent au départ de la saison suivante.</p>`;
  }
  function ficheListe(l) {
    const I = l ? itemsDe(l) : [], ids = new Map(I.map(i => [i.texte, i.id]));
    const d = dialogue(`<form>${entete(l ? 'Modifier la liste' : 'Ajouter une liste')}<div class="corps">${champ('Titre', `<input name="titre" required maxlength="120" value="${esc(l?.titre)}" ${l ? '' : 'autofocus'}>`, 1)}
      ${champ('Prochaine fois (revient chaque année)', `<input name="prochaine_le" type="date" required value="${l?.prochaine_le || ''}">`)}${champ('Jours pour la terminer', `<input name="duree" type="number" min="0" max="180" required value="${l?.duree_jours ?? 21}">`)}
      ${champ('À faire (une ligne par tâche)', `<textarea name="items" rows="9" maxlength="6000">${esc(I.map(i => i.texte).join('\n'))}</textarea>`, 1)}</div>
      ${pied(l ? 'Enregistrer' : 'Ajouter', l ? '<button type="button" class="btn danger gauche" data-retirer>Retirer</button>' : '')}</form>`, async fd => {
      // Une ligne inchangée garde sa coche; une ligne reformulée est une nouvelle ligne.
      const items = (fd.get('items') || '').split('\n').map(t => t.trim()).filter(Boolean).map(texte => { const id = ids.get(texte) || null; ids.delete(texte); return { id, texte }; });
      return !!await ecrire(sb.rpc('qg_liste_enregistrer', { p: { id: l?.id || null, titre: txt(fd, 'titre'), prochaine_le: fd.get('prochaine_le'), duree_jours: nb(fd, 'duree'), items } }), 'Liste enregistrée');
    });
    if (l) ouiNon(d, '[data-retirer]', 'Confirmer : retirer, et annuler son Action', async b => { b.disabled = true; if (await ecrire(sb.rpc('qg_programme_retirer', { p_table: 'liste', p_id: l.id }), 'Liste retirée')) d.close(); else b.disabled = false; });
  }

  /* ---------- Équipements ---------- */
  function equipementsHtml() {
    if (!lot52()) return absent();
    const EQ = equipements(), L = locaux(), G = [...L.map(l => [nomL(l), EQ.filter(y => y.x.local_id === l.id)]), ['Sans local', EQ.filter(y => !y.x.local_id || !L.some(l => l.id === y.x.local_id))]];
    return `<div class="outils"><button type="button" class="btn" data-nouveau="equipement">＋ Ajouter un équipement</button></div>${EQ.length ? G.filter(g => g[1].length).map(([t, Y]) => `<section class="bloc qg-groupe"><header><h2>${esc(t)}</h2><span class="nb">${Y.length}</span></header><ul class="qg-rangs">${Y.map(({ x, o }) => {
      const n = entretiens().filter(e => e.objet_id === o.id).length;
      return `<li><div><b>${esc(o.libelle)}</b><small>${[o.numero_enregistrement, o.reference_externe, n ? `${n} entretien${n > 1 ? 's' : ''}` : '', o.tag_ecrit_le ? 'tag écrit' : 'sans tag', o.etat === 'en_reparation' ? 'en réparation' : ''].filter(Boolean).map(esc).join(', ')}</small></div>
        <div class="qg-boutons"><button type="button" class="btn" data-assigner="${o.id}">Changer de local</button><button type="button" class="btn" data-entretien-pour="${o.id}">＋ Entretien</button><button type="button" class="btn" data-objet="${o.id}">Fiche et tag</button></div></li>`; }).join('')}</ul></section>`).join('') : '<section class="bloc"><div class="vide">Aucun équipement. Commence par « Ajouter un équipement » : chauffe-eau, thermopompe, génératrice, panneau…</div></section>'}
      <p class="qg-aide">« Fiche et tag » ouvre le Registre, où se trouve la section Tag NFC.</p>`;
  }
  function ficheEquipement(id) {
    const o = id && parId(S.regObjets, id), x = o && S.qgEquipements.find(y => y.objet_id === id);
    if (o) return dialogue(`<form>${entete(`${o.numero_enregistrement}, ${o.libelle}`)}<div class="corps">${champ('Local', `<select name="local_id">${optsLocaux(x?.local_id)}</select>`, 1)}</div>${pied('Enregistrer')}</form>`,
      async fd => !!await ecrire(sb.rpc('qg_equipement_enregistrer', { p: { objet_id: o.id, local_id: txt(fd, 'local_id') } }), 'Local enregistré'));
    const miroirs = new Set((S.regMiroirs || []).map(m => m.famille_id)), F_ = (S.regFamilles || []).filter(f => !f.archivee && f.prefixe !== 'LOC' && !miroirs.has(f.id)).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const deja = new Set(S.qgEquipements.map(y => y.objet_id)), libres = (S.regObjets || []).filter(y => y.etat !== 'archive' && !deja.has(y.id) && !y.source_table && F_.some(f => f.id === y.famille_id)).sort((a, b) => a.numero_enregistrement.localeCompare(b.numero_enregistrement));
    const d = dialogue(`<form>${entete('Ajouter un équipement')}<div class="corps">${libres.length ? champ('Fiche du Registre', `<select name="objet_id">${opt('', 'Créer une nouvelle fiche', true)}${libres.map(y => opt(y.id, `${y.numero_enregistrement} ${y.libelle}`)).join('')}</select>`, 1) : ''}
      <div class="champ large qg-neuf">${champ('Nom', '<input name="libelle" maxlength="160" placeholder="ex. Thermopompe du salon" autofocus>', 1)}${champ('Famille', `<select name="famille_id">${F_.map(f => opt(f.id, `${f.prefixe} ${f.nom}`, f.prefixe === 'MAI')).join('')}</select>`)}${champ('N° de série ou modèle', '<input name="reference" maxlength="120">')}${champ('Notes', '<textarea name="notes" maxlength="1000"></textarea>', 1)}</div>
      ${champ('Local', `<select name="local_id">${optsLocaux(S.filtres.qgLocal)}</select>`, 1)}<p class="champ large qg-aide">Une nouvelle fiche reçoit un numéro définitif du Registre.</p></div>${pied('Ajouter')}</form>`, async fd => {
      const ex = txt(fd, 'objet_id'); if (!ex && !txt(fd, 'libelle')) { toast('Donne un nom à l’équipement'); return false; }
      return !!await ecrire(sb.rpc('qg_equipement_enregistrer', { p: ex ? { objet_id: ex, local_id: txt(fd, 'local_id') } : { libelle: txt(fd, 'libelle'), famille_id: fd.get('famille_id'), reference_externe: txt(fd, 'reference'), notes: txt(fd, 'notes'), local_id: txt(fd, 'local_id') } }), 'Équipement ajouté');
    });
    const s = d.querySelector('[name=objet_id]'); if (s) s.onchange = () => { d.querySelector('.qg-neuf').hidden = !!s.value; };
  }

  /* ---------- Achats à prévoir ---------- */
  function achats() {
    if (!lot52()) return absent();
    const R = { Haute: 0, Normale: 1, Basse: 2 }, A = S.qgAchats.filter(a => a.actif).sort((a, b) => R[a.priorite] - R[b.priorite] || a.titre.localeCompare(b.titre, 'fr')), Y = [...new Set(A.map(a => a.annee))].sort((a, b) => (a || 9999) - (b || 9999));
    return `<div class="outils"><button type="button" class="btn" data-nouveau="achat">＋ Ajouter un achat à prévoir</button></div>${A.length ? Y.map(y => {
      const L = A.filter(a => a.annee === y), reste = L.filter(a => !a.achat_id), sans = reste.filter(a => a.budget == null).length;
      return `<section class="bloc qg-groupe"><header><h2>${y || 'Sans année'}</h2><span class="nb">${L.length}</span></header><ul class="qg-rangs">${L.map(a => {
        const l = a.local_id && parId(S.qgLocaux, a.local_id), f = a.achat_id && parId(S.achats, a.achat_id);
        return `<li><div><b>${esc(a.titre)}</b><small>${[l && nomL(l), a.budget != null ? argent(a.budget) : 'budget à préciser', `priorité ${a.priorite.toLowerCase()}`].filter(Boolean).map(esc).join(', ')}</small>${a.notes ? `<small>${esc(a.notes)}</small>` : ''}${a.lien ? `<small><a href="${esc(a.lien)}" target="_blank" rel="noopener noreferrer">Voir le produit</a></small>` : ''}${f ? `<small class="qg-bientot">Envoyé : <button type="button" class="qg-lien" data-achat="${f.id}">${esc(numero('achats', f))}, ${esc(f.statut)}</button></small>` : ''}</div>
          <div class="qg-boutons">${a.achat_id ? '' : `<button type="button" class="btn" data-envoyer="${a.id}">Envoyer aux Achats</button>`}<button type="button" class="btn" data-prevu="${a.id}">Modifier</button></div></li>`; }).join('')}</ul>
        <p class="qg-total"><span>Reste à prévoir${sans ? ` (${sans} sans budget)` : ''}</span><b>${argent(reste.reduce((s, a) => s + (+a.budget || 0), 0))}</b></p></section>`; }).join('') : '<section class="bloc"><div class="vide">Aucun achat à prévoir. Commence par « Ajouter un achat à prévoir ».</div></section>'}`;
  }
  function ficheAchat(a) {
    const d = dialogue(`<form>${entete(a ? 'Modifier l’achat à prévoir' : 'Ajouter un achat à prévoir')}<div class="corps">${champ('Quoi', `<input name="titre" required maxlength="160" value="${esc(a?.titre)}" ${a ? '' : 'autofocus'}>`, 1)}${champ('Année visée', `<input name="annee" type="number" min="2020" max="2100" value="${a ? a.annee ?? '' : +aujourdhui().slice(0, 4) + 1}">`)}${champ('Budget ($)', `<input name="budget" type="number" min="0" step="0.01" value="${a?.budget ?? ''}">`)}
      ${champ('Priorité', `<select name="priorite">${['Haute', 'Normale', 'Basse'].map(p => opt(p, p, p === (a?.priorite || 'Normale'))).join('')}</select>`)}${champ('Local', `<select name="local_id">${optsLocaux(a?.local_id)}</select>`)}${champ('Lien du produit', `<input name="lien" type="url" maxlength="500" value="${esc(a?.lien)}">`, 1)}${champ('Notes', `<textarea name="notes" maxlength="1000">${esc(a?.notes)}</textarea>`, 1)}</div>
      ${pied(a ? 'Enregistrer' : 'Ajouter', a ? '<button type="button" class="btn danger gauche" data-retirer>Retirer</button>' : '')}</form>`, async fd => {
      const x = { titre: txt(fd, 'titre'), annee: nb(fd, 'annee'), budget: nb(fd, 'budget'), priorite: fd.get('priorite'), local_id: txt(fd, 'local_id'), lien: txt(fd, 'lien'), notes: txt(fd, 'notes') };
      return !!await ecrire(a ? sb.from('qg_achats_prevus').update(x).eq('id', a.id) : sb.from('qg_achats_prevus').insert(x), 'Achat à prévoir enregistré');
    });
    if (a) ouiNon(d, '[data-retirer]', 'Confirmer : retirer de la liste', async b => { b.disabled = true; if (await ecrire(sb.from('qg_achats_prevus').update({ actif: false }).eq('id', a.id), 'Achat à prévoir retiré')) d.close(); else b.disabled = false; });
  }

  // Lien direct #qg=NUMÉRO (page du tag) : un local mène à son plan, un panneau à ses positions, le reste aux équipements.
  function lienDirect(hash) {
    const m = /^qg=(.+)$/.exec(hash || ''); if (!m) return false;
    let num = ''; try { num = decodeURIComponent(m[1]).trim().toUpperCase(); } catch { return false; }
    history.replaceState(null, '', location.pathname + '#qg');
    const o = actif() && (S.regObjets || []).find(x => x.numero_enregistrement.toUpperCase() === num), l = o && locaux().find(x => x.objet_id === o.id), p = o && panneaux().find(x => x.objet_id === o.id);
    S.filtres = {};
    if (l) { S.vue = 'qg'; S.filtres = { sous: 'plans', qgLocal: l.id, qgEtage: l.etage_id }; c.rendre(); } else if (p) aller('panneaux', { qgPanneau: p.id }); else aller('equipements');
    return true;
  }

  /* ---------- Urgence ---------- */
  function urgence() {
    const U = S.qgUrgences.filter(u => u.actif).sort(parOrdre);
    return `<div class="outils"><button type="button" class="btn" data-nouveau="urgence">＋ Ajouter une fiche</button></div>${U.length ? `<div class="qg-trois">${U.map(u => {
      const l = u.local_id && parId(S.qgLocaux, u.local_id), p = u.personne_id && parId(S.personnes, u.personne_id), tel = p?.telephone && p.telephone.replace(/[^\d+]/g, '');
      return `<section class="bloc qg-fiche"><h2>${esc(u.titre)}</h2><ol>${u.etapes.split('\n').map(x => x.trim()).filter(Boolean).map(x => `<li class="${aCompleter(x) ? 'trou' : ''}">${esc(x)}</li>`).join('')}</ol>
        <dl>${l ? `<dt>Local</dt><dd><button type="button" class="qg-lien" data-local="${l.id}">${esc(nomL(l))}</button></dd>` : ''}${p ? `<dt>Contact</dt><dd>${esc(p.nom)}${tel ? `<br><a href="tel:${esc(tel)}">${esc(p.telephone)}</a>` : ''}</dd>` : ''}</dl>
        <button type="button" class="btn" data-urgence="${u.id}">Modifier</button>${fichiersHtml('urgence', u.id)}</section>`; }).join('')}</div>` : '<section class="bloc"><div class="vide">Aucune fiche. Commence par « Ajouter une fiche ».</div></section>'}
      <p class="qg-aide">Les textes restent lisibles hors ligne sur un appareil où ORBITE a déjà été ouvert. Les photos demandent le réseau.</p>`;
  }
  function ficheUrgence(u) {
    const d = dialogue(`<form>${entete(u ? u.titre : 'Ajouter une fiche d’urgence')}<div class="corps">${champ('Titre', `<input name="titre" required maxlength="100" value="${esc(u?.titre)}" ${u ? '' : 'autofocus'}>`, 1)}${champ('Étapes (une par ligne)', `<textarea name="etapes" rows="8" maxlength="4000">${esc(u?.etapes)}</textarea>`, 1)}
      ${champ('Local', `<select name="local_id">${optsLocaux(u?.local_id)}</select>`)}${champ('Contact (Parties prenantes)', `<select name="personne_id">${opt('', '—', !u?.personne_id)}${S.personnes.filter(p => (p.actif && p.nature !== 'IA') || p.id === u?.personne_id).map(p => opt(p.id, p.nom, p.id === u?.personne_id)).join('')}</select>`)}</div>
      ${pied(u ? 'Enregistrer' : 'Ajouter', u ? '<button type="button" class="btn danger gauche" data-retirer>Retirer</button>' : '')}</form>`, async fd => {
      const x = { titre: txt(fd, 'titre'), etapes: txt(fd, 'etapes') || '', local_id: txt(fd, 'local_id'), personne_id: txt(fd, 'personne_id') };
      return !!await ecrire(u ? sb.from('qg_urgences').update(x).eq('id', u.id) : sb.from('qg_urgences').insert({ ...x, ordre: Math.max(0, ...S.qgUrgences.map(y => y.ordre)) + 1 }), 'Fiche enregistrée');
    });
    if (u) ouiNon(d, '[data-retirer]', 'Confirmer : retirer cette fiche', async b => { b.disabled = true; if (await ecrire(sb.from('qg_urgences').update({ actif: false }).eq('id', u.id), 'Fiche retirée')) d.close(); else b.disabled = false; });
  }

  /* ---------- Photos et documents (seau privé « qg ») ---------- */
  const SIGNES = new Map(); // chemin → { url, fin }
  const fichiersDe = (type, id) => (S.qgFichiers || []).filter(f => f.actif && f[type + '_id'] === id);
  function fichiersHtml(type, id) {
    const L = fichiersDe(type, id);
    return `<h3>Photos et documents</h3>${L.length ? `<ul class="qg-photos">${L.map(f => `<li><a target="_blank" rel="noopener" data-chemin="${esc(f.chemin)}" data-image="${/^image\/(jpeg|png|webp)$/.test(f.type_mime || '') ? 1 : ''}"><span>${esc(f.nom)}</span></a><button type="button" class="btn discret" data-retirer-fichier="${f.id}" aria-label="Retirer ${esc(f.nom)}">✕</button></li>`).join('')}</ul>` : ''}
      <button type="button" class="btn" data-fichier="${type}" data-id="${id}">＋ Photo ou PDF</button>`;
  }
  async function vignettes(v) {
    const A = [...v.querySelectorAll('[data-chemin]')]; if (!A.length) return;
    const manque = [...new Set(A.map(a => a.dataset.chemin))].filter(x => !(SIGNES.get(x)?.fin > Date.now()));
    if (manque.length) {
      const { data, error } = await sb.storage.from('qg').createSignedUrls(manque, 3600);
      if (error) return A.forEach(a => { a.title = 'Photo non disponible (réseau)'; });
      (data || []).forEach(x => { if (x.signedUrl) SIGNES.set(x.path, { url: x.signedUrl, fin: Date.now() + 50 * 60e3 }); });
    }
    A.forEach(a => { const u = SIGNES.get(a.dataset.chemin)?.url; if (!u) return; a.href = u; if (a.dataset.image) { const i = new Image(); i.alt = a.textContent; i.loading = 'lazy'; i.src = u; a.replaceChildren(i); } });
  }
  function ajouterFichier(type, id) {
    const i = document.createElement('input'); i.type = 'file'; i.accept = TYPES_FICHIER;
    i.onchange = async () => {
      const f = i.files[0]; if (!f) return;
      if (f.size > MAX_FICHIER) return toast('Fichier trop lourd (10 Mo au maximum)');
      if (!TYPES_FICHIER.split(',').includes(f.type)) return toast('Format non accepté : photo (JPEG, PNG, WebP, HEIC) ou PDF');
      toast('Envoi en cours…');
      const chemin = `${type}/${id}/${Date.now()}.${(f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
      const up = await sb.storage.from('qg').upload(chemin, f, { contentType: f.type, upsert: false });
      if (up.error) return toast('Échec de l’envoi : ' + up.error.message);
      await ecrire(sb.from('qg_fichiers').insert({ chemin, nom: f.name.slice(0, 200), type_mime: f.type, [type + '_id']: id }), 'Fichier ajouté');
    };
    i.click();
  }
  function retirerFichier(id) {
    const f = parId(S.qgFichiers, id); if (!f) return;
    dialogue(`<form>${entete('Retirer ce fichier ?')}<div class="corps"><p class="champ large">${esc(f.nom)} ne s’affichera plus. Ctrl+Z le ramène.</p></div>${pied('Retirer')}</form>`, async () => !!await ecrire(sb.from('qg_fichiers').update({ actif: false }).eq('id', id), 'Fichier retiré'));
  }

  /* ---------- Répertoire PDF, à coller dans la porte du panneau ---------- */
  function fichePdf(id) {
    const p = parId(S.qgPanneaux, id); if (!p) return null;
    const D = disjoncteurs(p), l = p.local_id && parId(S.qgLocaux, p.local_id), colonnes = [{ l: 'Pos.', w: .11, mono: true }, { l: 'Circuit', w: .47 }, { l: 'A', w: .09 }, { l: 'État', w: .09 }, { l: 'Vérification', w: .24 }];
    const lignes = r => { const o = []; for (let n = r; n <= p.nb_positions; n += 2) { const d = D.find(x => x.position_debut === n); if (d) circuits(d).forEach(k => o.push([pos(d, k), libCircuit(k), k.amperage ? String(k.amperage) : '', k.etat, VERIF[k.statut_verification]])); else if (!D.some(x => x.position_fin === n)) o.push([String(n), 'Vide', '', '', '']); } return o; };
    return { genre: 'Répertoire de panneau électrique', numero: '', titre: p.nom, sous: l ? nomL(l) : '', champs: [['Ampérage principal', p.amperage_principal ? p.amperage_principal + ' A' : null], ['Positions', String(p.nb_positions)], ['Marque et modèle', p.marque_modele]],
      blocs: [{ t: 'table', titre: 'Positions impaires (côté gauche)', colonnes, lignes: lignes(1) }, { t: 'table', titre: 'Positions paires (côté droit)', colonnes, lignes: lignes(2) }, { t: 'texte', titre: 'À savoir', v: 'État consigné à la date du document, pas mesuré. Vérifier l’absence de tension avant de toucher un conducteur.' }] };
  }

  /* ---------- Recherche globale (Ctrl K) ---------- */
  function sources() {
    if (!actif()) return [];
    return [...PT.sources(), ...(lot52() ? [['Entretien de la maison', entretiens(), e => [e.titre, e.notes], e => e.titre, e => e.prochaine_le ? quandDu(e.prochaine_le) : 'À démarrer', e => { aller('entretien'); ficheEntretien(e); }],
      ['Achats à prévoir', S.qgAchats.filter(a => a.actif), a => [a.titre, a.notes], a => a.titre, a => [a.annee, argent(a.budget)].filter(Boolean).join(', '), a => { aller('achats'); ficheAchat(a); }]] : []),
      ['Circuits électriques', tous(), x => [x.k.description, x.d.note, `${x.p.nom} ${pos(x.d, x.k)}`], x => libCircuit(x.k), x => `${x.p.nom}, position ${pos(x.d, x.k)}, ${x.k.etat}`,
      x => { F.q = ''; F.filtre = 'Tous'; aller('panneaux', { qgPanneau: x.p.id }); montrer(x.d.id); }]];
  }
  const PT = installerPoints({ S, sb, esc, toast, parId, norm, dialogue, jourDate, cleJour, rafraichir: c.rafraichir, court, nomL, nomP, locaux, etages, tous, circuits, libCircuit, VERIF, chemin, contour, entete, pied, champ, opt, txt, ouiNon, ecrire, msg, dessiner, aller });
  return { actif, vues: { qg: vueQg }, sources, fichePdf, lienDirect };
}
