// ORBITE · Lot 17 : Registre des objets numérotés (migration supabase/migrations/20261201_registre_objets.sql).
// UN SEUL registre pour tout ce qui porte un numéro : équipements, étiquettes, formulaires, formations, procédures…
// Le code ne connaît que le MÉCANISME. Les familles, sous-familles, divisions, préfixes et champs spécifiques sont des
// DONNÉES saisies dans Réglages › Registre (tables registre_familles et divisions) : aucun nom métier ici.
//
//   Numéro d’enregistrement  PRÉFIXE-DIVISION-NNN, formé par la base à la création (déclencheur prive.registre_numeroter),
//                            compteur propre à chaque couple ((sous-)famille + division), figé, jamais réutilisé.
//   Socle commun             famille, division, libellé, référence externe, localisation, état, dates, personne, notes.
//                            Les libellés de la référence externe, de la dernière vérification et de l’échéance se
//                            règlent par famille (ex. « N° de série », « Prochaine inspection »).
//   Champs spécifiques       définis par la famille (une sous-famille hérite des champs de sa famille), valeurs dans
//                            registre_objets.donnees_specifiques.
//   Échéance                 même mécanique que la validité des fiches personnes (etatValidite de lot15.js) :
//                            « bientôt » à 30 jours ou moins, « expirée » après la date. Les objets archivés n’alertent plus.
//                            Lot 21 : si la famille a une fréquence de vérification, « bientôt » commence au tiers de la
//                            fréquence quand c’est moins de 30 jours (delaiAlerte de lot21.js; ex. fréquence 30 → 10 j).
//   Propriétaire             à qui appartient l’objet : une fiche de Parties prenantes (personne, équipe ou compagnie),
//                            avec la date « depuis ». Changer de propriétaire ajoute l’ancien à l’historique (déclencheur
//                            prive.registre_objet_passation, table registre_proprietaires_historique; migration 20261202).
//   Liens                    table liens_objets, orientés (source → cible) avec un type; affichés sur les deux fiches.
//   Archivage                une fiche ne se supprime pas (la base le refuse) : état « Retiré / archivé ». Ses liens restent,
//                            grisés. Famille et division ne changent plus après la création (la base le refuse aussi).
//   Tags NFC, vérifications  lot21.js (migration 20261206) : sections « Tag NFC » et « Vérifications » de la fiche,
//                            colonne 🏷 et filtre de la liste, fréquence de vérification de la famille, liens #objet= / #tag=.
//   Étiquette PNG            lot 46 (etiquette.js) : bouton « ⬇ Étiquette PNG » de la fiche, deux étiquettes de 0,5 po, QR du tag · numéro · sceau réduit noir.
// Où ça s’affiche : module « Registre » (Repères), Réglages › Registre, recherche globale (Ctrl K).
import { tout } from './lecture.js';
import { etatValidite, dateLongue, RENOUVELER_AVANT_JOURS, telechargerTxt, aujourdhuiISO } from './lot15.js';
import { boutonPdf } from './pdf.js'; // lot 39 : bouton « PDF ▾ » des fiches
// Lot 21 : tags NFC et vérifications (migration 20261206). Sans la migration, rien de ce lot n’apparaît.
import { installerLot21, frequenceDe, delaiAlerte } from './lot21.js';
// Lot 46 : étiquettes PNG (2 × 0,5 po superposées sur 1 po, 313 ppp; QR · numéro · sceau réduit), sans consignation.
import { etiquettePNG, telechargerBlob } from './etiquette.js';

// ⚠ Garder identique à la contrainte registre_objets_etat de la migration.
export const ETATS = [
  ['en_service', 'En service'],
  ['en_reserve', 'En réserve'],
  ['en_reparation', 'En réparation'],
  ['prete', 'Prêté'],
  ['archive', 'Retiré / archivé'],
];
// Lot 26 : objets « miroirs » d’un module (registre_objets.source_table). Le module est la source : ces champs-là se
// modifient dans sa fiche, la base les recopie au registre. ⚠ Garder identique à prive.miroir_contenu (migration 20261210).
export const MIROIRS = {
  vehicules: { module: 'Véhicules', quoi: 'du véhicule', cles: ['marque', 'modele', 'annee', 'niv', 'motorisation'], echeance: false },
  livres: { module: 'Bibliothèque', quoi: 'du livre', cles: ['auteur', 'format', 'langue'], echeance: false },
  achats: { module: 'Achats', quoi: 'de l’achat', cles: ['magasin', 'montant_paye'], echeance: true },
};
export const TYPES_CHAMP = [['texte', 'Texte'], ['date', 'Date'], ['nombre', 'Nombre'], ['liste', 'Liste de choix'], ['lien', 'Lien (adresse web)']];
// Types de lien prédéfinis et leur lecture depuis la fiche cible. Tout autre texte = type libre.
export const TYPES_LIEN = [
  { k: 'retiré par', inverse: 'retire' },
  { k: 'requis pour', inverse: 'requiert' },
  { k: 'fait partie de', inverse: 'comprend' },
  { k: 'remplace', inverse: 'remplacé par' },
  { k: 'lié à', inverse: 'lié à' },
];

