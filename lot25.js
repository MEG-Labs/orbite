// ORBITE · Lot 25 : Horaires (migration supabase/migrations/20261209_horaires.sql).
//
//   Semaine type   horaires_lignes : une ligne = une personne des Parties prenantes, des jours (ISO 1 = lundi … 7 = dimanche),
//                  des heures, un domaine, un lieu. Facultatif : période de validité (horaire d’été). Une ligne
//                  « selon le calendrier scolaire » ne vaut que les jours de classe (jour du cycle 1 à 10).
//   Exceptions     horaires_exceptions : HOR-AAAA-NNN (base). Vacances, congé, maladie : pas d’horaire ces jours-là.
//                  Horaire ou lieu modifié : un bloc qui remplace le bloc de travail du jour (heures et lieu
//                  facultatifs : ceux de la semaine type à défaut). La plus récente gagne s’il y en a plusieurs.
//   Automatique    Jours fériés du Québec (Loi sur les normes du travail) : la semaine type ne s’applique pas.
//                  Calendrier scolaire (table calendrier_scolaire, chargée hors dépôt) : jour du cycle, pédagogique, congé…
//                  Cours selon le jour du cycle (horaires_cours), affichés sous l’horaire d’école.
//   Ordre          1. exception manuelle · 2. jour férié · 3. semaine type (et calendrier scolaire pour les lignes d’école).
//
//   Liens avec le reste d’ORBITE (toujours avec repli sur le comportement d’avant si le module n’est pas actif,
//   ou si « ma fiche » n’a aucune ligne qui compte pour la journée de travail) :
//     travailDu(jour)   ma journée de travail (lignes « compte pour ma journée de travail » de la fiche « C’est ma fiche ») :
//                       barre de charge et plages libres (lot 5), mode hors travail et « Fermer ma journée » (lot 6).
//     conflitTrajet(t)  un trajet confié à une personne qui est, à cette heure (±30 min, comme pour l’agenda), dans un lieu
//                       qui « bloque les trajets » (Réglages › Horaires) est un conflit (lot 5, Transports, accueil).
//     encartAccueil()   encadré « Qui est où » de l’accueil (déplaçable comme les autres).
//
//   Réglages (table reglages) : horaires_lieux = [{ nom, bloque }], horaires_responsables = { « Papa » : personne_id },
//   horaires_couleurs = { personne_id : couleur pâle des cours }.
import { numero } from './tickets.js';
import { boutonPdf } from './pdf.js'; // lot 39 : bouton « PDF ▾ » des fiches

export const TYPES = { vacances: 'Vacances', conge: 'Congé', maladie: 'Maladie', horaire: 'Horaire modifié', lieu: 'Lieu modifié' };
const SANS_HORAIRE = ['vacances', 'conge', 'maladie'];
const STATUTS = { classe: 'Jour de classe', pedagogique: 'Journée pédagogique', conge: 'Congé scolaire', reprise_tempete: 'Pas de classe (reprise si tempête)', accueil: 'Accueil de l’élève' };
const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const JOURS_LONGS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const LIEUX_DEFAUT = [{ nom: 'Au bureau', bloque: true }, { nom: 'Télétravail', bloque: false }, { nom: 'En déplacement', bloque: true },
  { nom: 'Sur appel', bloque: false }, { nom: 'À l’école', bloque: true }];
const COULEURS_COURS = ['#d9e7f6', '#f8dbe7', '#dcefd9', '#f6ead0', '#e6def3', '#e3e3e3'];
const MARGE_TRAJET = 30; // minutes avant et après l’heure d’un trajet (même règle que les conflits avec l’agenda)

/* ---------- Jours fériés du Québec ---------- */
// Jour de l’An, Vendredi saint, lundi de Pâques, Journée nationale des patriotes (lundi qui précède le 25 mai),
// Fête nationale, Fête du Canada, Fête du Travail (1er lundi de septembre), Action de grâce (2e lundi d’octobre), Noël.
const cacheFeries = {};
function paques(an) { // algorithme de Meeus (calendrier grégorien)
  const a = an % 19, b = Math.floor(an / 100), c = an % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31), jour = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(an, mois - 1, jour, 12));
}
const iso = d => d.toISOString().slice(0, 10);
const decale = (d, n) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x; };
export function joursFeries(an) {
  if (cacheFeries[an]) return cacheFeries[an];
  const p = paques(an), j = (m, d) => new Date(Date.UTC(an, m - 1, d, 12));
  const lundiApres = d => decale(d, (8 - d.getUTCDay()) % 7);
  const mai25 = j(5, 25), patriotes = decale(mai25, -(((mai25.getUTCDay() + 6) % 7) || 7));
  const r = { [iso(j(1, 1))]: 'Jour de l’An', [iso(decale(p, -2))]: 'Vendredi saint', [iso(decale(p, 1))]: 'Lundi de Pâques',
    [iso(patriotes)]: 'Journée nationale des patriotes', [iso(j(6, 24))]: 'Fête nationale', [iso(j(7, 1))]: 'Fête du Canada',
    [iso(lundiApres(j(9, 1)))]: 'Fête du Travail', [iso(decale(lundiApres(j(10, 1)), 7))]: 'Action de grâce', [iso(j(12, 25))]: 'Noël' };
  return (cacheFeries[an] = r);
}
export const ferie = jour => joursFeries(+jour.slice(0, 4))[jour] || null;

