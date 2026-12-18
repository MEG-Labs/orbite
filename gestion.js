import { tk, numero, avecNumero } from './tickets.js'; // lot 22 : numéros de tickets
import { boutonPdf, memoriserChamps } from './pdf.js'; // lot 39 : bouton « PDF ▾ » des fiches
const TABLES_PDF = ['livrables', 'risques', 'bloquants', 'decisions_a_prendre', 'demandes_changement', 'lecons', 'hypotheses']; // lot 39
import { imprimerHtml } from './lot15.js';
// ORBITE · Lots 29 à 35 : gestion de projet complète (migration supabase/migrations/20261212_gestion_projet.sql).
// Sans la migration, actif() est faux et ORBITE garde l’ancienne page projet.
//
//   Lot 29 : gabarits Léger / Standard / Complet, assistant de création, page projet à onglets, charte,
//            classement des projets existants (ORBITE propose, je confirme), archivage (plus de suppression).
//   Lot 30 : phases, livrables (LVB), registre des parties prenantes enrichi, matrice RACI.
//   Lot 31 : RAID : risques (RSQ), bloquants (BLQ), hypothèses, dépendances; point du lundi (bloquant, décision, risque).
//   Lot 32 : décisions à prendre (DCS une fois tranchées), référence de départ, demandes de changement (DMC).
//   Lot 33 : Kanban du projet (limite En cours, âge des cartes, flux) et mêlée perso du matin.
//   Lot 35 : santé sur 5 axes, rapport d’état, vue Portefeuille.
//   (Lot 34, les réunions, est dans reunions.js.)
//   (Lot 37, l’onglet Déploiement des projets multi-sites, est dans deploiement.js : c.D().)
//
// Seuils de départ (réglables ici, voir la spécification) :
export const SEUILS = {
  jalonProcheJours: 7,      // Délai ▲ : jalon dans 7 jours ou moins avec des tâches ouvertes
  budgetMargePct: 10,       // Budget ▲ : écart restant < 10 % du budget prévu
  dmcApprouveesMax: 2,      // Périmètre ■ : plus de 2 demandes de changement approuvées depuis la référence
  risqueEleve: 15,          // score ≥ 15 = élevé (■)
  risqueModere: 8,          // score 8 à 12 = modéré (▲)
  bloquantVieuxJours: 7,    // Risques ■ : bloquant ouvert depuis plus de 7 jours
  ageJaune: 7, ageRouge: 14, // Kanban : âge des cartes (jours dans la colonne)
  limiteEnCours: 3,         // limite par défaut (projets.limite_en_cours)
};

export const GABARITS = {
  leger: { l: 'Léger', ex: 'Ex. changer les pneus, repeindre une pièce.', onglets: ['apercu', 'travail', 'decisions'] },
  standard: { l: 'Standard', ex: 'Ex. petit projet avec des collègues, sans budget.', onglets: ['apercu', 'charte', 'parties', 'plan', 'travail', 'raid', 'decisions'] },
  complet: { l: 'Complet', ex: 'Ex. projet multi-parties avec budget et approbation.', onglets: ['apercu', 'charte', 'parties', 'plan', 'travail', 'raid', 'decisions', 'budget', 'communications', 'cloture'] },
};
const ONGLETS = { apercu: 'Aperçu', charte: 'Charte', parties: 'Parties prenantes', plan: 'Plan', deploiement: 'Déploiement', travail: 'Travail', raid: 'RAID', decisions: 'Décisions', budget: 'Budget', communications: 'Communications', cloture: 'Clôture' };
// Onglets qui ne dépendent pas du gabarit (lot 37 : Déploiement, seulement pour les projets multi-sites).
const HORS_GABARIT = ['deploiement'];
const ROLES = ['Sponsor', 'Lead / chargé de projet', 'Responsable de volet', 'Équipe de réalisation', 'Client / bénéficiaire', 'Fournisseur / expert', 'Approbateur'];
const NIVEAU3 = [['1', 'Faible'], ['2', 'Moyenne'], ['3', 'Élevée']];
const NIVEAU3_M = [['1', 'Faible'], ['2', 'Moyen'], ['3', 'Élevé']];
const ATTITUDES = [['soutien', 'Soutien'], ['neutre', 'Neutre'], ['prudent', 'Prudent'], ['resistant', 'Résistant']];
const STRATEGIES = [['eviter', 'Éviter'], ['reduire', 'Réduire'], ['transferer', 'Transférer'], ['accepter', 'Accepter']];
const STATUTS_RISQUE = [['ouvert', 'Ouvert'], ['clos', 'Clos'], ['survenu', 'Survenu']];
const STATUTS_LIVRABLE = [['a_faire', 'À faire'], ['en_cours', 'En cours'], ['livre', 'Livré'], ['accepte', 'Accepté'], ['refuse', 'Refusé']];
const STATUTS_HYP = [['a_verifier', 'À vérifier'], ['confirmee', 'Confirmée'], ['infirmee', 'Infirmée']];
const ESCALADES = [['1', '1 · relance'], ['2', '2 · sponsor'], ['3', '3 · décision']];
const OBJETS_DMC = [['cible', 'Date cible'], ['budget', 'Budget prévu'], ['perimetre', 'Périmètre'], ['livrable', 'Livrable']];
const CATEGORIES_LECON = [['planification', 'Planification'], ['fournisseurs', 'Fournisseurs'], ['communication', 'Communication'], ['technique', 'Technique'], ['securite', 'Sécurité'], ['autre', 'Autre']];
const PROBAS = [['1', '1 · rare'], ['2', '2 · peu probable'], ['3', '3 · possible'], ['4', '4 · probable'], ['5', '5 · quasi certain']];
const IMPACTS = [['1', '1 · négligeable'], ['2', '2 · mineur'], ['3', '3 · modéré'], ['4', '4 · majeur'], ['5', '5 · critique']];
// Colonnes du Kanban : statuts actuels des actions (aucune migration).
const COLONNES = [
  { k: 'traiter', l: 'À traiter', statuts: ['À traiter'] },
  { k: 'faire', l: 'À faire', statuts: ['À faire'] },
  { k: 'cours', l: 'En cours', statuts: ['En cours'] },
  { k: 'attente', l: 'En attente · Bloqué', statuts: ['En attente', 'Bloqué', 'En pause'] },
  { k: 'termine', l: 'Terminé · 7 j', statuts: ['Terminé'] },
];
const ETATS = { ok: ['●', 'En santé'], risque: ['▲', 'À surveiller'], ko: ['■', 'En difficulté'], na: ['—', 'Sans objet'] };
const ORDRE_ETAT = { na: 0, ok: 1, risque: 2, ko: 3 };
// Lot 39 : libellés repris par le PDF des fiches (pdf-fiches.js).
export const LIBELLES_GP = { ONGLETS, ROLES, NIVEAU3, NIVEAU3_M, ATTITUDES, STRATEGIES, STATUTS_RISQUE, STATUTS_LIVRABLE, STATUTS_HYP, ESCALADES, OBJETS_DMC, CATEGORIES_LECON, PROBAS, IMPACTS, ETATS };

