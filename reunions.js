import { tk, numero, avecNumero, lireNumero } from './tickets.js'; // lot 22 : numéros de tickets
import { imprimerHtml } from './lot15.js';
// ORBITE · Lot 34 : réunions structurées (migration supabase/migrations/20261212_gestion_projet.sql).
//
// Une réunion = un événement EVT de l’agenda + une ligne de `reunions` (type, série, projet, statut, résumé validé).
//   1. Préparer : type (mêlée d’équipe, revue de projet / comité, rétro, tête-à-tête, libre), série, projet, participants;
//      ordre du jour généré à partir des registres (suivis de la dernière fois, bloquants, décisions à prendre…).
//   2. Résumé Plaud : Plaud enregistre; son résumé, produit avec un des modèles ci-dessous, est collé ici.
//   3. Valider : ORBITE lit le résumé SANS IA (format fixe) et propose chaque élément; rien n’est créé avant « Créer ».
//   4. PDF récapitulatif sobre (impression du navigateur), pour les collègues.
// ORBITE ne garde que le résumé validé; la transcription complète reste dans Plaud.

export const TYPES_REUNION = { melee: 'Mêlée d’équipe', revue: 'Revue de projet / comité', retro: 'Rétro', tete: 'Tête-à-tête', libre: 'Rencontre libre' };

// Modèles de résumé à créer dans l’app Plaud (un par type). Le format est lu tel quel par ORBITE.
const ENTETE_MODELE = `Rédige le résumé en français, avec exactement ces sections, dans cet ordre et avec ce format.
N’invente rien : si une section est vide, écris « - Aucun ».
Utilise les noms des personnes tels que prononcés. Une ligne par élément, qui commence par « - ».
Les dates au format AAAA-MM-JJ. Les numéros prononcés (ex. TCH-0412, BLQ-0007) sont recopiés tels quels.`;
export const MODELES_PLAUD = {
  revue: `${ENTETE_MODELE}

## Participants
- Nom

## Décisions
- Décision prise (tranchée par Nom)

## Actions
- [ ] Quoi — responsable : Nom — échéance : AAAA-MM-JJ ou « non précisée »

## Bloquants
- Ce qui bloque — attendu de : Nom ou compagnie

## Risques
- Risque évoqué — impact selon les échanges

## Sujets reportés
- Sujet

## Suivis mentionnés
- Numéro (ex. TCH-0412) ou description — fait / reporté / annulé`,
  melee: `${ENTETE_MODELE}

## Participants
- Nom

## Tour de table
- Nom — fait : … — à faire : … — bloquant : … (ou « aucun »)

## Bloquants
- Ce qui bloque — attendu de : Nom ou compagnie

## Suivis mentionnés
- Numéro (ex. TCH-0412) ou description — fait / reporté / annulé`,
  retro: `${ENTETE_MODELE}

## Participants
- Nom

## Ce qui marche
- Constat

## Ce qui coince
- Constat

## À essayer
- [ ] Amélioration à essayer — responsable : Nom — échéance : AAAA-MM-JJ ou « non précisée »`,
  tete: `${ENTETE_MODELE}

## Participant
- Nom

## Ce que je dois
- [ ] Quoi — échéance : AAAA-MM-JJ ou « non précisée »

## Ce qu’on me doit
- [ ] Quoi — échéance : AAAA-MM-JJ ou « non précisée »

## Décisions
- Décision prise (tranchée par Nom)

## Sujets reportés
- Sujet`,
};

const LIB_SECTIONS = { participants: 'Participants', decisions: 'Décisions', actions: 'Actions', bloquants: 'Bloquants', risques: 'Risques', reportes: 'Sujets reportés', suivis: 'Suivis mentionnés', tour: 'Tour de table', marche: 'Ce qui marche', coince: 'Ce qui coince', essayer: 'À essayer', 'je-dois': 'Ce que je dois', 'on-me-doit': 'Ce qu’on me doit' };
const LIB_PROP = { participant: 'Participant', decision: 'Décision', tache: 'Tâche', delegation: 'Délégation', promesse: 'Promesse', bloquant: 'Bloquant', risque: 'Risque', reporte: 'Reporté', suivi: 'Suivi', lecon: 'Leçon' };

