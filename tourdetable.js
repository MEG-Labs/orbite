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
// Le jour n'est jamais fixé dans le code : il vient des événements de la série dans l'agenda (titre identique, ou réunion
// structurée rattachée à la série). Si la réunion change de jour, rien à changer ici.

const COULEURS = [['vert', 'Vert'], ['jaune', 'Jaune'], ['rouge', 'Rouge']];
const SENS_AIDE = { vert: 'ça va bien', jaune: 'à surveiller', rouge: 'ça ne va pas' };
const OCC_AIDE = { vert: 'j’ai de la place', jaune: 'plein, ça tient', rouge: 'débordé' };
const TYPES_LIB = { tache: 'Tâche', jalon: 'Jalon atteint', livre: 'Livré', accepte: 'Accepté', decision: 'Décision', evt: 'Événement', echeance: 'Échéance', cible: 'Date cible', libre: 'Ajout' };

export function installerTourDeTable(c) {
  const { sb, S, esc, toast, parId, rafraichir, aujourdhui, plusJours, jourDate, jourLong, cleJour, fmtHeure } = c;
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
      k: 'actions:' + x.id, table: 'actions', id: x.id, num: numero('actions', x), lib: x.titre, groupe: groupeDe(x.projet_id), quand: jourDe(x.statut_depuis || x.maj_le),
      type: x.type === 'Jalon' ? 'jalon' : 'tache', note: x.delegue_a_id ? `délégué à ${nomP(x.delegue_a_id)} — terminé par cette personne` : '' }));
    (S.livrables || []).filter(l => ['livre', 'accepte'].includes(l.statut) && estTravail({ projet_id: l.projet_id }) && dans(l.statut === 'accepte' && l.accepte_le ? l.accepte_le : l.maj_le)).forEach(l => L.push({
      k: 'livrables:' + l.id, table: 'livrables', id: l.id, num: numero('livrables', l), lib: l.titre, groupe: groupeDe(l.projet_id), quand: l.statut === 'accepte' && l.accepte_le ? l.accepte_le : jourDe(l.maj_le), type: l.statut, note: '' }));
    (S.decisions || []).filter(d => d.portee !== 'personnel' && d.statut !== 'annulee' && dans(d.date_decision)).forEach(d => {
      const lien = (S.decisionsLiens || []).find(x => x.decision_id === d.id && x.type_cible === 'projet');
      L.push({ k: 'decisions:' + d.id, table: 'decisions', id: d.id, num: d.numero || '', lib: d.titre, groupe: groupeDe(lien?.cible_id), quand: d.date_decision, type: 'decision', note: '' });
    });
    return L.sort((x, y) => (x.quand || '').localeCompare(y.quand || ''));
  }
  function lignesAVenir(s, horizon) {
    const auj = aujourdhui(), L = [];
    const occ = new Set(evtsSerie(s).map(a => a.id));
    (S.actions || []).filter(x => ['Tâche', 'Jalon'].includes(x.type) && ouvert(x) && estTravail(x)).forEach(x => {
      const d = x.echeance || jourDe(x.planifie_debut); if (!d || d > horizon) return;
      const retard = !!x.echeance && x.echeance < auj; if (!retard && d < auj) return;
      L.push({ k: 'actions:' + x.id, table: 'actions', id: x.id, num: numero('actions', x), lib: x.titre, groupe: retard ? 'En retard' : groupeDe(x.projet_id), quand: d, retard,
        type: x.type === 'Jalon' ? 'jalon' : 'echeance', note: x.delegue_a_id ? `délégué à ${nomP(x.delegue_a_id)}` : x.en_attente_de_id ? `en attente de ${nomP(x.en_attente_de_id)}` : '', projet: retard ? groupeDe(x.projet_id) : '' });
    });
    (S.livrables || []).filter(l => l.date_cible && !['livre', 'accepte', 'refuse'].includes(l.statut) && l.date_cible <= horizon && estTravail({ projet_id: l.projet_id })).forEach(l => {
      const retard = l.date_cible < auj;
      L.push({ k: 'livrables:' + l.id, table: 'livrables', id: l.id, num: numero('livrables', l), lib: l.titre, groupe: retard ? 'En retard' : groupeDe(l.projet_id), quand: l.date_cible, retard, type: 'cible', note: '', projet: retard ? groupeDe(l.projet_id) : '' });
    });
    (S.actions || []).filter(x => x.type === 'Événement' && !occ.has(x.id) && !['Annulé', 'Abandonné'].includes(x.statut) && x.presence_requise !== false && estTravail(x)).forEach(x => {
      const d = dateEvt(x); if (!d || d < auj || d > horizon) return;
      if (d === auj && x.planifie_fin && new Date(x.planifie_fin) < new Date()) return;
      L.push({ k: 'actions:' + x.id, table: 'actions', id: x.id, num: numero('actions', x), lib: x.titre, groupe: groupeDe(x.projet_id), quand: d, type: 'evt', note: '',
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

  function ongletReunions() {
    if (!actif()) return `<section class="bloc"><div class="vide">Le tour de table demande la migration <code>20261216_tours_de_table.sql</code> (dossier supabase/migrations). Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.</div></section>`;
    const ss = seriesTour();
    if (!ss.length) return `<section class="bloc"><div class="vide">Aucune série n’a le tour de table. Ouvre ta série (onglet Séries, ex. « Mêlée d’équipe ») et coche « Je fais mon tour de table à cette réunion ». Le titre de la série doit être le même que celui de l’événement dans l’agenda.</div></section>`;
    const s = serieActive(), o = occurrences(s), b = brouillonDe(s), ex = new Set(b?.exclus || []);
    const voir = S.filtres?.tourVoir && (S.tours || []).find(t => t.id === S.filtres.tourVoir);
    const mode = S.filtres?.tourMode === 'lire' ? 'lire' : 'prep';
    const de = debutPeriode(s), depuis = courtD(cleJour(de)), jusqua = courtD(o.horizon);
    const fait = [...lignesFait(s), ...libresDe(b, 'fait')], aVenir = [...lignesAVenir(s, o.horizon), ...libresDe(b, 'a_venir')];
    const der = figes(s).slice(-1)[0];
    const titreOcc = o.courante ? `${jourLong(o.dCour)}${o.courante.planifie_debut && !o.courante.journee_entiere ? ' · ' + fmtHeure.format(new Date(o.courante.planifie_debut)) : ''}` : 'Aucune occurrence à venir dans l’agenda';
    const choixSerie = ss.length > 1 ? `<label class="champ tdt-serie"><span>Série</span><select data-tdt-serie>${ss.map(x => `<option value="${x.id}" ${x.id === s.id ? 'selected' : ''}>${esc(x.titre)}</option>`).join('')}</select></label>` : '';
    if (voir) {
      const sv = parId(S.series, voir.serie_id);
      return `<div class="tdt"><div class="tdt-tete"><div><div class="tdt-sur">Tour de table figé · ${esc(sv?.titre || '')}</div><h2 class="tdt-h">${esc(jourLong(voir.date_reunion))}</h2>
        <div class="tdt-meta"><span>Figé le ${esc(courtD(cleJour(voir.fige_le)))}</span>${voir.periode_debut ? `<span>Fait depuis le ${esc(courtD(cleJour(voir.periode_debut)))}</span>` : ''}${voir.horizon ? `<span>À venir jusqu’au ${esc(courtD(voir.horizon))}</span>` : ''}</div></div>
        <button class="btn" data-tdt-retour>‹ Retour</button></div>
        ${lecture({ sens: voir.sens, occupation: voir.occupation, fait: voir.fait || [], aVenir: voir.a_venir || [], depuis: courtD(cleJour(voir.periode_debut || voir.fige_le)), jusqua: courtD(voir.horizon || voir.date_reunion) })}
        ${voir.sens_pourquoi || voir.occupation_pourquoi ? `<p class="aide tdt-prive-note"><span class="tdt-prive">privé</span> ${esc([voir.sens_pourquoi && 'Je me sens : ' + voir.sens_pourquoi, voir.occupation_pourquoi && 'Occupation : ' + voir.occupation_pourquoi].filter(Boolean).join(' · '))}</p>` : ''}</div>`;
    }
    return `<div class="tdt">
      <div class="tdt-tete"><div><div class="tdt-sur">Tour de table · série « ${esc(s.titre)} »</div><h2 class="tdt-h">${esc(titreOcc)}</h2>
        <div class="tdt-meta"><span>Fait : <b>depuis le ${esc(depuis)}</b> ${der ? '(dernier tour de table figé)' : '(7 derniers jours : aucun tour figé encore)'}</span>
          <span>À venir : <b>jusqu’au ${esc(jusqua)}</b> ${o.suivante ? '(prochaine occurrence de la série)' : '(estimé : pas encore dans l’agenda)'}</span><span>Domaine : <b>${domTravail() ? 'Travail' : 'tous (aucun domaine « Travail »)'}</b></span></div></div>
        <div class="tdt-tete-d">${choixSerie}<div class="tdt-vues" role="group" aria-label="Mode">${[['prep', 'Préparer'], ['lire', 'Lire']].map(([k, l]) => `<button type="button" data-tdt-mode="${k}" aria-pressed="${mode === k}">${l}</button>`).join('')}</div></div></div>
      ${mode === 'lire' ? lecture({ sens: b?.sens, occupation: b?.occupation, fait: fait.filter(x => !ex.has(x.k)), aVenir: aVenir.filter(x => !ex.has(x.k)), depuis, jusqua }) : `
      <div class="tdt-jauges">
        <section class="bloc tdt-choix"><div class="tdt-q">Comment je me sens dans mon travail</div>${tampons('sens', b?.sens, SENS_AIDE)}
          <label class="tdt-pourquoi"><span>Pourquoi <span class="tdt-prive">privé</span></span><input data-tdt-pq="sens_pourquoi" value="${esc(b?.sens_pourquoi || '')}" placeholder="Facultatif — gardé dans l’historique, jamais affiché en lecture"></label></section>
        <section class="bloc tdt-choix"><div class="tdt-q">Mon niveau d’occupation actuel</div>${tampons('occupation', b?.occupation, OCC_AIDE)}
          <label class="tdt-pourquoi"><span>Pourquoi <span class="tdt-prive">privé</span></span><input data-tdt-pq="occupation_pourquoi" value="${esc(b?.occupation_pourquoi || '')}" placeholder="Facultatif — gardé dans l’historique, jamais affiché en lecture"></label></section>
      </div>
      <div class="tdt-grille">
        ${blocListe('Fait', 'depuis le dernier tour de table · décocher = ne pas mentionner', fait, ex, 'fait', 'Tâches et jalons terminés, livrables livrés ou acceptés, décisions consignées (non personnelles) — domaine Travail.')}
        ${blocListe('À venir', 'd’ici le prochain tour de table · retards en premier', aVenir, ex, 'a_venir', 'Échéances, jalons, dates cibles de livrables et événements (présence requise) jusqu’à la prochaine occurrence.')}
      </div>
      <div class="tdt-figer"><span class="aide">Figer enregistre le tour de table tel que présenté (couleurs + lignes cochées) et démarre la période suivante.</span><button class="btn primaire" data-tdt-figer>Figer le tour de table</button></div>`}
      ${historique(s)}
    </div>`;
  }
  function brancherOnglet(v) {
    const z = v.querySelector('.tdt'); if (!z || !actif()) return;
    const s = serieActive(); if (!s) return;
    const allerA = f => { S.filtres = { ...(S.filtres || {}), ...f }; rendre(); };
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
    z.querySelectorAll('[data-tdt-libre]').forEach(btn => btn.onclick = async () => {
      const t = prompt(btn.dataset.tdtLibre === 'fait' ? 'Ligne libre à ajouter dans « Fait » :' : 'Ligne libre à ajouter dans « À venir » :');
      if (!t || !t.trim()) return;
      const b = await brouillon(s); if (!b) return;
      const libres = { fait: [...(b.libres?.fait || [])], a_venir: [...(b.libres?.a_venir || [])] };
      libres[btn.dataset.tdtLibre].push(t.trim());
      await enregistrer(s, { libres }); rendre();
    });
    z.querySelectorAll('[data-tdt-suppr]').forEach(btn => btn.onclick = async e => {
      e.preventDefault();
      const [, cle, i] = btn.dataset.tdtSuppr.split(':'); const b = brouillonDe(s); if (!b) return;
      const libres = { fait: [...(b.libres?.fait || [])], a_venir: [...(b.libres?.a_venir || [])] };
      libres[cle].splice(+i, 1); await enregistrer(s, { libres }); rendre();
    });
    z.querySelector('[data-tdt-figer]')?.addEventListener('click', () => figer(s));
  }
  async function figer(s) {
    const b = brouillonDe(s);
    if (!b?.sens || !b?.occupation) return toast('Choisis tes deux couleurs (je me sens, occupation) avant de figer.');
    const o = occurrences(s), ex = new Set(b.exclus || []);
    const garder = L => L.filter(x => !ex.has(x.k)).map(({ k, num, lib, groupe, quand, type, note, retard, projet: pj, heure }) => ({ k, num, lib, groupe, quand, type, note, retard: !!retard, projet: pj || '', heure: heure || '' }));
    const fait = garder([...lignesFait(s), ...libresDe(b, 'fait')]), aVenir = garder([...lignesAVenir(s, o.horizon), ...libresDe(b, 'a_venir')]);
    const dateR = o.courante ? o.dCour : aujourdhui();
    if (dateR > aujourdhui() && !confirm(`Le tour de table est prévu le ${jourLong(dateR)}. Le figer dès maintenant ?`)) return;
    const { error } = await sb.from('tours_de_table').update({ action_id: o.courante?.id || null, date_reunion: dateR, periode_debut: debutPeriode(s).toISOString(), periode_fin: new Date().toISOString(),
      horizon: o.horizon, fait, a_venir: aVenir, fige_le: new Date().toISOString() }).eq('id', b.id);
    if (error) return toast('Échec : ' + error.message);
    toast('Tour de table figé · la période suivante commence maintenant');
    S.filtres = { ...(S.filtres || {}), tourVoir: b.id };
    await rafraichir();
  }
  // Case de la fiche d'une série (module Réunions).
  const caseSerie = s => actif() || 'tour_de_table' in (s || {}) ? `<label class="champ case large"><input type="checkbox" name="tour_de_table" ${s.tour_de_table ? 'checked' : ''}><span>Je fais mon tour de table à cette réunion <i class="aide">(couleurs, fait, à venir; le jour vient des événements de la série)</i></span></label>` : '';

  return { actif, encartAccueil, brancherAccueil, ongletReunions, brancherOnglet, caseSerie, seriesTour, occurrences, lignesFait, lignesAVenir };
}
