import { numero } from './tickets.js'; // lot 22 : numéros de tickets
// ORBITE · Lot 41 : Tour de table de la réunion d'équipe (migration supabase/migrations/20261216_tours_de_table.sql).
//
// Une série de réunions (module Réunions) cochée « Je fais mon tour de table » reçoit, à chaque occurrence :
//   · mes deux couleurs, choisies à la main : comment je me sens dans mon travail, mon niveau d'occupation (vert/jaune/rouge),
//     chacune avec un « pourquoi » PRIVÉ (jamais dans la vue Lire);
//   · FAIT depuis le dernier tour de table figé (sinon 7 jours) : tâches et jalons terminés, livrables livrés ou acceptés,
//     décisions consignées — domaine Travail seulement (tâche du domaine Travail, ou d'un projet du domaine Travail);
//   · À VENIR d'ici la prochaine occurrence de la série (sinon estimée) : retards d'abord, puis échéances, jalons,
//     dates cibles de livrables et événements;
//   · chaque ligne se décoche (non mentionnée); lignes libres possibles;
//   · « Figer » garde la photo de ce qui a été présenté (historique + tendance des couleurs sur 12 réunions).
// Lot 41 b : vue Synthèse par défaut (un écran : chiffres, projets du domaine Travail, bloquants, aide requise à la main,
// points marquants); les listes à cocher passent dans l'onglet Détails; l'historique a son onglet.
// Le jour n'est jamais fixé dans le code : il vient des événements de la série dans l'agenda (titre identique, ou réunion
// structurée rattachée à la série). Si la réunion change de jour, rien à changer ici.

const COULEURS = [['vert', 'Vert'], ['jaune', 'Jaune'], ['rouge', 'Rouge']];
const SENS_AIDE = { vert: 'ça va bien', jaune: 'à surveiller', rouge: 'ça ne va pas' };
const OCC_AIDE = { vert: 'j’ai de la place', jaune: 'plein, ça tient', rouge: 'débordé' };
const TYPES_LIB = { tache: 'Tâche', jalon: 'Jalon atteint', livre: 'Livré', accepte: 'Accepté', decision: 'Décision', evt: 'Événement', echeance: 'Échéance', cible: 'Date cible', libre: 'Ajout' };

