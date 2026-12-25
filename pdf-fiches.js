// ORBITE · Lot 39 : contenu du PDF de chaque type de fiche (le moteur, le bouton et la consignation sont dans pdf.js).
//
// Un constructeur par type de fiche (clé = valeur de data-pdf-kind du bouton) renvoie la « spec » du document :
//   en-tête (genre, numéro, titre, sous-titre), grille des champs, blocs (texte, notes Markdown, tableaux).
// Les éléments liés sont listés en tableau (numéro, titre, statut ou lien, date), sans leur contenu.
// Les fiches génériques de modules.js et gestion.js (véhicules, achats, livres, abonnements, trajets, interventions,
// entretiens, routines, livrables, risques, bloquants, décisions à prendre, demandes de changement, leçons, hypothèses)
// sont composées à partir de leurs définitions de champs (memoriserChamps), plus leurs éléments liés (LIES_GENERIQUES).
// Projet = dossier complet : une section par onglet du gabarit (Léger, Standard, Complet), sommaire, sections vides omises.
import { numero, avecNumero } from './tickets.js';
import { FUSEAU } from './config.js';
import { produirePdf, brancherBoutonsPdf, champsMemorises } from './pdf.js';
import { LIBELLES_GP, GABARITS } from './gestion.js';
import { LIBELLES_SST } from './sst.js';
import { STATUTS_DEC, PORTEES, TYPES_LIEN_DEC } from './lot23.js';
import { TYPES as TYPES_HORAIRE } from './lot25.js';