export function installerReunions(c) {
  const { sb, S, esc, toast, parId, dialogue, rafraichir, aujourdhui, plusJours, jourDate } = c;
  const rendre = () => c.rendre();
  const actif = () => Array.isArray(S.reunions) && Array.isArray(S.series);
  const G = () => c.G();
  const norm = t => (t || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
  const pers = id => parId(S.personnes || [], id);
  const nomP = id => pers(id)?.nom || '';
  const moiId = () => (S.personnes || []).find(p => p.est_titulaire)?.id || null;
  const jourDe = iso => iso ? c.cleJour(iso) : null;
  const courtD = cle => cle ? jourDate(cle) : '';
  const ecartJours = (de, a) => Math.round((new Date(a + 'T12:00:00Z') - new Date(de + 'T12:00:00Z')) / 864e5);
  const projet = id => parId(S.projets || [], id);
  const reunionDe = a => (S.reunions || []).find(r => r.action_id === a.id);
  const serieSuggeree = a => (S.series || []).find(s => s.actif && norm(s.titre) === norm(a.titre));
  const dateEvt = a => jourDe(a.planifie_debut) || a.echeance || aujourdhui();
  const finEvt = a => new Date(a.planifie_fin || a.planifie_debut || (dateEvt(a) + 'T23:59:00')).getTime();
  const personnesActives = () => (S.personnes || []).filter(p => p.actif !== false).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const optsListe = (liste, val, lib = 'nom') => '<option value="">—</option>' + liste.map(x => `<option value="${esc(x.id)}" ${x.id === val ? 'selected' : ''}>${esc(typeof lib === 'function' ? lib(x) : x[lib])}</option>`).join('');
  const bloc = (titre, nb, corps, outils = '') => `<section class="bloc"><header><h2>${titre}${nb != null ? ` <span class="nb">${nb}</span>` : ''}</h2>${outils}</header>${corps}</section>`;
  const vide = t => `<div class="vide">${esc(t)}</div>`;
  const colonnePromis = () => (S.actions || []).some(a => 'promis_a_id' in a);

  /* ================= Réunion précédente, suivis, reportés ================= */
  function precedente(a, serieId) {
    if (!serieId) return null;
    const d = a.planifie_debut || dateEvt(a);
    return (S.reunions || []).filter(r => r.serie_id === serieId && r.action_id !== a.id && r.statut === 'traitee')
      .map(r => ({ r, a: parId(S.actions, r.action_id) })).filter(x => x.a && (x.a.planifie_debut || dateEvt(x.a)) < d)
      .sort((x, y) => (y.a.planifie_debut || '').localeCompare(x.a.planifie_debut || ''))[0] || null;
  }
  const elementsDe = rid => (S.reunionsElements || []).filter(e => e.reunion_id === rid);
  function suivisOuverts(prec) {
    if (!prec) return [];
    return elementsDe(prec.r.id).filter(e => ['tache', 'delegation', 'promesse'].includes(e.type) && e.cible_id).map(e => parId(S.actions, e.cible_id)).filter(x => x && c.ouvert(x));
  }
  function reportesEnAttente(serieId, a) {
    if (!serieId) return [];
    return (S.reunions || []).filter(r => r.serie_id === serieId && r.action_id !== a.id).flatMap(r => elementsDe(r.id).filter(e => e.type === 'reporte' && !e.repris));
  }

  /* ================= Ordre du jour généré ================= */
  function ordreDuJour({ a, type, projetId, serieId, participants }) {
    const auj = aujourdhui(), d = dateEvt(a), p = projetId && projet(projetId), g = G();
    const sections = [];
    const prec = precedente(a, serieId);
    const suivis = suivisOuverts(prec), reportes = reportesEnAttente(serieId, a);
    const qui = x => x.en_attente_de_id ? nomP(x.en_attente_de_id) : x.delegue_a_id ? nomP(x.delegue_a_id) : x.promis_a_id ? `moi → ${nomP(x.promis_a_id)}` : 'moi';
    sections.push({ t: `Suivis de la dernière fois${prec ? ` (${courtD(dateEvt(prec.a))})` : ''}`, items: [...suivis.map(x => `${avecNumero('actions', x, x.titre)} — ${qui(x)}${x.echeance ? ` — échéance ${courtD(x.echeance)}${x.echeance < auj ? ' (en retard)' : ''}` : ''}`), ...reportes.map(e => `Reporté : ${e.libelle}`)] });
    const age = x => ecartJours(jourDe(x.statut_depuis || x.maj_le || x.cree_le), auj);
    if (type === 'melee') {
      const acts = p ? (S.actions || []).filter(x => x.projet_id === p.id && c.ouvert(x) && x.type === 'Tâche') : (S.actions || []).filter(x => c.ouvert(x) && x.type === 'Tâche' && (participants || []).some(id => [x.delegue_a_id, x.en_attente_de_id].includes(id)));
      const lib = x => `${avecNumero('actions', x, x.titre)} — ${age(x)} j${x.en_attente_de_id || x.delegue_a_id ? ' — ' + qui(x) : ''}`;
      sections.push({ t: 'Presque fini (En cours)', items: acts.filter(x => x.statut === 'En cours').sort((x, y) => age(y) - age(x)).map(lib) });
      sections.push({ t: 'Bloqué ou en attente', items: acts.filter(x => ['Bloqué', 'En attente'].includes(x.statut)).map(lib) });
      sections.push({ t: `Vieillit (7 jours ou plus sans bouger)`, items: acts.filter(x => !['En cours', 'Bloqué', 'En attente'].includes(x.statut) && age(x) >= 7).map(lib) });
    }
    if (type === 'revue' && p) {
      const pt = (S.points || []).filter(x => x.projet_id === p.id && x.meteo).sort((x, y) => y.semaine.localeCompare(x.semaine))[0];
      sections.push({ t: 'Météo', items: [pt ? `${{ vert: '🟢 Sur la bonne voie', jaune: '🟡 À surveiller', rouge: '🔴 En difficulté' }[pt.meteo]} (point du ${courtD(pt.semaine)})` : 'Pas de point du lundi récent.',
        ...(g?.actif() ? Object.entries(g.axes(p)).filter(([, x]) => ['risque', 'ko'].includes(x.e)).map(([k, x]) => `${{ delai: 'Délai', budget: 'Budget', perimetre: 'Périmètre', risques: 'Risques', ressources: 'Ressources' }[k]} : ${x.t}`) : [])] });
      sections.push({ t: 'Jalons des 2 prochaines semaines', items: (S.actions || []).filter(x => x.projet_id === p.id && x.type === 'Jalon' && c.ouvert(x) && (x.echeance || jourDe(x.planifie_debut) || '9') <= plusJours(d, 14)).map(x => `${avecNumero('actions', x, x.titre)} — ${courtD(x.echeance || jourDe(x.planifie_debut))}`) });
      if (g?.actif()) {
        sections.push({ t: 'Bloquants ouverts', items: g.bloquantsOuverts(p.id).map(b => `${avecNumero('bloquants', b, b.titre)} — attendu de ${b.attendu_de_moi ? 'moi' : nomP(b.attendu_de_id) || '—'} — ${ecartJours(b.ouvert_le, auj)} j`) });
        sections.push({ t: 'Décisions à prendre', items: g.dapEnAttente(p.id).map(x => `${x.question}${x.tranche_par_id ? ` — tranche : ${nomP(x.tranche_par_id)}` : ''}${x.date_limite ? ` — avant le ${courtD(x.date_limite)}` : ''}`) });
        sections.push({ t: 'Risques à revoir', items: g.risquesOuverts(p.id).filter(r => (r.revue_le && r.revue_le <= plusJours(d, 7)) || r.score >= g.SEUILS.risqueEleve).map(r => `${avecNumero('risques', r, r.titre)} — score ${r.score}${r.revue_le ? ` — revue ${courtD(r.revue_le)}` : ''}`) });
        sections.push({ t: 'Demandes de changement', items: g.de('dmc', p.id).filter(x => x.statut === 'soumise').map(x => `${numero('demandes_changement', x)} — ${x.objet} : ${x.avant || '—'} → ${x.apres || '—'}`) });
      }
    }
    if (type === 'retro') {
      const derniereRetro = (S.reunions || []).filter(r => r.type === 'retro' && r.statut === 'traitee' && r.action_id !== a.id && (!serieId || r.serie_id === serieId)).map(r => parId(S.actions, r.action_id)).filter(Boolean).map(dateEvt).filter(x => x < d).sort().pop();
      const depuis = derniereRetro || plusJours(d, -30);
      const faits = (S.actions || []).filter(x => (!p || x.projet_id === p.id) && x.statut === 'Terminé' && x.realisee_le && jourDe(x.realisee_le) >= depuis && x.type === 'Tâche');
      sections.push({ t: `Depuis ${derniereRetro ? 'la dernière rétro' : '30 jours'} (${courtD(depuis)})`, items: [`${faits.length} tâche${faits.length > 1 ? 's' : ''} terminée${faits.length > 1 ? 's' : ''}`,
        ...(g?.actif() ? (S.bloquants || []).filter(b => (!p || b.projet_id === p.id) && b.leve_le && b.leve_le >= depuis).map(b => `Levé : ${avecNumero('bloquants', b, b.titre)} (${ecartJours(b.ouvert_le, b.leve_le)} j)`) : [])] });
      sections.push({ t: 'Trois questions', items: ['Ce qui marche ?', 'Ce qui coince ?', 'Quoi essayer d’ici la prochaine rétro ?'] });
    }
    if (type === 'tete') {
      const autre = (participants || []).find(id => id !== moiId());
      if (autre) {
        sections.push({ t: `Ce que je dois à ${nomP(autre)}`, items: (S.actions || []).filter(x => c.ouvert(x) && x.promis_a_id === autre).map(x => `${avecNumero('actions', x, x.titre)}${x.echeance ? ` — ${courtD(x.echeance)}` : ''}`) });
        sections.push({ t: `Ce que ${nomP(autre)} me doit`, items: (S.actions || []).filter(x => c.ouvert(x) && (x.delegue_a_id === autre || x.en_attente_de_id === autre)).map(x => `${avecNumero('actions', x, x.titre)}${x.echeance ? ` — ${courtD(x.echeance)}` : ''}`) });
        if (g?.actif()) sections.push({ t: 'Décisions qu’il ou elle doit trancher', items: (S.dap || []).filter(x => x.statut === 'en_attente' && x.tranche_par_id === autre).map(x => `${x.question}${x.date_limite ? ` — avant le ${courtD(x.date_limite)}` : ''}`) });
      }
    }
    return sections;
  }
  const odjHtml = secs => secs.map(s => `<div class="re-odj-sec"><h4>${esc(s.t)}</h4>${s.items.length ? `<ul>${s.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '<p class="aide">Rien.</p>'}</div>`).join('');
  const odjTexte = (titre, secs) => [titre, '', ...secs.flatMap((s, k) => [`${k + 1}. ${s.t}`, ...(s.items.length ? s.items.map(i => `   - ${i}`) : ['   - Rien.']), ''])].join('\n');

  /* ================= Lecture du résumé Plaud (sans IA) ================= */
  const SECTIONS = {
    participants: 'participants', participant: 'participants', decisions: 'decisions', decision: 'decisions', actions: 'actions', action: 'actions',
    bloquants: 'bloquants', bloquant: 'bloquants', risques: 'risques', risque: 'risques', 'sujets reportes': 'reportes', 'sujet reporte': 'reportes', reportes: 'reportes',
    'suivis mentionnes': 'suivis', suivis: 'suivis', 'tour de table': 'tour', 'ce qui marche': 'marche', 'ce qui coince': 'coince', 'a essayer': 'essayer',
    'ce que je dois': 'je-dois', 'ce qu on me doit': 'on-me-doit', 'ce quon me doit': 'on-me-doit',
  };
  // Personne citée : correspondance exacte, partielle (prénom ou nom seul, une seule fiche), ou inconnue.
  function trouverPersonne(nom) {
    const n = norm(nom).replace(/[.:;,]+$/, '');
    if (!n) return { id: null, cert: null };
    const moi = pers(moiId());
    if (['moi', 'je'].includes(n) || (moi && norm(moi.nom) === n)) return { id: moiId(), cert: 'exacte', moi: true };
    const tous = (S.personnes || []).filter(p => p.actif !== false);
    const exact = tous.filter(p => norm(p.nom) === n);
    if (exact.length === 1) return { id: exact[0].id, cert: 'exacte', moi: exact[0].id === moiId() };
    const mots = n.split(' ');
    const partiels = tous.filter(p => { const pn = norm(p.nom).split(' '); return mots.every(m => pn.includes(m)) || pn.some(m => m.length > 2 && n === m); });
    if (partiels.length === 1) return { id: partiels[0].id, cert: 'partielle', moi: partiels[0].id === moiId() };
    return { id: null, cert: null, candidats: partiels.map(p => p.id) };
  }
  // « Quoi — responsable : X — échéance : 2026-12-11 » → { quoi, responsable, echeance, attendu, fait, afaire, bloquant }
  function decouper(ligne) {
    const t = ligne.replace(/^\s*[-*•]\s*/, '').replace(/^\[[ xX]?\]\s*/, '').trim();
    const morceaux = t.split(/\s+[—–]\s+|\s+-\s+(?=[\p{L} ’']+\s*:)/u);
    const r = { quoi: morceaux[0].trim() };
    morceaux.slice(1).forEach(m => {
      const k = /^([^:]+):\s*(.*)$/.exec(m);
      if (!k) { r.quoi += ' — ' + m; return; }
      const cle = norm(k[1]), val = k[2].trim().replace(/^«\s*|\s*»$/g, '');
      if (/responsable|qui/.test(cle)) r.responsable = val;
      else if (/echeance|date/.test(cle)) r.echeance = /^\d{4}-\d{2}-\d{2}$/.test(val) ? val : null;
      else if (/attendu/.test(cle)) r.attendu = val;
      else if (cle === 'fait') r.fait = val;
      else if (/a faire/.test(cle)) r.afaire = val;
      else if (/bloquant/.test(cle)) r.bloquant = val;
      else if (/impact/.test(cle)) r.impact = val;
      else r.quoi += ` — ${k[1].trim()} : ${val}`;
    });
    // « Quoi — fait » (suivis) : un état sans clé.
    const etat = /\s+[—–-]\s+(fait|fini|termin[ée]e?|report[ée]e?|annul[ée]e?)\s*\.?$/i.exec(t);
    if (etat) { r.etat = /^report/i.test(etat[1]) ? 'reporte' : /^annul/i.test(etat[1]) ? 'annule' : 'fait'; r.quoiSansEtat = t.slice(0, etat.index).trim(); }
    return r;
  }
  const estVide = l => /^(aucun|aucune|rien|n\/a|-)\.?$/i.test(norm(l.replace(/^\s*[-*•]\s*/, '').replace(/^\[[ xX]?\]\s*/, '')));
  const ressemble = (a, b) => { const A = new Set(norm(a).split(' ').filter(m => m.length > 3)), B = new Set(norm(b).split(' ').filter(m => m.length > 3)); if (!A.size || !B.size) return 0; let n = 0; A.forEach(m => { if (B.has(m)) n++; }); return n / Math.min(A.size, B.size); };

  function analyser(texte, ctx) {
    const props = [], g = G(), p = ctx.projetId && projet(ctx.projetId);
    let section = null, k = 0;
    const ajouter = o => props.push({ k: k++, choix: 'accepter', ...o });
    const reconnues = new Set();
    for (const brut of (texte || '').split(/\r?\n/)) {
      const ligne = brut.trim();
      if (!ligne) continue;
      const h = /^#{1,4}\s*(.+?)\s*:?\s*$/.exec(ligne);
      if (h) { section = SECTIONS[norm(h[1]).replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()] || null; if (section) reconnues.add(section); continue; }
      if (!section || !/^\s*[-*•]/.test(ligne) || estVide(ligne)) continue;
      const x = decouper(ligne);
      if (section === 'participants') { const t = trouverPersonne(x.quoi); ajouter({ type: 'participant', texte: x.quoi, personne_id: t.id, cert: t.cert }); continue; }
      if (section === 'decisions') {
        const m = /^(.*?)\s*\((?:tranch[ée]e?\s+par\s+)?([^)]*)\)\s*\.?$/i.exec(x.quoi);
        const titre = (m ? m[1] : x.quoi).trim(), par = m ? trouverPersonne(m[2]) : { id: null };
        const dap = g?.actif() && p ? g.dapEnAttente(p.id).map(d => ({ d, s: ressemble(d.question, titre) })).filter(o => o.s >= 0.5).sort((a, b) => b.s - a.s)[0]?.d : null;
        ajouter({ type: 'decision', texte: titre, titre, tranche_par_id: par.id, dap_id: dap?.id || '' }); continue;
      }
      if (['actions', 'essayer', 'je-dois', 'on-me-doit'].includes(section)) {
        let type, personne_id = null, cert = 'exacte';
        if (section === 'je-dois') { type = 'promesse'; personne_id = ctx.autre || null; }
        else if (section === 'on-me-doit') { type = 'delegation'; personne_id = ctx.autre || null; }
        else { const t = x.responsable ? trouverPersonne(x.responsable) : { id: moiId(), cert: 'exacte', moi: true }; personne_id = t.moi ? null : t.id; cert = t.cert; type = t.moi || (!t.id && !x.responsable) ? 'tache' : 'delegation'; if (!t.id && x.responsable) cert = null; }
        ajouter({ type, texte: x.quoi, titre: x.quoi, personne_id, cert, echeance: x.echeance || '', responsable: x.responsable || '', amelioration: section === 'essayer' }); continue;
      }
      if (section === 'tour') {
        const t = trouverPersonne(x.quoi);
        ajouter({ type: 'participant', texte: x.quoi, personne_id: t.id, cert: t.cert });
        if (x.afaire && !estVide('- ' + x.afaire)) ajouter({ type: t.moi ? 'tache' : 'delegation', texte: `${x.quoi} : ${x.afaire}`, titre: x.afaire, personne_id: t.moi ? null : t.id, cert: t.cert, echeance: '' });
        if (x.bloquant && !estVide('- ' + x.bloquant)) ajouter({ type: 'bloquant', texte: `${x.quoi} : ${x.bloquant}`, titre: x.bloquant, attendu_de_id: '', attendu_moi: false });
        continue;
      }
      if (section === 'bloquants') { const t = x.attendu ? trouverPersonne(x.attendu) : { id: null }; ajouter({ type: 'bloquant', texte: ligne.replace(/^\s*[-*•]\s*/, ''), titre: x.quoi, attendu_de_id: t.moi ? '' : t.id || '', attendu_moi: !!t.moi, cert: x.attendu ? t.cert : 'exacte', attendu_brut: x.attendu || '' }); continue; }
      if (section === 'risques') {
        const sem = g?.actif() && p ? g.risquesOuverts(p.id).map(r => ({ r, s: ressemble(r.titre, x.quoi) })).filter(o => o.s >= 0.5).sort((a, b) => b.s - a.s)[0]?.r : null;
        ajouter({ type: 'risque', texte: ligne.replace(/^\s*[-*•]\s*/, ''), titre: x.quoi, impact_txt: x.impact || '', risque_id: sem?.id || '', probabilite: '3', impact: '3' }); continue;
      }
      if (section === 'reportes') { ajouter({ type: 'reporte', texte: x.quoi, titre: x.quoi }); continue; }
      if (section === 'marche' || section === 'coince') { ajouter({ type: 'lecon', texte: x.quoi, titre: `${section === 'marche' ? 'Ce qui marche' : 'Ce qui coince'} : ${x.quoi}`, categorie: 'autre' }); continue; }
      if (section === 'suivis') {
        const quoi = x.quoiSansEtat || x.quoi, lu = /([A-Z]{3})-?\d+/i.test(quoi) ? lireNumero((/([A-Z]{3}-?\d{1,6})/i.exec(quoi) || [])[1]) : null;
        let cible = null, table = null;
        if (lu?.prefixe === 'BLQ') { cible = (S.bloquants || []).find(b => b.ref === lu.n); table = 'bloquants'; }
        else if (lu) { cible = (S.actions || []).find(a => a.ref === lu.n); table = 'actions'; }
        if (!cible) { const prec = suivisOuverts(precedente(ctx.a, ctx.serieId)); const s = prec.map(a => ({ a, s: ressemble(a.titre, quoi) })).filter(o => o.s >= 0.5).sort((a, b) => b.s - a.s)[0]; if (s) { cible = s.a; table = 'actions'; } }
        ajouter({ type: 'suivi', texte: ligne.replace(/^\s*[-*•]\s*/, ''), cible_table: table || 'actions', cible_id: cible?.id || '', etat: x.etat || 'reporte' });
      }
    }
    return { props, reconnues: [...reconnues] };
  }

  /* ================= Réunion : préparer, coller, valider, PDF ================= */
  function ouvrirReunion(a) {
    if (!actif()) return toast('Les réunions structurées demandent la migration 20261212_gestion_projet.sql.');
    let r = reunionDe(a);
    const serieS = !r && serieSuggeree(a);
    const etat = {
      type: r?.type || serieS?.type || (a.projet_id ? 'revue' : 'libre'),
      serieId: r?.serie_id || serieS?.id || '',
      projetId: r?.projet_id || serieS?.projet_id || a.projet_id || '',
      participants: r ? (S.reunionsPresences || []).filter(x => x.reunion_id === r.id).map(x => x.personne_id) : (serieS?.participants || []).slice(),
      etape: r?.statut === 'traitee' ? 'pdf' : r ? 'coller' : 'preparer',
      texte: '', props: null, reconnues: [],
    };
    const d = dialogue(`<form class="re-dialogue"><div class="tete-d"><h2>${tk('actions', a)}${esc(a.titre)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="gp-etapes" data-etapes></div><div class="corps" data-corps></div><div class="pied" data-pied></div></form>`, () => false);
    d.classList.add('gp-large');
    const corps = d.querySelector('[data-corps]'), pied = d.querySelector('[data-pied]');
    const ETAPES = [['preparer', '1 · Préparer'], ['coller', '2 · Résumé Plaud'], ['valider', '3 · Valider'], ['pdf', '4 · PDF récapitulatif']];
    const ctx = () => ({ a, type: etat.type, projetId: etat.projetId || null, serieId: etat.serieId || null, participants: etat.participants, autre: etat.participants.find(id => id !== moiId()) || null });
    function dessiner() {
      d.querySelector('[data-etapes]').innerHTML = `<ol>${ETAPES.map(([k, l]) => `<li class="${k === etat.etape ? 'actif' : ''}"><button type="button" class="btn discret" data-aller="${k}" ${k === 'valider' && !etat.props ? 'disabled' : ''} ${k === 'pdf' && r?.statut !== 'traitee' ? 'disabled' : ''}>${l}</button></li>`).join('')}</ol>`;
      corps.innerHTML = ({ preparer, coller, valider, pdf })[etat.etape]();
      pied.innerHTML = ({
        preparer: '<button type="button" class="btn" data-fermer>Fermer</button><button type="button" class="btn" data-odj-copier>Copier l’ordre du jour</button><button type="button" class="btn" data-odj-imprimer>Imprimer l’ordre du jour</button><button type="button" class="btn primaire" data-enr-prep>Enregistrer et passer au résumé ›</button>',
        coller: `<button type="button" class="btn" data-fermer>Fermer</button>${r && r.statut === 'prevue' ? '<button type="button" class="btn" data-sans-cr>Pas de compte rendu</button>' : ''}<button type="button" class="btn primaire" data-analyser>Analyser le résumé ›</button>`,
        valider: '<button type="button" class="btn" data-aller="coller">‹ Recoller</button><button type="button" class="btn" data-tout-accepter>Accepter tout ce qui est reconnu</button><button type="button" class="btn primaire" data-creer>Créer et préparer le PDF ›</button>',
        pdf: `<button type="button" class="btn" data-fermer>Fermer</button>${r?.note_id ? '<button type="button" class="btn" data-voir-note>Ouvrir le compte rendu (note)</button>' : ''}<button type="button" class="btn primaire" data-pdf>Imprimer / enregistrer en PDF</button>`,
      })[etat.etape];
      brancher();
    }
    function preparer() {
      const secs = ordreDuJour(ctx());
      const projetsOuverts = (S.projets || []).filter(p => !p.archive_le && !['Terminé', 'Annulé', 'Abandonné'].includes(p.statut) || p.id === etat.projetId);
      const proposes = new Set([...etat.participants, ...(etat.projetId ? (S.participations || []).filter(x => x.projet_id === etat.projetId).map(x => x.personne_id) : [])]);
      const autres = personnesActives().filter(x => !proposes.has(x.id));
      return `<label class="champ"><span>Type</span><select name="type">${Object.entries(TYPES_REUNION).map(([k, l]) => `<option value="${k}" ${etat.type === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label class="champ"><span>Série</span><select name="serie_id"><option value="">— Aucune</option>${(S.series || []).filter(s => s.actif || s.id === etat.serieId).map(s => `<option value="${s.id}" ${s.id === etat.serieId ? 'selected' : ''}>${esc(s.titre)} · ${esc(TYPES_REUNION[s.type])}</option>`).join('')}<option value="__nouvelle">＋ Nouvelle série à partir de cette réunion</option></select></label>
        <label class="champ"><span>Projet</span><select name="projet_id">${optsListe(projetsOuverts, etat.projetId, p => avecNumero('projets', p, p.titre))}</select></label>
        <fieldset class="champ large"><legend>Participants <i class="aide">(fiches de Parties prenantes)</i></legend><div class="gp-cases">
          ${[...proposes].map(pers).filter(Boolean).map(x => `<label class="champ case"><input type="checkbox" name="part" value="${x.id}" ${etat.participants.includes(x.id) ? 'checked' : ''}><span>${esc(x.nom)}</span></label>`).join('')}</div>
          <select name="ajout_part" aria-label="Ajouter un participant"><option value="">＋ Ajouter un participant…</option>${autres.map(x => `<option value="${x.id}">${esc(x.nom)}</option>`).join('')}</select></fieldset>
        <div class="champ large re-odj"><span>Ordre du jour généré <i class="aide">(registres d’ORBITE, au ${esc(courtD(aujourdhui()))})</i></span>${odjHtml(secs)}</div>
        <div class="champ large"><span>Modèle Plaud à utiliser</span><p class="aide">Dans l’app Plaud, produis le résumé avec le modèle « ORBITE · ${esc(TYPES_REUNION[etat.type])} ». <button type="button" class="btn discret" data-copier-modele>Copier ce modèle</button></p></div>`;
    }
    function coller() {
      const r0 = r && r.resume;
      return `<p class="aide champ large">Dans l’app Plaud : ouvre l’enregistrement, choisis le modèle « ORBITE · ${esc(TYPES_REUNION[etat.type])} », copie le résumé et colle-le ici. ORBITE ne garde que ce résumé, une fois validé; la transcription reste dans Plaud. Annonce l’enregistrement au début de la réunion.</p>
        <label class="champ large"><span>Résumé Plaud</span><textarea name="resume" rows="16" class="gp-rapport" placeholder="## Participants&#10;- …">${esc(etat.texte || r0 || '')}</textarea></label>`;
    }
    function selPers(name, val) { return `<select name="${name}">${optsListe(personnesActives(), val)}</select>`; }
    function ligneProp(o) {
      const cle = `p${o.k}`;
      let edit = '', alerte = '';
      if (o.type === 'participant') { edit = selPers(cle + '_personne', o.personne_id); if (o.cert === 'partielle') alerte = 'nom partiel : à confirmer'; if (!o.personne_id) alerte = 'nom inconnu : choisis une fiche'; }
      if (['tache', 'delegation', 'promesse'].includes(o.type)) {
        edit = `<input name="${cle}_titre" value="${esc(o.titre)}" aria-label="Titre"><select name="${cle}_type">${[['tache', 'Tâche (moi)'], ['delegation', 'Délégation (en attente de)'], ['promesse', 'Promesse (je dois à)']].map(([v, l]) => `<option value="${v}" ${o.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${selPers(cle + '_personne', o.personne_id)}<input type="date" name="${cle}_echeance" value="${esc(o.echeance || '')}" aria-label="Échéance">`;
        if (o.type !== 'tache' && !o.personne_id) alerte = o.responsable ? `« ${o.responsable} » : choisis une fiche` : 'choisis la personne';
        else if (o.type === 'delegation' && !o.echeance) alerte = 'échéance à saisir (obligatoire pour une délégation)';
        else if (o.cert === 'partielle') alerte = 'nom partiel : à confirmer';
      }
      if (o.type === 'decision') {
        const g = G(), daps = g?.actif() && etat.projetId ? g.dapEnAttente(etat.projetId) : [];
        edit = `<input name="${cle}_titre" value="${esc(o.titre)}" aria-label="Décision">${selPers(cle + '_personne', o.tranche_par_id)}<select name="${cle}_dap"><option value="">Nouvelle décision DCS</option>${daps.map(x => `<option value="${x.id}" ${x.id === o.dap_id ? 'selected' : ''}>Tranche : ${esc(x.question)}</option>`).join('')}</select>`;
        if (!Array.isArray(S.decisions)) alerte = 'registre DCS absent (migration du lot 23) : gardée au compte rendu seulement';
      }
      if (o.type === 'bloquant') { edit = `<input name="${cle}_titre" value="${esc(o.titre)}" aria-label="Bloquant">${selPers(cle + '_personne', o.attendu_de_id)}<label class="champ case"><input type="checkbox" name="${cle}_moi" ${o.attendu_moi ? 'checked' : ''}><span>attendu de moi</span></label>`; if (o.attendu_brut && !o.attendu_de_id && !o.attendu_moi) alerte = `« ${o.attendu_brut} » : choisis une fiche`; }
      if (o.type === 'risque') {
        const g = G(), rs = g?.actif() && etat.projetId ? g.risquesOuverts(etat.projetId) : [];
        edit = `<input name="${cle}_titre" value="${esc(o.titre)}" aria-label="Risque"><select name="${cle}_risque"><option value="">Nouveau risque RSQ</option>${rs.map(x => `<option value="${x.id}" ${x.id === o.risque_id ? 'selected' : ''}>Note datée sur ${esc(numero('risques', x))} · ${esc(x.titre)}</option>`).join('')}</select><select name="${cle}_proba" aria-label="Probabilité">${[1, 2, 3, 4, 5].map(n => `<option ${String(n) === o.probabilite ? 'selected' : ''}>${n}</option>`).join('')}</select><select name="${cle}_impact" aria-label="Impact">${[1, 2, 3, 4, 5].map(n => `<option ${String(n) === o.impact ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
        if (o.risque_id) alerte = 'ressemble à un risque ouvert : note datée plutôt qu’un doublon';
        if (!etat.projetId) alerte = 'sans projet : le risque ne peut pas être créé (choisis un projet à l’étape 1)';
      }
      if (o.type === 'reporte') edit = `<input name="${cle}_titre" value="${esc(o.titre)}" aria-label="Sujet reporté"><span class="aide">→ ordre du jour de la prochaine réunion${etat.serieId ? ' de la série' : ' (choisis une série pour qu’il soit repris)'}</span>`;
      if (o.type === 'lecon') edit = `<input name="${cle}_titre" value="${esc(o.titre)}" aria-label="Leçon"><span class="aide">→ leçon apprise${etat.projetId ? ' du projet' : ''}</span>`;
      if (o.type === 'suivi') {
        const choix = [...suivisOuverts(precedente(a, etat.serieId || null)), ...(o.cible_id && o.cible_table === 'actions' ? [parId(S.actions, o.cible_id)] : [])].filter(Boolean);
        const uniq = [...new Map(choix.map(x => [x.id, x])).values()];
        const blq = o.cible_table === 'bloquants' && parId(S.bloquants, o.cible_id);
        edit = `<select name="${cle}_cible"><option value="">— Rien à mettre à jour</option>${blq ? `<option value="bloquants:${blq.id}" selected>${esc(avecNumero('bloquants', blq, blq.titre))}</option>` : ''}${uniq.map(x => `<option value="actions:${x.id}" ${x.id === o.cible_id ? 'selected' : ''}>${esc(avecNumero('actions', x, x.titre))}</option>`).join('')}</select><select name="${cle}_etat">${[['fait', 'Fait'], ['reporte', 'Reporté'], ['annule', 'Annulé']].map(([v, l]) => `<option value="${v}" ${o.etat === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
        if (!o.cible_id) alerte = 'élément non reconnu : choisis-le ou laisse « Rien à mettre à jour »';
      }
      return `<div class="re-prop ${o.choix === 'ignorer' ? 'ignoree' : ''}" data-k="${o.k}"><span class="re-type">${esc(LIB_PROP[o.type])}</span>
        <div><div class="re-texte">${esc(o.texte)}</div><div class="re-edit">${edit}</div>${alerte ? `<div class="re-alerte">${esc(alerte)}</div>` : ''}</div>
        <span class="gp-seg"><label><input type="radio" name="${cle}_choix" value="accepter" ${o.choix !== 'ignorer' ? 'checked' : ''}><span>Accepter</span></label><label><input type="radio" name="${cle}_choix" value="ignorer" ${o.choix === 'ignorer' ? 'checked' : ''}><span>Ignorer</span></label></span></div>`;
    }
    function valider() {
      const ps = etat.props || [];
      if (!ps.length) return `<p class="champ large erreur">Aucune ligne reconnue. Vérifie que le résumé suit le modèle (titres « ## Participants », « ## Décisions »… et lignes qui commencent par « - »).</p>`;
      const groupes = [['participant', 'Participants'], ['decision', 'Décisions'], ['tache', 'Actions'], ['bloquant', 'Bloquants et risques'], ['suivi', 'Suivis et sujets reportés'], ['lecon', 'Leçons']];
      const groupe = t => ({ participant: 'participant', decision: 'decision', tache: 'tache', delegation: 'tache', promesse: 'tache', bloquant: 'bloquant', risque: 'bloquant', suivi: 'suivi', reporte: 'suivi', lecon: 'lecon' }[t]);
      return `<p class="aide champ large"><span class="gp-etat gp-ok">✓ ${ps.length} ligne${ps.length > 1 ? 's' : ''} reconnue${ps.length > 1 ? 's' : ''}</span> sections : ${esc(etat.reconnues.map(k => LIB_SECTIONS[k] || k).join(', '))}. Rien n’est créé avant « Créer ».</p>
        ${groupes.map(([gk, gl]) => { const xs = ps.filter(o => groupe(o.type) === gk); return xs.length ? `<div class="champ large re-groupe"><h3>${esc(gl)} <span class="nb">${xs.length}</span></h3>${xs.map(ligneProp).join('')}</div>` : ''; }).join('')}`;
    }
    function lireProps() {
      const f = d.querySelector('form'), v = n => (f.elements[n]?.value ?? '').toString().trim();
      (etat.props || []).forEach(o => {
        const cle = `p${o.k}`;
        o.choix = f.querySelector(`[name=${cle}_choix]:checked`)?.value || o.choix;
        if (f.elements[cle + '_titre']) o.titre = v(cle + '_titre');
        if (o.type === 'participant') o.personne_id = v(cle + '_personne');
        if (['tache', 'delegation', 'promesse'].includes(o.type)) { o.type = v(cle + '_type') || o.type; o.personne_id = v(cle + '_personne'); o.echeance = v(cle + '_echeance'); }
        if (o.type === 'decision') { o.tranche_par_id = v(cle + '_personne'); o.dap_id = v(cle + '_dap'); }
        if (o.type === 'bloquant') { o.attendu_de_id = v(cle + '_personne'); o.attendu_moi = !!f.elements[cle + '_moi']?.checked; }
        if (o.type === 'risque') { o.risque_id = v(cle + '_risque'); o.probabilite = v(cle + '_proba') || '3'; o.impact = v(cle + '_impact') || '3'; }
        if (o.type === 'suivi') { const [t, id] = (v(cle + '_cible') || ':').split(':'); o.cible_table = t || 'actions'; o.cible_id = id || ''; o.etat = v(cle + '_etat'); }
      });
    }
    function pdf() {
      return `<p class="champ large">Réunion traitée${r?.traite_le ? ` le ${esc(c.jourLong(jourDe(r.traite_le)))}` : ''}. Le PDF récapitulatif s’imprime depuis le navigateur (choisis « Enregistrer en PDF » comme imprimante).</p>
        <div class="champ large re-apercu-pdf">${htmlPdf(a, r)}</div>`;
    }
    async function enregistrerPreparation() {
      const f = d.querySelector('form');
      etat.type = f.elements.type.value; etat.projetId = f.elements.projet_id.value; etat.participants = [...f.querySelectorAll('[name=part]:checked')].map(x => x.value);
      let serie = f.elements.serie_id.value;
      if (serie === '__nouvelle') {
        const s = await sb.from('reunions_series').insert({ titre: a.titre, type: etat.type, projet_id: etat.projetId || null, participants: etat.participants, personne_id: etat.type === 'tete' ? etat.participants.find(id => id !== moiId()) || null : null, lieu: a.lieu || null }).select('*').single();
        if (s.error) return toast('Série non créée : ' + s.error.message), false;
        serie = s.data.id; S.series.push(s.data);
      }
      etat.serieId = serie;
      const ligne = { action_id: a.id, type: etat.type, serie_id: serie || null, projet_id: etat.projetId || null };
      const q = r ? await sb.from('reunions').update(ligne).eq('id', r.id).select('*').single() : await sb.from('reunions').insert(ligne).select('*').single();
      if (q.error) return toast('Échec : ' + q.error.message), false;
      r = q.data;
      // Présences : celles cochées (présentes par défaut; l’absence se confirme à la validation du résumé).
      const avant = (S.reunionsPresences || []).filter(x => x.reunion_id === r.id);
      const retirer = avant.filter(x => !etat.participants.includes(x.personne_id)).map(x => x.id);
      if (retirer.length) await sb.from('reunions_presences').delete().in('id', retirer);
      const ajouter = etat.participants.filter(id => !avant.some(x => x.personne_id === id)).map(id => ({ reunion_id: r.id, personne_id: id, present: true }));
      if (ajouter.length) await sb.from('reunions_presences').insert(ajouter);
      await recharger();
      return true;
    }
    async function recharger() { try { await c.charger(); } catch { } r = reunionDe(a) || r; }
    async function creer() {
      lireProps();
      const ps = etat.props.filter(o => o.choix !== 'ignorer');
      const manque = ps.find(o => (['delegation', 'promesse'].includes(o.type) && !o.personne_id) || (o.type === 'delegation' && !o.echeance) || (o.type === 'participant' && !o.personne_id) || (['tache', 'delegation', 'promesse', 'decision', 'bloquant', 'risque', 'reporte', 'lecon'].includes(o.type) && !o.titre));
      if (manque) { toast(`À compléter : ${LIB_PROP[manque.type]} « ${manque.texte} » (ou ignore la ligne).`); return; }
      if (!r) { const ok = await enregistrerPreparation(); if (!ok) return; }
      const g = G(), p = etat.projetId && projet(etat.projetId), dateR = dateEvt(a), elements = [], cr = { participants: [], decisions: [], actions: [], bloquants: [], risques: [], reportes: [], suivis: [], lecons: [] };
      const evtNo = numero('actions', a);
      const erreurs = [];
      const base = { projet_id: p?.id || null, domaine_id: p?.domaine_id || a.domaine_id || null };
      // 1. Présences
      // Moi : toujours présent (c’est moi qui enregistre la réunion), même si Plaud ne me nomme pas.
    const presents = [...new Set([...ps.filter(o => o.type === 'participant').map(o => o.personne_id), ...(moiId() && etat.participants.includes(moiId()) ? [moiId()] : [])])];
      if (presents.length) {
        const tous = [...new Set([...presents, ...etat.participants])];
        await sb.from('reunions_presences').delete().eq('reunion_id', r.id);
        const q = await sb.from('reunions_presences').insert(tous.map(id => ({ reunion_id: r.id, personne_id: id, present: presents.includes(id) })));
        if (q.error) erreurs.push('présences : ' + q.error.message);
        presents.forEach(id => cr.participants.push(nomP(id)));
      }
      for (const o of ps) {
        if (o.type === 'decision') {
          let dcs = null;
          if (Array.isArray(S.decisions) && g) {
            const just = `Décision prise en ${TYPES_REUNION[etat.type].toLowerCase()} le ${dateR} (${evtNo})${o.tranche_par_id ? `, tranchée par ${nomP(o.tranche_par_id)}` : ''}.`;
            const res = await g.creerDcs({ titre: o.titre, justification: just, projet_id: p?.id || null });
            if (res.erreur) erreurs.push('décision : ' + res.erreur); else dcs = res.dcs;
            if (dcs && o.dap_id) await sb.from('decisions_a_prendre').update({ statut: 'tranchee', decision_id: dcs.id }).eq('id', o.dap_id);
          }
          cr.decisions.push({ no: dcs?.numero || '', titre: o.titre, par: nomP(o.tranche_par_id) });
          elements.push({ type: 'decision', cible_table: dcs ? 'decisions' : null, cible_id: dcs?.id || null, libelle: o.titre });
        }
        if (['tache', 'delegation', 'promesse'].includes(o.type)) {
          const ligne = { ...base, titre: o.titre, type: 'Tâche', statut: o.type === 'delegation' ? 'En attente' : 'À faire', echeance: o.echeance || null };
          if (o.type === 'delegation') ligne.en_attente_de_id = o.personne_id;
          if (o.type === 'promesse') { if (colonnePromis()) ligne.promis_a_id = o.personne_id; else ligne.notes = `Promis à ${nomP(o.personne_id)}`; }
          const q = await sb.from('actions').insert(ligne).select('*').single();
          if (q.error) { erreurs.push('action : ' + q.error.message); continue; }
          cr.actions.push({ no: numero('actions', q.data), titre: o.titre, qui: o.type === 'tache' ? nomP(moiId()) || 'moi' : nomP(o.personne_id), echeance: o.echeance });
          elements.push({ type: o.type, cible_table: 'actions', cible_id: q.data.id, libelle: o.titre });
        }
        if (o.type === 'bloquant') {
          const q = await sb.from('bloquants').insert({ projet_id: p?.id || null, titre: o.titre, attendu_de_id: o.attendu_moi ? null : o.attendu_de_id || null, attendu_de_moi: !!o.attendu_moi, origine: 'reunion', notes: `Signalé en réunion le ${dateR} (${evtNo}).` }).select('*').single();
          if (q.error) { erreurs.push('bloquant : ' + q.error.message); continue; }
          cr.bloquants.push({ no: numero('bloquants', q.data), titre: o.titre, qui: o.attendu_moi ? nomP(moiId()) || 'moi' : nomP(o.attendu_de_id) });
          elements.push({ type: 'bloquant', cible_table: 'bloquants', cible_id: q.data.id, libelle: o.titre });
        }
        if (o.type === 'risque') {
          if (!p) { erreurs.push(`risque « ${o.titre} » : pas de projet`); continue; }
          if (o.risque_id) {
            const ex = parId(S.risques, o.risque_id);
            const q = await sb.from('risques').update({ notes: `${ex?.notes ? ex.notes + '\n' : ''}[${dateR}] Réunion ${evtNo} : ${o.titre}` }).eq('id', o.risque_id).select('*').single();
            if (q.error) { erreurs.push('risque : ' + q.error.message); continue; }
            cr.risques.push({ no: numero('risques', q.data), titre: q.data.titre, note: o.titre });
            elements.push({ type: 'risque', cible_table: 'risques', cible_id: q.data.id, libelle: o.titre });
          } else {
            const q = await sb.from('risques').insert({ projet_id: p.id, titre: o.titre, probabilite: +o.probabilite || 3, impact: +o.impact || 3, origine: 'reunion', notes: `[${dateR}] Évoqué en réunion ${evtNo}.` }).select('*').single();
            if (q.error) { erreurs.push('risque : ' + q.error.message); continue; }
            cr.risques.push({ no: numero('risques', q.data), titre: o.titre });
            elements.push({ type: 'risque', cible_table: 'risques', cible_id: q.data.id, libelle: o.titre });
          }
        }
        if (o.type === 'reporte') { cr.reportes.push(o.titre); elements.push({ type: 'reporte', libelle: o.titre }); }
        if (o.type === 'lecon') {
          const q = await sb.from('lecons').insert({ projet_id: p?.id || null, texte: o.titre, categorie: 'autre', source: 'retro', reunion_id: r.id }).select('*').single();
          if (q.error) { erreurs.push('leçon : ' + q.error.message); continue; }
          cr.lecons.push({ no: numero('lecons', q.data), titre: o.titre });
          elements.push({ type: 'lecon', cible_table: 'lecons', cible_id: q.data.id, libelle: o.titre });
        }
        if (o.type === 'suivi') {
          const lib = o.texte;
          if (o.cible_id) {
            if (o.cible_table === 'bloquants' && o.etat === 'fait') { await sb.from('bloquants').update({ leve_le: aujourdhui() }).eq('id', o.cible_id).is('leve_le', null); }
            if (o.cible_table === 'actions' && o.etat !== 'reporte') { const q = await sb.from('actions').update({ statut: o.etat === 'fait' ? 'Terminé' : 'Annulé' }).eq('id', o.cible_id); if (q.error) erreurs.push('suivi : ' + q.error.message); }
          }
          const cible = o.cible_id && (o.cible_table === 'bloquants' ? parId(S.bloquants, o.cible_id) : parId(S.actions, o.cible_id));
          cr.suivis.push({ no: cible ? numero(o.cible_table, cible) : '', titre: cible?.titre || lib, etat: { fait: 'Fait', reporte: 'Reporté', annule: 'Annulé' }[o.etat] });
          elements.push({ type: 'suivi', cible_table: o.cible_id ? o.cible_table : null, cible_id: o.cible_id || null, libelle: `${cible ? numero(o.cible_table, cible) + ' · ' : ''}${cible?.titre || lib} — ${{ fait: 'fait', reporte: 'reporté', annule: 'annulé' }[o.etat]}` });
        }
      }
      // Les sujets reportés des réunions précédentes de la série sont maintenant repris dans celle-ci.
      const repris = reportesEnAttente(etat.serieId || null, a).map(e => e.id);
      if (repris.length) await sb.from('reunions_elements').update({ repris: true }).in('id', repris);
      if (elements.length) { const q = await sb.from('reunions_elements').insert(elements.map(e => ({ ...e, reunion_id: r.id }))); if (q.error) erreurs.push('traçabilité : ' + q.error.message); }
      // Compte rendu en note liée (format Markdown actuel; le registre des décisions lu dans les notes continue de fonctionner).
      const md = markdownCr(a, cr);
      const noteEx = (S.notes || []).find(n => n.action_id === a.id);
      let noteId = noteEx?.id || null;
      if (noteEx) { const q = await sb.from('notes').update({ contenu: `${noteEx.contenu ? noteEx.contenu.replace(/\n## Compte rendu ORBITE[\s\S]*$/, '') + '\n\n' : ''}${md}` }).eq('id', noteEx.id); if (q.error) erreurs.push('note : ' + q.error.message); }
      else { const q = await sb.from('notes').insert({ titre: `Compte rendu — ${a.titre} (${dateR})`, type: 'Compte rendu', date: dateR, contenu: md, projet_id: p?.id || null, action_id: a.id, domaine_id: base.domaine_id }).select('id').single(); if (q.error) erreurs.push('note : ' + q.error.message); else noteId = q.data.id; }
      const u = await sb.from('reunions').update({ statut: 'traitee', resume: etat.texte, note_id: noteId, traite_le: new Date().toISOString(), type: etat.type, serie_id: etat.serieId || null, projet_id: p?.id || null }).eq('id', r.id).select('*').single();
      if (u.error) erreurs.push('réunion : ' + u.error.message);
      toast(erreurs.length ? `Créé, avec ${erreurs.length} erreur${erreurs.length > 1 ? 's' : ''} : ${erreurs.join(' · ')}` : `Réunion traitée · ${elements.length} élément${elements.length > 1 ? 's' : ''}`);
      await recharger();
      etat.etape = 'pdf'; dessiner();
    }
    function brancher() {
      const f = d.querySelector('form');
      d.querySelectorAll('[data-fermer]').forEach(b => b.onclick = () => { d.close(); rendre(); });
      d.querySelectorAll('[data-aller]').forEach(b => b.onclick = () => { if (etat.etape === 'valider') lireProps(); if (etat.etape === 'coller') etat.texte = f.elements.resume.value; etat.etape = b.dataset.aller; dessiner(); });
      if (etat.etape === 'preparer') {
        const maj = () => { etat.type = f.elements.type.value; etat.projetId = f.elements.projet_id.value; etat.serieId = f.elements.serie_id.value === '__nouvelle' ? '' : f.elements.serie_id.value; etat.participants = [...f.querySelectorAll('[name=part]:checked')].map(x => x.value); };
        f.elements.type.onchange = () => { maj(); dessiner(); };
        f.elements.projet_id.onchange = () => { maj(); dessiner(); };
        f.elements.serie_id.onchange = () => { const s = parId(S.series, f.elements.serie_id.value); maj(); if (s) { etat.type = s.type; etat.projetId = s.projet_id || etat.projetId; etat.participants = [...new Set([...etat.participants, ...(s.participants || [])])]; } dessiner(); if (f.elements.serie_id.value === '__nouvelle') d.querySelector('[name=serie_id]').value = '__nouvelle'; };
        f.elements.ajout_part.onchange = () => { maj(); if (f.elements.ajout_part.value) etat.participants.push(f.elements.ajout_part.value); dessiner(); };
        f.querySelectorAll('[name=part]').forEach(cb => cb.onchange = maj);
        d.querySelector('[data-copier-modele]').onclick = () => copier(MODELES_PLAUD[etat.type === 'libre' ? 'revue' : etat.type], 'Modèle copié');
        d.querySelector('[data-odj-copier]').onclick = () => { maj(); copier(odjTexte(`Ordre du jour — ${a.titre} (${courtD(dateEvt(a))})`, ordreDuJour(ctx())), 'Ordre du jour copié'); };
        d.querySelector('[data-odj-imprimer]').onclick = () => { maj(); imprimerHtml(`<div class="re-pdf"><h1>Ordre du jour</h1><p class="re-pdf-sous">${esc(a.titre)} · ${esc(c.jourLong(dateEvt(a)))}${a.planifie_debut && !a.journee_entiere ? ' · ' + esc(c.fmtHeure.format(new Date(a.planifie_debut))) : ''}${a.lieu ? ' · ' + esc(a.lieu) : ''}</p>${odjHtml(ordreDuJour(ctx()))}</div>`); };
        d.querySelector('[data-enr-prep]').onclick = async () => { const ok = await enregistrerPreparation(); if (ok) { etat.etape = 'coller'; toast('Réunion préparée'); dessiner(); } };
      }
      if (etat.etape === 'coller') {
        d.querySelector('[data-analyser]').onclick = () => {
          etat.texte = f.elements.resume.value;
          if (!etat.texte.trim()) return toast('Colle d’abord le résumé Plaud.');
          const res = analyser(etat.texte, ctx());
          etat.props = res.props; etat.reconnues = res.reconnues;
          etat.etape = 'valider'; dessiner();
        };
        d.querySelector('[data-sans-cr]')?.addEventListener('click', async () => { const q = await sb.from('reunions').update({ statut: 'sans_cr' }).eq('id', r.id); if (q.error) return toast('Échec : ' + q.error.message); d.close(); toast('Marquée « pas de compte rendu »'); rafraichir(); });
      }
      if (etat.etape === 'valider') {
        f.querySelectorAll('[name$=_choix]').forEach(x => x.onchange = () => { lireProps(); x.closest('.re-prop').classList.toggle('ignoree', x.value === 'ignorer' && x.checked); });
        f.querySelectorAll('[name$=_type]').forEach(x => x.onchange = () => { lireProps(); dessiner(); });
        d.querySelector('[data-tout-accepter]').onclick = () => { lireProps(); etat.props.forEach(o => { o.choix = 'accepter'; }); dessiner(); };
        d.querySelector('[data-creer]').onclick = async e => { e.target.disabled = true; try { await creer(); } finally { e.target.disabled = false; } };
      }
      if (etat.etape === 'pdf') {
        d.querySelector('[data-pdf]').onclick = () => imprimerHtml(htmlPdf(a, r));
        d.querySelector('[data-voir-note]')?.addEventListener('click', () => { const n = parId(S.notes, r.note_id); if (n) { d.close(); c.ouvrirNote(n); } });
      }
    }
    dessiner();
    return d;
  }
  async function copier(t, msg) { try { await navigator.clipboard.writeText(t); } catch { const z = document.createElement('textarea'); z.value = t; document.body.appendChild(z); z.select(); document.execCommand('copy'); z.remove(); } toast(msg || 'Copié'); }

  function markdownCr(a, cr) {
    const L = ['## Compte rendu ORBITE (résumé Plaud validé)', `Réunion : ${numero('actions', a)} · ${a.titre} · ${dateEvt(a)}`, `Participants : ${cr.participants.join(', ') || '—'}`, ''];
    L.push('Décisions :', ...(cr.decisions.length ? cr.decisions.map(x => `- ${x.no ? x.no + ' · ' : ''}${x.titre}${x.par ? ` (tranchée par ${x.par})` : ''}`) : ['- Aucune']), '');
    L.push('Actions :', ...(cr.actions.length ? cr.actions.map(x => `- ${x.no} · ${x.titre} — ${x.qui || '—'}${x.echeance ? ` — échéance ${x.echeance}` : ''}`) : ['- Aucune']), '');
    if (cr.suivis.length) L.push('Suivis :', ...cr.suivis.map(x => `- ${x.no ? x.no + ' · ' : ''}${x.titre} — ${x.etat}`), '');
    if (cr.bloquants.length) L.push('Bloquants :', ...cr.bloquants.map(x => `- ${x.no} · ${x.titre}${x.qui ? ` — attendu de ${x.qui}` : ''}`), '');
    if (cr.risques.length) L.push('Risques :', ...cr.risques.map(x => `- ${x.no} · ${x.titre}${x.note ? ` (note : ${x.note})` : ''}`), '');
    if (cr.lecons.length) L.push('Leçons :', ...cr.lecons.map(x => `- ${x.no} · ${x.titre}`), '');
    if (cr.reportes.length) L.push('Sujets reportés :', ...cr.reportes.map(x => `- ${x}`), '');
    return L.join('\n');
  }

  /* ================= PDF récapitulatif (sobre, sans sceau) ================= */
  function htmlPdf(a, r) {
    if (!r) return '<p>Réunion non traitée.</p>';
    const els = elementsDe(r.id), p = r.projet_id && projet(r.projet_id), g = G();
    const pres = (S.reunionsPresences || []).filter(x => x.reunion_id === r.id);
    const presents = pres.filter(x => x.present).map(x => nomP(x.personne_id)), absents = pres.filter(x => !x.present).map(x => nomP(x.personne_id));
    const decisions = els.filter(e => e.type === 'decision').map(e => { const d = e.cible_id && (S.decisions || []).find(x => x.id === e.cible_id); return { no: d?.numero || '—', titre: d?.titre || e.libelle, par: (d?.justification || '').match(/tranchée par ([^.]+)/)?.[1] || '' }; });
    const actions = els.filter(e => ['tache', 'delegation', 'promesse'].includes(e.type)).map(e => parId(S.actions, e.cible_id)).filter(Boolean);
    const qui = x => x.en_attente_de_id ? nomP(x.en_attente_de_id) : x.delegue_a_id ? nomP(x.delegue_a_id) : nomP(moiId()) || 'Moi';
    const prec = precedente(a, r.serie_id);
    const suivis = els.filter(e => e.type === 'suivi');
    const ouvertsBl = g?.actif() && p ? g.bloquantsOuverts(p.id) : [];
    const ouvertsRs = g?.actif() && p ? g.risquesOuverts(p.id).filter(x => x.score >= g.SEUILS.risqueModere) : [];
    const reportes = els.filter(e => e.type === 'reporte');
    const prochaine = (S.actions || []).filter(x => x.type === 'Événement' && x.id !== a.id && x.planifie_debut && x.planifie_debut > (a.planifie_debut || '') && (norm(x.titre) === norm(a.titre) || (r.serie_id && reunionDe(x)?.serie_id === r.serie_id))).sort((x, y) => x.planifie_debut.localeCompare(y.planifie_debut))[0];
    const date = dateEvt(a), heure = a.planifie_debut && !a.journee_entiere ? `${c.fmtHeure.format(new Date(a.planifie_debut))}${a.planifie_fin ? ' à ' + c.fmtHeure.format(new Date(a.planifie_fin)) : ''}` : '';
    const table = (entetes, lignes) => lignes.length ? `<table><thead><tr>${entetes.map(t => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>${lignes.map(l => `<tr>${l.map((x, i) => `<td${i === 0 ? ' class="n"' : ''}>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p>Aucun.</p>';
    let n = 0; const h2 = t => `<h2>${++n}. ${esc(t)}</h2>`;
    const moi = pers(moiId());
    return `<div class="re-pdf">
      <div class="re-pdf-tete"><div><div class="re-pdf-sous">Compte rendu · ${esc(TYPES_REUNION[r.type])}</div><h1>${esc(a.titre)}</h1>
        <div class="re-pdf-sous">${esc(c.jourLong(date))}${heure ? ' · ' + esc(heure) : ''}${a.lieu ? ' · ' + esc(a.lieu) : ''}</div></div>
        <div class="re-pdf-sous droite">${moi ? `Préparé par ${esc(moi.nom)}<br>` : ''}${p ? `Projet ${esc(p.numero_dossier || numero('projets', p))}<br>${esc(p.titre)}` : ''}</div></div>
      <p><b>Présents :</b> ${esc(presents.join(', ') || '—')}. <b>Absents :</b> ${esc(absents.join(', ') || 'aucun')}.</p>
      ${h2('Décisions')}${table(['Numéro', 'Décision', 'Tranchée par'], decisions.map(x => [x.no, x.titre, x.par || '—']))}
      ${h2('Actions')}${table(['Numéro', 'Action', 'Responsable', 'Échéance'], actions.map(x => [numero('actions', x), x.titre, qui(x), x.echeance ? jourDate(x.echeance) : 'non précisée']))}
      ${h2(`Suivis de la rencontre précédente${prec ? ` (${jourDate(dateEvt(prec.a))})` : ''}`)}${table(['Numéro', 'Élément', 'État'], suivis.map(e => { const m = /^([A-Z]{3}-\d{4,})\s·\s(.*)\s—\s(\S+)$/.exec(e.libelle); return m ? [m[1], m[2], m[3][0].toUpperCase() + m[3].slice(1)] : ['—', e.libelle, '—']; }))}
      ${p ? `${h2('Points bloquants et risques ouverts')}${table(['Numéro', 'Description', 'Attendu de / suivi par'], [...ouvertsBl.map(b => [numero('bloquants', b), `${b.titre} (ouvert depuis ${ecartJours(b.ouvert_le, aujourdhui())} jours)`, b.attendu_de_moi ? (moi?.nom || 'Moi') : nomP(b.attendu_de_id) || '—']), ...ouvertsRs.map(x => [numero('risques', x), `Risque ${x.score >= g.SEUILS.risqueEleve ? 'élevé' : 'modéré'} : ${x.titre}`, nomP(x.proprietaire_id) || '—'])])}` : ''}
      ${h2('Sujets reportés')}${reportes.length ? `<ul>${reportes.map(e => `<li>${esc(e.libelle)} : à la prochaine rencontre.</li>`).join('')}</ul>` : '<p>Aucun.</p>'}
      <h2>Prochaine rencontre</h2><p>${prochaine ? `${esc(c.jourLong(jourDe(prochaine.planifie_debut)))}${!prochaine.journee_entiere ? ', ' + esc(c.fmtHeure.format(new Date(prochaine.planifie_debut))) : ''}${prochaine.lieu ? ', ' + esc(prochaine.lieu) : ''}.` : 'À déterminer.'}</p>
      <p class="re-pdf-pied">Les numéros (DCS, TCH, BLQ, RSQ) permettent de retrouver chaque élément d’une rencontre à l’autre. Merci de signaler toute correction d’ici 48 heures.</p>
    </div>`;
  }

  /* ================= Suivis de réunion (module Réunions) ================= */
  function comptesRendusAFaire({ apres24h = false } = {}) {
    if (!actif()) return [];
    const limite = Date.now() - (apres24h ? 24 * 3600e3 : 0), depuis = plusJours(aujourdhui(), -30);
    return (S.actions || []).filter(a => a.type === 'Événement' && a.planifie_debut && dateEvt(a) >= depuis && finEvt(a) < limite)
      .map(a => ({ a, r: reunionDe(a) })).filter(x => x.r ? x.r.statut === 'prevue' : !!serieSuggeree(x.a))
      .sort((x, y) => y.a.planifie_debut.localeCompare(x.a.planifie_debut));
  }
  function statsSerie(s) {
    const auj = aujourdhui(), depuis = plusJours(auj, -90);
    const rs = (S.reunions || []).filter(r => r.serie_id === s.id);
    const acts = rs.filter(r => { const a = parId(S.actions, r.action_id); return a && dateEvt(a) >= depuis; }).flatMap(r => elementsDe(r.id).filter(e => ['tache', 'delegation', 'promesse'].includes(e.type)).map(e => parId(S.actions, e.cible_id))).filter(Boolean);
    const ouverts = acts.filter(c.ouvert), fermes = acts.filter(a => !c.ouvert(a));
    const prochaine = (S.actions || []).filter(a => a.type === 'Événement' && a.planifie_debut && dateEvt(a) >= auj && (reunionDe(a)?.serie_id === s.id || norm(a.titre) === norm(s.titre))).sort((x, y) => x.planifie_debut.localeCompare(y.planifie_debut))[0];
    return { ouverts, retard: ouverts.filter(a => a.echeance && a.echeance < auj), taux: acts.length ? Math.round(100 * fermes.length / acts.length) : null,
      age: ouverts.length ? Math.round(ouverts.reduce((t, a) => t + ecartJours(jourDe(a.cree_le), auj), 0) / ouverts.length) : null, vieux: ouverts.filter(a => ecartJours(jourDe(a.cree_le), auj) > 30), prochaine };
  }
  function vueReunions(v) {
    if (!actif()) { v.innerHTML = `<h1>Réunions</h1><div class="bloc"><div class="vide">Les réunions structurées demandent la migration <code>20261212_gestion_projet.sql</code> (dossier supabase/migrations). Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.</div></div>`; return; }
    const o = S.filtres?.reOnglet || 'suivis';
    v.innerHTML = `<h1>Réunions</h1><p class="sous-titre">Séries, comptes rendus à faire, actions issues des réunions, modèles Plaud.</p>
      <div class="outils"><div class="onglets">${[['suivis', 'Suivis'], ['tours', 'Tours de table'], ['series', 'Séries'], ['modeles', 'Modèles Plaud']].map(([k, l]) => `<button data-re-o="${k}" aria-pressed="${o === k}">${l}</button>`).join('')}</div><button class="btn primaire" data-re-nouvelle-serie>＋ Nouvelle série</button></div>
      ${({ suivis: ongletSuivis, tours: () => c.T?.()?.ongletReunions?.() || '', series: ongletSeries, modeles: ongletModeles })[o]?.() || ongletSuivis()}`; // lot 41 : Tours de table
    v.querySelectorAll('[data-re-o]').forEach(b => b.onclick = () => { S.filtres = { ...S.filtres, reOnglet: b.dataset.reO }; rendre(); });
    v.querySelector('[data-re-nouvelle-serie]').onclick = () => ficheSerie({ type: 'revue', actif: true, participants: [] });
    v.querySelectorAll('[data-re-evt]').forEach(el => { const go = () => { const a = parId(S.actions, el.dataset.reEvt); if (a) ouvrirReunion(a); }; el.onclick = e => { if (e.target.closest('[data-re-sanscr]')) return; go(); }; el.onkeydown = e => { if (e.key === 'Enter') go(); }; });
    v.querySelectorAll('[data-re-sanscr]').forEach(b => b.onclick = async e => {
      e.stopPropagation(); const a = parId(S.actions, b.dataset.reSanscr); if (!a) return;
      const r = reunionDe(a), s = serieSuggeree(a);
      const q = r ? await sb.from('reunions').update({ statut: 'sans_cr' }).eq('id', r.id) : await sb.from('reunions').insert({ action_id: a.id, type: s?.type || 'libre', serie_id: s?.id || null, projet_id: s?.projet_id || a.projet_id || null, statut: 'sans_cr' });
      if (q.error) return toast('Échec : ' + q.error.message);
      toast('Marquée « pas de compte rendu »'); rafraichir();
    });
    v.querySelectorAll('[data-re-serie]').forEach(el => { const go = () => { const s = parId(S.series, el.dataset.reSerie); if (s) ficheSerie(s); }; el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter') go(); }; });
    v.querySelectorAll('[data-re-action]').forEach(el => { const go = () => { const a = parId(S.actions, el.dataset.reAction); if (a) c.ouvrirAction(a); }; el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter') go(); }; });
    v.querySelectorAll('[data-re-modele]').forEach(b => b.onclick = () => copier(MODELES_PLAUD[b.dataset.reModele], 'Modèle copié'));
    if (o === 'tours') c.T?.()?.brancherOnglet?.(v); // lot 41
    const gr = v.querySelector('[data-re-groupe]'); if (gr) gr.onchange = () => { S.filtres = { ...(S.filtres || {}), reGroupe: gr.value }; rendre(); };
  }
  function ongletSuivis() {
    const afaire = comptesRendusAFaire(), auj = aujourdhui();
    const series = (S.series || []).filter(s => s.actif).map(s => ({ s, st: statsSerie(s) }));
    const alerte = series.filter(x => x.st.vieux.length);
    const elts = (S.reunionsElements || []).filter(e => ['tache', 'delegation', 'promesse'].includes(e.type)).map(e => ({ e, a: parId(S.actions, e.cible_id), r: (S.reunions || []).find(r => r.id === e.reunion_id) })).filter(x => x.a && c.ouvert(x.a));
    const groupe = S.filtres?.reGroupe || 'responsable';
    const cle = x => groupe === 'serie' ? (parId(S.series, x.r?.serie_id)?.titre || 'Sans série') : groupe === 'projet' ? (projet(x.a.projet_id)?.titre || 'Sans projet') : (x.a.en_attente_de_id ? nomP(x.a.en_attente_de_id) : x.a.delegue_a_id ? nomP(x.a.delegue_a_id) : 'Moi');
    const groupes = [...new Set(elts.map(cle))].sort((a, b) => a.localeCompare(b, 'fr'));
    return `${bloc('Comptes rendus à faire', afaire.length, afaire.length ? `<ul class="lignes">${afaire.map(({ a }) => `<li class="ligne gp-ligne" data-re-evt="${a.id}" role="button" tabindex="0"><div class="gp-entre"><div><div class="titre">${tk('actions', a)}${esc(a.titre)}</div><div class="meta"><span>${esc(courtD(dateEvt(a)))}${a.planifie_debut && !a.journee_entiere ? ' · ' + esc(c.fmtHeure.format(new Date(a.planifie_debut))) : ''}</span>${serieSuggeree(a) || reunionDe(a)?.serie_id ? `<span>Série : ${esc((parId(S.series, reunionDe(a)?.serie_id) || serieSuggeree(a))?.titre || '')}</span>` : ''}</div></div>
        <span class="gp-boutons-ligne"><button class="btn discret" data-re-sanscr="${a.id}">Pas de compte rendu</button><span class="btn">Coller le résumé Plaud</span></span></div></li>`).join('')}</ul>` : vide('Aucun compte rendu en attente.'))}
      ${bloc('Séries', series.length, series.length ? `<div class="gp-table-defile"><table class="gp-table"><thead><tr><th>Série</th><th>Type</th><th>Prochaine</th><th>Actions ouvertes</th><th>En retard</th><th>Taux de fermeture</th><th>Âge moyen des ouvertes</th></tr></thead><tbody>
        ${series.map(({ s, st }) => `<tr class="gp-ligne ${st.vieux.length ? 'gp-alerte' : ''}" data-re-serie="${s.id}" tabindex="0" role="button"><td><b>${esc(s.titre)}</b><div class="aide">${esc(s.frequence || '')}${s.projet_id && projet(s.projet_id) ? ` · ${esc(projet(s.projet_id).numero_dossier || '')}` : ''}</div></td><td>${esc(TYPES_REUNION[s.type])}</td><td>${st.prochaine ? esc(courtD(dateEvt(st.prochaine))) : '—'}</td><td>${st.ouverts.length}</td><td class="${st.retard.length ? 'rouge' : ''}">${st.retard.length}</td><td class="${st.taux != null && st.taux < 50 ? 'rouge' : ''}">${st.taux == null ? '—' : st.taux + ' %'}</td><td class="${st.age > 30 ? 'rouge' : ''}">${st.age == null ? '—' : st.age + ' j'}</td></tr>`).join('')}
      </tbody></table></div>${alerte.map(x => `<p class="gp-note"><span class="gp-etat gp-ko">■ Alerte</span> ${esc(x.s.titre)} : ${aide(x.st.vieux.length, 'action de plus de 30 jours', 'actions de plus de 30 jours')}. Elles ouvriront la prochaine rencontre, au point « Suivis de la dernière fois ».</p>`).join('')}<p class="aide gp-note">Taux et âges calculés sur les 90 derniers jours.</p>` : vide('Aucune série. Crée-en une ici, ou depuis une réunion (« Nouvelle série à partir de cette réunion »).'))}
      ${bloc('Actions ouvertes issues des réunions', elts.length, elts.length ? groupes.map(gk => `<h3 class="gp-rangee">${esc(gk)}</h3><ul class="lignes">${elts.filter(x => cle(x) === gk).sort((x, y) => (x.a.echeance || '9').localeCompare(y.a.echeance || '9')).map(x => { const evt = x.r && parId(S.actions, x.r.action_id); return `<li class="ligne gp-ligne" data-re-action="${x.a.id}" role="button" tabindex="0"><div class="gp-entre"><div><div class="titre">${tk('actions', x.a)}${esc(x.a.titre)}</div><div class="meta">${evt ? `<span>${esc(parId(S.series, x.r.serie_id)?.titre || evt.titre)} · ${esc(courtD(dateEvt(evt)))}</span>` : ''}</div></div>${x.a.echeance ? `<span class="${x.a.echeance < auj ? 'gp-etat gp-ko' : 'pastille'}">${x.a.echeance < auj ? `En retard de ${ecartJours(x.a.echeance, auj)} j` : esc(courtD(x.a.echeance))}</span>` : ''}</div></li>`; }).join('')}</ul>`).join('') : vide('Aucune action ouverte issue d’une réunion.'), `<label class="champ gp-mini"><span>Grouper par</span><select data-re-groupe>${[['responsable', 'Responsable'], ['serie', 'Série'], ['projet', 'Projet']].map(([k, l]) => `<option value="${k}" ${groupe === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`)}`;
  }
  const aide = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
  function ongletSeries() {
    const ss = (S.series || []).slice().sort((a, b) => (b.actif - a.actif) || a.titre.localeCompare(b.titre, 'fr'));
    return bloc('Séries de réunions', ss.length, ss.length ? `<ul class="lignes">${ss.map(s => `<li class="ligne gp-ligne" data-re-serie="${s.id}" role="button" tabindex="0"><div><div class="titre">${esc(s.titre)}${s.actif ? '' : ' <span class="aide">(inactive)</span>'}</div><div class="meta"><span>${esc(TYPES_REUNION[s.type])}</span>${s.frequence ? `<span>${esc(s.frequence)}</span>` : ''}${s.duree_min ? `<span>${s.duree_min} min</span>` : ''}${s.lieu ? `<span>${esc(s.lieu)}</span>` : ''}${s.projet_id && projet(s.projet_id) ? `<span>${esc(avecNumero('projets', projet(s.projet_id), projet(s.projet_id).titre))}</span>` : ''}<span>${aide((s.participants || []).length, 'participant', 'participants')}</span><span>${aide((S.reunions || []).filter(r => r.serie_id === s.id).length, 'réunion', 'réunions')}</span></div></div></li>`).join('')}</ul>` : vide('Aucune série.'));
  }
  function ongletModeles() {
    return `<p class="aide">Crée ces modèles une seule fois dans l’app Plaud (modèles de résumé personnalisés), sous les noms « ORBITE · … ». Le résumé produit se colle ensuite dans la réunion. Le modèle de la revue sert aussi aux rencontres libres.</p>
      ${Object.entries(MODELES_PLAUD).map(([k, t]) => bloc(`ORBITE · ${esc(TYPES_REUNION[k])}`, null, `<pre class="re-modele">${esc(t)}</pre>`, `<button class="btn" data-re-modele="${k}">Copier</button>`)).join('')}`;
  }
  function ficheSerie(s) {
    const d = dialogue(`<form><div class="tete-d"><h2>${s.id ? esc(s.titre) : 'Nouvelle série de réunions'}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Titre * <i class="aide">(le même que dans l’agenda : les événements de ce titre y sont rattachés)</i></span><input name="titre" required value="${esc(s.titre || '')}"></label>
        <label class="champ"><span>Type</span><select name="type">${Object.entries(TYPES_REUNION).map(([k, l]) => `<option value="${k}" ${s.type === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label class="champ"><span>Projet</span><select name="projet_id">${optsListe((S.projets || []).filter(p => (!p.archive_le && !['Terminé', 'Annulé', 'Abandonné'].includes(p.statut)) || p.id === s.projet_id), s.projet_id, p => avecNumero('projets', p, p.titre))}</select></label>
        <label class="champ"><span>Fréquence</span><input name="frequence" value="${esc(s.frequence || '')}" placeholder="Ex. hebdo, jeudi 9 h"></label>
        <label class="champ"><span>Durée (min)</span><input type="number" name="duree_min" value="${esc(s.duree_min ?? '')}"></label>
        <label class="champ"><span>Lieu</span><input name="lieu" value="${esc(s.lieu || '')}"></label>
        <label class="champ case"><input type="checkbox" name="actif" ${s.actif !== false ? 'checked' : ''}><span>Série active</span></label>
        ${c.T?.()?.caseSerie?.(s) || ''}
        <fieldset class="champ large"><legend>Participants habituels</legend><div class="gp-cases re-participants">${personnesActives().map(x => `<label class="champ case"><input type="checkbox" name="part" value="${x.id}" ${(s.participants || []).includes(x.id) ? 'checked' : ''}><span>${esc(x.nom)}</span></label>`).join('')}</div></fieldset>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`, async fd => {
      const parts = fd.getAll('part');
      const ligne = { titre: fd.get('titre').trim(), type: fd.get('type'), projet_id: fd.get('projet_id') || null, frequence: (fd.get('frequence') || '').trim() || null, duree_min: fd.get('duree_min') ? +fd.get('duree_min') : null, lieu: (fd.get('lieu') || '').trim() || null, actif: fd.get('actif') === 'on', participants: parts,
        personne_id: fd.get('type') === 'tete' ? parts.find(id => id !== moiId()) || null : null };
      if (d.querySelector('[name=tour_de_table]')) ligne.tour_de_table = fd.get('tour_de_table') === 'on'; // lot 41
      const q = s.id ? await sb.from('reunions_series').update(ligne).eq('id', s.id) : await sb.from('reunions_series').insert(ligne);
      if (q.error) { toast('Échec : ' + q.error.message); return false; }
      toast(s.id ? 'Série enregistrée' : 'Série créée'); await rafraichir();
    });
    // Participants : ceux du projet en tête.
    const sel = d.querySelector('[name=projet_id]');
    const trier = () => { const ids = new Set((S.participations || []).filter(x => x.projet_id === sel.value).map(x => x.personne_id)); const z = d.querySelector('.re-participants'); [...z.children].sort((a, b) => (ids.has(b.querySelector('input').value) - ids.has(a.querySelector('input').value))).forEach(x => z.appendChild(x)); };
    sel.onchange = trier; trier();
  }

  /* ================= Onglet Communications du projet ================= */
  function blocReunionsProjet(p) {
    if (!actif()) return '';
    const evts = (S.actions || []).filter(a => a.type === 'Événement' && (a.projet_id === p.id || reunionDe(a)?.projet_id === p.id)).sort((a, b) => (b.planifie_debut || '').localeCompare(a.planifie_debut || '')).slice(0, 12);
    const ss = (S.series || []).filter(s => s.projet_id === p.id);
    const lib = a => { const r = reunionDe(a); return r ? { prevue: finEvt(a) < Date.now() ? 'Compte rendu à faire' : 'Préparée', traitee: 'Traitée', sans_cr: 'Sans compte rendu' }[r.statut] : finEvt(a) < Date.now() ? '' : 'À préparer'; };
    return bloc('Réunions', evts.length, `${ss.length ? `<p class="gp-note">Séries : ${ss.map(s => `<button class="btn discret" data-re-serie="${s.id}">${esc(s.titre)}</button>`).join(' ')}</p>` : ''}${evts.length ? `<ul class="lignes">${evts.map(a => `<li class="ligne gp-ligne" data-re-evt="${a.id}" role="button" tabindex="0"><div><div class="titre">${tk('actions', a)}${esc(a.titre)}</div><div class="meta"><span>${esc(courtD(dateEvt(a)))}</span>${reunionDe(a) ? `<span>${esc(TYPES_REUNION[reunionDe(a).type])}</span>` : ''}${lib(a) ? `<span class="${lib(a) === 'Compte rendu à faire' ? 'rouge' : ''}">${esc(lib(a))}</span>` : ''}</div></div></li>`).join('')}</ul>` : vide('Aucune réunion liée au projet. Ajoute un événement au projet, puis « Réunion structurée ».')}`,
      `<button class="btn discret" data-re-nouvelle-reunion>＋ Réunion</button>`);
  }
  function brancherReunionsProjet(v, p) {
    v.querySelectorAll('[data-re-evt]').forEach(el => { const go = () => { const a = parId(S.actions, el.dataset.reEvt); if (a) ouvrirReunion(a); }; el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter') go(); }; });
    v.querySelectorAll('[data-re-serie]').forEach(b => b.onclick = e => { e.stopPropagation(); const s = parId(S.series, b.dataset.reSerie); if (s) ficheSerie(s); });
    v.querySelector('[data-re-nouvelle-reunion]')?.addEventListener('click', () => c.ouvrirAction({ type: 'Événement', statut: 'À faire', projet_id: p.id, domaine_id: p.domaine_id }));
  }

  // Bouton de la fiche d’un événement.
  const boutonEvenement = a => actif() && a.id && a.type === 'Événement' ? `<button type="button" class="btn" id="reunionStructuree" title="Préparer la réunion, coller le résumé Plaud, produire le PDF">${reunionDe(a)?.statut === 'traitee' ? 'Réunion · PDF' : 'Réunion structurée'}</button>` : '';

  return { actif, vues: { reunions: vueReunions }, ouvrirReunion, comptesRendusAFaire, blocReunionsProjet, brancherReunionsProjet, boutonEvenement, analyser, ordreDuJour, MODELES_PLAUD, TYPES_REUNION };
}
