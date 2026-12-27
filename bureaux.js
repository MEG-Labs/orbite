// ORBITE · Lot 49 : Bureaux (migration supabase/migrations/20261228_bureaux.sql).
//
//   Un étage vu de haut : chaque personne ou IA a son bureau. Tout ce qui s'affiche vient d'ORBITE ou d'un choix explicite.
//   Le jeton suit le STATUT DÉCLARÉ : à sa place (Au travail), sinon dans la salle prévue pour ce statut (bureaux_locaux.statuts).
//   ORBITE propose parfois un statut pour ma fiche (agenda, horaires), mais ne le change jamais tout seul.
//
//   Données   bureaux_etages (tracé fixe), bureaux_locaux, bureaux_meubles, bureaux. Le tracé et les noms des locaux ne sont que
//             dans la base : ce fichier est public et ne contient qu'un moteur d'affichage et le catalogue du mobilier.
//   Brouillon « Aménager l'étage » travaille sur une copie (E) : rien n'est écrit avant « Enregistrer », puis tout part en un
//             seul appel (bureaux_amenager), donc Ctrl+Z défait l'aménagement au complet.
//   Occupants (lot 50, bureaux.suivi = false) : une vraie personne dans un vrai local. Son nom est sur le plan et dans la liste des
//             locaux, sans statut, jeton ni carte : personne ne tiendrait ces statuts à jour.
//   Tâches    « Assigner » = déléguer (actions.delegue_a_id) : la tâche apparaît aussi dans Délégations.
import { tk, avecNumero } from './tickets.js';

const STATUTS = { 'Au travail': 'travail', 'En pause': 'pause', 'En réunion': 'reunion', 'Hors ligne': 'hors', 'En congé': 'conge' };
const PASSAGERS = ['Au travail', 'En pause', 'En réunion']; // à confirmer le lendemain; Hors ligne et En congé durent
const COULEURS = [['Ocre', '#c9971f'], ['Vert sauge', '#5d7a63'], ['Bleu doux', '#5b7fa6'], ['Lavande', '#7a6a9f'], ['Rouge brique', '#a63a2e'], ['Prune', '#7d4453'], ['Ardoise', '#33566e'], ['Gris pierre', '#8a8578']];

/* ================= Catalogue du mobilier ================= */
// d(l, p, c) dessine le meuble centré sur 0,0. l × p : taille de base; ext : largeur et profondeur réglables; c : couleur réglable.
// Classes : b bois · b2 bois clair · s sol · f papier · n noir · t trait seul.
const R = (x, y, l, p, k = 'b', plus = '') => `<rect class="${k}" x="${x}" y="${y}" width="${l}" height="${p}" ${plus}/>`;
const feuilles = (r, n = 6, coul = '#5d7a63') => Array.from({ length: n }, (_, i) => `<ellipse cx="0" cy="${-r * .6}" rx="${r * .27}" ry="${r * .62}" fill="${coul}" class="tr" transform="rotate(${i * 360 / n})"/>`).join('');
const assise = r => `<circle class="s" r="${r}"/><path class="t gros" d="M${-r + 1} ${-r * .45}A${r + 2} ${r + 2} 0 0 1 ${r - 1} ${-r * .45}"/>`;
export const CATALOGUE = {
  bureau: { l: 'Bureau droit', g: 'Bureaux', w: 92, h: 30, z: 1, ext: 1, d: (w, h) => R(-w / 2, -h / 2, w, h) },
  bureau_l: { l: 'Bureau en L', g: 'Bureaux', w: 92, h: 76, z: 1, d: () => R(24, -38, 22, 76, 'b2') + R(-46, 10, 92, 26) },
  comptoir: { l: 'Comptoir', g: 'Bureaux', w: 136, h: 24, z: 1, ext: 1, d: (w, h) => R(-w / 2, -h / 2, w, h, 'b2') },
  table: { l: 'Table', g: 'Bureaux', w: 90, h: 40, z: 1, ext: 1, d: (w, h) => R(-w / 2, -h / 2, w, h, 'b', 'rx="3"') },
  table_ronde: { l: 'Table ronde', g: 'Bureaux', w: 64, h: 64, z: 1, d: () => '<circle class="b" r="32"/><circle class="t pale" r="24"/>' },
  table_reunion: { l: 'Table de réunion', g: 'Bureaux', w: 114, h: 196, z: 1, ext: 1, d: (w, h) => R(-w / 2, -h / 2, w, h, 'b', 'rx="4"') + `<path class="t pale" d="M0 ${-h / 2}V${h / 2}M${-w / 2} ${-h / 6}H${w / 2}M${-w / 2} ${h / 6}H${w / 2}"/>` },
  rangee: { l: 'Table de formation', g: 'Bureaux', w: 106, h: 40, z: 1, d: () => R(-53, 0, 106, 22) + [-39, -13, 13, 39].map(x => `<g transform="translate(${x} -11) rotate(180) scale(.62)">${assise(13)}</g>`).join('') },
  chaise: { l: 'Chaise', g: 'Sièges', w: 30, h: 30, z: 2, d: () => assise(13) },
  fauteuil: { l: 'Fauteuil', g: 'Sièges', w: 26, h: 26, z: 2, d: () => assise(11) },
  sofa: { l: 'Sofa', g: 'Sièges', w: 96, h: 36, z: 2, c: 1, d: (w, h, c) => `<rect x="-48" y="-18" width="96" height="36" rx="7" class="tr" fill="${c || '#7a6a9f'}"/><path class="t" d="M-40 -8H40M0 -8V18"/>` },
  pouf: { l: 'Pouf', g: 'Sièges', w: 32, h: 32, z: 2, c: 1, d: (w, h, c) => `<circle r="16" class="tr" fill="${c || '#a63a2e'}"/><circle class="t pale" r="9"/>` },
  classeurs: { l: 'Classeurs', g: 'Rangement', w: 92, h: 22, z: 1, ext: 1, d: (w, h) => { const n = Math.max(1, Math.round(w / 26)), u = w / n; return Array.from({ length: n }, (_, i) => R(-w / 2 + i * u, -h / 2, u, h, 'b2') + `<path class="t" d="M${-w / 2 + (i + .5) * u - 4} ${h / 2 - 5}h8"/>`).join(''); } },
  armoire: { l: 'Armoire', g: 'Rangement', w: 36, h: 24, z: 1, ext: 1, d: (w, h) => R(-w / 2, -h / 2, w, h, 'b2') + `<path class="t pale" d="M0 ${-h / 2}V${h / 2}"/>` },
  bibliotheque: { l: 'Bibliothèque', g: 'Rangement', w: 84, h: 18, z: 1, d: () => R(-42, -9, 84, 18, 'b2') + ['#a63a2e', '#33566e', '#c9971f', '#5d7a63', '#7d4453', '#5b7fa6', '#8a8578', '#a63a2e', '#5d7a63'].map((c, i) => `<rect x="${-38 + i * 8.6}" y="-5" width="6.6" height="11" fill="${c}"/>`).join('') },
  serveur: { l: 'Serveur', g: 'Rangement', w: 38, h: 28, z: 1, d: () => R(-19, -14, 38, 28, 'n') + '<path stroke="#9fd0a9" stroke-width="2" d="M-12 -6h14M-12 0h14M-12 6h14"/><circle cx="11" cy="-6" r="2" fill="#e8b23a"/>' },
  ordinateur: { l: 'Ordinateur', g: 'Accessoires', w: 26, h: 18, z: 3, d: () => R(-13, -9, 26, 13, 'n', 'rx="1.5"') + R(-10, 5, 20, 5, 'f') },
  papiers: { l: 'Papiers', g: 'Accessoires', w: 18, h: 20, z: 3, d: () => R(-9, -8, 13, 17, 'f', 'transform="rotate(-8)"') + R(-5, -9, 13, 17, 'f') + '<path stroke="#2b231a" stroke-width="1" d="M-2 -5h8M-2 -1h8M-2 3h5"/>' },
  telephone: { l: 'Téléphone', g: 'Accessoires', w: 18, h: 16, z: 3, d: () => R(-8, -5, 16, 13, 'n', 'rx="2"') + '<circle r="3.4" cy="2" fill="none" stroke="#d9c9a3"/><path class="t gros" d="M-8 -7Q0 -12 8 -7"/>' },
  machine: { l: 'Machine à écrire', g: 'Accessoires', w: 34, h: 28, z: 3, d: () => R(-13, -14, 26, 9, 'f') + R(-17, -8, 34, 21, 'n', 'rx="3"') + [0, 1].map(y => [-2, -1, 0, 1, 2].map(x => `<circle cx="${x * 5.5}" cy="${1 + y * 6}" r="1.6" fill="#d9c9a3"/>`).join('')).join('') },
  lampe: { l: 'Lampe', g: 'Accessoires', w: 20, h: 20, z: 3, d: () => '<circle r="26" fill="#f5cf7a" opacity=".22"/><circle class="s" r="9"/><circle r="4" fill="#e8b23a"/>' },
  cafetiere: { l: 'Machine à café', g: 'Accessoires', w: 22, h: 20, z: 3, d: () => R(-11, -10, 22, 20, 'n', 'rx="2"') + '<circle class="f" r="5"/><circle r="2.8" fill="#4a2f1a"/>' },
  micro_ondes: { l: 'Micro-ondes', g: 'Accessoires', w: 28, h: 16, z: 3, d: () => R(-14, -8, 28, 16, 'n') + R(-11, -5, 16, 10, 's') },
  imprimante: { l: 'Imprimante', g: 'Accessoires', w: 34, h: 28, z: 3, d: () => R(-17, -12, 34, 24, 'n', 'rx="2"') + R(-11, -15, 22, 10, 'f') + '<circle cx="11" cy="6" r="2" fill="#9fd0a9"/>' },
  ecran: { l: 'Écran mural', g: 'Accessoires', w: 64, h: 7, z: 3, ext: 1, d: (w, h) => R(-w / 2, -h / 2, w, h, 'n') },
  tableau_blanc: { l: 'Tableau blanc', g: 'Accessoires', w: 70, h: 8, z: 3, ext: 1, d: (w, h) => R(-w / 2, -h / 2, w, h, 'f') },
  corbeille: { l: 'Corbeille', g: 'Accessoires', w: 16, h: 16, z: 3, d: () => '<circle class="s" r="8"/><circle class="t pale" r="4.5"/>' },
  horloge: { l: 'Horloge', g: 'Accessoires', w: 20, h: 20, z: 3, d: () => '<circle class="f" r="10"/><path stroke="#2b231a" stroke-width="1.6" fill="none" d="M0 -6V0L4 3"/>' },
  cadre: { l: 'Cadre', g: 'Accessoires', w: 30, h: 22, z: 3, c: 1, d: (w, h, c) => R(-15, -11, 30, 22, 'b2') + `<rect x="-11" y="-7" width="22" height="14" fill="${c || '#5b7fa6'}"/>` },
  tapis: { l: 'Tapis', g: 'Décor', w: 110, h: 76, z: 0, ext: 1, c: 1, d: (w, h, c) => `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" fill="${c || '#a63a2e'}" fill-opacity=".5" stroke="${c || '#a63a2e'}" stroke-width="2"/><rect x="${-w / 2 + 6}" y="${-h / 2 + 6}" width="${Math.max(0, w - 12)}" height="${Math.max(0, h - 12)}" fill="none" stroke="${c || '#a63a2e'}" stroke-dasharray="7 4"/>` },
  tapis_rond: { l: 'Tapis rond', g: 'Décor', w: 80, h: 80, z: 0, c: 1, d: (w, h, c) => `<circle r="40" fill="${c || '#33566e'}" fill-opacity=".5" stroke="${c || '#33566e'}" stroke-width="2"/><circle r="32" fill="none" stroke="${c || '#33566e'}" stroke-dasharray="7 4"/>` },
  paravent: { l: 'Paravent', g: 'Décor', w: 90, h: 12, z: 1, d: () => '<path class="t gros" d="M-44 5L-22 -5L0 5L22 -5L44 5"/>' },
  coussin: { l: 'Coussin d’animal', g: 'Décor', w: 46, h: 36, z: 0, c: 1, d: (w, h, c) => `<ellipse rx="23" ry="18" class="tr" fill="${c || '#5d7a63'}"/><ellipse class="t pale" rx="15" ry="11"/>` },
  plante: { l: 'Plante', g: 'Plantes', w: 40, h: 40, z: 4, d: () => '<circle class="b" r="10"/>' + feuilles(20) },
  grande_plante: { l: 'Grande plante', g: 'Plantes', w: 64, h: 64, z: 4, d: () => '<circle class="b" r="13"/>' + feuilles(32, 9, '#4d6b53') + feuilles(20, 6) },
  cactus: { l: 'Cactus', g: 'Plantes', w: 22, h: 22, z: 4, d: () => '<circle class="b" r="11"/><circle r="7" fill="#5d7a63" class="tr"/><path stroke="#efe5cc" stroke-width="1" d="M-4 0h8M0 -4v8M-3 -3l6 6M3 -3l-6 6"/>' },
  fleurs: { l: 'Fleurs', g: 'Plantes', w: 30, h: 30, z: 4, c: 1, d: (w, h, c) => '<circle class="b" r="6"/>' + feuilles(14, 5) + [0, 72, 144, 216, 288].map(a => `<circle cy="-9" r="3.6" fill="${c || '#a63a2e'}" transform="rotate(${a + 36})"/>`).join('') },
  jardiniere: { l: 'Jardinière', g: 'Plantes', w: 96, h: 22, z: 4, d: () => R(-48, -9, 96, 18) + [-34, -11, 12, 35].map((x, i) => `<g transform="translate(${x} 0) rotate(${i * 25})">${feuilles(14, 5)}</g>`).join('') },
  evier: { l: 'Évier', g: 'Sanitaires', w: 26, h: 18, z: 3, d: () => R(-13, -9, 26, 18, 's', 'rx="3"') + '<path class="t gros" d="M0 -9V-2"/>' },
  lavabo: { l: 'Lavabo', g: 'Sanitaires', w: 18, h: 18, z: 1, d: () => '<circle class="s" r="8"/><circle class="t" r="1.5"/>' },
  toilette: { l: 'Toilette', g: 'Sanitaires', w: 16, h: 24, z: 1, d: () => R(-8, -13, 16, 6, 's') + '<ellipse class="s" cy="2" rx="8" ry="10"/>' },
};
const GROUPES = ['Plantes', 'Bureaux', 'Sièges', 'Rangement', 'Accessoires', 'Décor', 'Sanitaires'];