export function installerLot17(c) {
  const { sb, S, esc, toast, parId, dialogue, rafraichir, rendre, ouvrirPersonne } = c;
  const T = installerLot21({ sb, S, esc, toast, parId });

  const actif = () => [S.regFamilles, S.regDivisions, S.regObjets, S.regLiens].every(Array.isArray);
  const MSG_MIGRATION = 'Le registre demande la migration <code>20261201_registre_objets.sql</code> (dossier supabase/migrations). Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.';
  const norm = t => (t ?? '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const parNom = (a, b) => a.nom.localeCompare(b.nom, 'fr');

  /* ---------- Familles, divisions, libellés ---------- */
  const famille = id => parId(S.regFamilles || [], id);
  const division = id => parId(S.regDivisions || [], id);
  const objet = id => parId(S.regObjets || [], id);
  const parent = f => f?.parent_id ? famille(f.parent_id) : null;
  const enfants = f => (S.regFamilles || []).filter(x => x.parent_id === f.id).sort(parNom);
  const nomFamille = f => !f ? 'Famille inconnue' : parent(f) ? `${parent(f).nom} › ${f.nom}` : f.nom;
  // Libellé réglé sur la sous-famille, sinon sur la famille, sinon le libellé générique.
  const lib = (f, k, def) => f?.[k] || parent(f)?.[k] || def;
  const libRef = f => lib(f, 'libelle_reference', 'Référence externe');
  const libVerif = f => lib(f, 'libelle_verification', 'Dernière vérification');
  const libEch = f => lib(f, 'libelle_echeance', 'Échéance');
  // Champs spécifiques : ceux de la famille parente, puis ceux de la sous-famille.
  const champsDe = f => [...(parent(f)?.champs_specifiques || []), ...(f?.champs_specifiques || [])];
  const libEtat = k => ETATS.find(e => e[0] === k)?.[1] || k || '';
  const libDivision = d => d ? `${d.code} — ${d.nom}` : 'Division inconnue';
  const nbObjets = famId => (S.regObjets || []).filter(o => o.famille_id === famId).length;
  const nbObjetsDivision = divId => (S.regObjets || []).filter(o => o.division_id === divId).length;
  // Familles dans l’ordre d’affichage : chaque famille suivie de ses sous-familles.
  function famillesOrdonnees({ archivees = true } = {}) {
    const ok = f => archivees || !f.archivee;
    return (S.regFamilles || []).filter(f => !f.parent_id && ok(f)).sort(parNom)
      .flatMap(f => [f, ...enfants(f).filter(ok)]);
  }
  const divisionsTriees = ({ archivees = true } = {}) => (S.regDivisions || []).filter(d => archivees || !d.archivee).slice().sort((a, b) => a.code.localeCompare(b.code));

  /* ---------- Propriétaire (migration 20261202_registre_proprietaire.sql) ---------- */
  // Sans la migration, la table d’historique n’est pas lue (null) : le champ Propriétaire n’apparaît pas.
  const proprioActif = () => Array.isArray(S.regProprios);
  const NATURES_PROPRIO = [['Personne', 'Personnes'], ['Équipe', 'Équipes'], ['Organisation', 'Compagnies']];
  const proprio = o => o?.proprietaire_id ? parId(S.personnes, o.proprietaire_id) : null;
  const libProprio = p => !p ? '' : p.nature === 'Organisation' ? `${p.nom} (compagnie)` : p.nature === 'Équipe' ? `${p.nom} (équipe)` : p.nom;
  // Compagnies : toutes celles de Parties prenantes (unités « Organisation »), même sans fiche de contact.
  // Une compagnie sans fiche de contact a la valeur « unite:<id> » : sa fiche est créée à l’enregistrement (resoudreProprio).
  const contactDe = u => S.personnes.find(p => p.nature === 'Organisation' && p.compagnie_id === u.id);
  function optsProprietaires(val) {
    const gens = S.personnes.filter(p => p.actif !== false || p.id === val);
    const opt = (v, nom) => `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(nom)}</option>`;
    return '<option value="">— Aucun propriétaire</option>' + NATURES_PROPRIO.map(([n, titre]) => {
      let items;
      if (n === 'Organisation') {
        const cies = (c.compagnies ? c.compagnies() : []).map(u => { const ct = contactDe(u); return { v: ct?.id || `unite:${u.id}`, nom: u.nom }; });
        // Fiches « Organisation » sans compagnie reliée (anciennes saisies) : proposées aussi.
        const orphelines = gens.filter(p => p.nature === 'Organisation' && !cies.some(x => x.v === p.id)).map(p => ({ v: p.id, nom: p.nom }));
        items = [...cies, ...orphelines];
      } else items = gens.filter(p => (p.nature || 'Personne') === n).map(p => ({ v: p.id, nom: p.nom }));
      items.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
      return items.length ? `<optgroup label="${titre}">${items.map(x => opt(x.v, x.nom)).join('')}</optgroup>` : '';
    }).join('');
  }
  // « unite:<id> » → crée la fiche de contact de la compagnie (comme Parties prenantes) et renvoie son id.
  async function resoudreProprio(v) {
    if (!v || !v.startsWith('unite:')) return { id: v || null };
    const u = parId(S.unites, v.slice(6)); if (!u) return { erreur: 'Compagnie introuvable.' };
    const ct = contactDe(u); if (ct) return { id: ct.id };
    const r = await sb.from('personnes').insert({ nom: u.nom, nature: 'Organisation', compagnie_id: u.id }).select('*').single();
    if (r.error) return { erreur: 'Fiche de contact de la compagnie non créée : ' + r.error.message };
    S.personnes.push(r.data);
    return { id: r.data.id };
  }
  // Propriétaires précédents d’un objet, du plus récent au plus ancien.
  const historiqueProprio = o => (S.regProprios || []).filter(h => h.objet_id === o.id)
    .sort((a, b) => String(b.fin).localeCompare(String(a.fin)) || String(b.cree_le).localeCompare(String(a.cree_le)));
  const periode = h => `${h.debut ? dateLongue(h.debut) : '?'} → ${dateLongue(h.fin)}`;
  const nomHisto = h => parId(S.personnes, h.proprietaire_id)?.nom || h.proprietaire_nom || 'Fiche supprimée';

  /* ---------- Numéro prévu pendant la saisie ---------- */
  // Se remplit à mesure : préfixe dès la famille choisie, code dès la division choisie, puis le NNN suivant
  // (dernier numéro du compteur + 1, sinon 001). Indicatif : c’est la base qui attribue le vrai numéro à
  // l’enregistrement (il peut différer si un autre objet du même couple est créé entre-temps, ailleurs).
  const VIDE = '···';
  function numeroPrevu(famId, divId) {
    const fa = famille(famId), dv = division(divId);
    if (!fa && !dv) return '';
    let nnn = VIDE;
    if (fa && dv) {
      const cpt = (S.regCompteurs || []).find(x => x.famille_id === fa.id && x.division_id === dv.id);
      const dejaVus = S.regObjets.filter(o => o.famille_id === fa.id && o.division_id === dv.id).length; // secours si les compteurs n’ont pas pu être lus
      const n = Math.max(cpt?.dernier_numero || 0, dejaVus) + 1;
      nnn = n < 1000 ? String(n).padStart(3, '0') : String(n);
    }
    return `${fa?.prefixe || VIDE}-${dv?.code || VIDE}-${nnn}`;
  }

  /* ---------- Échéances (mécanique des fiches personnes) ---------- */
  // etatValidite(du, au) attend une période : l’échéance d’un objet est une date seule, on la passe aux deux bouts.
  // Délai « bientôt » propre à l’objet : 30 j, ou le tiers de la fréquence de vérification de sa famille si c’est moins.
  const delaiObjet = o => delaiAlerte(frequenceDe(S.regFamilles, o?.famille_id), RENOUVELER_AVANT_JOURS);
  const echeance = o => {
    const e = o?.date_echeance ? etatValidite(o.date_echeance, o.date_echeance) : null; if (!e) return null;
    const delai = delaiObjet(o);
    return { ...e, delai, statut: e.jours < 0 ? 'expiree' : e.jours <= delai ? 'bientot' : 'valide' };
  };
  const alerte = o => { if (o.etat === 'archive') return null; const e = echeance(o); return e && e.statut !== 'valide' ? e : null; };
  function pastilleEch(o) {
    const e = echeance(o); if (!e) return '';
    if (o.etat === 'archive') return '';
    if (e.statut === 'expiree') return `<span class="pastille st-Bloqué" title="Échéance dépassée depuis ${-e.jours} j">Expirée</span>`;
    if (e.statut === 'bientot') return `<span class="pastille st-À traiter" title="Échéance dans ${e.jours} j">Bientôt · ${e.jours} j</span>`;
    return '';
  }
  const dateEch = o => o.date_echeance ? `${esc(dateLongue(o.date_echeance))} ${pastilleEch(o)}` : '<span class="aide">—</span>';

  /* ---------- Valeurs des champs spécifiques ---------- */
  function valeurTexte(ch, v) {
    if (v == null || v === '') return '';
    if (ch.type === 'date') return dateLongue(v);
    return String(v);
  }
  // Tout ce qui se cherche dans un objet : numéro, référence externe, libellé, notes, champs spécifiques, famille, division.
  function texteRecherche(o) {
    const f = famille(o.famille_id), d = division(o.division_id);
    return norm([o.numero_enregistrement, o.reference_externe, o.libelle, o.localisation, o.notes,
      ...Object.values(o.donnees_specifiques || {}), f?.nom, parent(f)?.nom, d?.code, d?.nom, proprio(o)?.nom].filter(x => x != null).join(' '));
  }

  /* =====================================================================
     VUE « REGISTRE »
     ===================================================================== */
  function vueRegistre(v) {
    const tete = (boutons = '') => `<div class="entete-vue"><div><h1>Registre</h1><p class="sous-titre">Tout ce qui porte un numéro : numéro d’enregistrement ORBITE, numéro porté par l’objet, où il est, son état et son échéance.</p></div><div class="boutons">${boutons}</div></div>`;
    if (!actif()) { v.innerHTML = tete() + `<section class="bloc"><div class="vide">${MSG_MIGRATION}</div></section>`; return; }
    const pret = famillesOrdonnees({ archivees: false }).length && divisionsTriees({ archivees: false }).length;
    const f = S.filtres; const sous = f.sous === 'echeances' ? 'echeances' : 'objets';
    const alertes = S.regObjets.filter(alerte);
    v.innerHTML = tete(pret ? '<button class="btn primaire" id="regNouveau">Nouvel objet</button>' : '') + `
      ${pret ? '' : `<section class="bloc"><div class="vide">Pour commencer, crée au moins une famille et une division dans <b>Réglages › Registre</b>. Les familles, sous-familles et divisions se saisissent dans l’application, sans toucher au code. <button class="btn" id="regVersReglages">Ouvrir Réglages</button></div></section>`}
      <div class="outils"><div class="onglets" role="tablist">
        <button aria-pressed="${sous === 'objets'}" data-reg-sous="objets">Objets <span class="nb">${S.regObjets.length}</span></button>
        <button aria-pressed="${sous === 'echeances'}" data-reg-sous="echeances">Échéances <span class="nb">${alertes.length}</span></button>
      </div></div>
      <div class="reg-sous"></div>`;
    const zone = v.querySelector('.reg-sous');
    if (sous === 'echeances') vueEcheances(zone, alertes); else vueObjets(zone);
    v.querySelectorAll('[data-reg-sous]').forEach(b => b.onclick = () => { S.filtres = { sous: b.dataset.regSous }; rendre(); window.scrollTo(0, 0); });
    const n = v.querySelector('#regNouveau'); if (n) n.onclick = () => ouvrirObjet({});
    const r = v.querySelector('#regVersReglages'); if (r) r.onclick = () => { S.vue = 'reglages'; S.filtres = { cible: 'blocRegistre' }; history.replaceState(null, '', '#reglages'); rendre(); setTimeout(() => document.getElementById('blocRegistre')?.scrollIntoView({ block: 'start' }), 50); };
  }

  const entetesTableau = () => `<thead><tr><th>Numéro</th><th>Libellé</th><th class="opt">Famille</th><th class="opt">Division</th><th class="opt">Réf. externe</th><th class="opt">Localisation</th>${proprioActif() ? '<th class="opt">Propriétaire</th>' : ''}${T.enteteTag()}<th class="opt">État</th><th>Échéance</th></tr></thead>`;
  function ligneObjet(o) {
    const fa = famille(o.famille_id), d = division(o.division_id);
    return `<tr data-objet="${o.id}" class="${o.etat === 'archive' ? 'reg-archive' : ''}">
      <td class="reg-num">${esc(o.numero_enregistrement)}</td><td>${esc(o.libelle)}${MIROIRS[o.source_table] ? ` <span class="reg-miroir-marque" title="Miroir du module ${esc(MIROIRS[o.source_table].module)}" aria-label="Miroir du module ${esc(MIROIRS[o.source_table].module)}">↻</span>` : ''}</td>
      <td class="opt">${esc(nomFamille(fa))}</td><td class="opt" title="${esc(d?.nom || '')}">${esc(d?.code || '')}</td>
      <td class="opt reg-num">${esc(o.reference_externe || '')}</td><td class="opt">${esc(o.localisation || '')}</td>
      ${proprioActif() ? `<td class="opt">${esc(proprio(o)?.nom || '')}</td>` : ''}${T.celluleTag(o)}
      <td class="opt">${esc(libEtat(o.etat))}</td><td>${dateEch(o)}</td></tr>`;
  }
  const brancherLignes = z => z.querySelectorAll('[data-objet]').forEach(r => r.onclick = () => ouvrirObjet(objet(r.dataset.objet)));

  function filtrer(f) {
    const mots = norm(f.q).split(/\s+/).filter(Boolean);
    return S.regObjets.filter(o => {
      const fa = famille(o.famille_id);
      if (f.fam && o.famille_id !== f.fam && fa?.parent_id !== f.fam) return false;
      if (f.sfam === '__sans' ? o.famille_id !== f.fam : f.sfam && o.famille_id !== f.sfam) return false;
      if (f.div && o.division_id !== f.div) return false;
      if (f.loc && (o.localisation || '') !== f.loc) return false;
      if (f.prop === '__aucun' ? o.proprietaire_id : f.prop && o.proprietaire_id !== f.prop) return false;
      if (!f.etat ? o.etat === 'archive' : f.etat !== 'tous' && o.etat !== f.etat) return false;
      if (!T.passeFiltreTag(o, f)) return false;
      if (mots.length) { const t = texteRecherche(o); if (!mots.every(m => t.includes(m))) return false; }
      return true;
    });
  }
  function trier(liste, tri) {
    const num = (a, b) => a.numero_enregistrement.localeCompare(b.numero_enregistrement, 'fr', { numeric: true });
    if (tri === 'libelle') return liste.sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr') || num(a, b));
    if (tri === 'echeance') return liste.sort((a, b) => (a.date_echeance || '9999').localeCompare(b.date_echeance || '9999') || num(a, b));
    return liste.sort(num);
  }

  function vueObjets(z) {
    const f = S.filtres;
    if (f.fam && !famille(f.fam)) f.fam = '';
    const racines = (S.regFamilles || []).filter(x => !x.parent_id).sort(parNom);
    const sousFam = f.fam ? enfants(famille(f.fam)) : [];
    const locs = [...new Set(S.regObjets.map(o => o.localisation).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
    const props = [...new Set(S.regObjets.map(o => o.proprietaire_id).filter(Boolean))].map(id => parId(S.personnes, id)).filter(Boolean).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const opt = (val, lib, cur) => `<option value="${esc(val)}" ${val === (cur || '') ? 'selected' : ''}>${esc(lib)}</option>`;
    z.innerHTML = `<div class="outils">
        <input type="search" id="regQ" placeholder="Numéro, n° de série, libellé, marque, code de division…" value="${esc(f.q || '')}" aria-label="Chercher dans le registre">
        <select id="regFam" aria-label="Famille">${opt('', 'Toutes les familles', f.fam)}${racines.map(x => opt(x.id, x.nom + (x.archivee ? ' (archivée)' : ''), f.fam)).join('')}</select>
        ${sousFam.length ? `<select id="regSfam" aria-label="Sous-famille">${opt('', 'Toutes les sous-familles', f.sfam)}${opt('__sans', 'Sans sous-famille', f.sfam)}${sousFam.map(x => opt(x.id, x.nom, f.sfam)).join('')}</select>` : ''}
        <select id="regDiv" aria-label="Division">${opt('', 'Toutes les divisions', f.div)}${divisionsTriees().map(d => opt(d.id, libDivision(d), f.div)).join('')}</select>
        <select id="regLoc" aria-label="Localisation">${opt('', 'Toutes les localisations', f.loc)}${locs.map(l => opt(l, l, f.loc)).join('')}</select>
        ${proprioActif() ? `<select id="regProp" aria-label="Propriétaire">${opt('', 'Tous les propriétaires', f.prop)}${opt('__aucun', 'Sans propriétaire', f.prop)}${props.map(p => opt(p.id, libProprio(p), f.prop)).join('')}</select>` : ''}
        <select id="regEtat" aria-label="État">${opt('', 'Actifs (sans les archivés)', f.etat)}${opt('tous', 'Tous les états', f.etat)}${ETATS.map(([k, l]) => opt(k, l, f.etat)).join('')}</select>
        ${T.filtreTag(f, opt)}
        <select id="regTri" aria-label="Trier par">${[['numero', 'Tri : numéro'], ['libelle', 'Tri : libellé'], ['echeance', 'Tri : échéance']].map(([k, l]) => opt(k, l, f.tri || 'numero')).join('')}</select>
      </div>
      <section class="bloc"><header><h2>Objets <span class="nb" id="regNb"></span></h2></header>
        <table class="tableau tableau-registre">${entetesTableau()}<tbody id="regCorps"></tbody></table></section>`;
    const dessiner = () => {
      const l = trier(filtrer(S.filtres), S.filtres.tri);
      z.querySelector('#regNb').textContent = l.length;
      z.querySelector('#regCorps').innerHTML = l.map(ligneObjet).join('') ||
        `<tr><td colspan="${(proprioActif() ? 9 : 8) + (T.actif() ? 1 : 0)}" class="aide">${S.regObjets.length ? 'Aucun objet ne correspond à la recherche ou aux filtres.' : 'Aucun objet au registre pour l’instant.'}</td></tr>`;
      brancherLignes(z);
    };
    // La recherche redessine seulement le tableau (le champ garde le focus).
    z.querySelector('#regQ').oninput = e => { S.filtres.q = e.target.value; dessiner(); };
    [['regFam', 'fam'], ['regSfam', 'sfam'], ['regDiv', 'div'], ['regLoc', 'loc'], ['regProp', 'prop'], ['regEtat', 'etat'], ['regTag', 'tag'], ['regTri', 'tri']].forEach(([id, k]) => {
      const el = z.querySelector('#' + id); if (!el) return;
      el.onchange = () => { S.filtres[k] = el.value; if (k === 'fam') S.filtres.sfam = ''; rendre(); };
    });
    dessiner();
  }

  function vueEcheances(z, alertes) {
    const l = alertes.slice().sort((a, b) => a.date_echeance.localeCompare(b.date_echeance));
    z.innerHTML = `<p class="aide">Toutes familles confondues : échéances dépassées (« Expirée ») et échéances dans ${RENOUVELER_AVANT_JOURS} jours ou moins, ou dans le tiers de la fréquence de vérification de la famille si c’est plus court (« Bientôt »), triées par date. Les objets archivés n’y figurent pas.</p>
      <section class="bloc"><header><h2>Échéances <span class="nb">${l.length}</span></h2></header>
      ${l.length ? `<table class="tableau tableau-registre">${entetesTableau()}<tbody>${l.map(ligneObjet).join('')}</tbody></table>` : '<div class="vide">Aucune échéance dépassée ni proche.</div>'}</section>`;
    brancherLignes(z);
  }

  /* =====================================================================
     FICHE D’UN OBJET (création, consultation, édition, liens)
     ===================================================================== */
  function optsFamilles(val) {
    let html = '<option value="">— Choisir la famille</option>';
    (S.regFamilles || []).filter(f => !f.parent_id && !f.archivee).sort(parNom).forEach(f => {
      const sf = enfants(f).filter(x => !x.archivee);
      html += `<option value="${f.id}" ${f.id === val ? 'selected' : ''}>${esc(f.nom)} (${esc(f.prefixe)})${sf.length ? ' — sans sous-famille' : ''}</option>`;
      html += sf.map(x => `<option value="${x.id}" ${x.id === val ? 'selected' : ''}>&nbsp;&nbsp;↳ ${esc(f.nom)} › ${esc(x.nom)} (${esc(x.prefixe)})</option>`).join('');
    });
    return html;
  }
  function champSpecifique(ch, v) {
    const nom = `sp__${ch.cle}`, req = ch.obligatoire ? 'required' : '', l = `<span>${esc(ch.libelle)}${ch.obligatoire ? ' *' : ''}</span>`;
    switch (ch.type) {
      case 'date': return `<label class="champ">${l}<input type="date" name="${nom}" value="${esc(v || '')}" ${req}></label>`;
      case 'nombre': return `<label class="champ">${l}<input type="number" step="any" name="${nom}" value="${esc(v ?? '')}" ${req}></label>`;
      case 'liste': return `<label class="champ">${l}<select name="${nom}" ${req}><option value="">—</option>${(ch.options || []).concat(v && !(ch.options || []).includes(v) ? [v] : [])
        .map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
      case 'lien': return `<label class="champ large">${l}<span class="reg-lien-champ"><input type="url" name="${nom}" value="${esc(v || '')}" placeholder="https://…" ${req}>${v && /^https?:\/\//i.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener" class="btn discret">Ouvrir ↗</a>` : ''}</span></label>`; // http(s) seulement : jamais de lien javascript:
      default: return `<label class="champ">${l}<input name="${nom}" value="${esc(v ?? '')}" ${req}></label>`;
    }
  }
  const htmlChampsSpecifiques = (fa, donnees) => {
    const ch = champsDe(fa);
    if (!fa) return '<p class="aide champ large">Choisis la famille pour afficher ses champs.</p>';
    return ch.length ? ch.map(x => champSpecifique(x, donnees?.[x.cle])).join('') : '<p class="aide champ large">Cette famille n’a pas de champs spécifiques (Réglages › Registre).</p>';
  };

  // options.tag : ouvre la fiche directement sur la section « Tag NFC » (lien #tag=NUMÉRO du QR code).
  function ouvrirObjet(o = {}, options = {}) {
    if (!actif()) return toast('Le registre demande sa migration Supabase.');
    o = o || {};
    const nouveau = !o.id;
    let fa = famille(o.famille_id);
    const locs = [...new Set(S.regObjets.map(x => x.localisation).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
    const gens = S.personnes.filter(p => (p.nature || 'Personne') === 'Personne' || p.id === o.personne_id).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const d = dialogue(`<form class="fiche-registre">
      <div class="tete-d"><h2>${nouveau ? 'Nouvel objet au registre' : `<span class="reg-num">${esc(o.numero_enregistrement)}</span> · ${esc(o.libelle)}`}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        ${!nouveau && MIROIRS[o.source_table] ? `<div class="champ large reg-miroir" role="note"><span>↻ Fiche miroir du module ${esc(MIROIRS[o.source_table].module)}</span>
          <p>Le libellé, le champ « ${esc(libRef(fa))} »${MIROIRS[o.source_table].echeance ? ', l’échéance' : ''} et les champs de la famille viennent de la fiche ${esc(MIROIRS[o.source_table].quoi)} : modifie-les là-bas, ils se recopient ici. État, propriétaire, localisation, vérifications, tag et liens se gèrent ici.</p>
          ${c.ouvrirSource ? '<button type="button" class="btn" data-ouvrir-source>Ouvrir la fiche ' + esc(MIROIRS[o.source_table].quoi) + ' ↗</button>' : ''}</div>` : ''}
        ${nouveau ? `
          <label class="champ"><span>Famille / sous-famille *</span><select name="famille_id" required autofocus>${optsFamilles(o.famille_id)}</select></label>
          <label class="champ"><span>Division *</span><select name="division_id" required><option value="">— Choisir la division</option>${divisionsTriees({ archivees: false }).map(x => `<option value="${x.id}" ${x.id === o.division_id ? 'selected' : ''}>${esc(libDivision(x))}</option>`).join('')}</select></label>`
        : `<div class="champ"><span>Famille</span><b>${esc(nomFamille(fa))}</b></div>
           <div class="champ"><span>Division</span><b>${esc(libDivision(division(o.division_id)))}</b></div>`}
        <label class="champ large"><span>N° d’enregistrement ORBITE${nouveau ? ' <i data-num-etat>(se remplit avec la famille et la division)</i>' : ''}</span><input class="reg-num reg-num-lecture" data-num-prevu readonly tabindex="-1" value="${esc(o.numero_enregistrement || numeroPrevu(o.famille_id, o.division_id))}" placeholder="PRÉFIXE-DIVISION-NNN" aria-readonly="true">
          <small class="aide">${nouveau ? 'Lecture seule. Numéro prévu, confirmé par la base à l’enregistrement, puis figé.' : 'Figé : ne change ni au renommage, ni au déplacement, ni à l’archivage. Famille et division ne changent plus.'}</small></label>
        <label class="champ large"><span>Libellé *</span><input name="libelle" required value="${esc(o.libelle || '')}" class="titre-saisie" ${nouveau ? '' : 'autofocus'}></label>
        <label class="champ"><span data-lib="ref">${esc(libRef(fa))}</span><input name="reference_externe" value="${esc(o.reference_externe || '')}" class="reg-num" placeholder="Le numéro que l’objet porte déjà"></label>
        <label class="champ"><span>Localisation</span><input name="localisation" list="regLocs" value="${esc(o.localisation || '')}"><datalist id="regLocs">${locs.map(l => `<option value="${esc(l)}">`).join('')}</datalist></label>
        ${proprioActif() ? `
        <label class="champ"><span>Propriétaire</span><span class="reg-lien-champ"><select name="proprietaire_id">${optsProprietaires(o.proprietaire_id)}</select>${o.proprietaire_id ? '<button type="button" class="btn discret" data-ouvrir-proprio>Fiche ↗</button>' : ''}</span></label>
        <label class="champ"><span>Propriétaire depuis</span><input type="date" name="proprietaire_depuis" value="${esc(o.proprietaire_depuis || '')}" ${o.proprietaire_id ? '' : 'disabled'}>
          <small class="aide">Changer de propriétaire met la date d’aujourd’hui (modifiable) et garde l’ancien dans l’historique.</small></label>
        ${historiqueProprio(o).length ? `<div class="champ large"><span>Propriétaires précédents</span><ul class="reg-histo">${historiqueProprio(o).map(h => `<li>${esc(nomHisto(h))} <span class="aide">${esc(periode(h))}</span></li>`).join('')}</ul></div>` : ''}` : ''}
        <label class="champ"><span>État</span><select name="etat">${ETATS.map(([k, l]) => `<option value="${k}" ${k === (o.etat || 'en_service') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="champ"><span>Date d’enregistrement</span><input type="date" name="date_enregistrement" value="${esc(o.date_enregistrement || '')}" ${nouveau ? 'placeholder="Aujourd’hui"' : ''}></label>
        <label class="champ"><span data-lib="verif">${esc(libVerif(fa))}</span><input type="date" name="date_derniere_verification" value="${esc(o.date_derniere_verification || '')}"></label>
        <label class="champ"><span data-lib="ech">${esc(libEch(fa))}</span><input type="date" name="date_echeance" value="${esc(o.date_echeance || '')}"><small class="reg-statut-ech">${pastilleEch(o)}</small></label>
        <label class="champ large"><span>Personne liée (répertoire)</span><span class="reg-lien-champ"><select name="personne_id"><option value="">—</option>${gens.map(p => `<option value="${p.id}" ${p.id === o.personne_id ? 'selected' : ''}>${esc(p.nom)}</option>`).join('')}</select>${o.personne_id ? '<button type="button" class="btn discret" data-ouvrir-pers>Fiche ↗</button>' : ''}</span></label>
        <p class="section-fiche">Champs de la famille</p>
        <div class="reg-champs-famille">${htmlChampsSpecifiques(fa, o.donnees_specifiques)}</div>
        <label class="champ large"><span>Notes</span><textarea name="notes" rows="4">${esc(o.notes || '')}</textarea></label>
        ${nouveau ? '' : T.sectionVerifs(o) + T.sectionTag(o)}
        ${nouveau ? '<p class="aide champ large">Les liens vers d’autres objets s’ajoutent ensuite, en rouvrant la fiche depuis la liste.</p>' : `<p class="section-fiche">Lié à</p><div class="champ large reg-liens"></div>`}
      </div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn gauche" data-reg-txt>⬇ Fiche .txt</button><button type="button" class="btn" data-reg-etiq title="PNG transparent de 1 po (313 ppp) : deux étiquettes de 0,5 po (QR, numéro, sceau) à couper au milieu">⬇ Étiquette PNG</button>' + boutonPdf('registre_objets', o.id)}
        <button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async fd => {
      const fam = nouveau ? famille(fd.get('famille_id')) : fa;
      if (!fam) { toast('Choisis la famille.'); return false; }
      const donnees = { ...(o.donnees_specifiques || {}) }; // une valeur d’un champ retiré de la famille est conservée
      for (const ch of champsDe(fam)) {
        const brut = (fd.get('sp__' + ch.cle) ?? '').toString().trim();
        if (brut === '') delete donnees[ch.cle];
        else donnees[ch.cle] = ch.type === 'nombre' ? +brut : brut;
      }
      const val = k => { const x = (fd.get(k) ?? '').toString().trim(); return x === '' ? null : x; };
      const ligne = {
        libelle: val('libelle'), reference_externe: val('reference_externe'), localisation: val('localisation'), etat: val('etat') || 'en_service',
        date_derniere_verification: val('date_derniere_verification'), date_echeance: val('date_echeance'), personne_id: val('personne_id'),
        notes: val('notes'), donnees_specifiques: donnees,
      };
      if (proprioActif()) {
        const rp = await resoudreProprio(val('proprietaire_id'));
        if (rp.erreur) { toast(rp.erreur); return false; }
        ligne.proprietaire_id = rp.id; ligne.proprietaire_depuis = ligne.proprietaire_id ? val('proprietaire_depuis') : null;
      }
      if (val('date_enregistrement')) ligne.date_enregistrement = val('date_enregistrement');
      else if (!nouveau) ligne.date_enregistrement = o.date_enregistrement;
      let r;
      if (nouveau) {
        ligne.famille_id = fam.id; ligne.division_id = val('division_id');
        if (!ligne.division_id) { toast('Choisis la division.'); return false; }
        r = await sb.from('registre_objets').insert(ligne).select('id, numero_enregistrement').single();
      } else r = await sb.from('registre_objets').update(ligne).eq('id', o.id).select('id, numero_enregistrement').single();
      if (r.error) { toast('Échec : ' + r.error.message); return false; }
      toast(nouveau ? `Enregistré : ${r.data.numero_enregistrement}` : 'Enregistré');
      // La fenêtre se ferme; le numéro attribué s’affiche dans le message et dans la liste.
      rafraichir();
    });
    d.classList.add('dialogue-registre');
    const f = d.querySelector('form');
    let modifie = false;
    // Modifications de la fiche elle-même (la zone des liens enregistre de son côté et ne compte pas).
    const noter = e => { if (!e.target.closest('.reg-liens, .reg-tag, .reg-verifs')) modifie = true; };
    f.addEventListener('input', noter); f.addEventListener('change', noter);

    // Création : la famille choisie redessine ses champs et les libellés du socle.
    const selFam = f.elements.famille_id;
    if (selFam) selFam.onchange = () => {
      fa = famille(selFam.value);
      f.querySelector('[data-lib="ref"]').textContent = libRef(fa);
      f.querySelector('[data-lib="verif"]').textContent = libVerif(fa);
      f.querySelector('[data-lib="ech"]').textContent = libEch(fa);
      f.querySelector('.reg-champs-famille').innerHTML = htmlChampsSpecifiques(fa, {});
      majNumero();
    };
    // Numéro prévu en direct (création seulement).
    function majNumero() {
      if (!nouveau) return;
      const num = numeroPrevu(f.elements.famille_id.value, f.elements.division_id.value), complet = num && !num.includes(VIDE);
      f.querySelector('[data-num-prevu]').value = num;
      f.querySelector('[data-num-etat]').textContent = complet ? '(prévu)' : '(se remplit avec la famille et la division)';
    }
    if (nouveau) { f.elements.division_id.addEventListener('change', majNumero); majNumero(); }
    // Statut d’échéance en direct.
    f.elements.date_echeance.addEventListener('change', e => { f.querySelector('.reg-statut-ech').innerHTML = pastilleEch({ ...o, etat: f.elements.etat.value, date_echeance: e.target.value }); });
    // Propriétaire : un nouveau propriétaire part d’aujourd’hui (modifiable); revenir à l’ancien remet sa date.
    const selProp = f.elements.proprietaire_id;
    if (selProp) selProp.onchange = () => {
      const dep = f.elements.proprietaire_depuis;
      dep.disabled = !selProp.value;
      dep.value = !selProp.value ? '' : selProp.value === (o.proprietaire_id || '') ? (o.proprietaire_depuis || '') : aujourdhuiISO();
    };
    const bpr = d.querySelector('[data-ouvrir-proprio]'); if (bpr) bpr.onclick = () => { const p = parId(S.personnes, o.proprietaire_id); if (p) { d.close(); ouvrirPersonne(p); } };
    // Lot 26 : sur une fiche miroir, les champs recopiés depuis le module sont en lecture seule (toujours envoyés tels quels).
    const mir = !nouveau && MIROIRS[o.source_table];
    if (mir) {
      const bloquer = el => { if (!el) return; el.readOnly = true; el.placeholder = ''; el.classList.add('reg-miroir-champ'); el.title = 'Se modifie dans la fiche ' + mir.quoi; };
      ['libelle', 'reference_externe', ...(mir.echeance ? ['date_echeance'] : [])].forEach(n => bloquer(d.querySelector(`[name="${n}"]`)));
      mir.cles.forEach(k => { const el = d.querySelector(`[name="sp__${k}"]`); if (!el) return; if (el.tagName === 'SELECT') { el.closest('label').inert = true; el.classList.add('reg-miroir-champ'); } else bloquer(el); });
      const bs = d.querySelector('[data-ouvrir-source]'); if (bs) bs.onclick = () => { d.close(); c.ouvrirSource(o.source_table, o.source_id); };
    }
    const bp = d.querySelector('[data-ouvrir-pers]'); if (bp) bp.onclick = () => { const p = parId(S.personnes, o.personne_id); if (p) { d.close(); ouvrirPersonne(p); } };
    if (!nouveau) {
      d.querySelector('[data-reg-txt]').onclick = () => telechargerTxt(`registre-${o.numero_enregistrement}.txt`, texteObjet(o));
      d.querySelector('[data-reg-etiq]').onclick = async e => {
        const b = e.currentTarget; b.disabled = true;
        try {
          const centre = (S.personnes || []).find(p => p.est_titulaire);
          telechargerBlob(await etiquettePNG({ numero: o.numero_enregistrement, numeroCentre: centre?.numero_personnel || '', sceau: 'reduit' }), `${o.numero_enregistrement}.png`);
          toast('Étiquette téléchargée');
        } catch (err) { toast('Étiquette impossible : ' + (err.message || err)); }
        finally { b.disabled = false; }
      };
      brancherLiens(d, o, () => modifie);
      // Lot 21 : la base change l’objet (tag écrit, vérification) sans passer par « Enregistrer » : la liste est redessinée
      // à la fermeture, et le formulaire reçoit les nouvelles valeurs pour qu’un « Enregistrer » ne les écrase pas.
      let change = false;
      const signaler = () => { change = true; };
      d.addEventListener('close', () => { if (change) rendre(); });
      const majFormulaire = n => {
        f.elements.date_derniere_verification.value = n.date_derniere_verification || '';
        f.elements.date_echeance.value = n.date_echeance || '';
        f.elements.etat.value = n.etat;
        f.querySelector('.reg-statut-ech').innerHTML = pastilleEch(n);
      };
      T.brancherVerifs(d, o, { majFormulaire, signaler, ouvrirAction: c.ouvrirAction });
      T.brancherTag(d, o, signaler);
      if (options.tag) setTimeout(() => {
        const z = d.querySelector('.reg-tag'); if (!z) return;
        z.scrollIntoView({ block: 'center' }); z.classList.add('reg-tag-cible');
        (z.querySelector('[data-tag-ecrire]') || z.querySelector('[data-tag-qr]'))?.focus();
      }, 80);
    }
    return d;
  }

  /* ---------- Liens entre objets ---------- */
  const inverse = t => TYPES_LIEN.find(x => x.k === t)?.inverse;
  // Liens d’un objet, dans les deux sens. « lecture » = comment le lien se lit depuis CETTE fiche.
  function liensDe(o) {
    const L = S.regLiens || [];
    return [
      ...L.filter(l => l.objet_source_id === o.id).map(l => ({ l, autre: objet(l.objet_cible_id), lecture: l.type_lien, sens: 'sortant' })),
      ...L.filter(l => l.objet_cible_id === o.id).map(l => ({ l, autre: objet(l.objet_source_id), lecture: inverse(l.type_lien) || `« ${l.type_lien} » (lien reçu)`, sens: 'entrant' })),
    ].filter(x => x.autre).sort((a, b) => a.lecture.localeCompare(b.lecture, 'fr') || a.autre.numero_enregistrement.localeCompare(b.autre.numero_enregistrement, 'fr', { numeric: true }));
  }
  const phraseLien = x => `${x.lecture} → ${x.autre.numero_enregistrement} · ${nomFamille(famille(x.autre.famille_id))} · ${x.autre.libelle}${x.autre.etat === 'archive' ? ' (archivé)' : ''}`;

  function brancherLiens(d, o, estModifie) {
    const zone = d.querySelector('.reg-liens');
    let choisi = null;
    // Entrée dans un champ des liens ne doit pas enregistrer toute la fiche.
    zone.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); });
    const dessiner = () => {
      const l = liensDe(o);
      zone.innerHTML = `<ul class="reg-liste-liens">${l.map(x => `<li class="${x.autre.etat === 'archive' ? 'reg-archive' : ''}">
          <button type="button" class="reg-aller" data-aller-objet="${x.autre.id}" title="Ouvrir la fiche ${esc(x.autre.numero_enregistrement)}">
            <span class="pastille">${esc(x.lecture)}</span> <b class="reg-num">${esc(x.autre.numero_enregistrement)}</b> <span class="aide">${esc(nomFamille(famille(x.autre.famille_id)))}</span> ${esc(x.autre.libelle)}${x.autre.etat === 'archive' ? ' <span class="aide">(archivé)</span>' : ''}</button>
          ${x.l.notes ? `<span class="aide">${esc(x.l.notes)}</span>` : ''}
          <button type="button" class="btn discret" data-suppr-lien="${x.l.id}" aria-label="Supprimer ce lien (les deux fiches restent)" title="Supprimer ce lien (les deux fiches restent)">✕</button></li>`).join('')
        || '<li class="aide">Aucun lien.</li>'}</ul>
        <div class="reg-ajout-lien">
          <input type="search" data-lien-q placeholder="Lier à : numéro, référence externe ou libellé" aria-label="Chercher l’objet à lier" autocomplete="off">
          <div class="reg-resultats" data-lien-res></div>
          <div class="reg-lien-options">
            <select data-lien-sens aria-label="Sens du lien"><option value="sortant">Cet objet → l’autre</option><option value="entrant">L’autre → cet objet</option></select>
            <select data-lien-type aria-label="Type de lien">${TYPES_LIEN.map(t => `<option>${esc(t.k)}</option>`).join('')}<option value="__libre">Autre type (texte libre)…</option></select>
            <input data-lien-libre placeholder="Type de lien" maxlength="60" hidden aria-label="Type de lien libre">
            <input data-lien-notes placeholder="Note (facultatif)" maxlength="200" aria-label="Note du lien">
            <button type="button" class="btn" data-lien-ok disabled>Lier</button>
          </div>
          <p class="aide" data-lien-apercu></p>
        </div>`;
      const q = zone.querySelector('[data-lien-q]'), res = zone.querySelector('[data-lien-res]'), type = zone.querySelector('[data-lien-type]'),
        libre = zone.querySelector('[data-lien-libre]'), sens = zone.querySelector('[data-lien-sens]'), ok = zone.querySelector('[data-lien-ok]'), apercu = zone.querySelector('[data-lien-apercu]');
      const typeChoisi = () => type.value === '__libre' ? libre.value.trim() : type.value;
      const majApercu = () => {
        ok.disabled = !choisi || !typeChoisi();
        apercu.textContent = choisi && typeChoisi() ? (sens.value === 'sortant'
          ? `${o.numero_enregistrement} ${typeChoisi()} ${choisi.numero_enregistrement}`
          : `${choisi.numero_enregistrement} ${typeChoisi()} ${o.numero_enregistrement}`) : '';
      };
      q.oninput = () => {
        choisi = null; majApercu();
        const mots = norm(q.value).split(/\s+/).filter(Boolean);
        if (!mots.length) { res.innerHTML = ''; return; }
        const trouves = S.regObjets.filter(x => x.id !== o.id && mots.every(m => texteRecherche(x).includes(m))).slice(0, 8);
        res.innerHTML = trouves.map(x => `<button type="button" data-choix="${x.id}"><b class="reg-num">${esc(x.numero_enregistrement)}</b> ${esc(x.libelle)} <span class="aide">${esc([nomFamille(famille(x.famille_id)), x.reference_externe].filter(Boolean).join(' · '))}</span></button>`).join('')
          || '<span class="aide">Aucun objet trouvé.</span>';
        res.querySelectorAll('[data-choix]').forEach(b => b.onclick = () => {
          choisi = objet(b.dataset.choix); q.value = `${choisi.numero_enregistrement} · ${choisi.libelle}`; res.innerHTML = ''; majApercu(); type.focus();
        });
      };
      q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); res.querySelector('[data-choix]')?.click(); } };
      type.onchange = () => { libre.hidden = type.value !== '__libre'; if (!libre.hidden) libre.focus(); majApercu(); };
      libre.oninput = majApercu; sens.onchange = majApercu;
      ok.onclick = async () => {
        const t = typeChoisi(); if (!choisi || !t) return;
        const [src, cib] = sens.value === 'sortant' ? [o.id, choisi.id] : [choisi.id, o.id];
        ok.disabled = true;
        const { error } = await sb.from('liens_objets').insert({ objet_source_id: src, objet_cible_id: cib, type_lien: t, notes: zone.querySelector('[data-lien-notes]').value.trim() || null });
        if (error) { ok.disabled = false; return toast(error.code === '23505' ? 'Ce lien existe déjà.' : 'Échec : ' + error.message); }
        choisi = null; await rechargerLiens(); dessiner(); toast('Lien ajouté');
      };
      zone.querySelectorAll('[data-suppr-lien]').forEach(b => b.onclick = async () => {
        if (b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Supprimer le lien?'; return; }
        const { error } = await sb.from('liens_objets').delete().eq('id', b.dataset.supprLien);
        if (error) return toast('Échec : ' + error.message);
        await rechargerLiens(); dessiner(); toast('Lien supprimé (les deux fiches restent)');
      });
      zone.querySelectorAll('[data-aller-objet]').forEach(b => b.onclick = () => {
        if (estModifie() && b.dataset.ok !== '1') { b.dataset.ok = '1'; toast('Modifications non enregistrées : clique encore pour ouvrir l’autre fiche sans enregistrer.'); return; }
        const autre = objet(b.dataset.allerObjet); d.close(); if (autre) ouvrirObjet(autre);
      });
    };
    dessiner();
  }
  async function rechargerLiens() {
    const { data, error } = await tout(() => sb.from('liens_objets').select('*').order('cree_le'));
    if (!error) S.regLiens = data;
  }

  /* ---------- Export .txt et impression ---------- */
  function contenuObjet(o) {
    const fa = famille(o.famille_id), e = echeance(o);
    const pers = o.personne_id ? parId(S.personnes, o.personne_id)?.nom : null;
    const socle = [
      ['N° d’enregistrement', o.numero_enregistrement], ['Famille', nomFamille(fa)], ['Division', libDivision(division(o.division_id))],
      ['Libellé', o.libelle], [libRef(fa), o.reference_externe], ['Localisation', o.localisation],
      ...(proprioActif() ? [['Propriétaire', proprio(o) ? `${libProprio(proprio(o))}${o.proprietaire_depuis ? `, depuis le ${dateLongue(o.proprietaire_depuis)}` : ''}` : '']] : []),
      ['État', libEtat(o.etat)],
      ['Date d’enregistrement', o.date_enregistrement && dateLongue(o.date_enregistrement)],
      [libVerif(fa), o.date_derniere_verification && dateLongue(o.date_derniere_verification)],
      [libEch(fa), o.date_echeance && `${dateLongue(o.date_echeance)}${o.etat === 'archive' ? '' : e.statut === 'expiree' ? ' — EXPIRÉE' : e.statut === 'bientot' ? ` — bientôt (dans ${e.jours} j)` : ''}`],
      ['Personne liée', pers],
      ...T.ligneTagTexte(o),
    ];
    const specifiques = champsDe(fa).map(ch => [ch.libelle, valeurTexte(ch, o.donnees_specifiques?.[ch.cle])]);
    const historique = proprioActif() ? historiqueProprio(o).map(h => `${nomHisto(h)} : ${periode(h)}`) : [];
    return { socle, specifiques, liens: liensDe(o), historique, verifs: T.verifsTexte(o) };
  }
  function texteObjet(o) {
    const x = contenuObjet(o), ligne = ([k, v]) => `${k} : ${v || '—'}`;
    const L = ['REGISTRE — FICHE D’OBJET', '========================', '', ...x.socle.map(ligne), '', 'CHAMPS DE LA FAMILLE', '--------------------',
      ...(x.specifiques.length ? x.specifiques.map(ligne) : ['(aucun)']), '', 'LIENS', '-----',
      ...(x.liens.length ? x.liens.map(l => `- ${phraseLien(l)}${l.l.notes ? ` (${l.l.notes})` : ''}`) : ['(aucun)'])];
    if (x.historique.length) L.push('', 'PROPRIÉTAIRES PRÉCÉDENTS', '------------------------', ...x.historique.map(h => `- ${h}`));
    if (x.verifs.length) L.push('', 'VÉRIFICATIONS (plus récente en premier)', '---------------------------------------', ...x.verifs.map(v => `- ${v}`));
    if (o.notes) L.push('', 'NOTES', '-----', o.notes);
    L.push('', `Exporté d’ORBITE le ${dateLongue(aujourdhuiISO())}`);
    return L.join('\n') + '\n';
  }
  // Lot 39 : l’impression de la fiche est remplacée par le PDF (bouton « PDF ▾ », pdf-fiches.js › ficheObjet).

  /* =====================================================================
     RÉGLAGES › REGISTRE : familles, sous-familles, divisions
     ===================================================================== */
  function blocReglages() {
    if (!actif()) return `<section class="bloc" id="blocRegistre"><header><h2>🏷 Registre</h2></header><div class="vide">${MSG_MIGRATION}</div></section>`;
    const fams = famillesOrdonnees();
    return `<section class="bloc" id="blocRegistre"><header><h2>🏷 Registre — familles</h2><button class="btn" id="regAjFam">Ajouter</button></header>
        <p class="aide" style="padding:8px 14px 0">Une famille (ou sous-famille) = un préfixe unique et un compteur par division. Exemple de numéro : PRÉFIXE-DIVISION-NNN.</p>
        ${fams.length ? `<ul class="lignes">${fams.map(f => `<li class="ligne ${f.parent_id ? 'reg-sous-famille' : ''} ${f.archivee ? 'reg-archive' : ''}" data-reg-fam="${f.id}" role="button" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto">
            <div><div class="titre">${f.parent_id ? '↳ ' : ''}<span class="reg-num">${esc(f.prefixe)}</span> · ${esc(f.nom)}${f.archivee ? ' <span class="aide">(archivée)</span>' : ''}</div>
            <div class="meta"><span>${champsDe(f).length} champ${champsDe(f).length > 1 ? 's' : ''}</span>${f.parent_id ? `<span>Sous-famille de ${esc(parent(f)?.nom || '?')}</span>` : ''}</div></div>
            <div class="droite">${nbObjets(f.id)} objet${nbObjets(f.id) > 1 ? 's' : ''}</div></li>`).join('')}</ul>` : '<div class="vide">Aucune famille. Ajoute la première.</div>'}
      </section>
      <section class="bloc"><header><h2>🏷 Registre — divisions</h2><button class="btn" id="regAjDiv">Ajouter</button></header>
        ${divisionsTriees().length ? `<ul class="lignes">${divisionsTriees().map(x => `<li class="ligne ${x.archivee ? 'reg-archive' : ''}" data-reg-div="${x.id}" role="button" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto">
            <div><div class="titre"><span class="reg-num">${esc(x.code)}</span> · ${esc(x.nom)}${x.archivee ? ' <span class="aide">(archivée)</span>' : ''}</div></div>
            <div class="droite">${nbObjetsDivision(x.id)} objet${nbObjetsDivision(x.id) > 1 ? 's' : ''}</div></li>`).join('')}</ul>` : '<div class="vide">Aucune division. Ajoute la première (code de 3 chiffres + nom).</div>'}
      </section>`;
  }
  function complementReglages(v) {
    const cols = v.querySelectorAll('.grille > .colonne');
    const col = cols[0] || v;
    col.insertAdjacentHTML('beforeend', blocReglages());
    if (!actif()) return;
    v.querySelector('#regAjFam').onclick = () => ouvrirFamille({});
    v.querySelector('#regAjDiv').onclick = () => ouvrirDivision({});
    const ouvrir = (sel, fn) => v.querySelectorAll(sel).forEach(el => { el.onclick = () => fn(el); el.onkeydown = e => { if (e.key === 'Enter') fn(el); }; });
    ouvrir('[data-reg-fam]', el => ouvrirFamille(famille(el.dataset.regFam)));
    ouvrir('[data-reg-div]', el => ouvrirDivision(division(el.dataset.regDiv)));
  }

  // Erreurs de la base en mots simples.
  function messageErreur(e) {
    const m = e?.message || '';
    if (e?.code === '23505') {
      if (/prefixe/.test(m)) return 'Ce préfixe est déjà utilisé par une autre famille ou sous-famille.';
      if (/divisions_code/.test(m)) return 'Ce code de division existe déjà.';
      if (/nom/.test(m)) return 'Ce nom existe déjà.';
    }
    if (e?.code === '23514') {
      if (/prefixe_format/.test(m)) return 'Préfixe : une lettre, puis jusqu’à 9 lettres ou chiffres, sans espace ni tiret.';
      if (/code_format/.test(m)) return 'Code de division : exactement 3 chiffres (ex. 001).';
    }
    if (e?.code === '23503') return 'Impossible : des objets ou des sous-familles l’utilisent encore. Archive-la plutôt.';
    return 'Échec : ' + m;
  }

  /* ---------- Éditeur de famille / sous-famille ---------- */
  const cleDepuis = t => norm(t).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'champ';
  function ouvrirFamille(f = {}) {
    f = f || {};
    const nouveau = !f.id, n = f.id ? nbObjets(f.id) : 0, aEnfants = f.id ? enfants(f).length > 0 : false;
    const parents = (S.regFamilles || []).filter(x => !x.parent_id && x.id !== f.id).sort(parNom);
    const pa = parent(f);
    const rangee = (ch = {}) => `<li class="reg-champ" data-cle="${esc(ch.cle || '')}">
      <input data-ch-lib placeholder="Libellé du champ (ex. Marque)" value="${esc(ch.libelle || '')}" aria-label="Libellé du champ" maxlength="60">
      <select data-ch-type aria-label="Type">${TYPES_CHAMP.map(([k, l]) => `<option value="${k}" ${k === (ch.type || 'texte') ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <input data-ch-opts placeholder="Choix séparés par des virgules" value="${esc((ch.options || []).join(', '))}" aria-label="Choix de la liste" ${ch.type === 'liste' ? '' : 'hidden'}>
      <label class="case-mini"><input type="checkbox" data-ch-req ${ch.obligatoire ? 'checked' : ''}> obligatoire</label>
      <button type="button" class="btn discret" data-monter title="Monter" aria-label="Monter">↑</button>
      <button type="button" class="btn discret" data-descendre title="Descendre" aria-label="Descendre">↓</button>
      <button type="button" class="btn discret" data-retirer title="Retirer" aria-label="Retirer">✕</button></li>`;
    const d = dialogue(`<form>
      <div class="tete-d"><h2>${nouveau ? 'Nouvelle famille du registre' : `${esc(f.prefixe)} · ${esc(f.nom)}`}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ"><span>Nom *</span><input name="nom" required maxlength="60" value="${esc(f.nom || '')}" autofocus></label>
        <label class="champ"><span>Préfixe *</span><input name="prefixe" required maxlength="10" pattern="[A-Za-z][A-Za-z0-9]{0,9}" class="reg-num" value="${esc(f.prefixe || '')}" ${n ? 'readonly aria-readonly="true"' : ''} style="text-transform:uppercase">
          <small class="aide">${n ? `Non modifiable : ${n} objet${n > 1 ? 's portent' : ' porte'} déjà ce préfixe dans ${n > 1 ? 'leur' : 'son'} numéro.` : 'Unique (familles et sous-familles confondues), en majuscules. Modifiable tant qu’aucun objet n’existe.'}</small></label>
        <label class="champ large"><span>Sous-famille de</span><select name="parent_id" ${aEnfants || n ? 'disabled' : ''}><option value="">— Aucune (famille principale)</option>${parents.map(x => `<option value="${x.id}" ${x.id === f.parent_id ? 'selected' : ''}>${esc(x.nom)} (${esc(x.prefixe)})</option>`).join('')}</select>
          <small class="aide">${aEnfants ? 'Cette famille a des sous-familles : elle reste une famille principale.' : n ? 'Fixé : des objets existent déjà.' : 'Une sous-famille a son propre préfixe et son propre compteur, et hérite des champs de sa famille.'}</small></label>
        <label class="champ large"><span>Description</span><textarea name="description" rows="2" placeholder="Ce que la famille couvre; sens des états si utile">${esc(f.description || '')}</textarea></label>
        <p class="section-fiche">Libellés du socle commun pour cette famille</p>
        <label class="champ"><span>Référence externe</span><input name="libelle_reference" maxlength="40" value="${esc(f.libelle_reference || '')}" placeholder="${esc(pa?.libelle_reference || 'Référence externe')} (ex. N° de série)"></label>
        <label class="champ"><span>Dernière vérification</span><input name="libelle_verification" maxlength="40" value="${esc(f.libelle_verification || '')}" placeholder="${esc(pa?.libelle_verification || 'Dernière vérification')}"></label>
        <label class="champ"><span>Échéance</span><input name="libelle_echeance" maxlength="40" value="${esc(f.libelle_echeance || '')}" placeholder="${esc(pa?.libelle_echeance || 'Échéance')} (ex. Prochaine inspection)"></label>
        <p class="aide champ">Vide = libellé de la famille parente, sinon le libellé générique. L’échéance alimente les alertes « bientôt » (≤ ${RENOUVELER_AVANT_JOURS} j, ou le tiers de la fréquence de vérification si c’est moins) et « expirée ».</p>
        ${T.champFrequence(f, pa)}
        <fieldset class="champ large reg-champs"><legend>Champs spécifiques</legend>
          ${pa && (pa.champs_specifiques || []).length ? `<p class="aide">Hérités de ${esc(pa.nom)} : ${pa.champs_specifiques.map(ch => esc(ch.libelle)).join(', ')}.</p>` : ''}
          <ol>${(f.champs_specifiques || []).map(rangee).join('')}</ol>
          <button type="button" class="btn discret" data-ajouter-champ>＋ Ajouter un champ</button>
          <p class="aide">Retirer un champ ne supprime pas les valeurs déjà saisies (elles restent en base, simplement plus affichées).</p></fieldset>
        <label class="champ case large"><input type="checkbox" name="archivee" ${f.archivee ? 'checked' : ''}><span>Archivée : n’apparaît plus à la création; ses objets restent consultables.</span></label>
      </div>
      <div class="pied">${!nouveau && !n && !aEnfants ? '<button type="button" class="btn danger gauche" data-suppr>Supprimer (aucun objet)</button>' : ''}
        <button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async fd => {
      const prefixe = (fd.get('prefixe') || f.prefixe || '').toString().trim().toUpperCase();
      const parent_id = aEnfants || n ? f.parent_id || null : (fd.get('parent_id') || null);
      if ((S.regFamilles || []).some(x => x.id !== f.id && x.prefixe === prefixe)) { toast('Ce préfixe est déjà utilisé par une autre famille ou sous-famille.'); return false; }
      // Champs : clé stable (gardée à la modification), unique dans la famille et sa parente.
      const cles = new Set((parent_id ? famille(parent_id)?.champs_specifiques || [] : []).map(ch => ch.cle));
      const champs = [];
      for (const li of d.querySelectorAll('.reg-champ')) {
        const libelle = li.querySelector('[data-ch-lib]').value.trim(); if (!libelle) continue;
        const type = li.querySelector('[data-ch-type]').value;
        const options = type === 'liste' ? li.querySelector('[data-ch-opts]').value.split(',').map(s => s.trim()).filter(Boolean) : [];
        if (type === 'liste' && !options.length) { toast(`Le champ « ${libelle} » est une liste : donne au moins un choix.`); return false; }
        let cle = li.dataset.cle || cleDepuis(libelle), base = cle, i = 2;
        while (cles.has(cle)) cle = `${base}_${i++}`;
        cles.add(cle);
        champs.push({ cle, libelle, type, obligatoire: li.querySelector('[data-ch-req]').checked, ...(type === 'liste' ? { options } : {}) });
      }
      const t = k => (fd.get(k) || '').toString().trim() || null;
      const freq = T.lireFrequence(fd);
      if (freq.erreur) { toast(freq.erreur); return false; }
      const ligne = { ...freq, nom: t('nom'), prefixe, parent_id, description: t('description'), libelle_reference: t('libelle_reference'),
        libelle_verification: t('libelle_verification'), libelle_echeance: t('libelle_echeance'), champs_specifiques: champs, archivee: fd.get('archivee') === 'on' };
      const r = nouveau ? await sb.from('registre_familles').insert(ligne) : await sb.from('registre_familles').update(ligne).eq('id', f.id);
      if (r.error) { toast(messageErreur(r.error)); return false; }
      toast(nouveau ? `Famille ${prefixe} créée` : 'Enregistré'); rafraichir();
    });
    const ol = d.querySelector('.reg-champs ol');
    d.querySelector('[data-ajouter-champ]').onclick = () => { ol.insertAdjacentHTML('beforeend', rangee()); ol.lastElementChild.querySelector('[data-ch-lib]').focus(); };
    d.addEventListener('change', e => { if (e.target.matches('[data-ch-type]')) { const o = e.target.closest('li').querySelector('[data-ch-opts]'); o.hidden = e.target.value !== 'liste'; if (!o.hidden) o.focus(); } });
    d.addEventListener('click', e => {
      const b = e.target.closest('button'); const li = b?.closest('.reg-champ'); if (!li) return;
      if (b.hasAttribute('data-retirer')) li.remove();
      else if (b.hasAttribute('data-monter') && li.previousElementSibling) li.parentNode.insertBefore(li, li.previousElementSibling);
      else if (b.hasAttribute('data-descendre') && li.nextElementSibling) li.parentNode.insertBefore(li.nextElementSibling, li);
    });
    const pre = d.querySelector('[name=prefixe]'); pre.addEventListener('input', () => { const p = pre.selectionStart; pre.value = pre.value.toUpperCase(); pre.setSelectionRange(p, p); });
    brancherSuppression(d, 'registre_familles', f.id);
    return d;
  }

  /* ---------- Éditeur de division ---------- */
  function ouvrirDivision(x = {}) {
    x = x || {};
    const nouveau = !x.id, n = x.id ? nbObjetsDivision(x.id) : 0;
    const d = dialogue(`<form>
      <div class="tete-d"><h2>${nouveau ? 'Nouvelle division' : `${esc(x.code)} · ${esc(x.nom)}`}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ"><span>Code (3 chiffres) *</span><input name="code" required inputmode="numeric" pattern="[0-9]{3}" maxlength="3" class="reg-num" value="${esc(x.code || '')}" ${n ? 'readonly aria-readonly="true"' : ''} autofocus>
          <small class="aide">${n ? `Non modifiable : ${n} objet${n > 1 ? 's portent' : ' porte'} déjà ce code dans ${n > 1 ? 'leur' : 'son'} numéro.` : 'Segment du milieu des numéros (PRÉFIXE-DIVISION-NNN). Unique.'}</small></label>
        <label class="champ"><span>Nom *</span><input name="nom" required maxlength="60" value="${esc(x.nom || '')}"></label>
        <label class="champ case large"><input type="checkbox" name="archivee" ${x.archivee ? 'checked' : ''}><span>Archivée : n’apparaît plus à la création; ses objets restent consultables.</span></label>
      </div>
      <div class="pied">${!nouveau && !n ? '<button type="button" class="btn danger gauche" data-suppr>Supprimer (aucun objet)</button>' : ''}
        <button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async fd => {
      const code = (fd.get('code') || x.code || '').toString().trim();
      if (!/^[0-9]{3}$/.test(code)) { toast('Code de division : exactement 3 chiffres (ex. 001).'); return false; }
      if ((S.regDivisions || []).some(y => y.id !== x.id && y.code === code)) { toast('Ce code de division existe déjà.'); return false; }
      const ligne = { code, nom: (fd.get('nom') || '').toString().trim(), archivee: fd.get('archivee') === 'on' };
      const r = nouveau ? await sb.from('divisions').insert(ligne) : await sb.from('divisions').update(ligne).eq('id', x.id);
      if (r.error) { toast(messageErreur(r.error)); return false; }
      toast(nouveau ? `Division ${code} créée` : 'Enregistré'); rafraichir();
    });
    brancherSuppression(d, 'divisions', x.id);
    return d;
  }
  function brancherSuppression(d, table, id) {
    const s = d.querySelector('[data-suppr]'); if (!s) return;
    s.onclick = async () => {
      if (s.dataset.ok !== '1') { s.dataset.ok = '1'; s.textContent = 'Confirmer la suppression'; return; }
      const { error } = await sb.from(table).delete().eq('id', id);
      if (error) return toast(messageErreur(error));
      d.close(); toast('Supprimé'); rafraichir();
    };
  }

  /* ---------- Recherche globale (Ctrl K) ---------- */
  // Même forme que les sources de lot5.js : [groupe, éléments, champs cherchés, titre, détail, ouvrir, rang].
  function sources() {
    if (!actif()) return [];
    return [['Registre', S.regObjets, o => [texteRecherche(o)], o => `${o.numero_enregistrement} · ${o.libelle}`,
      o => [nomFamille(famille(o.famille_id)), o.reference_externe, o.localisation, proprio(o)?.nom, o.etat === 'archive' ? 'archivé' : ''].filter(Boolean).join(' · '),
      o => ouvrirObjet(o), o => o.etat === 'archive' ? 1 : 0]];
  }

  /* ---------- Liens directs #objet=NUMÉRO et #tag=NUMÉRO (lot 21) ---------- */
  // #objet= : bouton « Ouvrir dans ORBITE » de la page du tag. #tag= : QR code « Écrire depuis mon téléphone ».
  // Renvoie true si le lien a été pris en charge (l’adresse est alors nettoyée).
  function lienDirect(hash) {
    const m = /^(objet|tag)=(.+)$/.exec(hash || ''); if (!m) return false;
    let num = ''; try { num = decodeURIComponent(m[2]).trim().toUpperCase(); } catch { return false; }
    history.replaceState(null, '', location.pathname + '#registre');
    if (!actif()) { toast('Le registre demande sa migration Supabase.'); return true; }
    const o = S.regObjets.find(x => x.numero_enregistrement.toUpperCase() === num);
    S.vue = 'registre'; S.filtres = {}; rendre();
    if (!o) { toast(`Aucun objet ${num} au registre.`); return true; }
    ouvrirObjet(o, { tag: m[1] === 'tag' });
    return true;
  }

  // Lot 28 : tuile « Registre · échéances » du mode présentation. Objets non archivés dont l’échéance est dépassée ou proche,
  // les plus urgents d’abord. null si le registre n’est pas installé.
  function echeancesProches() {
    if (!actif()) return null;
    return (S.regObjets || []).map(o => ({ o, e: alerte(o) })).filter(x => x.e).sort((a, b) => a.e.jours - b.e.jours)
      .map(({ o, e }) => ({ objet: o, numero: o.numero_enregistrement, libelle: o.libelle, date: o.date_echeance, jours: e.jours, statut: e.statut, pastille: pastilleEch(o) }));
  }
  return { actif, vues: { registre: vueRegistre }, complementReglages, ouvrirObjet, sources, lienDirect, echeancesProches, contenuObjet, nomFamille: f => nomFamille(f), famille: id => famille(id) }; // lot 39 : contenuObjet pour le PDF
}