export function installerTourDeTable(c) {
  const { sb, S, esc, toast, parId, rafraichir, aujourdhui, plusJours, jourDate, jourLong, cleJour, fmtHeure } = c;
  const G = () => c.G?.();
  const rendre = () => c.rendre();
  const actif = () => Array.isArray(S.tours) && Array.isArray(S.series);
  const norm = t => (t || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
  const courtD = cle => cle ? jourDate(cle) : '';
  const jourDe = iso => iso ? cleJour(iso) : null;
  const projet = id => parId(S.projets || [], id);
  const nomP = id => parId(S.personnes || [], id)?.nom || '';
  const ouvert = a => c.ouvert(a);
  const dateEvt = a => jourDe(a.planifie_debut) || a.echeance || null;
  const ecartJours = (de, a) => Math.round((new Date(a + 'T12:00:00Z') - new Date(de + 'T12:00:00Z')) / 864e5);

  /* ================= Séries, occurrences ================= */
  const seriesTour = () => (S.series || []).filter(s => s.actif && s.tour_de_table);
  const reunionDe = a => (S.reunions || []).find(r => r.action_id === a.id);
  // Événements de la série : réunion structurée rattachée à la série, sinon même titre que la série (comme le module Réunions).
  function evtsSerie(s) {
    return (S.actions || []).filter(a => a.type === 'Événement' && !['Annulé', 'Abandonné'].includes(a.statut) && dateEvt(a) && (() => {
      const r = reunionDe(a); return r?.serie_id ? r.serie_id === s.id : norm(a.titre) === norm(s.titre);
    })()).sort((a, b) => (a.planifie_debut || dateEvt(a)).localeCompare(b.planifie_debut || dateEvt(b)));
  }
  const figes = s => (S.tours || []).filter(t => t.fige_le && (!s || t.serie_id === s.id)).sort((a, b) => (a.date_reunion || '').localeCompare(b.date_reunion || '') || a.fige_le.localeCompare(b.fige_le));
  const brouillonDe = s => (S.tours || []).find(t => !t.fige_le && t.serie_id === s.id) || null;
  // Occurrence à préparer : la première, aujourd'hui ou plus tard, qui n'a pas encore de tour de table figé.
  // Prochaine : l'occurrence suivante; si elle n'existe pas encore dans l'agenda (récurrence créée à la fin de la précédente),
  // elle est estimée avec l'écart entre les deux dernières occurrences (7 jours si inconnu).
  function occurrences(s) {
    const auj = aujourdhui(), evts = evtsSerie(s), faits = new Set(figes(s).map(t => t.action_id).filter(Boolean));
    const courante = evts.find(a => dateEvt(a) >= auj && !faits.has(a.id)) || null;
    const dCour = courante ? dateEvt(courante) : auj;
    const suivante = evts.find(a => dateEvt(a) > dCour) || null;
    let horizon = suivante ? dateEvt(suivante) : null, estime = false;
    if (!horizon) {
      const avant = evts.filter(a => dateEvt(a) < dCour).map(dateEvt);
      const ecart = avant.length ? Math.max(1, ecartJours(avant[avant.length - 1], dCour)) : 7;
      horizon = plusJours(dCour, ecart > 45 ? 7 : ecart); estime = true;
    }
    return { courante, dCour, suivante, horizon, estime };
  }
  // Série choisie : celle mémorisée dans la vue, sinon celle dont la prochaine occurrence est la plus proche.
  function serieActive() {
    const ss = seriesTour(); if (!ss.length) return null;
    const choisie = ss.find(s => s.id === S.filtres?.tourSerie);
    if (choisie) return choisie;
    return ss.map(s => ({ s, d: occurrences(s).courante ? occurrences(s).dCour : '9999' })).sort((a, b) => a.d.localeCompare(b.d))[0].s;
  }

  /* ================= Domaine Travail ================= */
  const domTravail = () => (S.domaines || []).find(d => d.nom === 'Travail')?.id || null;
  function estTravail(x) {
    const t = domTravail(); if (!t) return true; // pas de domaine « Travail » : tout est pris
    if (x.domaine_id === t) return true;
    const p = x.projet_id && projet(x.projet_id);
    return !!p && p.domaine_id === t;
  }
  const libProjet = p => p ? `${p.numero_dossier || numero('projets', p) || ''}${p.numero_dossier || numero('projets', p) ? ' · ' : ''}${p.titre}` : 'Hors projet (Travail)';
  const groupeDe = pid => pid && projet(pid) ? libProjet(projet(pid)) : 'Hors projet (Travail)';
  const courtProjet = g => g.includes(' · ') ? g.split(' · ').slice(1).join(' · ') : g;

  /* ================= Calcul des lignes ================= */
  function debutPeriode(s) {
    const f = figes(s); const der = f[f.length - 1];
    return der ? new Date(der.fige_le) : new Date(Date.now() - 7 * 864e5);
  }
  function lignesFait(s) {
    const de = debutPeriode(s), a = new Date(), dans = iso => { if (!iso) return false; const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso); return d >= de && d <= a; };
    const L = [];
    (S.actions || []).filter(x => ['Tâche', 'Jalon'].includes(x.type) && x.statut === 'Terminé' && estTravail(x) && dans(x.statut_depuis || x.maj_le)).forEach(x => L.push({
      k: 'actions:' + x.id, table: 'actions', id: x.id, pid: x.projet_id || null, num: numero('actions', x), lib: x.titre, groupe: groupeDe(x.projet_id), quand: jourDe(x.statut_depuis || x.maj_le),
      type: x.type === 'Jalon' ? 'jalon' : 'tache', note: x.delegue_a_id ? `délégué à ${nomP(x.delegue_a_id)} — terminé par cette personne` : '' }));
    (S.livrables || []).filter(l => ['livre', 'accepte'].includes(l.statut) && estTravail({ projet_id: l.projet_id }) && dans(l.statut === 'accepte' && l.accepte_le ? l.accepte_le : l.maj_le)).forEach(l => L.push({
      k: 'livrables:' + l.id, table: 'livrables', id: l.id, pid: l.projet_id, num: numero('livrables', l), lib: l.titre, groupe: groupeDe(l.projet_id), quand: l.statut === 'accepte' && l.accepte_le ? l.accepte_le : jourDe(l.maj_le), type: l.statut, note: '' }));
    (S.decisions || []).filter(d => d.portee !== 'personnel' && d.statut !== 'annulee' && dans(d.date_decision)).forEach(d => {
      const lien = (S.decisionsLiens || []).find(x => x.decision_id === d.id && x.type_cible === 'projet');
      L.push({ k: 'decisions:' + d.id, table: 'decisions', id: d.id, pid: lien?.cible_id || null, num: d.numero || '', lib: d.titre, groupe: groupeDe(lien?.cible_id), quand: d.date_decision, type: 'decision', note: '' });
    });
    return L.sort((x, y) => (x.quand || '').localeCompare(y.quand || ''));
  }
  function lignesAVenir(s, horizon) {
    const auj = aujourdhui(), L = [];
    const occ = new Set(evtsSerie(s).map(a => a.id));
    (S.actions || []).filter(x => ['Tâche', 'Jalon'].includes(x.type) && ouvert(x) && estTravail(x)).forEach(x => {
      const d = x.echeance || jourDe(x.planifie_debut); if (!d || d > horizon) return;
      const retard = !!x.echeance && x.echeance < auj; if (!retard && d < auj) return;
      L.push({ k: 'actions:' + x.id, table: 'actions', id: x.id, pid: x.projet_id || null, num: numero('actions', x), lib: x.titre, groupe: retard ? 'En retard' : groupeDe(x.projet_id), quand: d, retard,
        type: x.type === 'Jalon' ? 'jalon' : 'echeance', note: x.delegue_a_id ? `délégué à ${nomP(x.delegue_a_id)}` : x.en_attente_de_id ? `en attente de ${nomP(x.en_attente_de_id)}` : '', projet: retard ? groupeDe(x.projet_id) : '' });
    });
    (S.livrables || []).filter(l => l.date_cible && !['livre', 'accepte', 'refuse'].includes(l.statut) && l.date_cible <= horizon && estTravail({ projet_id: l.projet_id })).forEach(l => {
      const retard = l.date_cible < auj;
      L.push({ k: 'livrables:' + l.id, table: 'livrables', id: l.id, pid: l.projet_id, num: numero('livrables', l), lib: l.titre, groupe: retard ? 'En retard' : groupeDe(l.projet_id), quand: l.date_cible, retard, type: 'cible', note: '', projet: retard ? groupeDe(l.projet_id) : '' });
    });
    (S.actions || []).filter(x => x.type === 'Événement' && !occ.has(x.id) && !['Annulé', 'Abandonné'].includes(x.statut) && x.presence_requise !== false && estTravail(x)).forEach(x => {
      const d = dateEvt(x); if (!d || d < auj || d > horizon) return;
      if (d === auj && x.planifie_fin && new Date(x.planifie_fin) < new Date()) return;
      L.push({ k: 'actions:' + x.id, table: 'actions', id: x.id, pid: x.projet_id || null, num: numero('actions', x), lib: x.titre, groupe: groupeDe(x.projet_id), quand: d, type: 'evt', note: '',
        heure: x.planifie_debut && !x.journee_entiere ? fmtHeure.format(new Date(x.planifie_debut)) : '' });
    });
    return L.sort((x, y) => (y.retard - x.retard) || (x.quand || '').localeCompare(y.quand || ''));
  }
  // Regroupe : « En retard » d'abord, puis chaque projet (ordre d'apparition), « Hors projet (Travail) » et « Ajouts » à la fin.
  function grouper(L) {
    const ordre = []; L.forEach(x => { if (!ordre.includes(x.groupe)) ordre.push(x.groupe); });
    const poids = g => g === 'En retard' ? 0 : g === 'Hors projet (Travail)' ? 2 : g === 'Ajouts' ? 3 : 1;
    ordre.sort((a, b) => poids(a) - poids(b));
    return ordre.map(g => ({ g, items: L.filter(x => x.groupe === g) }));
  }
  const libresDe = (b, cle) => ((b?.libres || {})[cle] || []).map((t, i) => ({ k: `libre:${cle}:${i}`, num: '', lib: t, groupe: 'Ajouts', quand: '', type: 'libre', note: '', libre: i }));

  /* ================= Brouillon (sauvegarde automatique) ================= */
  async function brouillon(s) {
    let b = brouillonDe(s);
    if (b) return b;
    const { data, error } = await sb.from('tours_de_table').insert({ serie_id: s.id }).select('*').single();
    if (error) {
      // Un brouillon existe peut-être déjà (autre appareil) : on le relit.
      const r = await sb.from('tours_de_table').select('*').eq('serie_id', s.id).is('fige_le', null).maybeSingle();
      if (r.data) { S.tours.push(r.data); return r.data; }
      toast('Échec : ' + error.message); return null;
    }
    S.tours.push(data); return data;
  }
  let minuterie = null;
  async function enregistrer(s, champs, { tard = false } = {}) {
    const b = await brouillon(s); if (!b) return;
    Object.assign(b, champs);
    const envoyer = async () => { const { error } = await sb.from('tours_de_table').update(champs).eq('id', b.id); if (error) toast('Non enregistré : ' + error.message); };
    if (!tard) return envoyer();
    clearTimeout(minuterie); minuterie = setTimeout(envoyer, 600);
  }

  /* ================= Encadré de l'Accueil ================= */
  // Le jour de l'occurrence (quel que soit ce jour), tant que le tour de table n'est pas figé.
  function encartAccueil() {
    if (!actif()) return '';
    const auj = aujourdhui();
    const prets = seriesTour().map(s => ({ s, o: occurrences(s) })).filter(x => x.o.courante && x.o.dCour === auj);
    if (!prets.length) return '';
    return prets.map(({ s, o }) => {
      const b = brouillonDe(s), ex = new Set(b?.exclus || []);
      const nf = lignesFait(s).filter(x => !ex.has(x.k)).length + libresDe(b, 'fait').length;
      const nv = lignesAVenir(s, o.horizon).filter(x => !ex.has(x.k)).length + libresDe(b, 'a_venir').length;
      const heure = o.courante.planifie_debut && !o.courante.journee_entiere ? ` à ${fmtHeure.format(new Date(o.courante.planifie_debut))}` : '';
      const coul = b?.sens && b?.occupation ? 'couleurs choisies' : 'couleurs pas encore choisies';
      return `<section class="bloc tdt-encart"><div class="tdt-encart-corps"><span class="tdt-encart-ico" aria-hidden="true">✎</span>
        <div><b>${esc(s.titre)} aujourd’hui${esc(heure)} · ton tour de table est prêt</b>
        <span class="aide">${nf} élément${nf > 1 ? 's' : ''} fait${nf > 1 ? 's' : ''} depuis le dernier tour de table · ${nv} à venir d’ici le prochain · ${coul}</span></div>
        <button class="btn primaire" data-tdt-ouvrir="${s.id}">Préparer</button></div></section>`;
    }).join('');
  }
  function brancherAccueil(v) {
    v.querySelectorAll('[data-tdt-ouvrir]').forEach(b => b.onclick = () => { S.vue = 'reunions'; S.filtres = { reOnglet: 'tours', tourSerie: b.dataset.tdtOuvrir, tourMode: 'prep' }; rendre(); window.scrollTo(0, 0); });
  }

  /* ================= Onglet « Tours de table » du module Réunions ================= */
  const tampons = (nom, val, aides) => `<div class="tdt-tampons" role="radiogroup" data-tdt-groupe="${nom}">${COULEURS.map(([k, l]) =>
    `<button type="button" class="tdt-tampon tdt-${k}" role="radio" aria-checked="${val === k}" data-tdt-c="${k}">${l}<small>${esc(aides[k])}</small></button>`).join('')}</div>`;
  const ligneItem = (x, ex) => `<label class="tdt-item${ex.has(x.k) ? ' retire' : ''}${x.retard ? ' retard' : ''}">
      ${x.libre != null ? `<button type="button" class="btn discret tdt-suppr" data-tdt-suppr="${esc(x.k)}" title="Retirer cette ligne" aria-label="Retirer cette ligne">✕</button>` : `<input type="checkbox" data-tdt-k="${esc(x.k)}" ${ex.has(x.k) ? '' : 'checked'} aria-label="Mentionner : ${esc(x.lib)}">`}
      <span class="tdt-no">${esc(x.num || '—')}</span>
      <span class="tdt-tx">${esc(x.lib)}${x.type !== 'tache' && x.type !== 'echeance' && x.type !== 'libre' ? ` <span class="tdt-mini tdt-t-${x.retard ? 'retard' : x.type}">${x.retard ? 'en retard' : esc(TYPES_LIB[x.type] || '')}</span>` : x.retard ? ' <span class="tdt-mini tdt-t-retard">en retard</span>' : ''}
        ${x.projet ? `<em>${esc(courtProjet(x.projet))}</em>` : ''}${x.note ? `<em>${esc(x.note)}</em>` : ''}</span>
      <span class="tdt-qd">${x.quand ? (x.retard ? (x.type === 'cible' ? 'cible ' : 'échéance ') : '') + esc(courtD(x.quand)) : ''}${x.heure ? ' · ' + esc(x.heure) : ''}</span></label>`;
  function blocListe(titre, sous, L, ex, cle, aide) {
    const nb = L.filter(x => !ex.has(x.k)).length;
    return `<section class="bloc tdt-liste"><header><h2>${titre} <span class="nb">${nb}</span></h2><span class="aide">${esc(sous)}</span></header>
      ${L.length ? grouper(L).map(({ g, items }) => `<div class="tdt-groupe"><h3>${esc(g)}</h3>${items.map(x => ligneItem(x, ex)).join('')}</div>`).join('') : '<div class="vide">Rien pour cette période.</div>'}
      <div class="tdt-pied"><span class="aide">${esc(aide)}</span><button type="button" class="btn discret" data-tdt-libre="${cle}">＋ Ajouter une ligne libre</button></div></section>`;
  }
  function lecture({ sens, occupation, fait, aVenir, depuis, jusqua }) {
    const liste = L => L.length ? `<ul>${L.map(x => `<li>${(() => { const g = x.groupe === 'En retard' ? x.projet : x.groupe === 'Ajouts' ? '' : x.groupe; const lib = !g ? '' : g.startsWith('Hors projet') ? 'Hors projet' : courtProjet(g); return lib ? `<b>${esc(lib)}</b> — ` : ''; })()}${esc(x.lib)}${x.retard ? ` <span class="tdt-retard">(en retard, ${x.type === 'cible' ? 'cible' : 'échéance'} ${esc(courtD(x.quand))})</span>` : x.type === 'evt' || x.type === 'echeance' || x.type === 'jalon' || x.type === 'cible' ? ` <span class="aide">(${esc(courtD(x.quand))}${x.heure ? ' · ' + esc(x.heure) : ''})</span>` : ''}</li>`).join('')}</ul>` : '<p class="aide">Rien.</p>';
    return `<section class="bloc tdt-lecture">
      <div class="tdt-couleurs"><div>Je me sens<br>${sens ? `<span class="tdt-gros tdt-${sens}">${esc(COULEURS.find(c2 => c2[0] === sens)[1])}</span>` : '<span class="aide">pas choisi</span>'}</div>
        <div>Occupation<br>${occupation ? `<span class="tdt-gros tdt-${occupation}">${esc(COULEURS.find(c2 => c2[0] === occupation)[1])}</span>` : '<span class="aide">pas choisi</span>'}</div></div>
      <div class="tdt-cols"><div><h3>Fait depuis le ${esc(depuis)}</h3>${liste(fait)}</div><div><h3>D’ici le ${esc(jusqua)}</h3>${liste(aVenir)}</div></div>
    </section>`;
  }
  // Tendance : les 12 dernières occurrences passées de la série (une occurrence sans tour figé = cercle pointillé), plus les tours figés hors agenda.
  function historique(s) {
    const auj = aujourdhui(), f = figes(s);
    const parAction = new Map(f.filter(t => t.action_id).map(t => [t.action_id, t]));
    const pts = evtsSerie(s).filter(a => dateEvt(a) < auj || parAction.has(a.id)).map(a => ({ d: dateEvt(a), t: parAction.get(a.id) || f.find(t => !t.action_id && t.date_reunion === dateEvt(a)) || null }));
    f.forEach(t => { if (!pts.some(p => p.t === t)) pts.push({ d: t.date_reunion, t }); });
    pts.sort((a, b) => a.d.localeCompare(b.d));
    const der = pts.slice(-12);
    const pt = (t, k) => `<span class="tdt-pt"><i class="${t?.[k] ? 'tdt-' + t[k] : 'tdt-sans'}" title="${t?.[k] ? esc(COULEURS.find(x => x[0] === t[k])[1]) : 'pas de tour de table'}"></i></span>`;
    const lignes = f.slice().reverse();
    return `<section class="bloc tdt-histo"><header><h2>Historique <span class="nb">${f.length}</span></h2><span class="aide">${esc(s.titre)}</span></header>
      ${der.length ? `<div class="tdt-courbe" style="--n:${der.length}"><span></span>${der.map(p => `<span class="tdt-sem">${esc(courtD(p.d))}</span>`).join('')}
        <span class="tdt-lib">Je me sens</span>${der.map(p => pt(p.t, 'sens')).join('')}<span class="tdt-lib">Occupation</span>${der.map(p => pt(p.t, 'occupation')).join('')}</div>
        <div class="tdt-leg">${COULEURS.map(([k, l]) => `<span><i class="tdt-${k}"></i>${l}</span>`).join('')}<span><i class="tdt-sans"></i>pas de tour de table figé (réunion passée)</span></div>` : '<div class="vide">Aucun tour de table encore.</div>'}
      ${lignes.length ? `<div class="gp-table-defile"><table class="gp-table tdt-table"><thead><tr><th>Date</th><th>Je me sens</th><th>Occupation</th><th>Fait</th><th>À venir</th><th>Pourquoi (privé)</th><th></th></tr></thead><tbody>
        ${lignes.map(t => `<tr><td>${esc(courtD(t.date_reunion))}</td><td><i class="tdt-dot tdt-${t.sens}"></i>${esc(COULEURS.find(x => x[0] === t.sens)?.[1] || '—')}</td><td><i class="tdt-dot tdt-${t.occupation}"></i>${esc(COULEURS.find(x => x[0] === t.occupation)?.[1] || '—')}</td>
          <td>${(t.fait || []).length}</td><td>${(t.a_venir || []).length}</td><td class="aide">${esc([t.sens_pourquoi, t.occupation_pourquoi].filter(Boolean).join(' · ') || '—')}</td>
          <td><button class="btn discret" data-tdt-voir="${t.id}">Voir</button></td></tr>`).join('')}</tbody></table></div>` : ''}
    </section>`;
  }

  /* ================= Vue Synthèse (lot 41 b) =================
     Un seul écran : mes couleurs + 4 chiffres, « Où j'en suis » (une ligne par projet du domaine Travail), bloquants,
     aide requise (à la main seulement), points marquants (3, épinglables). Tout le reste est calculé.
     Les données sont d'abord rassemblées (donneesSynthese), puis dessinées (dessinSynthese) : la même photo est gardée
     au moment de figer (libres.synthese) et redessinée telle quelle dans l'historique. */
  const STATUTS_PJ_VUS = ['Actif', 'En pause', 'À planifier'];
  const ORDRE_PJ = { 'Actif': 0, 'En pause': 1, 'À planifier': 2 };
  const SANTE_COUL = { ok: 'vert', risque: 'jaune', ko: 'rouge' };
  const ORDRE_LV = [['accepte', 'Accepté'], ['livre', 'Livré'], ['en_cours', 'En cours'], ['a_faire', 'À faire'], ['refuse', 'Refusé']];
  const POIDS_PM = { jalon: 0, accepte: 1, livre: 2, decision: 3, tache: 4, libre: 5 };
  const ageJ = d => d ? ecartJours(d, aujourdhui()) : 0;
  function projetsTravail() {
    const t = domTravail();
    return (S.projets || []).filter(p => !p.archive_le && STATUTS_PJ_VUS.includes(p.statut) && (!t || p.domaine_id === t))
      .sort((a, b) => (ORDRE_PJ[a.statut] - ORDRE_PJ[b.statut]) || (a.priorite || 9) - (b.priorite || 9) || a.titre.localeCompare(b.titre, 'fr'));
  }
  function meteoProjet(p) {
    const pt = (S.points || []).filter(x => x.projet_id === p.id && x.meteo).sort((a, b) => b.semaine.localeCompare(a.semaine))[0];
    if (pt) return { c: pt.meteo, calc: false, de: pt.semaine };
    const sg = G()?.santeGlobale?.(p);
    return SANTE_COUL[sg] ? { c: SANTE_COUL[sg], calc: true } : { c: null, calc: true };
  }
  const bloquantsTravail = () => {
    const pjs = new Set(projetsTravail().map(p => p.id));
    const regs = (S.bloquants || []).filter(b => !b.leve_le && (!b.projet_id || pjs.has(b.projet_id))).map(b => ({
      titre: b.titre, pid: b.projet_id, qui: b.attendu_de_moi ? 'moi' : nomP(b.attendu_de_id) || '—', age: ageJ(b.ouvert_le), escalade: +b.escalade || 1, src: 'registre' }));
    const att = (S.actions || []).filter(a => ['En attente', 'Bloqué'].includes(a.statut) && a.type !== 'Événement' && estTravail(a)).map(a => ({
      titre: a.titre, pid: a.projet_id, qui: a.en_attente_de_id ? nomP(a.en_attente_de_id) : a.statut === 'Bloqué' ? 'bloqué' : '—', age: ageJ(jourDe(a.statut_depuis || a.maj_le)), escalade: 1, src: 'tache', num: numero('actions', a) }));
    return [...regs, ...att].sort((a, b) => b.age - a.age);
  };
  function prochaineEtape(p) {
    const auj = aujourdhui();
    const ouv = (S.actions || []).filter(a => a.projet_id === p.id && ['Tâche', 'Jalon'].includes(a.type) && ouvert(a));
    const dat = ouv.map(a => ({ a, d: a.echeance || jourDe(a.planifie_debut) })).filter(x => x.d && x.d >= auj).sort((x, y) => x.d.localeCompare(y.d) || (x.a.type === 'Jalon' ? -1 : 1));
    if (dat.length) return { lib: dat[0].a.titre, quand: dat[0].d, jalon: dat[0].a.type === 'Jalon' };
    const lv = (S.livrables || []).filter(l => l.projet_id === p.id && l.date_cible && l.date_cible >= auj && !['livre', 'accepte', 'refuse'].includes(l.statut)).sort((a, b) => a.date_cible.localeCompare(b.date_cible))[0];
    if (lv) return { lib: lv.titre, quand: lv.date_cible, livrable: true };
    const enc = ouv.find(a => a.statut === 'En cours') || ouv[0];
    return enc ? { lib: enc.titre, quand: enc.echeance || null, retard: !!enc.echeance && enc.echeance < auj } : null;
  }
  function signalProjet(p, bl) {
    const auj = aujourdhui();
    const b = bl.filter(x => x.pid === p.id)[0];
    if (b) return { t: 'bloque', txt: `bloqué : ${b.titre}${b.qui && b.qui !== '—' ? ` (attendu de ${b.qui})` : ''}` };
    const retards = [
      ...(S.livrables || []).filter(l => l.projet_id === p.id && l.date_cible && l.date_cible < auj && !['livre', 'accepte', 'refuse'].includes(l.statut)).map(l => ({ lib: numero('livrables', l) || l.titre, d: l.date_cible })),
      ...(S.actions || []).filter(a => a.projet_id === p.id && ['Tâche', 'Jalon'].includes(a.type) && ouvert(a) && a.echeance && a.echeance < auj).map(a => ({ lib: numero('actions', a) || a.titre, d: a.echeance })),
    ].sort((x, y) => x.d.localeCompare(y.d));
    if (retards.length) return { t: 'retard', txt: `${retards[0].lib} en retard de ${ageJ(retards[0].d)} j${retards.length > 1 ? ` (+${retards.length - 1} autre${retards.length > 2 ? 's' : ''})` : ''}` };
    const dap = (S.dap || []).filter(d => d.projet_id === p.id && d.statut === 'en_attente').sort((a, b) => (a.date_limite || '9').localeCompare(b.date_limite || '9'))[0];
    if (dap) return { t: 'decision', txt: `décision attendue : ${dap.question}${dap.date_limite ? ` (avant le ${courtD(dap.date_limite)})` : ''}` };
    return null;
  }
  function donneesSynthese(s, o, b) {
    const auj = aujourdhui(), ex = new Set(b?.exclus || []);
    const fait = [...lignesFait(s), ...libresDe(b, 'fait')].filter(x => !ex.has(x.k));
    const aVenir = lignesAVenir(s, o.horizon).filter(x => !ex.has(x.k));
    const retards = aVenir.filter(x => x.retard), prochains = [...aVenir.filter(x => !x.retard), ...libresDe(b, 'a_venir')];
    const bl = bloquantsTravail();
    const compte = (L, f) => L.filter(f).length;
    const detail = parts => parts.filter(([n]) => n).map(([n, un, pl]) => `${n} ${n > 1 ? pl : un}`).join(' · ');
    const projets = projetsTravail().map(p => {
      const lv = (S.livrables || []).filter(l => l.projet_id === p.id), m = meteoProjet(p), e = prochaineEtape(p), sg = signalProjet(p, bl);
      const nLv = lv.filter(l => ['livre', 'accepte'].includes(l.statut)).length;
      return { nom: p.titre, num: p.numero_dossier || numero('projets', p) || '', statut: p.statut, meteo: m.c, meteoCalc: m.calc,
        barre: lv.length ? ORDRE_LV.map(([k]) => [k, lv.filter(l => l.statut === k).length]).filter(x => x[1]) : null,
        lib: lv.length ? `${nLv}/${lv.length} livrés · ${Math.round(nLv / lv.length * 100)} %` : p.nb_taches ? `aucun livrable · tâches ${p.nb_terminees || 0}/${p.nb_taches}` : 'aucun livrable',
        pctTaches: !lv.length && p.nb_taches ? Math.round((p.nb_terminees || 0) / p.nb_taches * 100) : null,
        f: compte(fait, x => x.pid === p.id), v: compte(aVenir, x => x.pid === p.id),
        etape: e ? e.lib : '', etapeQuand: e?.quand || null, etapeJalon: !!e?.jalon, etapeRetard: !!e?.retard, signal: sg };
    });
    const pm = libresPm(b), cand = fait.filter(x => !pm.retires.includes(x.k))
      .sort((a, b2) => (pm.epingles.includes(b2.k) - pm.epingles.includes(a.k)) || (POIDS_PM[a.type] ?? 9) - (POIDS_PM[b2.type] ?? 9) || (b2.quand || '').localeCompare(a.quand || ''));
    return {
      chiffres: {
        fait: fait.length, faitDetail: detail([[compte(fait, x => ['livre', 'accepte'].includes(x.type)), 'livrable', 'livrables'], [compte(fait, x => x.type === 'jalon'), 'jalon', 'jalons'], [compte(fait, x => x.type === 'decision'), 'décision', 'décisions'], [compte(fait, x => x.type === 'tache'), 'tâche', 'tâches']]),
        avenir: prochains.length, avenirDetail: detail([[compte(prochains, x => x.type === 'jalon'), 'jalon', 'jalons'], [compte(prochains, x => x.type === 'cible'), 'date cible', 'dates cibles'], [compte(prochains, x => x.type === 'evt'), 'événement', 'événements'], [compte(prochains, x => x.type === 'echeance'), 'échéance', 'échéances']]),
        retard: retards.length, retardDetail: detail([[compte(retards, x => x.type === 'cible'), 'livrable', 'livrables'], [compte(retards, x => x.type !== 'cible'), 'tâche', 'tâches']]),
        bloquants: bl.length, plusVieux: bl.length ? bl[0].age : null,
      },
      projets,
      bloquants: bl.map(x => ({ titre: x.titre, projet: courtProjet(groupeDe(x.pid)).replace('Hors projet (Travail)', 'Hors projet'), qui: x.qui, age: x.age, escalade: x.escalade, num: x.num || '' })),
      aide: [...((b?.libres || {}).aide || [])],
      points: cand.slice(0, 3).map(x => ({ k: x.k, lib: x.lib, num: x.num, type: x.type, quand: x.quand, projet: x.pid ? courtProjet(groupeDe(x.pid)) : x.type === 'libre' ? '' : 'Hors projet', epingle: pm.epingles.includes(x.k) })),
      nbFaitTotal: fait.length, nbRetires: pm.retires.length,
      depuis: courtD(cleJour(debutPeriode(s))), jusqua: courtD(o.horizon),
    };
  }
  const libresPm = b => ({ epingles: [...((b?.libres || {}).pm_epingles || [])], retires: [...((b?.libres || {}).pm_retires || [])] });
  const libQuand = x => x ? courtD(x) : 'pas de date';
  const COUL_LIB = { vert: 'Vert', jaune: 'Jaune', rouge: 'Rouge' };
  function dessinSynthese(d, b, { interactif = true } = {}) {
    const ch = d.chiffres;
    const couleur = (nom, val) => interactif ? tampons(nom, val, nom === 'sens' ? SENS_AIDE : OCC_AIDE).replace('tdt-tampons', 'tdt-tampons tdt-compact')
      : val ? `<span class="tdt-gros tdt-${val}">${COUL_LIB[val]}</span>` : '<span class="aide">—</span>';
    const typeLib = { jalon: 'jalon atteint', accepte: 'livrable accepté', livre: 'livrable livré', decision: 'décision', tache: 'tâche terminée', libre: 'ajout' };
    return `<div class="tdt-syn">
      <div class="tdt-bande">
        <div class="tdt-case"><div class="tdt-cl">Je me sens</div>${couleur('sens', b?.sens)}</div>
        <div class="tdt-case"><div class="tdt-cl">Occupation</div>${couleur('occupation', b?.occupation)}</div>
        <div class="tdt-case"><div class="tdt-cl">Fait</div><div class="tdt-chiffre">${ch.fait}<small>depuis le ${esc(d.depuis)}</small></div><div class="aide">${esc(ch.faitDetail || '—')}</div></div>
        <div class="tdt-case"><div class="tdt-cl">À venir</div><div class="tdt-chiffre">${ch.avenir}<small>d’ici le ${esc(d.jusqua)}</small></div><div class="aide">${esc(ch.avenirDetail || '—')}</div></div>
        <div class="tdt-case${ch.retard ? ' alerte' : ''}"><div class="tdt-cl">En retard</div><div class="tdt-chiffre">${ch.retard}</div><div class="aide">${esc(ch.retardDetail || 'aucun')}</div></div>
        <div class="tdt-case${ch.bloquants ? ' attn' : ''}"><div class="tdt-cl">Bloquants ouverts</div><div class="tdt-chiffre">${ch.bloquants}</div><div class="aide">${ch.plusVieux != null ? `le plus vieux : ${ch.plusVieux} j` : 'aucun'}</div></div>
      </div>
      <div class="tdt-corps">
        <div class="tdt-gauche">
          <section class="bloc tdt-pjs"><header><h2>Où j’en suis <span class="nb">${d.projets.length}</span></h2><span class="aide">projets du domaine Travail · météo du point du lundi</span></header>
            ${d.projets.length ? `<div class="tdt-pj tdt-pj-th"><span>Projet</span><span>Météo</span><span>Avancement</span><span class="tdt-c">Fait / à venir</span><span>Prochaine étape · signal</span></div>
            ${d.projets.map(p => { const tot = (p.barre || []).reduce((n, x) => n + x[1], 0); return `<div class="tdt-pj">
              <div class="tdt-pj-nom"><b>${esc(p.nom)}</b><small>${esc([p.num, p.statut !== 'Actif' ? p.statut.toLowerCase() : ''].filter(Boolean).join(' · '))}</small></div>
              <div>${p.meteo ? `<span class="tdt-meteo tdt-${p.meteo}">${COUL_LIB[p.meteo]}</span>${p.meteoCalc ? '<small class="tdt-calc">calculée</small>' : ''}` : '<span class="aide">—</span>'}</div>
              <div class="tdt-av">${p.barre ? `<span class="tdt-barre">${p.barre.map(([k, n]) => `<i class="lv-${k}" style="width:${(n / tot * 100).toFixed(1)}%" title="${esc(ORDRE_LV.find(x => x[0] === k)[1])} : ${n}"></i>`).join('')}</span>` : p.pctTaches != null ? `<span class="tdt-barre"><i class="lv-accepte" style="width:${p.pctTaches}%"></i></span>` : ''}<span>${esc(p.lib)}</span></div>
              <div class="tdt-c tdt-fv"><b>${p.f}</b> / <b>${p.v}</b></div>
              <div class="tdt-etape">${p.etape ? `${p.etapeJalon ? '◆ ' : ''}${esc(p.etape)}<small${p.etapeRetard ? ' class="tdt-retard"' : ''}>${p.etapeRetard ? 'échéance passée : ' : ''}${esc(libQuand(p.etapeQuand))}</small>` : '<span class="aide">aucune étape ouverte</span>'}
                ${p.signal ? `<span class="tdt-sig tdt-sig-${p.signal.t}">${p.signal.t === 'bloque' ? '⛓' : p.signal.t === 'retard' ? '▲' : '◆'} ${esc(p.signal.txt)}</span>` : ''}</div>
            </div>`; }).join('')}` : '<div class="vide">Aucun projet actif, en pause ou à planifier dans le domaine Travail.</div>'}
          </section>
          <section class="bloc tdt-pm"><header><h2>Points marquants <span class="nb">${d.points.length} sur ${d.nbFaitTotal}</span></h2><span class="aide">${interactif ? `★ épingler · ✕ retirer${d.nbRetires ? ` · <button type="button" class="btn discret" data-tdt-pm-retablir>rétablir ${d.nbRetires} retiré${d.nbRetires > 1 ? 's' : ''}</button>` : ''}` : ''}</span></header>
            ${d.points.length ? `<ul class="tdt-l">${d.points.map(x => `<li><span class="tdt-ic tdt-ic-v">✓</span><div>${esc(x.lib)}<small>${esc([x.projet, typeLib[x.type] || '', x.num, x.quand ? courtD(x.quand) : ''].filter(Boolean).join(' · '))}</small></div>
              ${interactif ? `<span class="tdt-pm-btns"><button type="button" class="btn discret${x.epingle ? ' actif' : ''}" data-tdt-pm-ep="${esc(x.k)}" title="${x.epingle ? 'Désépingler' : 'Épingler en tête'}" aria-pressed="${x.epingle}">★</button><button type="button" class="btn discret" data-tdt-pm-ret="${esc(x.k)}" title="Retirer des points marquants (reste dans Fait)">✕</button></span>` : ''}</li>`).join('')}</ul>` : '<div class="vide">Rien de fait sur la période.</div>'}
          </section>
        </div>
        <div class="tdt-droite">
          <section class="bloc"><header><h2>Bloquants <span class="nb">${d.bloquants.length}</span></h2><span class="aide">plus vieux d’abord</span></header>
            ${d.bloquants.length ? `<ul class="tdt-l">${d.bloquants.slice(0, 5).map(x => `<li><span class="tdt-ic ${x.age > 14 || x.escalade >= 2 ? 'tdt-ic-r' : 'tdt-ic-j'}">${x.age > 14 || x.escalade >= 2 ? '■' : '▲'}</span><div>${x.num ? `<span class="aide">${esc(x.num)}</span> ` : ''}${esc(x.titre)}<small>${esc([x.projet, x.qui && x.qui !== '—' ? 'attendu de : ' + x.qui : '', x.age + ' j', x.escalade >= 2 ? `escalade ${x.escalade}` : ''].filter(Boolean).join(' · '))}</small></div></li>`).join('')}</ul>${d.bloquants.length > 5 ? `<p class="aide tdt-plus">+ ${d.bloquants.length - 5} autre${d.bloquants.length > 6 ? 's' : ''} (registre RAID des projets)</p>` : ''}` : '<div class="vide">Aucun bloquant ouvert.</div>'}
          </section>
          <section class="bloc tdt-aide"><header><h2>Aide requise <span class="nb">${d.aide.length}</span></h2><span class="aide">ce que je demande à l’équipe</span></header>
            ${d.aide.length ? `<ul class="tdt-l">${d.aide.map((t, i) => `<li><span class="tdt-ic tdt-ic-b">?</span><div>${esc(t)}</div>${interactif ? `<button type="button" class="btn discret" data-tdt-aide-suppr="${i}" title="Retirer" aria-label="Retirer cette demande">✕</button>` : ''}</li>`).join('')}</ul>` : `<div class="vide">${interactif ? 'Rien pour l’instant.' : 'Aucune demande.'}</div>`}
            ${interactif ? `<form class="tdt-ajout" data-tdt-aide-form><input name="aide" placeholder="J’ai besoin de…" aria-label="Aide requise" autocomplete="off"><button class="btn">Ajouter</button></form>` : ''}
          </section>
        </div>
      </div>
    </div>`;
  }

  /* ================= Onglet « Tours de table » du module Réunions ================= */
  function ongletReunions() {
    if (!actif()) return `<section class="bloc"><div class="vide">Le tour de table demande la migration <code>20261216_tours_de_table.sql</code> (dossier supabase/migrations). Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.</div></section>`;
    const ss = seriesTour();
    if (!ss.length) return `<section class="bloc"><div class="vide">Aucune série n’a le tour de table. Ouvre ta série (onglet Séries, ex. « Mêlée d’équipe ») et coche « Je fais mon tour de table à cette réunion ». Le titre de la série doit être le même que celui de l’événement dans l’agenda.</div></section>`;
    const s = serieActive(), o = occurrences(s), b = brouillonDe(s), ex = new Set(b?.exclus || []);
    const voir = S.filtres?.tourVoir && (S.tours || []).find(t => t.id === S.filtres.tourVoir);
    const mode = ['det', 'histo'].includes(S.filtres?.tourMode) ? S.filtres.tourMode : 'syn';
    const de = debutPeriode(s), depuis = courtD(cleJour(de)), jusqua = courtD(o.horizon);
    const der = figes(s).slice(-1)[0];
    const titreOcc = o.courante ? `${jourLong(o.dCour)}${o.courante.planifie_debut && !o.courante.journee_entiere ? ' · ' + fmtHeure.format(new Date(o.courante.planifie_debut)) : ''}` : 'Aucune occurrence à venir dans l’agenda';
    const choixSerie = ss.length > 1 ? `<label class="champ tdt-serie"><span>Série</span><select data-tdt-serie>${ss.map(x => `<option value="${x.id}" ${x.id === s.id ? 'selected' : ''}>${esc(x.titre)}</option>`).join('')}</select></label>` : '';
    if (voir) {
      const sv = parId(S.series, voir.serie_id), syn = voir.libres?.synthese;
      return `<div class="tdt"><div class="tdt-tete"><div><div class="tdt-sur">Tour de table figé · ${esc(sv?.titre || '')}</div><h2 class="tdt-h">${esc(jourLong(voir.date_reunion))}</h2>
        <div class="tdt-meta"><span>Figé le ${esc(courtD(cleJour(voir.fige_le)))}</span>${voir.periode_debut ? `<span>Fait depuis le ${esc(courtD(cleJour(voir.periode_debut)))}</span>` : ''}${voir.horizon ? `<span>À venir jusqu’au ${esc(courtD(voir.horizon))}</span>` : ''}</div></div>
        <button class="btn" data-tdt-retour>‹ Retour</button></div>
        ${syn ? dessinSynthese(syn, voir, { interactif: false }) : lecture({ sens: voir.sens, occupation: voir.occupation, fait: voir.fait || [], aVenir: voir.a_venir || [], depuis: courtD(cleJour(voir.periode_debut || voir.fige_le)), jusqua: courtD(voir.horizon || voir.date_reunion) })}
        ${voir.sens_pourquoi || voir.occupation_pourquoi ? `<p class="aide tdt-prive-note"><span class="tdt-prive">privé</span> ${esc([voir.sens_pourquoi && 'Je me sens : ' + voir.sens_pourquoi, voir.occupation_pourquoi && 'Occupation : ' + voir.occupation_pourquoi].filter(Boolean).join(' · '))}</p>` : ''}</div>`;
    }
    const fait = [...lignesFait(s), ...libresDe(b, 'fait')], aVenir = [...lignesAVenir(s, o.horizon), ...libresDe(b, 'a_venir')];
    const boutonFiger = `<div class="tdt-figer"><span class="aide">Figer garde la photo présentée (synthèse, couleurs, lignes cochées) et démarre la période suivante.</span><button class="btn primaire" data-tdt-figer>Figer le tour de table</button></div>`;
    const contenu = mode === 'histo' ? historique(s)
      : mode === 'det' ? `
      <div class="tdt-jauges">
        <section class="bloc tdt-choix"><div class="tdt-q">Comment je me sens dans mon travail</div>${tampons('sens', b?.sens, SENS_AIDE)}
          <label class="tdt-pourquoi"><span>Pourquoi <span class="tdt-prive">privé</span></span><input data-tdt-pq="sens_pourquoi" value="${esc(b?.sens_pourquoi || '')}" placeholder="Facultatif — gardé dans l’historique, jamais affiché dans la synthèse"></label></section>
        <section class="bloc tdt-choix"><div class="tdt-q">Mon niveau d’occupation actuel</div>${tampons('occupation', b?.occupation, OCC_AIDE)}
          <label class="tdt-pourquoi"><span>Pourquoi <span class="tdt-prive">privé</span></span><input data-tdt-pq="occupation_pourquoi" value="${esc(b?.occupation_pourquoi || '')}" placeholder="Facultatif — gardé dans l’historique, jamais affiché dans la synthèse"></label></section>
      </div>
      <div class="tdt-grille">
        ${blocListe('Fait', 'depuis le dernier tour de table · décocher = ne pas compter', fait, ex, 'fait', 'Tâches et jalons terminés, livrables livrés ou acceptés, décisions consignées (non personnelles) — domaine Travail.')}
        ${blocListe('À venir', 'd’ici le prochain tour de table · retards en premier', aVenir, ex, 'a_venir', 'Échéances, jalons, dates cibles de livrables et événements (présence requise) jusqu’à la prochaine occurrence.')}
      </div>${boutonFiger}`
      : dessinSynthese(donneesSynthese(s, o, b), b) + boutonFiger;
    return `<div class="tdt">
      <div class="tdt-tete"><div><div class="tdt-sur">Tour de table · série « ${esc(s.titre)} »</div><h2 class="tdt-h">${esc(titreOcc)}</h2>
        <div class="tdt-meta"><span>Fait : <b>depuis le ${esc(depuis)}</b> ${der ? '(dernier tour figé)' : '(7 derniers jours)'}</span>
          <span>À venir : <b>jusqu’au ${esc(jusqua)}</b> ${o.suivante ? '(prochaine occurrence)' : '(estimé)'}</span><span>Domaine : <b>${domTravail() ? 'Travail' : 'tous'}</b></span></div></div>
        <div class="tdt-tete-d">${choixSerie}<div class="tdt-vues" role="group" aria-label="Vue">${[['syn', 'Synthèse'], ['det', 'Détails'], ['histo', 'Historique']].map(([k, l]) => `<button type="button" data-tdt-mode="${k}" aria-pressed="${mode === k}">${l}</button>`).join('')}</div></div></div>
      ${contenu}
    </div>`;
  }
  function brancherOnglet(v) {
    const z = v.querySelector('.tdt'); if (!z || !actif()) return;
    const s = serieActive(); if (!s) return;
    const allerA = f => { S.filtres = { ...(S.filtres || {}), ...f }; rendre(); };
    const majLibres = async f => { const b = await brouillon(s); if (!b) return; const libres = { fait: [], a_venir: [], ...(b.libres || {}) }; f(libres); await enregistrer(s, { libres }); rendre(); };
    z.querySelector('[data-tdt-serie]')?.addEventListener('change', e => allerA({ tourSerie: e.target.value }));
    z.querySelectorAll('[data-tdt-mode]').forEach(b => b.onclick = () => allerA({ tourMode: b.dataset.tdtMode }));
    z.querySelectorAll('[data-tdt-voir]').forEach(b => b.onclick = () => { allerA({ tourVoir: b.dataset.tdtVoir }); window.scrollTo(0, 0); });
    z.querySelector('[data-tdt-retour]')?.addEventListener('click', () => allerA({ tourVoir: null }));
    z.querySelectorAll('[data-tdt-groupe]').forEach(g => g.addEventListener('click', async e => {
      const t = e.target.closest('[data-tdt-c]'); if (!t) return;
      g.querySelectorAll('[data-tdt-c]').forEach(x => x.setAttribute('aria-checked', String(x === t)));
      await enregistrer(s, { [g.dataset.tdtGroupe]: t.dataset.tdtC });
    }));
    z.querySelectorAll('[data-tdt-pq]').forEach(i => i.oninput = () => enregistrer(s, { [i.dataset.tdtPq]: i.value.trim() || null }, { tard: true }));
    z.querySelectorAll('[data-tdt-k]').forEach(i => i.onchange = async () => {
      const b = await brouillon(s); if (!b) return;
      const ex = new Set(b.exclus || []); if (i.checked) ex.delete(i.dataset.tdtK); else ex.add(i.dataset.tdtK);
      i.closest('.tdt-item').classList.toggle('retire', !i.checked);
      await enregistrer(s, { exclus: [...ex] });
      const bloc = i.closest('.tdt-liste'); const nb = bloc?.querySelector('.nb'); if (nb) nb.textContent = bloc.querySelectorAll('[data-tdt-k]:checked').length + bloc.querySelectorAll('[data-tdt-suppr]').length;
    });
    z.querySelectorAll('[data-tdt-libre]').forEach(btn => btn.onclick = () => {
      const t = prompt(btn.dataset.tdtLibre === 'fait' ? 'Ligne libre à ajouter dans « Fait » :' : 'Ligne libre à ajouter dans « À venir » :');
      if (t && t.trim()) majLibres(l => { l[btn.dataset.tdtLibre] = [...(l[btn.dataset.tdtLibre] || []), t.trim()]; });
    });
    z.querySelectorAll('[data-tdt-suppr]').forEach(btn => btn.onclick = e => {
      e.preventDefault(); const [, cle, i] = btn.dataset.tdtSuppr.split(':');
      majLibres(l => { l[cle] = [...(l[cle] || [])]; l[cle].splice(+i, 1); });
    });
    // Aide requise (à la main seulement)
    const fa = z.querySelector('[data-tdt-aide-form]');
    if (fa) fa.onsubmit = e => { e.preventDefault(); const t = fa.elements.aide.value.trim(); if (t) majLibres(l => { l.aide = [...(l.aide || []), t]; }); };
    z.querySelectorAll('[data-tdt-aide-suppr]').forEach(btn => btn.onclick = () => majLibres(l => { l.aide = [...(l.aide || [])]; l.aide.splice(+btn.dataset.tdtAideSuppr, 1); }));
    // Points marquants : épingler en tête, retirer (la ligne reste dans Fait), rétablir
    z.querySelectorAll('[data-tdt-pm-ep]').forEach(btn => btn.onclick = () => majLibres(l => { const k = btn.dataset.tdtPmEp, ep = new Set(l.pm_epingles || []); ep.has(k) ? ep.delete(k) : ep.add(k); l.pm_epingles = [...ep]; }));
    z.querySelectorAll('[data-tdt-pm-ret]').forEach(btn => btn.onclick = () => majLibres(l => { const k = btn.dataset.tdtPmRet; l.pm_retires = [...new Set([...(l.pm_retires || []), k])]; l.pm_epingles = (l.pm_epingles || []).filter(x => x !== k); }));
    z.querySelector('[data-tdt-pm-retablir]')?.addEventListener('click', () => majLibres(l => { l.pm_retires = []; }));
    z.querySelector('[data-tdt-figer]')?.addEventListener('click', () => figer(s));
  }
  async function figer(s) {
    const b = brouillonDe(s);
    if (!b?.sens || !b?.occupation) return toast('Choisis tes deux couleurs (je me sens, occupation) avant de figer.');
    const o = occurrences(s), ex = new Set(b.exclus || []);
    const garder = L => L.filter(x => !ex.has(x.k)).map(({ k, num, lib, groupe, quand, type, note, retard, projet: pj, heure, pid }) => ({ k, num, lib, groupe, quand, type, note, retard: !!retard, projet: pj || '', heure: heure || '', pid: pid || null }));
    const fait = garder([...lignesFait(s), ...libresDe(b, 'fait')]), aVenir = garder([...lignesAVenir(s, o.horizon), ...libresDe(b, 'a_venir')]);
    const synthese = donneesSynthese(s, o, b);
    const dateR = o.courante ? o.dCour : aujourdhui();
    if (dateR > aujourdhui() && !confirm(`Le tour de table est prévu le ${jourLong(dateR)}. Le figer dès maintenant ?`)) return;
    const { error } = await sb.from('tours_de_table').update({ action_id: o.courante?.id || null, date_reunion: dateR, periode_debut: debutPeriode(s).toISOString(), periode_fin: new Date().toISOString(),
      horizon: o.horizon, fait, a_venir: aVenir, libres: { ...(b.libres || {}), synthese }, fige_le: new Date().toISOString() }).eq('id', b.id);
    if (error) return toast('Échec : ' + error.message);
    toast('Tour de table figé · la période suivante commence maintenant');
    S.filtres = { ...(S.filtres || {}), tourVoir: b.id };
    await rafraichir();
  }
  // Case de la fiche d'une série (module Réunions).
  const caseSerie = s => actif() || 'tour_de_table' in (s || {}) ? `<label class="champ case large"><input type="checkbox" name="tour_de_table" ${s.tour_de_table ? 'checked' : ''}><span>Je fais mon tour de table à cette réunion <i class="aide">(couleurs, synthèse, fait, à venir; le jour vient des événements de la série)</i></span></label>` : '';

  return { actif, encartAccueil, brancherAccueil, ongletReunions, brancherOnglet, caseSerie, seriesTour, occurrences, lignesFait, lignesAVenir, donneesSynthese };
}