export function installerGestion(c) {
  const { sb, S, esc, toast, parId, dialogue, rafraichir, aujourdhui, plusJours, jourDate } = c;
  const rendre = () => c.rendre();
  const actif = () => Array.isArray(S.livrables) && Array.isArray(S.bloquants) && Array.isArray(S.risques);

  /* ================= Petits outils ================= */
  const norm = t => (t || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const pers = id => parId(S.personnes || [], id);
  const nomP = id => pers(id)?.nom || '';
  const moiId = () => (S.personnes || []).find(p => p.est_titulaire)?.id || null;
  const jourDe = iso => iso ? c.cleJour(iso) : null;
  const ecartJours = (de, a) => Math.round((new Date(a + 'T12:00:00Z') - new Date(de + 'T12:00:00Z')) / 864e5);
  const projet = id => parId(S.projets || [], id);
  const de = (liste, pid) => (S[liste] || []).filter(x => x.projet_id === pid);
  const livrables = pid => de('livrables', pid).sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || a.ref - b.ref);
  const phases = pid => de('phases', pid).sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
  const parts = pid => (S.participations || []).filter(x => x.projet_id === pid && x.statut !== 'Inactif');
  const actionsDe = pid => (S.actions || []).filter(a => a.projet_id === pid);
  const bloquantsOuverts = pid => de('bloquants', pid).filter(b => !b.leve_le);
  const risquesOuverts = pid => de('risques', pid).filter(r => r.statut === 'ouvert');
  const dapEnAttente = pid => de('dap', pid).filter(d => d.statut === 'en_attente');
  const liensBloquant = id => (S.bloquantsLiens || []).filter(l => l.bloquant_id === id);
  const bloquantsDeAction = aid => (S.bloquantsLiens || []).filter(l => l.action_id === aid).map(l => parId(S.bloquants, l.bloquant_id)).filter(b => b && !b.leve_le);
  const libRef = (table, o, titre) => avecNumero(table, o, titre);
  const bloc = (titre, nb, corps, outils = '', cls = '') => `<section class="bloc ${cls}"><header><h2>${titre}${nb != null ? ` <span class="nb">${nb}</span>` : ''}</h2>${outils}</header>${corps}</section>`;
  const vide = t => `<div class="vide">${esc(t)}</div>`;
  const pastille = (etat, txt) => `<span class="gp-etat gp-${etat}"><span aria-hidden="true">${ETATS[etat][0]}</span> ${esc(txt ?? ETATS[etat][1])}</span>`;
  const optsListe = (liste, val, { vide: avecVide = true, lib = 'nom' } = {}) => (avecVide ? '<option value="">—</option>' : '') +
    liste.map(x => `<option value="${esc(x.id)}" ${x.id === val ? 'selected' : ''}>${esc(typeof lib === 'function' ? lib(x) : x[lib])}</option>`).join('');
  const optsPaires = (paires, val, avecVide = false) => (avecVide ? '<option value="">—</option>' : '') +
    paires.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const personnesActives = () => (S.personnes || []).filter(p => p.actif !== false).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const aideNb = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
  const courtD = cle => cle ? jourDate(cle) : '';
  const lignesTexte = t => (t || '').split('\n').map(x => x.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

  /* ================= Formulaire générique (fiches des registres) ================= */
  // champs : { k, l, t: text|textarea|date|number|select|personne|bool|cases, o: [[val, lib]], req, large, aide, rows, ph }
  function champHtml(f, v) {
    const req = f.req ? 'required' : '', etoile = f.req ? ' *' : '', aide = f.aide ? ` <i class="aide">(${esc(f.aide)})</i>` : '';
    const lib = `<span>${esc(f.l)}${etoile}${aide}</span>`, cls = `champ${f.large || f.t === 'textarea' || f.t === 'cases' ? ' large' : ''}`;
    if (f.t === 'textarea') return `<label class="${cls}">${lib}<textarea name="${f.k}" rows="${f.rows || 3}" ${req} placeholder="${esc(f.ph || '')}">${esc(v ?? '')}</textarea></label>`;
    if (f.t === 'select') return `<label class="${cls}">${lib}<select name="${f.k}" ${req}>${optsPaires(f.o, v, !f.req)}</select></label>`;
    if (f.t === 'personne') return `<label class="${cls}">${lib}<select name="${f.k}" ${req}>${optsListe(personnesActives().concat(v && !personnesActives().some(p => p.id === v) && pers(v) ? [pers(v)] : []), v)}</select></label>`;
    if (f.t === 'bool') return `<label class="champ case"><input type="checkbox" name="${f.k}" ${v ? 'checked' : ''}><span>${esc(f.l)}</span></label>`;
    if (f.t === 'cases') return `<fieldset class="${cls}"><legend>${esc(f.l)}</legend><div class="gp-cases">${f.o.map(([val, l]) => `<label class="champ case"><input type="checkbox" name="${f.k}" value="${esc(val)}" ${(v || []).includes(val) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('') || '<span class="aide">Aucun choix possible.</span>'}</div></fieldset>`;
    const type = f.t === 'date' ? 'date' : f.t === 'number' ? 'number' : 'text';
    return `<label class="${cls}">${lib}<input type="${type}" name="${f.k}" value="${esc(v ?? '')}" ${req} ${f.t === 'number' ? 'step="any"' : ''} placeholder="${esc(f.ph || '')}" ${f.max ? `maxlength="${f.max}"` : ''}></label>`;
  }
  function lireChamp(f, fd) {
    if (f.t === 'bool') return fd.get(f.k) === 'on';
    if (f.t === 'cases') return fd.getAll(f.k);
    const x = (fd.get(f.k) ?? '').toString().trim();
    if (x === '') return null;
    if (f.t === 'number' || f.num) return +x;
    return x;
  }
  // Ouvre une fiche. table : insertion / mise à jour directe; sinon enregistrer(val) fait le travail (renvoie false = rester ouvert).
  function fiche({ titre, table, ligne = {}, champs, avant, apres, enregistrer, supprimer, pied = '', boutons = '', brancher, large = false }) {
    const nouveau = !ligne.id;
    const pdf = !nouveau && TABLES_PDF.includes(table); // lot 39 : bouton « PDF ▾ »
    if (pdf) memoriserChamps(table, ligne, titre, champs);
    const d = dialogue(`<form>
      <div class="tete-d"><h2>${ligne.id && table ? tk(table, ligne) : ''}${esc(titre)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">${champs.map(f => f.section ? `<p class="section-fiche">${esc(f.section)}</p>` : f.html ? f.html : champHtml(f, ligne[f.k])).join('')}${pied}</div>
      <div class="pied">${!nouveau && supprimer ? `<button type="button" class="btn danger gauche" data-gp-suppr>${esc(supprimer.lib || 'Supprimer')}</button>` : ''}${boutons}${pdf ? boutonPdf(table, ligne.id) : ''}
        <button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async (fd, dlg) => {
      const val = {};
      champs.filter(f => f.k && !f.virtuel).forEach(f => { val[f.k] = lireChamp(f, fd); });
      if (avant) { const r = await avant(val, fd, dlg); if (r === false) return false; }
      if (enregistrer) { const r = await enregistrer(val, fd, dlg); if (r === false) return false; await rafraichir(); return; }
      const r = nouveau ? await sb.from(table).insert(val).select('*').single() : await sb.from(table).update(val).eq('id', ligne.id).select('*').single();
      if (r.error) { toast('Échec : ' + messageErreur(r.error)); return false; }
      const probleme = apres ? await apres(r.data, val, fd) : null;
      toast(typeof probleme === 'string' ? `Enregistré, mais : ${probleme}` : `${nouveau ? 'Ajouté' : 'Enregistré'}${numero(table, r.data) ? ' : ' + numero(table, r.data) : ''}`);
      await rafraichir();
    });
    if (large) d.classList.add('gp-large');
    const s = d.querySelector('[data-gp-suppr]');
    if (s) s.onclick = async () => {
      if (s.dataset.ok !== '1') { s.dataset.ok = '1'; s.textContent = supprimer.confirmer || 'Confirmer'; return; }
      const err = await supprimer.faire();
      if (err) return toast('Échec : ' + err);
      d.close(); toast(supprimer.fait || 'Supprimé'); rafraichir();
    };
    if (brancher) brancher(d);
    return d;
  }
  const messageErreur = e => (e?.message || String(e)).replace(/^.*?ERROR:\s*/, '');

  /* ================= Santé sur 5 axes (lot 35) ================= */
  function coutPrevu(p) {
    const M = c.M();
    return M?.coutPrevu ? M.coutPrevu(p) : null;
  }
  function axes(p) {
    const auj = aujourdhui(), acts = actionsDe(p.id), ouverts = acts.filter(c.ouvert);
    const dateA = a => a.echeance || jourDe(a.planifie_debut);
    // Délai
    const jalons = ouverts.filter(a => a.type === 'Jalon');
    const jalDep = jalons.filter(a => dateA(a) && dateA(a) < auj);
    let delai;
    if (p.nb_retards > 0 || (p.cible && p.cible < auj) || jalDep.length) {
      const pq = [p.nb_retards ? aideNb(p.nb_retards, 'tâche en retard', 'tâches en retard') : '', p.cible && p.cible < auj ? 'cible dépassée' : '', jalDep.length ? aideNb(jalDep.length, 'jalon dépassé', 'jalons dépassés') : ''].filter(Boolean);
      delai = { e: 'ko', t: pq.join(', ') + '.' };
    } else {
      const proche = jalons.filter(a => dateA(a) && dateA(a) <= plusJours(auj, SEUILS.jalonProcheJours))
        .find(j => ouverts.some(a => a.type === 'Tâche' && (!j.livrable_id || a.livrable_id === j.livrable_id)));
      delai = proche ? { e: 'risque', t: `Jalon « ${proche.titre} » le ${courtD(dateA(proche))}, tâches encore ouvertes.` } : { e: 'ok', t: 'Tâches et jalons à jour.' };
    }
    // Budget
    let budget;
    if (!p.budget_prevu) budget = { e: 'na', t: 'Aucun budget suivi.' };
    else {
      const cout = coutPrevu(p);
      if (cout == null) budget = { e: 'na', t: 'Budget non calculé.' };
      else {
        const ecart = +p.budget_prevu - cout;
        budget = ecart < 0 ? { e: 'ko', t: `Coût prévu supérieur au budget de ${fmtArgent(-ecart)}.` }
          : ecart < +p.budget_prevu * SEUILS.budgetMargePct / 100 ? { e: 'risque', t: `Écart restant ${fmtArgent(ecart)} (moins de ${SEUILS.budgetMargePct} %).` }
          : { e: 'ok', t: `Écart restant ${fmtArgent(ecart)}.` };
      }
    }
    // Périmètre
    const dmc = de('dmc', p.id);
    const approuvees = dmc.filter(d => d.statut === 'approuvee' && (!p.reference_le || d.decide_le >= jourDe(p.reference_le)));
    const soumises = dmc.filter(d => d.statut === 'soumise');
    const perimetre = approuvees.length > SEUILS.dmcApprouveesMax ? { e: 'ko', t: `${approuvees.length} demandes de changement approuvées depuis la référence.` }
      : soumises.length ? { e: 'risque', t: aideNb(soumises.length, 'demande de changement en attente', 'demandes de changement en attente') + '.' }
      : { e: 'ok', t: 'Aucune demande de changement ouverte.' };
    // Risques
    const rs = risquesOuverts(p.id), bl = bloquantsOuverts(p.id);
    const eleves = rs.filter(r => r.score >= SEUILS.risqueEleve), moderes = rs.filter(r => r.score >= SEUILS.risqueModere && r.score < SEUILS.risqueEleve);
    const vieux = bl.filter(b => ecartJours(b.ouvert_le, auj) > SEUILS.bloquantVieuxJours);
    const risques = eleves.length || vieux.length ? { e: 'ko', t: [eleves.length ? aideNb(eleves.length, `risque de score ${SEUILS.risqueEleve}+`, `risques de score ${SEUILS.risqueEleve}+`) : '', vieux.length ? aideNb(vieux.length, `bloquant de plus de ${SEUILS.bloquantVieuxJours} j`, `bloquants de plus de ${SEUILS.bloquantVieuxJours} j`) : ''].filter(Boolean).join(', ') + '.' }
      : moderes.length || bl.length ? { e: 'risque', t: [moderes.length ? aideNb(moderes.length, 'risque modéré', 'risques modérés') : '', bl.length ? aideNb(bl.length, 'bloquant ouvert', 'bloquants ouverts') : ''].filter(Boolean).join(', ') + '.' }
      : { e: 'ok', t: 'Aucun risque élevé ni bloquant.' };
    // Ressources
    const limite = p.limite_en_cours || SEUILS.limiteEnCours;
    const enCours = ouverts.filter(a => a.statut === 'En cours' && a.type !== 'Événement').length;
    const raciUtilise = livrables(p.id).some(l => (S.raci || []).some(r => r.livrable_id === l.id));
    const sansR = raciUtilise ? livrables(p.id).filter(l => !['accepte', 'refuse'].includes(l.statut) && !(S.raci || []).some(r => r.livrable_id === l.id && r.lettre === 'R')) : [];
    const ressources = enCours >= limite + 2 || sansR.length ? { e: 'ko', t: [enCours >= limite + 2 ? `${enCours} tâches En cours pour une limite de ${limite}` : '', sansR.length ? aideNb(sansR.length, 'livrable sans R', 'livrables sans R') : ''].filter(Boolean).join(', ') + '.' }
      : enCours > limite ? { e: 'risque', t: `${enCours} tâches En cours pour une limite de ${limite}.` }
      : { e: 'ok', t: `${enCours} En cours · limite ${limite}.` };
    return { delai, budget, perimetre, risques, ressources };
  }
  const NOMS_AXES = { delai: 'Délai', budget: 'Budget', perimetre: 'Périmètre', risques: 'Risques', ressources: 'Ressources' };
  // Santé globale (listes, Kanban des projets, point du lundi) : l’axe le plus défavorable, dans le vocabulaire d’avant.
  function santeGlobale(p) {
    if (!['Actif', 'En pause'].includes(p.statut)) return 'neutre';
    const ax = axes(p), pire = Object.values(ax).reduce((m, a) => ORDRE_ETAT[a.e] > ORDRE_ETAT[m] ? a.e : m, 'na');
    if (pire === 'ko') return 'ko';
    if (pire === 'risque') return 'risque';
    if (!p.nb_taches && !livrables(p.id).length) return 'neutre';
    return 'ok';
  }
  const fmtArgent = n => new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(n || 0);
  function tuilesAxes(p, { compact = false } = {}) {
    const ax = axes(p);
    return `<div class="gp-axes ${compact ? 'compact' : ''}">${Object.entries(ax).map(([k, a]) => `<div class="bloc gp-axe gp-axe-${a.e}"><div class="gp-axe-nom">${NOMS_AXES[k]}</div>${pastille(a.e)}${compact ? '' : `<div class="aide">${esc(a.t)}</div>`}</div>`).join('')}</div>`;
  }

  /* ================= Gabarits (lot 29) ================= */
  const gabaritDe = p => p.gabarit || null;
  function ongletsDe(p) {
    const g = GABARITS[gabaritDe(p) || 'standard'];
    const liste = (S.filtres?.gpTousOnglets ? Object.keys(ONGLETS) : g.onglets).filter(k => !HORS_GABARIT.includes(k));
    // Lot 37 : onglet Déploiement (projet multi-sites), après Plan (ou après Aperçu en gabarit Léger).
    if (c.D?.()?.estActive?.(p)) liste.splice(liste.includes('plan') ? liste.indexOf('plan') + 1 : 1, 0, 'deploiement');
    return liste;
  }
  // Ce qui manque pour satisfaire un gabarit (liste de libellés).
  function manquants(p, g) {
    const m = [];
    if (!p.titre) m.push('nom');
    if (!p.domaine_id) m.push('domaine');
    if (!p.resultat_attendu) m.push('résultat attendu');
    if (!p.cible) m.push('date cible');
    if (g === 'leger') return m;
    if (!p.objectif) m.push('objectif');
    if (!p.critere_reussite) m.push('critères de réussite');
    if (!p.perimetre_inclus) m.push('périmètre inclus');
    if (!p.perimetre_exclu) m.push('périmètre exclu');
    if (!parts(p.id).length) m.push('au moins une partie prenante');
    if (!livrables(p.id).length) m.push('au moins un livrable');
    if (!actionsDe(p.id).some(a => a.type === 'Jalon')) m.push('au moins un jalon');
    const nr = de('risques', p.id).length; if (nr < 3) m.push(`${3 - nr} risque${3 - nr > 1 ? 's' : ''} de départ`);
    if (g === 'standard') return m;
    if (!p.contraintes) m.push('contraintes');
    if (!de('hypotheses', p.id).length) m.push('au moins une hypothèse');
    if (parts(p.id).some(x => !x.influence || !x.interet)) m.push('influence et intérêt de chaque partie prenante');
    if (livrables(p.id).some(l => raciErreurs(l).length)) m.push('RACI valide (un A et au moins un R par livrable)');
    if (!phases(p.id).length) m.push('au moins une phase');
    if (!p.gouvernance) m.push('gouvernance');
    if (!p.budget_prevu) m.push('budget prévu');
    return m;
  }
  // Proposition de gabarit pour un projet existant (spécification, section 23.1).
  function proposition(p) {
    const lignesBudget = (S.budget || []).some(l => l.projet_id === p.id);
    const ps = parts(p.id);
    const roleFort = ps.some(x => (x.roles || []).some(r => ['Sponsor', 'Approbateur'].includes(r)));
    if ((p.budget_prevu || lignesBudget) && (ps.length >= 3 || roleFort)) return { g: 'complet', pourquoi: `budget${ps.length >= 3 ? ` et ${ps.length} parties prenantes` : ' et un rôle Sponsor ou Approbateur'}` };
    const ouverture = p.objectif && p.critere_reussite;
    if (ps.length || ouverture || (p.nb_taches || 0) >= 10) return { g: 'standard', pourquoi: [ps.length ? aideNb(ps.length, 'partie prenante', 'parties prenantes') : '', ouverture ? 'acte d’ouverture rempli' : '', (p.nb_taches || 0) >= 10 ? `${p.nb_taches} tâches` : ''].filter(Boolean).join(', ') };
    return { g: 'leger', pourquoi: 'ni budget, ni partie prenante, ni acte d’ouverture, moins de 10 tâches' };
  }
  const aClasser = () => (S.projets || []).filter(p => !p.gabarit);
  function bandeauClassement() {
    if (!actif()) return '';
    const n = aClasser().length;
    return n ? `<div class="bloc signal gp-bandeau"><div><b>${aideNb(n, 'projet à classer', 'projets à classer')}</b> · ORBITE propose un gabarit (Léger, Standard ou Complet) pour chacun; tu confirmes.</div><button class="btn primaire" data-gp-classer>Classer les projets…</button></div>` : '';
  }
  function ouvrirClassement() {
    const liste = aClasser().sort((a, b) => a.titre.localeCompare(b.titre, 'fr'));
    if (!liste.length) return toast('Tous les projets ont un gabarit.');
    const d = dialogue(`<form>
      <div class="tete-d"><h2>Classer les projets existants</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <p class="aide champ large">Règle : <b>Complet</b> = un budget et au moins 3 parties prenantes ou un rôle Sponsor / Approbateur · <b>Standard</b> = au moins une partie prenante, un acte d’ouverture rempli ou au moins 10 tâches · <b>Léger</b> = le reste. Les projets clos gardent leur contenu (lecture seule); seul le gabarit est enregistré.</p>
        <div class="champ large gp-table-defile"><table class="gp-table"><thead><tr><th>Projet</th><th>Statut</th><th>Gabarit</th><th>Raison</th></tr></thead><tbody>
          ${liste.map(p => { const pr = proposition(p); return `<tr><td>${tk('projets', p)}${esc(p.titre)}</td><td>${esc(p.statut)}</td>
            <td><select name="g_${p.id}" aria-label="Gabarit de ${esc(p.titre)}">${optsPaires(Object.entries(GABARITS).map(([k, g]) => [k, g.l]), pr.g)}</select></td><td class="aide">${esc(pr.pourquoi)}</td></tr>`; }).join('')}
        </tbody></table></div>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Plus tard</button><button type="submit" class="btn primaire">Tout confirmer</button></div>
    </form>`, async fd => {
      let ko = 0;
      for (const p of liste) {
        const g = fd.get('g_' + p.id);
        const { error } = await sb.from('projets').update({ gabarit: g }).eq('id', p.id);
        if (error) { ko++; console.warn(p.titre, error.message); }
      }
      toast(ko ? `${liste.length - ko} classés, ${ko} en échec` : `${liste.length} projets classés`);
      await rafraichir();
    });
    d.classList.add('gp-large');
  }
  function changerGabarit(p) {
    const d = dialogue(`<form>
      <div class="tete-d"><h2>Gabarit du projet</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <div class="champ large gp-gabarits">${Object.entries(GABARITS).map(([k, g]) => `<label class="gp-gabarit"><input type="radio" name="gabarit" value="${k}" ${gabaritDe(p) === k ? 'checked' : ''}><b>${g.l}</b><span class="aide">${esc(g.ex)}</span>
          <span class="aide">${manquants(p, k).length ? 'Manque : ' + esc(manquants(p, k).join(', ')) : '✓ Rien ne manque'}</span></label>`).join('')}</div>
        <p class="aide champ large">Monter de gabarit : ORBITE liste ce qui manque. Descendre masque des onglets sans rien effacer.</p>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async fd => {
      const g = fd.get('gabarit'); if (!g) return false;
      const { error } = await sb.from('projets').update({ gabarit: g }).eq('id', p.id);
      if (error) { toast('Échec : ' + messageErreur(error)); return false; }
      toast(`Gabarit ${GABARITS[g].l}${manquants(p, g).length ? ' · ' + aideNb(manquants(p, g).length, 'élément à compléter', 'éléments à compléter') : ''}`);
      await rafraichir();
    });
    return d;
  }

  /* ================= Assistant de création (lot 29) ================= */
  const ETAPES = {
    leger: ['gabarit', 'identite', 'cadrage'],
    standard: ['gabarit', 'identite', 'cadrage', 'parties', 'plan', 'risques'],
    complet: ['gabarit', 'identite', 'cadrage', 'parties', 'plan', 'raci', 'risques', 'gouvernance'],
  };
  const LIB_ETAPES = { gabarit: 'Gabarit', identite: 'Identité', cadrage: 'Cadrage', parties: 'Parties prenantes', plan: 'Plan', raci: 'RACI', risques: 'Risques', gouvernance: 'Gouvernance' };
  function assistant(pre = {}) {
    const x = { gabarit: 'standard', q1: 'non', q2: 'non', q3: 'non', statut: 'Actif', nature: 'Projet ponctuel', niveau: 'Projet', ...pre,
      parts: [], livrables: [{ titre: '', date_cible: '' }], jalons: [{ titre: '', date: '' }], phases: [], risques: [{ titre: '', probabilite: '3', impact: '3' }, { titre: '', probabilite: '3', impact: '3' }, { titre: '', probabilite: '3', impact: '3' }], raci: {} };
    if (pre.responsable_id == null && moiId()) x.responsable_id = moiId();
    let i = 0;
    const etapes = () => ETAPES[x.gabarit];
    const d = dialogue(`<form class="gp-assistant"><div class="tete-d"><h2>Nouveau projet</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="gp-etapes" data-etapes></div><div class="corps" data-corps></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="button" class="btn" data-retour>‹ Retour</button><button type="submit" class="btn primaire" data-suivant>Suivant ›</button></div></form>`,
      async () => {
        if (!lireEtape()) return false;
        if (i < etapes().length - 1) { i++; dessiner(); return false; }
        return await creer();
      });
    d.classList.add('gp-large');
    const f = d.querySelector('form'), corps = d.querySelector('[data-corps]');
    const suggestion = () => { const n = ['q1', 'q2', 'q3'].filter(k => x[k] === 'oui').length; return n === 0 ? 'leger' : n === 3 ? 'complet' : 'standard'; };
    function oui(name, lib) { return `<div class="gp-question"><span>${lib}</span><span class="gp-seg">${['oui', 'non'].map(v => `<label><input type="radio" name="${name}" value="${v}" ${x[name] === v ? 'checked' : ''}><span>${v === 'oui' ? 'Oui' : 'Non'}</span></label>`).join('')}</span></div>`; }
    function ligneParts(r, k) {
      return `<div class="gp-ligne-saisie" data-ligne="${k}">
        <select name="pp_personne_${k}" aria-label="Partie prenante">${optsListe(personnesActives(), r.personne_id)}<option value="__nouvelle">＋ Nouvelle fiche…</option></select>
        <select name="pp_role_${k}" aria-label="Rôle">${optsPaires(ROLES.map(r2 => [r2, r2]), r.role, true)}</select>
        ${x.gabarit === 'complet' ? `<select name="pp_influence_${k}" aria-label="Influence">${optsPaires(NIVEAU3.map(([v, l]) => [v, 'Influence ' + l.toLowerCase()]), r.influence, true)}</select>
        <select name="pp_interet_${k}" aria-label="Intérêt">${optsPaires(NIVEAU3_M.map(([v, l]) => [v, 'Intérêt ' + l.toLowerCase()]), r.interet, true)}</select>
        <select name="pp_attitude_${k}" aria-label="Attitude">${optsPaires(ATTITUDES, r.attitude, true)}</select>` : ''}
        <button type="button" class="btn discret" data-retirer="parts:${k}" aria-label="Retirer">✕</button></div>`;
    }
    const corpsEtape = {
      gabarit: () => `<fieldset class="champ large"><legend>Trois questions pour suggérer un gabarit</legend>
          ${oui('q1', 'Le projet a-t-il un budget à suivre ?')}${oui('q2', 'Implique-t-il d’autres personnes (collègues, fournisseurs) ?')}${oui('q3', 'Doit-il être approuvé formellement par quelqu’un ?')}
          <p class="aide">Aucun oui → Léger · 1 ou 2 → Standard · 3 → Complet. Suggestion : <b data-sugg>${GABARITS[suggestion()].l}</b>.</p></fieldset>
        <div class="champ large gp-gabarits">${Object.entries(GABARITS).map(([k, g]) => `<label class="gp-gabarit"><input type="radio" name="gabarit" value="${k}" ${x.gabarit === k ? 'checked' : ''}><b>${g.l}</b><span class="aide">${esc(g.ex)}</span>
          <span class="aide">Onglets : ${g.onglets.map(o => ONGLETS[o]).join(', ')}.</span></label>`).join('')}</div>`,
      identite: () => `<label class="champ large"><span>Nom *</span><input name="titre" required value="${esc(x.titre || '')}" autofocus></label>
        <label class="champ"><span>Domaine *</span><select name="domaine_id" required>${optsListe(S.domaines || [], x.domaine_id)}</select></label>
        <label class="champ"><span>Statut</span><select name="statut">${optsPaires(c.STATUTS_PROJET.filter(s => !['Terminé', 'Annulé', 'Abandonné'].includes(s)).map(s => [s, s]), x.statut)}</select></label>
        <label class="champ"><span>Nature</span><select name="nature">${optsPaires([['Projet ponctuel', 'Projet ponctuel'], ['Amélioration continue', 'Amélioration continue']], x.nature)}</select></label>
        <label class="champ"><span>Niveau</span><select name="niveau">${optsPaires([['Objectif', 'Objectif'], ['Projet', 'Projet'], ['Sous-projet', 'Sous-projet']], x.niveau)}</select></label>
        <label class="champ"><span>Priorité</span><select name="priorite">${optsPaires(Object.entries(c.PRIOS), x.priorite, true)}</select></label>
        <label class="champ"><span>Responsable</span><select name="responsable_id">${optsListe(personnesActives(), x.responsable_id)}</select></label>
        <label class="champ"><span>Projet parent</span><select name="parent_id">${optsListe((S.projets || []).filter(p => (!p.archive_le && !['Terminé', 'Annulé', 'Abandonné'].includes(p.statut)) || p.id === x.parent_id), x.parent_id, { lib: p => avecNumero('projets', p, p.titre) })}</select></label>
        <label class="champ"><span>Début</span><input type="date" name="debut" value="${esc(x.debut || '')}"></label>
        <label class="champ"><span>Cible *</span><input type="date" name="cible" required value="${esc(x.cible || '')}"></label>`,
      cadrage: () => {
        const lec = (S.lecons || []).filter(l => { const pp = projet(l.projet_id); return x.domaine_id && pp && pp.domaine_id === x.domaine_id; }).slice(-5).reverse();
        const std = x.gabarit !== 'leger';
        return `${lec.length ? `<div class="champ large gp-lecons-rappel"><span>À retenir des projets du même domaine</span><ul>${lec.map(l => `<li>${esc(l.texte)}</li>`).join('')}</ul></div>` : ''}
        <label class="champ large"><span>Résultat attendu * <i class="aide">(quel changement concret doit être obtenu ?)</i></span><textarea name="resultat_attendu" rows="2" required>${esc(x.resultat_attendu || '')}</textarea></label>
        ${std ? `<label class="champ large"><span>Problème <i class="aide">(situation actuelle à corriger)</i></span><textarea name="probleme" rows="2">${esc(x.probleme || '')}</textarea></label>
        <label class="champ large"><span>Objectif * <i class="aide">(une phrase)</i></span><input name="objectif" required maxlength="300" value="${esc(x.objectif || '')}"></label>
        <label class="champ large"><span>Critères de réussite * <i class="aide">(un par ligne)</i></span><textarea name="critere_reussite" rows="3" required>${esc(x.critere_reussite || '')}</textarea></label>
        <label class="champ"><span>Périmètre inclus *</span><textarea name="perimetre_inclus" rows="3" required>${esc(x.perimetre_inclus || '')}</textarea></label>
        <label class="champ"><span>Périmètre exclu *</span><textarea name="perimetre_exclu" rows="3" required>${esc(x.perimetre_exclu || '')}</textarea></label>` : ''}
        ${x.gabarit === 'complet' ? `<label class="champ large"><span>Hypothèses * <i class="aide">(une par ligne; elles vont au registre RAID)</i></span><textarea name="hypotheses" rows="3" required>${esc(x.hypotheses || '')}</textarea></label>
        <label class="champ large"><span>Contraintes * <i class="aide">(date, budget, règlement, ressources)</i></span><textarea name="contraintes" rows="2" required>${esc(x.contraintes || '')}</textarea></label>` : ''}`;
      },
      parties: () => `<p class="aide champ large">Choisis dans tes fiches ou crée une fiche sur place. ${x.gabarit === 'complet' ? 'Influence, intérêt et attitude sont exigés en Complet.' : 'Au moins une partie prenante.'}</p>
        <div class="champ large" data-liste="parts">${(x.parts.length ? x.parts : [{}]).map(ligneParts).join('')}</div>
        <div class="champ large"><button type="button" class="btn" data-ajouter="parts">＋ Partie prenante</button></div>`,
      plan: () => `<div class="champ large"><span>Livrables * <i class="aide">(résultats concrets et vérifiables)</i></span><div data-liste="livrables">${x.livrables.map((l, k) => `<div class="gp-ligne-saisie" data-ligne="${k}"><input name="lv_titre_${k}" placeholder="Livrable (ex. Plans du quai)" value="${esc(l.titre)}" aria-label="Livrable"><input type="date" name="lv_date_${k}" value="${esc(l.date_cible || '')}" aria-label="Date cible du livrable"><button type="button" class="btn discret" data-retirer="livrables:${k}" aria-label="Retirer">✕</button></div>`).join('')}</div>
          <button type="button" class="btn" data-ajouter="livrables">＋ Livrable</button></div>
        <div class="champ large"><span>Jalons * <i class="aide">(dates clés)</i></span><div data-liste="jalons">${x.jalons.map((j, k) => `<div class="gp-ligne-saisie" data-ligne="${k}"><input name="jl_titre_${k}" placeholder="Jalon (ex. Plans approuvés)" value="${esc(j.titre)}" aria-label="Jalon"><input type="date" name="jl_date_${k}" value="${esc(j.date || '')}" aria-label="Date du jalon"><button type="button" class="btn discret" data-retirer="jalons:${k}" aria-label="Retirer">✕</button></div>`).join('')}</div>
          <button type="button" class="btn" data-ajouter="jalons">＋ Jalon</button></div>
        ${x.gabarit === 'complet' ? `<div class="champ large"><span>Phases * <i class="aide">(une par ligne, dans l’ordre)</i></span><textarea name="phases" rows="3" required>${esc(x.phases.join('\n'))}</textarea></div>` : ''}`,
      raci: () => {
        const lv = x.livrables.filter(l => l.titre.trim()), ps = x.parts.filter(p => p.personne_id);
        if (!lv.length || !ps.length) return '<p class="champ large aide">Le RACI demande au moins un livrable et une partie prenante (étapes précédentes).</p>';
        return `<p class="aide champ large">R réalise · A approuve (un seul par livrable) · C consulté · I informé.</p><div class="champ large gp-table-defile"><table class="gp-table gp-raci"><thead><tr><th>Livrable</th>${ps.map(p => `<th>${esc(nomP(p.personne_id))}</th>`).join('')}</tr></thead><tbody>
          ${lv.map((l, li) => `<tr><td>${esc(l.titre)}</td>${ps.map(p => `<td><select name="raci_${li}_${p.personne_id}" aria-label="${esc(l.titre)} — ${esc(nomP(p.personne_id))}">${optsPaires([['R', 'R'], ['A', 'A'], ['C', 'C'], ['I', 'I']], x.raci[`${li}_${p.personne_id}`], true)}</select></td>`).join('')}</tr>`).join('')}
        </tbody></table></div>`;
      },
      risques: () => `<p class="aide champ large">Trois risques de départ : ce qui pourrait nuire au projet. Score = probabilité × impact.</p>
        <div class="champ large" data-liste="risques">${x.risques.map((r, k) => `<div class="gp-ligne-saisie" data-ligne="${k}"><input name="rs_titre_${k}" placeholder="Risque ${k + 1}" value="${esc(r.titre)}" required aria-label="Risque ${k + 1}">
          <select name="rs_proba_${k}" aria-label="Probabilité">${optsPaires(PROBAS, r.probabilite)}</select><select name="rs_impact_${k}" aria-label="Impact">${optsPaires(IMPACTS, r.impact)}</select></div>`).join('')}</div>`,
      gouvernance: () => `<label class="champ large"><span>Gouvernance * <i class="aide">(fréquence de suivi, instance, qui décide)</i></span><textarea name="gouvernance" rows="2" required placeholder="Ex. revue de projet aux 2 semaines; comité mensuel">${esc(x.gouvernance || '')}</textarea></label>
        <label class="champ"><span>Qui approuve *</span><select name="approbateur_id" required>${optsListe(personnesActives(), x.approbateur_id)}</select></label>
        <label class="champ"><span>Budget prévu ($) *</span><input type="number" step="0.01" name="budget_prevu" required value="${esc(x.budget_prevu ?? '')}"></label>`,
    };
    function dessiner() {
      const et = etapes();
      d.querySelector('[data-etapes]').innerHTML = `<ol>${et.map((e, k) => `<li class="${k === i ? 'actif' : k < i ? 'fait' : ''}">${k + 1} · ${LIB_ETAPES[e]}</li>`).join('')}</ol>`;
      corps.innerHTML = corpsEtape[et[i]]();
      d.querySelector('[data-retour]').hidden = i === 0;
      d.querySelector('[data-suivant]').textContent = i === et.length - 1 ? 'Créer le projet' : `Suivant : ${LIB_ETAPES[et[i + 1]]} ›`;
      corps.querySelectorAll('[name=q1],[name=q2],[name=q3]').forEach(r => r.onchange = () => { x[r.name] = r.value; const s = suggestion(); corps.querySelector('[data-sugg]').textContent = GABARITS[s].l; const rr = corps.querySelector(`[name=gabarit][value=${s}]`); if (rr) rr.checked = true; x.gabarit = s; });
      corps.querySelectorAll('[name=gabarit]').forEach(r => r.onchange = () => { x.gabarit = r.value; dessiner(); });
      corps.querySelectorAll('[data-ajouter]').forEach(b => b.onclick = () => { lireEtape(false); const k = b.dataset.ajouter; x[k].push(k === 'parts' ? {} : k === 'jalons' ? { titre: '', date: '' } : { titre: '', date_cible: '' }); dessiner(); });
      corps.querySelectorAll('[data-retirer]').forEach(b => b.onclick = () => { lireEtape(false); const [k, n] = b.dataset.retirer.split(':'); x[k].splice(+n, 1); dessiner(); });
      corps.querySelectorAll('select[name^=pp_personne_]').forEach(s => s.onchange = async () => {
        if (s.value !== '__nouvelle') return;
        const nom = prompt('Nom de la nouvelle fiche (personne, équipe ou compagnie) :');
        if (!nom || !nom.trim()) { s.value = ''; return; }
        const r = await sb.from('personnes').insert({ nom: nom.trim(), nature: 'Personne' }).select('*').single();
        if (r.error) { toast('Échec : ' + r.error.message); s.value = ''; return; }
        S.personnes.push(r.data); lireEtape(false); const k = +s.name.split('_').pop(); x.parts[k] = { ...(x.parts[k] || {}), personne_id: r.data.id }; dessiner();
      });
      const premier = corps.querySelector('input:not([type=radio]),select,textarea'); if (premier && et[i] !== 'gabarit') premier.focus();
    }
    // Lit l’étape affichée dans x. valider = false : simple lecture (ajout ou retrait de ligne).
    function lireEtape(valider = true) {
      const e = etapes()[i], v = k => (f.elements[k]?.value ?? '').toString().trim();
      if (valider && !f.reportValidity()) return false;
      if (e === 'gabarit') x.gabarit = f.querySelector('[name=gabarit]:checked')?.value || x.gabarit;
      if (e === 'identite') ['titre', 'domaine_id', 'statut', 'nature', 'niveau', 'priorite', 'responsable_id', 'parent_id', 'debut', 'cible'].forEach(k => { x[k] = v(k); });
      if (e === 'cadrage') ['resultat_attendu', 'probleme', 'objectif', 'critere_reussite', 'perimetre_inclus', 'perimetre_exclu', 'hypotheses', 'contraintes'].forEach(k => { if (f.elements[k]) x[k] = v(k); });
      if (e === 'parties') {
        x.parts = [...corps.querySelectorAll('[data-liste=parts] [data-ligne]')].map(el => { const k = el.dataset.ligne; return { personne_id: v('pp_personne_' + k).replace('__nouvelle', ''), role: v('pp_role_' + k), influence: v('pp_influence_' + k), interet: v('pp_interet_' + k), attitude: v('pp_attitude_' + k) }; });
        if (valider) {
          const pleines = x.parts.filter(p => p.personne_id);
          if (!pleines.length) { toast('Ajoute au moins une partie prenante.'); return false; }
          if (new Set(pleines.map(p => p.personne_id)).size !== pleines.length) { toast('Une même fiche apparaît deux fois.'); return false; }
          if (x.gabarit === 'complet' && pleines.some(p => !p.influence || !p.interet || !p.attitude)) { toast('En Complet : influence, intérêt et attitude pour chaque partie prenante.'); return false; }
          x.parts = pleines;
        }
      }
      if (e === 'plan') {
        x.livrables = [...corps.querySelectorAll('[data-liste=livrables] [data-ligne]')].map(el => ({ titre: v('lv_titre_' + el.dataset.ligne), date_cible: v('lv_date_' + el.dataset.ligne) }));
        x.jalons = [...corps.querySelectorAll('[data-liste=jalons] [data-ligne]')].map(el => ({ titre: v('jl_titre_' + el.dataset.ligne), date: v('jl_date_' + el.dataset.ligne) }));
        if (f.elements.phases) x.phases = lignesTexte(f.elements.phases.value);
        if (valider) {
          if (!x.livrables.some(l => l.titre)) { toast('Ajoute au moins un livrable.'); return false; }
          if (!x.jalons.some(j => j.titre && j.date)) { toast('Ajoute au moins un jalon avec sa date.'); return false; }
          if (x.gabarit === 'complet' && !x.phases.length) { toast('Ajoute au moins une phase.'); return false; }
        }
      }
      if (e === 'raci') {
        corps.querySelectorAll('select[name^=raci_]').forEach(s => { x.raci[s.name.slice(5)] = s.value; });
        if (valider) {
          const lv = x.livrables.filter(l => l.titre.trim()), ps = x.parts.filter(p => p.personne_id);
          const fautifs = lv.filter((l, li) => { const lettres = ps.map(p => x.raci[`${li}_${p.personne_id}`]); return lettres.filter(t => t === 'A').length !== 1 || !lettres.includes('R'); });
          if (fautifs.length) { toast(`RACI : un seul A et au moins un R par livrable (à corriger : ${fautifs.map(l => l.titre).join(', ')}).`); return false; }
        }
      }
      if (e === 'risques') x.risques = x.risques.map((r, k) => ({ titre: v('rs_titre_' + k), probabilite: v('rs_proba_' + k) || '3', impact: v('rs_impact_' + k) || '3' }));
      if (e === 'gouvernance') ['gouvernance', 'approbateur_id', 'budget_prevu'].forEach(k => { x[k] = v(k); });
      return true;
    }
    async function creer() {
      const g = x.gabarit, std = g !== 'leger', cpl = g === 'complet', n = s => (s || '').trim() || null;
      const ligne = { titre: x.titre.trim(), statut: x.statut || 'Actif', nature: x.nature, niveau: x.niveau, priorite: x.priorite ? +x.priorite : null,
        debut: n(x.debut), cible: n(x.cible), domaine_id: n(x.domaine_id), responsable_id: n(x.responsable_id), parent_id: n(x.parent_id),
        resultat_attendu: n(x.resultat_attendu), gabarit: g };
      if (std) Object.assign(ligne, { probleme: n(x.probleme), objectif: n(x.objectif), critere_reussite: n(x.critere_reussite), perimetre_inclus: n(x.perimetre_inclus), perimetre_exclu: n(x.perimetre_exclu) });
      if (cpl) Object.assign(ligne, { contraintes: n(x.contraintes), gouvernance: n(x.gouvernance), approbateur_id: n(x.approbateur_id), budget_prevu: x.budget_prevu ? +x.budget_prevu : null });
      const r = await sb.from('projets').insert(ligne).select('id').single();
      if (r.error) { toast('Échec : ' + messageErreur(r.error)); return false; }
      const pid = r.data.id, erreurs = [];
      const ins = async (table, lignes, sel = 'id') => { if (!lignes.length) return []; const q = await sb.from(table).insert(lignes).select(sel); if (q.error) { erreurs.push(`${table} : ${q.error.message}`); return []; } return q.data; };
      if (std) {
        await ins('participations', x.parts.map(p => ({ projet_id: pid, personne_id: p.personne_id, roles: p.role ? [p.role] : [], statut: 'Actif',
          ...(cpl ? { influence: +p.influence || null, interet: +p.interet || null, attitude: p.attitude || null } : {}) })));
        const phs = cpl ? await ins('phases', x.phases.map((nom, k) => ({ projet_id: pid, nom, ordre: k + 1 }))) : [];
        const lvs = x.livrables.filter(l => l.titre);
        const lvCrees = await ins('livrables', lvs.map((l, k) => ({ projet_id: pid, titre: l.titre, date_cible: n(l.date_cible), ordre: k + 1, phase_id: phs[0]?.id || null })), 'id,ordre');
        lvCrees.sort((a, b) => a.ordre - b.ordre);
        if (cpl) {
          const raci = [];
          lvs.forEach((l, li) => x.parts.forEach(p => { const t = x.raci[`${li}_${p.personne_id}`]; if (t && lvCrees[li]) raci.push({ livrable_id: lvCrees[li].id, personne_id: p.personne_id, lettre: t }); }));
          await ins('raci', raci);
          await ins('hypotheses', lignesTexte(x.hypotheses).map(e => ({ projet_id: pid, enonce: e })));
        }
        await ins('actions', x.jalons.filter(j => j.titre).map(j => ({ titre: j.titre, type: 'Jalon', statut: 'À faire', echeance: n(j.date), projet_id: pid, domaine_id: ligne.domaine_id })));
        await ins('risques', x.risques.filter(rr => rr.titre).map(rr => ({ projet_id: pid, titre: rr.titre, probabilite: +rr.probabilite, impact: +rr.impact, origine: 'creation' })));
      }
      toast(erreurs.length ? `Projet créé, mais : ${erreurs.join(' · ')}` : 'Projet créé');
      try { await c.charger(); } catch { }
      S.vue = 'projet'; S.projetId = pid; S.filtres = { ...(S.filtres || {}), ongletProjet: 'apercu' };
      rendre();
    }
    f.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'submit') { e.preventDefault(); f.requestSubmit(); } });
    d.querySelector('[data-retour]').onclick = () => { lireEtape(false); i = Math.max(0, i - 1); dessiner(); };
    dessiner();
    return d;
  }

  /* ================= Page projet à onglets (lot 29) ================= */
  function vueProjet(v) {
    const p = projet(S.projetId);
    if (!p) { S.vue = 'projets'; return c.vueProjets(v); }
    const L23 = c.L23();
    const ongl = ongletsDe(p);
    let o = S.filtres?.ongletProjet;
    if (!o || !ongl.includes(o)) o = 'apercu';
    const g = gabaritDe(p), caches = Object.keys(ONGLETS).filter(k => !HORS_GABARIT.includes(k) && !GABARITS[g || 'standard'].onglets.includes(k));
    const dom = parId(S.domaines || [], p.domaine_id), resp = pers(p.responsable_id);
    const clos = L23?.estClos?.(p);
    v.innerHTML = `
      <div class="outils"><button class="btn discret" data-gp="retour">‹ Projets</button></div>
      ${L23?.bandeauClos ? L23.bandeauClos(p) : ''}
      ${p.archive_le ? `<div class="bloc signal gp-bandeau"><div><b>Projet archivé</b> le ${esc(courtD(jourDe(p.archive_le)))}. Il reste consultable; ses numéros ne sont jamais réutilisés.</div><button class="btn" data-gp="desarchiver">Désarchiver</button></div>` : ''}
      ${!g ? `<div class="bloc signal gp-bandeau"><div><b>Gabarit à choisir.</b> ORBITE propose <b>${GABARITS[proposition(p).g].l}</b> (${esc(proposition(p).pourquoi)}).</div><button class="btn primaire" data-gp="gabarit">Choisir…</button></div>` : ''}
      <div class="gp-tete">
        <div class="gp-titre"><h1>${tk('projets', p)}${esc(p.titre)}</h1>
          <div class="meta"><button class="gp-etat gp-gab" data-gp="gabarit" title="Changer de gabarit">${esc(g ? GABARITS[g].l : 'Gabarit ?')}</button><span>${esc(p.statut)}</span>${p.cible ? `<span>Cible : ${esc(courtD(p.cible))}</span>` : ''}${resp ? `<span>Responsable : ${esc(resp.nom)}</span>` : ''}${dom ? `<span>Domaine : ${esc(dom.nom)}</span>` : ''}${p.priorite ? `<span>Priorité ${esc(c.PRIOS[p.priorite] || p.priorite)}</span>` : ''}</div></div>
        <div class="gp-boutons">${boutonPdf('projets', p.id)}<button class="btn" data-gp="rapport">Rapport d’état</button><button class="btn" data-gp="modifier">Modifier</button>
          ${p.archive_le ? '' : '<button class="btn" data-gp="archiver">Archiver</button>'}<button class="btn" data-gp="ajout-note" title="Nouvelle note liée à ce projet">＋ Note</button>${clos ? '' : '<button class="btn primaire" data-gp="ajout-action">＋ Action</button>'}</div>
      </div>
      <nav class="onglets gp-onglets" aria-label="Sections du projet">${ongl.map(k => `<button data-gp="onglet" data-o="${k}" ${k === o ? 'aria-current="page" aria-pressed="true"' : 'aria-pressed="false"'}>${ONGLETS[k]}</button>`).join('')}
        ${caches.length ? `<button class="gp-fantome" data-gp="tous-onglets" aria-pressed="${S.filtres?.gpTousOnglets ? 'true' : 'false'}">${S.filtres?.gpTousOnglets ? 'Onglets du gabarit seulement' : `＋ ${caches.length} onglet${caches.length > 1 ? 's' : ''} d’un gabarit supérieur`}</button>` : ''}</nav>
      <div class="gp-contenu" data-onglet="${o}">${(CONTENU[o] || CONTENU.apercu)(p)}</div>`;
    brancherProjet(v, p, o);
  }
  const allerOnglet = o => { const f = { ...(S.filtres || {}), ongletProjet: o }; if (o === 'plan' && f.gpPlan) f.gpPlan = { ...f.gpPlan, vue: 'liste' }; S.filtres = f; rendre(); }; // lot 40 : Plan toujours en Liste à l'arrivée

  /* ---------- Aperçu ---------- */
  function flux(p) {
    const auj = aujourdhui(), depuis = plusJours(auj, -28);
    const faits = actionsDe(p.id).filter(a => a.type === 'Tâche' && a.statut === 'Terminé' && a.realisee_le && jourDe(a.realisee_le) >= depuis);
    const durees = faits.map(a => a.en_cours_le ? (new Date(a.realisee_le) - new Date(a.en_cours_le)) / 864e5 : null).filter(x => x != null && x >= 0);
    return { debit: faits.length / 4, cycle: durees.length ? durees.reduce((t, x) => t + x, 0) / durees.length : null, n: durees.length };
  }
  const fmt1 = n => new Intl.NumberFormat('fr-CA', { maximumFractionDigits: 1 }).format(n);
  const METEO = { vert: ['🟢', 'Sur la bonne voie'], jaune: ['🟡', 'À surveiller'], rouge: ['🔴', 'En difficulté'] };
  function ligneBloquant(b, { projetVisible = false } = {}) {
    const auj = aujourdhui(), duree = ecartJours(b.ouvert_le, b.leve_le || auj);
    const liees = liensBloquant(b.id).map(l => l.action_id ? parId(S.actions, l.action_id) : null).filter(Boolean);
    return `<li class="ligne gp-ligne" data-gp="bloquant" data-gid="${b.id}" role="button" tabindex="0"><div>
      <div class="titre">${tk('bloquants', b)}${esc(b.titre)}</div>
      <div class="meta">${b.leve_le ? `<span class="pastille">Levé le ${esc(courtD(b.leve_le))} · ${duree} j</span>` : `<span class="gp-etat gp-${duree > SEUILS.bloquantVieuxJours ? 'ko' : 'risque'}">${duree > SEUILS.bloquantVieuxJours ? '■' : '▲'} ${duree} j</span>`}
        ${projetVisible && projet(b.projet_id) ? `<span>${esc(avecNumero('projets', projet(b.projet_id), projet(b.projet_id).titre))}</span>` : ''}
        <span>Attendu de : ${esc(b.attendu_de_moi ? 'moi' : nomP(b.attendu_de_id) || '—')}</span><span>Escalade ${b.escalade}</span>
        ${b.levee_visee ? `<span class="${!b.leve_le && b.levee_visee < auj ? 'rouge' : ''}">Levée visée : ${esc(courtD(b.levee_visee))}</span>` : ''}
        ${liees.length ? `<span>Bloque ${liees.map(a => tk('actions', a)).join('')}</span>` : ''}</div></div></li>`;
  }
  function ligneDap(d, { projetVisible = false } = {}) {
    const auj = aujourdhui(), dcs = d.decision_id && (S.decisions || []).find(x => x.id === d.decision_id);
    return `<li class="ligne gp-ligne" data-gp="dap" data-gid="${d.id}" role="button" tabindex="0"><div><div class="titre">${esc(d.question)}</div>
      <div class="meta">${d.statut === 'tranchee' ? `<span class="pastille">Tranchée${dcs ? ' · ' + esc(dcs.numero) : ''}</span>` : d.statut === 'abandonnee' ? '<span class="pastille">Abandonnée</span>' : ''}
        ${projetVisible && projet(d.projet_id) ? `<span>${esc(avecNumero('projets', projet(d.projet_id), projet(d.projet_id).titre))}</span>` : ''}
        ${d.tranche_par_id ? `<span>Tranche : ${esc(nomP(d.tranche_par_id))}</span>` : ''}${d.date_limite ? `<span class="${d.statut === 'en_attente' && d.date_limite <= auj ? 'rouge' : ''}">Avant le ${esc(courtD(d.date_limite))}</span>` : ''}
        ${d.livrable_id && parId(S.livrables, d.livrable_id) ? `<span>${tk('livrables', parId(S.livrables, d.livrable_id))}</span>` : ''}</div></div></li>`;
  }
  function avancementLivrable(l) {
    const t = (S.actions || []).filter(a => a.livrable_id === l.id && a.type !== 'Événement' && !['Annulé', 'Abandonné'].includes(a.statut));
    const f = t.filter(a => a.statut === 'Terminé').length;
    return { total: t.length, faits: f, pct: ['accepte', 'livre'].includes(l.statut) ? 100 : t.length ? Math.round(100 * f / t.length) : 0 };
  }
  function blocLivrables(p, { outils = true } = {}) {
    const lv = livrables(p.id);
    const acceptes = lv.filter(l => l.statut === 'accepte').length;
    return bloc('Livrables', lv.length, lv.length ? `<ul class="lignes">${lv.map(l => { const av = avancementLivrable(l); return `<li class="ligne gp-ligne lv-liser lv-${esc(l.statut)}" data-gp="livrable" data-gid="${l.id}" role="button" tabindex="0"><div>
      <div class="gp-entre"><span class="titre">${tk('livrables', l)}${esc(l.titre)}</span><span class="pastille lv-pas lv-${esc(l.statut)}">${esc(STATUTS_LIVRABLE.find(s => s[0] === l.statut)?.[1])}${av.total ? ` · ${av.faits}/${av.total}` : ''}</span></div>
      <div class="jauge lv-jauge" aria-hidden="true"><i style="width:${av.pct}%"></i></div>${l.date_cible ? `<div class="meta"><span>Cible : ${esc(courtD(l.date_cible))}</span></div>` : ''}</div></li>`; }).join('')}</ul>` : vide('Aucun livrable.'),
      outils ? `<span class="aide">${acceptes} sur ${lv.length} accepté${acceptes > 1 ? 's' : ''}</span><button class="btn discret" data-gp="nouveau-livrable">＋ Livrable</button>` : '');
  }
  function apercu(p) {
    const auj = aujourdhui(), f = flux(p);
    const bl = bloquantsOuverts(p.id), dap = dapEnAttente(p.id);
    const jalons = actionsDe(p.id).filter(a => a.type === 'Jalon' && c.ouvert(a)).sort((a, b) => (a.echeance || jourDe(a.planifie_debut) || '9').localeCompare(b.echeance || jourDe(a.planifie_debut) || '9')).slice(0, 4);
    const pts = (S.points || []).filter(x => x.projet_id === p.id && x.meteo).sort((a, b) => a.semaine.localeCompare(b.semaine)).slice(-4);
    const enfants = (S.projets || []).filter(x => x.parent_id === p.id);
    const ref = p.reference;
    const L18 = c.L18();
    return `${tuilesAxes(p)}
      <div class="grille gp-grille">
        <div class="colonne">
          ${bloc('Résultat attendu', null, `<div class="vide gp-texte">${p.resultat_attendu ? esc(p.resultat_attendu) : 'Pas encore défini. Quel changement concret doit être obtenu ?'}</div>`)}
          ${bloc('Bloquants ouverts', bl.length, bl.length ? `<ul class="lignes">${bl.map(b => ligneBloquant(b)).join('')}</ul>` : vide('Aucun bloquant ouvert.'), '<button class="btn discret" data-gp="aller" data-o="raid">Registre RAID ›</button>')}
          ${bloc('Décisions à prendre', dap.length, dap.length ? `<ul class="lignes">${dap.map(d => ligneDap(d)).join('')}</ul><p class="aide gp-note">Une fois tranchée, la décision reçoit son numéro DCS-AAAA-NNN au registre (séquence sans trou conservée).</p>` : vide('Aucune décision en attente.'), '<button class="btn discret" data-gp="nouvelle-dap">＋ Décision à prendre</button>')}
          ${gabaritDe(p) === 'leger' && !livrables(p.id).length ? '' : blocLivrables(p)}
        </div>
        <div class="colonne">
          ${bloc('Météo', null, pts.length ? `<div class="gp-meteo">${pts.map(x => `<span class="pastille" title="${esc(METEO[x.meteo]?.[1] || '')}">${esc(courtD(x.semaine))} ${METEO[x.meteo]?.[0] || ''}</span>`).join('')}</div>` : vide('Aucun point du lundi encore.'), '<span class="aide">Points du lundi</span>')}
          ${bloc('Prochains jalons', jalons.length, jalons.length ? `<ul class="lignes">${jalons.map(a => `<li class="ligne gp-ligne" data-gp="action" data-gid="${a.id}" role="button" tabindex="0"><div><div class="titre">${tk('actions', a)}${esc(a.titre)}</div><div class="meta"><span>${esc(courtD(a.echeance || jourDe(a.planifie_debut)) || 'sans date')}</span>${(a.echeance || '') && a.echeance >= auj ? `<span>dans ${ecartJours(auj, a.echeance)} j</span>` : ''}</div></div></li>`).join('')}</ul>` : vide('Aucun jalon ouvert.'))}
          ${bloc('Flux du travail', null, `<div class="gp-flux"><div><div class="aide">Débit</div><div class="gp-chiffre">${fmt1(f.debit)} / sem.</div><div class="aide">tâches terminées (4 dernières semaines)</div></div>
            <div><div class="aide">Temps de cycle</div><div class="gp-chiffre">${f.cycle == null ? '—' : fmt1(f.cycle) + ' j'}</div><div class="aide">de En cours à Terminé${f.cycle == null ? ' (aucune tâche mesurée)' : ` (${f.n} tâche${f.n > 1 ? 's' : ''})`}</div></div></div>`)}
          ${gabaritDe(p) === 'complet' ? bloc('Référence de départ', null, ref ? `<p class="gp-texte">Figée le ${esc(courtD(jourDe(p.reference_le)))} · cible d’origine ${esc(courtD(ref.cible) || '—')}${ref.cible && p.cible && ref.cible !== p.cible ? ` <b>(écart ${ecartJours(ref.cible, p.cible)} j)</b>` : ' · aucun écart de cible'} · budget d’origine ${ref.budget_prevu ? fmtArgent(ref.budget_prevu) : '—'}${ref.budget_prevu && p.budget_prevu && +ref.budget_prevu !== +p.budget_prevu ? ` <b>(écart ${fmtArgent(p.budget_prevu - ref.budget_prevu)})</b>` : ''}.</p>` : `<p class="gp-texte aide">Pas encore figée : approuve la charte (onglet Charte) pour mesurer les écarts.</p>`) : ''}
          ${c.D?.()?.blocApercu?.(p) || ''}
          ${enfants.length ? bloc('Sous-projets', enfants.length, enfants.map(c.carteProjet).join('')) : ''}
          ${L18?.blocProjet ? L18.blocProjet(p) : ''}
          ${c.M()?.blocNotesLiees ? c.M().blocNotesLiees({ projet_id: p.id }) : ''}
        </div>
      </div>`;
  }

  /* ---------- Charte ---------- */
  function charte(p) {
    const g = gabaritDe(p) || 'standard', m = manquants(p, g);
    const dl = (k, val, multi = false) => `<dt>${esc(k)}</dt><dd>${val ? (multi ? `<ul>${lignesTexte(val).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : esc(val)) : '<span class="aide">—</span>'}</dd>`;
    const hyp = de('hypotheses', p.id);
    const lec = (S.lecons || []).filter(l => { const pp = projet(l.projet_id); return pp && pp.id !== p.id && pp.domaine_id && pp.domaine_id === p.domaine_id; }).slice(-5).reverse();
    return `${m.length ? `<div class="bloc signal gp-bandeau"><div><b>Gabarit ${GABARITS[g].l} : à compléter</b> · ${esc(m.join(', '))}.</div></div>` : ''}
      <div class="grille gp-grille"><div class="colonne">
        ${bloc('Charte', null, `<dl class="acte-dl gp-dl">${dl('Problème', p.probleme)}${dl('Objectif', p.objectif)}${dl('Résultat attendu', p.resultat_attendu)}${dl('Critères de réussite', p.critere_reussite, true)}${dl('Périmètre inclus', p.perimetre_inclus, true)}${dl('Périmètre exclu', p.perimetre_exclu, true)}${g === 'complet' || p.contraintes ? dl('Contraintes', p.contraintes, true) : ''}${g === 'complet' || p.gouvernance ? dl('Gouvernance', p.gouvernance) + dl('Qui approuve', nomP(p.approbateur_id)) : ''}</dl>`,
          `<div class="gp-boutons-bloc">${g === 'complet' && !p.reference ? '<button class="btn" data-gp="approuver-charte">Approuver la charte…</button>' : ''}<button class="btn" data-gp="modifier-charte">Modifier la charte</button></div>`)}
      </div><div class="colonne">
        ${bloc('Hypothèses', hyp.length, hyp.length ? `<ul class="lignes">${hyp.map(h => `<li class="ligne gp-ligne" data-gp="hypothese" data-gid="${h.id}" role="button" tabindex="0"><div><div class="titre">${esc(h.enonce)}</div><div class="meta"><span class="pastille">${esc(STATUTS_HYP.find(s => s[0] === h.statut)?.[1])}</span>${h.verifier_avant ? `<span>À vérifier avant le ${esc(courtD(h.verifier_avant))}</span>` : ''}</div></div></li>`).join('')}</ul>` : vide('Aucune hypothèse.'), '<button class="btn discret" data-gp="nouvelle-hypothese">＋ Hypothèse</button>')}
        ${p.reference ? bloc('Référence de départ', null, `<p class="gp-texte">Figée le ${esc(courtD(jourDe(p.reference_le)))} : cible ${esc(courtD(p.reference.cible) || '—')}, budget ${p.reference.budget_prevu ? fmtArgent(p.reference.budget_prevu) : '—'}, ${aideNb((p.reference.livrables || []).length, 'livrable', 'livrables')}. Tout écart passe par une demande de changement (onglet Décisions).</p>`) : ''}
        ${lec.length ? bloc('À retenir des projets du même domaine', lec.length, `<ul class="lignes">${lec.map(l => `<li class="ligne"><div><div class="titre">${tk('lecons', l)}${esc(l.texte)}</div><div class="meta"><span>${esc(CATEGORIES_LECON.find(x => x[0] === l.categorie)?.[1])}</span><span>${esc(projet(l.projet_id)?.titre || '')}</span></div></div></li>`).join('')}</ul>`) : ''}
      </div></div>`;
  }
  function modifierCharte(p) {
    const g = gabaritDe(p) || 'standard';
    fiche({ titre: 'Charte du projet', table: 'projets', ligne: p, champs: [
      { k: 'probleme', l: 'Problème', t: 'textarea', rows: 2, aide: 'situation actuelle à corriger' },
      { k: 'objectif', l: 'Objectif', large: true, req: g !== 'leger', aide: 'une phrase' },
      { k: 'resultat_attendu', l: 'Résultat attendu', t: 'textarea', rows: 2, req: true },
      { k: 'critere_reussite', l: 'Critères de réussite', t: 'textarea', req: g !== 'leger', aide: 'un par ligne' },
      { k: 'perimetre_inclus', l: 'Périmètre inclus', t: 'textarea', req: g !== 'leger' },
      { k: 'perimetre_exclu', l: 'Périmètre exclu', t: 'textarea', req: g !== 'leger' },
      { k: 'contraintes', l: 'Contraintes', t: 'textarea', rows: 2, req: g === 'complet' },
      { k: 'gouvernance', l: 'Gouvernance', t: 'textarea', rows: 2, req: g === 'complet', aide: 'fréquence de suivi, instance, qui décide' },
      { k: 'approbateur_id', l: 'Qui approuve', t: 'personne', req: g === 'complet' },
    ] });
  }
  async function approuverCharte(p) {
    const m = manquants(p, 'complet');
    if (m.length && !confirm(`Il manque encore : ${m.join(', ')}.\n\nApprouver la charte quand même ?`)) return;
    const lv = livrables(p.id);
    const reference = { cible: p.cible || null, budget_prevu: p.budget_prevu ?? null, objectif: p.objectif || null, perimetre_inclus: p.perimetre_inclus || null, perimetre_exclu: p.perimetre_exclu || null,
      livrables: lv.map(l => ({ id: l.id, titre: l.titre, date_cible: l.date_cible })) };
    const decisionsOk = Array.isArray(S.decisions);
    let dcs = null;
    if (decisionsOk) {
      const r = await sb.from('decisions').insert({ date_decision: aujourdhui(), titre: `Lancement approuvé — ${p.numero_dossier || ''} ${p.titre}`.replace(/\s+/g, ' ').trim(),
        justification: `Charte approuvée${p.approbateur_id ? ' par ' + nomP(p.approbateur_id) : ''} : ${p.objectif || p.resultat_attendu || 'objectif de la charte'}. Référence de départ figée (cible ${p.cible || 'aucune'}, budget ${p.budget_prevu ?? 'aucun'}).`,
        portee: 'les_deux' }).select('*').single();
      if (r.error) return toast('Décision non créée : ' + messageErreur(r.error));
      dcs = r.data;
      await sb.from('decisions_liens').insert({ decision_id: dcs.id, type_cible: 'projet', cible_id: p.id });
    }
    const { error } = await sb.from('projets').update({ reference, reference_le: new Date().toISOString() }).eq('id', p.id);
    if (error) return toast('Échec : ' + messageErreur(error));
    toast(`Charte approuvée${dcs ? ' · ' + dcs.numero : ''} · référence de départ figée`);
    rafraichir();
  }
  function ficheHypothese(h) {
    fiche({ titre: h.id ? 'Hypothèse' : 'Nouvelle hypothèse', table: 'hypotheses', ligne: h, champs: [
      { k: 'enonce', l: 'Énoncé', t: 'textarea', rows: 2, req: true },
      { k: 'verifier_avant', l: 'À vérifier avant le', t: 'date' },
      { k: 'statut', l: 'Statut', t: 'select', o: STATUTS_HYP, req: true },
    ], avant: val => { val.projet_id = h.projet_id; },
    apres: async (enr, val) => {
      if (val.statut === 'infirmee' && h.statut !== 'infirmee') setTimeout(() => {
        if (confirm('Hypothèse infirmée. En faire un risque ? (Annuler = un bloquant)')) ficheRisque({ projet_id: h.projet_id, titre: 'Hypothèse infirmée : ' + val.enonce, probabilite: 4, impact: 3, statut: 'ouvert', strategie: 'reduire' });
        else ficheBloquant({ projet_id: h.projet_id, titre: 'Hypothèse infirmée : ' + val.enonce, escalade: 1 });
      }, 300);
    },
    supprimer: { faire: async () => (await sb.from('hypotheses').delete().eq('id', h.id)).error?.message } });
  }

  /* ---------- Parties prenantes et RACI (lot 30) ---------- */
  const LETTRES = ['', 'R', 'A', 'C', 'I'];
  const raciDe = l => (S.raci || []).filter(r => r.livrable_id === l.id);
  function raciErreurs(l) {
    const rs = raciDe(l), e = [], a = rs.filter(r => r.lettre === 'A').length;
    if (a === 0) e.push('aucun A'); if (a > 1) e.push(`${a} A`);
    if (!rs.some(r => r.lettre === 'R')) e.push('aucun R');
    return e;
  }
  const quadrant = x => !x.influence || !x.interet ? null : x.influence >= 2 && x.interet >= 2 ? 'gerer' : x.influence >= 2 ? 'satisfaire' : x.interet >= 2 ? 'informer' : 'surveiller';
  function parties(p) {
    const ps = parts(p.id), lv = livrables(p.id).filter(l => l.statut !== 'refuse');
    const att = k => ATTITUDES.find(a => a[0] === k)?.[1] || '—';
    const q = k => ps.filter(x => quadrant(x) === k).map(x => `<span class="pastille">${esc(nomP(x.personne_id))}</span>`).join('') || '<span class="aide">—</span>';
    const fautifs = lv.filter(l => raciErreurs(l).length).length;
    return `<div class="grille gp-grille gp-grille-large"><div class="colonne">
      ${bloc('Registre des parties prenantes', ps.length, ps.length ? `<div class="gp-table-defile"><table class="gp-table"><thead><tr><th>Partie prenante</th><th>Rôles</th><th>Influence</th><th>Intérêt</th><th>Attitude</th><th>Communication</th></tr></thead><tbody>
        ${ps.map(x => { const pe = pers(x.personne_id); return `<tr class="gp-ligne" data-gp="partie" data-gid="${x.id}" tabindex="0" role="button"><td><b>${esc(pe?.nom)}</b><div class="aide">${esc(pe?.nature === 'Organisation' ? 'Compagnie' : pe?.nature || '')}${pe?.id === moiId() ? ' · moi' : ''}</div></td><td>${esc((x.roles || []).join(', ') || '—')}</td><td>${esc(NIVEAU3.find(n => +n[0] === x.influence)?.[1] || '—')}</td><td>${esc(NIVEAU3_M.find(n => +n[0] === x.interet)?.[1] || '—')}</td><td>${esc(att(x.attitude))}</td><td>${esc(x.canal || '—')}</td></tr>`; }).join('')}
      </tbody></table></div>` : vide('Aucune partie prenante.'), '<button class="btn discret" data-gp="nouvelle-partie">＋ Partie prenante</button>')}
    </div><div class="colonne">
      ${bloc('Influence × intérêt', null, `<div class="gp-quadrants"><div><b>Satisfaire</b>${q('satisfaire')}</div><div class="fort"><b>Gérer de près</b>${q('gerer')}</div><div><b>Surveiller</b>${q('surveiller')}</div><div><b>Tenir informé</b>${q('informer')}</div></div><div class="aide gp-axes-legende"><span>↑ Influence</span><span>Intérêt →</span></div>`)}
    </div></div>
    ${bloc('Matrice RACI', null, !lv.length ? vide('Ajoute des livrables (onglet Plan) pour remplir la matrice.') : !ps.length ? vide('Ajoute des parties prenantes pour remplir la matrice.') :
      `<div class="gp-table-defile"><table class="gp-table gp-raci"><thead><tr><th>Livrable</th>${ps.map(x => `<th>${esc(nomP(x.personne_id))}</th>`).join('')}<th>Validation</th></tr></thead><tbody>
        ${lv.map(l => { const e = raciErreurs(l); return `<tr><td>${tk('livrables', l)}${esc(l.titre)}</td>${ps.map(x => { const r = raciDe(l).find(y => y.personne_id === x.personne_id); const t = r?.lettre || ''; return `<td><button class="gp-r gp-r-${t || 'vide'}" data-gp="raci" data-l="${l.id}" data-p="${x.personne_id}" aria-label="${esc(l.titre)} — ${esc(nomP(x.personne_id))} : ${t || 'aucune lettre'}">${t || '·'}</button></td>`; }).join('')}
          <td>${e.length ? `<span class="gp-etat gp-ko">✕ ${esc(e.join(' · '))}</span>` : '<span class="gp-etat gp-ok">✓ Valide</span>'}</td></tr>`; }).join('')}
      </tbody></table></div>
      <div class="gp-legende"><span><b class="gp-r gp-r-R">R</b> Réalise</span><span><b class="gp-r gp-r-A">A</b> Approuve (un seul)</span><span><b class="gp-r gp-r-C">C</b> Consulté</span><span><b class="gp-r gp-r-I">I</b> Informé</span><span class="aide">Toucher une case : vide → R → A → C → I.</span></div>`,
      `${fautifs ? `<span class="gp-etat gp-ko">${aideNb(fautifs, 'rangée à corriger', 'rangées à corriger')}</span>` : ''}<button class="btn discret" data-gp="proposer-delegations">Proposer les délégations</button>`)}
    ${bloc('Ce que le RACI fait dans ORBITE', null, `<ul class="lignes gp-texte-liste"><li><b>R</b> d’une autre personne → une délégation est proposée pour les tâches du livrable (tu confirmes).</li><li><b>A</b> → personne proposée par défaut pour trancher une décision à prendre liée au livrable.</li><li><b>C</b> et <b>I</b> → destinataires suggérés du rapport d’état et du PDF récapitulatif de réunion.</li></ul>`)}`;
  }
  async function basculerRaci(lid, pid) {
    const ex = (S.raci || []).find(r => r.livrable_id === lid && r.personne_id === pid);
    const suivante = LETTRES[(LETTRES.indexOf(ex?.lettre || '') + 1) % LETTRES.length];
    let r;
    if (!suivante) r = await sb.from('raci').delete().eq('id', ex.id);
    else if (ex) r = await sb.from('raci').update({ lettre: suivante }).eq('id', ex.id);
    else r = await sb.from('raci').insert({ livrable_id: lid, personne_id: pid, lettre: suivante }).select('*').single();
    if (r.error) return toast('Échec : ' + r.error.message);
    if (!suivante) S.raci = S.raci.filter(x => x.id !== ex.id);
    else if (ex) ex.lettre = suivante;
    else S.raci.push(r.data);
    rendre();
  }
  function fichePartie(x) {
    fiche({ titre: x.id ? nomP(x.personne_id) : 'Nouvelle partie prenante', table: 'participations', ligne: x, champs: [
      { k: 'personne_id', l: 'Fiche (personne, équipe ou compagnie)', t: 'personne', req: true },
      { k: 'roles', l: 'Rôles', t: 'cases', o: ROLES.map(r => [r, r]) },
      { k: 'mandat', l: 'Mandat', t: 'textarea', rows: 2 },
      { k: 'influence', l: 'Influence', t: 'select', o: NIVEAU3, num: true },
      { k: 'interet', l: 'Intérêt', t: 'select', o: NIVEAU3_M, num: true },
      { k: 'attitude', l: 'Attitude', t: 'select', o: ATTITUDES },
      { k: 'strategie', l: 'Stratégie d’engagement', large: true },
      { k: 'canal', l: 'Canal et fréquence de communication', large: true, ph: 'Ex. rapport d’état aux 2 semaines' },
    ], avant: val => { val.projet_id = x.projet_id; val.statut = x.statut || 'Actif'; if (!x.id && parts(x.projet_id).some(y => y.personne_id === val.personne_id)) { toast('Cette fiche est déjà partie prenante du projet.'); return false; } },
    supprimer: { lib: 'Retirer du projet', faire: async () => (await sb.from('participations').delete().eq('id', x.id)).error?.message, fait: 'Retirée du projet' } });
  }
  function proposerDelegations(p) {
    const moi = moiId(), propositions = [];
    livrables(p.id).forEach(l => {
      const r = raciDe(l).find(x => x.lettre === 'R' && x.personne_id !== moi);
      if (!r) return;
      (S.actions || []).filter(a => a.livrable_id === l.id && c.ouvert(a) && a.type === 'Tâche' && !a.delegue_a_id && !a.en_attente_de_id)
        .forEach(a => propositions.push({ a, l, pid: r.personne_id }));
    });
    if (!propositions.length) return toast('Aucune délégation à proposer : les R sont toi, ou les tâches de leurs livrables sont déjà déléguées.');
    dialogue(`<form><div class="tete-d"><h2>Délégations proposées</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><p class="aide champ large">Selon les R de la matrice. Coche celles à confirmer : la tâche est déléguée à la personne (« Délégué à », module Délégations).</p>
      <div class="champ large">${propositions.map((x, k) => `<label class="champ case"><input type="checkbox" name="d" value="${k}" checked><span>${tk('actions', x.a)}${esc(x.a.titre)} → <b>${esc(nomP(x.pid))}</b> <i class="aide">(${esc(numero('livrables', x.l))})</i></span></label>`).join('')}</div></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Confirmer</button></div></form>`, async fd => {
      const ks = fd.getAll('d').map(Number);
      for (const k of ks) { const x = propositions[k]; const { error } = await sb.from('actions').update({ dans_perimetre: false, delegue_a_id: x.pid }).eq('id', x.a.id); if (error) { toast('Échec : ' + error.message); return false; } }
      toast(`${ks.length} délégation${ks.length > 1 ? 's' : ''} confirmée${ks.length > 1 ? 's' : ''}`); await rafraichir();
    });
  }

  /* ---------- Plan : phases, livrables, jalons, dépendances, Gantt (lot 30) ---------- */
  function libElement(type, id) {
    if (type === 'action') { const a = parId(S.actions, id); return a ? avecNumero('actions', a, a.titre) : '(tâche supprimée)'; }
    if (type === 'livrable') { const l = parId(S.livrables, id); return l ? avecNumero('livrables', l, l.titre) : '(livrable supprimé)'; }
    if (type === 'projet') { const p = projet(id); return p ? avecNumero('projets', p, p.titre) : '(projet)'; }
    if (type === 'bloquant') { const b = parId(S.bloquants, id); return b ? avecNumero('bloquants', b, b.titre) : '(bloquant)'; }
    return '';
  }
  const elementFini = (type, id) => type === 'action' ? !c.ouvert(parId(S.actions, id) || { statut: 'Terminé' })
    : type === 'livrable' ? ['livre', 'accepte'].includes(parId(S.livrables, id)?.statut)
    : type === 'bloquant' ? !!parId(S.bloquants, id)?.leve_le
    : type === 'projet' ? ['Terminé', 'Annulé', 'Abandonné'].includes(projet(id)?.statut) : true;
  const depsDe = pid => (S.dependances || []).filter(d => d.projet_id === pid || (d.aval_type === 'projet' && d.aval_id === pid) || (d.amont_type === 'projet' && d.amont_id === pid));
  // Une action attend-elle un élément amont encore ouvert ?
  const attendDe = aid => (S.dependances || []).filter(d => d.aval_type === 'action' && d.aval_id === aid && !elementFini(d.amont_type, d.amont_id));
  function blocDependances(p) {
    const ds = depsDe(p.id);
    return bloc('Dépendances', ds.length, ds.length ? `<ul class="lignes">${ds.map(d => `<li class="ligne gp-ligne"><div><div class="titre">${esc(libElement(d.aval_type, d.aval_id))} <span class="aide">attend ${d.amont_type === 'bloquant' ? 'la levée de' : 'la fin de'}</span> ${esc(libElement(d.amont_type, d.amont_id))}</div>
      <div class="meta">${elementFini(d.amont_type, d.amont_id) ? '<span class="gp-etat gp-ok">✓ Débloquée</span>' : '<span class="gp-etat gp-risque">⛓ En attente</span>'}<button class="btn discret" data-gp="suppr-dep" data-gid="${d.id}">Retirer</button></div></div></li>`).join('')}</ul>` : vide('Aucune dépendance.'), '<button class="btn discret" data-gp="nouvelle-dep">＋ Dépendance</button>');
  }
  function ficheDependance(p) {
    const acts = actionsDe(p.id).filter(a => a.type !== 'Événement' && !['Annulé', 'Abandonné'].includes(a.statut));
    const choixAval = [...acts.map(a => ['action:' + a.id, avecNumero('actions', a, a.titre)]), ...livrables(p.id).map(l => ['livrable:' + l.id, avecNumero('livrables', l, l.titre)]), ['projet:' + p.id, 'Ce projet (tout le projet)']];
    const choixAmont = [...acts.map(a => ['action:' + a.id, avecNumero('actions', a, a.titre)]), ...livrables(p.id).map(l => ['livrable:' + l.id, avecNumero('livrables', l, l.titre)]),
      ...bloquantsOuverts(p.id).map(b => ['bloquant:' + b.id, avecNumero('bloquants', b, b.titre)]), ...(S.projets || []).filter(x => x.id !== p.id && !x.archive_le).map(x => ['projet:' + x.id, avecNumero('projets', x, x.titre)])];
    fiche({ titre: 'Nouvelle dépendance', champs: [
      { k: 'aval', l: 'Cet élément…', t: 'select', o: choixAval, req: true },
      { k: 'amont', l: '…attend la fin (ou la levée) de', t: 'select', o: choixAmont, req: true },
      { html: '<p class="aide champ large">Type « finit → commence » : l’élément attend que l’autre soit terminé (tâche, livrable livré ou accepté, projet fermé) ou levé (bloquant).</p>' },
    ], enregistrer: async val => {
      const [at, ai] = val.amont.split(':'), [vt, vi] = val.aval.split(':');
      if (ai === vi) { toast('Un élément ne peut pas dépendre de lui-même.'); return false; }
      const { error } = await sb.from('dependances').insert({ projet_id: p.id, amont_type: at, amont_id: ai, aval_type: vt, aval_id: vi });
      if (error) { toast('Échec : ' + messageErreur(error)); return false; }
      toast('Dépendance ajoutée');
    } });
  }
  /* ---------- Plan, refonte visuelle (lot 40) ----------
     Barre d'outils fixe (Liste | Gantt, bande de répartition, filtres par statut, masquer livrés et acceptés, recherche),
     livrables groupés par phase (sections repliables), couleur du statut (liséré, jauge, pastille), Gantt pleine largeur.
     Les filtres et la recherche s'appliquent dans la page, sans redessiner (le curseur reste dans le champ).
     État de la vue : S.filtres.gpPlan (oublié à l'ouverture d'un autre projet). La vue revient toujours à Liste en arrivant sur l'onglet. */
  const LV_FINI = s => s === 'livre' || s === 'accepte';
  const LV_SENS = { a_faire: 'pas commencé', en_cours: 'tâches en cours', livre: 'remis, attend l’acceptation', accepte: 'validé par l’approbateur', refuse: 'à reprendre' };
  const libStatutLv = s => STATUTS_LIVRABLE.find(x => x[0] === s)?.[1] || s || '—';
  function etatPlan(p) {
    S.filtres = S.filtres || {};
    let st = S.filtres.gpPlan;
    if (!st || st.pid !== p.id) st = S.filtres.gpPlan = { pid: p.id, vue: 'liste', f: [], masquer: false, q: '', ouv: {} };
    return st;
  }
  // Bande empilée : part de chaque statut (largeurs en % du nombre de livrables).
  function bandeStatuts(lv, cls = '') {
    const n = lv.length;
    const parts = n ? STATUTS_LIVRABLE.map(([s, lib]) => { const k = lv.filter(l => l.statut === s).length; return k ? `<i class="lv-${s}" style="width:${(k / n * 100).toFixed(2)}%" title="${esc(lib)} : ${k}"></i>` : ''; }).join('') : '';
    return `<span class="lvp-bande ${cls}" aria-hidden="true">${parts}</span>`;
  }
  // Groupes : chaque phase dans l'ordre, puis « Sans phase » (livrables sans phase ou dont la phase n'existe plus).
  function groupesPlan(p) {
    const ph = phases(p.id), lv = livrables(p.id), ids = new Set(ph.map(x => x.id));
    const g = ph.map(x => ({ x, items: lv.filter(l => l.phase_id === x.id) }));
    const sans = lv.filter(l => !l.phase_id || !ids.has(l.phase_id));
    if (sans.length) g.push({ x: null, items: sans });
    return g;
  }
  const attenteLivrable = lid => (S.dependances || []).filter(d => d.aval_type === 'livrable' && d.aval_id === lid && !elementFini(d.amont_type, d.amont_id));
  const txtLv = l => esc(norm(`${numero('livrables', l) || ''} ${l.titre || ''}`));
  function ligneLivrablePlan(l) {
    const auj = aujourdhui(), av = avancementLivrable(l), fini = LV_FINI(l.statut);
    const retard = l.date_cible && l.date_cible < auj && !fini && l.statut !== 'refuse';
    const att = attenteLivrable(l.id).map(d => d.amont_type === 'livrable' ? numero('livrables', parId(S.livrables, d.amont_id)) : libElement(d.amont_type, d.amont_id)).filter(Boolean);
    const meta = [
      l.date_cible ? `<span class="${retard ? 'lvp-retard' : ''}">Cible ${esc(courtD(l.date_cible))}${retard ? ` · en retard de ${ecartJours(l.date_cible, auj)} j` : ''}</span>` : '<span>Sans date cible</span>',
      av.total ? `<span>Tâches terminées : ${av.faits}/${av.total}</span>` : '<span>Aucune tâche liée</span>',
      att.length ? `<span class="lvp-attend">⛓ attend ${esc(att.join(', '))}</span>` : '',
    ].join('');
    return `<div class="lvp-lv lv-${esc(l.statut)}" data-gp="livrable" data-gid="${l.id}" role="button" tabindex="0" data-s="${esc(l.statut)}" data-txt="${txtLv(l)}">
      <span class="lvp-liser" aria-hidden="true"></span><span class="lvp-num">${esc(numero('livrables', l) || '')}</span>
      <div class="lvp-tx"><div class="titre">${esc(l.titre)}</div><div class="meta">${meta}</div></div>
      <div class="lvp-jauge" title="Avancement : ${av.pct} %${av.total ? ` (${av.faits} tâche${av.faits > 1 ? 's' : ''} terminée${av.faits > 1 ? 's' : ''} sur ${av.total})` : ''}"><span class="lvp-p"><i style="width:${av.pct}%"></i></span><span class="lvp-pct">${av.pct} %</span></div>
      <span class="pastille lv-pas lv-${esc(l.statut)}">${esc(libStatutLv(l.statut))}${av.total && !fini ? ` · ${av.faits}/${av.total}` : ''}</span>
    </div>`;
  }
  function sectionPhase(st, { x, items }) {
    const id = x ? x.id : 'sans', n = items.length, nf = items.filter(l => LV_FINI(l.statut)).length;
    const finie = n > 0 && nf === n, acceptee = finie && items.every(l => l.statut === 'accepte');
    const ouverte = st.ouv[id] ?? !finie; // une phase entièrement livrée se replie d'office
    const dates = x ? (x.debut || x.fin ? `${esc(courtD(x.debut) || '?')} → ${esc(courtD(x.fin) || '?')}` : 'Sans dates') : 'Livrables rattachés à aucune phase';
    return `<section class="lvp-phase${ouverte ? '' : ' repliee'}" data-lvp-ph="${id}">
      <div class="lvp-phase-tete" data-lvp-tg="${id}" role="button" tabindex="0" aria-expanded="${ouverte}">
        <span class="lvp-chev" aria-hidden="true">▾</span>
        <div class="lvp-phase-nom"><span class="lvp-ord">${x ? esc(String(x.ordre ?? '')) + '.' : '—'}</span>${x ? esc(x.nom) : 'Sans phase'}${finie ? ` <span class="pastille lv-pas lv-${acceptee ? 'accepte' : 'livre'} lvp-tampon">${acceptee ? 'Phase acceptée' : 'Phase livrée'}</span>` : ''}
          <small>${dates} · ${aideNb(n, 'livrable', 'livrables')}</small></div>
        <div class="lvp-phase-av"><span><b>${nf}/${n}</b> livrés ou acceptés</span>${bandeStatuts(items)}</div>
        <div class="lvp-phase-act">${x ? `<button class="btn discret" data-gp="phase" data-gid="${x.id}" title="Modifier la phase" aria-label="Modifier la phase ${esc(x.nom)}">✎</button><button class="btn discret" data-gp="nouveau-livrable-phase" data-gid="${x.id}" title="Ajouter un livrable à cette phase" aria-label="Ajouter un livrable à la phase ${esc(x.nom)}">＋</button>` : ''}</div>
      </div>
      <div class="lvp-corps">${n ? items.map(ligneLivrablePlan).join('') : '<div class="vide">Aucun livrable dans cette phase.</div>'}</div>
    </section>`;
  }
  function railPlan(p) {
    const auj = aujourdhui(), lim = plusJours(auj, 30);
    const cibles = livrables(p.id).filter(l => l.date_cible && !LV_FINI(l.statut) && l.statut !== 'refuse' && l.date_cible <= lim).sort((a, b) => a.date_cible.localeCompare(b.date_cible));
    return `<aside class="lvp-rail">
      ${bloc('Légende', null, `<div class="lvp-leg">${STATUTS_LIVRABLE.map(([s, lib]) => `<div class="lv-${s}"><i aria-hidden="true"></i><b>${esc(lib)}</b><em>${esc(LV_SENS[s] || '')}</em></div>`).join('')}</div>`)}
      ${bloc('Prochaines cibles', cibles.length, cibles.length ? `<ul class="lignes">${cibles.map(l => { const j = ecartJours(auj, l.date_cible); return `<li class="ligne gp-ligne lv-${esc(l.statut)}" data-gp="livrable" data-gid="${l.id}" role="button" tabindex="0"><div><div class="titre">${tk('livrables', l)}${esc(l.titre)}</div><div class="meta"><span class="${j < 0 ? 'lvp-retard' : ''}">Cible ${esc(courtD(l.date_cible))} · ${j < 0 ? `en retard de ${-j} j` : j === 0 ? 'aujourd’hui' : `dans ${j} j`}</span></div></div></li>`; }).join('')}</ul>` : vide('Aucune date cible dans les 30 prochains jours (ni en retard).'), '<span class="aide">30 j et retards</span>')}
      ${blocDependances(p)}
    </aside>`;
  }
  // Gantt pleine largeur : grille par mois, ligne « aujourd'hui », groupé par phase, éléments sans date signalés.
  function ganttPlan(p) {
    const auj = aujourdhui(), grp = groupesPlan(p), lv = livrables(p.id), ph = phases(p.id);
    const jal = actionsDe(p.id).filter(a => a.type === 'Jalon' && (a.echeance || a.planifie_debut));
    const dates = [p.debut, p.cible, ...ph.flatMap(x => [x.debut, x.fin]), ...lv.map(l => l.date_cible), ...jal.map(a => a.echeance || jourDe(a.planifie_debut))].filter(Boolean).sort();
    if (dates.length < 2) return bloc('Gantt', null, vide('Ajoute des dates (début du projet, dates des phases, dates cibles des livrables, jalons) pour voir le Gantt.'));
    const d0 = dates[0].slice(0, 8) + '01', dn = dates[dates.length - 1];
    const fin = new Date(dn + 'T12:00:00Z'); fin.setUTCMonth(fin.getUTCMonth() + 1, 1);
    const d1 = fin.toISOString().slice(0, 10), tot = Math.max(1, ecartJours(d0, d1));
    const pos = d => Math.max(0, Math.min(100, ecartJours(d0, d) / tot * 100));
    const fmtMois = new Intl.DateTimeFormat('fr-CA', { month: 'short', timeZone: 'UTC' });
    const mois = [];
    for (let m = new Date(d0 + 'T12:00:00Z'); m.toISOString().slice(0, 10) < d1; m.setUTCMonth(m.getUTCMonth() + 1)) {
      const k = m.toISOString().slice(0, 10); mois.push({ k, lib: fmtMois.format(m).replace('.', '') + (m.getUTCMonth() === 0 || !mois.length ? ' ' + m.getUTCFullYear() : '') });
    }
    const ligne = (lib, piste, attrs = '', cls = '') => `<div class="lvg-l ${cls}" ${attrs}><div class="lvg-lib">${lib}</div><div class="lvg-piste">${piste}</div></div>`;
    const sansDate = t => `<span class="lvg-sans">${t}</span>`;
    let phSans = 0, lvSans = 0;
    const corps = grp.map(({ x, items }) => {
      const n = items.length, nf = items.filter(l => LV_FINI(l.statut)).length, deb = x?.debut || null;
      if (x && !(x.debut && x.fin)) phSans++;
      const tete = ligne(`<span class="lvg-tx">${x ? `${esc(String(x.ordre ?? ''))}. ${esc(x.nom)}` : 'Sans phase'}</span>`,
        x && x.debut && x.fin ? `<i class="lvg-barre lvg-phase" style="left:${pos(x.debut)}%;width:${Math.max(0.8, pos(x.fin) - pos(x.debut))}%" title="${esc(courtD(x.debut))} → ${esc(courtD(x.fin))} · ${nf}/${n} livrés ou acceptés"><i style="width:${n ? nf / n * 100 : 0}%"></i></i>` : x ? sansDate('phase sans dates') : '',
        x ? `data-gp="phase" data-gid="${x.id}" role="button" tabindex="0"` : '', 'lvg-ph');
      const lignes = items.map(l => {
        const debut = deb || p.debut || null;
        if (!l.date_cible) lvSans++;
        const piste = l.date_cible && debut && debut <= l.date_cible
          ? `<i class="lvg-barre" style="left:${pos(debut)}%;width:${Math.max(0.8, pos(l.date_cible) - pos(debut))}%" title="${esc(courtD(debut))} → ${esc(courtD(l.date_cible))}"></i>`
          : l.date_cible ? `<i class="lvg-losange" style="left:${pos(l.date_cible)}%" title="Cible ${esc(courtD(l.date_cible))}"></i>` : sansDate('sans date cible');
        return ligne(`<span class="lvg-pt" aria-hidden="true"></span><span class="lvg-num">${esc(numero('livrables', l) || '')}</span><span class="lvg-tx" title="${esc(l.titre)}">${esc(l.titre)}</span>`, piste,
          `data-gp="livrable" data-gid="${l.id}" role="button" tabindex="0" data-s="${esc(l.statut)}" data-txt="${txtLv(l)}"`, `lv-${esc(l.statut)}`);
      }).join('');
      return `<div class="lvg-groupe" data-lvp-ph="${x ? x.id : 'sans'}">${tete}${lignes}</div>`;
    }).join('');
    const jalons = jal.length ? `<div class="lvg-groupe">${ligne('<span class="lvg-tx">Jalons</span>', '', '', 'lvg-ph')}${jal.map(a => { const d = a.echeance || jourDe(a.planifie_debut);
      return ligne(`<span class="lvg-tx">◆ ${tk('actions', a)}${esc(a.titre)}</span>`, `<i class="lvg-losange lvg-jalon${c.ouvert(a) ? '' : ' fini'}" style="left:${pos(d)}%" title="${esc(courtD(d))}"></i>`, `data-gp="action" data-gid="${a.id}" role="button" tabindex="0"`); }).join('')}</div>` : '';
    const projetL = ligne(`<span class="lvg-tx">Projet${p.debut || p.cible ? ` · ${esc(courtD(p.debut) || '?')} → ${esc(courtD(p.cible) || '?')}` : ''}</span>`,
      p.debut && p.cible ? `<i class="lvg-barre lvg-projet" style="left:${pos(p.debut)}%;width:${Math.max(0.8, pos(p.cible) - pos(p.debut))}%"></i>` : p.cible ? `<i class="lvg-losange lvg-jalon" style="left:${pos(p.cible)}%" title="Cible ${esc(courtD(p.cible))}"></i>` : sansDate('projet sans dates'), '', 'lvg-projet-l');
    const grille = `<div class="lvg-grille" aria-hidden="true">${mois.map(m => `<i style="left:${pos(m.k)}%"></i>`).join('')}${auj >= d0 && auj < d1 ? `<b class="lvg-auj" style="left:${pos(auj)}%"></b>` : ''}</div>`;
    const alerte = phSans || lvSans ? `<div class="lvg-alerte"><b>▲ ${[phSans ? aideNb(phSans, 'phase sans dates', 'phases sans dates') : '', lvSans ? aideNb(lvSans, 'livrable sans date cible', 'livrables sans date cible') : ''].filter(Boolean).join(' et ')}</b><span>Ils sont marqués « sans date » ci-dessous. Ajoute les dates de début et de fin des phases (✎ dans la vue Liste) et les dates cibles des livrables pour les placer.</span></div>` : '';
    return `<section class="bloc lvg">
      ${alerte}
      <div class="lvg-tete"><div class="lvg-lib">Phase / livrable</div><div class="lvg-mois">${mois.map((m, i) => { const fin2 = mois[i + 1]?.k || d1; return `<span style="left:${pos(m.k)}%;width:${pos(fin2) - pos(m.k)}%">${esc(m.lib)}</span>`; }).join('')}${auj >= d0 && auj < d1 ? `<b class="lvg-auj-tete" style="left:${pos(auj)}%">aujourd’hui · ${esc(courtD(auj))}</b>` : ''}</div></div>
      <div class="lvg-corps">${grille}${projetL}${corps}${jalons}</div>
      <div class="lvg-leg">${STATUTS_LIVRABLE.map(([s, lib]) => `<span class="lv-${s}"><i aria-hidden="true"></i>${esc(lib)}</span>`).join('')}
        <span><i class="lvg-leg-phase" aria-hidden="true"></i>Phase (partie colorée = livrables livrés ou acceptés)</span><span><i class="lvg-leg-projet" aria-hidden="true"></i>Projet</span><span><i class="lvg-leg-losange" aria-hidden="true"></i>Date cible sans date de début</span></div>
    </section>`;
  }
  function plan(p) {
    const st = etatPlan(p), L = c.L(), lv = livrables(p.id), grp = groupesPlan(p);
    const nf = lv.filter(l => LV_FINI(l.statut)).length, acc = lv.filter(l => l.statut === 'accepte').length;
    const pct = lv.length ? Math.round(nf / lv.length * 100) : 0;
    const outils = `<div class="lvp-outils">
      <div class="lvp-l1">
        <div class="lvp-vues" role="group" aria-label="Vue">${[['liste', 'Liste'], ['gantt', 'Gantt']].map(([k, lib]) => `<button type="button" data-lvp-vue="${k}" aria-pressed="${st.vue === k}">${lib}</button>`).join('')}</div>
        <div class="lvp-resume"><div class="lvp-resume-txt"><span><b>${lv.length}</b> livrable${lv.length > 1 ? 's' : ''} · <b>${nf}</b> livré${nf > 1 ? 's' : ''} ou accepté${nf > 1 ? 's' : ''} (<b>${pct} %</b>)</span><span>${acc} accepté${acc > 1 ? 's' : ''} sur ${lv.length}</span></div>${bandeStatuts(lv, 'lvp-bande-glob')}</div>
        <div class="lvp-boutons"><button class="btn discret" data-gp="nouvelle-phase">＋ Phase</button><button class="btn" data-gp="nouveau-livrable">＋ Livrable</button></div>
      </div>
      <div class="lvp-l2">
        <div class="lvp-filtres" role="group" aria-label="Filtrer par statut">${STATUTS_LIVRABLE.map(([s, lib]) => { const k = lv.filter(l => l.statut === s).length; return `<button type="button" class="lvp-filtre lv-${s}${k ? '' : ' vide'}" data-lvp-f="${s}" aria-pressed="${st.f.includes(s)}" title="${esc(LV_SENS[s] || '')}"><span class="lvp-pt" aria-hidden="true"></span>${esc(lib)} <b>${k}</b></button>`; }).join('')}</div>
        <label class="lvp-case"><input type="checkbox" data-lvp-masquer ${st.masquer ? 'checked' : ''}> Masquer livrés et acceptés</label>
        <input type="search" class="lvp-q" data-lvp-q value="${esc(st.q)}" placeholder="Chercher un titre ou LVB-…" aria-label="Chercher un livrable par titre ou numéro">
      </div>
    </div>`;
    const liste = `<div class="lvp-grille">
      <div class="lvp-phases">${grp.length ? grp.map(g => sectionPhase(st, g)).join('') : vide('Aucune phase ni aucun livrable. Ajoute une phase (facultatif, exigé en Complet) ou un livrable.')}
        <div class="vide lvp-aucun" hidden>Aucun livrable ne correspond aux filtres.</div></div>
      ${railPlan(p)}
    </div>`;
    return `<div class="lvp" data-vue="${st.vue}">${outils}
      <div data-lvp-panneau="liste" ${st.vue === 'liste' ? '' : 'hidden'}>${liste}</div>
      <div data-lvp-panneau="gantt" ${st.vue === 'gantt' ? '' : 'hidden'}>${ganttPlan(p)}${L?.blocLigneTemps ? L.blocLigneTemps(p) : ''}</div>
    </div>`;
  }
  function brancherPlan(v, p) {
    const racine = v.querySelector('.lvp'); if (!racine) return;
    const st = etatPlan(p);
    const appliquer = () => {
      const q = norm(st.q), actif = st.f.length || st.masquer || q;
      let n = 0;
      racine.querySelectorAll('[data-s]').forEach(el => {
        const s = el.dataset.s, ok = (!st.f.length || st.f.includes(s)) && !(st.masquer && LV_FINI(s)) && (!q || (el.dataset.txt || '').includes(q));
        el.hidden = !ok; if (ok && el.closest('[data-lvp-panneau="liste"]')) n++;
      });
      racine.querySelectorAll('.lvp-phase, .lvg-groupe[data-lvp-ph]').forEach(g => {
        const tous = g.querySelectorAll('[data-s]'), vis = [...tous].some(el => !el.hidden);
        g.hidden = !!actif && !vis;
        if (g.classList.contains('lvp-phase')) g.classList.toggle('force-ouverte', !!q && vis); // une recherche ouvre les phases repliées qui ont un résultat
      });
      const aucun = racine.querySelector('.lvp-aucun'); if (aucun) aucun.hidden = !(actif && !n);
    };
    racine.querySelectorAll('[data-lvp-vue]').forEach(b => b.onclick = () => {
      st.vue = b.dataset.lvpVue; racine.dataset.vue = st.vue;
      racine.querySelectorAll('[data-lvp-vue]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      racine.querySelectorAll('[data-lvp-panneau]').forEach(x => { x.hidden = x.dataset.lvpPanneau !== st.vue; });
    });
    racine.querySelectorAll('[data-lvp-f]').forEach(b => b.onclick = () => {
      const s = b.dataset.lvpF; st.f = st.f.includes(s) ? st.f.filter(x => x !== s) : [...st.f, s];
      b.setAttribute('aria-pressed', String(st.f.includes(s))); appliquer();
    });
    const m = racine.querySelector('[data-lvp-masquer]'); if (m) m.onchange = () => { st.masquer = m.checked; appliquer(); };
    const q = racine.querySelector('[data-lvp-q]'); if (q) q.oninput = () => { st.q = q.value.trim(); appliquer(); };
    const basculer = t => {
      const sec = t.closest('.lvp-phase'), id = t.dataset.lvpTg, ouverte = sec.classList.contains('repliee');
      st.ouv[id] = ouverte; sec.classList.toggle('repliee', !ouverte); t.setAttribute('aria-expanded', String(ouverte));
    };
    racine.querySelectorAll('[data-lvp-tg]').forEach(t => {
      t.onclick = e => { if (e.target.closest('[data-gp], button')) return; basculer(t); };
      t.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === t) { e.preventDefault(); basculer(t); } };
    });
    appliquer();
  }
  function ficheLivrable(l) {
    const pid = l.projet_id, taches = actionsDe(pid).filter(a => a.type !== 'Événement' && (!a.livrable_id || a.livrable_id === l.id) && (c.ouvert(a) || a.livrable_id === l.id));
    fiche({ titre: l.id ? l.titre : 'Nouveau livrable', table: 'livrables', ligne: { ...l, taches: taches.filter(a => a.livrable_id === l.id && l.id).map(a => a.id) }, champs: [
      { k: 'titre', l: 'Titre', large: true, req: true },
      { k: 'description', l: 'Description', t: 'textarea', rows: 2 },
      { k: 'critere_acceptation', l: 'Critère d’acceptation', t: 'textarea', rows: 2, aide: 'à quoi on reconnaît qu’il est acceptable' },
      { k: 'phase_id', l: 'Phase', t: 'select', o: phases(pid).map(x => [x.id, `${x.ordre}. ${x.nom}`]) },
      { k: 'date_cible', l: 'Date cible', t: 'date' },
      { k: 'statut', l: 'Statut', t: 'select', o: STATUTS_LIVRABLE, req: true },
      { k: 'accepte_le', l: 'Accepté le', t: 'date' },
      { k: 'accepte_par', l: 'Accepté par', t: 'personne' },
      { k: 'ordre', l: 'Ordre', t: 'number' },
      { k: 'taches', l: 'Tâches du livrable', t: 'cases', virtuel: true, o: taches.map(a => [a.id, avecNumero('actions', a, a.titre) + (c.ouvert(a) ? '' : ' (fermée)')]) },
    ], avant: val => { val.projet_id = pid; if (!val.ordre) val.ordre = livrables(pid).length + 1; if (val.statut === 'accepte' && !val.accepte_le) val.accepte_le = aujourdhui(); },
    apres: async (enr, val, fd) => {
      const coches = fd.getAll('taches'), avant = taches.filter(a => a.livrable_id === enr.id).map(a => a.id);
      const ajout = coches.filter(id => !avant.includes(id)), retrait = avant.filter(id => !coches.includes(id));
      if (ajout.length) { const r = await sb.from('actions').update({ livrable_id: enr.id }).in('id', ajout); if (r.error) return r.error.message; }
      if (retrait.length) { const r = await sb.from('actions').update({ livrable_id: null }).in('id', retrait); if (r.error) return r.error.message; }
    },
    supprimer: { faire: async () => (await sb.from('livrables').delete().eq('id', l.id)).error?.message, confirmer: 'Confirmer (les tâches restent, sans livrable)' } });
  }
  function fichePhase(x) {
    fiche({ titre: x.id ? x.nom : 'Nouvelle phase', ligne: x, table: 'phases', champs: [
      { k: 'nom', l: 'Nom', large: true, req: true }, { k: 'ordre', l: 'Ordre', t: 'number' }, { k: 'debut', l: 'Début', t: 'date' }, { k: 'fin', l: 'Fin', t: 'date' },
    ], avant: val => { val.projet_id = x.projet_id; if (!val.ordre) val.ordre = phases(x.projet_id).length + 1; },
    supprimer: { faire: async () => (await sb.from('phases').delete().eq('id', x.id)).error?.message } });
  }

  /* ---------- Travail : Kanban du projet (lot 33) ---------- */
  const colonneDe = a => COLONNES.find(k => k.statuts.includes(a.statut));
  const ageJours = a => ecartJours(jourDe(a.statut_depuis || a.maj_le || a.cree_le), aujourdhui());
  function carteKanban(a, limiteDepassee) {
    const age = ageJours(a), bl = bloquantsDeAction(a.id), att = attendDe(a.id), lv = a.livrable_id && parId(S.livrables, a.livrable_id);
    const cls = bl.length || age >= SEUILS.ageRouge ? 'ko' : age >= SEUILS.ageJaune ? 'risque' : '';
    const qui = a.delegue_a_id ? `Délégué : ${nomP(a.delegue_a_id)}` : a.en_attente_de_id ? `Attendu de ${nomP(a.en_attente_de_id)}` : '';
    const col = colonneDe(a)?.k;
    return `<div class="gp-carte ${att.length ? 'gp-attend' : ''}" draggable="true" data-gp="carte" data-gid="${a.id}" role="button" tabindex="0">
      <div class="gp-carte-titre">${tk('actions', a)}${esc(a.titre)}</div>
      <div class="meta">${lv ? `<span class="tk">${esc(numero('livrables', lv))}</span>` : ''}${a.statut !== 'Terminé' ? `<span class="gp-etat ${cls ? 'gp-' + cls : ''}" title="Jours dans la colonne">${age} j</span>` : `<span>fini ${esc(courtD(jourDe(a.realisee_le)))}</span>`}
        ${a.statut !== COLONNES.find(k => k.k === col)?.statuts[0] ? `<span>${esc(a.statut)}</span>` : ''}${qui ? `<span>${esc(qui)}</span>` : ''}
        ${bl.map(b => `<span class="gp-etat gp-ko">${esc(numero('bloquants', b))}</span>`).join('')}${att.length ? `<span title="${esc(att.map(d => libElement(d.amont_type, d.amont_id)).join(', '))}">⛓ attend ${esc(att.map(d => libElement(d.amont_type, d.amont_id).split(' · ')[0]).join(', '))}</span>` : ''}</div>
      <label class="gp-deplacer"><span class="visuellement-cache">Déplacer vers</span><select data-gp-deplacer="${a.id}" aria-label="Déplacer vers">${COLONNES.map(k => `<option value="${k.k}" ${k.k === col ? 'selected' : ''}>${esc(k.l.split(' · ')[0])}</option>`).join('')}</select></label>
    </div>`;
  }
  function travail(p) {
    const mode = S.filtres?.gpTravail || 'kanban', rangees = S.filtres?.gpRangees || 'aucune';
    const auj = aujourdhui(), depuis7 = plusJours(auj, -7);
    const acts = actionsDe(p.id).filter(a => a.type !== 'Événement' && a.type !== 'Routine' && colonneDe(a) && (a.statut !== 'Terminé' || (a.realisee_le && jourDe(a.realisee_le) >= depuis7)));
    const limite = p.limite_en_cours || SEUILS.limiteEnCours, nbCours = acts.filter(a => a.statut === 'En cours').length;
    const barre = `<div class="outils gp-outils"><div class="onglets">${[['kanban', 'Kanban'], ['liste', 'Liste']].map(([k, l]) => `<button data-gp="mode-travail" data-m="${k}" aria-pressed="${mode === k}">${l}</button>`).join('')}</div>
      ${mode === 'kanban' ? `<label class="champ gp-mini"><span>Rangées</span><select data-gp-rangees>${optsPaires([['aucune', 'Aucune'], ['livrable', 'Par livrable'], ['phase', 'Par phase']], rangees)}</select></label>
      <button class="btn" data-gp="limite">Limite En cours : ${limite}</button>` : ''}<button class="btn primaire" data-gp="ajout-action">＋ Action</button></div>`;
    if (mode === 'liste') {
      const tous = actionsDe(p.id), ouverts = tous.filter(c.ouvert).sort(c.triOuvert), fermes = tous.filter(a => !c.ouvert(a));
      return barre + bloc('Actions ouvertes', ouverts.length, c.liste(ouverts, 'Aucune action ouverte.', { montrerProjet: false })) + (fermes.length ? bloc('Terminées et annulées', fermes.length, c.liste(fermes, '', { montrerProjet: false })) : '');
    }
    const groupes = rangees === 'livrable' ? [...livrables(p.id).map(l => ({ k: l.id, l: avecNumero('livrables', l, l.titre), f: a => a.livrable_id === l.id })), { k: 'sans', l: 'Sans livrable', f: a => !a.livrable_id || !parId(S.livrables, a.livrable_id) }]
      : rangees === 'phase' ? [...phases(p.id).map(x => ({ k: x.id, l: `${x.ordre}. ${x.nom}`, f: a => parId(S.livrables, a.livrable_id)?.phase_id === x.id })), { k: 'sans', l: 'Sans phase', f: a => !parId(S.livrables, a.livrable_id)?.phase_id }]
      : [{ k: 'tout', l: '', f: () => true }];
    const tri = (a, b) => (a.priorite || 9) - (b.priorite || 9) || (a.echeance || '9').localeCompare(b.echeance || '9') || a.ref - b.ref;
    const plateau = g => { const xs = acts.filter(g.f); if (rangees !== 'aucune' && !xs.length) return '';
      return `${g.l ? `<h3 class="gp-rangee">${esc(g.l)} <span class="nb">${xs.length}</span></h3>` : ''}<div class="gp-kanban">${COLONNES.map(k => {
        const cs = xs.filter(a => k.statuts.includes(a.statut)).sort(tri);
        const depasse = k.k === 'cours' && nbCours > limite;
        return `<div class="gp-col ${depasse ? 'depasse' : ''}" data-col="${k.k}"><h3>${esc(k.l)} ${k.k === 'cours' ? `<span class="${depasse ? 'gp-etat gp-risque' : 'nb'}">${depasse ? '▲ ' : ''}${nbCours} / ${limite}</span>` : `<span class="nb">${cs.length}</span>`}</h3>
          ${depasse ? '<p class="aide gp-avert">Limite dépassée : termine avant de commencer.</p>' : ''}<div class="gp-cartes">${cs.map(a => carteKanban(a)).join('') || '<div class="vide">—</div>'}</div></div>`; }).join('')}</div>`; };
    return barre + `<div class="gp-plateaux">${groupes.map(plateau).join('')}</div>
      <p class="aide gp-note">Âge = jours dans la colonne (jaune à ${SEUILS.ageJaune} j, rouge à ${SEUILS.ageRouge} j ou dès qu’un bloquant est rattaché). Glisser vers « En attente · Bloqué » propose un bloquant; vers « Terminé », la tâche qui attendait se débloque.</p>`;
  }
  async function deplacer(a, colK) {
    const col = COLONNES.find(k => k.k === colK), p = projet(a.projet_id);
    if (!col || col.statuts.includes(a.statut)) return rendre();
    if (colK === 'attente') return dialogueAttente(a);
    const statut = col.statuts[0];
    if (colK === 'cours' && p) { const n = actionsDe(p.id).filter(x => x.statut === 'En cours').length; if (n >= (p.limite_en_cours || SEUILS.limiteEnCours)) toast(`Limite En cours dépassée (${n + 1} / ${p.limite_en_cours || SEUILS.limiteEnCours}) : termine avant de commencer.`); }
    if (colK !== 'termine' && attendDe(a.id).length && ['cours'].includes(colK)) toast('Attention : cette tâche attend encore ' + attendDe(a.id).map(d => libElement(d.amont_type, d.amont_id)).join(', ') + '.');
    const { error } = await sb.from('actions').update({ statut }).eq('id', a.id);
    if (error) { toast('Échec : ' + error.message); return rendre(); }
    if (colK === 'termine') {
      const libres = (S.dependances || []).filter(d => d.amont_type === 'action' && d.amont_id === a.id && d.aval_type === 'action').map(d => parId(S.actions, d.aval_id)).filter(x => x && c.ouvert(x) && attendDe(x.id).filter(d => d.amont_id !== a.id).length === 0);
      toast(libres.length ? `Terminé · ${libres.map(x => numero('actions', x)).join(', ')} peut commencer` : 'Terminé');
    }
    rafraichir();
  }
  function dialogueAttente(a) {
    const p = projet(a.projet_id);
    dialogue(`<form><div class="tete-d"><h2>${tk('actions', a)}${esc(a.titre)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ"><span>Statut</span><select name="statut">${optsPaires([['En attente', 'En attente (de quelqu’un)'], ['Bloqué', 'Bloqué'], ['En pause', 'En pause']], 'Bloqué')}</select></label>
        <label class="champ"><span>Attendu de qui ?</span><select name="qui">${optsListe(personnesActives(), a.en_attente_de_id)}<option value="__moi">Moi</option></select></label>
        <label class="champ large"><span>Quoi ? <i class="aide">(devient le titre du bloquant)</i></span><input name="quoi" maxlength="300" value="${esc(a.motif_blocage || '')}" placeholder="Ex. devis du niveleur non reçu"></label>
        <label class="champ case"><input type="checkbox" name="blq" checked><span>Créer un bloquant BLQ au registre RAID${p ? '' : ' (tâche sans projet)'}</span></label>
      </div><div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Déplacer</button></div></form>`, async fd => {
      const statut = fd.get('statut'), qui = fd.get('qui'), quoi = (fd.get('quoi') || '').toString().trim();
      const maj = { statut, en_attente_de_id: qui && qui !== '__moi' ? qui : a.en_attente_de_id || null, motif_blocage: quoi || a.motif_blocage || null };
      const r = await sb.from('actions').update(maj).eq('id', a.id);
      if (r.error) { toast('Échec : ' + r.error.message); return false; }
      if (fd.get('blq') === 'on' && statut !== 'En pause') {
        const b = await sb.from('bloquants').insert({ projet_id: a.projet_id || null, titre: quoi || a.titre, attendu_de_id: qui && qui !== '__moi' ? qui : null, attendu_de_moi: qui === '__moi', origine: 'kanban' }).select('*').single();
        if (b.error) toast('Bloquant non créé : ' + messageErreur(b.error));
        else { await sb.from('bloquants_liens').insert({ bloquant_id: b.data.id, action_id: a.id }); toast(`Déplacé · ${numero('bloquants', b.data)} créé`); }
      } else toast('Déplacé');
      await rafraichir();
    });
  }
  function brancherKanban(v) {
    v.querySelectorAll('[data-gp-deplacer]').forEach(s => { s.onclick = e => e.stopPropagation(); s.onchange = () => { const a = parId(S.actions, s.dataset.gpDeplacer); if (a) deplacer(a, s.value); }; });
    v.querySelectorAll('.gp-carte').forEach(el => {
      el.ondragstart = e => { e.dataTransfer.setData('text/plain', el.dataset.gid); e.dataTransfer.effectAllowed = 'move'; el.classList.add('glisse'); };
      el.ondragend = () => el.classList.remove('glisse');
    });
    v.querySelectorAll('.gp-col').forEach(col => {
      col.ondragover = e => { e.preventDefault(); col.classList.add('survol'); };
      col.ondragleave = () => col.classList.remove('survol');
      col.ondrop = e => { e.preventDefault(); col.classList.remove('survol'); const a = parId(S.actions, e.dataTransfer.getData('text/plain')); if (a) deplacer(a, col.dataset.col); };
    });
    const r = v.querySelector('[data-gp-rangees]'); if (r) r.onchange = () => { S.filtres = { ...S.filtres, gpRangees: r.value }; rendre(); };
  }

  /* ---------- RAID (lot 31) ---------- */
  const niveauRisque = s => s >= SEUILS.risqueEleve ? 'ko' : s >= SEUILS.risqueModere ? 'risque' : 'ok';
  function carteRisques(rs) {
    let h = '';
    for (let pr = 5; pr >= 1; pr--) {
      h += `<span class="gp-hm-ax">${pr}</span>`;
      for (let im = 1; im <= 5; im++) {
        const s = pr * im, ici = rs.filter(r => r.probabilite === pr && r.impact === im);
        h += `<span class="gp-hm-case gp-hm-${niveauRisque(s)}" title="Probabilité ${pr} × impact ${im} = ${s}">${ici.map(r => `<button class="tk" data-gp="risque" data-gid="${r.id}">${esc(numero('risques', r))}</button>`).join('')}<i>${s}</i></span>`;
      }
    }
    h += '<span class="gp-hm-ax"></span>' + [1, 2, 3, 4, 5].map(i => `<span class="gp-hm-ax">${i}</span>`).join('');
    return `<div class="gp-hm" role="img" aria-label="Carte des risques : probabilité en rangées, impact en colonnes">${h}</div>
      <div class="gp-axes-legende aide"><span>↑ Probabilité</span><span>Impact →</span></div>
      <div class="gp-legende aide"><span><i class="gp-hm-ok gp-pastille-carre"></i> 1 à 6 faible</span><span><i class="gp-hm-risque gp-pastille-carre"></i> 8 à 12 modéré</span><span><i class="gp-hm-ko gp-pastille-carre"></i> 15 et plus élevé</span></div>`;
  }
  function ligneRisque(r, { projetVisible = false } = {}) {
    const n = niveauRisque(r.score);
    return `<li class="ligne gp-ligne" data-gp="risque" data-gid="${r.id}" role="button" tabindex="0"><div>
      <div class="gp-entre"><span class="titre">${tk('risques', r)}${esc(r.titre)}</span>${r.statut === 'ouvert' ? pastille(n, `${r.score} · ${n === 'ko' ? 'élevé' : n === 'risque' ? 'modéré' : 'faible'}`) : `<span class="pastille">${esc(STATUTS_RISQUE.find(s => s[0] === r.statut)?.[1])}</span>`}</div>
      <div class="meta">${projetVisible && projet(r.projet_id) ? `<span>${esc(avecNumero('projets', projet(r.projet_id), projet(r.projet_id).titre))}</span>` : ''}<span>Stratégie : ${esc(STRATEGIES.find(s => s[0] === r.strategie)?.[1].toLowerCase())}</span>${r.proprietaire_id ? `<span>Propriétaire : ${esc(nomP(r.proprietaire_id))}</span>` : ''}${r.declencheur ? `<span>Déclencheur : ${esc(r.declencheur)}</span>` : ''}${r.revue_le ? `<span class="${r.statut === 'ouvert' && r.revue_le <= aujourdhui() ? 'rouge' : ''}">Revue : ${esc(courtD(r.revue_le))}</span>` : ''}${r.bloquant_id && parId(S.bloquants, r.bloquant_id) ? `<span>→ ${esc(numero('bloquants', parId(S.bloquants, r.bloquant_id)))}</span>` : ''}</div>
      ${r.reponse ? `<div class="aide">Réponse : ${esc(r.reponse)}</div>` : ''}
      ${r.statut === 'ouvert' ? `<div class="gp-boutons-ligne"><button class="btn" data-gp="survenu" data-gid="${r.id}">Il s’est produit → bloquant</button></div>` : ''}</div></li>`;
  }
  function raid(p) {
    const f = S.filtres?.gpRaid || 'tout';
    const rs = de('risques', p.id).sort((a, b) => (a.statut === 'ouvert' ? 0 : 1) - (b.statut === 'ouvert' ? 0 : 1) || b.score - a.score);
    const bl = de('bloquants', p.id).sort((a, b) => (a.leve_le ? 1 : 0) - (b.leve_le ? 1 : 0) || a.ouvert_le.localeCompare(b.ouvert_le));
    const hyp = de('hypotheses', p.id), deps = depsDe(p.id);
    const leves = bl.filter(b => b.leve_le), moy = leves.length ? leves.reduce((t, b) => t + ecartJours(b.ouvert_le, b.leve_le), 0) / leves.length : null;
    const filtres = [['tout', 'Tout'], ['risques', `Risques · ${rs.filter(r => r.statut === 'ouvert').length}`], ['hypotheses', `Hypothèses · ${hyp.length}`], ['bloquants', `Bloquants · ${bl.filter(b => !b.leve_le).length} ouvert${bl.filter(b => !b.leve_le).length > 1 ? 's' : ''}`], ['dependances', `Dépendances · ${deps.length}`]];
    const voir = k => f === 'tout' || f === k;
    return `<div class="outils gp-outils"><div class="onglets">${filtres.map(([k, l]) => `<button data-gp="filtre-raid" data-f="${k}" aria-pressed="${f === k}">${esc(l)}</button>`).join('')}</div></div>
      ${voir('risques') ? `<div class="grille gp-grille"><div class="colonne">${bloc('Carte des risques', null, carteRisques(rs.filter(r => r.statut === 'ouvert')), '<span class="aide">Probabilité × impact</span>')}</div>
        <div class="colonne">${bloc('Risques', rs.length, rs.length ? `<ul class="lignes">${rs.map(r => ligneRisque(r)).join('')}</ul>` : vide('Aucun risque.'), '<button class="btn discret" data-gp="nouveau-risque">＋ Risque</button>')}</div></div>` : ''}
      ${voir('bloquants') ? bloc('Bloquants', null, bl.length ? `<ul class="lignes">${bl.map(b => ligneBloquant(b)).join('')}</ul>` : vide('Aucun bloquant.'), `<span class="aide">${bl.filter(b => !b.leve_le).length} ouvert${bl.filter(b => !b.leve_le).length > 1 ? 's' : ''} · ${leves.length} levé${leves.length > 1 ? 's' : ''}${moy != null ? ` · durée moyenne ${fmt1(moy)} j` : ''}</span><button class="btn discret" data-gp="nouveau-bloquant">＋ Bloquant</button>`) : ''}
      ${voir('hypotheses') ? bloc('Hypothèses', hyp.length, hyp.length ? `<ul class="lignes">${hyp.map(h => `<li class="ligne gp-ligne" data-gp="hypothese" data-gid="${h.id}" role="button" tabindex="0"><div><div class="titre">${esc(h.enonce)}</div><div class="meta"><span class="pastille">${esc(STATUTS_HYP.find(s => s[0] === h.statut)?.[1])}</span>${h.verifier_avant ? `<span class="${h.statut === 'a_verifier' && h.verifier_avant <= aujourdhui() ? 'rouge' : ''}">À vérifier avant le ${esc(courtD(h.verifier_avant))}</span>` : ''}</div></div></li>`).join('')}</ul>` : vide('Aucune hypothèse.'), '<button class="btn discret" data-gp="nouvelle-hypothese">＋ Hypothèse</button>') : ''}
      ${voir('dependances') ? blocDependances(p) : ''}`;
  }
  function ficheRisque(r) {
    fiche({ titre: r.id ? r.titre : 'Nouveau risque', table: 'risques', ligne: { probabilite: 3, impact: 3, strategie: 'reduire', statut: 'ouvert', ...r }, champs: [
      { k: 'titre', l: 'Risque', large: true, req: true, aide: 'événement incertain et futur' },
      { k: 'description', l: 'Description', t: 'textarea', rows: 2 },
      { k: 'probabilite', l: 'Probabilité', t: 'select', o: PROBAS, req: true, num: true },
      { k: 'impact', l: 'Impact', t: 'select', o: IMPACTS, req: true, num: true },
      { k: 'strategie', l: 'Stratégie', t: 'select', o: STRATEGIES, req: true },
      { k: 'proprietaire_id', l: 'Propriétaire', t: 'personne' },
      { k: 'declencheur', l: 'Déclencheur', large: true, aide: 'signe que le risque se concrétise' },
      { k: 'reponse', l: 'Réponse', t: 'textarea', rows: 2, aide: 'plan d’action' },
      { k: 'revue_le', l: 'Date de revue', t: 'date' },
      { k: 'statut', l: 'Statut', t: 'select', o: STATUTS_RISQUE, req: true },
      { k: 'notes', l: 'Notes datées', t: 'textarea', rows: 3 },
    ], avant: val => { val.projet_id = r.projet_id; },
    supprimer: { faire: async () => (await sb.from('risques').delete().eq('id', r.id)).error?.message } });
  }
  async function risqueSurvenu(r) {
    const b = await sb.from('bloquants').insert({ projet_id: r.projet_id, titre: r.titre, attendu_de_id: r.proprietaire_id || null, origine: 'risque', notes: `Risque ${numero('risques', r)} survenu le ${aujourdhui()}.` }).select('*').single();
    if (b.error) return toast('Échec : ' + messageErreur(b.error));
    const u = await sb.from('risques').update({ statut: 'survenu', bloquant_id: b.data.id }).eq('id', r.id);
    if (u.error) return toast('Bloquant créé, mais risque non mis à jour : ' + u.error.message);
    toast(`${numero('risques', r)} survenu → ${numero('bloquants', b.data)}`);
    await rafraichir();
    ficheBloquant(parId(S.bloquants, b.data.id) || b.data);
  }
  function ficheBloquant(b) {
    const pid = b.projet_id;
    const liees = b.id ? liensBloquant(b.id).map(l => l.action_id).filter(Boolean) : (b.actions || []);
    const choix = (pid ? actionsDe(pid) : (S.actions || []).filter(a => liees.includes(a.id))).filter(a => a.type !== 'Événement' && (c.ouvert(a) || liees.includes(a.id)));
    fiche({ titre: b.id ? b.titre : 'Nouveau bloquant', table: 'bloquants', ligne: { escalade: 1, ...b, actions_liees: liees, escalade_txt: String(b.escalade || 1) }, champs: [
      { k: 'titre', l: 'Ce qui bloque', large: true, req: true },
      { k: 'impact', l: 'Impact', t: 'textarea', rows: 2 },
      { k: 'attendu_de_id', l: 'Attendu de', t: 'personne' },
      { k: 'attendu_de_moi', l: 'Attendu de moi', t: 'bool' },
      { k: 'escalade', l: 'Escalade', t: 'select', o: ESCALADES, req: true, num: true },
      { k: 'levee_visee', l: 'Levée visée', t: 'date' },
      { k: 'ouvert_le', l: 'Ouvert le', t: 'date' },
      { k: 'leve_le', l: 'Levé le', t: 'date' },
      { k: 'notes', l: 'Notes', t: 'textarea', rows: 2 },
      { k: 'actions_liees', l: 'Ce qu’il bloque (tâches et jalons)', t: 'cases', virtuel: true, o: choix.map(a => [a.id, avecNumero('actions', a, a.titre)]) },
    ], avant: val => { val.projet_id = pid || null; if (!val.ouvert_le) delete val.ouvert_le; if (!b.id) val.origine = b.origine || 'saisie'; },
    apres: async (enr, val, fd) => {
      const coches = fd.getAll('actions_liees'), avant = b.id ? liensBloquant(b.id).filter(l => l.action_id).map(l => l.action_id) : [];
      const ajout = coches.filter(id => !avant.includes(id)), retrait = avant.filter(id => !coches.includes(id));
      if (ajout.length) { const r = await sb.from('bloquants_liens').insert(ajout.map(id => ({ bloquant_id: enr.id, action_id: id }))); if (r.error) return r.error.message; }
      if (retrait.length) { const r = await sb.from('bloquants_liens').delete().eq('bloquant_id', enr.id).in('action_id', retrait); if (r.error) return r.error.message; }
      // Statut « Bloqué » des tâches liées : posé tant que le bloquant est ouvert; retiré quand il est levé.
      if (!enr.leve_le) { const aBloquer = coches.filter(id => { const a = parId(S.actions, id); return a && c.ouvert(a) && !['Bloqué', 'En attente'].includes(a.statut); }); if (aBloquer.length) await sb.from('actions').update({ statut: 'Bloqué' }).in('id', aBloquer); }
      else if (!b.leve_le) await debloquer(enr.id, coches);
    },
    boutons: b.id && !b.leve_le ? `<button type="button" class="btn" data-gp-escalader>Escalader</button><button type="button" class="btn" data-gp-lever>Lever aujourd’hui</button>` : '',
    supprimer: { faire: async () => (await sb.from('bloquants').delete().eq('id', b.id)).error?.message },
    brancher: d => {
      d.querySelector('[data-gp-lever]')?.addEventListener('click', async () => { d.close(); await leverBloquant(b); });
      d.querySelector('[data-gp-escalader]')?.addEventListener('click', async () => { if (b.escalade >= 3) return toast('Déjà au niveau 3 (décision).'); const { error } = await sb.from('bloquants').update({ escalade: b.escalade + 1 }).eq('id', b.id); if (error) return toast('Échec : ' + error.message); d.close(); toast(`Escaladé au niveau ${b.escalade + 1}`); rafraichir(); });
    } });
  }
  async function debloquer(bid, actionIds) {
    const ids = (actionIds || liensBloquant(bid).map(l => l.action_id)).filter(id => { const a = parId(S.actions, id); return a && a.statut === 'Bloqué' && !bloquantsDeAction(id).some(x => x.id !== bid); });
    if (ids.length) await sb.from('actions').update({ statut: 'À faire' }).in('id', ids);
    return ids.length;
  }
  async function leverBloquant(b) {
    const { error } = await sb.from('bloquants').update({ leve_le: aujourdhui() }).eq('id', b.id);
    if (error) return toast('Échec : ' + messageErreur(error));
    const n = await debloquer(b.id);
    toast(`${numero('bloquants', b)} levé${n ? ` · ${aideNb(n, 'tâche repasse', 'tâches repassent')} à « À faire »` : ''}`);
    rafraichir();
  }

  /* ---------- Décisions à prendre, DCS liées, demandes de changement (lot 32) ---------- */
  function decisionsOnglet(p) {
    const g = gabaritDe(p), dap = de('dap', p.id).sort((a, b) => (a.statut === 'en_attente' ? 0 : 1) - (b.statut === 'en_attente' ? 0 : 1) || (a.date_limite || '9').localeCompare(b.date_limite || '9'));
    const L23 = c.L23(), dcs = L23?.actif?.() ? L23.decisionsLiees('projet', p.id) : [];
    const dmc = de('dmc', p.id).sort((a, b) => b.ref - a.ref);
    return `<div class="grille gp-grille"><div class="colonne">
      ${bloc('Décisions à prendre', dap.filter(d => d.statut === 'en_attente').length, dap.length ? `<ul class="lignes">${dap.map(d => ligneDap(d)).join('')}</ul>` : vide('Aucune question en attente d’arbitrage.'), '<button class="btn discret" data-gp="nouvelle-dap">＋ Décision à prendre</button>')}
      ${g === 'complet' || dmc.length ? bloc('Demandes de changement', dmc.filter(d => d.statut === 'soumise').length, dmc.length ? `<ul class="lignes">${dmc.map(d => `<li class="ligne gp-ligne" data-gp="dmc" data-gid="${d.id}" role="button" tabindex="0"><div><div class="titre">${tk('demandes_changement', d)}${esc(OBJETS_DMC.find(o => o[0] === d.objet)?.[1])} : ${esc(d.avant || '—')} → ${esc(d.apres || '—')}</div>
        <div class="meta"><span class="pastille">${esc({ soumise: 'Soumise', approuvee: 'Approuvée', refusee: 'Refusée' }[d.statut])}${d.decide_le ? ' le ' + esc(courtD(d.decide_le)) : ''}</span><span>${esc(d.justification)}</span>${d.decision_id && (S.decisions || []).find(x => x.id === d.decision_id) ? `<span>${esc((S.decisions || []).find(x => x.id === d.decision_id).numero)}</span>` : ''}</div></div></li>`).join('')}</ul>` : vide('Aucune demande de changement.'), '<button class="btn discret" data-gp="nouvelle-dmc">＋ Demande de changement</button>') : ''}
    </div><div class="colonne">
      ${bloc('Décisions DCS liées', dcs.length, dcs.length ? `<ul class="lignes">${dcs.map(d => `<li class="ligne gp-ligne" data-gp="dcs" data-gid="${d.id}" role="button" tabindex="0"><div><div class="titre"><span class="tk">${esc(d.numero)}</span>${esc(d.titre)}</div><div class="meta"><span>${esc(courtD(d.date_decision))}</span>${d.statut !== 'en_vigueur' ? `<span>${esc(d.statut === 'remplacee' ? 'Remplacée' : 'Annulée')}</span>` : ''}</div></div></li>`).join('')}</ul>` : vide(L23?.actif?.() ? 'Aucune décision liée à ce projet.' : 'Le registre des décisions demande la migration du lot 23.'))}
    </div></div>`;
  }
  function ficheDap(d) {
    const pid = d.projet_id;
    const aDe = lid => { const r = lid && (S.raci || []).find(x => x.livrable_id === lid && x.lettre === 'A'); return r?.personne_id || null; };
    fiche({ titre: d.id ? 'Décision à prendre' : 'Nouvelle décision à prendre', table: 'decisions_a_prendre', ligne: d, champs: [
      { k: 'question', l: 'Question', large: true, req: true, ph: 'Ex. Porte de 9 pi ou de 10 pi ?' },
      { k: 'options', l: 'Options', t: 'textarea', rows: 3, aide: 'avantages et inconvénients, une par ligne' },
      ...(pid ? [{ k: 'livrable_id', l: 'Livrable lié', t: 'select', o: livrables(pid).map(l => [l.id, avecNumero('livrables', l, l.titre)]) }] : []),
      { k: 'tranche_par_id', l: 'Qui tranche', t: 'personne', aide: 'par défaut : le A du livrable' },
      { k: 'date_limite', l: 'Date limite', t: 'date' },
    ], avant: val => { val.projet_id = pid || null; if (!val.tranche_par_id) val.tranche_par_id = aDe(val.livrable_id); if (!d.id) val.origine = d.origine || 'saisie'; },
    boutons: d.id && d.statut === 'en_attente' ? '<button type="button" class="btn" data-gp-abandonner>Abandonner</button><button type="button" class="btn" data-gp-trancher>Trancher…</button>' : '',
    supprimer: d.statut === 'en_attente' ? { faire: async () => (await sb.from('decisions_a_prendre').delete().eq('id', d.id)).error?.message } : null,
    brancher: dl => {
      dl.querySelector('[data-gp-trancher]')?.addEventListener('click', () => { dl.close(); trancher(d); });
      dl.querySelector('[data-gp-abandonner]')?.addEventListener('click', async () => { const { error } = await sb.from('decisions_a_prendre').update({ statut: 'abandonnee' }).eq('id', d.id); if (error) return toast('Échec : ' + error.message); dl.close(); toast('Question abandonnée (aucun numéro DCS consommé)'); rafraichir(); });
    } });
  }
  // Crée la DCS (registre du lot 23), la lie au projet, puis relie la question tranchée.
  async function creerDcs({ titre, justification, portee = 'les_deux', projet_id, note_id }) {
    if (!Array.isArray(S.decisions)) return { erreur: 'Le registre des décisions demande la migration du lot 23.' };
    const r = await sb.from('decisions').insert({ date_decision: aujourdhui(), titre, justification, portee, ...(note_id ? { note_id } : {}) }).select('*').single();
    if (r.error) return { erreur: messageErreur(r.error) };
    if (projet_id) await sb.from('decisions_liens').insert({ decision_id: r.data.id, type_cible: 'projet', cible_id: projet_id });
    return { dcs: r.data };
  }
  function trancher(d) {
    fiche({ titre: 'Trancher : ' + d.question, ligne: { titre: d.question, portee: 'les_deux' }, champs: [
      { k: 'titre', l: 'Décision prise', large: true, req: true, aide: 'une phrase, à l’infinitif ou au présent' },
      { k: 'justification', l: 'Justification', t: 'textarea', rows: 3, req: true, aide: 'le fait ou le raisonnement qui la fonde' },
      { k: 'portee', l: 'Portée', t: 'select', o: [['personnel', 'Personnelle'], ['professionnel', 'Professionnelle'], ['les_deux', 'Les deux']], req: true },
      { html: `<p class="aide champ large">${d.tranche_par_id ? `Tranchée par ${esc(nomP(d.tranche_par_id))}. ` : ''}La décision reçoit maintenant son numéro DCS-AAAA-NNN.</p>` },
    ], enregistrer: async val => {
      const { dcs, erreur } = await creerDcs({ titre: val.titre, justification: val.justification + (d.tranche_par_id ? ` (tranchée par ${nomP(d.tranche_par_id)})` : ''), portee: val.portee, projet_id: d.projet_id });
      if (erreur) { toast('Échec : ' + erreur); return false; }
      const { error } = await sb.from('decisions_a_prendre').update({ statut: 'tranchee', decision_id: dcs.id }).eq('id', d.id);
      toast(error ? `${dcs.numero} créée, mais question non mise à jour : ${error.message}` : `Tranchée : ${dcs.numero}`);
    } });
  }
  function ficheDmc(d) {
    const p = projet(d.projet_id);
    const valeurAvant = objet => objet === 'cible' ? (p.cible || '') : objet === 'budget' ? (p.budget_prevu ?? '') : objet === 'perimetre' ? (p.perimetre_inclus || '') : '';
    fiche({ titre: d.id ? 'Demande de changement' : 'Nouvelle demande de changement', table: 'demandes_changement', ligne: { objet: 'cible', ...d }, champs: [
      { k: 'objet', l: 'Objet', t: 'select', o: OBJETS_DMC, req: true },
      { k: 'avant', l: 'Avant', large: true, aide: 'rempli d’office selon l’objet' },
      { k: 'apres', l: 'Après', large: true, req: true, aide: 'date AAAA-MM-JJ pour la cible, montant pour le budget' },
      { k: 'justification', l: 'Justification', t: 'textarea', rows: 3, req: true },
    ], avant: val => {
      val.projet_id = p.id;
      if (!val.avant) val.avant = String(valeurAvant(val.objet) || '');
      if (val.objet === 'cible') { if (!/^\d{4}-\d{2}-\d{2}$/.test(val.apres)) { toast('Pour la cible, écris la nouvelle date au format AAAA-MM-JJ.'); return false; } val.apres_date = val.apres; }
      if (val.objet === 'budget') { const m = +String(val.apres).replace(/[^\d.,-]/g, '').replace(',', '.'); if (!isFinite(m)) { toast('Montant invalide.'); return false; } val.apres_montant = m; }
    },
    boutons: d.id && d.statut === 'soumise' ? '<button type="button" class="btn" data-gp-refuser>Refuser…</button><button type="button" class="btn" data-gp-approuver>Approuver…</button>' : '',
    brancher: dl => {
      const sel = dl.querySelector('[name=objet]'), av = dl.querySelector('[name=avant]');
      if (sel && av && !d.id) { const maj = () => { av.value = valeurAvant(sel.value); }; sel.onchange = maj; maj(); }
      dl.querySelector('[data-gp-approuver]')?.addEventListener('click', () => { dl.close(); deciderDmc(d, true); });
      dl.querySelector('[data-gp-refuser]')?.addEventListener('click', () => { dl.close(); deciderDmc(d, false); });
    } });
  }
  function deciderDmc(d, ok) {
    const p = projet(d.projet_id), lib = OBJETS_DMC.find(o => o[0] === d.objet)?.[1];
    fiche({ titre: `${ok ? 'Approuver' : 'Refuser'} ${numero('demandes_changement', d)}`, ligne: { justification: d.justification }, champs: [
      { html: `<p class="champ large">${esc(lib)} : <b>${esc(d.avant || '—')}</b> → <b>${esc(d.apres || '—')}</b></p>` },
      { k: 'justification', l: 'Justification de la décision', t: 'textarea', rows: 3, req: true },
    ], enregistrer: async val => {
      const { dcs, erreur } = await creerDcs({ titre: `${ok ? 'Approuver' : 'Refuser'} le changement ${numero('demandes_changement', d)} (${lib.toLowerCase()} : ${d.avant || '—'} → ${d.apres || '—'})`, justification: val.justification, projet_id: p.id });
      if (erreur) { toast('Échec : ' + erreur); return false; }
      const { error } = await sb.from('demandes_changement').update({ statut: ok ? 'approuvee' : 'refusee', decision_id: dcs.id, decide_le: aujourdhui() }).eq('id', d.id);
      if (error) { toast('Échec : ' + error.message); return false; }
      if (ok) {
        const maj = d.objet === 'cible' ? { cible: d.apres_date || d.apres } : d.objet === 'budget' ? { budget_prevu: d.apres_montant } : d.objet === 'perimetre' ? { perimetre_inclus: d.apres } : null;
        if (maj) { const r = await sb.from('projets').update(maj).eq('id', p.id); if (r.error) toast('Décision prise, mais projet non mis à jour : ' + messageErreur(r.error)); }
      }
      toast(`${ok ? 'Approuvée' : 'Refusée'} · ${dcs.numero}`);
    } });
  }

  /* ---------- Budget, Communications, Clôture ---------- */
  function budgetOnglet(p) {
    const M = c.M();
    return `${M.blocBudget ? M.blocBudget(p) : ''}${M.blocAchatsProjet ? M.blocAchatsProjet(p) : ''}`;
  }
  function communications(p) {
    const ps = parts(p.id), R = c.R(), M = c.M();
    return `<div class="grille gp-grille"><div class="colonne">
      ${R?.blocReunionsProjet ? R.blocReunionsProjet(p) : ''}
      ${bloc('Plan de communication', ps.length, ps.length ? `<ul class="lignes">${ps.map(x => `<li class="ligne gp-ligne" data-gp="partie" data-gid="${x.id}" role="button" tabindex="0"><div><div class="titre">${esc(nomP(x.personne_id))}</div><div class="meta"><span>${esc(x.canal || 'Canal à préciser')}</span>${quadrant(x) ? `<span>${esc({ gerer: 'Gérer de près', satisfaire: 'Satisfaire', informer: 'Tenir informé', surveiller: 'Surveiller' }[quadrant(x)])}</span>` : ''}${destinataires(p).some(d => d.id === x.personne_id) ? '<span>Reçoit le rapport d’état</span>' : ''}</div></div></li>`).join('')}</ul>` : vide('Aucune partie prenante.'), '<button class="btn discret" data-gp="rapport">Rapport d’état</button>')}
    </div><div class="colonne">${M.blocNotesLiees ? M.blocNotesLiees({ projet_id: p.id }) : ''}</div></div>`;
  }
  function cloture(p) {
    const L23 = c.L23(), lec = de('lecons', p.id);
    return `<div class="grille gp-grille"><div class="colonne">${L23?.blocsProjet ? L23.blocsProjet(p) : ''}</div><div class="colonne">
      ${bloc('Leçons apprises', lec.length, lec.length ? `<ul class="lignes">${lec.map(l => `<li class="ligne gp-ligne" data-gp="lecon" data-gid="${l.id}" role="button" tabindex="0"><div><div class="titre">${tk('lecons', l)}${esc(l.texte)}</div><div class="meta"><span>${esc(CATEGORIES_LECON.find(x => x[0] === l.categorie)?.[1])}</span><span>${esc({ retro: 'Rétro', cloture: 'Clôture', saisie: 'Saisie' }[l.source])}</span></div></div></li>`).join('')}</ul>` : vide('Aucune leçon. Les rétros en ajoutent; tu peux aussi en saisir.'), '<button class="btn discret" data-gp="nouvelle-lecon">＋ Leçon</button>')}
    </div></div>`;
  }
  function ficheLecon(l) {
    fiche({ titre: l.id ? 'Leçon apprise' : 'Nouvelle leçon apprise', table: 'lecons', ligne: { categorie: 'autre', source: 'saisie', ...l }, champs: [
      { k: 'texte', l: 'Leçon', t: 'textarea', rows: 3, req: true },
      { k: 'categorie', l: 'Catégorie', t: 'select', o: CATEGORIES_LECON, req: true },
      { k: 'source', l: 'Source', t: 'select', o: [['saisie', 'Saisie'], ['retro', 'Rétro'], ['cloture', 'Clôture']], req: true },
    ], avant: val => { val.projet_id = l.projet_id || null; },
    supprimer: { faire: async () => (await sb.from('lecons').delete().eq('id', l.id)).error?.message } });
  }
  const CONTENU = { apercu, charte, parties, plan, deploiement: p => c.D?.()?.onglet?.(p) || '', travail, raid, decisions: decisionsOnglet, budget: budgetOnglet, communications, cloture };

  /* ---------- Branchements de la page projet ---------- */
  function brancherProjet(v, p, o) {
    const nouvelleAction = () => c.ouvrirAction({ type: 'Tâche', statut: 'À faire', projet_id: p.id, domaine_id: p.domaine_id });
    // Lot 44 : « ＋ Note » dans l’en-tête de tous les projets (note en pleine page, liée au projet et à son domaine).
    const nouvelleNote = () => c.M()?.ficheNote?.({ type: 'Note', date: aujourdhui(), projet_id: p.id, domaine_id: p.domaine_id || null, titre: 'Note · ' + p.titre });
    const H = {
      retour: () => { S.vue = 'projets'; rendre(); },
      onglet: el => allerOnglet(el.dataset.o),
      aller: el => allerOnglet(el.dataset.o),
      'tous-onglets': () => { S.filtres = { ...S.filtres, gpTousOnglets: !S.filtres?.gpTousOnglets }; rendre(); },
      gabarit: () => changerGabarit(p),
      modifier: () => c.ouvrirProjetClassique(p),
      archiver: () => archiver(p, true),
      desarchiver: () => archiver(p, false),
      rapport: () => rapportEtat(p),
      'ajout-action': nouvelleAction,
      'ajout-note': nouvelleNote,
      action: el => { const a = parId(S.actions, el.dataset.gid); if (a) c.ouvrirAction(a); },
      carte: (el, e) => { if (e.target.closest('select, label')) return; const a = parId(S.actions, el.dataset.gid); if (a) c.ouvrirAction(a); },
      bloquant: el => { const b = parId(S.bloquants, el.dataset.gid); if (b) ficheBloquant(b); },
      'nouveau-bloquant': () => ficheBloquant({ projet_id: p.id }),
      risque: (el, e) => { e.stopPropagation(); const r = parId(S.risques, el.dataset.gid); if (r) ficheRisque(r); },
      'nouveau-risque': () => ficheRisque({ projet_id: p.id }),
      survenu: (el, e) => { e.stopPropagation(); const r = parId(S.risques, el.dataset.gid); if (r) risqueSurvenu(r); },
      hypothese: el => { const h = parId(S.hypotheses, el.dataset.gid); if (h) ficheHypothese(h); },
      'nouvelle-hypothese': () => ficheHypothese({ projet_id: p.id, statut: 'a_verifier' }),
      dap: el => { const d = parId(S.dap, el.dataset.gid); if (d) ficheDap(d); },
      'nouvelle-dap': () => ficheDap({ projet_id: p.id }),
      dmc: el => { const d = parId(S.dmc, el.dataset.gid); if (d) ficheDmc(d); },
      'nouvelle-dmc': () => ficheDmc({ projet_id: p.id }),
      dcs: el => { const d = (S.decisions || []).find(x => x.id === el.dataset.gid); if (d) c.L23().ouvrirDecision(d); },
      livrable: el => { const l = parId(S.livrables, el.dataset.gid); if (l) ficheLivrable(l); },
      'nouveau-livrable': () => ficheLivrable({ projet_id: p.id, statut: 'a_faire' }),
      phase: el => { const x = parId(S.phases, el.dataset.gid); if (x) fichePhase(x); },
      'nouvelle-phase': () => fichePhase({ projet_id: p.id }),
      'nouveau-livrable-phase': (el, e) => { e.stopPropagation(); ficheLivrable({ projet_id: p.id, statut: 'a_faire', phase_id: el.dataset.gid }); }, // lot 40
      'nouvelle-dep': () => ficheDependance(p),
      'suppr-dep': async (el, e) => { e.stopPropagation(); const { error } = await sb.from('dependances').delete().eq('id', el.dataset.gid); if (error) return toast('Échec : ' + error.message); toast('Dépendance retirée'); rafraichir(); },
      partie: el => { const x = parId(S.participations, el.dataset.gid); if (x) fichePartie(x); },
      'nouvelle-partie': () => fichePartie({ projet_id: p.id, roles: [] }),
      raci: el => basculerRaci(el.dataset.l, el.dataset.p),
      'proposer-delegations': () => proposerDelegations(p),
      'modifier-charte': () => modifierCharte(p),
      'approuver-charte': () => approuverCharte(p),
      lecon: el => { const l = parId(S.lecons, el.dataset.gid); if (l) ficheLecon(l); },
      'nouvelle-lecon': () => ficheLecon({ projet_id: p.id }),
      'mode-travail': el => { S.filtres = { ...S.filtres, gpTravail: el.dataset.m }; rendre(); },
      'filtre-raid': el => { S.filtres = { ...S.filtres, gpRaid: el.dataset.f }; rendre(); },
      limite: async () => { const n = prompt('Nombre maximal de tâches « En cours » en même temps dans ce projet (1 à 20) :', p.limite_en_cours || SEUILS.limiteEnCours); if (n == null) return; const k = Math.round(+n); if (!(k >= 1 && k <= 20)) return toast('Entre 1 et 20.'); const { error } = await sb.from('projets').update({ limite_en_cours: k }).eq('id', p.id); if (error) return toast('Échec : ' + messageErreur(error)); rafraichir(); },
    };
    v.addEventListener('click', e => { const el = e.target.closest('[data-gp]'); if (!el || !v.contains(el)) return; const h = H[el.dataset.gp]; if (h) { if (el.closest('.gp-ligne, .gp-carte') && el !== e.target.closest('[data-gp]')) return; h(el, e); } });
    v.addEventListener('keydown', e => { if (e.key !== 'Enter') return; const el = e.target.closest('[data-gp][role=button]'); if (el && H[el.dataset.gp]) H[el.dataset.gp](el, e); });
    if (o === 'travail') brancherKanban(v);
    if (o === 'plan') { brancherPlan(v, p); c.L()?.brancherLigneTemps?.(v, p); } // lot 40 : barre d'outils du Plan
    if (o === 'cloture') c.L23()?.brancherProjet?.(v, p);
    if (o === 'budget') c.M()?.brancherProjet?.(v, p);
    if (o === 'communications') { c.M()?.brancherProjet?.(v, p); c.R()?.brancherReunionsProjet?.(v, p); }
    if (o === 'apercu') { c.L18()?.brancher?.(v); c.M()?.brancherNotesLiees?.(v, { projet_id: p.id, titre: p.titre, domaine_id: p.domaine_id }); } // lot 44 : notes dans l'Aperçu
    if (o === 'apercu' || o === 'deploiement') c.D?.()?.brancher?.(v, p); // lot 37
  }
  async function archiver(p, oui) {
    if (oui && !confirm(`Archiver ${p.numero_dossier || p.titre} ? Il sera masqué des listes; rien n’est effacé et son numéro reste réservé.`)) return;
    const { error } = await sb.from('projets').update({ archive_le: oui ? new Date().toISOString() : null }).eq('id', p.id);
    if (error) return toast('Échec : ' + messageErreur(error));
    toast(oui ? 'Projet archivé' : 'Projet désarchivé');
    if (oui) S.vue = 'projets';
    rafraichir();
  }

  /* ================= Rapport d’état (lot 35) ================= */
  // Destinataires suggérés : C et I du RACI, sinon les parties prenantes « Tenir informé » ou « Gérer de près ».
  function destinataires(p) {
    const ids = new Set((S.raci || []).filter(r => ['C', 'I'].includes(r.lettre) && livrables(p.id).some(l => l.id === r.livrable_id)).map(r => r.personne_id));
    if (!ids.size) parts(p.id).filter(x => ['informer', 'gerer'].includes(quadrant(x))).forEach(x => ids.add(x.personne_id));
    ids.delete(moiId());
    return [...ids].map(pers).filter(Boolean);
  }
  function texteRapport(p) {
    const auj = aujourdhui(), depuis = plusJours(auj, -14), ax = axes(p);
    const pt = (S.points || []).filter(x => x.projet_id === p.id && x.meteo).sort((a, b) => b.semaine.localeCompare(a.semaine))[0];
    const faits = actionsDe(p.id).filter(a => a.statut === 'Terminé' && a.realisee_le && jourDe(a.realisee_le) >= depuis && a.type !== 'Événement');
    const bl = bloquantsOuverts(p.id), dap = dapEnAttente(p.id);
    const dcs = (c.L23()?.actif?.() ? c.L23().decisionsLiees('projet', p.id) : []).filter(d => d.date_decision >= depuis);
    const jal = actionsDe(p.id).filter(a => a.type === 'Jalon' && c.ouvert(a) && (a.echeance || '') <= plusJours(auj, 30)).sort((a, b) => (a.echeance || '').localeCompare(b.echeance || ''));
    const prochaines = actionsDe(p.id).filter(a => a.type === 'Tâche' && c.ouvert(a)).sort(c.triOuvert).slice(0, 5);
    const rs = risquesOuverts(p.id).filter(r => r.score >= SEUILS.risqueEleve);
    const L = [];
    L.push(`Rapport d’état — ${p.numero_dossier || numero('projets', p)} · ${p.titre}`, `Date : ${c.jourLong(auj)}`, '');
    L.push(`Météo : ${pt ? `${METEO[pt.meteo]?.[1]} (point du ${courtD(pt.semaine)})` : 'pas de point du lundi récent'}`);
    L.push('Santé : ' + Object.entries(ax).filter(([, a]) => a.e !== 'na').map(([k, a]) => `${NOMS_AXES[k]} ${ETATS[a.e][1].toLowerCase()}`).join(' · '));
    if (p.cible) L.push(`Date cible : ${c.jourLong(p.cible)}`);
    L.push('', 'Ce qui a avancé (14 derniers jours) :', ...(faits.length ? faits.map(a => `- ${avecNumero('actions', a, a.titre)}`) : ['- Rien de terminé dans la période.']));
    L.push('', 'Bloquants :', ...(bl.length ? bl.map(b => `- ${avecNumero('bloquants', b, b.titre)} (attendu de ${b.attendu_de_moi ? 'moi' : nomP(b.attendu_de_id) || '—'}, depuis ${ecartJours(b.ouvert_le, auj)} j)`) : ['- Aucun.']));
    L.push('', 'Décisions à prendre :', ...(dap.length ? dap.map(d => `- ${d.question}${d.tranche_par_id ? ` (tranche : ${nomP(d.tranche_par_id)}` : ' ('}${d.date_limite ? `${d.tranche_par_id ? ', ' : ''}avant le ${courtD(d.date_limite)}` : ''})`.replace(' ()', '')) : ['- Aucune.']));
    if (dcs.length) L.push('', 'Décisions prises (14 derniers jours) :', ...dcs.map(d => `- ${d.numero} · ${d.titre}`));
    if (rs.length) L.push('', 'Risques élevés :', ...rs.map(r => `- ${avecNumero('risques', r, r.titre)} (score ${r.score}${r.reponse ? ` ; réponse : ${r.reponse}` : ''})`));
    L.push('', 'Prochaines étapes :', ...(jal.length ? jal.map(a => `- Jalon ${avecNumero('actions', a, a.titre)}${a.echeance ? ` : ${courtD(a.echeance)}` : ''}`) : []), ...(prochaines.length ? prochaines.map(a => `- ${avecNumero('actions', a, a.titre)}${a.echeance ? ` (échéance ${courtD(a.echeance)})` : ''}`) : jal.length ? [] : ['- À définir.']));
    return L.join('\n');
  }
  function rapportEtat(p) {
    const txt = texteRapport(p), dest = destinataires(p);
    const courriels = dest.map(x => x.courriel).filter(Boolean);
    const d = dialogue(`<form><div class="tete-d"><h2>Rapport d’état</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><p class="aide champ large">Destinataires suggérés (C et I du RACI) : ${dest.length ? esc(dest.map(x => x.nom).join(', ')) : 'aucun'}${dest.length && courriels.length < dest.length ? ' · certains n’ont pas de courriel dans leur fiche' : ''}.</p>
        <label class="champ large"><span>Texte <i class="aide">(modifiable avant de copier)</i></span><textarea name="t" rows="18" class="gp-rapport">${esc(txt)}</textarea></label></div>
      <div class="pied"><button type="button" class="btn" data-gp-copier>Copier</button>${courriels.length ? '<button type="button" class="btn" data-gp-courriel>Courriel</button>' : ''}<button type="submit" class="btn primaire">Fermer</button></div></form>`, () => {});
    d.classList.add('gp-large');
    const t = d.querySelector('textarea');
    d.querySelector('[data-gp-copier]').onclick = async () => { try { await navigator.clipboard.writeText(t.value); toast('Copié'); } catch { t.select(); document.execCommand('copy'); toast('Copié'); } };
    d.querySelector('[data-gp-courriel]')?.addEventListener('click', () => { location.href = `mailto:${courriels.join(',')}?subject=${encodeURIComponent(`Rapport d’état — ${p.titre}`)}&body=${encodeURIComponent(t.value)}`; });
  }

  /* ================= Portefeuille (lot 35) ================= */
  function vuePortefeuille(v) {
    if (!actif()) { v.innerHTML = `<h1>Portefeuille</h1><div class="bloc"><div class="vide">Le portefeuille demande la migration <code>20261212_gestion_projet.sql</code> (dossier supabase/migrations). Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.</div></div>`; return; }
    const auj = aujourdhui();
    const actifs = (S.projets || []).filter(p => ['Actif', 'En pause'].includes(p.statut) && !p.archive_le).sort((a, b) => (a.priorite || 9) - (b.priorite || 9) || a.titre.localeCompare(b.titre, 'fr'));
    const ids = new Set(actifs.map(p => p.id));
    const bl = (S.bloquants || []).filter(b => !b.leve_le && (!b.projet_id || ids.has(b.projet_id))).sort((a, b) => a.ouvert_le.localeCompare(b.ouvert_le));
    const rs = (S.risques || []).filter(r => r.statut === 'ouvert' && ids.has(r.projet_id) && r.score >= SEUILS.risqueModere).sort((a, b) => b.score - a.score);
    const dap = (S.dap || []).filter(d => d.statut === 'en_attente').sort((a, b) => (a.date_limite || '9').localeCompare(b.date_limite || '9'));
    const dmc = (S.dmc || []).filter(d => d.statut === 'soumise');
    // Charge par personne : R du RACI (livrables non acceptés) + délégations et attentes ouvertes.
    const charge = new Map();
    const ajouter = (pid, k) => { if (!pid) return; const x = charge.get(pid) || { r: 0, del: 0 }; x[k]++; charge.set(pid, x); };
    (S.raci || []).filter(r => r.lettre === 'R').forEach(r => { const l = parId(S.livrables, r.livrable_id); if (l && ids.has(l.projet_id) && !['accepte', 'refuse'].includes(l.statut)) ajouter(r.personne_id, 'r'); });
    (S.actions || []).filter(a => c.ouvert(a) && (a.delegue_a_id || a.en_attente_de_id)).forEach(a => ajouter(a.delegue_a_id || a.en_attente_de_id, 'del'));
    const lignesCharge = [...charge.entries()].map(([id, x]) => ({ p: pers(id), ...x })).filter(x => x.p).sort((a, b) => (b.r + b.del) - (a.r + a.del)).slice(0, 15);
    const cellule = a => `<td class="gp-cell-${a.e}" title="${esc(a.t)}"><span class="gp-etat gp-${a.e}">${ETATS[a.e][0]}</span></td>`;
    v.innerHTML = `<h1>Portefeuille</h1><p class="sous-titre">Tous les projets actifs : santé sur 5 axes, bloquants, risques, décisions et charge.</p>
      ${bandeauClassement()}
      ${bloc('Projets actifs', actifs.length, actifs.length ? `<div class="gp-table-defile"><table class="gp-table gp-portefeuille"><thead><tr><th>Projet</th><th>Gabarit</th><th>Cible</th>${Object.values(NOMS_AXES).map(n => `<th>${n}</th>`).join('')}<th>Bloquants</th><th>Décisions</th></tr></thead><tbody>
        ${actifs.map(p => { const ax = axes(p); return `<tr class="gp-ligne" data-gp-projet="${p.id}" tabindex="0" role="button"><td>${tk('projets', p)}${esc(p.titre)}</td><td>${esc(GABARITS[p.gabarit]?.l || '—')}</td><td>${esc(courtD(p.cible) || '—')}</td>${Object.values(ax).map(cellule).join('')}<td>${bloquantsOuverts(p.id).length || ''}</td><td>${dapEnAttente(p.id).length || ''}</td></tr>`; }).join('')}
      </tbody></table></div><div class="gp-legende aide"><span>● en santé</span><span>▲ à surveiller</span><span>■ en difficulté</span><span>— sans objet</span><span>Survole une case pour la raison.</span></div>` : vide('Aucun projet actif.'))}
      <div class="grille gp-grille"><div class="colonne">
        ${bloc('Bloquants ouverts', bl.length, bl.length ? `<ul class="lignes">${bl.map(b => ligneBloquant(b, { projetVisible: true })).join('')}</ul>` : vide('Aucun bloquant ouvert.'))}
        ${bloc('Décisions à prendre', dap.length, dap.length ? `<ul class="lignes">${dap.map(d => ligneDap(d, { projetVisible: true })).join('')}</ul>` : vide('Aucune décision en attente.'))}
        ${dmc.length ? bloc('Demandes de changement soumises', dmc.length, `<ul class="lignes">${dmc.map(d => `<li class="ligne gp-ligne" data-gp-projet="${d.projet_id}" role="button" tabindex="0"><div><div class="titre">${tk('demandes_changement', d)}${esc(projet(d.projet_id)?.titre || '')}</div><div class="meta"><span>${esc(OBJETS_DMC.find(o => o[0] === d.objet)?.[1])} : ${esc(d.avant || '—')} → ${esc(d.apres || '—')}</span></div></div></li>`).join('')}</ul>`) : ''}
      </div><div class="colonne">
        ${bloc('Risques modérés et élevés', rs.length, rs.length ? `<ul class="lignes">${rs.map(r => ligneRisque(r, { projetVisible: true })).join('')}</ul>` : vide('Aucun risque de score 8 ou plus.'))}
        ${bloc('Charge par personne', lignesCharge.length, lignesCharge.length ? `<div class="gp-table-defile"><table class="gp-table"><thead><tr><th>Personne</th><th>R du RACI</th><th>Délégations et attentes</th></tr></thead><tbody>${lignesCharge.map(x => `<tr><td>${esc(x.p.nom)}${x.p.id === moiId() ? ' <span class="aide">(moi)</span>' : ''}</td><td>${x.r}</td><td>${x.del}</td></tr>`).join('')}</tbody></table></div>` : vide('Aucune charge à afficher.'))}
        ${bloc('Leçons apprises récentes', null, (S.lecons || []).length ? `<ul class="lignes">${(S.lecons || []).slice().sort((a, b) => b.cree_le.localeCompare(a.cree_le)).slice(0, 6).map(l => `<li class="ligne"><div><div class="titre">${tk('lecons', l)}${esc(l.texte)}</div><div class="meta"><span>${esc(projet(l.projet_id)?.titre || 'Sans projet')}</span></div></div></li>`).join('')}</ul>` : vide('Aucune leçon encore.'))}
      </div></div>`;
    v.querySelectorAll('[data-gp-projet]').forEach(el => { const go = () => { S.vue = 'projet'; S.projetId = el.dataset.gpProjet; S.filtres = { ongletProjet: 'apercu' }; rendre(); }; el.onclick = e => { if (e.target.closest('[data-gp]')) return; go(); }; el.onkeydown = e => { if (e.key === 'Enter') go(); }; });
    v.querySelectorAll('[data-gp=bloquant]').forEach(el => el.onclick = () => { const b = parId(S.bloquants, el.dataset.gid); if (b) ficheBloquant(b); });
    v.querySelectorAll('[data-gp=dap]').forEach(el => el.onclick = () => { const d = parId(S.dap, el.dataset.gid); if (d) ficheDap(d); });
    v.querySelectorAll('[data-gp=risque]').forEach(el => el.onclick = e => { e.stopPropagation(); const r = parId(S.risques, el.dataset.gid); if (r) ficheRisque(r); });
    v.querySelectorAll('[data-gp=survenu]').forEach(el => el.onclick = e => { e.stopPropagation(); const r = parId(S.risques, el.dataset.gid); if (r) risqueSurvenu(r); });
    v.querySelector('[data-gp-classer]')?.addEventListener('click', ouvrirClassement);
  }

  /* ================= Mêlée perso du matin (lot 33) ================= */
  const meleeDuJour = () => (S.melees || []).find(m => m.jour === aujourdhui());
  function proposerMelee() {
    if (!actif() || !Array.isArray(S.melees) || meleeDuJour() || document.querySelector('dialog[open]')) return;
    if (S.reglages?.find(r => r.cle === 'melee_perso')?.valeur === false) return;
    // Heure et jour de Toronto (fuseau d’ORBITE), pas ceux de l’appareil.
    const heure = +new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', hourCycle: 'h23' }).format(new Date());
    if (heure < 5) return;
    // Le lundi, la mêlée vient après le point projets.
    const L18 = c.L18(), lundi = new Date(aujourdhui() + 'T12:00:00Z').getUTCDay() === 1;
    if (lundi && L18?.actif?.() && L18.aFaire?.()) return;
    ouvrirMelee();
  }
  function ouvrirMelee() {
    const auj = aujourdhui(), derniere = (S.melees || []).filter(m => m.jour < auj).sort((a, b) => b.jour.localeCompare(a.jour))[0];
    const depuis = derniere ? derniere.jour : plusJours(auj, -1);
    const faits = (S.actions || []).filter(a => a.statut === 'Terminé' && a.realisee_le && jourDe(a.realisee_le) >= depuis && jourDe(a.realisee_le) < auj && a.type !== 'Événement').sort((a, b) => b.realisee_le.localeCompare(a.realisee_le)).slice(0, 12);
    const candidats = (S.actions || []).filter(a => c.ouvert(a) && a.type === 'Tâche' && !['Bloqué', 'En attente', 'En pause'].includes(a.statut))
      .sort((a, b) => (b.statut === 'En cours') - (a.statut === 'En cours') || (b.plan_du_jour === auj) - (a.plan_du_jour === auj) || (a.priorite || 9) - (b.priorite || 9) || (a.echeance || '9').localeCompare(b.echeance || '9')).slice(0, 14);
    const pre = new Set(candidats.filter(a => a.plan_du_jour === auj || a.statut === 'En cours').slice(0, 3).map(a => a.id));
    const bl = (S.bloquants || []).filter(b => !b.leve_le).sort((a, b) => a.ouvert_le.localeCompare(b.ouvert_le));
    const lib = a => { const p = projet(a.projet_id); return `${tk('actions', a)}${esc(a.titre)}${p ? ` <span class="aide">${esc(p.numero_dossier || '')}</span>` : ''}`; };
    const d = dialogue(`<form class="gp-melee"><div class="tete-d"><h2>Ma mêlée du matin</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <p class="aide champ large">${esc(c.jourLong(auj))} · environ 2 minutes · tous projets.</p>
        <fieldset class="champ large"><legend>1. Depuis ${derniere ? 'ma dernière mêlée' : 'hier'}, c’est fait</legend>
          ${faits.length ? faits.map(a => `<label class="champ case"><input type="checkbox" checked disabled><span>${lib(a)}</span></label>`).join('') : '<p class="aide">Aucune tâche terminée dans ORBITE.</p>'}
          <input name="faits" placeholder="Autre chose ? (facultatif)" aria-label="Autre chose de fait"></fieldset>
        <fieldset class="champ large"><legend>2. Aujourd’hui, mes 3 priorités <i class="aide">(vont dans « Aujourd’hui, je fais »)</i></legend>
          ${candidats.length ? candidats.map(a => `<label class="champ case"><input type="checkbox" name="prio" value="${a.id}" ${pre.has(a.id) ? 'checked' : ''}><span>${lib(a)}${a.statut === 'En cours' ? ` <span class="gp-etat gp-${ageJours(a) >= SEUILS.ageJaune ? 'risque' : 'ok'}">${ageJours(a)} j en cours</span>` : ''}</span></label>`).join('') : '<p class="aide">Aucune tâche ouverte.</p>'}</fieldset>
        <fieldset class="champ large"><legend>3. Bloquants</legend>
          ${bl.length ? bl.map(b => `<div class="gp-question"><span>${tk('bloquants', b)}${esc(b.titre)} <span class="gp-etat gp-${ecartJours(b.ouvert_le, auj) > SEUILS.bloquantVieuxJours ? 'ko' : 'risque'}">${ecartJours(b.ouvert_le, auj)} j</span></span>
            <span class="gp-seg"><label><input type="radio" name="b_${b.id}" value="bloque" checked><span>Toujours bloqué</span></label><label><input type="radio" name="b_${b.id}" value="leve"><span>Levé</span></label></span></div>`).join('') : '<p class="aide">Aucun bloquant ouvert.</p>'}
          <button type="button" class="btn discret" data-gp-nouveau-blq>＋ Nouveau bloquant</button></fieldset>
      </div>
      <div class="pied"><button type="button" class="btn" data-gp-passer>Passer aujourd’hui</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`, async fd => {
      const prios = fd.getAll('prio');
      if (prios.length > 3 && !confirm(`${prios.length} priorités cochées (3 recommandées). Continuer ?`)) return false;
      const revus = bl.map(b => ({ id: b.id, etat: fd.get('b_' + b.id) }));
      const r = await sb.from('melees_perso').upsert({ jour: auj, faits: (fd.get('faits') || '').toString().trim() || null, priorites: prios, bloquants_revus: revus, passee: false }, { onConflict: 'jour' });
      if (r.error) { toast('Échec : ' + r.error.message); return false; }
      if (prios.length) await sb.from('actions').update({ plan_du_jour: auj }).in('id', prios);
      const leves = revus.filter(x => x.etat === 'leve');
      for (const x of leves) { await sb.from('bloquants').update({ leve_le: auj }).eq('id', x.id); await debloquer(x.id); }
      toast(`Mêlée enregistrée${prios.length ? ` · ${aideNb(prios.length, 'priorité', 'priorités')}` : ''}${leves.length ? ` · ${aideNb(leves.length, 'bloquant levé', 'bloquants levés')}` : ''}`);
      await rafraichir();
    });
    d.querySelector('[data-gp-passer]').onclick = async () => { await sb.from('melees_perso').upsert({ jour: auj, passee: true }, { onConflict: 'jour' }); d.close(); toast('Mêlée passée pour aujourd’hui'); rafraichir(); };
    d.querySelector('[data-gp-nouveau-blq]').onclick = () => ficheBloquant({});
    d.querySelectorAll('[name=prio]').forEach(cb => cb.onchange = () => { const n = d.querySelectorAll('[name=prio]:checked').length; d.querySelector('fieldset:nth-of-type(2) legend').dataset.n = n; });
  }

  /* ================= Accueil : « Bloquants et décisions » ================= */
  function encartAccueil() {
    if (!actif()) return '';
    const auj = aujourdhui();
    const bl = (S.bloquants || []).filter(b => !b.leve_le && (ecartJours(b.ouvert_le, auj) > SEUILS.bloquantVieuxJours || (b.levee_visee && b.levee_visee < auj)) && !projet(b.projet_id)?.archive_le);
    const dap = (S.dap || []).filter(d => d.statut === 'en_attente' && d.date_limite && d.date_limite <= auj);
    const rs = (S.risques || []).filter(r => r.statut === 'ouvert' && r.revue_le && r.revue_le <= auj);
    const cr = c.R()?.comptesRendusAFaire?.({ apres24h: true }) || [];
    const n = bl.length + dap.length + rs.length + cr.length;
    if (!n) return '';
    return `<section class="bloc"><header><h2>Bloquants et décisions <span class="nb">${n}</span></h2><button class="btn discret" data-aller="portefeuille">Portefeuille</button></header>
      <ul class="lignes">${bl.map(b => ligneBloquant(b, { projetVisible: true })).join('')}${dap.map(d => ligneDap(d, { projetVisible: true })).join('')}
      ${rs.map(r => `<li class="ligne gp-ligne" data-gp="risque" data-gid="${r.id}" role="button" tabindex="0"><div><div class="titre">${tk('risques', r)}${esc(r.titre)}</div><div class="meta"><span class="rouge">Revue due le ${esc(courtD(r.revue_le))}</span><span>${esc(projet(r.projet_id)?.titre || '')}</span></div></div></li>`).join('')}
      ${cr.map(x => `<li class="ligne gp-ligne" data-gp-reunion="${x.a.id}" role="button" tabindex="0"><div><div class="titre">${tk('actions', x.a)}${esc(x.a.titre)}</div><div class="meta"><span class="rouge">Compte rendu à faire</span><span>${esc(courtD(jourDe(x.a.planifie_debut)))}</span></div></div></li>`).join('')}</ul></section>`;
  }
  function brancherAccueil(v) {
    v.querySelectorAll('[data-gp=bloquant]').forEach(el => el.onclick = () => { const b = parId(S.bloquants, el.dataset.gid); if (b) ficheBloquant(b); });
    v.querySelectorAll('[data-gp=dap]').forEach(el => el.onclick = () => { const d = parId(S.dap, el.dataset.gid); if (d) ficheDap(d); });
    v.querySelectorAll('[data-gp=risque]').forEach(el => el.onclick = () => { const r = parId(S.risques, el.dataset.gid); if (r) ficheRisque(r); });
    v.querySelectorAll('[data-gp-reunion]').forEach(el => el.onclick = () => { const a = parId(S.actions, el.dataset.gpReunion); if (a) c.R()?.ouvrirReunion(a); });
  }

  /* ================= Point du lundi (lot 18) : bloquant, décision, risque ================= */
  function questionPoint(p, ex) {
    if (!actif()) return '';
    return `<div class="pp-q"><b>8. Un nouveau risque ? <small>facultatif · va au registre RAID (${esc(numero('projets', p))})</small></b>
      <input name="risque" maxlength="300" placeholder="Ex. le fournisseur pourrait livrer en retard" value="${esc(ex?.risque_texte || '')}"></div>`;
  }
  // Appelé par le point du lundi juste avant d’enregistrer la ligne (ligne est complétée ici).
  async function apresPoint(p, ligne, ex, lire) {
    if (!actif()) return;
    ex = ex || {};
    // Bloquant → fiche BLQ liée à la tâche « En attente » créée par le point.
    if (ligne.bloquant) {
      const champs = { titre: ligne.bloquant_quoi || 'Bloquant signalé au point du lundi', attendu_de_id: ligne.bloquant_qui_id || null };
      if (ex.bloquant_reg_id && parId(S.bloquants, ex.bloquant_reg_id)) { await sb.from('bloquants').update(champs).eq('id', ex.bloquant_reg_id); ligne.bloquant_reg_id = ex.bloquant_reg_id; }
      else {
        const r = await sb.from('bloquants').insert({ ...champs, projet_id: p.id, origine: 'point' }).select('*').single();
        if (!r.error) { ligne.bloquant_reg_id = r.data.id; S.bloquants.push(r.data); if (ligne.attente_id) await sb.from('bloquants_liens').insert({ bloquant_id: r.data.id, action_id: ligne.attente_id }); }
      }
    } else if (ex.bloquant_reg_id) { await sb.from('bloquants').update({ leve_le: aujourdhui() }).eq('id', ex.bloquant_reg_id).is('leve_le', null); ligne.bloquant_reg_id = ex.bloquant_reg_id; }
    // Décision → décision à prendre.
    if (ligne.decision) {
      if (ex.decision_ap_id && parId(S.dap, ex.decision_ap_id)) { const d0 = parId(S.dap, ex.decision_ap_id); if (d0.statut === 'en_attente') await sb.from('decisions_a_prendre').update({ question: ligne.decision }).eq('id', d0.id); ligne.decision_ap_id = d0.id; }
      else { const r = await sb.from('decisions_a_prendre').insert({ projet_id: p.id, question: ligne.decision, origine: 'point' }).select('*').single(); if (!r.error) { ligne.decision_ap_id = r.data.id; S.dap.push(r.data); } }
    } else if (ex.decision_ap_id) {
      const d0 = parId(S.dap, ex.decision_ap_id);
      if (d0?.statut === 'en_attente') await sb.from('decisions_a_prendre').update({ statut: 'abandonnee' }).eq('id', d0.id);
      ligne.decision_ap_id = ex.decision_ap_id;
    }
    // Nouveau risque → RSQ (probabilité et impact moyens, à ajuster au registre).
    const rt = (lire('risque') || '').trim();
    ligne.risque_texte = rt || null;
    if (rt) {
      if (ex.risque_id && parId(S.risques, ex.risque_id)) { await sb.from('risques').update({ titre: rt }).eq('id', ex.risque_id); ligne.risque_id = ex.risque_id; }
      else { const r = await sb.from('risques').insert({ projet_id: p.id, titre: rt, origine: 'point', probabilite: 3, impact: 3 }).select('*').single(); if (!r.error) { ligne.risque_id = r.data.id; S.risques.push(r.data); } }
    } else if (ex.risque_id) ligne.risque_id = ex.risque_id;
  }

  /* ================= Fiche d’action : livrable ================= */
  function champLivrable(a) {
    if (!actif()) return '';
    const lv = a.projet_id ? livrables(a.projet_id) : [];
    return `<label class="champ champ-livrable" ${lv.length ? '' : 'hidden'}><span>Livrable</span><select name="livrable_id">${optsListe(lv, a.livrable_id, { lib: l => avecNumero('livrables', l, l.titre) })}</select></label>`;
  }
  function brancherLivrable(d) {
    const selP = d.querySelector('[name=projet_id]'), champ = d.querySelector('.champ-livrable'), sel = champ?.querySelector('select');
    if (!selP || !champ || !sel) return;
    selP.addEventListener('change', () => { const lv = selP.value ? livrables(selP.value) : []; const v = sel.value; sel.innerHTML = optsListe(lv, lv.some(l => l.id === v) ? v : null, { lib: l => avecNumero('livrables', l, l.titre) }); champ.hidden = !lv.length; });
  }
  function lireLivrable(fd, ligne) {
    if (!actif() || !fd.has('livrable_id')) return;
    const id = (fd.get('livrable_id') || '').toString() || null, l = id && parId(S.livrables, id);
    ligne.livrable_id = l && l.projet_id === ligne.projet_id ? id : null;
  }

  /* ================= Recherche (Ctrl K) ================= */
  function sources() {
    if (!actif()) return [];
    const ouvrirP = (pid, o) => { S.vue = 'projet'; S.projetId = pid; S.filtres = { ongletProjet: o }; rendre(); };
    const nomPr = x => projet(x.projet_id)?.titre || '';
    return [
      ['Livrables', S.livrables, l => [numero('livrables', l), l.titre, l.description], l => avecNumero('livrables', l, l.titre), nomPr, l => ficheLivrable(l)],
      ['Risques', S.risques, r => [numero('risques', r), r.titre, r.description, r.reponse], r => avecNumero('risques', r, r.titre), r => `${nomPr(r)} · score ${r.score}`, r => ficheRisque(r)],
      ['Bloquants', S.bloquants, b => [numero('bloquants', b), b.titre, b.notes], b => avecNumero('bloquants', b, b.titre), b => `${nomPr(b)}${b.leve_le ? ' · levé' : ' · ouvert'}`, b => ficheBloquant(b)],
      ['Décisions à prendre', S.dap, d => [d.question, d.options], d => d.question, d => `${nomPr(d)} · ${d.statut === 'en_attente' ? 'en attente' : d.statut === 'tranchee' ? 'tranchée' : 'abandonnée'}`, d => ficheDap(d)],
      ['Demandes de changement', S.dmc, d => [numero('demandes_changement', d), d.justification, d.apres], d => avecNumero('demandes_changement', d, OBJETS_DMC.find(o => o[0] === d.objet)?.[1]), nomPr, d => ouvrirP(d.projet_id, 'decisions')],
      ['Leçons apprises', S.lecons, l => [numero('lecons', l), l.texte], l => avecNumero('lecons', l, l.texte), nomPr, l => ficheLecon(l)],
    ];
  }

  return {
    actif, SEUILS, GABARITS, axes, santeGlobale, tuilesAxes, vueProjet, assistant, ouvrirClassement, bandeauClassement, changerGabarit, archiver,
    vues: { portefeuille: vuePortefeuille }, proposerMelee, ouvrirMelee, encartAccueil, brancherAccueil, questionPoint, apresPoint,
    champLivrable, brancherLivrable, lireLivrable, sources, ficheBloquant, ficheRisque, ficheDap, ficheLecon, creerDcs, rapportEtat, destinataires,
    livrables, parts, bloquantsOuverts, risquesOuverts, dapEnAttente, de, ligneBloquant, raciErreurs,
  };
}