export function installerBureaux(c) {
  const { sb, S, esc, toast, parId, dialogue, aujourdhui, cleJour, fmtHeure, jourDate, ouvert } = c;
  const actif = () => Array.isArray(S.bxBureaux) && Array.isArray(S.bxEtages) && Array.isArray(S.bxLocaux) && Array.isArray(S.bxMeubles);
  const MSG_MIGRATION = 'Ce module demande la migration <code>20261228_bureaux.sql</code> (dossier supabase/migrations). Exécute-la dans Supabase › SQL Editor, puis recharge la page.';
  const num = v => +v, hex = v => /^#[0-9a-f]{6}$/i.test(v || '') ? v : '#8a8578';
  const F = { statut: 'Tous', q: '', zone: 0, tableau: null }; // état de l'écran, gardé tant qu'ORBITE est ouvert
  let E = null;      // brouillon de l'aménagement
  let refusee = '';  // suggestion écartée (jusqu'à la prochaine ouverture d'ORBITE)
  let racine = null; // élément de la vue affichée

  /* ================= Lecture ================= */
  const etage = () => (S.bxEtages || []).filter(e => e.actif).sort((a, b) => a.ordre - b.ordre)[0] || null;
  const locaux = () => { const e = etage(); return e ? S.bxLocaux.filter(l => l.actif && l.etage_id === e.id).sort((a, b) => a.ordre - b.ordre) : []; };
  const attribuables = () => locaux().filter(l => l.genre !== 'salle');
  const meubles = () => { const e = etage(); return E ? E.meubles : e ? S.bxMeubles.filter(m => m.actif && m.etage_id === e.id) : []; };
  const personne = b => parId(S.personnes, b.personne_id);
  const moi = b => !!personne(b)?.est_titulaire;
  const suivi = b => b.suivi !== false; // colonne absente (migration 20261229 pas faite) : tout le monde est suivi, comme avant
  const occupantsActifs = () => !S.bxBureaux.length || S.bxBureaux.some(b => 'suivi' in b);
  const MSG_OCCUPANTS = 'Affecter un occupant demande la migration 20261229_bureaux_occupants.sql (Supabase › SQL Editor).';
  // Bureau enregistré ou ajouté dans le brouillon en cours.
  const bureau = id => E?.nouveaux.get(id) || parId(S.bxBureaux, id);
  const bureaux = () => [...S.bxBureaux.filter(b => !E?.nouveaux.has(b.id)), ...(E ? E.nouveaux.values() : [])].filter(b => b.actif && personne(b) && (suivi(b) || localDe(b) || E && (E.nouveaux.has(b.id) || b.local_id))).sort((a, b) => moi(b) - moi(a) || a.ordre - b.ordre || personne(a).nom.localeCompare(personne(b).nom, 'fr'));
  const localDe = b => E ? E.places.get(b.id) || null : b.local_id;
  const siege = l => E?.sieges.get(l.id) || { x: num(l.siege_x), y: num(l.siege_y) };
  // Prénom; avec l'initiale du nom si deux occupants ont le même (« Alex T. »).
  function nomCourt(p) {
    if (p.nature !== 'Personne') return p.nom.trim();
    const m = p.nom.trim().split(/\s+/), jumeau = m.length > 1 && S.bxBureaux.concat(E ? [...E.nouveaux.values()] : []).some(b => { const q = b.actif && b.personne_id !== p.id && personne(b); return q && q.nature === 'Personne' && plat(q.nom.trim().split(/\s+/)[0]) === plat(m[0]); });
    return jumeau ? `${m[0]} ${m[m.length - 1][0].toUpperCase()}.` : m[0];
  }
  const fonctionDe = p => p.fonction || p.relation_role || parId(S.unites || [], p.departement_id)?.nom || '';
  const initiales = p => { const m = p.nom.trim().split(/\s+/); return m.length > 1 ? (m[0][0] + m[m.length - 1][0]).toUpperCase() : m[0].slice(0, 2); };
  const plat = t => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // « 9 h 42 » (24 h, heure de l'Est).
  const heure = d => { const [h, m] = fmtHeure.format(new Date(d)).match(/\d+/g); return `${+h} h ${m}`; };
  function depuis(b) {
    if (!b.statut_depuis) return 'jamais déclaré';
    const j = cleJour(b.statut_depuis), auj = aujourdhui();
    return `depuis ${j === auj ? '' : j === c.plusJours(auj, -1) ? 'hier, ' : 'le ' + jourDate(j) + ', '}${heure(b.statut_depuis)}`;
  }
  const aConfirmer = b => suivi(b) && PASSAGERS.includes(b.statut) && (!b.statut_depuis || cleJour(b.statut_depuis) < aujourdhui());

  /* ---------- Tâches ---------- */
  const estTache = a => a.type !== 'Événement' && a.type !== 'Routine';
  // À moi : ce qui n'est ni délégué ni attendu de quelqu'un. Aux autres : ce que je leur ai délégué.
  const estA = (b, a) => moi(b) ? !a.delegue_a_id && !a.en_attente_de_id || a.delegue_a_id === b.personne_id : a.delegue_a_id === b.personne_id;
  const ouvertes = b => S.actions.filter(a => estTache(a) && ouvert(a) && estA(b, a)).sort((x, y) => (y.statut === 'En cours') - (x.statut === 'En cours') || (x.echeance || '9').localeCompare(y.echeance || '9') || (x.priorite || 9) - (y.priorite || 9));
  const terminees = b => S.actions.filter(a => estTache(a) && a.statut === 'Terminé' && a.realisee_le && estA(b, a)).sort((x, y) => y.realisee_le.localeCompare(x.realisee_le)).slice(0, 5);
  function enCours(b) {
    const ep = b.tache_epinglee_id && parId(S.actions, b.tache_epinglee_id);
    if (ep && ouvert(ep)) return { a: ep, epinglee: true };
    const a = ouvertes(b).find(x => x.statut === 'En cours');
    return a ? { a, epinglee: false } : null;
  }

  /* ---------- Suggestion pour ma fiche ---------- */
  function suggestion(b) {
    if (!moi(b)) return null;
    const m = Date.now();
    const evt = S.actions.find(a => a.type === 'Événement' && !['Annulé', 'Abandonné'].includes(a.statut) && !a.journee_entiere && a.presence_requise !== false
      && a.planifie_debut && a.planifie_fin && new Date(a.planifie_debut) <= m && m < new Date(a.planifie_fin));
    let s = null;
    if (evt) { if (b.statut !== 'En réunion' && b.statut !== 'En congé') s = { statut: 'En réunion', texte: `Ton agenda indique « ${evt.titre} » en ce moment.`, cle: evt.id }; }
    else {
      const h = c.horaires?.(), e = h?.actif?.() && S.horLignes.some(l => l.personne_id === b.personne_id) ? h.etatDe(b.personne_id) : null;
      const exc = e?.r?.exception;
      if (exc && ['vacances', 'conge', 'maladie'].includes(exc.type)) { if (b.statut !== 'En congé') s = { statut: 'En congé', texte: 'Ton horaire indique un congé aujourd’hui.', cle: 'conge' }; }
      else if (e?.etat === 'en_cours' && e.bloc?.travail !== false && (b.statut === 'Hors ligne' || b.statut === 'En congé')) s = { statut: 'Au travail', texte: 'Ta journée de travail est commencée, selon ton horaire.', cle: 'debut' };
      else if (e?.etat === 'termine' && b.statut === 'Au travail') s = { statut: 'Hors ligne', texte: 'Ta journée de travail est finie, selon ton horaire.', cle: 'fin' };
      // Seulement si un rendez-vous de l'agenda s'est terminé depuis la déclaration : une réunion hors agenda ne dérange pas.
      else if (b.statut === 'En réunion' && !aConfirmer(b) && S.actions.some(a => a.type === 'Événement' && a.planifie_fin && !a.journee_entiere && new Date(a.planifie_fin) <= m && new Date(a.planifie_fin) > new Date(b.statut_depuis))) s = { statut: 'Au travail', texte: 'Aucune réunion en cours dans ton agenda.', cle: 'apres' };
    }
    if (!s) return null;
    s.cle = `${aujourdhui()}|${s.cle}|${s.statut}`;
    return s.cle === refusee ? null : s;
  }

  /* ================= Écritures ================= */
  async function ecrire(b, champs, msg) {
    const { error } = await sb.from('bureaux').update(champs).eq('id', b.id);
    if (error) { toast('Échec : ' + messageErreur(error)); return false; }
    toast(msg); await c.rafraichir(); return true;
  }
  const messageErreur = e => /bureaux_local_u/.test(e?.message) ? 'ce local vient d’être pris par quelqu’un d’autre' : /bureaux_lien/.test(e?.message) ? 'le lien doit commencer par http:// ou https://' : e?.message || String(e);
  const declarer = (b, statut) => ecrire(b, { statut, statut_depuis: new Date().toISOString() }, `${nomCourt(personne(b))} : ${statut}`);
  const epingler = (b, id) => ecrire(b, { tache_epinglee_id: id }, id ? 'Tâche épinglée au bureau' : 'Tâche détachée du bureau');

  /* ================= Dessin du plan ================= */
  const chemin = d => esc(String(d || '')), pts = l => (l || []).map(p => `${num(p[0])},${num(p[1])}`).join(' ');
  const placeMeuble = m => `translate(${num(m.x)} ${num(m.y)}) rotate(${num(m.rotation)}) scale(${(m.miroir ? -1 : 1) * num(m.echelle)} ${num(m.echelle)})`;
  function dessinMeuble(m) {
    const k = CATALOGUE[m.type]; if (!k) return '';
    const w = m.largeur ? num(m.largeur) : k.w, h = m.profondeur ? num(m.profondeur) : k.h;
    // Zone de prise d'au moins 26 unités : un cactus reste facile à attraper.
    const pw = Math.max(26, w + 4), ph = Math.max(26, h + 4);
    return `<g data-meuble="${esc(m.id)}" transform="${placeMeuble(m)}"><rect class="prise" x="${-pw / 2}" y="${-ph / 2}" width="${pw}" height="${ph}"/>${k.d(w, h, m.couleur ? hex(m.couleur) : null)}</g>`;
  }
  const tries = l => l.slice().sort((a, b) => (CATALOGUE[a.type]?.z ?? 1) - (CATALOGUE[b.type]?.z ?? 1) || a.ordre - b.ordre);
  function svgEtage(e) {
    const t = e.trace || {}, L = num(e.largeur), H = num(e.hauteur);
    return `<svg class="bx-etage" viewBox="0 0 ${L} ${H}" aria-hidden="true"><defs>
      <pattern id="bx-lames" width="26" height="26" patternUnits="userSpaceOnUse"><path d="M0 0V26"/></pattern>
      <pattern id="bx-hachures" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V16" stroke-width="5"/></pattern>
      <pattern id="bx-carreaux" width="28" height="28" patternUnits="userSpaceOnUse"><path class="plein" d="M0 0H14V14H0ZM14 14H28V28H14Z"/></pattern></defs>
      ${(t.sols || []).map(s => `<polygon class="sol" points="${pts(s.p)}"/>${['lames', 'hachures', 'carreaux'].includes(s.motif) ? `<polygon points="${pts(s.p)}" fill="url(#bx-${s.motif})"/>` : ''}`).join('')}
      <g data-meubles>${tries(meubles()).map(dessinMeuble).join('')}</g>
      <g class="traits">${(t.traits || []).map(d => `<path d="${chemin(d)}"/>`).join('')}</g>
      <g class="murs">${(t.murs || []).map(m => `<path d="${chemin(m.d)}" stroke-width="${num(m.e) || 6}"/>`).join('')}</g>
      <g class="fenetres">${(t.fenetres || []).map(d => `<path d="${chemin(d)}"/>`).join('')}</g>
      <g class="portes">${(t.portes || []).map(d => `<path d="${chemin(d)}"/>`).join('')}</g>
      <g data-selection></g></svg>`;
  }
  const zones = e => [['Tout l’étage', 0, 0, num(e.largeur), num(e.hauteur)], ...(e.trace?.zones || [])];
  function styleZone(e) {
    const L = num(e.largeur), H = num(e.hauteur), Z = zones(e)[F.zone] || zones(e)[F.zone = 0], z = Math.min(L / Z[3], H / Z[4]);
    const tx = -(Z[1] - (L / z - Z[3]) / 2) / L * 100 * z, ty = -(Z[2] - (H / z - Z[4]) / 2) / H * 100 * z;
    return `transform:translate(${tx}%,${ty}%) scale(${z});--z:${z}`;
  }
  function surcouche(e) {
    const L = num(e.largeur), H = num(e.hauteur), pc = (x, y) => `left:${(num(x) / L * 100).toFixed(3)}%;top:${(num(y) / H * 100).toFixed(3)}%`;
    const B = bureaux(), chez = new Map(); B.forEach(b => { const l = localDe(b); if (l) chez.set(l, b); });
    const LOC = locaux(), mob = E?.onglet === 'mobilier';
    const boutons = LOC.filter(l => l.genre !== 'salle').map(l => {
      const p = l.points || []; if (p.length < 3) return '';
      const xs = p.map(q => num(q[0])), ys = p.map(q => num(q[1])), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, b = chez.get(l.id);
      const coupe = p.map(q => `${((q[0] - x0) / w * 100).toFixed(1)}% ${((q[1] - y0) / h * 100).toFixed(1)}%`).join(',');
      return `<button type="button" class="bx-local ${b ? 'pris' : 'vide'}${b && E?.main === b.id ? ' choisi' : ''}" data-local="${l.id}" ${mob ? 'tabindex="-1"' : ''} title="${esc(l.nom + ' · ' + (b ? personne(b).nom : 'libre'))}" aria-label="${esc(l.nom + (b ? ', ' + personne(b).nom : ', libre'))}"
        style="${pc(x0, y0)};width:${(w / L * 100).toFixed(3)}%;height:${(h / H * 100).toFixed(3)}%;clip-path:polygon(${coupe});${b ? `background-color:${hex(b.couleur)}` : ''}"></button>`;
    }).join('');
    const noms = LOC.map(l => { const b = chez.get(l.id);
      if (l.genre === 'salle') return `<span class="bx-salle" style="${pc(l.etiquette_x, l.etiquette_y)}"><span>${esc(l.nom)}${l.statuts?.length ? `<small>${esc(l.statuts.join(' ou '))}</small>` : ''}</span></span>`;
      return `<span class="bx-nom ${b ? 'pris' : ''}" style="${pc(l.etiquette_x, l.etiquette_y)}"><span>${esc(b ? nomCourt(personne(b)) : l.code.replace(/^b(?=\d)/, '').toUpperCase())}</span></span>`; }).join('');
    const fixes = (e.trace?.noms || []).map(([n, x, y]) => `<span class="bx-salle" style="${pc(x, y)}"><span>${esc(n)}</span></span>`).join('');
    // Jetons : au bureau si « Au travail », sinon dans la salle du statut (côte à côte).
    const rang = new Map();
    const jetons = B.filter(suivi).map(b => {
      const l = parId(LOC, localDe(b)); let p = null;
      if (b.statut === 'Au travail') p = l && siege(l);
      else { const s = LOC.find(x => x.genre === 'salle' && x.statuts?.includes(b.statut)); if (s) { const i = rang.get(s.id) || 0; rang.set(s.id, i + 1); p = { ...siege(s), i }; } }
      return p ? `<span class="bx-pion" data-pion="${b.id}" style="${pc(p.x, p.y)}"><span style="margin-left:${(p.i || 0) * 36}px"><i class="bx-jeton ${aConfirmer(b) ? 'flou' : ''}" style="border-color:${hex(b.couleur)}">${esc(initiales(personne(b)))}</i></span></span>` : '';
    }).join('');
    // Mobilier : la place du jeton de chaque local se déplace aussi (après avoir bougé un bureau, par exemple).
    const reperes = mob ? LOC.map(l => { const p = siege(l); return `<button type="button" class="bx-siege" data-siege="${l.id}" style="${pc(p.x, p.y)}" aria-label="Place du jeton : ${esc(l.nom)}" title="Place du jeton : ${esc(l.nom)}"></button>`; }).join('') : '';
    return fixes + boutons + noms + (mob ? '' : jetons) + reperes;
  }

  /* ================= Tableau d'affichage (lecture seule) ================= */
  function tableau() {
    const auj = aujourdhui(), T = S.actions.filter(estTache), nomDe = id => parId(S.personnes, id)?.nom;
    const retard = T.filter(a => ouvert(a) && a.echeance && a.echeance < auj).sort((a, b) => a.echeance.localeCompare(b.echeance));
    const jour = T.filter(a => !retard.includes(a) && (a.plan_du_jour === auj && (ouvert(a) || a.statut === 'Terminé') || ouvert(a) && a.echeance === auj));
    const promesses = T.filter(a => ouvert(a) && a.promis_a_id).sort((a, b) => (a.echeance || '9').localeCompare(b.echeance || '9'));
    const H = c.habitudes?.() || [], cafes = c.cafes?.();
    const li = (a, note, k = '') => `<li><button type="button" class="bx-lg ${k}" data-tache="${a.id}"><b>${tk('actions', a)}${esc(a.titre)}</b>${note ? `<small>${note}</small>` : ''}</button></li>`;
    const groupes = {}; jour.forEach(a => { (groupes[a.delegue_a_id || ''] ||= []).push(a); });
    const cles = Object.keys(groupes).sort((a, b) => !!a - !!b || (nomDe(a) || '').localeCompare(nomDe(b) || '', 'fr'));
    const moiNom = S.personnes.find(p => p.est_titulaire)?.nom || 'Moi';
    const feuille = (t, n, h) => `<section class="bx-feuille"><h3>${t}${n != null ? ` <span class="nb">${n}</span>` : ''}</h3>${h}</section>`, rien = t => `<p class="aide">${t}</p>`;
    const nHab = H.filter(h => h.faite).length;
    const resume = [retard.length && `${retard.length} en retard`, `${jour.length} aujourd’hui`, H.length && `${nHab}/${H.length} habitudes`].filter(Boolean).join(', ');
    const large = matchMedia('(min-width: 1241px)').matches;
    return `<details class="bx-tableau" ${(F.tableau ?? large) ? 'open' : ''}><summary><span>Tableau d’affichage</span><small>${resume}</small></summary><div class="bx-feuilles">
      ${retard.length ? feuille('En retard', retard.length, `<ul>${retard.map(a => li(a, `Échéance ${jourDate(a.echeance)}${a.delegue_a_id ? ', ' + esc(nomDe(a.delegue_a_id) || '') : ''}`, 'retard')).join('')}</ul>`) : ''}
      ${feuille('Aujourd’hui', jour.length, cles.length ? cles.map(k => `<h4>${esc(k ? nomDe(k) || 'Personne retirée' : moiNom)}</h4><ul>${groupes[k].map(a => li(a, [a.statut === 'Terminé' ? 'Terminée' : esc(a.statut), a.echeance === auj && 'échéance aujourd’hui'].filter(Boolean).join(', '), a.statut === 'Terminé' ? 'faite' : '')).join('')}</ul>`).join('') : rien('Rien au plan du jour et aucune échéance aujourd’hui.'))}
      ${H.length || cafes != null ? feuille('Habitudes du jour', H.length ? `${nHab}/${H.length}` : null, `<ul>${H.map(h => `<li><button type="button" class="bx-lg hab" data-aller-vue="routines"><i class="${h.faite ? 'fait' : ''}" aria-hidden="true">${h.faite ? '✓' : ''}</i><b>${esc(h.nom)}</b><small>${h.faite ? 'faite' : 'à faire'}</small></button></li>`).join('')}${cafes != null ? `<li class="bx-lg hab"><i aria-hidden="true"></i><b>Cafés</b><small>${cafes} aujourd’hui</small></li>` : ''}</ul>`) : ''}
      ${feuille('Promesses ouvertes', promesses.length || null, promesses.length ? `<ul>${promesses.map(a => li(a, `Promis à ${esc(nomDe(a.promis_a_id) || '?')}${a.echeance ? ', pour le ' + jourDate(a.echeance) : ''}`, a.echeance && a.echeance < auj ? 'retard' : '')).join('')}</ul>` : rien('Aucune promesse ouverte.'))}
    </div></details>`;
  }

  /* ================= Cartes ================= */
  const pastilleStatut = b => `<span class="bx-statut s-${STATUTS[b.statut] || 'hors'} ${aConfirmer(b) ? 'flou' : ''}">${esc(b.statut)}</span>`;
  const visible = b => { const p = personne(b);
    return !(F.statut === 'IA' && p.nature !== 'IA') && !(F.statut === 'Personnes' && p.nature === 'IA') && !(F.statut === 'Au travail' && (!suivi(b) || b.statut !== 'Au travail'))
      && (!F.q || plat([p.nom, b.role, fonctionDe(p), parId(S.bxLocaux, localDe(b))?.nom].join(' ')).includes(plat(F.q))); };
  const lienSur = l => /^https?:\/\/\S+$/i.test(l || '') ? l : null;
  function carte(b) {
    const p = personne(b), t = enCours(b), s = suggestion(b), l = parId(S.bxLocaux, localDe(b)), lien = lienSur(b.lien);
    return `<section class="bx-carte" data-carte="${b.id}" style="--bx-c:${hex(b.couleur)}">
      <button type="button" class="bx-ouvrir" data-bureau="${b.id}" aria-label="Ouvrir la fiche de ${esc(p.nom)}"></button>
      <div class="bx-plaque">${p.grade ? c.plaquette(+p.grade, 34) : '<span class="bx-sans-grade" title="Aucun grade">?</span>'}<div><h3>${esc(p.nom)}</h3><p>${esc(b.role || (p.nature === 'IA' ? 'IA' : 'Rôle à écrire'))}</p></div></div>
      <p class="bx-etat">${pastilleStatut(b)}<small>${esc(depuis(b))}</small></p>
      <div class="bx-tache"><small>${esc(l?.nom || 'Sans local')}</small>${t ? `<button type="button" data-tache="${t.a.id}" title="${esc(avecNumero('actions', t.a, t.a.titre))}">${esc(t.a.titre)}</button>` : '<span>Aucune tâche en cours</span>'}</div>
      ${s ? `<div class="bx-sugg"><p>${esc(s.texte)} Passer « ${esc(s.statut)} » ?</p><button type="button" class="btn primaire" data-sugg="${b.id}" data-statut="${esc(s.statut)}">Oui</button><button type="button" class="btn" data-refus="${esc(s.cle)}">Non</button></div>`
        : aConfirmer(b) ? `<div class="bx-sugg"><p>Statut d’un autre jour, à confirmer.</p><button type="button" class="btn primaire" data-confirmer="${b.id}">Toujours vrai</button></div>` : ''}
      ${lien ? `<a class="bx-lien" href="${esc(lien)}" target="_blank" rel="noopener noreferrer">Ouvrir ${esc(nomCourt(p))}</a>` : ''}</section>`;
  }

  /* ================= Liste des locaux (lot 50) ================= */
  // Même chose que le plan, en texte : pratique sur téléphone, où un local fait quelques millimètres.
  function listeLocaux() {
    const L = attribuables(); if (!L.length) return '';
    const chez = new Map(bureaux().map(b => [localDe(b), b])), n = L.filter(l => chez.has(l.id)).length;
    return `<section class="bloc bx-locaux"><header><h2>Locaux <span class="nb">${n} occupé${n > 1 ? 's' : ''} sur ${L.length}</span></h2></header><ul>${L.map(l => { const b = chez.get(l.id), p = b && personne(b);
      return `<li ${b ? `data-ligne="${b.id}"` : 'data-libre'}><button type="button" data-local="${l.id}"><i style="background:${b ? hex(b.couleur) : 'transparent'}"></i><small>${esc(l.nom)}</small>${b ? `<b>${esc(p.nom)}</b><span>${esc(b.role || fonctionDe(p))}</span>` : '<em>Libre. Affecter quelqu’un</em>'}</button></li>`; }).join('')}</ul></section>`;
  }

  /* ================= Vue ================= */
  function vueBureaux(v) {
    racine = v;
    if (!actif()) { v.innerHTML = `<div class="entete-vue"><div><h1>Bureaux</h1></div></div><section class="bloc"><div class="vide">${MSG_MIGRATION}</div></section>`; return; }
    dessiner();
  }
  function dessiner() {
    const v = racine; if (!v) return;
    const e = etage(), defil = window.scrollY, B = bureaux().filter(suivi);
    const seg = (k, l, on, attr) => `<button type="button" ${attr}="${esc(k)}" aria-pressed="${on}">${esc(l)}</button>`;
    v.innerHTML = `<div class="bx ${E ? 'edition ' + E.onglet : ''}">
      <div class="entete-vue"><div><h1>Bureaux</h1><p class="sous-titre">Qui est où, et sur quoi. Les statuts sont ceux que tu déclares.</p></div>
        <div class="boutons"><button type="button" class="btn" data-bx="ajouter">Affecter quelqu’un</button>${e && !E ? '<button type="button" class="btn primaire" data-bx="amenager">Aménager l’étage</button>' : ''}</div></div>
      <div class="outils"><div class="onglets">${['Tous', 'IA', 'Personnes', 'Au travail'].map(x => seg(x, x, F.statut === x, 'data-filtre')).join('')}</div><input type="search" data-cherche placeholder="Chercher un nom, un rôle, un local" aria-label="Chercher un bureau" value="${esc(F.q)}"></div>
      <div class="bx-corps">${tableau()}<div class="bx-gauche">
        ${E ? panneauEdition() : ''}
        ${e ? `<div class="bx-zones">${zones(e).map((z, i) => seg(i, z[0], F.zone === i, 'data-zone')).join('')}</div>
        <div class="bx-cadre ${F.zone ? '' : 'tout'}" style="aspect-ratio:${num(e.largeur)}/${num(e.hauteur)}"><div class="bx-toile" style="${styleZone(e)}">${svgEtage(e)}<div data-surcouche>${surcouche(e)}</div></div></div>`
          : '<section class="bloc"><div class="vide">Aucun plan chargé. Le tracé de l’étage se charge par un script SQL gardé hors du dépôt. Les bureaux fonctionnent quand même, sans plan.</div></section>'}
        ${E ? '' : B.length ? `<div class="bx-cartes">${B.map(carte).join('')}</div>` : '<section class="bloc"><div class="vide">Aucun bureau. Commence par « Affecter quelqu’un ».</div></section>'}
        ${E ? '' : listeLocaux()}
      </div></div></div>`;
    brancher(v); filtrer(); if (E?.onglet === 'mobilier') majSelection();
    if (Math.abs(window.scrollY - defil) > 1) window.scrollTo(0, defil);
  }
  // Filtres et recherche : le plan ne bouge pas, ce qui ne correspond pas pâlit (cartes retirées sur téléphone, en CSS).
  function filtrer() {
    if (!racine) return;
    bureaux().forEach(b => { const ok = visible(b);
      racine.querySelectorAll(`[data-carte="${b.id}"], [data-pion="${b.id}"], [data-ligne="${b.id}"]`).forEach(x => x.classList.toggle('voile', !ok));
      racine.querySelector(`.bx-local[data-local="${localDe(b)}"]`)?.classList.toggle('voile', !ok); });
    racine.querySelectorAll('[data-libre]').forEach(x => x.classList.toggle('voile', F.statut !== 'Tous' || !!F.q));
  }
  const aller = vue => { S.vue = vue; S.filtres = {}; history.replaceState(null, '', '#' + vue); c.rendre(); window.scrollTo(0, 0); };
  function brancher(v) {
    const sur = (sel, f) => v.querySelectorAll(sel).forEach(x => { x.onclick = e => { e.stopPropagation(); f(x); }; });
    sur('[data-filtre]', x => { F.statut = x.dataset.filtre; v.querySelectorAll('[data-filtre]').forEach(y => y.setAttribute('aria-pressed', y === x)); filtrer(); });
    v.querySelector('[data-cherche]').oninput = e => { F.q = e.target.value; filtrer(); };
    const det = v.querySelector('.bx-tableau'); det.ontoggle = () => { if (det.open !== (F.tableau ?? det.open) || F.tableau != null) F.tableau = det.open; };
    det.querySelector('summary').onclick = () => { F.tableau = !det.open; };
    sur('[data-zone]', x => { F.zone = +x.dataset.zone; const e = etage(); v.querySelectorAll('[data-zone]').forEach(y => y.setAttribute('aria-pressed', y === x)); v.querySelector('.bx-toile').style.cssText = styleZone(e); v.querySelector('.bx-cadre').classList.toggle('tout', !F.zone); });
    sur('[data-tache]', x => { const a = parId(S.actions, x.dataset.tache); if (a) c.ouvrirAction(a); });
    sur('[data-aller-vue]', x => aller(x.dataset.allerVue));
    sur('[data-bureau]', x => ouvrirBureau(x.dataset.bureau));
    sur('[data-sugg]', x => { x.disabled = true; declarer(parId(S.bxBureaux, x.dataset.sugg), x.dataset.statut).then(ok => { if (!ok) x.disabled = false; }); });
    sur('[data-confirmer]', x => { x.disabled = true; const b = parId(S.bxBureaux, x.dataset.confirmer); declarer(b, b.statut).then(ok => { if (!ok) x.disabled = false; }); });
    sur('[data-refus]', x => { refusee = x.dataset.refus; dessiner(); });
    sur('[data-bx=ajouter]', () => affecter());
    sur('[data-bx=amenager]', () => commencer('gens'));
    sur('[data-local]', x => clicLocal(x.dataset.local));
    if (E) brancherEdition(v, sur);
  }
  function clicLocal(id) {
    const b = bureaux().find(x => localDe(x) === id), l = parId(S.bxLocaux, id);
    if (!E) { if (b) return ouvrirBureau(b.id); return affecter(id); }
    if (E.onglet !== 'gens') return;
    if (!E.main) { if (b) { E.main = b.id; E.note = ''; } else E.note = `${l.nom} est libre. Choisis d’abord une personne.`; return dessiner(); }
    placer(E.main, id); dessiner();
  }

  /* ================= Aménager : brouillon ================= */
  const copie = m => ({ ...m, x: num(m.x), y: num(m.y), rotation: num(m.rotation), echelle: num(m.echelle), largeur: m.largeur == null ? null : num(m.largeur), profondeur: m.profondeur == null ? null : num(m.profondeur) });
  function commencer(onglet) {
    const e = etage(); if (!e) return toast('Aucun plan chargé');
    E = null; const base = meubles().map(copie);
    E = { onglet, etage: e.id, places: new Map(S.bxBureaux.map(b => [b.id, b.local_id])), meubles: base, avant: new Map(base.map(m => [m.id, JSON.stringify(m)])), retires: [], nouveaux: new Map(), sieges: new Map(), sel: null, main: null, note: '', groupe: 'Plantes', histo: [] };
    dessiner();
  }
  const photo = () => ({ places: new Map(E.places), nouveaux: new Map(E.nouveaux), meubles: E.meubles.map(m => ({ ...m })), retires: E.retires.slice(), sieges: new Map([...E.sieges].map(([k, v]) => [k, { ...v }])) });
  const retenir = (p = photo()) => { E.histo.push(p); if (E.histo.length > 60) E.histo.shift(); };
  function defaire() {
    const p = E?.histo.pop(); if (!p) return toast('Rien à défaire dans cet aménagement');
    Object.assign(E, p); if (!E.meubles.some(m => m.id === E.sel)) E.sel = null; E.note = ''; dessiner();
  }
  function placer(id, local) {
    retenir();
    const moiMeme = E.places.get(id), autre = local && [...E.places].find(([k, l]) => l === local && k !== id)?.[0];
    E.places.set(id, local); if (autre) E.places.set(autre, moiMeme || null);
    const nom = k => nomCourt(personne(bureau(k))), nl = parId(S.bxLocaux, local)?.nom;
    E.note = !local ? `${nom(id)} n’a plus de local.` : autre ? moiMeme ? `${nom(id)} et ${nom(autre)} échangent leur place.` : `${nom(id)} prend « ${nl} ». ${nom(autre)} n’a plus de local.` : `${nom(id)} va à « ${nl} ».`;
    E.main = null;
  }
  function changements() {
    const places = [...E.places].filter(([id, l]) => { const b = bureau(id); return b && ((E.nouveaux.has(id) ? null : b.local_id) || null) !== (l || null); }).map(([id, l]) => ({ id, local_id: l || null }));
    const envoi = m => ({ id: m.id, etage_id: m.etage_id, type: m.type, x: arr(m.x), y: arr(m.y), rotation: arr(m.rotation), miroir: !!m.miroir, echelle: m.echelle, largeur: m.largeur, profondeur: m.profondeur, couleur: m.couleur || null, ordre: m.ordre, actif: true });
    const mob = E.meubles.filter(m => E.avant.get(m.id) !== JSON.stringify(m)).map(envoi).concat(E.retires.filter(m => E.avant.has(m.id)).map(m => ({ ...envoi(m), actif: false })));
    const sieges = [...E.sieges].map(([id, p]) => ({ id, x: arr(p.x), y: arr(p.y) }));
    // Un occupant ajouté puis laissé sans local n'est pas créé.
    const occupants = [...E.nouveaux.values()].filter(b => E.places.get(b.id)).map(b => ({ id: b.id, personne_id: b.personne_id, role: b.role, couleur: b.couleur, suivi: suivi(b) }));
    return { occupants, places, meubles: mob, sieges, n: places.length + mob.length + sieges.length };
  }
  const arr = v => Math.round(v * 10) / 10;
  async function enregistrer(btn) {
    const { n, ...p } = changements();
    if (!n) { E = null; toast('Rien n’a changé'); return dessiner(); }
    btn.disabled = true;
    if (p.occupants.length && !occupantsActifs()) { btn.disabled = false; return toast(MSG_OCCUPANTS); }
    const { error } = await sb.rpc('bureaux_amenager', { p });
    if (error) { btn.disabled = false; return toast('Échec, rien n’a été enregistré : ' + messageErreur(error)); }
    E = null; toast('Aménagement enregistré'); await c.rafraichir();
  }

  /* ---------- Panneau d'édition ---------- */
  function vignette(k) {
    const m = CATALOGUE[k], t = Math.max(m.w, m.h) + 10;
    return `<svg viewBox="${-t / 2} ${-t / 2} ${t} ${t}" aria-hidden="true">${m.d(m.w, m.h, null)}</svg>`;
  }
  function panneauEdition() {
    const ong = (k, l) => `<button type="button" data-onglet-e="${k}" aria-pressed="${E.onglet === k}">${l}</button>`;
    const gens = () => `<p class="bx-consigne" role="status">${esc(E.note || (E.main ? `Touche maintenant le local de ${nomCourt(personne(bureau(E.main)))}. Un local occupé fait un échange.` : 'Choisis une personne, puis touche son local sur le plan.'))}</p>
      <div class="bx-gens">${bureaux().map(b => `<button type="button" data-main="${b.id}" aria-pressed="${E.main === b.id}" style="--bx-c:${hex(b.couleur)}"><i></i><span>${esc(nomCourt(personne(b)))}<small>${esc(parId(S.bxLocaux, localDe(b))?.nom || 'Sans local')}</small></span></button>`).join('')}</div>
      <div class="bx-chercher" data-choix-personne></div>
      ${E.main && E.places.get(E.main) ? '<button type="button" class="btn" data-liberer>Libérer son local</button>' : ''}`;
    const mob = () => `<p class="bx-consigne" role="status">Touche un meuble du plan pour le déplacer, ou ajoute-en un. Les cercles pointillés sont les places des jetons : tu peux les glisser aussi.</p>
      <div class="onglets bx-groupes">${GROUPES.map(g => `<button type="button" data-groupe="${g}" aria-pressed="${E.groupe === g}">${g}</button>`).join('')}</div>
      <div class="bx-palette">${Object.keys(CATALOGUE).filter(k => CATALOGUE[k].g === E.groupe).map(k => `<button type="button" data-ajout="${k}" title="Ajouter : ${esc(CATALOGUE[k].l)}">${vignette(k)}<span>${esc(CATALOGUE[k].l)}</span></button>`).join('')}</div>
      <div data-outils></div>`;
    return `<section class="bx-edition"><header><div class="onglets">${ong('gens', 'Qui va où')}${ong('mobilier', 'Mobilier')}</div>
      <div class="bx-actions"><button type="button" class="btn" data-defaire ${E.histo.length ? '' : 'disabled'}>Défaire</button><button type="button" class="btn" data-abandon>Annuler</button><button type="button" class="btn primaire" data-garder>Enregistrer</button></div></header>
      ${E.onglet === 'gens' ? gens() : mob()}</section>`;
  }
  const choisi = () => E?.sel && E.meubles.find(m => m.id === E.sel) || null;
  // Barre d'outils du meuble choisi et cadre de sélection sur le plan.
  function majSelection() {
    const zone = racine?.querySelector('[data-outils]'), cadre = racine?.querySelector('[data-selection]'); if (!zone || !cadre) return;
    const m = choisi(), k = m && CATALOGUE[m.type];
    if (!m || !k) { zone.innerHTML = ''; cadre.innerHTML = ''; return; }
    const w = (m.largeur || k.w) + 10, h = (m.profondeur || k.h) + 10;
    cadre.innerHTML = `<rect class="bx-sel" transform="${placeMeuble(m)}" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}"/>`;
    const b = (a, l, t = l) => `<button type="button" class="btn" data-outil="${a}" title="${t}" aria-label="${t}">${l}</button>`;
    zone.innerHTML = `<div class="bx-outils"><b>${esc(k.l)}</b>${b('gauche', '↺ 15°', 'Tourner à gauche de 15 degrés')}${b('droite', '↻ 15°', 'Tourner à droite de 15 degrés')}${b('miroir', 'Miroir', 'Retourner gauche-droite')}
      ${k.ext ? b('l-', 'Largeur −', 'Moins large') + b('l+', 'Largeur +', 'Plus large') + b('p-', 'Profondeur −', 'Moins profond') + b('p+', 'Profondeur +', 'Plus profond') : b('e-', 'Plus petit') + b('e+', 'Plus grand')}
      ${k.c ? `<label class="bx-couleur">Couleur <input type="color" data-outil-couleur value="${hex(m.couleur || '#a63a2e')}"></label>` : ''}${b('double', 'Dupliquer')}${b('retirer', 'Retirer')}</div>`;
    zone.querySelectorAll('[data-outil]').forEach(x => x.onclick = () => outil(x.dataset.outil));
    const ic = zone.querySelector('[data-outil-couleur]'); if (ic) ic.onchange = () => modifier(z => { z.couleur = ic.value; });
  }
  function redessinerMeubles() {
    const g = racine?.querySelector('[data-meubles]'); if (!g) return;
    g.innerHTML = tries(E.meubles).map(dessinMeuble).join('');
    const d = racine.querySelector('[data-defaire]'); if (d) d.disabled = !E.histo.length;
    majSelection();
  }
  function modifier(f) { const m = choisi(); if (!m) return; retenir(); f(m); redessinerMeubles(); }
  const borne = (v, a, b) => Math.min(b, Math.max(a, v));
  function outil(a) {
    const m = choisi(), k = m && CATALOGUE[m.type]; if (!m) return;
    if (a === 'retirer') { retenir(); E.meubles = E.meubles.filter(x => x !== m); E.retires.push(m); E.sel = null; return redessinerMeubles(); }
    if (a === 'double') { retenir(); const n = { ...m, id: crypto.randomUUID(), x: m.x + 26, y: m.y + 26, ordre: ordreSuivant() }; limiter(n); E.meubles.push(n); E.sel = n.id; return redessinerMeubles(); }
    modifier(z => {
      if (a === 'gauche') z.rotation = ((z.rotation - 15) % 360 + 360) % 360;
      if (a === 'droite') z.rotation = (z.rotation + 15) % 360;
      if (a === 'miroir') z.miroir = !z.miroir;
      if (a === 'e-') z.echelle = borne(arr(z.echelle - .1), .4, 3);
      if (a === 'e+') z.echelle = borne(arr(z.echelle + .1), .4, 3);
      if (a === 'l-' || a === 'l+') z.largeur = borne((z.largeur || k.w) + (a === 'l+' ? 8 : -8), 8, 800);
      if (a === 'p-' || a === 'p+') z.profondeur = borne((z.profondeur || k.h) + (a === 'p+' ? 4 : -4), 8, 800);
    });
  }
  const ordreSuivant = () => Math.max(0, ...E.meubles.map(m => m.ordre || 0)) + 1;
  const limiter = p => { const e = etage(); p.x = borne(p.x, 0, num(e.largeur)); p.y = borne(p.y, 0, num(e.hauteur)); };
  function ajouterMeuble(type) {
    const e = etage(), Z = zones(e)[F.zone]; retenir();
    // Au centre de ce qui est affiché, un peu décalé si un meuble du même genre vient d'y être posé.
    const m = { id: crypto.randomUUID(), etage_id: e.id, type, x: Z[1] + Z[3] / 2, y: Z[2] + Z[4] / 2, rotation: 0, miroir: false, echelle: 1, largeur: null, profondeur: null, couleur: null, ordre: ordreSuivant(), actif: true };
    while (E.meubles.some(o => Math.hypot(o.x - m.x, o.y - m.y) < 14)) { m.x += 22; m.y += 14; }
    limiter(m); E.meubles.push(m); E.sel = m.id; redessinerMeubles();
  }
  function brancherEdition(v, sur) {
    sur('[data-onglet-e]', x => { E.onglet = x.dataset.ongletE; E.note = ''; E.main = null; E.sel = null; dessiner(); });
    sur('[data-defaire]', defaire);
    sur('[data-garder]', x => enregistrer(x));
    sur('[data-abandon]', x => {
      if (changements().n && x.dataset.sur !== '1') { x.dataset.sur = '1'; x.textContent = 'Abandonner les changements'; x.classList.add('danger'); return; }
      E = null; dessiner();
    });
    sur('[data-main]', x => { E.main = E.main === x.dataset.main ? null : x.dataset.main; E.note = ''; dessiner(); });
    const zc = v.querySelector('[data-choix-personne]');
    if (zc) choixPersonne(zc, { libelle: 'Placer quelqu’un d’autre des Parties prenantes', exclure: new Set(bureaux().map(b => b.personne_id)), choisir: p => { if (!occupantsActifs()) return toast(MSG_OCCUPANTS); retenir(); const b = provisoire(p); E.nouveaux.set(b.id, b); E.places.set(b.id, null); E.main = b.id; E.note = ''; dessiner(); } });
    sur('[data-liberer]', () => { placer(E.main, null); dessiner(); });
    sur('[data-groupe]', x => { E.groupe = x.dataset.groupe; dessiner(); });
    sur('[data-ajout]', x => ajouterMeuble(x.dataset.ajout));
    if (E.onglet === 'mobilier') brancherGlisser(v);
  }
  // Glisser un meuble ou la place d'un jeton (souris, doigt ou stylet).
  function brancherGlisser(v) {
    const svg = v.querySelector('.bx-etage'), toile = v.querySelector('.bx-toile'), e = etage();
    const point = ev => { const r = svg.getBoundingClientRect(); return { x: (ev.clientX - r.left) / r.width * num(e.largeur), y: (ev.clientY - r.top) / r.height * num(e.hauteur) }; };
    toile.onpointerdown = ev => {
      if (ev.button) return;
      const rep = ev.target.closest('[data-siege]'), el = rep || ev.target.closest('[data-meuble]');
      if (!el) { if (E.sel) { E.sel = null; majSelection(); } return; }
      ev.preventDefault();
      const l = rep && parId(S.bxLocaux, rep.dataset.siege), m = !rep && E.meubles.find(x => x.id === el.dataset.meuble); if (!l && !m) return;
      const p0 = point(ev), o = l ? { ...siege(l) } : { x: m.x, y: m.y }, avant = photo(); let bouge = false;
      if (m) { E.sel = m.id; majSelection(); } else { E.sel = null; majSelection(); }
      try { toile.setPointerCapture(ev.pointerId); } catch { }
      toile.onpointermove = mv => {
        const p = point(mv), n = { x: o.x + p.x - p0.x, y: o.y + p.y - p0.y };
        if (!bouge && Math.hypot(mv.clientX - ev.clientX, mv.clientY - ev.clientY) < 4) return; // un simple toucher ne déplace rien
        bouge = true; limiter(n);
        if (m) { m.x = n.x; m.y = n.y; const g = svg.querySelector(`[data-meuble="${m.id}"]`), s = svg.querySelector('.bx-sel'), t = placeMeuble(m); g?.setAttribute('transform', t); s?.setAttribute('transform', t); }
        else { E.sieges.set(l.id, n); rep.style.left = n.x / num(e.largeur) * 100 + '%'; rep.style.top = n.y / num(e.hauteur) * 100 + '%'; }
      };
      toile.onpointerup = toile.onpointercancel = () => { toile.onpointermove = toile.onpointerup = toile.onpointercancel = null; if (bouge) { retenir(avant); const d = v.querySelector('[data-defaire]'); if (d) d.disabled = false; } };
    };
  }
  // Clavier pendant l'aménagement. Phase de capture : Ctrl+Z défait le brouillon, pas le dernier geste enregistré (annuler.js).
  window.addEventListener('keydown', ev => {
    if (!E || S.vue !== 'bureaux' || document.querySelector('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    const fait = f => { ev.preventDefault(); ev.stopImmediatePropagation(); f(); };
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z') return fait(defaire);
    if (E.onglet !== 'mobilier' || !choisi() || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const pas = ev.shiftKey ? 20 : 4, D = { ArrowLeft: [-pas, 0], ArrowRight: [pas, 0], ArrowUp: [0, -pas], ArrowDown: [0, pas] }[ev.key];
    if (D) return fait(() => modifier(m => { m.x += D[0]; m.y += D[1]; limiter(m); }));
    if (ev.key === 'Delete' || ev.key === 'Backspace') return fait(() => outil('retirer'));
    if (ev.key.toLowerCase() === 'r') return fait(() => outil(ev.shiftKey ? 'gauche' : 'droite'));
    if (ev.key === 'Escape') fait(() => { E.sel = null; majSelection(); });
  }, true);

  /* ================= Fiche d'un bureau ================= */
  function ouvrirBureau(id) {
    const b0 = parId(S.bxBureaux, id); if (!b0 || !personne(b0)) return;
    const bur = () => parId(S.bxBureaux, id), p0 = personne(b0);
    const optsLocaux = `<option value="">Sans local</option>${attribuables().map(l => { const o = bureaux().find(x => x.local_id === l.id && x.id !== id); return `<option value="${l.id}" ${b0.local_id === l.id ? 'selected' : ''}>${esc(l.nom)}${o ? ` (échange avec ${esc(nomCourt(personne(o)))})` : ''}</option>`; }).join('')}`;
    const d = dialogue(`<form class="bx-fiche"><div class="tete-d"><h2>${esc(p0.nom)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <div class="champ large" data-vivant></div>
        ${b0.local_id ? '<div class="champ large"><div class="rangee"><button type="button" class="btn" data-remplacer>Affecter quelqu’un d’autre à ce local</button></div></div>' : ''}
        <h3 class="large">Modifier le bureau</h3>
        <label class="champ large"><span>Rôle sur la plaque</span><input name="role" maxlength="80" autocomplete="off" value="${esc(b0.role)}"></label>
        <label class="champ"><span>Local</span><select name="local_id">${optsLocaux}</select></label>
        <label class="champ"><span>Lien (facultatif, ouvre un nouvel onglet)</span><input name="lien" type="url" autocomplete="off" placeholder="https://…" value="${esc(b0.lien)}"></label>
        ${'suivi' in b0 && !p0.est_titulaire ? `<label class="champ large case"><input type="checkbox" name="suivi" ${suivi(b0) ? 'checked' : ''}><span>Suivre son statut (jeton sur le plan et carte). Décoché : simple occupant du local.</span></label>` : ''}
        <div class="champ large"><span>Couleur du bureau</span><div class="bx-couleurs">${COULEURS.map(([n, h]) => `<button type="button" data-coul="${h}" style="background:${h}" aria-label="${n}" title="${n}"></button>`).join('')}<label>Autre <input type="color" name="couleur" value="${hex(b0.couleur)}"></label></div></div>
        <div class="champ large"><span>Identité</span><p class="bx-id">${identite(p0)}</p><div class="rangee"><button type="button" class="btn" data-personne>Ouvrir la fiche (grade, numéros)</button></div></div>
      </div>
      <div class="pied">${p0.est_titulaire ? '' : '<button type="button" class="btn danger gauche" data-retirer>Retirer du plan</button>'}<button type="button" class="btn" data-fermer>Fermer</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`,
    async fd => {
      const b = bur(), lien = (fd.get('lien') || '').trim() || null, local = fd.get('local_id') || null;
      if (lien && !lienSur(lien)) { toast('Le lien doit commencer par http:// ou https://'); return false; }
      const { error } = await sb.from('bureaux').update({ role: (fd.get('role') || '').trim() || null, lien, couleur: fd.get('couleur'), ...('suivi' in b && !p0.est_titulaire ? { suivi: fd.has('suivi') } : {}) }).eq('id', id);
      if (error) { toast('Échec : ' + messageErreur(error)); return false; }
      if (local !== (b.local_id || null)) {
        const autre = local && bureaux().find(x => x.local_id === local && x.id !== id);
        const r = await sb.rpc('bureaux_amenager', { p: { places: [{ id, local_id: local }, ...(autre ? [{ id: autre.id, local_id: b.local_id || null }] : [])] } });
        if (r.error) { toast('Plaque enregistrée, mais pas le local : ' + messageErreur(r.error)); await c.rafraichir(); return false; }
      }
      toast('Bureau enregistré'); await c.rafraichir();
    });
    d.classList.add('bx-dialogue');
    const ic = d.querySelector('[name=couleur]'), marquer = () => d.querySelectorAll('[data-coul]').forEach(x => x.setAttribute('aria-pressed', x.dataset.coul === ic.value.toLowerCase()));
    d.querySelectorAll('[data-coul]').forEach(x => x.onclick = () => { ic.value = x.dataset.coul; marquer(); }); ic.oninput = marquer; marquer();
    d.querySelector('[data-personne]').onclick = () => { d.close(); c.ouvrirPersonne(parId(S.personnes, b0.personne_id)); };
    const rem = d.querySelector('[data-remplacer]'); if (rem) rem.onclick = () => { d.close(); affecter(b0.local_id); };
    const ret = d.querySelector('[data-retirer]');
    if (ret) ret.onclick = async () => {
      if (ret.dataset.sur !== '1') { ret.dataset.sur = '1'; ret.textContent = 'Confirmer (la personne et ses tâches restent)'; return; }
      if (await ecrire(bur(), { actif: false }, `${nomCourt(p0)} n’a plus de bureau`)) d.close();
    };

    // Partie vivante : statut et tâches, écrits au toucher. Le formulaire en dessous garde ce qui est en train d'être saisi.
    let assigner = false;
    const zone = d.querySelector('[data-vivant]');
    const faire = async (el, f) => { el.disabled = true; try { await f(); } finally { if (d.open) peindre(); } };
    function peindre() {
      const b = bur(); if (!b) return d.close();
      const t = enCours(b), O = ouvertes(b), D = terminees(b), jeSuis = moi(b), lien = lienSur(b.lien);
      const libres = jeSuis ? [] : S.actions.filter(a => a.type === 'Tâche' && ouvert(a) && !a.delegue_a_id && !a.en_attente_de_id).sort((x, y) => (x.echeance || '9').localeCompare(y.echeance || '9'));
      const ligne = (a, bout) => `<li><button type="button" class="bx-lg" data-t="${a.id}"><b>${tk('actions', a)}${esc(a.titre)}</b><small>${esc([a.statut, a.echeance && 'échéance ' + jourDate(a.echeance)].filter(Boolean).join(', '))}</small></button>${bout}</li>`;
      zone.innerHTML = `${suivi(b) ? `<h3>Statut</h3><div class="bx-choix">${Object.keys(STATUTS).map(s => `<button type="button" class="btn" data-s="${s}" aria-pressed="${b.statut === s}">${s}</button>`).join('')}</div>
        <p class="aide">${esc(b.statut)}, ${esc(depuis(b))}${aConfirmer(b) ? '. À confirmer : touche le statut encore vrai.' : ''}</p>` : `<p class="aide">Occupant de ${esc(parId(S.bxLocaux, b.local_id)?.nom || 'l’étage')}${fonctionDe(p0) ? ', ' + esc(fonctionDe(p0)) : ''}. Son statut n’est pas suivi.</p>`}
        ${lien ? `<p><a href="${esc(lien)}" target="_blank" rel="noopener noreferrer">Ouvrir ${esc(nomCourt(p0))} dans un nouvel onglet</a></p>` : ''}
        <h3>Tâche en cours</h3>${t ? `<ul class="bx-liste">${ligne(t.a, t.epinglee ? '<button type="button" class="btn" data-detacher>Détacher</button>' : '')}</ul>` : '<p class="aide">Aucune tâche en cours. Épingle une tâche ouverte pour l’afficher au bureau.</p>'}
        <h3>${jeSuis ? 'Mes tâches ouvertes' : 'Tâches assignées, ouvertes'} <span class="nb">${O.length}</span></h3>
        ${O.length ? `<ul class="bx-liste bx-defile">${O.map(a => ligne(a, a.id === b.tache_epinglee_id ? '' : `<button type="button" class="btn" data-e="${a.id}">Épingler</button>`)).join('')}</ul>` : '<p class="aide">Aucune.</p>'}
        ${jeSuis ? '' : assigner ? `<fieldset class="bx-assigner"><legend>Assigner une tâche</legend>
            <label class="champ"><span>Tâche ouverte non assignée</span><select data-a-choix><option value="">— Choisir</option>${libres.map(a => `<option value="${a.id}">${esc(avecNumero('actions', a, a.titre))}</option>`).join('')}</select></label>
            <label class="champ"><span>ou nouvelle tâche</span><input data-a-titre maxlength="200" autocomplete="off"></label><label class="champ"><span>Échéance (facultatif)</span><input type="date" data-a-ech></label>
            <p class="aide">La tâche sera déléguée à ${esc(nomCourt(p0))} et apparaîtra aussi dans Délégations.</p>
            <div class="rangee"><button type="button" class="btn primaire" data-a-ok>Confirmer l’assignation</button><button type="button" class="btn" data-a-non>Annuler</button></div></fieldset>` : '<div class="rangee"><button type="button" class="btn" data-a-ouvrir>Assigner une tâche</button></div>'}
        <h3>5 dernières terminées</h3>${D.length ? `<ul class="bx-liste">${D.map(a => `<li><button type="button" class="bx-lg" data-t="${a.id}"><b>${tk('actions', a)}${esc(a.titre)}</b><small>${jourDate(cleJour(a.realisee_le))}</small></button></li>`).join('')}</ul>` : '<p class="aide">Aucune pour l’instant.</p>'}`;
      const sur = (s, f) => zone.querySelectorAll(s).forEach(x => x.onclick = () => f(x));
      sur('[data-s]', x => faire(x, () => declarer(bur(), x.dataset.s)));
      sur('[data-t]', x => { const a = parId(S.actions, x.dataset.t); if (a) { d.close(); c.ouvrirAction(a); } });
      sur('[data-e]', x => faire(x, () => epingler(bur(), x.dataset.e)));
      sur('[data-detacher]', x => faire(x, () => epingler(bur(), null)));
      sur('[data-a-ouvrir]', () => { assigner = true; peindre(); });
      sur('[data-a-non]', () => { assigner = false; peindre(); });
      sur('[data-a-ok]', async x => {
        const choix = zone.querySelector('[data-a-choix]').value, titre = zone.querySelector('[data-a-titre]').value.trim(), ech = zone.querySelector('[data-a-ech]').value || null;
        if (!choix && !titre) return toast('Choisis une tâche ou écris un titre');
        if (choix && titre) return toast('Choisis une tâche existante ou écris-en une nouvelle, pas les deux');
        x.disabled = true;
        const del = { dans_perimetre: false, delegue_a_id: bur().personne_id };
        // Nouvelle tâche sans domaine ni projet : « À traiter », comme une capture incomplète (elle passe par « À trier »).
        const { error } = choix ? await sb.from('actions').update({ ...del, ...(ech ? { echeance: ech } : {}) }).eq('id', choix)
          : await sb.from('actions').insert({ titre, type: 'Tâche', statut: 'À traiter', echeance: ech, ...del });
        if (error) { x.disabled = false; return toast('Échec : ' + error.message); }
        assigner = false; toast(`Tâche assignée à ${nomCourt(p0)}`); await c.rafraichir(); if (d.open) peindre();
      });
    }
    peindre();
  }
  function identite(p) {
    if (!p.grade) return `${p.nature === 'IA' ? 'IA' : esc(p.nature)}, sans grade. Les numéros sont attribués par la base au premier grade enregistré, et ne changent plus ensuite.`;
    return `${c.pastille(p)} ${esc([p.numero_personnel, p.numero_enregistrement, p.valide_jusqu_au && 'valide jusqu’au ' + jourDate(p.valide_jusqu_au) + ' ' + p.valide_jusqu_au.slice(0, 4)].filter(Boolean).join(', '))}`;
  }

  /* ================= Affecter quelqu'un (lot 50) ================= */
  const GRIS = '#8a8578';
  // Bureau pas encore enregistré. Celui d'une personne retirée du plan est repris (même rôle, même couleur).
  function provisoire(p, plus = {}) {
    const a = S.bxBureaux.find(b => b.personne_id === p.id);
    return { statut: 'Hors ligne', statut_depuis: null, ordre: 9999, lien: null, ...(a || {}), id: a?.id || crypto.randomUUID(), personne_id: p.id, role: a?.role || fonctionDe(p) || null,
      couleur: a?.couleur || (p.nature === 'IA' ? COULEURS[S.bxBureaux.length % COULEURS.length][1] : GRIS), suivi: p.nature === 'IA', actif: true, local_id: null, ...plus };
  }
  // Recherche dans les Parties prenantes : nom, fonction ou département. creer(nom, nature) : propose de créer la fiche absente.
  function choixPersonne(zone, { libelle, choisir, creer = null, exclure = new Set(), detail = () => '' }) {
    zone.innerHTML = `<label class="champ"><span>${esc(libelle)}</span><input type="search" autocomplete="off" placeholder="Nom, fonction ou département"></label><ul class="bx-resultats"></ul>`;
    const inp = zone.querySelector('input'), ul = zone.querySelector('ul');
    const maj = () => {
      const q = plat(inp.value).trim(), G = S.personnes.filter(p => p.nature !== 'Organisation' && p.actif !== false && !exclure.has(p.id));
      if (!q) { ul.innerHTML = ''; return; }
      const R = G.filter(p => q.split(/\s+/).every(m => plat([p.nom, p.fonction, p.relation_role, parId(S.unites || [], p.departement_id)?.nom].join(' ')).includes(m)))
        .sort((a, b) => plat(b.nom).startsWith(q) - plat(a.nom).startsWith(q) || a.nom.localeCompare(b.nom, 'fr'));
      const exact = S.personnes.some(p => plat(p.nom).trim() === q);
      ul.innerHTML = R.slice(0, 8).map(p => `<li><button type="button" data-p="${p.id}"><b>${esc(p.nom)}</b><small>${esc([p.nature === 'Personne' ? '' : p.nature, fonctionDe(p), detail(p)].filter(Boolean).join(', '))}</small></button></li>`).join('')
        + (R.length > 8 ? `<li class="aide">${R.length - 8} de plus : précise le nom.</li>` : '')
        + (!R.length && !creer ? '<li class="aide">Personne à ce nom. Les personnes déjà sur le plan sont dans la liste du haut.</li>' : '')
        + (creer && !exact && q.length > 1 ? `<li class="bx-creer"><span class="aide">Pas dans la liste?</span><button type="button" class="btn" data-creer="Personne">Créer « ${esc(inp.value.trim())} » (personne)</button><button type="button" class="btn" data-creer="IA">Créer une IA</button></li>` : '');
      ul.querySelectorAll('[data-p]').forEach(x => x.onclick = () => choisir(parId(S.personnes, x.dataset.p)));
      ul.querySelectorAll('[data-creer]').forEach(x => x.onclick = () => creer(inp.value.trim(), x.dataset.creer));
    };
    inp.oninput = maj;
    inp.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); ul.querySelector('[data-p]')?.click(); } };
    return inp;
  }
  // Affecter une personne à un local, tout de suite (sans passer par le brouillon). local : local déjà choisi, ou rien.
  function affecter(local = null) {
    if (!occupantsActifs()) return toast(MSG_OCCUPANTS);
    const chez = l => bureaux().find(b => b.local_id === l), nomL = l => parId(S.bxLocaux, l)?.nom;
    const sortant = local && chez(local); let qui = null; // { p } fiche existante · { nom, nature } fiche à créer
    const d = dialogue(`<form><div class="tete-d"><h2>${local ? 'Affecter ' + esc(nomL(local)) : 'Affecter quelqu’un'}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div><div class="corps">
      ${sortant ? `<p class="champ large aide" style="margin:0">Occupé par ${esc(personne(sortant).nom)}, qui n’aura plus de local.</p>` : ''}
      <div class="champ large" data-qui></div>
      <label class="champ"><span>Local</span><select name="local_id"><option value="">— Choisir</option>${attribuables().map(l => { const o = chez(l.id); return `<option value="${l.id}" ${l.id === local ? 'selected' : ''}>${esc(l.nom)}${o ? ` (occupé par ${esc(nomCourt(personne(o)))})` : ' (libre)'}</option>`; }).join('')}</select></label>
      <label class="champ"><span>Rôle sur la plaque</span><input name="role" maxlength="80" autocomplete="off"></label>
      <label class="champ large case"><input type="checkbox" name="suivi"><span>Suivre son statut (jeton sur le plan et carte). Décoché : simple occupant du local.</span></label>
      </div><div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Affecter</button></div></form>`, async fd => {
      const l = fd.get('local_id') || null;
      if (!qui) { toast('Choisis une personne dans la liste'); return false; }
      if (!l && !fd.has('suivi')) { toast('Choisis un local'); return false; }
      if (qui.nom) {
        const r = await sb.from('personnes').insert({ nom: qui.nom, nature: qui.nature, actif: true }).select('*').single();
        if (r.error) { toast('Échec : ' + r.error.message); return false; }
        S.personnes.push(r.data); qui = { p: r.data }; // un deuxième essai ne crée pas de doublon
      }
      const b = provisoire(qui.p), autre = l && chez(l), role = (fd.get('role') || '').trim() || null;
      const p = { occupants: [{ id: b.id, personne_id: qui.p.id, role, couleur: b.couleur, suivi: fd.has('suivi') || !!qui.p.est_titulaire }],
        places: [{ id: b.id, local_id: l }, ...(autre && autre.id !== b.id ? [{ id: autre.id, local_id: null }] : [])] };
      const { error } = await sb.rpc('bureaux_amenager', { p });
      if (error) { toast('Échec : ' + messageErreur(error)); return false; }
      if (role !== (b.role || null)) { const r = await sb.from('bureaux').update({ role }).eq('id', b.id); if (r.error) toast('Affecté, mais rôle non enregistré : ' + r.error.message); }
      toast(l ? `${qui.p.nom} est à « ${nomL(l)} »` : `${qui.p.nom} ajouté, sans local`); await c.rafraichir();
    });
    d.classList.add('bx-dialogue');
    const zone = d.querySelector('[data-qui]'), f = d.querySelector('form');
    const retenu = x => { qui = x; const p = x.p, b = p && S.bxBureaux.find(y => y.personne_id === p.id);
      f.elements.role.value = p ? b?.role || fonctionDe(p) : ''; f.elements.suivi.checked = p ? (b?.actif ? suivi(b) : p.nature === 'IA') : x.nature === 'IA';
      zone.innerHTML = `<span>Personne</span><p class="bx-retenu"><b>${esc(p ? p.nom : x.nom)}</b> <small>${esc(p ? (b?.actif && b.local_id ? 'quitte ' + nomL(b.local_id) : fonctionDe(p)) : `nouvelle fiche (${x.nature}), sans grade ni numéro`)}</small> <button type="button" class="btn">Changer</button></p>`;
      zone.querySelector('button').onclick = chercher; };
    const chercher = () => { qui = null; choixPersonne(zone, { libelle: 'Personne (Parties prenantes)', choisir: p => retenu({ p }), creer: (nom, nature) => retenu({ nom, nature }),
      exclure: new Set(sortant ? [sortant.personne_id] : []), detail: p => { const b = bureaux().find(x => x.personne_id === p.id); return b?.local_id ? 'au ' + nomL(b.local_id) : ''; } }).focus(); };
    chercher();
  }

  return { actif, vues: { bureaux: vueBureaux }, enEdition: () => !!E };
}