export function installerPdf(c) {
  const { sb, S, parId, toast } = c;

  /* =====================================================================
     1. FORMATS (dates à l’heure de Montréal, montants, durées)
     ===================================================================== */
  const fJour = new Intl.DateTimeFormat('fr-CA', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
  const fHeure = new Intl.DateTimeFormat('fr-CA', { timeZone: FUSEAU, hour: '2-digit', minute: '2-digit', hour12: false });
  const fCle = new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit' });
  const fArgent = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' });
  const fNombre = new Intl.NumberFormat('fr-CA', { maximumFractionDigits: 2 });
  const cle = ts => fCle.format(ts instanceof Date ? ts : new Date(ts));
  const jour = d => !d ? '' : fJour.format(new Date(String(d).slice(0, 10) + 'T12:00:00Z'));           // « 15 déc. 2026 »
  const heure = ts => fHeure.format(ts instanceof Date ? ts : new Date(ts)).replace(/\s*h\s*/, ' h ');  // « 14 h 32 »
  const moment = ts => !ts ? '' : `${jour(cle(ts))}, ${heure(ts)}`;                                    // « 11 déc. 2026, 14 h 32 »
  const hhmm = t => t ? String(t).slice(0, 5).replace(':', ' h ') : '';
  const argent = n => n == null || n === '' ? '' : fArgent.format(+n);
  const nombre = n => n == null || n === '' ? '' : fNombre.format(+n);
  const duree = m => { if (m == null || m === '') return ''; m = Math.round(+m); const h = Math.floor(m / 60), r = m % 60; return h ? `${h} h ${String(r).padStart(2, '0')}` : `${r} min`; };
  const ouiNon = b => b == null ? '' : b ? 'Oui' : 'Non';
  const liste = a => (a || []).filter(x => x != null && x !== '').join(', ');
  const lib = (paires, v) => { if (v == null || v === '') return ''; const x = (paires || []).find(p => String(Array.isArray(p) ? p[0] : p) === String(v)); return x ? (Array.isArray(x) ? x[1] : x) : String(v); };

  /* ---------- Références vers les autres fiches ---------- */
  const pers = id => id ? parId(S.personnes || [], id) : null;
  const nomP = id => id ? (pers(id)?.nom || 'Personne retirée') : '';
  const noms = ids => liste((ids || []).map(nomP));
  const dom = id => id ? parId(S.domaines || [], id)?.nom || '' : '';
  const projet = id => id ? parId(S.projets || [], id) : null;
  const libProjet = id => { const p = projet(id); return p ? avecNumero('projets', p, p.titre) : ''; };
  const action = id => id ? parId(S.actions || [], id) : null;
  const libAction = id => { const a = action(id); return a ? avecNumero('actions', a, a.titre) : ''; };
  const note = id => id ? parId(S.notes || [], id) : null;
  const livrable = id => id ? parId(S.livrables || [], id) : null;
  const objetReg = id => id ? parId(S.regObjets || [], id) : null;
  const centre = () => (S.personnes || []).find(p => p.est_titulaire) || null;
  const PRIOS = { 1: '1 — Critique', 2: '2 — Haute', 3: '3 — Normale', 4: '4 — Basse' };
  const dateAction = a => a.type === 'Événement' && a.planifie_debut ? (a.journee_entiere ? jour(cle(a.planifie_debut)) : moment(a.planifie_debut)) : a.echeance ? `éch. ${jour(a.echeance)}` : a.planifie_debut ? jour(cle(a.planifie_debut)) : '';

  /* ---------- Tableaux d’éléments liés ---------- */
  const COLS_LIES = [{ l: 'Numéro', w: 1.35, mono: true }, { l: 'Titre', w: 4 }, { l: 'Statut ou lien', w: 1.6 }, { l: 'Date', w: 1.35 }];
  const lies = (titre, items, vide) => ({ t: 'table', titre, colonnes: COLS_LIES, lignes: items.filter(Boolean).map(x => [x.n || '—', x.t || '', x.s || '', x.d || '']), vide });
  const itAction = (a, lien) => a && { n: numero('actions', a) || '—', t: a.titre, s: [lien, a.statut].filter(Boolean).join(' · '), d: dateAction(a) };
  const itNote = (n, lien) => n && { n: numero('notes', n) || '—', t: n.titre || '(sans titre)', s: [lien, n.type].filter(Boolean).join(' · '), d: jour(n.date || cle(n.cree_le)) };
  const itProjet = (p, lien) => p && { n: numero('projets', p) || '—', t: p.titre, s: [lien, p.statut].filter(Boolean).join(' · '), d: p.cible ? `cible ${jour(p.cible)}` : '' };
  const itDecision = (d, lien) => d && { n: d.numero || '—', t: d.titre, s: [lien, STATUTS_DEC[d.statut]?.[0] || d.statut].filter(Boolean).join(' · '), d: jour(d.date_decision) };
  const itObjet = (o, lien) => o && { n: o.numero_enregistrement, t: o.libelle, s: [lien, o.etat === 'archive' ? 'Archivé' : ''].filter(Boolean).join(' · '), d: o.date_echeance ? `éch. ${jour(o.date_echeance)}` : '' };
  const decisionsLiees = (type, id) => (S.decisionsLiens || []).filter(l => l.type_cible === type && l.cible_id === id).map(l => parId(S.decisions || [], l.decision_id)).filter(Boolean)
    .sort((a, b) => (a.numero || '').localeCompare(b.numero || '', 'fr', { numeric: true }));
  const historique = o => ({ t: 'texte', titre: 'Historique', v: [o.cree_le && `Créé le ${moment(o.cree_le)}`, o.maj_le && `Dernière modification le ${moment(o.maj_le)}`].filter(Boolean).join(' · ') });
  const fixe = (titre, champs) => ({ t: 'champs', titre, champs });

  /* =====================================================================
     2. ACTIONS (tâches, événements, jalons, rappels)
     ===================================================================== */
  async function ficheAction(id) {
    const a = action(id) || (await sb.from('actions').select('*').eq('id', id).maybeSingle()).data;
    if (!a) return null;
    const p = projet(a.projet_id);
    const quand = a.planifie_debut ? (a.journee_entiere ? `${jour(cle(a.planifie_debut))}${a.planifie_fin && cle(a.planifie_fin) !== cle(a.planifie_debut) ? ' au ' + jour(cle(a.planifie_fin)) : ''} (journée)`
      : `${moment(a.planifie_debut)}${a.planifie_fin ? ' – ' + (cle(a.planifie_fin) === cle(a.planifie_debut) ? heure(a.planifie_fin) : moment(a.planifie_fin)) : ''}`) : '';
    let recurrence = '';
    try { recurrence = a.recurrence ? c.libRecurrence?.(a.recurrence) || 'Oui' : ''; } catch { recurrence = 'Oui'; }
    const lv = livrable(a.livrable_id);
    const champs = [
      ['Statut', a.statut], ['Priorité', PRIOS[a.priorite] || ''], ['Domaine', dom(a.domaine_id || p?.domaine_id)],
      ['Projet', p ? libProjet(p.id) : a.hors_projet ? 'Hors projet' : ''], ['Échéance', jour(a.echeance)], ['Quand', quand],
      ['Lieu', a.lieu], ['Relance', jour(a.relance)], ['Délégué à', nomP(a.delegue_a_id)], ['Promis à', nomP(a.promis_a_id)], ['En attente de', nomP(a.en_attente_de_id)],
      ['Durée prévue', duree(a.duree_min)], ['Temps réel (chrono)', duree(a.duree_reelle_min)], ['Livrable', lv ? avecNumero('livrables', lv, lv.titre) : ''],
      ['Contexte', liste(a.contexte)], ['Réalisée le', a.realisee_le ? moment(a.realisee_le) : ''], ['Récurrence', recurrence],
      ['Présence requise', a.type === 'Événement' && a.presence_requise != null ? ouiNon(a.presence_requise) : ''], ['Plan du jour', jour(a.plan_du_jour)],
      ['Référence externe', a.reference_externe], ['Demandé par', a.demandeur], ['Demande reçue le', jour(a.demande_recue_le)],
      ['Interruption', a.interruption ? liste([a.interruption_dept, a.interruption_type]) || 'Oui' : ''], ['Fait sur le fly', a.sur_le_fly ? 'Oui' : ''],
      ['Emplacement', a.emplacement], ['Département', a.departement], ['Compagnie', a.compagnie], ['Statut Jira', a.statut_jira],
    ];
    // Éléments liés
    const L = [];
    if (a.note_id) L.push(itNote(note(a.note_id), 'note d’origine'));
    (S.notes || []).filter(n => n.action_id === a.id).forEach(n => L.push(itNote(n, 'note liée')));
    const reu = (S.reunions || []).find(r => r.action_id === a.id);
    if (reu) L.push({ n: '—', t: `Réunion structurée${reu.type ? ' · ' + reu.type : ''}`, s: reu.statut === 'traitee' ? 'traitée' : reu.statut || '', d: reu.traite_le ? jour(cle(reu.traite_le)) : '' });
    if (reu?.note_id && reu.note_id !== a.note_id) L.push(itNote(note(reu.note_id), 'compte rendu'));
    if (lv) L.push({ n: numero('livrables', lv), t: lv.titre, s: 'livrable · ' + lib(LIBELLES_GP.STATUTS_LIVRABLE, lv.statut), d: jour(lv.date_cible) });
    (S.bloquantsLiens || []).filter(l => l.action_id === a.id).forEach(l => { const b = parId(S.bloquants || [], l.bloquant_id); if (b) L.push({ n: numero('bloquants', b), t: b.titre, s: 'bloquant · ' + (b.leve_le ? 'levé' : 'ouvert'), d: jour(b.leve_le || b.ouvert_le) }); });
    decisionsLiees('action', a.id).forEach(d => L.push(itDecision(d, 'décision')));
    (S.regVerifs || []).filter(v => v.action_id === a.id).forEach(v => { const o = objetReg(v.objet_id); if (o) L.push(itObjet(o, 'problème signalé')); });
    (S.sstDemandes || []).filter(d => d.action_id === a.id).forEach(d => L.push({ n: d.numero, t: d.titre, s: 'demande SST · ' + (LIBELLES_SST.DST[d.statut]?.l || d.statut), d: jour(d.echeance) }));
    (S.entretiens || []).filter(e => e.action_id === a.id).forEach(e => { const v = parId(S.vehicules || [], e.vehicule_id); L.push({ n: '—', t: `Entretien : ${e.entretien}${v ? ' · ' + v.nom : ''}`, s: 'entretien', d: e.rendez_vous ? moment(e.rendez_vous) : '' }); });
    if (a.recurrence_precedent_id) L.push(itAction(action(a.recurrence_precedent_id), 'occurrence précédente'));
    (S.actions || []).filter(x => x.recurrence_precedent_id === a.id).forEach(x => L.push(itAction(x, 'occurrence suivante')));
    // Séances du chrono (feuille de temps)
    let seances = [];
    try { const r = await sb.from('seances').select('*').eq('action_id', a.id).order('debut'); if (!r.error) seances = r.data || []; } catch { }
    return {
      genre: a.type || 'Action', numero: numero('actions', a), titre: a.titre, sous: [p ? libProjet(p.id) : a.hors_projet ? 'Hors projet' : '', dom(a.domaine_id || p?.domaine_id)].filter(Boolean).join(' · '),
      champs,
      blocs: [
        { t: 'texte', titre: 'Prochain geste', v: a.prochain_geste },
        { t: 'texte', titre: 'Motif du blocage', v: a.motif_blocage },
        { t: 'texte', titre: 'Problème signalé', v: a.probleme_signale },
        { t: 'texte', titre: 'Travaux réalisés', v: a.travaux_realises },
        { t: 'md', titre: 'Documentation', v: a.notes },
        lies('Éléments liés', L),
        { t: 'table', titre: 'Séances de travail (chrono)', colonnes: [{ l: 'Type', w: 1.2 }, { l: 'Début', w: 1.8 }, { l: 'Fin', w: 1.8 }, { l: 'Durée', w: 1 }, { l: 'Note', w: 2.5 }],
          lignes: seances.map(s => [s.type || '', moment(s.debut), s.fin ? moment(s.fin) : 'en cours', duree(s.minutes), s.note || '']) },
        historique(a),
      ],
    };
  }

  /* =====================================================================
     3. NOTES (Carnet)
     ===================================================================== */
  async function ficheNote(id) {
    const n = note(id) || (await sb.from('notes').select('*').eq('id', id).maybeSingle()).data;
    if (!n) return null;
    const p = projet(n.projet_id), cahier = n.cahier_id ? parId(S.cahiers || [], n.cahier_id) : null;
    const L = [];
    if (n.action_id) L.push(itAction(action(n.action_id), 'action d’origine'));
    (S.actions || []).filter(a => a.note_id === n.id).forEach(a => L.push(itAction(a, 'issue de la note')));
    (S.decisions || []).filter(d => d.note_id === n.id).forEach(d => L.push(itDecision(d, 'consignée')));
    (S.reunions || []).filter(r => r.note_id === n.id).forEach(r => { const a = action(r.action_id); L.push(a ? itAction(a, 'réunion') : null); });
    return {
      genre: `Note${n.type ? ' · ' + n.type : ''}`, numero: numero('notes', n), titre: n.titre || '(sans titre)',
      sous: [jour(n.date), p ? libProjet(p.id) : '', dom(n.domaine_id || p?.domaine_id)].filter(Boolean).join(' · '),
      champs: [['Type', n.type], ['Date', jour(n.date)], ['Domaine', dom(n.domaine_id || p?.domaine_id)], ['Projet', p ? libProjet(p.id) : ''], ['Cahier', cahier?.titre],
        ['Mots-clés', liste(n.mots_cles)], ['Archivée', n.archivee ? 'Oui' : '']],
      blocs: [{ t: 'md', titre: 'Contenu', v: n.contenu }, lies('Éléments liés', L), historique(n)],
    };
  }

  /* =====================================================================
     4. PROJET : dossier complet
     ===================================================================== */
  const de = (cleS, pid) => (S[cleS] || []).filter(x => x.projet_id === pid);
  const NOMS_AXES = { delai: 'Délai', budget: 'Budget', perimetre: 'Périmètre', risques: 'Risques', ressources: 'Ressources' };
  const METEO = { vert: 'Sur la bonne voie', jaune: 'À surveiller', rouge: 'En difficulté' };
  const ORDRE_STATUTS = ['En cours', 'En pause', 'Bloqué', 'En attente', 'À faire', 'À traiter', 'Terminé', 'Annulé', 'Abandonné'];
  async function ficheProjet(id) {
    const p = projet(id) || (await sb.from('projets_suivi').select('*').eq('id', id).maybeSingle()).data;
    if (!p) return null;
    const G = c.G?.();
    const gab = GABARITS[p.gabarit] || null;
    const depActif = (S.depProjets || []).some(d => d.projet_id === p.id && d.actif);
    const visible = o => !gab || gab.onglets.includes(o) || (o === 'deploiement' && depActif);
    let axes = null; try { axes = G?.actif?.() ? G.axes(p) : null; } catch { axes = null; }
    const pire = axes ? Object.values(axes).reduce((m, a) => ({ na: 0, ok: 1, risque: 2, ko: 3 })[a.e] > ({ na: 0, ok: 1, risque: 2, ko: 3 })[m] ? a.e : m, 'na') : null;
    const blocs = [], section = (onglet, titre, contenu) => {
      if (!visible(onglet)) return;
      const utiles = contenu.filter(b => b && (b.t === 'table' ? (b.lignes || []).length || b.vide : b.t === 'champs' ? (b.champs || []).some(x => x && x[1] != null && x[1] !== '') : b.v != null && String(b.v).trim()));
      if (!utiles.length) return;
      blocs.push({ t: 'section', titre }, ...utiles);
    };
    const acts = de('actions', p.id), lvs = de('livrables', p.id).sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || a.ref - b.ref);
    const phases = de('phases', p.id).sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
    const parts = (S.participations || []).filter(x => x.projet_id === p.id && x.statut !== 'Inactif');
    const nomPhase = idp => parId(phases, idp)?.nom || '';

    // 1. Aperçu
    section('apercu', 'Aperçu et santé', [
      axes && { t: 'table', titre: 'Santé sur 5 axes', compte: false, colonnes: [{ l: 'Axe', w: 1.2 }, { l: 'État', w: 1.3 }, { l: 'Détail', w: 5 }],
        lignes: Object.entries(axes).map(([k, a]) => [NOMS_AXES[k] || k, LIBELLES_GP.ETATS[a.e]?.[1] || a.e, a.t || '']) },
      fixe('Avancement', [['Tâches', p.nb_taches != null ? String(p.nb_taches) : ''], ['Terminées', p.nb_terminees != null ? String(p.nb_terminees) : ''], ['Bloquées', p.nb_bloquees ? String(p.nb_bloquees) : ''],
        ['En retard', p.nb_retards ? String(p.nb_retards) : ''], ['Prochaine action', p.prochaine_action, { large: true }]]),
      { t: 'texte', titre: 'Résultat attendu', v: p.resultat_attendu },
      { t: 'texte', titre: 'Notes', v: p.notes },
    ]);
    // 2. Charte
    section('charte', 'Charte', [
      { t: 'texte', titre: 'Problème', v: p.probleme }, { t: 'texte', titre: 'Objectif', v: p.objectif }, { t: 'texte', titre: 'Critère de réussite', v: p.critere_reussite },
      { t: 'texte', titre: 'Périmètre inclus', v: p.perimetre_inclus }, { t: 'texte', titre: 'Périmètre exclu', v: p.perimetre_exclu },
      { t: 'texte', titre: 'Contraintes', v: p.contraintes }, { t: 'texte', titre: 'Gouvernance', v: p.gouvernance },
      p.reference_le && { t: 'texte', titre: 'Référence (charte approuvée)', v: `Figée le ${moment(p.reference_le)}${p.approbateur_id ? ` · approbateur : ${nomP(p.approbateur_id)}` : ''}` },
    ]);
    // 3. Parties prenantes et RACI
    const raci = (S.raci || []).filter(r => lvs.some(l => l.id === r.livrable_id));
    section('parties', 'Parties prenantes et RACI', [
      { t: 'table', titre: 'Parties prenantes', colonnes: [{ l: 'Personne', w: 2 }, { l: 'Rôles', w: 2.2 }, { l: 'Influence / intérêt', w: 1.5 }, { l: 'Attitude', w: 1 }, { l: 'Stratégie et canal', w: 2.2 }],
        lignes: parts.map(x => [nomP(x.personne_id), liste(x.roles), [x.influence && 'Infl. ' + lib(LIBELLES_GP.NIVEAU3, x.influence), x.interet && 'Int. ' + lib(LIBELLES_GP.NIVEAU3_M, x.interet)].filter(Boolean).join(' · '),
          lib(LIBELLES_GP.ATTITUDES, x.attitude), [x.strategie, x.canal].filter(Boolean).join(' · ')]) },
      { t: 'table', titre: 'RACI par livrable', colonnes: [{ l: 'Livrable', w: 2.6 }, { l: 'R · réalise', w: 1.6 }, { l: 'A · approuve', w: 1.6 }, { l: 'C · consulté', w: 1.6 }, { l: 'I · informé', w: 1.6 }],
        lignes: lvs.filter(l => raci.some(r => r.livrable_id === l.id)).map(l => [avecNumero('livrables', l, l.titre), ...['R', 'A', 'C', 'I'].map(k => noms(raci.filter(r => r.livrable_id === l.id && r.lettre === k).map(r => r.personne_id)))]) },
    ]);
    // 4. Plan
    const jalons = acts.filter(a => a.type === 'Jalon').sort((a, b) => (a.echeance || '').localeCompare(b.echeance || ''));
    const deps = de('dependances', p.id), libDep = (t, i) => t === 'livrable' ? (livrable(i) ? avecNumero('livrables', livrable(i), livrable(i).titre) : '?') : libAction(i) || '?';
    section('plan', 'Plan : phases, livrables, jalons', [
      { t: 'table', titre: 'Phases', colonnes: [{ l: 'Phase', w: 3 }, { l: 'Début', w: 1.3 }, { l: 'Fin', w: 1.3 }], lignes: phases.map(x => [x.nom, jour(x.debut), jour(x.fin)]) },
      { t: 'table', titre: 'Livrables', colonnes: [{ l: 'Numéro', w: 1.2, mono: true }, { l: 'Livrable', w: 3.2 }, { l: 'Phase', w: 1.5 }, { l: 'Statut', w: 1.1 }, { l: 'Date cible', w: 1.2 }],
        lignes: lvs.map(l => [numero('livrables', l), l.titre, nomPhase(l.phase_id), lib(LIBELLES_GP.STATUTS_LIVRABLE, l.statut), jour(l.date_cible)]) },
      lies('Jalons', jalons.map(a => itAction(a))),
      { t: 'table', titre: 'Dépendances (finit → commence)', colonnes: [{ l: 'Avant', w: 1 }, { l: 'Après', w: 1 }], lignes: deps.map(d => [libDep(d.amont_type, d.amont_id), libDep(d.aval_type, d.aval_id)]) },
    ]);
    // 5. Déploiement par sites (lot 37)
    if (depActif) {
      const sites = (S.depSites || []).filter(x => x.projet_id === p.id).sort((a, b) => String(a.numero).localeCompare(String(b.numero), 'fr', { numeric: true }));
      const vagues = (S.depVagues || []).filter(x => x.projet_id === p.id).sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
      const STS = { a_faire: 'À faire', en_deploiement: 'En déploiement', deploye: 'Déployé' };
      const compte = k => sites.filter(x => x.statut === k).length;
      section('deploiement', 'Déploiement par sites', [
        fixe('Sommaire', [['Sites visés', String(sites.length)], ['À faire', String(compte('a_faire'))], ['En déploiement', String(compte('en_deploiement'))], ['Déployés', String(compte('deploye'))]]),
        { t: 'table', titre: 'Vagues', colonnes: [{ l: 'Vague', w: 2.5 }, { l: 'Date cible', w: 1.3 }, { l: 'Sites', w: 0.8 }, { l: 'Note', w: 3 }], lignes: vagues.map(v => [v.nom, jour(v.cible), String(sites.filter(x => x.vague_id === v.id).length), v.note || '']) },
        { t: 'table', titre: 'Sites', colonnes: [{ l: 'N°', w: 0.8, mono: true }, { l: 'Site', w: 2.6 }, { l: 'Statut', w: 1.4 }, { l: 'Vague', w: 1.6 }, { l: 'Mise en service', w: 1.3 }],
          lignes: sites.map(x => [x.numero, x.nom, STS[x.statut] || x.statut, parId(vagues, x.vague_id)?.nom || '', jour(x.mise_en_service)]) },
      ]);
    }
    // 6. Travail
    const triA = (a, b) => ORDRE_STATUTS.indexOf(a.statut) - ORDRE_STATUTS.indexOf(b.statut) || (a.echeance || cle(a.planifie_debut || '2999-01-01')).localeCompare(b.echeance || cle(b.planifie_debut || '2999-01-01'));
    section('travail', 'Travail', [
      lies('Tâches', acts.filter(a => a.type === 'Tâche').sort(triA).map(a => itAction(a))),
      lies('Événements et rappels', acts.filter(a => ['Événement', 'Rappel'].includes(a.type)).sort((a, b) => String(a.planifie_debut || a.echeance || '').localeCompare(String(b.planifie_debut || b.echeance || ''))).map(a => itAction(a))),
    ]);
    // 7. RAID
    const risques = de('risques', p.id).sort((a, b) => (b.score || 0) - (a.score || 0)), bloquants = de('bloquants', p.id), hyps = de('hypotheses', p.id);
    section('raid', 'RAID : risques, bloquants, hypothèses', [
      { t: 'table', titre: 'Risques', colonnes: [{ l: 'Numéro', w: 1.2, mono: true }, { l: 'Risque', w: 3 }, { l: 'P × I', w: 0.9 }, { l: 'Stratégie', w: 1.1 }, { l: 'Statut', w: 1 }, { l: 'Propriétaire', w: 1.5 }],
        lignes: risques.map(r => [numero('risques', r), r.titre, r.probabilite && r.impact ? `${r.probabilite} × ${r.impact} = ${r.score ?? r.probabilite * r.impact}` : '', lib(LIBELLES_GP.STRATEGIES, r.strategie), lib(LIBELLES_GP.STATUTS_RISQUE, r.statut), nomP(r.proprietaire_id)]) },
      { t: 'table', titre: 'Bloquants', colonnes: [{ l: 'Numéro', w: 1.2, mono: true }, { l: 'Bloquant', w: 3 }, { l: 'Attendu de', w: 1.5 }, { l: 'Escalade', w: 1.1 }, { l: 'Ouvert / levé', w: 1.8 }],
        lignes: bloquants.map(b => [numero('bloquants', b), b.titre, b.attendu_de_moi ? 'Moi' : nomP(b.attendu_de_id), lib(LIBELLES_GP.ESCALADES, b.escalade), `${jour(b.ouvert_le)}${b.leve_le ? ' → levé ' + jour(b.leve_le) : ' · ouvert'}`]) },
      { t: 'table', titre: 'Hypothèses', colonnes: [{ l: 'Hypothèse', w: 4 }, { l: 'Vérifier avant', w: 1.3 }, { l: 'Statut', w: 1.2 }], lignes: hyps.map(h => [h.enonce, jour(h.verifier_avant), lib(LIBELLES_GP.STATUTS_HYP, h.statut)]) },
    ]);
    // 8. Décisions et changements
    const dap = de('dap', p.id), dmc = de('dmc', p.id);
    const STD = { en_attente: 'En attente', tranchee: 'Tranchée', abandonnee: 'Abandonnée' }, STC = { proposee: 'Proposée', approuvee: 'Approuvée', refusee: 'Refusée' };
    section('decisions', 'Décisions et demandes de changement', [
      lies('Décisions du registre (DCS)', decisionsLiees('projet', p.id).map(d => itDecision(d))),
      { t: 'table', titre: 'Décisions à prendre', colonnes: [{ l: 'Question', w: 3.4 }, { l: 'Tranche', w: 1.4 }, { l: 'Avant le', w: 1.2 }, { l: 'Statut', w: 1.2 }, { l: 'Décision', w: 1.3, mono: true }],
        lignes: dap.map(d => [d.question, nomP(d.tranche_par_id), jour(d.date_limite), STD[d.statut] || d.statut || '', parId(S.decisions || [], d.decision_id)?.numero || '']) },
      { t: 'table', titre: 'Demandes de changement', colonnes: [{ l: 'Numéro', w: 1.2, mono: true }, { l: 'Objet', w: 1.1 }, { l: 'Avant → après', w: 3 }, { l: 'Statut', w: 1.1 }, { l: 'Décision', w: 1.3, mono: true }],
        lignes: dmc.map(d => [numero('demandes_changement', d), lib(LIBELLES_GP.OBJETS_DMC, d.objet), `${d.avant || '—'} → ${d.apres || (d.apres_date ? jour(d.apres_date) : d.apres_montant != null ? argent(d.apres_montant) : '—')}`, STC[d.statut] || d.statut || '', parId(S.decisions || [], d.decision_id)?.numero || '']) },
    ]);
    // 9. Budget et achats
    const lignesB = (S.budget || []).filter(l => l.projet_id === p.id), achats = (S.achats || []).filter(a => a.projet_id === p.id);
    const tot = k => lignesB.reduce((t, l) => t + (+l[k] || 0), 0);
    section('budget', 'Budget et achats', [
      fixe('Sommaire', [['Budget prévu', argent(p.budget_prevu)], ['Réserve', p.reserve_pct != null ? `${nombre(p.reserve_pct)} %` : ''], ['Coût réel', argent(p.cout_reel)],
        ['Engagé (TTC)', lignesB.length ? argent(tot('engage_ttc')) : ''], ['Payé (TTC)', lignesB.length ? argent(tot('paye_ttc')) : '']]),
      { t: 'table', titre: 'Postes de dépense', colonnes: [{ l: 'Poste', w: 2.6 }, { l: 'Lot', w: 1 }, { l: 'Statut', w: 1.1 }, { l: 'Fournisseur', w: 1.5 }, { l: 'Engagé TTC', w: 1.2 }, { l: 'Payé TTC', w: 1.2 }],
        lignes: lignesB.map(l => [l.poste, l.lot || '', l.statut || '', l.fournisseur || '', argent(l.engage_ttc), argent(l.paye_ttc)]) },
      { t: 'table', titre: 'Achats', colonnes: [{ l: 'Numéro', w: 1.2, mono: true }, { l: 'Article', w: 3 }, { l: 'Statut', w: 1.2 }, { l: 'Montant payé', w: 1.3 }],
        lignes: achats.map(a => [numero('achats', a), a.item, a.statut || '', argent(a.montant_paye)]) },
    ]);
    // 10. Communications et réunions
    const reunions = (S.reunions || []).filter(r => r.projet_id === p.id || (r.serie_id && parId(S.series || [], r.serie_id)?.projet_id === p.id));
    const notesP = (S.notes || []).filter(n => n.projet_id === p.id && !n.archivee).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    section('communications', 'Communications et réunions', [
      { t: 'table', titre: 'Plan de communication', colonnes: [{ l: 'Personne', w: 2 }, { l: 'Canal', w: 2 }, { l: 'Stratégie', w: 3 }], lignes: parts.filter(x => x.canal || x.strategie).map(x => [nomP(x.personne_id), x.canal || '', x.strategie || '']) },
      lies('Réunions', reunions.map(r => { const a = action(r.action_id); return a ? { ...itAction(a), s: [r.type, r.statut === 'traitee' ? 'traitée' : r.statut].filter(Boolean).join(' · ') } : null; })),
      lies('Notes du projet', notesP.map(n => itNote(n))),
    ]);
    // 11. Suivi hebdo (point du lundi)
    const points = (S.points || []).filter(x => x.projet_id === p.id && !x.passe).sort((a, b) => b.semaine.localeCompare(a.semaine)).slice(0, 8);
    if (visible('apercu')) {
      const t = { t: 'table', titre: 'Suivi hebdo (8 dernières semaines)', compte: false, colonnes: [{ l: 'Semaine du', w: 1.2 }, { l: 'Météo', w: 1.3 }, { l: 'Ce qui a avancé', w: 3 }, { l: 'Prochaine action', w: 2.2 }],
        lignes: points.map(x => [jour(x.semaine), METEO[x.meteo] || '', x.avance || '', x.prochaine_action || '']) };
      if (t.lignes.length) blocs.push({ t: 'section', titre: 'Suivi hebdo' }, t);
    }
    // 12. Clôture et leçons
    section('cloture', 'Clôture et leçons', [
      fixe('Dossier', [['Ouvert le', jour(p.date_ouverture)], ['Clos le', jour(p.date_cloture)], ['Archivé le', p.archive_le ? jour(cle(p.archive_le)) : '']]),
      { t: 'texte', titre: 'Résultat obtenu', v: p.resultat_obtenu }, { t: 'texte', titre: 'Motif d’annulation', v: p.motif_annulation },
      { t: 'texte', titre: 'Ce qui a bien marché', v: p.bilan_marche }, { t: 'texte', titre: 'Ce qui a coincé', v: p.bilan_coince }, { t: 'texte', titre: 'À faire autrement', v: p.bilan_autrement },
      { t: 'table', titre: 'Leçons apprises', colonnes: [{ l: 'Numéro', w: 1.2, mono: true }, { l: 'Leçon', w: 4.2 }, { l: 'Catégorie', w: 1.3 }], lignes: de('lecons', p.id).map(l => [numero('lecons', l), l.texte, lib(LIBELLES_GP.CATEGORIES_LECON, l.categorie)]) },
    ]);
    const parent = projet(p.parent_id);
    return {
      genre: 'Dossier de projet', numero: numero('projets', p), titre: p.titre, sommaire: true,
      sous: [gab ? `Gabarit ${gab.l}` : '', p.statut, pire && pire !== 'na' ? `Santé : ${LIBELLES_GP.ETATS[pire][1]}` : ''].filter(Boolean).join(' · '),
      champs: [['Statut', p.statut], ['Nature', p.nature], ['Niveau', p.niveau], ['Priorité', PRIOS[p.priorite] || ''], ['Domaine', dom(p.domaine_id)], ['Responsable', nomP(p.responsable_id)],
        ['Début', jour(p.debut)], ['Cible', jour(p.cible)], ['Gabarit', gab?.l], ['Approbateur', nomP(p.approbateur_id)], ['Projet parent', parent ? libProjet(parent.id) : ''], ['Budget prévu', argent(p.budget_prevu)]],
      blocs,
    };
  }

  /* =====================================================================
     5. REGISTRE (objets numérotés)
     ===================================================================== */
  function ficheObjet(id) {
    const o = objetReg(id); if (!o) return null;
    const L17 = c.L17?.();
    const x = L17?.contenuObjet ? L17.contenuObjet(o) : { socle: [], specifiques: [], liens: [], historique: [], verifs: [] };
    const fam = L17?.famille?.(o.famille_id);
    const SOURCES = { vehicules: 'Véhicules', livres: 'Bibliothèque', achats: 'Achats' };
    const verifs = (S.regVerifs || []).filter(v => v.objet_id === o.id).sort((a, b) => (b.date_verification || '').localeCompare(a.date_verification || ''));
    return {
      genre: `Registre · ${fam ? L17.nomFamille(fam) : 'Objet'}`, numero: o.numero_enregistrement, titre: o.libelle,
      sous: [o.source_table ? `Fiche miroir du module ${SOURCES[o.source_table] || o.source_table}` : '', o.etat === 'archive' ? 'Retiré / archivé' : ''].filter(Boolean).join(' · '),
      champs: x.socle.filter(([k]) => !/^N° d.enregistrement$|^Libellé$/.test(k)).map(([k, v]) => [k, v]),
      blocs: [
        fixe('Champs de la famille', x.specifiques),
        { t: 'table', titre: 'Liens', colonnes: [{ l: 'Numéro', w: 1.4, mono: true }, { l: 'Objet', w: 3.2 }, { l: 'Lien', w: 1.8 }, { l: 'Note', w: 2 }],
          lignes: x.liens.map(l => [l.autre.numero_enregistrement, `${l.autre.libelle}${l.autre.etat === 'archive' ? ' (archivé)' : ''}`, l.lecture, l.l.notes || '']) },
        { t: 'table', titre: 'Vérifications', colonnes: [{ l: 'Date', w: 1.2 }, { l: 'Résultat', w: 1.1 }, { l: 'Source', w: 0.9 }, { l: 'Commentaire', w: 3.2 }, { l: 'Action', w: 1.3, mono: true }],
          lignes: verifs.map(v => [jour(v.date_verification), v.resultat === 'conforme' ? 'Conforme' : v.resultat === 'probleme' ? 'Problème' : v.resultat || '', v.source === 'tag' ? 'Tag' : v.source === 'app' ? 'App' : v.source || '', v.commentaire || '', numero('actions', action(v.action_id)) || '']) },
        { t: 'liste', titre: 'Propriétaires précédents', items: x.historique },
        { t: 'texte', titre: 'Notes', v: o.notes },
        historique(o),
      ],
    };
  }

  /* =====================================================================
     6. PARTIES PRENANTES (personne, équipe, compagnie)
     ===================================================================== */
  const ciesDe = p => {
    const ids = (S.liensCies || []).filter(l => l.personne_id === p.id).map(l => l.compagnie_id);
    if (p.compagnie_id && !ids.includes(p.compagnie_id)) ids.unshift(p.compagnie_id);
    return ids.map(i => parId(S.unites || [], i)?.nom).filter(Boolean);
  };
  function fichePersonne(id) {
    const p = pers(id); if (!p) return null;
    const postes = (S.titulaires || []).filter(t => t.personne_id === p.id).map(t => parId(S.postes || [], t.poste_id)?.titre).filter(Boolean);
    const L = [];
    (S.projets || []).filter(x => x.responsable_id === p.id).forEach(x => L.push(itProjet(x, 'responsable')));
    (S.participations || []).filter(x => x.personne_id === p.id).forEach(x => { const pr = projet(x.projet_id); if (pr && pr.responsable_id !== p.id) L.push(itProjet(pr, liste(x.roles) || 'partie prenante')); });
    const ouvertes = a => !['Terminé', 'Annulé', 'Abandonné'].includes(a.statut);
    const acts = (S.actions || []).filter(a => ouvertes(a) && (a.delegue_a_id === p.id || a.promis_a_id === p.id || a.en_attente_de_id === p.id))
      .map(a => itAction(a, a.delegue_a_id === p.id ? 'délégué' : a.promis_a_id === p.id ? 'promis' : 'en attente de'));
    const objets = (S.regObjets || []).filter(o => o.proprietaire_id === p.id || o.personne_id === p.id).map(o => itObjet(o, o.proprietaire_id === p.id ? 'propriétaire' : 'personne liée'));
    const decos = (S.decoAttributions || []).filter(d => d.personne_id === p.id).map(d => ({ n: d.numero_attribution, t: `Décoration ${d.decoration_num}${d.echelon ? ' · ' + d.echelon : ''}`, s: d.annulee ? 'annulée' : 'attribuée', d: jour(d.date_attribution) }));
    const NATURE = { Personne: 'Personne', 'Équipe': 'Équipe', Organisation: 'Compagnie (fiche de contact)' };
    return {
      genre: NATURE[p.nature] || 'Personne', numero: p.numero_personnel || p.numero_enregistrement || '', titre: p.nom,
      sous: [liste(postes) || p.fonction, liste(ciesDe(p))].filter(Boolean).join(' · '),
      champs: [['Nature', NATURE[p.nature] || p.nature], ['Compagnie(s)', liste(ciesDe(p))], ['Département', p.departement_id ? parId(S.unites || [], p.departement_id)?.nom : ''],
        ['Poste(s)', liste(postes)], ['Fonction', postes.length ? '' : p.fonction], ['Courriel', p.courriel], ['Téléphone', p.telephone],
        ['Niveau', p.grade ? String(p.grade) : ''], ['N° d’enregistrement', p.numero_enregistrement], ['N° personnel', p.numero_personnel],
        ['Valide du', jour(p.valide_du)], ['Valide jusqu’au', jour(p.valide_jusqu_au)], ['Sphère', p.sphere], ['Relation / rôle', p.relation_role],
        ['Domaines', liste((p.domaine_ids || []).map(dom))], ['Active', p.actif === false ? 'Non' : '']],
      blocs: [
        { t: 'texte', titre: 'Notes', v: p.notes },
        lies('Projets', L),
        lies('Actions ouvertes', acts),
        lies('Objets du registre', objets),
        lies('Décisions', decisionsLiees('personne', p.id).map(d => itDecision(d))),
        lies('Décorations', decos),
      ],
    };
  }
  function ficheCompagnie(id) {
    const u = parId(S.unites || [], id); if (!u) return null;
    const ct = (S.personnes || []).find(p => p.nature === 'Organisation' && p.compagnie_id === u.id);
    const membres = (S.personnes || []).filter(p => p.nature !== 'Organisation' && (p.compagnie_id === u.id || (S.liensCies || []).some(l => l.personne_id === p.id && l.compagnie_id === u.id)))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const sous = (S.unites || []).filter(x => x.parent_id === u.id);
    return {
      genre: 'Compagnie', numero: u.code || '', titre: u.nom, sous: u.mandat || '',
      champs: [['Code', u.code], ['Active', u.actif === false ? 'Non' : 'Oui'], ['Courriel général', ct?.courriel], ['Téléphone', ct?.telephone]],
      blocs: [
        { t: 'texte', titre: 'Rôle pour moi (mandat)', v: u.mandat }, { t: 'texte', titre: 'Notes', v: ct?.notes },
        { t: 'table', titre: 'Personnes', colonnes: [{ l: 'Nom', w: 2.4 }, { l: 'Fonction', w: 2.4 }, { l: 'Courriel', w: 2.4 }, { l: 'Téléphone', w: 1.4 }], lignes: membres.map(p => [p.nom, p.fonction || '', p.courriel || '', p.telephone || '']) },
        { t: 'liste', titre: 'Départements et unités', items: sous.map(x => x.nom) },
        ct ? lies('Objets du registre', (S.regObjets || []).filter(o => o.proprietaire_id === ct.id).map(o => itObjet(o, 'propriétaire'))) : null,
        ct ? lies('Projets', (S.participations || []).filter(x => x.personne_id === ct.id).map(x => itProjet(projet(x.projet_id), liste(x.roles)))) : null,
      ],
    };
  }

  /* =====================================================================
     7. DÉCISIONS DU CENTRE, BACS À SABLE, EXCEPTIONS D’HORAIRE
     ===================================================================== */
  function ficheDecision(id) {
    const d = parId(S.decisions || [], id); if (!d) return null;
    const remplace = parId(S.decisions || [], d.remplace_id), par = (S.decisions || []).find(x => x.remplace_id === d.id && x.statut !== 'annulee');
    const cible = l => {
      if (l.type_cible === 'projet') return itProjet(projet(l.cible_id), 'projet');
      if (l.type_cible === 'personne') { const p = pers(l.cible_id); return p && { n: p.numero_personnel || '—', t: p.nom, s: 'personne', d: '' }; }
      if (l.type_cible === 'objet') return itObjet(objetReg(l.cible_id), 'objet du registre');
      if (l.type_cible === 'action') return itAction(action(l.cible_id), 'action');
      return { n: '—', t: TYPES_LIEN_DEC[l.type_cible] || l.type_cible, s: '', d: '' };
    };
    return {
      genre: 'Décision du Centre', numero: d.numero, titre: d.titre, sous: [jour(d.date_decision), STATUTS_DEC[d.statut]?.[0]].filter(Boolean).join(' · '),
      champs: [['Date de décision', jour(d.date_decision)], ['Statut', STATUTS_DEC[d.statut]?.[0] || d.statut], ['Portée', lib(PORTEES, d.portee)],
        ['Remplace', remplace ? `${remplace.numero} · ${remplace.titre}` : ''], ['Remplacée par', par ? `${par.numero} · ${par.titre}` : ''], ['Signée par', nomP(d.signe_par)],
        ['Note source', d.note_id && note(d.note_id) ? avecNumero('notes', note(d.note_id), note(d.note_id).titre) : ''], ['Annulée le', d.annulee_le ? moment(d.annulee_le) : '']],
      blocs: [{ t: 'texte', titre: 'Justification', v: d.justification }, { t: 'texte', titre: 'Motif d’annulation', v: d.motif_annulation },
        lies('Éléments liés', (S.decisionsLiens || []).filter(l => l.decision_id === d.id).map(cible)), historique(d)],
    };
  }
  async function ficheBac(id) {
    const [b, h] = await Promise.all([sb.from('bacs_sable').select('*').eq('id', id).maybeSingle(), sb.from('bacs_sable_historique').select('*').eq('bac_id', id).order('debut', { ascending: false })]);
    const x = b.data; if (!x) return null;
    return {
      genre: 'Bac à sable', numero: numero('bacs_sable', x), titre: x.nom, sous: x.actif === false ? 'Inactif' : '',
      champs: [['Propriétaire', nomP(x.proprietaire_id)], ['Depuis', jour(x.depuis)], ['Actif', ouiNon(x.actif !== false)], ['Mots-clés', liste(x.mots_cles)]],
      blocs: [{ t: 'texte', titre: 'Description et périmètre', v: x.description },
        { t: 'table', titre: 'Propriétaires précédents', colonnes: [{ l: 'Propriétaire', w: 3 }, { l: 'Début', w: 1.3 }, { l: 'Fin', w: 1.3 }], lignes: (h.data || []).map(r => [r.proprietaire_nom || nomP(r.proprietaire_id), jour(r.debut), jour(r.fin)]) },
        historique(x)],
    };
  }
  function ficheExceptionHoraire(id) {
    const x = parId(S.horExceptions || [], id); if (!x) return null;
    return {
      genre: 'Exception d’horaire', numero: x.numero || '', titre: `${TYPES_HORAIRE[x.type] || x.type || 'Exception'} · ${noms(x.personne_ids)}`,
      sous: x.au && x.au !== x.du ? `Du ${jour(x.du)} au ${jour(x.au)}` : jour(x.du),
      champs: [['Personne(s)', noms(x.personne_ids)], ['Type', TYPES_HORAIRE[x.type] || x.type], ['Du', jour(x.du)], ['Au', jour(x.au)], ['Heures', x.debut ? `${hhmm(x.debut)}${x.fin ? ' – ' + hhmm(x.fin) : ''}` : ''], ['Lieu', x.lieu]],
      blocs: [{ t: 'texte', titre: 'Note', v: x.note }, historique(x)],
    };
  }

  /* =====================================================================
     8. SST (demandes, enquêtes, cadenassage, fiches de cadenassage, comité)
     ===================================================================== */
  const T = LIBELLES_SST;
  const tableSuivis = suivis => ({ t: 'table', titre: 'Suivis', colonnes: [{ l: 'Date', w: 1.2 }, { l: 'Avancement', w: 5 }],
    lignes: Object.values(suivis || {}).filter(s => s?.note).sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(s => [jour(s.date), s.note]) });
  function ficheSstDemande(id) {
    const d = parId(S.sstDemandes || [], id); if (!d) return null;
    const src = d.source_type === 'enquete' ? parId(S.sstEnquetes || [], d.source_id)?.numero : d.source_type === 'comite' ? parId(S.sstReunions || [], d.source_id)?.numero : '';
    const epi = d.epi && typeof d.epi === 'object' ? Object.entries(d.epi).filter(([, v]) => v != null && v !== '' && v !== false).map(([k, v]) => [k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' '), Array.isArray(v) ? liste(v) : typeof v === 'object' ? JSON.stringify(v) : v === true ? 'Oui' : String(v)]) : [];
    return {
      genre: `SST · ${T.DTYPE[d.type]?.l || 'Demande'}`, numero: d.numero, titre: d.titre, sous: [T.PRIO[d.priorite]?.l && `Priorité ${T.PRIO[d.priorite].l.toLowerCase()}`, T.DST[d.statut]?.l].filter(Boolean).join(' · '),
      champs: [['Type', T.DTYPE[d.type]?.l], ['Priorité', T.PRIO[d.priorite]?.l], ['Statut', T.DST[d.statut]?.l || d.statut], ['Responsable', nomP(d.responsable_id)], ['Échéance', jour(d.echeance)],
        ['Secteur', d.zone], ['Source', [T.SRC[d.source_type] || d.source_type, src].filter(Boolean).join(' · ')], ['Hiérarchie des mesures', T.NIVEAU[d.niveau] || d.niveau],
        ['Complétée le', jour(d.complete_le)], ['Action liée', libAction(d.action_id)]],
      blocs: [{ t: 'texte', titre: 'Description', v: d.description }, fixe('Demande d’EPI', epi), { t: 'texte', titre: 'Résolution', v: d.resolution }, tableSuivis(d.suivis),
        { t: 'table', titre: 'Historique', colonnes: [{ l: 'Quand', w: 1.8 }, { l: 'Événement', w: 5 }], lignes: (d.historique || []).map(h => [moment(h.le), h.msg || '']) }],
    };
  }
  function ficheSstEnquete(id) {
    const e = parId(S.sstEnquetes || [], id); if (!e) return null;
    const faits = e.faits || [], num = {}; faits.forEach((f, i) => { num[f.id] = 'F' + (i + 1); });
    const mcs = (S.sstDemandes || []).filter(d => d.source_type === 'enquete' && d.source_id === e.id);
    return {
      genre: 'SST · Enquête', numero: e.numero, titre: e.titre || 'Événement', sous: [T.GRAV[e.gravite]?.l, T.ENQ_ST[e.statut]?.l, `${jour(e.date_evenement)}${e.heure ? ', ' + hhmm(e.heure) : ''}`].filter(Boolean).join(' · '),
      champs: [['Gravité', T.GRAV[e.gravite]?.l], ['Statut', T.ENQ_ST[e.statut]?.l], ['Date et heure', `${jour(e.date_evenement)}${e.heure ? ', ' + hhmm(e.heure) : ''}`], ['Secteur', e.zone], ['Lieu précis', e.lieu],
        ['Personne(s) impliquée(s)', noms(e.personne_ids)], ['Poste / tâche', e.poste], ['Siège de la lésion', e.siege], ['Nature de la lésion', e.nature], ['N° de produit', e.produit],
        ['Jours perdus', e.jours_perdus != null ? String(e.jours_perdus) : ''], ['Témoins', noms(e.temoin_ids)], ['Enquêteurs', noms(e.enqueteur_ids)]],
      blocs: [{ t: 'texte', titre: 'Description', v: e.description },
        { t: 'table', titre: 'Arbre des causes (faits)', colonnes: [{ l: 'Fait', w: 0.6, mono: true }, { l: 'Description', w: 4 }, { l: 'Type', w: 1.4 }, { l: 'Causé par', w: 1.2 }],
          lignes: faits.map(f => [num[f.id], f.texte || '', f.final ? 'Ce qui est arrivé' : f.type === 'inhabituel' ? 'Différent de d’habitude' : 'Comme d’habitude', liste((f.causes || []).map(x => num[x]))]),
          note: faits.length ? 'Lecture : chaque fait est causé par les faits de la dernière colonne; on remonte de « ce qui est arrivé » vers ses causes.' : '' },
        lies('Mesures correctives', mcs.map(d => ({ n: d.numero, t: d.titre, s: T.DST[d.statut]?.l || d.statut, d: jour(d.echeance) }))),
        { t: 'texte', titre: 'Conclusion', v: e.conclusion }, historique(e)],
    };
  }
  function ficheSstCad(id) {
    const x = parId(S.sstCads || [], id); if (!x) return null;
    return {
      genre: 'SST · Cadenassage', numero: x.numero, titre: x.equipement, sous: `${moment(x.debut)}${x.fin ? ' → ' + moment(x.fin) : ''} · ${x.statut === 'termine' ? 'Terminé' : 'En cours'}`,
      champs: [['Équipement', x.equipement], ['Code', x.code], ['Secteur', x.secteur], ['Motif', x.motif], ['Responsable', nomP(x.responsable_id)], ['Statut', x.statut === 'termine' ? 'Terminé' : 'En cours'],
        ['Début', moment(x.debut)], ['Fin', moment(x.fin)], ['Absence d’énergie', x.verif?.fait ? `Vérifiée ${moment(x.verif.le)}${x.verif.methode ? ' — ' + x.verif.methode : ''}` : ''],
        ['Remise en service', x.remise ? `Vérifiée ${moment(x.remise.le)}` : '']],
      blocs: [{ t: 'texte', titre: 'Travaux', v: x.travaux },
        { t: 'md', titre: 'Points de coupure cadenassés', v: (x.points || []).map(p => `- [${p.fait === false ? ' ' : 'x'}] ${p.l}`).join('\n') },
        { t: 'table', titre: 'Cadenas', colonnes: [{ l: 'Intervenant', w: 2.2 }, { l: 'N° cadenas', w: 1 }, { l: 'Posé', w: 1.7 }, { l: 'Retiré', w: 2.6 }],
          lignes: (x.cadenas || []).map(k => [k.personne_id ? nomP(k.personne_id) : k.nom || '', k.numero || '', moment(k.pose), k.retire ? `${moment(k.retire)}${k.force ? ` · retrait forcé (${k.force.motif || ''}; autorisé par ${k.force.autorise || ''})` : ''}` : 'Posé']) },
        { t: 'texte', titre: 'Notes', v: x.notes }],
    };
  }
  function ficheSstFiche(id) {
    const x = parId(S.sstFiches || [], id); if (!x) return null;
    const reg = (S.sstCads || []).filter(k => k.fiche_id === x.id).sort((a, b) => (b.debut || '').localeCompare(a.debut || ''));
    return {
      genre: 'SST · Fiche de cadenassage', numero: x.code || '', titre: x.equipement, sous: x.secteur || '',
      champs: [['Équipement', x.equipement], ['Code', x.code], ['Secteur', x.secteur], ['Sources d’énergie', liste((x.energies || []).map(k => T.ENERGIES[k] || k)), { large: true }], ['EPI requis', x.epi], ['Révisée le', jour(x.revise)], ['Active', ouiNon(x.actif !== false)]],
      blocs: [{ t: 'liste', titre: 'Points de coupure', items: x.points || [] }, { t: 'texte', titre: 'Étapes', v: x.etapes },
        lies('Registre des cadenassages', reg.map(k => ({ n: k.numero, t: k.motif || k.travaux || '', s: k.statut === 'termine' ? 'Terminé' : 'En cours', d: moment(k.debut) })))],
    };
  }
  function ficheSstReunion(id) {
    const r = parId(S.sstReunions || [], id); if (!r) return null;
    const odj = Array.isArray(r.odj) ? r.odj : [];
    const ids = [...new Set([...(r.convoque_ids || []), ...(S.sstMembres || []).filter(m => m.actif !== false).map(m => m.personne_id)])];
    const role = pid => { const m = (S.sstMembres || []).find(x => x.personne_id === pid); return m ? [T.PARTIE[m.partie], m.role].filter(Boolean).join(' · ') : 'Invité'; };
    const points = odj.map((p, i) => {
      const acts = (S.sstDemandes || []).filter(d => d.source_type === 'comite' && d.source_id === r.id && d.source_point === p.id);
      const md = [...(p.points || []).map(x => `- ${x}`), p.notes ? `\n**Discussion :**\n${p.notes}` : '', p.decisions ? `\n**Décision :** ${p.decisions}` : '',
        ...acts.map(d => `- **${d.numero}** ${d.titre} (${T.DST[d.statut]?.l || d.statut}${d.echeance ? ', échéance ' + jour(d.echeance) : ''})`)].filter(Boolean).join('\n');
      return { t: 'md', titre: `${i + 1}. ${p.titre}${p.reporte ? ' (reporté au prochain comité)' : ''}`, v: md || '_Aucune note._' };
    });
    return {
      genre: 'SST · Comité', numero: r.numero, titre: `Comité SST · ${jour(r.date)}${r.heure ? ' · ' + hhmm(r.heure) : ''}`, sous: [r.lieu, r.periode_debut && `Période du ${jour(r.periode_debut)} au ${jour(r.periode_fin || r.date)}`].filter(Boolean).join(' · '),
      champs: [['Date', jour(r.date)], ['Heure', hhmm(r.heure)], ['Lieu', r.lieu], ['Statut', { cloturee: 'Clôturée', convoquee: 'Convoquée', planifiee: 'Planifiée' }[r.statut] || r.statut],
        ['Prochaine rencontre', r.prochaine ? `${jour(r.prochaine)}${r.prochaine_heure ? ' · ' + hhmm(r.prochaine_heure) : ''}${r.prochaine_lieu ? ' · ' + r.prochaine_lieu : ''}` : '']],
      blocs: [{ t: 'table', titre: 'Présences', colonnes: [{ l: 'Nom', w: 2.4 }, { l: 'Rôle', w: 2.6 }, { l: 'Présence', w: 1.2 }], lignes: ids.map(pid => [nomP(pid), role(pid), T.PRES[r.presences?.[pid]]?.l || '—']) },
        { t: 'section', titre: 'Ordre du jour et procès-verbal' }, ...points, { t: 'texte', titre: 'Notes', v: r.notes }],
    };
  }

  /* =====================================================================
     9. FICHES GÉNÉRIQUES (modules.js, gestion.js)
     ===================================================================== */
  const GENRES = { vehicules: 'Véhicule', entretiens: 'Entretien', interventions: 'Intervention', livres: 'Livre', achats: 'Achat', abonnements: 'Abonnement', trajets: 'Trajet', routines: 'Routine',
    livrables: 'Livrable', risques: 'Risque', bloquants: 'Bloquant', decisions_a_prendre: 'Décision à prendre', demandes_changement: 'Demande de changement', lecons: 'Leçon apprise', hypotheses: 'Hypothèse' };
  const LISTES_S = { vehicules: 'vehicules', entretiens: 'entretiens', interventions: 'interventions', livres: 'livres', achats: 'achats', abonnements: 'abonnements', trajets: 'trajets', routines: 'routines',
    livrables: 'livrables', risques: 'risques', bloquants: 'bloquants', decisions_a_prendre: 'dap', demandes_changement: 'dmc', lecons: 'lecons', hypotheses: 'hypotheses' };
  function valeurChamp(f, v) {
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '';
    const opts = () => { try { return typeof f.o === 'function' ? f.o() : f.o || []; } catch { return []; } };
    switch (f.t) {
      case 'bool': return ouiNon(!!v);
      case 'date': return jour(v);
      case 'datetime': return moment(v);
      case 'number': return /\$/.test(f.l || '') ? argent(v) : /ann[ée]e|n°|numéro|code|rang|position/i.test(f.l || '') ? String(v) : nombre(v); // 2019, pas « 2 019 »
      case 'select': return lib(opts(), v);
      case 'ref': { const x = opts().find(o => o.id === v); return x ? (x.ref != null && x.titre ? avecNumero('projets', x, x.titre) : x[f.lib || 'nom'] ?? '') : ''; }
      case 'personne': return nomP(v);
      case 'multi': case 'cases': return liste((Array.isArray(v) ? v : [v]).map(x => lib(opts(), x)));
      case 'tags': return liste(v);
      default: return Array.isArray(v) ? liste(v) : String(v);
    }
  }
  const LIES_GENERIQUES = {
    vehicules: x => [
      { t: 'table', titre: 'Entretiens', colonnes: [{ l: 'Entretien', w: 3 }, { l: 'Catégorie', w: 1.5 }, { l: 'Mois prévus', w: 1.5 }, { l: 'Actif', w: 0.8 }],
        lignes: (S.entretiens || []).filter(e => e.vehicule_id === x.id).map(e => [e.entretien, e.categorie || '', liste(e.mois_prevus), ouiNon(e.actif !== false)]) },
      lies('Interventions', (S.interventions || []).filter(i => i.vehicule_id === x.id).sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(i => ({ n: numero('interventions', i), t: i.titre || '', s: [i.statut, i.kilometrage != null ? nombre(i.kilometrage) + ' km' : '', argent(i.cout_cad)].filter(Boolean).join(' · '), d: jour(i.date) }))),
      lies('Au registre', (S.regObjets || []).filter(o => o.source_table === 'vehicules' && o.source_id === x.id).map(o => itObjet(o, 'fiche miroir'))),
    ],
    interventions: x => [
      lies('Entretiens couverts', (S.intEnt || []).filter(l => l.intervention_id === x.id).map(l => { const e = parId(S.entretiens || [], l.entretien_id); return e && { n: '—', t: e.entretien, s: e.categorie || '', d: '' }; })),
    ],
    livres: x => [lies('Au registre', (S.regObjets || []).filter(o => o.source_table === 'livres' && o.source_id === x.id).map(o => itObjet(o, 'fiche miroir')))],
    achats: x => [lies('Au registre', (S.regObjets || []).filter(o => o.source_table === 'achats' && o.source_id === x.id).map(o => itObjet(o, 'fiche miroir')))],
    livrables: x => [
      lies('Tâches du livrable', (S.actions || []).filter(a => a.livrable_id === x.id).map(a => itAction(a))),
      { t: 'table', titre: 'RACI', colonnes: [{ l: 'Lettre', w: 0.8 }, { l: 'Personnes', w: 5 }], lignes: ['R', 'A', 'C', 'I'].map(k => [k, noms((S.raci || []).filter(r => r.livrable_id === x.id && r.lettre === k).map(r => r.personne_id))]).filter(r => r[1]) },
    ],
    bloquants: x => [lies('Tâches et livrables bloqués', (S.bloquantsLiens || []).filter(l => l.bloquant_id === x.id).map(l => l.action_id ? itAction(action(l.action_id)) : livrable(l.livrable_id) ? { n: numero('livrables', livrable(l.livrable_id)), t: livrable(l.livrable_id).titre, s: 'livrable', d: '' } : null))],
    risques: x => [x.bloquant_id ? lies('Devenu bloquant', [parId(S.bloquants || [], x.bloquant_id)].filter(Boolean).map(b => ({ n: numero('bloquants', b), t: b.titre, s: b.leve_le ? 'levé' : 'ouvert', d: jour(b.ouvert_le) }))) : null],
    decisions_a_prendre: x => [x.decision_id ? lies('Décision', [itDecision(parId(S.decisions || [], x.decision_id))]) : null],
    demandes_changement: x => [x.decision_id ? lies('Décision', [itDecision(parId(S.decisions || [], x.decision_id))]) : null],
  };
  function ficheGenerique(table, id) {
    const m = champsMemorises(table, id); if (!m) return null;
    const frais = LISTES_S[table] ? parId(S[LISTES_S[table]] || [], id) : null;
    const x = { ...m.ligne, ...(frais || {}) };
    const champs = [], blocs = [];
    let titreSection = null, grille = champs;
    const textes = [];
    for (const f of (m.champs || []).filter(Boolean)) {
      if (f.section) { if (textes.length) { blocs.push(...textes.splice(0)); } titreSection = f.section; grille = []; blocs.push(fixe(titreSection, grille)); continue; }
      if (!f.k || f.html) continue;
      const v = valeurChamp(f, x[f.k]);
      if (!v) continue;
      const lbl = String(f.l || f.k).replace(/\s*\*$/, '');
      if (f.t === 'textarea') textes.push({ t: 'texte', titre: lbl, v });
      else grille.push([lbl, v, v.length > 70 ? { large: true } : undefined]);
    }
    blocs.push(...textes);
    const p = projet(x.projet_id);
    const titre = x.titre || x.nom || x.item || x.entretien || x.question || x.enonce || (x.texte ? String(x.texte).slice(0, 80) : '') || m.titre;
    return {
      // Véhicule : pas de numéro de ticket; on reprend le numéro de sa fiche miroir au registre (VEH-999-001).
      genre: GENRES[table] || m.titre || 'Fiche', numero: numero(table, x) || (S.regObjets || []).find(o => o.source_table === table && o.source_id === x.id)?.numero_enregistrement || '', titre,
      sous: p ? libProjet(p.id) : x.vehicule_id ? parId(S.vehicules || [], x.vehicule_id)?.nom || '' : '',
      champs, blocs: [...blocs, ...(LIES_GENERIQUES[table]?.(x) || []), historique(x)],
    };
  }

  /* =====================================================================
     10. EXPORT
     ===================================================================== */
  const FICHES = {
    actions: ficheAction, notes: ficheNote, projets: ficheProjet, registre_objets: ficheObjet, personnes: fichePersonne, compagnie: ficheCompagnie,
    decisions: ficheDecision, bacs_sable: ficheBac, horaires_exceptions: ficheExceptionHoraire,
    sst_demandes: ficheSstDemande, sst_enquetes: ficheSstEnquete, sst_cadenassages: ficheSstCad, sst_fiches_cad: ficheSstFiche, sst_reunions: ficheSstReunion,
  };
  async function exporter(kind, id, avecCentre) {
    try {
      const f = FICHES[kind] || (champsMemorises(kind, id) ? x => ficheGenerique(kind, x) : null);
      if (!f) { toast('PDF non disponible pour cette fiche.'); return; }
      const spec = await f(id);
      if (!spec) { toast('Fiche introuvable : enregistre-la d’abord, puis relance le PDF.'); return; }
      spec.acte_id = spec.acte_id || (/^[0-9a-f-]{36}$/i.test(id) ? id : null);
      const maintenant = new Date();
      const r = await produirePdf(spec, { centre: avecCentre, quand: moment(maintenant), dateSceau: cle(maintenant), signataire: centre(), sb, S });
      toast(!avecCentre ? `PDF téléchargé : ${r.fichier}` : r.consigne ? `PDF téléchargé et consigné : ${r.fichier}` : `PDF téléchargé, mais l’apposition n’a pas été consignée : ${r.erreur || 'erreur inconnue'}`);
    } catch (e) {
      console.error(e);
      toast('PDF impossible : ' + (e?.message || e));
    }
  }
  brancherBoutonsPdf(exporter);
  return { exporter, FICHES, ficheGenerique };
}