export function installerLot25(c) {
  const { sb, S, esc, toast, parId, dialogue, rendre, rafraichir, aujourdhui, plusJours, jourDate, jourLong, cleJour, fmtHeure } = c;
  const actif = () => Array.isArray(S.horLignes) && Array.isArray(S.horExceptions);
  const ecoleActive = () => Array.isArray(S.calScolaire) && S.calScolaire.length > 0;
  const MSG_MIGRATION = 'Ce module demande la migration <code>20261209_horaires.sql</code> (dossier supabase/migrations). Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.';
  const reglage = (k, defaut) => S.reglages.find(r => r.cle === k)?.valeur ?? defaut;
  async function sauverReglage(cle, valeur) {
    const r = S.reglages.find(x => x.cle === cle); if (r) r.valeur = valeur; else S.reglages.push({ cle, valeur });
    const { error } = await sb.from('reglages').upsert({ cle, valeur });
    if (error) { toast('Échec : ' + error.message); return false; }
    return true;
  }

  /* =====================================================================
     OUTILS
     ===================================================================== */
  const enMin = t => { if (!t) return null; const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const plage = (d, f) => `${hm(d)}–${hm(f)}`;
  const jourIso = j => { const d = new Date(j + 'T12:00:00Z').getUTCDay(); return d === 0 ? 7 : d; };
  const lundiDe = j => plusJours(j, 1 - jourIso(j));
  const minutesDe = d => { const [h, m] = fmtHeure.format(new Date(d)).replace(/\s/g, '').split('h').map(Number); return h * 60 + (m || 0); };
  const maintenantMin = () => minutesDe(new Date());
  const personne = id => parId(S.personnes, id);
  const nomDe = id => personne(id)?.nom || '(personne retirée)';
  const moiId = () => S.personnes.find(p => p.est_titulaire)?.id || null;
  const domaine = id => parId(S.domaines, id);
  const couleurDom = id => domaine(id)?.couleur || '#8a8578';
  const gens = () => S.personnes.filter(p => p.nature !== 'Organisation').sort((a, b) => (b.est_titulaire ? 1 : 0) - (a.est_titulaire ? 1 : 0) || a.nom.localeCompare(b.nom, 'fr'));
  const sansAccent = s => (s || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const libJours = js => {
    const t = [...js].sort((a, b) => a - b);
    const suite = t.length >= 2 && t.every((x, i) => i === 0 || x === t[i - 1] + 1);
    return suite ? `${JOURS[t[0] - 1]}–${JOURS[t[t.length - 1] - 1]}` : t.map(x => JOURS[x - 1]).join(', ');
  };
  const dateCourte = j => jourDate(j);
  const libPeriode = (du, au) => du === au ? dateCourte(du) : `${dateCourte(du)} au ${dateCourte(au)}`;

  /* ---------- Lieux (réglage horaires_lieux) ---------- */
  const lieux = () => { const l = reglage('horaires_lieux', null); return Array.isArray(l) && l.length ? l : LIEUX_DEFAUT; };
  const bloqueLieu = nom => lieux().find(x => x.nom === nom)?.bloque ?? true; // lieu inconnu : bloque, par prudence

  /* ---------- Calendrier scolaire et cours ---------- */
  const calJour = j => (S.calScolaire || []).find(x => x.date === j) || null;
  const libScolaire = x => x ? (x.note && x.statut !== 'classe' ? `${STATUTS[x.statut]} · ${x.note}` : STATUTS[x.statut]) : '';
  const coursDe = (pid, cycle) => (S.horCours || []).filter(x => x.personne_id === pid && x.jour_cycle === cycle).sort((a, b) => enMin(a.debut) - enMin(b.debut));
  const couleurCours = pid => reglage('horaires_couleurs', {})?.[pid] || COULEURS_COURS[0];

  /* =====================================================================
     MOTEUR : les blocs d’une personne pour un jour
     ===================================================================== */
  // Renvoie { blocs: [{ debut, fin, lieu, domaine_id, travail, ligne, exception, cycle, cours, note }], raison, exception }.
  // raison : pourquoi il n’y a pas d’horaire ce jour-là (férié, vacances, journée pédagogique…), ou null.
  function semaineType(pid, j) {
    const fer = ferie(j);
    if (fer) return { blocs: [], raison: `Férié · ${fer}`, ferie: fer };
    const ij = jourIso(j), blocs = []; let raisonEcole = null;
    for (const l of S.horLignes || []) {
      if (l.personne_id !== pid || !(l.jours || []).includes(ij)) continue;
      if ((l.valide_du && j < l.valide_du) || (l.valide_au && j > l.valide_au)) continue;
      let cycle = null, cours = [], note = null;
      if (l.selon_calendrier_scolaire) {
        const cs = calJour(j);
        if (!cs?.jour_cycle) { raisonEcole = cs ? libScolaire(cs) : ecoleActive() ? 'Pas de classe (hors calendrier scolaire)' : 'Calendrier scolaire non chargé'; continue; }
        cycle = cs.jour_cycle; cours = coursDe(pid, cycle); note = cs.note || null;
      }
      blocs.push({ debut: enMin(l.debut), fin: enMin(l.fin), lieu: l.lieu, domaine_id: l.domaine_id, travail: !!l.compte_travail, ligne: l, cycle, cours, note });
    }
    blocs.sort((a, b) => a.debut - b.debut);
    return { blocs, raison: blocs.length ? null : raisonEcole };
  }
  const exceptionDu = (pid, j) => (S.horExceptions || []).filter(e => (e.personne_ids || []).includes(pid) && e.du <= j && e.au >= j)
    .sort((a, b) => (b.cree_le || '').localeCompare(a.cree_le || ''))[0] || null;
  function blocsDu(pid, j) {
    const base = semaineType(pid, j), exc = exceptionDu(pid, j);
    if (!exc) return base;
    if (SANS_HORAIRE.includes(exc.type)) return { blocs: [], raison: TYPES[exc.type] + (exc.note ? ` · ${exc.note}` : ''), exception: exc };
    const ref = base.blocs.find(b => b.travail) || base.blocs[0] || null;
    const debut = exc.debut ? enMin(exc.debut) : ref?.debut, fin = exc.fin ? enMin(exc.fin) : ref?.fin;
    if (debut == null || fin == null) return { ...base, exception: exc }; // exception incomplète un jour sans semaine type : ignorée
    const b = { debut, fin, lieu: exc.lieu || ref?.lieu || '—', domaine_id: ref?.domaine_id ?? null, travail: ref ? ref.travail : pid === moiId(),
      ligne: ref?.ligne || null, exception: exc, cycle: ref?.cycle ?? null, cours: ref?.cours || [], note: ref?.note || null };
    return { blocs: [b, ...base.blocs.filter(x => x !== ref)].sort((x, y) => x.debut - y.debut), raison: null, exception: exc };
  }
  // Personnes affichées : celles qui ont une ligne ou une exception, « ma fiche » en premier.
  function suivies() {
    const ids = new Set([...(S.horLignes || []).map(l => l.personne_id), ...(S.horExceptions || []).flatMap(e => e.personne_ids || [])]);
    return gens().filter(p => ids.has(p.id));
  }
  // Où est la personne maintenant (ou à un instant donné) : { etat: 'en_cours'|'a_venir'|'termine'|'libre', bloc, raison }.
  function etatDe(pid, j = aujourdhui(), m = maintenantMin()) {
    const r = blocsDu(pid, j);
    if (!r.blocs.length) return { etat: 'libre', raison: r.raison, r };
    const enCours = r.blocs.find(b => m >= b.debut && m < b.fin);
    if (enCours) return { etat: 'en_cours', bloc: enCours, r };
    const suivant = r.blocs.find(b => b.debut > m);
    if (suivant) return { etat: 'a_venir', bloc: suivant, r };
    return { etat: 'termine', bloc: r.blocs[r.blocs.length - 1], r };
  }

  /* ---------- Ma journée de travail (lots 5 et 6) ---------- */
  // undefined : module inactif ou aucune ligne de travail sur ma fiche → les autres modules gardent leur comportement d’avant.
  // { libre: true, raison } : pas de travail ce jour-là. { debut, fin, lieu, exception } : en minutes depuis minuit.
  function travailDu(j = aujourdhui()) {
    if (!actif()) return undefined;
    const moi = moiId();
    if (!moi || !(S.horLignes || []).some(l => l.personne_id === moi && l.compte_travail)) return undefined;
    const r = blocsDu(moi, j), w = r.blocs.filter(b => b.travail);
    if (!w.length) return { libre: true, raison: r.raison ? r.raison.charAt(0).toLowerCase() + r.raison.slice(1) : jourIso(j) >= 6 ? 'fin de semaine' : 'aucun travail à ton horaire' };
    return { debut: Math.min(...w.map(b => b.debut)), fin: Math.max(...w.map(b => b.fin)), lieu: w[0].lieu, exception: r.exception || null };
  }

  /* ---------- Trajets (lot 5) ---------- */
  // Responsable d’un trajet (texte, ex. « Papa ») → personne : réglage horaires_responsables, sinon « moi » pour le
  // responsable « moi » des transports, sinon une personne dont le prénom est ce mot.
  function personneDuResponsable(lib) {
    if (!lib) return null;
    const map = reglage('horaires_responsables', {}) || {};
    if (map[lib] && personne(map[lib])) return map[lib];
    if (lib === (c.moiTransport?.() || 'Papa')) return moiId();
    const n = sansAccent(lib), cands = gens().filter(p => sansAccent(p.nom).split(/\s+/)[0] === n);
    return cands.length === 1 ? cands[0].id : null;
  }
  function conflitTrajet(t) {
    if (!actif() || !t?.date_heure || !t.responsable || ['Annulé', 'Fait'].includes(t.statut)) return null;
    const pid = personneDuResponsable(t.responsable); if (!pid) return null;
    const j = cleJour(t.date_heure), m = minutesDe(t.date_heure);
    const b = blocsDu(pid, j).blocs.find(x => bloqueLieu(x.lieu) && m + MARGE_TRAJET > x.debut && m - MARGE_TRAJET < x.fin);
    if (!b) return null;
    return { horaire: true, personne_id: pid, bloc: b, planifie_debut: t.date_heure, planifie_fin: null,
      titre: `${pid === moiId() ? 'Ton horaire' : 'Horaire de ' + nomDe(pid)} : ${b.lieu} ${plage(b.debut, b.fin)}${b.exception ? ` (${numero('horaires_exceptions', b.exception) || 'exception'})` : ''}` };
  }
  // « Je pars plus tôt » : exception Horaire modifié ce jour-là, fin 30 min avant le trajet (modifiable avant d’enregistrer).
  function partirPlusTot(t, pid) {
    const j = cleJour(t.date_heure), m = minutesDe(t.date_heure), r = blocsDu(pid, j), b = r.blocs.find(x => x.travail) || r.blocs[0];
    ouvrirException({ personne_ids: [pid], du: j, au: j, type: 'horaire', lieu: b?.lieu || null, debut: b ? hm(b.debut) : null,
      fin: hm(Math.max((b?.debut ?? 0) + 15, m - MARGE_TRAJET)), note: `Trajet ${t.titre ? '« ' + t.titre.split(' • ').pop() + ' »' : ''} à ${hm(m)}` });
  }

  /* =====================================================================
     AFFICHAGE COMMUN
     ===================================================================== */
  function htmlBloc(b, pid, { compact = false } = {}) {
    const dom = domaine(b.domaine_id), exc = b.exception;
    const cours = (b.cours || []).map(x => `<span class="hor-cours" style="--hor-c:${esc(couleurCours(pid))}">${esc(x.cours)} · ${esc(hm(enMin(x.debut)))}</span>`).join('');
    const cle = exc ? `data-hor-exc="${exc.id}"` : b.ligne ? `data-hor-ligne="${b.ligne.id}"` : '';
    return `<button type="button" class="hor-bloc${exc ? ' hor-exc' : ''}" ${cle} title="${esc(exc ? 'Ouvrir l’exception' : 'Ouvrir la ligne de semaine type')}">
      ${exc ? `<span class="pastille hor-tampon">${esc(numero('horaires_exceptions', exc) || 'Exception')}</span>` : ''}
      <b class="hor-h">${esc(plage(b.debut, b.fin))}</b>
      <span class="hor-lieu">${esc(b.lieu)}</span>
      ${dom && !compact ? `<span class="hor-dom"><i style="background:${esc(couleurDom(dom.id))}"></i>${esc(dom.nom)}</span>` : ''}
      ${b.cycle ? `<span class="hor-cycle">Jour ${b.cycle}${b.note ? ` · ${esc(b.note)}` : ''}</span>` : ''}
      ${cours}${b.cycle && !(b.cours || []).length && !compact ? '<span class="aide">Aucun cours spécial</span>' : ''}
      ${b.ligne?.selon_calendrier_scolaire && !compact ? '<span class="aide">Calendrier scolaire</span>' : ''}
    </button>`;
  }
  function brancherBlocs(racine) {
    racine.querySelectorAll('[data-hor-ligne]').forEach(el => el.onclick = () => ouvrirLigne((S.horLignes || []).find(l => l.id === el.dataset.horLigne)));
    racine.querySelectorAll('[data-hor-exc]').forEach(el => el.onclick = () => ouvrirException((S.horExceptions || []).find(e => e.id === el.dataset.horExc)));
  }

  /* =====================================================================
     VUE HORAIRES
     ===================================================================== */
  function vueHoraires(v) {
    const tete = (boutons = '') => `<div class="entete-vue"><div><h1>Horaires</h1><p class="sous-titre">Qui est où : la semaine type de chaque personne, les exceptions datées, l’école selon le calendrier scolaire.</p></div><div class="boutons">${boutons}</div></div>`;
    if (!actif()) { v.innerHTML = tete() + `<section class="bloc"><div class="vide">${MSG_MIGRATION}</div></section>`; return; }
    const f = S.filtres, onglet = ['semaine', 'aujourdhui', 'type', 'exceptions'].includes(f.horOnglet) ? f.horOnglet : 'semaine';
    const ong = (k, l, nb) => `<button role="tab" aria-pressed="${onglet === k}" aria-selected="${onglet === k}" data-hor-onglet="${k}">${l}${nb != null ? ` <span class="nb">${nb}</span>` : ''}</button>`;
    const aVenir = (S.horExceptions || []).filter(e => e.au >= aujourdhui()).length;
    v.innerHTML = tete('<button class="btn" id="horNouvExc">＋ Exception</button><button class="btn" id="horParJour">Ma semaine par journée</button><button class="btn primaire" id="horNouvLigne">＋ Ligne d’horaire</button>') + `
      <div class="outils"><div class="onglets" role="tablist" aria-label="Vues des horaires">${ong('semaine', 'Semaine')}${ong('aujourdhui', 'Aujourd’hui')}${ong('type', 'Semaine type', (S.horLignes || []).length)}${ong('exceptions', 'Exceptions', aVenir)}</div></div>
      <div class="hor-zone"></div>`;
    const zone = v.querySelector('.hor-zone');
    if (!suivies().length) {
      zone.innerHTML = `<section class="bloc"><div class="vide">Aucun horaire pour l’instant. Commence par ta semaine type : <b>Ma semaine par journée</b>, puis, pour chaque jour, tes heures et ton lieu (ex. lundi à mercredi Au bureau, jeudi et vendredi Télétravail).${ecoleActive() ? '' : '<br><br>L’école des enfants se remplit automatiquement une fois le calendrier scolaire chargé (script SQL fourni à part, hors dépôt).'}</div></section>`;
    } else ({ semaine: vueSemaine, aujourdhui: vueAujourdhui, type: vueType, exceptions: vueExceptions })[onglet](zone);
    v.querySelectorAll('[data-hor-onglet]').forEach(b => b.onclick = () => { S.filtres = { ...S.filtres, horOnglet: b.dataset.horOnglet }; rendre(); });
    v.querySelector('#horNouvLigne').onclick = () => ouvrirLigne(null);
    v.querySelector('#horNouvExc').onclick = () => ouvrirException(null);
    v.querySelector('#horParJour').onclick = () => ouvrirSemaine(moiId() || gens()[0]?.id);
    brancherBlocs(v);
  }

  /* ---------- Semaine ---------- */
  function vueSemaine(zone) {
    const f = S.filtres, lundi = f.horSem && /^\d{4}-\d{2}-\d{2}$/.test(f.horSem) ? lundiDe(f.horSem) : lundiDe(aujourdhui());
    const jours = Array.from({ length: 7 }, (_, i) => plusJours(lundi, i)), auj = aujourdhui();
    const masques = new Set(f.horMasques || []), pers = suivies(), vis = pers.filter(p => !masques.has(p.id));
    const fer = jours.map(ferie);
    zone.innerHTML = `<div class="outils hor-nav">
        <button class="btn" data-hor-sem="${plusJours(lundi, -7)}">Semaine précédente</button><button class="btn" data-hor-sem="${lundiDe(auj)}" ${lundi === lundiDe(auj) ? 'disabled' : ''}>Cette semaine</button><button class="btn" data-hor-sem="${plusJours(lundi, 7)}">Semaine suivante</button>
        <span class="hor-periode">Semaine du ${esc(jourLong(lundi))} au ${esc(jourLong(plusJours(lundi, 6)))}</span></div>
      <div class="outils hor-filtres"><span class="aide">Personnes</span>${pers.map(p => `<label class="hor-coche"><input type="checkbox" data-hor-pers="${p.id}" ${masques.has(p.id) ? '' : 'checked'}><span>${esc(p.nom)}</span></label>`).join('')}</div>
      <div class="hor-grille-boite"><div class="hor-grille" role="table" aria-label="Horaires de la semaine">
        <div class="hor-coin" role="columnheader"></div>${jours.map((j, i) => `<div class="hor-jour${j === auj ? ' hor-auj' : ''}" role="columnheader">${esc(JOURS[i])} <span>${esc(j.slice(8).replace(/^0/, ''))}</span>${fer[i] ? `<em>${esc(fer[i])}</em>` : ''}</div>`).join('')}
        ${vis.map(p => `<div class="hor-nom" role="rowheader">${esc(p.nom)}</div>${jours.map(j => {
          const r = blocsDu(p.id, j);
          return `<div class="hor-case${j === auj ? ' hor-auj' : ''}" role="cell">${r.blocs.length ? r.blocs.map(b => htmlBloc(b, p.id)).join('')
            : r.raison ? `${r.exception ? `<button type="button" class="hor-raison hor-exc" data-hor-exc="${r.exception.id}">${esc(numero('horaires_exceptions', r.exception))} · ${esc(r.raison)}</button>` : `<span class="hor-raison">${esc(r.raison)}</span>`}` : '<span class="hor-rien" aria-label="Aucun horaire">—</span>'}</div>`;
        }).join('')}`).join('')}
      </div></div>
      <p class="aide hor-legende">Un bloc sans numéro vient de la semaine type. Un numéro HOR-… signale une exception (elle remplace la semaine type ce jour-là). « Calendrier scolaire » : seulement les jours de classe, avec le jour du cycle et les cours spéciaux.</p>`;
    zone.querySelectorAll('[data-hor-sem]').forEach(b => b.onclick = () => { S.filtres = { ...S.filtres, horSem: b.dataset.horSem }; rendre(); });
    zone.querySelectorAll('[data-hor-pers]').forEach(x => x.onchange = () => {
      const m = new Set(S.filtres.horMasques || []); if (x.checked) m.delete(x.dataset.horPers); else m.add(x.dataset.horPers);
      S.filtres = { ...S.filtres, horMasques: [...m] }; rendre();
    });
  }

  /* ---------- Aujourd’hui ---------- */
  const LIB_ETAT = { en_cours: 'En cours', a_venir: 'À venir', termine: 'Terminé', libre: 'Aucun horaire' };
  function carteAujourdhui(p) {
    const e = etatDe(p.id), m = maintenantMin();
    const detail = e.etat === 'en_cours' ? `jusqu’à ${hm(e.bloc.fin)} · encore ${duree(e.bloc.fin - m)}` : e.etat === 'a_venir' ? `à ${hm(e.bloc.debut)}` : e.etat === 'termine' ? `fini à ${hm(e.bloc.fin)}` : (e.raison || 'Rien à l’horaire aujourd’hui');
    return `<article class="bloc hor-carte"><header><h2>${esc(p.nom)}</h2><span class="pastille hor-etat-${e.etat}">${LIB_ETAT[e.etat]}</span></header>
      <div class="hor-carte-corps">${e.bloc ? htmlBloc(e.bloc, p.id) : ''}<div class="aide">${esc(detail)}</div>
      ${e.r.blocs.length > 1 ? `<div class="aide">Aussi aujourd’hui : ${e.r.blocs.filter(b => b !== e.bloc).map(b => esc(`${b.lieu} ${plage(b.debut, b.fin)}`)).join(' · ')}</div>` : ''}</div></article>`;
  }
  const duree = min => min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ' ' + String(min % 60).padStart(2, '0') : ''}` : `${min} min`;
  function vueAujourdhui(zone) {
    const demain = plusJours(aujourdhui(), 1);
    zone.innerHTML = `<div class="hor-cartes">${suivies().map(carteAujourdhui).join('')}</div>
      <section class="bloc"><header><h2>Demain · ${esc(jourLong(demain))}</h2></header><ul class="lignes">${suivies().map(p => {
        const r = blocsDu(p.id, demain);
        return `<li class="ligne" style="grid-template-columns:minmax(0,1fr)"><div><div class="titre">${esc(p.nom)}</div><div class="meta">${r.blocs.length ? r.blocs.map(b => `<span>${esc(b.lieu)} ${esc(plage(b.debut, b.fin))}${b.cycle ? ` · jour ${b.cycle}` : ''}</span>`).join('') : `<span>${esc(r.raison || 'Aucun horaire')}</span>`}</div></div></li>`;
      }).join('')}</ul></section>`;
  }

  /* ---------- Semaine type ---------- */
  function vueType(zone) {
    zone.innerHTML = suivies().map(p => {
      const lignes = (S.horLignes || []).filter(l => l.personne_id === p.id).sort((a, b) => Math.min(...a.jours) - Math.min(...b.jours) || enMin(a.debut) - enMin(b.debut));
      const ecole = lignes.some(l => l.selon_calendrier_scolaire);
      const cours = ecole ? `<div class="hor-cycle-tableau"><div class="hor-cycle-tete"><b>Cours selon le jour du cycle</b><button class="btn discret" data-hor-cours="${p.id}">Modifier les cours</button></div>
        <div class="hor-cycle-grille">${Array.from({ length: 10 }, (_, i) => `<div><span class="aide">Jour ${i + 1}</span>${coursDe(p.id, i + 1).map(x => `<span class="hor-cours" style="--hor-c:${esc(couleurCours(p.id))}">${esc(x.cours)} · ${esc(hm(enMin(x.debut)))}</span>`).join('') || '<span class="aide">—</span>'}</div>`).join('')}</div></div>` : '';
      return `<section class="bloc"><header><h2>${esc(p.nom)} <span class="nb">${lignes.length}</span></h2><div class="boutons"><button class="btn" data-hor-jours="${p.id}">Par journée</button><button class="btn discret" data-hor-ajout="${p.id}">＋ Ligne</button></div></header>
        <ul class="lignes">${lignes.map(l => `<li class="ligne hor-ligne-type" data-hor-ligne="${l.id}" role="button" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto">
          <div><div class="titre">${esc(libJours(l.jours))} · ${esc(plage(enMin(l.debut), enMin(l.fin)))} · ${esc(l.lieu)}</div>
          <div class="meta">${l.domaine_id ? `<span><i class="hor-puce" style="background:${esc(couleurDom(l.domaine_id))}"></i>${esc(domaine(l.domaine_id)?.nom || '')}</span>` : ''}
            ${l.compte_travail && p.id === moiId() ? '<span>Compte pour ma journée de travail</span>' : ''}${l.selon_calendrier_scolaire ? '<span>Jours de classe seulement</span>' : ''}
            ${l.valide_du || l.valide_au ? `<span>En vigueur ${l.valide_du ? 'du ' + esc(dateCourte(l.valide_du)) : ''} ${l.valide_au ? 'au ' + esc(dateCourte(l.valide_au)) : ''}</span>` : ''}
            ${l.selon_calendrier_scolaire ? '' : `<span>${bloqueLieu(l.lieu) ? 'Bloque les trajets' : 'Ne bloque pas les trajets'}</span>`}${l.note ? `<span>${esc(l.note)}</span>` : ''}</div></div>
          <div class="droite">Modifier</div></li>`).join('') || '<li class="vide">Aucune ligne : seulement des exceptions.</li>'}</ul>${cours}</section>`;
    }).join('');
    zone.querySelectorAll('[data-hor-ajout]').forEach(b => b.onclick = () => ouvrirLigne({ personne_id: b.dataset.horAjout }));
    zone.querySelectorAll('[data-hor-jours]').forEach(b => b.onclick = () => ouvrirSemaine(b.dataset.horJours));
    zone.querySelectorAll('[data-hor-cours]').forEach(b => b.onclick = () => ouvrirCours(b.dataset.horCours));
    zone.querySelectorAll('li[data-hor-ligne]').forEach(el => el.onkeydown = e => { if (e.key === 'Enter') el.click(); });
  }

  /* ---------- Exceptions ---------- */
  // Automatiques (sans saisie) sur 90 jours : fériés (tout le monde) et jours sans classe pour les personnes qui ont une
  // ligne d’école, regroupés en périodes de jours de semaine consécutifs de même libellé.
  function automatiques(jours = 90) {
    const auj = aujourdhui(), res = [];
    for (let i = 0; i <= jours; i++) {
      const j = plusJours(auj, i), f = ferie(j);
      if (f) res.push({ du: j, au: j, qui: 'Tout le monde', lib: `${f} (férié) : la semaine type ne s’applique pas` });
    }
    const eleves = [...new Set((S.horLignes || []).filter(l => l.selon_calendrier_scolaire).map(l => l.personne_id))];
    if (eleves.length && ecoleActive()) {
      let cur = null;
      for (let i = 0; i <= jours; i++) {
        const j = plusJours(auj, i); if (jourIso(j) >= 6) continue;
        const cs = calJour(j), lib = cs && !cs.jour_cycle && !ferie(j) ? libScolaire(cs) : null;
        if (lib && cur && cur.lib === lib) { cur.au = j; continue; }
        if (cur) { res.push(cur); cur = null; }
        if (lib) cur = { du: j, au: j, qui: eleves.map(nomDe).join(', '), lib };
      }
      if (cur) res.push(cur);
    }
    return res.sort((a, b) => a.du.localeCompare(b.du));
  }
  function vueExceptions(zone) {
    const auj = aujourdhui(), toutes = [...(S.horExceptions || [])].sort((a, b) => a.du.localeCompare(b.du));
    const aVenir = toutes.filter(e => e.au >= auj), passees = toutes.filter(e => e.au < auj).reverse();
    const ligneExc = e => `<li class="ligne" data-hor-exc="${e.id}" role="button" tabindex="0" style="grid-template-columns:auto minmax(0,1fr) auto">
      <span class="reg-num">${esc(numero('horaires_exceptions', e))}</span>
      <div><div class="titre">${esc(libPeriode(e.du, e.au))} · ${esc((e.personne_ids || []).map(nomDe).join(', '))}</div>
      <div class="meta"><span>${esc(TYPES[e.type])}${e.lieu ? ` : ${esc(e.lieu)}` : ''}${e.debut && e.fin ? ` ${esc(plage(enMin(e.debut), enMin(e.fin)))}` : ''}</span>${e.note ? `<span>${esc(e.note)}</span>` : ''}</div></div>
      <span class="pastille">Manuelle</span></li>`;
    const auto = automatiques();
    zone.innerHTML = `<section class="bloc"><header><h2>Exceptions à venir <span class="nb">${aVenir.length}</span></h2></header><ul class="lignes">${aVenir.map(ligneExc).join('') || '<li class="vide">Aucune exception manuelle à venir.</li>'}</ul></section>
      <section class="bloc"><header><h2>Automatiques · 90 prochains jours <span class="nb">${auto.length}</span></h2></header><ul class="lignes">${auto.map(a => `<li class="ligne" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="titre">${esc(libPeriode(a.du, a.au))} · ${esc(a.qui)}</div><div class="meta"><span>${esc(a.lib)}</span></div></div><span class="pastille hor-auto">Auto</span></li>`).join('') || '<li class="vide">Rien d’automatique dans les 90 prochains jours.</li>'}</ul>
        <div class="vide">« Auto » : tiré des jours fériés du Québec ou du calendrier scolaire, sans saisie. Une exception manuelle a priorité (ex. tu travailles un jour férié : Horaire modifié ce jour-là).</div></section>
      ${passees.length ? `<details class="bloc plus-tard"><summary>Exceptions passées <span class="nb">${passees.length}</span></summary><ul class="lignes">${passees.map(ligneExc).join('')}</ul></details>` : ''}`;
    zone.querySelectorAll('li[data-hor-exc]').forEach(el => el.onkeydown = e => { if (e.key === 'Enter') el.click(); });
  }

  /* =====================================================================
     FICHES
     ===================================================================== */
  const optPersonnes = (choisi, multiple = false) => gens().map(p => multiple
    ? `<label class="hor-coche"><input type="checkbox" name="personne_ids" value="${p.id}" ${(choisi || []).includes(p.id) ? 'checked' : ''}><span>${esc(p.nom)}${p.est_titulaire ? ' (ma fiche)' : ''}</span></label>`
    : `<option value="${p.id}" ${p.id === choisi ? 'selected' : ''}>${esc(p.nom)}${p.est_titulaire ? ' (ma fiche)' : ''}</option>`).join('');
  const optLieux = choisi => [...lieux().map(x => x.nom), ...(choisi && !lieux().some(x => x.nom === choisi) ? [choisi] : [])]
    .map(n => `<option ${n === choisi ? 'selected' : ''}>${esc(n)}</option>`).join('') + '<option value="__nouveau">＋ Nouveau lieu…</option>';
  function brancherNouveauLieu(d) {
    d.querySelectorAll('select[name=lieu]').forEach(s => { let avant = s.value; s.onchange = async () => {
      if (s.value !== '__nouveau') { avant = s.value; return; }
      const nom = (prompt('Nom du nouveau lieu (ex. Chantier, Chez le client) :') || '').trim();
      if (!nom) { s.value = avant; return; }
      if (!lieux().some(x => x.nom === nom)) await sauverReglage('horaires_lieux', [...lieux(), { nom, bloque: true }]);
      s.insertAdjacentHTML('afterbegin', `<option>${esc(nom)}</option>`); s.value = nom; avant = nom;
      toast(`Lieu « ${nom} » ajouté (bloque les trajets; modifiable dans Réglages › Horaires)`);
    }; });
  }

  function ouvrirLigne(l) {
    if (!actif()) return toast('Migration 20261209_horaires.sql à exécuter d’abord.');
    const x = l || {}, nouveau = !x.id, moi = moiId();
    const jours = x.jours || (nouveau ? [1, 2, 3, 4, 5] : []);
    const pid = x.personne_id || moi || gens()[0]?.id;
    const domTravail = (reglage('domaines_travail', []) || [])[0] || null;
    const d = dialogue(`<form class="fiche-horaire">
      <div class="tete-d"><h2>${nouveau ? 'Nouvelle ligne d’horaire' : 'Ligne d’horaire'} <span class="aide">Semaine type</span></h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Personne</span><select name="personne_id" required>${optPersonnes(pid)}</select><span class="aide">Toute personne des Parties prenantes.</span></label>
        <fieldset class="champ large hor-jours"><legend>Jours</legend>${JOURS.map((j, i) => `<label><input type="checkbox" name="jours" value="${i + 1}" ${jours.includes(i + 1) ? 'checked' : ''}><span>${j}</span></label>`).join('')}
          <span class="aide">Une ligne peut couvrir plusieurs jours. Des journées différentes (ex. jeudi et vendredi en télétravail) : plus simple avec « Par journée ».</span></fieldset>
        <label class="champ"><span>Domaine</span><select name="domaine_id"><option value="">—</option>${S.domaines.map(dm => `<option value="${dm.id}" ${dm.id === (x.domaine_id ?? (nouveau ? domTravail : null)) ? 'selected' : ''}>${esc(dm.nom)}</option>`).join('')}</select></label>
        <label class="champ"><span>Lieu</span><select name="lieu" required>${optLieux(x.lieu || lieux()[0]?.nom)}</select></label>
        <label class="champ"><span>De</span><input type="time" name="debut" required value="${esc(x.debut ? hm(enMin(x.debut)) : '08:00')}"></label>
        <label class="champ"><span>À</span><input type="time" name="fin" required value="${esc(x.fin ? hm(enMin(x.fin)) : '16:00')}"></label>
        <label class="champ"><span>En vigueur du <i class="aide">(facultatif)</i></span><input type="date" name="valide_du" value="${esc(x.valide_du || '')}"></label>
        <label class="champ"><span>Jusqu’au <i class="aide">(facultatif)</i></span><input type="date" name="valide_au" value="${esc(x.valide_au || '')}"></label>
        <p class="aide champ large">Sans dates, la ligne vaut toujours. Avec des dates : horaire d’été, session, période de transition.</p>
        <label class="champ case large" data-hor-travail><input type="checkbox" name="compte_travail" ${x.compte_travail ?? (pid === moi) ? 'checked' : ''}><span>Compte pour ma journée de travail : barre de charge, plages libres, mode hors travail et « Fermer ma journée » <i class="aide">(ma fiche seulement)</i></span></label>
        <label class="champ case large"><input type="checkbox" name="selon_calendrier_scolaire" ${x.selon_calendrier_scolaire ? 'checked' : ''}><span>Seulement les jours de classe (calendrier scolaire) : rien les journées pédagogiques, congés et fériés; jour du cycle et cours affichés${ecoleActive() ? '' : ' <i class="aide">— calendrier scolaire pas encore chargé</i>'}</span></label>
        <p class="aide champ large" data-hor-bloque></p>
        <label class="champ large"><span>Note</span><input name="note" value="${esc(x.note || '')}" maxlength="200"></label>
      </div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn gauche" data-hor-retirer style="color:var(--rouge)">Retirer la ligne</button>'}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer la ligne</button></div>
    </form>`, async fd => {
      const ligne = { personne_id: fd.get('personne_id'), jours: fd.getAll('jours').map(Number), domaine_id: fd.get('domaine_id') || null, lieu: fd.get('lieu'),
        debut: fd.get('debut'), fin: fd.get('fin'), valide_du: fd.get('valide_du') || null, valide_au: fd.get('valide_au') || null,
        compte_travail: fd.get('personne_id') === moi && !!fd.get('compte_travail'), selon_calendrier_scolaire: !!fd.get('selon_calendrier_scolaire'), note: (fd.get('note') || '').trim() || null };
      if (!ligne.jours.length) { toast('Coche au moins un jour.'); return false; }
      if (!ligne.lieu || ligne.lieu === '__nouveau') { toast('Choisis un lieu.'); return false; }
      if (enMin(ligne.fin) <= enMin(ligne.debut)) { toast('L’heure de fin doit suivre l’heure de début (un horaire de nuit : deux lignes).'); return false; }
      if (ligne.valide_du && ligne.valide_au && ligne.valide_au < ligne.valide_du) { toast('La fin de validité précède le début.'); return false; }
      const r = nouveau ? await sb.from('horaires_lignes').insert(ligne).select('*').single() : await sb.from('horaires_lignes').update(ligne).eq('id', x.id).select('*').single();
      if (r.error) { toast('Échec : ' + r.error.message); return false; }
      if (nouveau) S.horLignes.push(r.data); else Object.assign(parId(S.horLignes, x.id), r.data);
      toast(nouveau ? 'Ligne ajoutée à la semaine type' : 'Ligne enregistrée'); rendre();
    });
    const majInfo = () => {
      const p = d.querySelector('[name=personne_id]').value, lieu = d.querySelector('[name=lieu]').value;
      d.querySelector('[data-hor-travail]').hidden = p !== moi;
      d.querySelector('[data-hor-bloque]').textContent = lieu && lieu !== '__nouveau' ? (bloqueLieu(lieu) ? `« ${lieu} » bloque les trajets : un trajet confié à cette personne pendant ces heures (±30 min) est un conflit.` : `« ${lieu} » ne bloque pas les trajets.`) + ' Réglable par lieu dans Réglages › Horaires.' : '';
    };
    d.querySelector('[name=personne_id]').addEventListener('change', majInfo); d.querySelector('[name=lieu]').addEventListener('change', majInfo); majInfo();
    brancherNouveauLieu(d);
    const ret = d.querySelector('[data-hor-retirer]');
    if (ret) ret.onclick = async () => {
      if (ret.dataset.ok !== '1') { ret.dataset.ok = '1'; ret.textContent = 'Confirmer : retirer la ligne'; return; }
      const { error } = await sb.from('horaires_lignes').delete().eq('id', x.id);
      if (error) return toast('Échec : ' + error.message);
      S.horLignes = S.horLignes.filter(y => y.id !== x.id); d.close(); toast('Ligne retirée'); rendre();
    };
  }

  function ouvrirException(e) {
    if (!actif()) return toast('Migration 20261209_horaires.sql à exécuter d’abord.');
    const x = e || {}, nouveau = !x.id, type = x.type || 'vacances';
    const choisis = x.personne_ids || [moiId()].filter(Boolean);
    const d = dialogue(`<form class="fiche-horaire">
      <div class="tete-d"><h2>${nouveau ? 'Nouvelle exception' : `<span class="tk">${esc(numero('horaires_exceptions', x))}</span>Exception`}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <fieldset class="champ large hor-personnes"><legend>Personne(s)</legend>${optPersonnes(choisis, true)}</fieldset>
        <label class="champ"><span>Du</span><input type="date" name="du" required value="${esc(x.du || aujourdhui())}"></label>
        <label class="champ"><span>Au</span><input type="date" name="au" required value="${esc(x.au || x.du || aujourdhui())}"></label>
        <fieldset class="champ large hor-types"><legend>Type</legend>${Object.entries(TYPES).map(([k, l]) => `<label><input type="radio" name="type" value="${k}" ${k === type ? 'checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>
        <div class="champ large hor-modif" data-hor-modif>
          <div class="hor-modif-grille">
            <label class="champ"><span>Lieu ce jour-là</span><select name="lieu"><option value="">Celui de la semaine type</option>${optLieux(x.lieu || '')}</select></label>
            <label class="champ"><span>De</span><input type="time" name="debut" value="${esc(x.debut ? hm(enMin(x.debut)) : '')}"></label>
            <label class="champ"><span>À</span><input type="time" name="fin" value="${esc(x.fin ? hm(enMin(x.fin)) : '')}"></label>
          </div>
          <span class="aide">Vide : repris de la semaine type. Remplace le bloc de travail du jour (sinon le premier bloc).</span>
        </div>
        <p class="aide champ large" data-hor-sans>Vacances, congé et maladie : la personne n’a pas d’horaire ces jours-là (et n’est en conflit avec aucun trajet).</p>
        <label class="champ large"><span>Note</span><input name="note" value="${esc(x.note || '')}" maxlength="200"></label>
      </div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn gauche" data-hor-suppr style="color:var(--rouge)">Supprimer l’exception</button>'}${nouveau ? '' : boutonPdf('horaires_exceptions', x.id)}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer l’exception</button></div>
    </form>`, async fd => {
      const t = fd.get('type'), modif = !SANS_HORAIRE.includes(t);
      const lieu = fd.get('lieu');
      const ligne = { personne_ids: fd.getAll('personne_ids'), du: fd.get('du'), au: fd.get('au'), type: t,
        lieu: modif && lieu && lieu !== '__nouveau' ? lieu : null, debut: modif ? fd.get('debut') || null : null, fin: modif ? fd.get('fin') || null : null,
        note: (fd.get('note') || '').trim() || null };
      if (!ligne.personne_ids.length) { toast('Coche au moins une personne.'); return false; }
      if (ligne.au < ligne.du) { toast('La date de fin précède la date de début.'); return false; }
      if (ligne.debut && ligne.fin && enMin(ligne.fin) <= enMin(ligne.debut)) { toast('L’heure de fin doit suivre l’heure de début.'); return false; }
      if (t === 'lieu' && !ligne.lieu) { toast('Lieu modifié : choisis le lieu de ce jour-là.'); return false; }
      if (t === 'horaire' && !ligne.debut && !ligne.fin) { toast('Horaire modifié : indique au moins une heure.'); return false; }
      const r = nouveau ? await sb.from('horaires_exceptions').insert(ligne).select('*').single() : await sb.from('horaires_exceptions').update(ligne).eq('id', x.id).select('*').single();
      if (r.error) { toast('Échec : ' + r.error.message); return false; }
      if (nouveau) S.horExceptions.push(r.data); else Object.assign(parId(S.horExceptions, x.id), r.data);
      toast(`${r.data.numero} enregistrée`); rendre();
    });
    const maj = () => { const t = d.querySelector('[name=type]:checked')?.value, modif = !SANS_HORAIRE.includes(t); d.querySelector('[data-hor-modif]').hidden = !modif; d.querySelector('[data-hor-sans]').hidden = modif; };
    d.querySelectorAll('[name=type]').forEach(r => r.onchange = maj); maj();
    const du = d.querySelector('[name=du]'), au = d.querySelector('[name=au]');
    du.addEventListener('change', () => { if (!au.value || au.value < du.value) au.value = du.value; });
    brancherNouveauLieu(d);
    const s = d.querySelector('[data-hor-suppr]');
    if (s) s.onclick = async () => {
      if (s.dataset.ok !== '1') { s.dataset.ok = '1'; s.textContent = `Confirmer : supprimer ${x.numero}`; return; }
      const { error } = await sb.from('horaires_exceptions').delete().eq('id', x.id);
      if (error) return toast('Échec : ' + error.message);
      S.horExceptions = S.horExceptions.filter(y => y.id !== x.id); d.close(); toast(`${x.numero} supprimée (son numéro n’est pas réutilisé)`); rendre();
    };
  }

  // Semaine type d’une personne, jour par jour : une rangée par jour (présent ou non, heures, lieu, domaine).
  // À l’enregistrement, les jours identiques sont regroupés en lignes (ex. Lun–Mer Au bureau, Jeu–Ven Télétravail).
  // Ne touche pas aux lignes « jours de classe seulement », aux lignes datées (validité) ni aux jours en plusieurs blocs
  // (deux lignes le même jour) : ces jours-là restent verrouillés ici et se modifient ligne par ligne.
  function ouvrirSemaine(pid) {
    if (!actif()) return toast('Migration 20261209_horaires.sql à exécuter d’abord.');
    if (!pid) return toast('Aucune fiche personne : crée-la dans Parties prenantes.');
    const moi = moiId(), simples = (S.horLignes || []).filter(l => l.personne_id === pid && !l.selon_calendrier_scolaire && !l.valide_du && !l.valide_au);
    const parJour = j => simples.filter(l => l.jours.includes(j));
    const verrou = new Set([1, 2, 3, 4, 5, 6, 7].filter(j => parJour(j).length > 1));
    const gardees = simples.filter(l => l.jours.some(j => verrou.has(j))), modifiables = simples.filter(l => !gardees.includes(l));
    const autres = (S.horLignes || []).filter(l => l.personne_id === pid && !simples.includes(l));
    const domTravail = (reglage('domaines_travail', []) || [])[0] || '';
    const rangee = j => {
      const l = modifiables.find(x => x.jours.includes(j)), present = !!l;
      if (verrou.has(j)) return `<tr class="hor-verrou"><th scope="row">${JOURS_LONGS[j - 1]}</th><td colspan="5" class="aide">Plusieurs blocs ce jour-là : ${parJour(j).map(x => esc(`${x.lieu} ${plage(enMin(x.debut), enMin(x.fin))}`)).join(' · ')} (à modifier ligne par ligne)</td></tr>`;
      return `<tr data-jour="${j}"><th scope="row">${JOURS_LONGS[j - 1]}</th>
        <td><input type="checkbox" data-c="present" ${present ? 'checked' : ''} aria-label="Horaire le ${JOURS_LONGS[j - 1]}"></td>
        <td><input type="time" data-c="debut" value="${esc(l ? hm(enMin(l.debut)) : '08:00')}" aria-label="Début le ${JOURS_LONGS[j - 1]}"></td>
        <td><input type="time" data-c="fin" value="${esc(l ? hm(enMin(l.fin)) : '16:00')}" aria-label="Fin le ${JOURS_LONGS[j - 1]}"></td>
        <td><select name="lieu" data-c="lieu" aria-label="Lieu le ${JOURS_LONGS[j - 1]}">${optLieux(l?.lieu || lieux()[0]?.nom)}</select></td>
        <td><select data-c="domaine" aria-label="Domaine le ${JOURS_LONGS[j - 1]}"><option value="">—</option>${S.domaines.map(dm => `<option value="${dm.id}" ${dm.id === (l ? l.domaine_id : domTravail) ? 'selected' : ''}>${esc(dm.nom)}</option>`).join('')}</select></td></tr>`;
    };
    const d = dialogue(`<form class="fiche-horaire fiche-semaine">
      <div class="tete-d"><h2>Semaine type par journée</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Personne</span><select name="personne_id">${optPersonnes(pid)}</select></label>
        <div class="champ large hor-semaine-boite"><table class="hor-semaine"><thead><tr><th scope="col">Jour</th><th scope="col">Horaire</th><th scope="col">De</th><th scope="col">À</th><th scope="col">Lieu</th><th scope="col">Domaine</th></tr></thead>
          <tbody>${[1, 2, 3, 4, 5, 6, 7].map(rangee).join('')}</tbody></table></div>
        <div class="champ large"><button type="button" class="btn discret" data-copier>Copier les heures du premier jour coché sur les autres jours cochés</button></div>
        ${pid === moi ? `<label class="champ case large"><input type="checkbox" name="compte_travail" ${modifiables.length ? (modifiables.some(l => l.compte_travail) ? 'checked' : '') : 'checked'}><span>Ces journées comptent pour ma journée de travail : barre de charge, plages libres, mode hors travail et « Fermer ma journée »</span></label>` : ''}
        <p class="aide champ large">Une case décochée : pas d’horaire ce jour-là (ex. la fin de semaine). Pour un seul jour différent (un mardi en télétravail exceptionnel), utilise plutôt une exception.${autres.length ? ` Pas touché ici : ${autres.length} ligne${autres.length > 1 ? 's' : ''} d’école ou datée${autres.length > 1 ? 's' : ''}.` : ''}</p>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer la semaine</button></div>
    </form>`, async fd => {
      const rangs = [...d.querySelectorAll('tr[data-jour]')].map(tr => { const v = k => tr.querySelector(`[data-c=${k}]`); return { j: +tr.dataset.jour, present: v('present').checked, debut: v('debut').value, fin: v('fin').value, lieu: v('lieu').value, domaine_id: v('domaine').value || null }; })
        .filter(r => r.present);
      for (const r of rangs) {
        if (!r.debut || !r.fin || enMin(r.fin) <= enMin(r.debut)) { toast(`${JOURS_LONGS[r.j - 1]} : l’heure de fin doit suivre l’heure de début.`); return false; }
        if (!r.lieu || r.lieu === '__nouveau') { toast(`${JOURS_LONGS[r.j - 1]} : choisis un lieu.`); return false; }
      }
      const compte = pid === moi && !!fd.get('compte_travail');
      // Regroupement : mêmes heures, même lieu, même domaine → une seule ligne pour tous ces jours.
      const groupes = new Map();
      for (const r of rangs) { const k = [r.debut, r.fin, r.lieu, r.domaine_id].join('|'); if (!groupes.has(k)) groupes.set(k, { ...r, jours: [] }); groupes.get(k).jours.push(r.j); }
      const nouvelles = [...groupes.values()].map(g => ({ personne_id: pid, jours: g.jours, debut: g.debut, fin: g.fin, lieu: g.lieu, domaine_id: g.domaine_id, compte_travail: compte, selon_calendrier_scolaire: false }));
      if (modifiables.length) { const del = await sb.from('horaires_lignes').delete().in('id', modifiables.map(l => l.id)); if (del.error) { toast('Échec : ' + del.error.message); return false; } }
      const ins = nouvelles.length ? await sb.from('horaires_lignes').insert(nouvelles).select('*') : { data: [] };
      S.horLignes = (S.horLignes || []).filter(l => !modifiables.includes(l));
      if (ins.error) { toast('Échec : ' + ins.error.message + ' (l’ancienne semaine a été retirée : enregistre de nouveau)'); rendre(); return false; }
      S.horLignes.push(...ins.data);
      toast(nouvelles.length ? `Semaine type enregistrée (${nouvelles.map(g => libJours(g.jours) + ' ' + g.lieu).join(' · ')})` : 'Semaine type vidée'); rendre();
    });
    d.querySelector('[name=personne_id]').onchange = e => { d.close(); ouvrirSemaine(e.target.value); };
    brancherNouveauLieu(d);
    const majLigne = tr => tr.querySelectorAll('[data-c]:not([data-c=present])').forEach(x => { x.disabled = !tr.querySelector('[data-c=present]').checked; });
    d.querySelectorAll('tr[data-jour]').forEach(tr => { majLigne(tr); tr.querySelector('[data-c=present]').onchange = () => majLigne(tr); });
    d.querySelector('[data-copier]').onclick = () => {
      const tr = [...d.querySelectorAll('tr[data-jour]')].filter(x => x.querySelector('[data-c=present]').checked);
      if (tr.length < 2) return toast('Coche au moins deux jours.');
      const src = k => tr[0].querySelector(`[data-c=${k}]`).value;
      tr.slice(1).forEach(x => ['debut', 'fin'].forEach(k => { x.querySelector(`[data-c=${k}]`).value = src(k); }));
      toast('Heures copiées (le lieu de chaque jour est gardé)');
    };
  }

  // Cours selon le jour du cycle d’une personne : une rangée par cours (jour, heure, nom), plus la couleur pâle de ses cours.
  function ouvrirCours(pid) {
    const liste = (S.horCours || []).filter(x => x.personne_id === pid).sort((a, b) => a.jour_cycle - b.jour_cycle || enMin(a.debut) - enMin(b.debut));
    const rangee = (x = {}) => `<li class="hor-rangee-cours"><select aria-label="Jour du cycle">${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${x.jour_cycle === i + 1 ? 'selected' : ''}>Jour ${i + 1}</option>`).join('')}</select>
      <input type="time" aria-label="Heure de début" value="${esc(x.debut ? hm(enMin(x.debut)) : '')}"><input aria-label="Cours" placeholder="Ex. Éduc. physique" maxlength="40" value="${esc(x.cours || '')}">
      <button type="button" class="btn discret" data-retirer aria-label="Retirer ce cours">✕</button></li>`;
    const coul = couleurCours(pid);
    const d = dialogue(`<form class="fiche-horaire">
      <div class="tete-d"><h2>Cours de ${esc(nomDe(pid))} <span class="aide">selon le jour du cycle</span></h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <ul class="champ large hor-liste-cours">${liste.map(rangee).join('')}</ul>
        <div class="champ large"><button type="button" class="btn" data-ajout>＋ Cours</button></div>
        <fieldset class="champ large hor-couleurs"><legend>Couleur de ses cours</legend>${COULEURS_COURS.map(k => `<label><input type="radio" name="couleur" value="${k}" ${k === coul ? 'checked' : ''}><i style="background:${k}" aria-hidden="true"></i><span class="sr">${k}</span></label>`).join('')}</fieldset>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer les cours</button></div>
    </form>`, async fd => {
      const rangs = [...d.querySelectorAll('.hor-rangee-cours')].map(li => { const [s, h, n] = li.querySelectorAll('select, input'); return { personne_id: pid, jour_cycle: +s.value, debut: h.value, cours: n.value.trim() }; })
        .filter(x => x.cours || x.debut);
      if (rangs.some(x => !x.cours || !x.debut)) { toast('Chaque cours demande une heure et un nom.'); return false; }
      const vus = new Set(); for (const x of rangs) { const k = x.jour_cycle + '|' + x.debut; if (vus.has(k)) { toast(`Deux cours le jour ${x.jour_cycle} à ${x.debut}.`); return false; } vus.add(k); }
      const del = await sb.from('horaires_cours').delete().eq('personne_id', pid);
      if (del.error) { toast('Échec : ' + del.error.message); return false; }
      const ins = rangs.length ? await sb.from('horaires_cours').insert(rangs).select('*') : { data: [] };
      if (ins.error) { toast('Échec : ' + ins.error.message + ' (les anciens cours ont été retirés : enregistre de nouveau)'); S.horCours = (S.horCours || []).filter(x => x.personne_id !== pid); return false; }
      S.horCours = [...(S.horCours || []).filter(x => x.personne_id !== pid), ...ins.data];
      const k = fd.get('couleur'); if (k && k !== coul) await sauverReglage('horaires_couleurs', { ...(reglage('horaires_couleurs', {}) || {}), [pid]: k });
      toast('Cours enregistrés'); rendre();
    });
    const ul = d.querySelector('.hor-liste-cours');
    const brancher = () => ul.querySelectorAll('[data-retirer]').forEach(b => b.onclick = () => b.closest('li').remove());
    d.querySelector('[data-ajout]').onclick = () => { ul.insertAdjacentHTML('beforeend', rangee()); brancher(); ul.lastElementChild.querySelector('input[type=time]').focus(); };
    brancher();
  }

  /* =====================================================================
     ACCUEIL : « Qui est où »
     ===================================================================== */
  function encartAccueil() {
    if (!actif()) return '';
    const pers = suivies(); if (!pers.length) return '';
    return `<section class="bloc hor-accueil"><header><h2>Qui est où <span class="nb">${pers.length}</span></h2><button class="btn discret" data-aller="horaires">Horaires</button></header>
      <ul class="lignes">${pers.map(p => {
        const e = etatDe(p.id), b = e.bloc;
        const quoi = e.etat === 'libre' ? esc(e.raison || 'Aucun horaire aujourd’hui')
          : `${esc(b.lieu)} <span class="aide">${e.etat === 'en_cours' ? `jusqu’à ${hm(b.fin)}` : e.etat === 'a_venir' ? `à ${hm(b.debut)}` : `fini à ${hm(b.fin)}`}</span>`;
        const cours = e.etat !== 'libre' && b.cours?.length ? b.cours.filter(x => enMin(x.debut) >= maintenantMin() - 60).slice(0, 2).map(x => `<span class="hor-cours" style="--hor-c:${esc(couleurCours(p.id))}">${esc(x.cours)} ${esc(hm(enMin(x.debut)))}</span>`).join('') : '';
        return `<li class="ligne hor-qui" style="grid-template-columns:minmax(7em,auto) minmax(0,1fr)"><span class="titre">${esc(p.nom)}</span><span>${quoi}${b?.exception ? ` <span class="pastille hor-tampon">${esc(b.exception.numero)}</span>` : ''}${cours ? ' ' + cours : ''}</span></li>`;
      }).join('')}</ul></section>`;
  }
  function brancherAccueil(v) { v.querySelectorAll('.hor-accueil [data-aller]').forEach(b => b.onclick = () => { S.vue = 'horaires'; S.filtres = {}; rendre(); }); }

  /* =====================================================================
     RÉGLAGES › HORAIRES : lieux et responsables des trajets
     ===================================================================== */
  function complementReglages(v) {
    if (!actif()) return;
    const cols = v.querySelectorAll('.grille > .colonne'), col = cols[0] || v;
    const resp = [...new Set([c.moiTransport?.() || 'Papa', ...(S.trajets || []).map(t => t.responsable).filter(Boolean)])];
    const map = reglage('horaires_responsables', {}) || {};
    col.insertAdjacentHTML('beforeend', `<section class="bloc" id="blocHoraires"><header><h2>Horaires · lieux et trajets</h2></header>
      <div class="reglage">
        <p class="aide">Un lieu qui <b>bloque les trajets</b> : une personne qui y est (±30 min) ne peut pas faire un trajet à ce moment-là (conflit).</p>
        <ul class="hor-lieux">${lieux().map(l => `<li><input value="${esc(l.nom)}" aria-label="Nom du lieu" maxlength="40" data-orig="${esc(l.nom)}"><label class="hor-coche"><input type="checkbox" ${l.bloque ? 'checked' : ''}><span>Bloque les trajets</span></label><button type="button" class="btn discret" data-retirer aria-label="Retirer ce lieu">✕</button></li>`).join('')}</ul>
        <button type="button" class="btn discret" id="horAjoutLieu">＋ Lieu</button>
        <p class="aide">Qui est qui dans Transports : chaque responsable de trajet relié à sa fiche, pour vérifier son horaire.</p>
        <div class="hor-resp">${resp.map(r => { const auto = map[r] ? null : personneDuResponsable(r); return `<label class="champ"><span>${esc(r)}</span><select data-resp="${esc(r)}"><option value="">${auto ? `Automatique : ${esc(nomDe(auto))}` : '— Personne (pas de vérification)'}</option>${gens().map(p => `<option value="${p.id}" ${map[r] === p.id ? 'selected' : ''}>${esc(p.nom)}</option>`).join('')}</select></label>`; }).join('')}</div>
        <div><button type="button" class="btn primaire" id="horSauverRegl">Enregistrer</button></div>
      </div></section>`);
    const b = v.querySelector('#blocHoraires'), ul = b.querySelector('.hor-lieux');
    const brancher = () => ul.querySelectorAll('[data-retirer]').forEach(x => x.onclick = () => x.closest('li').remove());
    b.querySelector('#horAjoutLieu').onclick = () => { ul.insertAdjacentHTML('beforeend', '<li><input value="" aria-label="Nom du lieu" maxlength="40"><label class="hor-coche"><input type="checkbox" checked><span>Bloque les trajets</span></label><button type="button" class="btn discret" data-retirer aria-label="Retirer ce lieu">✕</button></li>'); brancher(); ul.lastElementChild.querySelector('input').focus(); };
    brancher();
    b.querySelector('#horSauverRegl').onclick = async () => {
      const rangs = [...ul.querySelectorAll('li')].map(li => { const [n, k] = li.querySelectorAll('input'); return { nom: n.value.trim(), bloque: k.checked, orig: n.dataset.orig || null }; }).filter(x => x.nom);
      if (!rangs.length) return toast('Garde au moins un lieu.');
      if (new Set(rangs.map(x => x.nom)).size !== rangs.length) return toast('Deux lieux portent le même nom.');
      // Renommer un lieu renomme aussi les lignes et exceptions qui l’utilisent (pas de lieu orphelin).
      for (const x of rangs.filter(x => x.orig && x.orig !== x.nom)) {
        const a = await sb.from('horaires_lignes').update({ lieu: x.nom }).eq('lieu', x.orig), e = await sb.from('horaires_exceptions').update({ lieu: x.nom }).eq('lieu', x.orig);
        if (a.error || e.error) return toast('Échec du renommage : ' + (a.error || e.error).message);
      }
      const nouveaux = Object.fromEntries([...b.querySelectorAll('[data-resp]')].filter(s => s.value).map(s => [s.dataset.resp, s.value]));
      if (await sauverReglage('horaires_lieux', rangs.map(({ nom, bloque }) => ({ nom, bloque }))) && await sauverReglage('horaires_responsables', nouveaux)) { toast('Réglages des horaires enregistrés'); rafraichir(); }
    };
  }

  /* ---------- Recherche globale (Ctrl K) ---------- */
  function sources() {
    if (!actif()) return [];
    return [['Exceptions d’horaire', S.horExceptions, e => [e.numero, TYPES[e.type], e.lieu, e.note, ...(e.personne_ids || []).map(nomDe)],
      e => `${e.numero} · ${TYPES[e.type]} · ${(e.personne_ids || []).map(nomDe).join(', ')}`, e => libPeriode(e.du, e.au), e => ouvrirException(e)]];
  }

  return { actif, vues: { horaires: vueHoraires }, travailDu, blocsDu, etatDe, conflitTrajet, partirPlusTot, personneDuResponsable,
    encartAccueil, brancherAccueil, complementReglages, sources, ouvrirException, ouvrirLigne, ouvrirSemaine, hm };
}
