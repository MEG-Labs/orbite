// ORBITE · Lot 38 : module SST (santé et sécurité du travail) (migration supabase/migrations/20261214_sst.sql).
//
//   Onglets : Tableau de bord · Rondes (Liste / Calendrier / Historique) · Demandes · Enquêtes · Cadenassage · Comité · Configuration.
//   Tournée d’inspection plein écran (téléphone ou tablette), section par section, enregistrée au fur et à mesure.
//
//   Numéros attribués par la base (AAAA = année) : RND passage de ronde · SD situation dangereuse · MC mesure corrective ·
//   EPI demande d’EPI · ENQ enquête · CAD cadenassage · CSS réunion du comité.
//
//   Liens avec le reste d’ORBITE (règles de la base) :
//     - chaque demande SD / MC / EPI crée une Action liée (échéance selon la priorité : 1 / 7 / 30 / 60 jours);
//       terminer l’Action complète la demande, et inversement;
//     - chaque ronde active a une Action « Ronde · … » à son échéance (Agenda, 7 prochains jours, rappels);
//       la cocher dans Actions = passage « sans détail »; l’annuler = sauter cette fois;
//     - les personnes (inspecteurs, membres du comité, personnes impliquées, intervenants) sont des fiches Parties prenantes.
//
//   Aucune donnée de site dans ce fichier : rondes, secteurs, fiches et membres vivent dans Supabase.
//   Sans la migration, actif() est faux : le module affiche la marche à suivre.

import { numero } from './tickets.js'; // lot 22 : numéro des actions liées (TCH-0412)

const FREQ = { hebdomadaire: { l: 'Hebdomadaire', j: 7 }, mensuelle: { l: 'Mensuelle', m: 1 }, trimestrielle: { l: 'Trimestrielle', m: 3 }, semestrielle: { l: 'Semestrielle', m: 6 }, annuelle: { l: 'Annuelle', m: 12 } };
const GRAV = { quasi: { l: 'Quasi-accident', c: 'info' }, materiel: { l: 'Dommages matériels', c: 'info' }, ps: { l: 'Premiers soins', c: 'att' }, sm: { l: 'Soins médicaux', c: 'att' },
  asa: { l: 'Accident sans arrêt', c: 'att' }, at: { l: 'Assignation temporaire', c: 'crit' }, aaa: { l: 'Accident avec arrêt', c: 'crit' } };
const ENQ_ST = { ouverte: { l: 'Ouverte', c: 'att' }, analyse: { l: 'Analyse en cours', c: 'info' }, mesures: { l: 'Mesures en cours', c: 'info' }, fermee: { l: 'Fermée', c: 'ok' } };
const DTYPE = { danger: { l: 'Situation dangereuse', p: 'SD', c: 'crit' }, mesure: { l: 'Mesure corrective', p: 'MC', c: 'info' }, epi: { l: 'Demande d’EPI', p: 'EPI', c: 'info' } };
const DST = { nouvelle: { l: 'Nouvelle', c: '' }, en_cours: { l: 'En cours', c: 'info' }, en_attente: { l: 'En attente', c: 'att' }, completee: { l: 'Complétée', c: 'ok' }, annulee: { l: 'Annulée', c: '' } };
const PRIO = { critique: { l: 'Critique', c: 'crit', j: 1 }, haute: { l: 'Haute', c: 'att', j: 7 }, moyenne: { l: 'Moyenne', c: 'info', j: 30 }, basse: { l: 'Basse', c: '', j: 60 } };
const NIVEAU = { elimination: 'Élimination', substitution: 'Substitution', ingenierie: 'Contrôle d’ingénierie', administratif: 'Mesure administrative', epi: 'EPI' };
const SRC = { manuel: 'Saisie directe', ronde: 'Ronde', enquete: 'Enquête', comite: 'Comité SST' };
const EPI_ART = ['Bottes de sécurité', 'Gants', 'Lunettes de sécurité', 'Veste haute visibilité', 'Casque', 'Protection auditive', 'Manteau d’hiver haute visibilité', 'Autre'];
const ENERGIES = { electrique: 'Électrique', pneumatique: 'Pneumatique', hydraulique: 'Hydraulique', mecanique: 'Mécanique (pièces en mouvement)', gravitationnelle: 'Gravitationnelle (charge suspendue)',
  thermique: 'Thermique', chimique: 'Chimique', residuelle: 'Énergie résiduelle (ressorts, condensateurs)' };
const CAD_MOTIF = ['Entretien préventif', 'Réparation', 'Déblocage / bourrage', 'Nettoyage', 'Inspection', 'Modification / installation', 'Autre'];
const PARTIE = { employeur: 'Employeur', travailleurs: 'Travailleurs', externe: 'Externe' };
const PRES = { present: { l: 'Présent', c: 'p' }, absent: { l: 'Absent', c: 'a' }, excuse: { l: 'Excusé', c: 'e' } };
const ODJ_KINDS = { std: 'Point de séance', pv: 'Procès-verbal', cas: 'Cas de SST', dossiers: 'Dossiers en cours', point: 'Nouveau point', alarme: 'Exercices d’alarme', divers: 'Questions diverses', prochaine: 'Prochaine rencontre' };
const REPORTABLE = ['point', 'divers', 'alarme'];
const ONGLETS = [['tableau', 'Tableau de bord'], ['rondes', 'Rondes'], ['demandes', 'Demandes'], ['enquetes', 'Enquêtes'], ['cadenassage', 'Cadenassage'], ['comite', 'Comité'], ['config', 'Configuration']];
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MSG_MIGRATION = 'Le module SST demande sa migration Supabase : exécute <b>supabase/migrations/20261214_sst.sql</b> dans Supabase › SQL Editor, puis recharge ORBITE. Ensuite, ajoute tes rondes et secteurs dans SST › Configuration (ou charge-les par ton script SQL).';
const CLE_FILE = 'orbite-sst-file'; // sections de tournée pas encore envoyées (hors réseau)

export function installerSst(c) {
  const { sb, S, esc, toast, parId, dialogue, rafraichir, aujourdhui, plusJours } = c;
  const rendre = () => c.rendre();
  const TABLES = ['sstSecteurs', 'sstRondes', 'sstPassages', 'sstDemandes', 'sstEnquetes', 'sstFiches', 'sstCads', 'sstMembres', 'sstReunions', 'sstDossiers'];
  const actif = () => TABLES.every(k => Array.isArray(S[k]));
  const F = () => S.filtres || (S.filtres = {});
  const T = () => S.sstTour || (S.sstTour = { phase: 'setup' });

  /* ================= Utilitaires ================= */
  const fd = d => { if (!d) return '—'; const [y, m, j] = String(d).slice(0, 10).split('-').map(Number); return `${j} ${MOIS[m - 1]} ${y}`; };
  const fdc = d => { if (!d) return '—'; const [, m, j] = String(d).slice(0, 10).split('-').map(Number); return `${j} ${MOIS[m - 1]}`; };
  const fdt = iso => { if (!iso) return '—'; const x = new Date(iso); return `${fd(c.cleJour(x))} ${c.fmtHeure.format(x)}`; };
  const hh = t => t ? String(t).slice(0, 5).replace(':', ' h ') : '';
  const ecart = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
  const plusMois = (d, m) => { const [y, mo, j] = d.split('-').map(Number); const t = new Date(Date.UTC(y, mo - 1 + m, 1, 12)); const der = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12)).getUTCDate(); t.setUTCDate(Math.min(j, der)); return t.toISOString().slice(0, 10); };
  const plusPeriode = (d, f) => { const x = FREQ[f] || FREQ.mensuelle; return x.j ? plusJours(d, x.j) : plusMois(d, x.m); };
  const dansPeriode = (d, a, b) => !!d && d.slice(0, 10) >= a && d.slice(0, 10) <= b;
  const pas = (txt, cls = '') => `<span class="pastille ${cls ? 'sst-' + cls : ''}">${esc(txt)}</span>`;
  const tkn = n => n ? `<span class="tk" translate="no">${esc(n)}</span>` : '';
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const pluriel = u => { u = String(u || 'emplacement'); return /[sx]$/.test(u) ? u : u + 's'; };
  const OUVERTE = d => !['completee', 'annulee'].includes(d.statut);
  const enRetardD = d => OUVERTE(d) && d.echeance && d.echeance < aujourdhui();
  const erreur = e => { const m = (e?.message || String(e)).replace(/^.*?ERROR:\s*/, ''); toast('Échec : ' + m); return false; };
  async function ecrire(promesse, ok) { const { data, error } = await promesse; if (error) return erreur(error); if (ok) toast(ok); return data ?? true; }
  const reglage = (cle, def) => { const r = (S.reglages || []).find(x => x.cle === cle); return r ? r.valeur : def; };
  const moiId = () => reglage('sst_moi', null);
  const bloc = (titre, nb, corps, outils = '', cls = '') => `<section class="bloc ${cls}"><header><h2>${titre}${nb != null ? ` <span class="nb">${nb}</span>` : ''}</h2>${outils ? `<div class="sst-outils">${outils}</div>` : ''}</header>${corps}</section>`;
  const vide = t => `<div class="vide">${t}</div>`;
  const onglets = (cle, liste, val) => `<div class="onglets" role="group">${liste.map(([k, l, nb]) => `<button type="button" data-sst-f="${cle}" data-v="${k}" aria-pressed="${val === k}">${esc(l)}${nb ? ` <span class="nb">${nb}</span>` : ''}</button>`).join('')}</div>`;
  const aller = (onglet, det = null) => { S.vue = 'sst'; S.filtres = { ...F(), sstOnglet: onglet, sstDet: det }; history.replaceState(null, '', '#sst'); rendre(); window.scrollTo(0, 0); };
  const telecharger = (nom, texte, type = 'text/csv;charset=utf-8') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([texte], { type })); a.download = nom; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); };
  const csv = lignes => '﻿' + lignes.map(r => r.map(v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }).join(';')).join('\r\n');

  /* ================= Personnes (Parties prenantes) ================= */
  const gens = () => (S.personnes || []).filter(p => p.nature !== 'Organisation').sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const nomP = id => id ? (parId(S.personnes || [], id)?.nom || 'Personne retirée') : '—';
  const noms = ids => (ids || []).map(nomP).join(', ') || '—';
  const lienP = id => id ? `<button type="button" class="sst-lien" data-sst-pers="${id}">${esc(nomP(id))}</button>` : '—';
  const liensP = ids => (ids || []).length ? ids.map(lienP).join(', ') : '—';
  // Liste déroulante d’une personne, avec « ＋ Nouvelle personne… » (créée à l’enregistrement).
  const choixPersonne = (nom, val, { vide: lib = '—', requis = false } = {}) => `<select name="${nom}" data-sst-choix ${requis ? 'required' : ''}><option value="">${esc(lib)}</option>${gens().map(p => `<option value="${p.id}" ${p.id === val ? 'selected' : ''}>${esc(p.nom)}</option>`).join('')}<option value="__nouvelle">＋ Nouvelle personne…</option></select><input name="${nom}_nouv" placeholder="Nom de la nouvelle personne" hidden autocomplete="off">`;
  // Plusieurs personnes : cases à cocher filtrables, plus des noms nouveaux séparés par des virgules.
  const choixPersonnes = (nom, ids = []) => `<div class="sst-choix" data-sst-multi><input type="search" placeholder="Filtrer…" data-sst-filtre aria-label="Filtrer les personnes"><div class="sst-choix-l">${gens().map(p => `<label><input type="checkbox" name="${nom}" value="${p.id}" ${ids.includes(p.id) ? 'checked' : ''}><span>${esc(p.nom)}</span></label>`).join('') || '<span class="aide">Aucune fiche personne.</span>'}</div><input name="${nom}_nouv" placeholder="Nouvelles personnes (noms séparés par des virgules)" autocomplete="off"></div>`;
  function brancherChoix(d) {
    d.querySelectorAll('[data-sst-choix]').forEach(s => { const n = d.querySelector(`[name="${s.name}_nouv"]`); const maj = () => { n.hidden = s.value !== '__nouvelle'; n.required = !n.hidden; if (!n.hidden) n.focus(); }; s.onchange = maj; });
    d.querySelectorAll('[data-sst-filtre]').forEach(i => i.oninput = () => { const q = i.value.toLowerCase(); i.parentElement.querySelectorAll('.sst-choix-l label').forEach(l => { l.hidden = q && !l.textContent.toLowerCase().includes(q); }); });
  }
  async function creerPersonne(nom) {
    nom = (nom || '').trim(); if (!nom) return null;
    const ex = gens().find(p => p.nom.toLowerCase() === nom.toLowerCase()); if (ex) return ex.id;
    const { data, error } = await sb.from('personnes').insert({ nom, nature: 'Personne' }).select('*').single();
    if (error) { erreur(error); return null; }
    S.personnes.push(data); return data.id;
  }
  async function lirePersonne(fd, nom) { const v = fd.get(nom); if (v === '__nouvelle') return creerPersonne(fd.get(nom + '_nouv')); return v || null; }
  async function lirePersonnes(fd, nom) {
    const ids = fd.getAll(nom).filter(Boolean);
    for (const n of String(fd.get(nom + '_nouv') || '').split(',').map(x => x.trim()).filter(Boolean)) { const id = await creerPersonne(n); if (id && !ids.includes(id)) ids.push(id); }
    return ids;
  }
  const optSecteurs = val => { const l = (S.sstSecteurs || []).filter(z => z.actif !== false).sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0)).map(z => z.nom); if (val && !l.includes(val)) l.push(val); return `<option value="">—</option>` + l.map(z => `<option ${z === val ? 'selected' : ''}>${esc(z)}</option>`).join(''); };

  /* ================= Rondes : calculs ================= */
  const rondes = () => [...(S.sstRondes || [])].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || a.nom.localeCompare(b.nom, 'fr'));
  const rondesActives = () => rondes().filter(r => r.actif !== false);
  const ronde = id => parId(S.sstRondes || [], id);
  const sections = r => (r?.sections || []).map(s => ({ ...s, points: Array.isArray(s.points) ? s.points : [], items: Array.isArray(s.items) ? s.items : [] }));
  const secPts = s => (s.points || []).reduce((n, p) => n + (p.q || 1), 0);
  const rondePts = r => sections(r).reduce((n, s) => n + secPts(s), 0);
  const secNC = s => (s.items || []).filter(i => i.r === 'NC').length + (s.nc || []).length;
  const passNC = x => Object.values(x.secteurs || {}).reduce((n, s) => n + secNC(s), 0);
  const passFaits = x => Object.values(x.secteurs || {}).filter(s => s.fait).length;
  const terminees = () => (S.sstPassages || []).filter(x => x.statut === 'terminee');
  const dernier = rid => terminees().filter(x => x.ronde_id === rid && x.date).sort((a, b) => b.date.localeCompare(a.date))[0] || null;
  const derniereDate = r => { const a = dernier(r.id)?.date || null, b = r.reprise || null; return a && b ? (a > b ? a : b) : (a || b); };
  const echeance = r => { const l = derniereDate(r); return l ? plusPeriode(l, r.frequence) : null; };
  const enCours = rid => (S.sstPassages || []).filter(x => x.ronde_id === rid && x.statut === 'en_cours').sort((a, b) => (b.debut || '').localeCompare(a.debut || ''))[0] || null;
  function etat(r) {
    const t = aujourdhui(), due = echeance(r); let s;
    if (!due) s = { k: 'jamais', l: 'Jamais faite', c: 'crit' };
    else if (due < t) s = { k: 'retard', l: `En retard ${ecart(due, t)} j`, c: 'crit' };
    else if (ecart(t, due) <= (r.frequence === 'hebdomadaire' ? 2 : 7)) s = { k: 'bientot', l: due === t ? 'Due aujourd’hui' : `À faire ${fdc(due)}`, c: 'att' };
    else s = { k: 'ok', l: `À jour · ${fdc(due)}`, c: 'ok' };
    s.due = due; s.cur = enCours(r.id); return s;
  }
  const enRetardR = () => rondesActives().filter(r => ['retard', 'jamais'].includes(etat(r).k));
  const listeNC = x => { const r = ronde(x.ronde_id); const out = []; sections(r).forEach(s => { const res = x.secteurs?.[s.id]; if (!res) return; (res.items || []).forEach(i => { if (i.r === 'NC') out.push({ sec: s.nom, l: i.q, note: i.note }); }); (res.nc || []).forEach(n => out.push({ sec: s.nom, l: n.l, note: n.note })); }); return out; };
  const derniereLTA = () => { const l = (S.sstEnquetes || []).filter(e => e.gravite === 'aaa' && e.date_evenement).map(e => e.date_evenement).sort(); return l.length ? l[l.length - 1] : null; };
  const derniereLTAenq = () => (S.sstEnquetes || []).filter(e => e.gravite === 'aaa').sort((a, b) => (b.date_evenement || '').localeCompare(a.date_evenement || ''))[0];
  const cadEnCours = () => (S.sstCads || []).filter(x => x.statut !== 'termine');
  const cadPoses = x => (x.cadenas || []).filter(k => !k.retire);
  const heuresDepuis = iso => iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 36e5) : 0;

  /* ================= Vue principale ================= */
  function vueSst(v) {
    const tete = `<div class="entete-vue"><div><h1>Santé et sécurité</h1><p class="sous-titre">Rondes d’inspection, événements, demandes, cadenassage et comité.</p></div></div>`;
    if (!actif()) { v.innerHTML = tete + bloc('Module SST', null, vide(MSG_MIGRATION)); return; }
    const f = F();
    if (f.sstOnglet === 'tournee') { v.innerHTML = vueTournee(); brancher(v); return; }
    const o = ONGLETS.some(([k]) => k === f.sstOnglet) ? f.sstOnglet : 'tableau';
    const nb = { rondes: enRetardR().length, demandes: (S.sstDemandes || []).filter(d => OUVERTE(d) && (d.priorite === 'critique' || enRetardD(d))).length, cadenassage: cadEnCours().length };
    const det = f.sstDet;
    const corps = det ? ({ passage: vuePassage, enquete: vueEnquete, cad: vueCad, reunion: vueReunion }[det.k] || (() => ''))(det.id)
      : ({ tableau: vueTableau, rondes: vueRondes, demandes: vueDemandes, enquetes: vueEnquetes, cadenassage: vueCadenassage, comite: vueComite, config: vueConfig }[o])();
    v.innerHTML = (S.sstPresent ? '' : tete + `<nav class="sst-onglets" aria-label="Sections SST">${ONGLETS.map(([k, l]) => `<button type="button" data-sst-onglet="${k}" ${o === k ? 'aria-current="page"' : ''}>${l}${nb[k] ? ` <span class="n">${nb[k]}</span>` : ''}</button>`).join('')}</nav>`) + corps;
    brancher(v);
  }

  /* ================= Tableau de bord ================= */
  function vueTableau() {
    const t = aujourdhui(), rs = rondesActives().map(r => ({ r, s: etat(r) }));
    const late = rs.filter(x => ['retard', 'jamais'].includes(x.s.k));
    const dem = S.sstDemandes || [], ouv = dem.filter(OUVERTE), urg = ouv.filter(d => d.priorite === 'critique' || enRetardD(d));
    const mcRet = ouv.filter(d => d.type === 'mesure' && enRetardD(d));
    const enqOuv = (S.sstEnquetes || []).filter(e => e.statut !== 'fermee');
    const lta = derniereLTA(), jours = lta ? ecart(lta, t) : null, ltaE = derniereLTAenq();
    const aFaire = rs.filter(x => x.s.k !== 'ok' || x.s.cur).sort((a, b) => (a.s.due || '0').localeCompare(b.s.due || '0'));
    const listeUrg = ouv.filter(d => d.priorite === 'critique' || d.priorite === 'haute' || enRetardD(d)).sort((a, b) => (a.echeance || '9').localeCompare(b.echeance || '9')).slice(0, 8);
    const mois = []; { const [y, m] = t.split('-').map(Number); for (let i = 5; i >= 0; i--) { const d = new Date(Date.UTC(y, m - 1 - i, 1, 12)); mois.push(d.toISOString().slice(0, 7)); } }
    const conf = mois.map(k => { let n = 0, ok = 0; terminees().filter(x => (x.date || '').startsWith(k)).forEach(x => Object.values(x.secteurs || {}).forEach(s => { if (!s.fait) return; n++; if (!secNC(s)) ok++; })); return { k, n, p: n ? Math.round(ok / n * 100) : null }; });
    const cads = cadEnCours();
    return `<div class="outils"><button class="btn" data-sst-act="tournee">▶ Tournée d’inspection</button><button class="btn" data-sst-act="nouv-demande" data-type="danger">＋ Signaler une situation</button><button class="btn primaire" data-sst-act="nouv-enquete">＋ Déclarer un événement</button></div>
    <div class="sst-kpis">
      <div class="sst-kpi heros"><span>Jours sans accident avec arrêt</span><strong>${jours ?? '—'}</strong><small>${lta ? `Dernier : ${fd(lta)}${ltaE?.numero ? ' · ' + esc(ltaE.numero) : ''}` : 'Aucun accident avec arrêt enregistré'}</small></div>
      <div class="sst-kpi ${late.length ? 'crit' : 'ok'}"><span>Rondes en retard</span><strong>${late.length}</strong><small>sur ${rs.length} ronde${rs.length > 1 ? 's' : ''} active${rs.length > 1 ? 's' : ''}</small></div>
      <div class="sst-kpi ${urg.length ? 'att' : 'ok'}"><span>Demandes ouvertes</span><strong>${ouv.length}</strong><small>${urg.length ? `dont ${urg.length} critique${urg.length > 1 ? 's' : ''} ou échue${urg.length > 1 ? 's' : ''}` : 'aucune urgente'}</small></div>
      <div class="sst-kpi ${mcRet.length ? 'crit' : 'ok'}"><span>Mesures en retard</span><strong>${mcRet.length}</strong><small>échéance dépassée</small></div>
      <div class="sst-kpi ${enqOuv.length ? 'att' : 'ok'}"><span>Enquêtes ouvertes</span><strong>${enqOuv.length}</strong><small>${enqOuv.length ? esc(ENQ_ST[enqOuv[0].statut]?.l.toLowerCase() || '') : 'aucune'}</small></div>
    </div>
    <div class="grille"><div class="sst-pile">
      ${bloc('Rondes à faire', aFaire.length, aFaire.length ? tableRondes(aFaire, true) : vide(rs.length ? 'Toutes les rondes sont à jour.' : 'Aucune ronde. Ajoute-les dans Configuration.'), `<button class="btn discret" data-sst-onglet="rondes">Toutes</button>`)}
      ${bloc('Conformité des sections · 6 mois', null, `<div class="sst-barres">${conf.map(x => `<div title="${x.n} section(s) inspectée(s)"><b>${x.p === null ? '—' : x.p + ' %'}</b><i class="${x.p !== null && x.p < 85 ? 'bas' : ''}" style="height:${x.p === null ? 2 : Math.max(4, x.p * .8)}%"></i>${MOIS[+x.k.slice(5) - 1]}</div>`).join('')}</div>`, '<span class="aide">% des sections inspectées sans non-conformité</span>')}
      ${cads.length ? bloc('Cadenassages en cours', cads.length, cads.map(ligneCad).join(''), `<button class="btn discret" data-sst-onglet="cadenassage">Registre</button>`, 'signal') : ''}
    </div>
    ${bloc('Demandes urgentes', listeUrg.length, listeUrg.length ? listeUrg.map(ligneDemande).join('') : vide('Aucune demande critique, haute ou échue.'), `<button class="btn discret" data-sst-onglet="demandes">Toutes</button>`)}
    </div>`;
  }
  function tableRondes(liste, court = false) {
    return `<div class="sst-defile"><table class="sst-table"><thead><tr><th>Ronde</th>${court ? '' : '<th>Fréquence</th>'}<th>Dernière</th><th>Prochaine</th><th>État</th><th></th></tr></thead><tbody>${liste.map(({ r, s }) => {
      const cur = s.cur, n = sections(r).length;
      return `<tr><td><b>${esc(r.court || r.nom)}</b><br><small class="aide">${cur ? `En cours : ${passFaits(cur)} / ${n} sections` : `${rondePts(r) ? rondePts(r) + ' ' + esc(pluriel(r.unite)) + ' · ' : ''}${n} section${n > 1 ? 's' : ''}`}</small>${cur ? `<div class="sst-avance" style="width:140px;margin-top:4px"><i style="width:${Math.round(passFaits(cur) / Math.max(1, n) * 100)}%"></i></div>` : ''}</td>
      ${court ? '' : `<td>${esc(FREQ[r.frequence]?.l || '')}</td>`}<td class="n">${derniereDate(r) ? fdc(derniereDate(r)) : '—'}</td><td class="n ${s.k === 'retard' ? 'rouge' : ''}">${s.due ? fdc(s.due) : '—'}</td>
      <td>${cur ? pas(`En cours ${passFaits(cur)}/${n}`, 'info') : pas(s.l, s.c)}</td><td class="d"><button class="btn" data-sst-act="demarrer" data-id="${r.id}">${cur ? 'Reprendre' : 'Démarrer'}</button></td></tr>`;
    }).join('')}</tbody></table></div>`;
  }

  /* ================= Rondes ================= */
  function vueRondes() {
    const f = F(), sous = ['liste', 'calendrier', 'historique'].includes(f.sstRondes) ? f.sstRondes : 'liste';
    const tete = `<div class="outils">${onglets('sstRondes', [['liste', 'Liste'], ['calendrier', 'Calendrier'], ['historique', 'Historique']], sous)}<span class="sst-ressort"></span>${sous === 'historique' ? '<button class="btn" data-sst-act="export-passages">Exporter (CSV)</button>' : ''}<button class="btn primaire" data-sst-act="tournee">▶ Tournée d’inspection</button></div>`;
    if (sous === 'calendrier') return tete + vueCalendrier();
    if (sous === 'historique') return tete + vueHistorique();
    const rs = rondesActives().map(r => ({ r, s: etat(r) }));
    return tete + bloc('Rondes actives', rs.length, rs.length ? tableRondes(rs) : vide('Aucune ronde active. Ajoute tes rondes dans l’onglet Configuration.'))
      + `<p class="aide">Chaque ronde active a une action « Ronde · … » à son échéance (Agenda, accueil). La cocher dans Actions la note comme faite sans détail; l’annuler saute cette fois.</p>`;
  }
  function vueCalendrier() {
    const f = F(), t = aujourdhui(), mois = /^\d{4}-\d{2}$/.test(f.sstMois || '') ? f.sstMois : t.slice(0, 7);
    const [y, m] = mois.split('-').map(Number), prem = `${mois}-01`, nbj = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const dec = (new Date(prem + 'T12:00:00Z').getUTCDay() + 6) % 7; // lundi = 0
    // Échéances : chaque ronde active, projetée sur le mois (plusieurs fois si hebdomadaire).
    const ev = {}; const ajoute = (d, h) => { (ev[d] = ev[d] || []).push(h); };
    const fin = `${mois}-${String(nbj).padStart(2, '0')}`;
    rondesActives().forEach(r => { let d = echeance(r) || t; let n = 0; while (d <= fin && n++ < 60) { if (d >= prem) ajoute(d, `<button type="button" class="sst-cal-ev ${d < t ? 'rouge' : ''}" data-sst-act="demarrer" data-id="${r.id}">◆ ${esc(r.court || r.nom)}</button>`); d = plusPeriode(d, r.frequence); } });
    terminees().filter(x => dansPeriode(x.date, prem, fin)).forEach(x => ajoute(x.date, `<button type="button" class="sst-cal-ev fait" data-sst-det="passage" data-id="${x.id}">✓ ${esc(ronde(x.ronde_id)?.court || ronde(x.ronde_id)?.nom || 'Ronde')}</button>`));
    (S.sstDemandes || []).filter(d => OUVERTE(d) && dansPeriode(d.echeance, prem, fin)).forEach(d => ajoute(d.echeance, `<button type="button" class="sst-cal-ev dem" data-sst-act="ouvrir-demande" data-id="${d.id}">${esc(d.numero)}</button>`));
    const cases = [...Array(dec)].map(() => '<div class="sst-cal-j vide"></div>').join('') + [...Array(nbj)].map((_, i) => { const d = `${mois}-${String(i + 1).padStart(2, '0')}`; return `<div class="sst-cal-j ${d === t ? 'auj' : ''}"><span class="no">${i + 1}</span>${(ev[d] || []).join('')}</div>`; }).join('');
    const prec = plusMois(prem, -1).slice(0, 7), suiv = plusMois(prem, 1).slice(0, 7);
    return `<div class="outils"><button class="btn" data-sst-f="sstMois" data-v="${prec}">‹</button><b class="sst-mois">${MOIS_LONG[m - 1]} ${y}</b><button class="btn" data-sst-f="sstMois" data-v="${suiv}">›</button><button class="btn discret" data-sst-f="sstMois" data-v="${t.slice(0, 7)}">Ce mois-ci</button></div>
      <div class="sst-cal"><div class="sst-cal-t">lun.</div><div class="sst-cal-t">mar.</div><div class="sst-cal-t">mer.</div><div class="sst-cal-t">jeu.</div><div class="sst-cal-t">ven.</div><div class="sst-cal-t">sam.</div><div class="sst-cal-t">dim.</div>${cases}</div>
      <p class="aide">◆ échéance de ronde · ✓ ronde faite · numéro : échéance d’une demande ouverte.</p>`;
  }
  function vueHistorique() {
    const l = [...(S.sstPassages || [])].sort((a, b) => (b.date || b.debut || '').localeCompare(a.date || a.debut || ''));
    return bloc('Passages', l.length, l.length ? `<div class="sst-defile"><table class="sst-table"><thead><tr><th>N°</th><th>Ronde</th><th>Date</th><th>Sections</th><th>Non-conf.</th><th>Inspecteurs</th><th>Statut</th></tr></thead><tbody>${l.map(x => { const r = ronde(x.ronde_id); return `<tr class="cliquable" data-sst-det="passage" data-id="${x.id}"><td class="n">${esc(x.numero || '')}</td><td>${esc(r?.court || r?.nom || 'Ronde retirée')}</td><td class="n">${fd(x.date || x.debut)}</td><td class="n">${x.sans_detail ? '—' : `${passFaits(x)} / ${sections(r).length}`}</td><td class="n ${passNC(x) ? 'rouge' : ''}">${x.sans_detail ? '—' : passNC(x)}</td><td>${esc(noms(x.inspecteur_ids))}</td><td>${x.statut === 'terminee' ? pas(x.sans_detail ? 'Faite (sans détail)' : passNC(x) ? 'Non conforme' : 'Conforme', x.sans_detail ? '' : passNC(x) ? 'crit' : 'ok') : x.statut === 'en_cours' ? pas('En cours', 'info') : pas('Abandonnée')}</td></tr>`; }).join('')}</tbody></table></div>` : vide('Aucun passage pour l’instant.'));
  }
  function vuePassage(id) {
    const x = parId(S.sstPassages || [], id); const retour = `<div class="outils"><button class="btn discret" data-sst-retour="rondes">‹ Rondes</button></div>`;
    if (!x) return retour + vide('Passage introuvable.');
    const r = ronde(x.ronde_id), ncs = listeNC(x), mcs = (S.sstDemandes || []).filter(d => d.source_type === 'ronde' && d.source_id === x.id);
    return retour + `<div class="entete-vue"><div><h1>${tkn(x.numero)} ${esc(r?.nom || 'Ronde')}</h1><p class="sous-titre">${fd(x.date || x.debut)} · ${esc(noms(x.inspecteur_ids))}${x.fin ? ' · terminée ' + fdt(x.fin) : ''}</p></div>
      <div class="boutons">${x.statut === 'en_cours' ? `<button class="btn" data-sst-act="abandonner" data-id="${x.id}">Abandonner</button><button class="btn primaire" data-sst-act="demarrer" data-id="${x.ronde_id}">Reprendre</button>` : ''}<button class="btn danger" data-sst-act="suppr-passage" data-id="${x.id}">Supprimer</button></div></div>
      ${x.sans_detail ? bloc('Passage sans détail', null, vide(esc(x.commentaires || 'Marquée faite depuis Actions.'))) : `
      ${bloc('Sections', sections(r).length, `<div class="sst-defile"><table class="sst-table"><thead><tr><th>Section</th><th>Résultat</th><th>Non-conformités</th><th>Commentaire</th></tr></thead><tbody>${sections(r).map(s => { const res = x.secteurs?.[s.id]; return `<tr><td>${esc(s.nom)}</td><td>${res?.fait ? (secNC(res) ? pas('Non conforme', 'crit') : pas('Conforme', 'ok')) : pas('Non inspectée')}</td><td class="n">${res?.fait ? secNC(res) : '—'}</td><td>${esc(res?.com || '')}</td></tr>`; }).join('')}</tbody></table></div>`)}
      ${bloc('Non-conformités', ncs.length, ncs.length ? `<ol class="sst-ol">${ncs.map(n => `<li><b>${esc(n.sec)}</b> › ${esc(n.l)}${n.note ? ` — ${esc(n.note)}` : ''}</li>`).join('')}</ol>` : vide('Aucune.'), ncs.length ? `<button class="btn" data-sst-act="nouv-demande" data-type="mesure" data-source="ronde" data-source-id="${x.id}">＋ Mesure corrective</button>` : '')}
      ${mcs.length ? bloc('Mesures correctives', mcs.length, mcs.map(ligneDemande).join('')) : ''}
      ${x.commentaires ? bloc('Commentaires', null, `<p class="sst-texte">${esc(x.commentaires)}</p>`) : ''}`}`;
  }

  /* ================= Tournée d’inspection ================= */
  const tourRonde = () => ronde(T().rondeId);
  const tourPassage = () => parId(S.sstPassages || [], T().passageId);
  function premiereAFaire(r, x) { const i = sections(r).findIndex(s => !x?.secteurs?.[s.id]?.fait); return i < 0 ? 0 : i; }
  function chargerBrouillon() {
    const t = T(), r = tourRonde(), sec = r && sections(r)[t.i]; if (!sec) { t.draft = null; return; }
    const sv = tourPassage()?.secteurs?.[sec.id];
    t.draft = { secId: sec.id, items: sec.items.map((q, k) => { const s = sv?.items?.[k]; const meme = s && s.q === q; return { q, r: meme ? s.r : null, note: meme ? (s.note || '') : '' }; }),
      nc: Object.fromEntries((sv?.nc || []).filter(n => sec.points.some(p => p.l === n.l)).map(n => [n.l, n.note || ''])), com: sv?.com || '' };
  }
  async function demarrer(rid, inspecteurs) {
    const r = ronde(rid); if (!r) return;
    if (!sections(r).length) { toast('Cette ronde n’a aucune section : complète-la dans Configuration.'); return; }
    let x = enCours(rid);
    if (!x) {
      const ids = inspecteurs || (moiId() ? [moiId()] : []);
      const data = await ecrire(sb.from('sst_passages').insert({ ronde_id: rid, statut: 'en_cours', inspecteur_ids: ids }).select('*').single());
      if (!data) return; x = data; S.sstPassages.push(x);
    }
    S.sstTour = { phase: 'run', rondeId: rid, passageId: x.id, i: premiereAFaire(r, x), draft: null, mc: true, com: x.commentaires || '' };
    chargerBrouillon(); aller('tournee'); veille();
  }
  function choisirRonde(rid) {
    const r = ronde(rid); if (enCours(rid)) return demarrer(rid);
    const d = dialogue(`<form><div class="tete-d"><h2>Démarrer : ${esc(r.court || r.nom)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><div class="champ large"><span>Inspecteurs (Parties prenantes)</span>${choixPersonnes('insp', moiId() ? [moiId()] : [])}</div>
      <p class="aide champ large">${sections(r).length} sections · ${rondePts(r)} ${esc(pluriel(r.unite))}. Chaque section est enregistrée dès qu’elle est terminée : la ronde peut se faire en plusieurs fois.</p></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">▶ Commencer</button></div></form>`,
    async fd => { const ids = await lirePersonnes(fd, 'insp'); d.close(); demarrer(rid, ids); return false; });
    brancherChoix(d);
  }
  function vueTournee() {
    const t = T();
    const barre = (titre, extra = '', boutons = '') => `<div class="sst-tbar"><div class="sst-tbar-h"><b>${esc(titre)}</b><span class="sst-ressort"></span>${boutons}<button class="btn" data-sst-act="tour-quitter">Quitter</button></div>${extra}</div>`;
    if (t.phase === 'setup' || !tourRonde()) {
      const rs = rondesActives();
      return barre('Tournée d’inspection') + `<div class="sst-tcorps"><h2 class="sst-gros">Choisir une ronde</h2><div class="sst-rpick">${rs.map(r => { const s = etat(r), cur = s.cur; return `<button type="button" data-sst-act="choisir" data-id="${r.id}"><span>${cur ? pas(`En cours · ${passFaits(cur)}/${sections(r).length}`, 'info') : pas(s.l, s.c)} ${pas(FREQ[r.frequence]?.l || '')}</span><span class="n">${esc(r.court || r.nom)}</span><span class="aide">${sections(r).length} sections · ${rondePts(r)} ${esc(pluriel(r.unite))}${s.due ? ' · due ' + fd(s.due) : ''}</span></button>`; }).join('') || vide('Aucune ronde active.')}</div></div>`;
    }
    const r = tourRonde(), x = tourPassage(), secs = sections(r);
    if (!x) return barre(r.court || r.nom) + vide('Passage introuvable : il a peut-être été abandonné.');
    const fait = passFaits(x), tot = secs.length;
    const prog = `<div class="sst-avance"><i style="width:${Math.round(fait / Math.max(1, tot) * 100)}%"></i></div><small class="aide">${esc(x.numero || '')} · ${fait} / ${tot} sections</small>`;
    if (t.phase === 'fin' || t.phase === 'fini') {
      const ncs = listeNC(x), reste = secs.filter(s => !x.secteurs?.[s.id]?.fait);
      if (t.phase === 'fini') return barre(r.court || r.nom) + `<div class="sst-tcorps"><h2 class="sst-gros">Ronde terminée</h2><div class="sst-kpis deux"><div class="sst-kpi ok"><span>Sections inspectées</span><strong>${fait}/${tot}</strong></div><div class="sst-kpi ${ncs.length ? 'crit' : 'ok'}"><span>Non-conformités</span><strong>${ncs.length}</strong><small>${t.nbMc ? t.nbMc + ' mesure(s) corrective(s) créée(s)' : ''}</small></div></div>
        <div class="sst-gros-boutons"><button class="btn primaire" data-sst-act="tour-setup">Autre ronde</button><button class="btn" data-sst-act="tour-rapport" data-id="${x.id}">Voir le rapport</button></div></div>`;
      return barre(r.court || r.nom, prog) + `<div class="sst-tcorps"><h2 class="sst-gros">Terminer la ronde</h2>
        <div class="sst-kpis deux"><div class="sst-kpi ${reste.length ? 'att' : 'ok'}"><span>Sections inspectées</span><strong>${fait}/${tot}</strong><small>${reste.length ? reste.length + ' non inspectée(s)' : 'ronde complète'}</small></div><div class="sst-kpi ${ncs.length ? 'crit' : 'ok'}"><span>Non-conformités</span><strong>${ncs.length}</strong></div></div>
        ${reste.length ? `<div class="bloc signal"><div class="vide">Sections non inspectées : ${esc(reste.map(s => s.nom).join(' · '))}. Elles seront notées non faites; la ronde comptera comme faite pour l’échéance.</div></div>` : ''}
        ${ncs.length ? bloc('Non-conformités', ncs.length, `<ol class="sst-ol">${ncs.map(n => `<li><b>${esc(n.sec)}</b> › ${esc(n.l)}${n.note ? ` — ${esc(n.note)}` : ''}</li>`).join('')}</ol>`) + `<label class="champ case"><input type="checkbox" id="sstTourMc" ${t.mc ? 'checked' : ''}><span>Créer une mesure corrective par non-conformité (priorité haute, échéance 7 jours, Action dans ORBITE)</span></label>` : ''}
        <label class="champ"><span>Commentaires généraux</span><textarea id="sstTourCom">${esc(t.com || '')}</textarea></label>
        <div class="sst-gros-boutons"><button class="btn" data-sst-act="tour-retour">‹ Retour à la ronde</button><span class="sst-ressort"></span><button class="btn primaire" data-sst-act="tour-terminer">✓ Terminer la ronde</button></div></div>`;
    }
    const sec = secs[t.i], D = t.draft, sv = x.secteurs?.[sec.id];
    const ncPts = Object.keys(D.nc), ncIt = D.items.filter(i => i.r === 'NC').length, nFait = D.items.filter(i => i.r).length;
    const tousOk = nFait === D.items.length && !ncIt && !ncPts.length;
    const liste = `<aside class="sst-tliste">${secs.map((s, k) => { const res = x.secteurs?.[s.id]; const st = res?.fait ? (secNC(res) ? 'nc' : 'ok') : ''; return `<button type="button" class="sst-arret" data-sst-act="tour-aller" data-k="${k}" aria-current="${k === t.i}"><span class="st ${st}">${st === 'ok' ? '✓' : st === 'nc' ? '!' : k + 1}</span><span><b>${esc(s.nom)}</b><small class="aide">${secPts(s) ? secPts(s) + ' ' + esc(pluriel(r.unite)) + ' · ' : ''}${s.items.length} vérif.</small></span></button>`; }).join('')}</aside>`;
    return barre(r.court || r.nom, prog, `<button class="btn" data-sst-act="tour-fin">Terminer la ronde</button>`) + `<div class="sst-tour">${liste}<div class="sst-tcarte">
      <div class="sst-point"><span class="gros">${String(t.i + 1).padStart(2, '0')}/${String(tot).padStart(2, '0')}</span><div><b>${esc(sec.nom)}</b><br><small class="aide">${esc(r.nom)}${secPts(sec) ? ' · ' + secPts(sec) + ' ' + esc(pluriel(r.unite)) : ''}</small></div><span class="sst-ressort"></span>${sv?.fait ? pas('Déjà enregistrée', secNC(sv) ? 'crit' : 'ok') : pas('À inspecter', 'att')}</div>
      ${sec.points.length ? `<div class="bloc"><header><h2>Emplacements</h2><span class="aide">Touche un emplacement non conforme ou absent</span></header><div class="sst-pts">${sec.points.map((p, k) => `<button type="button" data-sst-act="tour-pt" data-k="${k}" class="${D.nc[p.l] !== undefined ? 'nc' : ''}" aria-pressed="${D.nc[p.l] !== undefined}">${D.nc[p.l] !== undefined ? '<b>!</b> ' : ''}${esc(p.l)}${(p.q || 1) > 1 ? ` <i>×${p.q}</i>` : ''}</button>`).join('')}</div>
        ${sec.points.map((p, k) => D.nc[p.l] !== undefined ? `<label class="champ sst-ncnote"><span>Non-conformité — ${esc(p.l)}</span><input data-sst-pnote="${k}" id="sstPn${k}" value="${esc(D.nc[p.l])}" placeholder="Décrire le problème (obligatoire)"></label>` : '').join('')}</div>` : ''}
      <div class="sst-ligne-b"><button class="btn" data-sst-act="tour-toutc">✓ Tout conforme</button><span class="aide">${nFait}/${D.items.length} vérifications${ncIt + ncPts.length ? ` · <b class="rouge">${ncIt + ncPts.length} non-conformité${ncIt + ncPts.length > 1 ? 's' : ''}</b>` : ''}</span></div>
      ${D.items.map((it, k) => `<div class="sst-q ${it.r === 'NC' ? 'nc' : ''}"><p>${esc(it.q)}</p><div class="sst-tri" role="group" aria-label="Vérification ${k + 1}">${['C', 'NC', 'NA'].map(v => `<button type="button" class="${v === 'C' ? 'c' : v === 'NC' ? 'nc' : 'so'}" data-sst-act="tour-r" data-k="${k}" data-v="${v}" aria-pressed="${it.r === v}">${v === 'NA' ? 'S.O.' : v}</button>`).join('')}</div>
        ${it.r === 'NC' ? `<input data-sst-inote="${k}" id="sstIn${k}" value="${esc(it.note)}" placeholder="Décrire la non-conformité (obligatoire)">` : ''}</div>`).join('')}
      ${tousOk ? `<div class="sst-tout-ok">✓ ${secPts(sec) ? `Les ${secPts(sec)} ${esc(pluriel(r.unite))} sont présents et conformes.` : 'Section conforme.'}</div>` : ''}
      <label class="champ"><span>Commentaires</span><textarea data-sst-com>${esc(D.com)}</textarea></label>
      <div class="sst-gros-boutons collant"><button class="btn" data-sst-act="tour-passer">Passer</button><span class="sst-ressort"></span><button class="btn primaire" data-sst-act="tour-enreg">✓ Enregistrer la section</button></div>
    </div></div>`;
  }
  function tourSuivante() { const t = T(), r = tourRonde(), x = tourPassage(), n = sections(r).length; for (let k = 1; k <= n; k++) { const j = (t.i + k) % n; if (!x?.secteurs?.[sections(r)[j].id]?.fait) { t.i = j; chargerBrouillon(); return true; } } return false; }
  // File hors réseau : dernière version complète des sections de chaque passage.
  const lireFile = () => { try { return JSON.parse(localStorage.getItem(CLE_FILE) || '{}'); } catch { return {}; } };
  const ecrireFile = f => { try { localStorage.setItem(CLE_FILE, JSON.stringify(f)); } catch { } };
  async function viderFile() {
    const f = lireFile(); let n = 0;
    for (const [id, secteurs] of Object.entries(f)) { const { error } = await sb.from('sst_passages').update({ secteurs, nb_nc: Object.values(secteurs).reduce((a, s) => a + secNC(s), 0) }).eq('id', id); if (!error) { delete f[id]; n++; } }
    ecrireFile(f); if (n) toast(`Tournée : ${n} passage(s) envoyé(s) au retour du réseau.`);
  }
  window.addEventListener('online', () => { if (Object.keys(lireFile()).length) viderFile(); });
  async function enregistrerSection(bouton) {
    const t = T(), r = tourRonde(), x = tourPassage(), sec = sections(r)[t.i], D = t.draft;
    const manque = D.items.findIndex(i => !i.r); if (manque >= 0) { toast(`La vérification ${manque + 1} n’a pas de résultat.`); return; }
    const sansNote = D.items.findIndex(i => i.r === 'NC' && !i.note.trim()); if (sansNote >= 0) { toast(`Décris la non-conformité de la vérification ${sansNote + 1}.`); document.getElementById('sstIn' + sansNote)?.focus(); return; }
    const pk = sec.points.findIndex(p => D.nc[p.l] !== undefined && !String(D.nc[p.l]).trim()); if (pk >= 0) { toast(`Décris la non-conformité de « ${sec.points[pk].l} ».`); document.getElementById('sstPn' + pk)?.focus(); return; }
    const res = { nom: sec.nom, ordre: t.i, fait: true, items: D.items.map(i => ({ q: i.q, r: i.r, note: i.note.trim() })), nc: sec.points.filter(p => D.nc[p.l] !== undefined).map(p => ({ l: p.l, note: String(D.nc[p.l]).trim() })), com: D.com.trim(), le: new Date().toISOString() };
    const secteurs = { ...(x.secteurs || {}), [sec.id]: res }, nb = Object.values(secteurs).reduce((a, s) => a + secNC(s), 0);
    bouton.disabled = true;
    const { error } = await sb.from('sst_passages').update({ secteurs, nb_nc: nb }).eq('id', x.id);
    if (error) {
      if (!navigator.onLine || /fetch|network|load failed/i.test(error.message || '')) { const f = lireFile(); f[x.id] = secteurs; ecrireFile(f); toast('Hors réseau : section gardée sur l’appareil, envoyée au retour du réseau.'); }
      else { bouton.disabled = false; return erreur(error); }
    } else toast(secNC(res) ? `Section enregistrée · ${secNC(res)} non-conformité(s)` : 'Section enregistrée · conforme');
    x.secteurs = secteurs; x.nb_nc = nb;
    if (!tourSuivante()) t.phase = 'fin';
    rendre(); window.scrollTo(0, 0);
  }
  async function terminerRonde(bouton) {
    const t = T(), r = tourRonde(), x = tourPassage(); if (!x) return;
    if (Object.keys(lireFile()).length) await viderFile();
    t.com = document.getElementById('sstTourCom')?.value || t.com || ''; t.mc = !!document.getElementById('sstTourMc')?.checked;
    const ncs = listeNC(x), reste = sections(r).filter(s => !x.secteurs?.[s.id]?.fait).map(s => s.nom);
    bouton.disabled = true;
    const ok = await ecrire(sb.from('sst_passages').update({ statut: 'terminee', fin: new Date().toISOString(), date: aujourdhui(), nb_nc: ncs.length, non_faits: reste, commentaires: String(t.com).trim() || null }).eq('id', x.id));
    if (!ok) { bouton.disabled = false; return; }
    let nbMc = 0;
    if (ncs.length && t.mc) {
      const lignes = ncs.map(n => { const titre = `${r.court || r.nom} — ${n.sec} — ${n.l}`; return { type: 'mesure', titre: titre.length > 200 ? titre.slice(0, 197) + '…' : titre, description: n.note || null, priorite: 'haute', echeance: plusJours(aujourdhui(), 7), source_type: 'ronde', source_id: x.id }; });
      const { error } = await sb.from('sst_demandes').insert(lignes); if (error) erreur(error); else nbMc = lignes.length;
    }
    toast(ncs.length ? `Ronde terminée · ${ncs.length} non-conformité(s)` : 'Ronde terminée · conforme');
    t.phase = 'fini'; t.nbMc = nbMc; lacher(); await rafraichir();
  }
  let verrou = null; // écran allumé pendant la tournée
  async function veille() { try { if (navigator.wakeLock && !verrou) { verrou = await navigator.wakeLock.request('screen'); verrou.addEventListener('release', () => { verrou = null; }); } } catch { } }
  const lacher = () => { try { verrou?.release(); } catch { } verrou = null; };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.vue === 'sst' && F().sstOnglet === 'tournee' && T().phase === 'run') veille(); });

  /* ================= Demandes ================= */
  const libSource = d => {
    if (d.source_type === 'ronde') { const x = parId(S.sstPassages || [], d.source_id); return x?.numero || 'Ronde'; }
    if (d.source_type === 'enquete') { const e = parId(S.sstEnquetes || [], d.source_id); return e?.numero || 'Enquête'; }
    if (d.source_type === 'comite') { const r = parId(S.sstReunions || [], d.source_id); return r?.numero || 'Comité'; }
    return SRC.manuel;
  };
  const lienAction = d => { const a = d.action_id && parId(S.actions || [], d.action_id); return a ? `<button type="button" class="sst-lien" data-sst-action="${a.id}">→ ${esc(numero('actions', a) || 'Action')}</button>` : ''; };
  function ligneDemande(d) {
    const P = PRIO[d.priorite] || PRIO.moyenne, St = DST[d.statut] || DST.nouvelle, ret = enRetardD(d);
    return `<div class="ligne sst-ligne" data-sst-act="ouvrir-demande" data-sid="${d.id}"><span></span><div><div class="titre">${tkn(d.numero)} ${esc(d.titre)}</div><div class="meta">${pas(P.l, P.c)}${d.statut !== 'nouvelle' ? pas(St.l, St.c) : ''}${d.echeance ? `<span class="${ret ? 'retard' : ''}">${ret ? 'échue' : 'éch.'} ${fdc(d.echeance)}</span>` : ''}${d.responsable_id ? `<span>→ ${esc(nomP(d.responsable_id))}</span>` : ''}${lienAction(d)}</div></div><div class="droite">${esc(libSource(d))}</div></div>`;
  }
  function vueDemandes() {
    const f = F(), ty = ['tous', 'danger', 'mesure', 'epi'].includes(f.sstDty) ? f.sstDty : 'tous', st = f.sstDst === 'fermees' ? 'fermees' : f.sstDst === 'toutes' ? 'toutes' : 'ouvertes', q = (f.sstDq || '').toLowerCase();
    let l = [...(S.sstDemandes || [])];
    if (ty !== 'tous') l = l.filter(d => d.type === ty);
    if (st === 'ouvertes') l = l.filter(OUVERTE); else if (st === 'fermees') l = l.filter(d => !OUVERTE(d));
    if (q) l = l.filter(d => [d.numero, d.titre, d.description, d.zone, nomP(d.responsable_id), libSource(d)].join(' ').toLowerCase().includes(q));
    const rangP = { critique: 0, haute: 1, moyenne: 2, basse: 3 };
    l.sort((a, b) => (OUVERTE(b) - OUVERTE(a)) || (enRetardD(b) - enRetardD(a)) || (rangP[a.priorite] - rangP[b.priorite]) || (a.echeance || '9').localeCompare(b.echeance || '9'));
    return `<div class="outils">${onglets('sstDty', [['tous', 'Toutes'], ['danger', 'Situations dangereuses'], ['mesure', 'Mesures correctives'], ['epi', 'EPI']], ty)}${onglets('sstDst', [['ouvertes', 'Ouvertes'], ['fermees', 'Fermées'], ['toutes', 'Toutes']], st)}<input type="search" id="sstDq" placeholder="Chercher (numéro, lieu, texte, personne)" value="${esc(f.sstDq || '')}"><button class="btn primaire" data-sst-act="nouv-demande" data-type="${ty === 'tous' ? 'danger' : ty}">＋ Nouvelle demande</button></div>`
      + bloc(st === 'fermees' ? 'Demandes fermées' : st === 'toutes' ? 'Demandes' : 'Demandes ouvertes', l.length, l.length ? `<div class="sst-defile"><table class="sst-table"><thead><tr><th>N°</th><th>Description</th><th>Origine</th><th>Priorité</th><th>Échéance</th><th>Responsable</th><th>Statut</th><th>Action</th></tr></thead><tbody>${l.map(d => { const P = PRIO[d.priorite] || PRIO.moyenne, S2 = DST[d.statut] || DST.nouvelle, ret = enRetardD(d);
        return `<tr class="cliquable" data-sst-act="ouvrir-demande" data-id="${d.id}"><td class="n">${esc(d.numero)}</td><td>${esc(d.titre)}${d.type === 'mesure' && d.niveau ? ` · <i>${esc(NIVEAU[d.niveau] || '')}</i>` : ''}${d.zone ? `<br><small class="aide">${esc(d.zone)}</small>` : ''}</td><td class="n">${esc(libSource(d))}</td><td>${pas(P.l, P.c)}</td><td class="n ${ret ? 'rouge' : ''}">${d.echeance ? fdc(d.echeance) : '—'}</td><td>${esc(d.responsable_id ? nomP(d.responsable_id) : '—')}</td><td>${pas(S2.l, S2.c)}</td><td>${lienAction(d)}</td></tr>`; }).join('')}</tbody></table></div>` : vide('Aucune demande.'));
  }
  function ouvrirDemande(d0, preset = {}) {
    const nouveau = !d0, d = d0 || { type: 'danger', titre: '', description: '', zone: '', priorite: 'moyenne', statut: 'nouvelle', echeance: '', responsable_id: null, niveau: '', epi: null, resolution: '', source_type: 'manuel', source_id: null, ...preset };
    const epi = d.epi || {};
    const hist = (d.historique || []).slice().reverse();
    const suivis = Object.values(d.suivis || {}).filter(s => s?.note).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const dlg = dialogue(`<form><div class="tete-d"><h2>${nouveau ? 'Nouvelle demande' : `${tkn(d.numero)} ${esc(DTYPE[d.type]?.l || '')}`}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ"><span>Type</span><select name="type" ${nouveau ? '' : 'disabled'}>${Object.entries(DTYPE).map(([k, x]) => `<option value="${k}" ${k === d.type ? 'selected' : ''}>${x.l} (${x.p})</option>`).join('')}</select></label>
        <label class="champ"><span>Priorité</span><select name="priorite">${Object.entries(PRIO).map(([k, x]) => `<option value="${k}" ${k === d.priorite ? 'selected' : ''}>${x.l} (${x.j} j)</option>`).join('')}</select></label>
        <label class="champ large"><span>Titre</span><input name="titre" required value="${esc(d.titre)}" ${nouveau ? 'autofocus' : ''} placeholder="Ce qui est observé ou demandé, en une ligne"></label>
        <label class="champ large"><span>Description</span><textarea name="description">${esc(d.description || '')}</textarea></label>
        <label class="champ"><span>Secteur</span><select name="zone">${optSecteurs(d.zone)}</select></label>
        <label class="champ"><span>Échéance</span><input type="date" name="echeance" value="${esc(d.echeance || '')}"><small class="aide">Vide : selon la priorité.</small></label>
        <label class="champ"><span>Responsable</span>${choixPersonne('responsable_id', d.responsable_id)}</label>
        <label class="champ" data-sst-pour="mesure"><span>Niveau de la mesure</span><select name="niveau"><option value="">—</option>${Object.entries(NIVEAU).map(([k, l]) => `<option value="${k}" ${k === d.niveau ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="champ" data-sst-pour="epi"><span>Article</span><select name="epi_article">${EPI_ART.map(a => `<option ${a === epi.article ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
        <label class="champ" data-sst-pour="epi"><span>Taille / modèle</span><input name="epi_taille" value="${esc(epi.taille || '')}"></label>
        <label class="champ" data-sst-pour="epi"><span>Quantité</span><input type="number" min="1" name="epi_quantite" value="${esc(epi.quantite || 1)}"></label>
        <label class="champ" data-sst-pour="epi"><span>Pour</span>${choixPersonne('epi_pour', epi.pour_id)}</label>
        ${nouveau ? '' : `<label class="champ"><span>Statut</span><select name="statut">${Object.entries(DST).map(([k, x]) => `<option value="${k}" ${k === d.statut ? 'selected' : ''}>${x.l}</option>`).join('')}</select></label>
        <label class="champ"><span>Origine</span><input value="${esc(libSource(d))}" disabled></label>
        <label class="champ large"><span>Résolution</span><textarea name="resolution" placeholder="Ce qui a été fait">${esc(d.resolution || '')}</textarea></label>
        <label class="champ large"><span>Noter un avancement</span><input name="avancement" placeholder="Où en est cette demande? (daté d’aujourd’hui)"></label>
        ${suivis.length ? `<div class="champ large"><span>Avancements</span><ul class="sst-ol">${suivis.map(s => `<li>${fd(s.date)} : ${esc(s.note)}</li>`).join('')}</ul></div>` : ''}
        <details class="champ large"><summary class="aide">Historique (${hist.length})</summary><ul class="sst-ol">${hist.map(h => `<li>${fdt(h.le)} · ${esc(h.msg)}</li>`).join('')}</ul></details>`}
        ${nouveau ? '<p class="aide champ large">Une Action liée est créée (domaine Travail) : la terminer complète la demande, et inversement.</p>' : ''}
      </div>
      <div class="pied">${nouveau ? '' : `<button type="button" class="btn danger gauche" data-sst-suppr>Supprimer</button>${d.action_id ? '<button type="button" class="btn" data-sst-voir-action>Voir l’action</button>' : ''}`}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">${nouveau ? 'Créer' : 'Enregistrer'}</button></div></form>`,
    async fd => {
      const type = nouveau ? fd.get('type') : d.type;
      const ligne = { titre: fd.get('titre').trim(), description: (fd.get('description') || '').trim() || null, zone: fd.get('zone') || null, priorite: fd.get('priorite'),
        responsable_id: await lirePersonne(fd, 'responsable_id'), niveau: type === 'mesure' ? (fd.get('niveau') || null) : null,
        epi: type === 'epi' ? { article: fd.get('epi_article'), taille: (fd.get('epi_taille') || '').trim(), quantite: +fd.get('epi_quantite') || 1, pour_id: await lirePersonne(fd, 'epi_pour') } : null };
      const ech = fd.get('echeance');
      if (nouveau) {
        Object.assign(ligne, { type, echeance: ech || null, source_type: d.source_type, source_id: d.source_id, source_point: d.source_point || null });
        const r = await ecrire(sb.from('sst_demandes').insert(ligne).select('numero').single()); if (!r) return false; toast(`${r.numero} créée · Action ajoutée`);
      } else {
        Object.assign(ligne, { statut: fd.get('statut'), resolution: (fd.get('resolution') || '').trim() || null, echeance: ech || d.echeance });
        const av = (fd.get('avancement') || '').trim(); if (av) ligne.suivis = { ...(d.suivis || {}), ['h-' + Date.now()]: { note: av, date: aujourdhui() } };
        if (!await ecrire(sb.from('sst_demandes').update(ligne).eq('id', d.id), 'Demande enregistrée')) return false;
      }
      rafraichir();
    });
    const majType = () => { const ty = dlg.querySelector('[name=type]').value; dlg.querySelectorAll('[data-sst-pour]').forEach(e => { e.hidden = e.dataset.sstPour !== ty; }); };
    dlg.querySelector('[name=type]').onchange = majType; majType(); brancherChoix(dlg);
    dlg.querySelector('[data-sst-suppr]')?.addEventListener('click', async () => { if (!confirmer(dlg.querySelector('[data-sst-suppr]'))) return; if (await ecrire(sb.from('sst_demandes').delete().eq('id', d.id), `${d.numero} supprimée`)) { dlg.close(); rafraichir(); } });
    dlg.querySelector('[data-sst-voir-action]')?.addEventListener('click', () => { const a = parId(S.actions, d.action_id); if (a) { dlg.close(); c.ouvrirAction(a); } });
  }
  // Suppression en deux clics (pas de boîte confirm()).
  function confirmer(b) { if (b.dataset.sur) return true; b.dataset.sur = '1'; b.textContent = 'Confirmer la suppression'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sur; b.textContent = 'Supprimer'; } }, 4000); return false; }

  /* ================= Enquêtes ================= */
  function ligneEnquete(e) {
    const G = GRAV[e.gravite] || GRAV.quasi, St = ENQ_ST[e.statut] || ENQ_ST.ouverte, mcs = (S.sstDemandes || []).filter(d => d.source_type === 'enquete' && d.source_id === e.id);
    return `<div class="ligne sst-ligne" data-sst-det="enquete" data-sid="${e.id}"><span></span><div><div class="titre">${tkn(e.numero)} ${esc(e.titre || 'Événement')}</div><div class="meta">${pas(G.l, G.c)}${pas(St.l, St.c)}${e.zone ? `<span>${esc(e.zone)}</span>` : ''}<span>${(e.faits || []).length} faits</span>${mcs.length ? `<span>${mcs.filter(d => !OUVERTE(d)).length}/${mcs.length} mesures réalisées</span>` : ''}</div></div><div class="droite">${fd(e.date_evenement)}</div></div>`;
  }
  function vueEnquetes() {
    const l = [...(S.sstEnquetes || [])].sort((a, b) => (b.date_evenement || '').localeCompare(a.date_evenement || ''));
    return `<div class="outils"><span class="aide">Méthode de l’arbre des causes : on part de ce qui est arrivé et on remonte les faits.</span><span class="sst-ressort"></span><button class="btn primaire" data-sst-act="nouv-enquete">＋ Déclarer un événement</button></div>`
      + bloc('Événements et enquêtes', l.length, l.length ? l.map(ligneEnquete).join('') : vide('Aucun événement déclaré. Déclare ici tout accident, incident ou quasi-accident.'));
  }
  function vueEnquete(id) {
    const e = parId(S.sstEnquetes || [], id); const retour = `<div class="outils"><button class="btn discret" data-sst-retour="enquetes">‹ Enquêtes</button></div>`;
    if (!e) return retour + vide('Enquête introuvable.');
    const G = GRAV[e.gravite] || GRAV.quasi, St = ENQ_ST[e.statut] || ENQ_ST.ouverte, mcs = (S.sstDemandes || []).filter(d => d.source_type === 'enquete' && d.source_id === e.id);
    return retour + `<div class="entete-vue"><div><h1>${tkn(e.numero)} ${esc(e.titre || 'Événement')}</h1><p class="sous-titre">${pas(G.l, G.c)} ${pas(St.l, St.c)} · ${fd(e.date_evenement)}${e.heure ? ', ' + hh(e.heure) : ''}</p></div>
      <div class="boutons"><button class="btn" data-sst-act="imprimer-enquete" data-id="${e.id}">Imprimer / PDF</button><button class="btn danger" data-sst-act="suppr-enquete" data-id="${e.id}">Supprimer</button><button class="btn" data-sst-act="nouv-demande" data-type="mesure" data-source="enquete" data-source-id="${e.id}">＋ Mesure corrective</button><button class="btn primaire" data-sst-act="modif-enquete" data-id="${e.id}">Poursuivre l’enquête</button></div></div>
      ${e.gravite === 'aaa' ? `<div class="bloc signal"><div class="vide">Accident avec arrêt : l’employeur doit transmettre l’avis de l’employeur à l’organisme de santé et sécurité dans les délais applicables.</div></div>` : ''}
      <div class="sst-fiche"><div class="sst-pile">
        ${bloc('Arbre des causes', (e.faits || []).length, (e.faits || []).length > 1 ? `${legendeArbre()}<div class="sst-arbre-boite">${arbreSVG(e.faits)}</div>` : vide('Aucun fait relié. Ouvre « Poursuivre l’enquête » pour construire l’arbre en partant de ce qui est arrivé.'))}
        ${bloc('Mesures correctives', mcs.length, mcs.length ? mcs.map(ligneDemande).join('') : vide('Aucune mesure. Vise d’abord l’élimination du danger, puis les contrôles d’ingénierie.'))}
        ${e.conclusion ? bloc('Conclusion', null, `<p class="sst-texte">${esc(e.conclusion)}</p>`) : ''}
      </div>
      ${bloc('Déclaration', null, `<dl class="sst-def"><dt>Secteur</dt><dd>${esc(e.zone || '—')}</dd><dt>Lieu précis</dt><dd>${esc(e.lieu || '—')}</dd><dt>Personne(s) impliquée(s)</dt><dd>${liensP(e.personne_ids)}</dd><dt>Poste / tâche</dt><dd>${esc(e.poste || '—')}</dd><dt>Siège de la lésion</dt><dd>${esc(e.siege || '—')}</dd><dt>Nature de la lésion</dt><dd>${esc(e.nature || '—')}</dd>${e.produit ? `<dt>N° de produit</dt><dd>${esc(e.produit)}</dd>` : ''}<dt>Jours perdus</dt><dd>${e.jours_perdus ?? '—'}</dd><dt>Témoins</dt><dd>${liensP(e.temoin_ids)}</dd><dt>Enquêteurs</dt><dd>${liensP(e.enqueteur_ids)}</dd></dl>${e.description ? `<p class="sst-texte" style="padding:0 14px 14px">${esc(e.description)}</p>` : ''}`)}</div>`;
  }
  const legendeArbre = () => `<div class="sst-legende"><span><i class="fin"></i>Ce qui est arrivé</span><span><i class="inh"></i>Différent de d’habitude</span><span><i></i>Comme d’habitude</span><span class="aide">Les causes à gauche → ce qui est arrivé à droite</span></div>`;
  function couper(t, n) { const w = String(t || '').split(/\s+/); const l = []; let cur = ''; for (const x of w) { if ((cur + ' ' + x).trim().length > n) { if (cur) l.push(cur); cur = x; } else cur = (cur + ' ' + x).trim(); } if (cur) l.push(cur); if (l.length > 4) { l.length = 4; l[3] = l[3].slice(0, n - 1) + '…'; } return l.length ? l : ['—']; }
  function arbreSVG(faits) {
    const par = {}; faits.forEach((f, i) => { par[f.id] = { ...f, n: i + 1 }; });
    let racines = faits.filter(f => f.final).map(f => f.id);
    if (!racines.length) { const cause = new Set(); faits.forEach(f => (f.causes || []).forEach(x => cause.add(x))); racines = faits.filter(f => !cause.has(f.id)).map(f => f.id); }
    const prof = {}; const dfs = (id, d, pile) => { if (!par[id] || pile.has(id)) return; prof[id] = Math.max(prof[id] ?? -1, d); const ns = new Set(pile); ns.add(id); (par[id].causes || []).forEach(x => dfs(x, d + 1, ns)); };
    racines.forEach(r => dfs(r, 0, new Set())); faits.forEach(f => { if (prof[f.id] === undefined) prof[f.id] = 0; });
    const maxP = Math.max(0, ...Object.values(prof)), BW = 200, BH = 74, GX = 60, GY = 14, P = 16;
    const y = {}; let rang = 0; const place = new Set();
    const placer = (id, pile) => { if (place.has(id) || pile.has(id)) return y[id]; const ns = new Set(pile); ns.add(id); const cs = (par[id].causes || []).filter(x => par[x] && !place.has(x) && prof[x] > prof[id]); const ys = cs.map(x => placer(x, ns)).filter(v => v !== undefined); place.add(id); y[id] = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : (rang++) * (BH + GY); return y[id]; };
    racines.forEach(r => placer(r, new Set())); faits.forEach(f => { if (!place.has(f.id)) placer(f.id, new Set()); });
    for (let d = 0; d <= maxP; d++) { const col = faits.filter(f => prof[f.id] === d).sort((a, b) => y[a.id] - y[b.id]); for (let k = 1; k < col.length; k++) { const min = y[col[k - 1].id] + BH + GY; if (y[col[k].id] < min) y[col[k].id] = min; } }
    const X = id => P + (maxP - prof[id]) * (BW + GX), Y = id => P + y[id];
    const H = P * 2 + Math.max(BH, ...faits.map(f => y[f.id] + BH)), W = P * 2 + (maxP + 1) * BW + maxP * GX;
    let liens = '', boites = '';
    faits.forEach(f => (f.causes || []).forEach(x => { if (!par[x]) return; const x1 = X(x) + BW, y1 = Y(x) + BH / 2, x2 = X(f.id), y2 = Y(f.id) + BH / 2, mx = x1 + (x2 - x1) / 2; liens += `<path class="lien" d="M${x1} ${y1} H${mx} V${y2} H${x2 - 6}" marker-end="url(#sstFl)"/>`; }));
    faits.forEach(f => { const b = par[f.id]; const cls = f.final ? ' fin' : f.type === 'inhabituel' ? ' inh' : '';
      boites += `<g class="noeud${cls}" transform="translate(${X(f.id)},${Y(f.id)})"><rect width="${BW}" height="${BH}" rx="${f.type === 'permanent' && !f.final ? 12 : 1}"/><text class="id" x="8" y="14">F${b.n}${f.final ? ' · ARRIVÉ' : f.type === 'inhabituel' ? ' · INHABITUEL' : f.type === 'permanent' ? ' · HABITUEL' : ''}</text>${couper(f.texte, 30).map((l, k) => `<text x="8" y="${30 + k * 13}">${esc(l)}</text>`).join('')}</g>`; });
    return `<svg class="sst-arbre-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Arbre des causes"><defs><marker id="sstFl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z"/></marker></defs>${liens}${boites}</svg>`;
  }
  function titreAuto(e) {
    const maj = t => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
    let base = e.nature ? (e.siege ? `${maj(e.nature)} (${e.siege})` : maj(e.nature)) : '';
    if (!base && e.description) { const d = e.description.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/)[0]; base = d.length > 70 ? d.slice(0, 67).replace(/\s+\S*$/, '') + '…' : d; }
    if (!base) base = GRAV[e.gravite]?.l || 'Événement';
    const z = e.zone || e.lieu; return z ? `${base} · ${z}` : base;
  }
  function ouvrirEnquete(e0) {
    const nouveau = !e0;
    const st = e0 ? JSON.parse(JSON.stringify(e0)) : { date_evenement: aujourdhui(), heure: '', gravite: 'quasi', zone: '', lieu: '', personne_ids: [], poste: '', siege: '', nature: '', produit: '', temoin_ids: [], enqueteur_ids: moiId() ? [moiId()] : [], jours_perdus: null, description: '', faits: [], statut: 'ouverte', conclusion: '', titre: '', titre_auto: true };
    st.faits = st.faits || [];
    let onglet = nouveau ? 'decl' : 'faits';
    const dlg = dialogue(`<form class="sst-large"><div class="tete-d"><h2>${nouveau ? 'Déclarer un événement' : `Enquête ${esc(st.numero)}`}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps sst-corps-bloc">
        <div class="onglets" role="tablist">${[['decl', '1 · Déclaration'], ['faits', '2 · Faits et arbre'], ['clot', '3 · Conclusion']].map(([k, l]) => `<button type="button" data-sst-tab="${k}">${l}</button>`).join('')}</div>
        <div data-sst-zone="decl" class="sst-grille2">
          <label class="champ"><span>Date</span><input type="date" name="date_evenement" required value="${esc(st.date_evenement)}" max="${aujourdhui()}"></label>
          <label class="champ"><span>Heure</span><input type="time" name="heure" value="${esc((st.heure || '').slice(0, 5))}"></label>
          <label class="champ"><span>Gravité</span><select name="gravite">${Object.entries(GRAV).map(([k, g]) => `<option value="${k}" ${k === st.gravite ? 'selected' : ''}>${g.l}</option>`).join('')}</select></label>
          <label class="champ"><span>Secteur</span><select name="zone">${optSecteurs(st.zone)}</select></label>
          <label class="champ large"><span>Lieu précis</span><input name="lieu" value="${esc(st.lieu || '')}" placeholder="Allée, porte, poste de travail"></label>
          <div class="champ large"><span>Personne(s) impliquée(s)</span>${choixPersonnes('personne_ids', st.personne_ids)}</div>
          <label class="champ"><span>Poste / tâche en cours</span><input name="poste" value="${esc(st.poste || '')}"></label>
          <label class="champ"><span>N° de produit (si applicable)</span><input name="produit" value="${esc(st.produit || '')}"></label>
          <label class="champ"><span>Siège de la lésion</span><input name="siege" value="${esc(st.siege || '')}" placeholder="Main gauche, dos…"></label>
          <label class="champ"><span>Nature de la lésion</span><input name="nature" value="${esc(st.nature || '')}" placeholder="Coupure, entorse…"></label>
          <label class="champ"><span>Jours perdus</span><input type="number" min="0" name="jours_perdus" value="${esc(st.jours_perdus ?? '')}"></label>
          <div class="champ large"><span>Témoins</span>${choixPersonnes('temoin_ids', st.temoin_ids)}</div>
          <div class="champ large"><span>Enquêteurs (employeur et travailleurs)</span>${choixPersonnes('enqueteur_ids', st.enqueteur_ids)}</div>
          <label class="champ large"><span>Description de l’événement</span><textarea name="description" placeholder="Ce qui s’est passé, de façon factuelle, sans jugement">${esc(st.description || '')}</textarea></label>
        </div>
        <div data-sst-zone="faits" class="sst-faits">
          <details class="sst-guide" ${st.faits.length ? '' : 'open'}><summary>Comment remplir l’arbre des causes? <span class="aide">(2 minutes à lire)</span></summary>
            <ol><li><b>On part de la fin</b> : ce qui est arrivé (la blessure ou le dommage).</li><li><b>On remonte</b> en se demandant : « Qu’est-ce qu’il a fallu pour que ça arrive? ». Souvent plusieurs réponses : une par case.</li><li><b>Pour chaque réponse</b> : « Est-ce que c’était différent de d’habitude? ». Les choses inhabituelles sont souvent celles à corriger.</li><li>On recommence <b>jusqu’à ce qu’on ne trouve plus rien d’utile</b>. Trois ou quatre niveaux suffisent généralement.</li></ol>
            <p class="aide">Écris ce qu’on a vu ou vérifié, pas une opinion : ✓ « La lame du couteau était sortie » · ✗ « L’employé a été négligent ». On cherche ce qui a mené à l’événement, pas un coupable.</p></details>
          <div class="sst-fprog" data-sst-fprog></div><div data-sst-flist></div>
          <details class="sst-guide"><summary>Voir l’arbre dessiné</summary>${legendeArbre()}<div class="sst-arbre-boite" data-sst-farbre></div></details>
        </div>
        <div data-sst-zone="clot" class="sst-grille2">
          <label class="champ"><span>Statut de l’enquête</span><select name="statut">${Object.entries(ENQ_ST).map(([k, x]) => `<option value="${k}" ${k === st.statut ? 'selected' : ''}>${x.l}</option>`).join('')}</select></label>
          <label class="champ"><span>Titre</span><input name="titre" value="${esc(st.titre_auto ? '' : st.titre || '')}" placeholder="Vide : composé automatiquement"></label>
          <label class="champ large"><span>Conclusion et facteurs clés</span><textarea name="conclusion" placeholder="Synthèse des causes déterminantes retenues">${esc(st.conclusion || '')}</textarea><small class="aide">Les mesures correctives s’ajoutent depuis la fiche de l’enquête.</small></label>
        </div>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`,
    async fd => {
      const v = k => (fd.get(k) || '').trim();
      const ligne = { date_evenement: fd.get('date_evenement'), heure: fd.get('heure') || null, gravite: fd.get('gravite'), zone: fd.get('zone') || null, lieu: v('lieu') || null,
        personne_ids: await lirePersonnes(fd, 'personne_ids'), poste: v('poste') || null, produit: v('produit') || null, siege: v('siege') || null, nature: v('nature') || null,
        jours_perdus: fd.get('jours_perdus') === '' ? null : +fd.get('jours_perdus'), temoin_ids: await lirePersonnes(fd, 'temoin_ids'), enqueteur_ids: await lirePersonnes(fd, 'enqueteur_ids'),
        description: v('description') || null, statut: fd.get('statut'), conclusion: v('conclusion') || null,
        faits: st.faits.filter(f => f.texte.trim()).map(f => ({ ...f, texte: f.texte.trim() })) };
      const titre = v('titre'); ligne.titre_auto = !titre; ligne.titre = titre || titreAuto(ligne);
      if (ligne.statut === 'fermee' && !ligne.conclusion) { montrer('clot'); toast('Rédige une conclusion avant de fermer l’enquête.'); return false; }
      if (nouveau && ligne.faits.length && ligne.statut === 'ouverte') ligne.statut = 'analyse';
      if (nouveau) { const r = await ecrire(sb.from('sst_enquetes').insert(ligne).select('id,numero').single()); if (!r) return false; toast(`${r.numero} déclarée`); dlg.close(); await rafraichir(); aller('enquetes', { k: 'enquete', id: r.id }); return false; }
      if (!await ecrire(sb.from('sst_enquetes').update(ligne).eq('id', st.id), 'Enquête enregistrée')) return false;
      rafraichir();
    });
    brancherChoix(dlg);
    const montrer = k => { onglet = k; dlg.querySelectorAll('[data-sst-zone]').forEach(z => { z.hidden = z.dataset.sstZone !== k; }); dlg.querySelectorAll('[data-sst-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.sstTab === k)); if (k === 'faits') dessinerFaits(); };
    dlg.querySelectorAll('[data-sst-tab]').forEach(b => b.onclick = () => montrer(b.dataset.sstTab));
    // ---- Faits et arbre : construction guidée, en partant de la fin ----
    const fait = id => st.faits.find(f => f.id === id);
    const parents = id => st.faits.filter(f => (f.causes || []).includes(id));
    const racines = () => { const fin = st.faits.filter(f => f.final); if (fin.length) return fin; const c2 = new Set(st.faits.flatMap(f => f.causes || [])); return st.faits.filter(f => !c2.has(f.id)).slice(0, 1); };
    const atteints = () => { const s = new Set(); const go = id => { if (s.has(id) || !fait(id)) return; s.add(id); (fait(id).causes || []).forEach(go); }; racines().forEach(r => go(r.id)); return s; };
    const court = t => { t = String(t || '').trim() || 'ce fait'; return t.length > 70 ? t.slice(0, 67) + '…' : t; };
    const suggere = () => { const n = (dlg.querySelector('[name=nature]')?.value || '').trim(), s = (dlg.querySelector('[name=siege]')?.value || '').trim(); return n ? n.charAt(0).toUpperCase() + n.slice(1) + (s ? ` — ${s}` : '') : ''; };
    const noeud = (f, vus) => {
      if (vus.has(f.id)) return `<div class="sst-noeud again"><span class="aide">↺ Même fait que plus haut : « ${esc(court(f.texte))} »</span></div>`;
      vus.add(f.id);
      const enf = (f.causes || []).map(fait).filter(Boolean), autres = st.faits.filter(g => g.id !== f.id && !(f.causes || []).includes(g.id) && !g.final);
      return `<div class="sst-noeud ${f.final ? 'fin' : ''}"><div class="sst-ncarte">
        <div class="aide">${f.final ? '<b>Ce qui est arrivé</b> (la blessure ou le dommage)' : '<b>Il a fallu…</b>'}</div>
        <textarea data-ftxt="${f.id}" rows="2" placeholder="${f.final ? 'Ex. Coupure à l’index gauche' : 'Ex. La lame du couteau était sortie'}">${esc(f.texte)}</textarea>
        ${f.final ? '' : `<div class="sst-ligne-b"><span class="aide">Différent de d’habitude?</span><span class="onglets"><button type="button" data-ftype="${f.id}" data-v="inhabituel" aria-pressed="${f.type === 'inhabituel'}">Oui, inhabituel</button><button type="button" data-ftype="${f.id}" data-v="permanent" aria-pressed="${f.type === 'permanent'}">Non, toujours comme ça</button></span></div>`}
        <div class="sst-ligne-b"><button type="button" class="btn" data-fajout="${f.id}">＋ Qu’est-ce qu’il a fallu pour ça?</button>
          ${autres.length ? `<select data-flien="${f.id}"><option value="">Relier à un fait déjà noté…</option>${autres.map(g => `<option value="${g.id}">${esc(court(g.texte))}</option>`).join('')}</select>` : ''}
          ${f.final && st.faits.length > 1 ? '' : `<button type="button" class="btn discret" data-fsuppr="${f.id}">Retirer</button>`}</div>
      </div>${enf.length ? `<div class="sst-enfants"><div class="aide">Pour que « ${esc(court(f.texte))} » arrive, il a fallu :</div>${enf.map(k => noeud(k, vus)).join('')}</div>` : ''}</div>`;
    };
    const arbre = () => { const z = dlg.querySelector('[data-sst-farbre]'); if (z) z.innerHTML = st.faits.length > 1 ? arbreSVG(st.faits) : '<p class="aide">L’arbre se dessine ici au fur et à mesure.</p>'; };
    const liste = dlg.querySelector('[data-sst-flist]');
    function dessinerFaits() {
      if (!st.faits.length) {
        liste.innerHTML = `<div class="sst-ncarte"><b>Étape 1 — Qu’est-ce qui est arrivé à la fin?</b><span class="aide">La blessure ou le dommage, en quelques mots.</span><div class="sst-ligne-b"><input data-ffin value="${esc(suggere())}" placeholder="Ex. Coupure à l’index gauche"><button type="button" class="btn primaire" data-fdebut>Commencer l’arbre</button></div></div>`;
        dlg.querySelector('[data-sst-fprog]').innerHTML = ''; arbre(); return;
      }
      const vus = new Set(), R = atteints(), orph = st.faits.filter(f => !R.has(f.id));
      liste.innerHTML = racines().map(r => noeud(r, vus)).join('') + (orph.length ? `<div class="sst-ncarte"><b>Faits pas encore reliés</b>${orph.map(f => `<div class="sst-ligne-b"><span>${esc(court(f.texte))}</span><select data-forph="${f.id}"><option value="">C’est une cause de…</option>${st.faits.filter(g => g.id !== f.id && R.has(g.id)).map(g => `<option value="${g.id}">${esc(court(g.texte))}</option>`).join('')}</select><button type="button" class="btn discret" data-fsuppr="${f.id}">Retirer</button></div>`).join('')}</div>` : '');
      const cs = st.faits.filter(f => !f.final), q = cs.filter(f => !f.type).length;
      dlg.querySelector('[data-sst-fprog]').innerHTML = cs.length ? `<span>${cs.length} cause(s)</span><span>${cs.filter(f => f.type === 'inhabituel').length} inhabituelle(s)</span>${q ? `<span class="rouge">${q} sans réponse à « différent de d’habitude? »</span>` : ''}<span>${cs.filter(f => !(f.causes || []).length).length} point(s) de départ</span>` : '<span>Étape 2 — « Qu’est-ce qu’il a fallu pour ça? » sous ce qui est arrivé.</span>';
      arbre();
    }
    const ajouter = pid => { const p = fait(pid); const n = { id: uid(), texte: '', type: '', causes: [], final: false }; st.faits.push(n); p.causes = [...(p.causes || []), n.id]; dessinerFaits(); const t = liste.querySelector(`[data-ftxt="${n.id}"]`); if (t) { t.focus(); t.scrollIntoView({ block: 'center' }); } };
    const retirer = id => { const f = fait(id); if (!f) return; const enf = f.causes || []; st.faits = st.faits.filter(x => x.id !== id); st.faits.forEach(x => { x.causes = (x.causes || []).filter(y => y !== id); }); const par = parents(id); enf.forEach(k => { if (!st.faits.some(x => (x.causes || []).includes(k)) && par[0]) par[0].causes.push(k); }); dessinerFaits(); };
    liste.addEventListener('input', ev => { const id = ev.target.dataset.ftxt; if (id) { const f = fait(id); if (f) f.texte = ev.target.value; clearTimeout(arbre.t); arbre.t = setTimeout(arbre, 400); } });
    liste.addEventListener('change', ev => { const t = ev.target;
      if (t.dataset.flien && t.value) { const f = fait(t.dataset.flien); f.causes = [...(f.causes || []), t.value]; dessinerFaits(); }
      if (t.dataset.forph && t.value) { const p = fait(t.value); p.causes = [...(p.causes || []), t.dataset.forph]; dessinerFaits(); } });
    liste.addEventListener('click', ev => {
      if (ev.target.closest('[data-fdebut]')) { const t = liste.querySelector('[data-ffin]').value.trim(); if (!t) { toast('Décris ce qui est arrivé.'); return; } st.faits.push({ id: uid(), texte: t, type: '', causes: [], final: true }); dessinerFaits(); ajouter(st.faits[0].id); return; }
      const a = ev.target.closest('[data-fajout]'); if (a) { ajouter(a.dataset.fajout); return; }
      const ty = ev.target.closest('[data-ftype]'); if (ty) { const f = fait(ty.dataset.ftype); f.type = f.type === ty.dataset.v ? '' : ty.dataset.v; dessinerFaits(); return; }
      const s = ev.target.closest('[data-fsuppr]'); if (s) retirer(s.dataset.fsuppr);
    });
    montrer(onglet);
  }
  function imprimerEnquete(e) {
    const G = GRAV[e.gravite] || GRAV.quasi, mcs = (S.sstDemandes || []).filter(d => d.source_type === 'enquete' && d.source_id === e.id);
    imprimer(`${e.numero} · ${e.titre || 'Événement'}`, `<h1>${esc(e.numero)} · ${esc(e.titre || 'Événement')}</h1><p>${esc(G.l)} · ${esc(ENQ_ST[e.statut]?.l || '')} · ${fd(e.date_evenement)}${e.heure ? ', ' + hh(e.heure) : ''}</p>
      <h2>Déclaration</h2><table><tr><th>Secteur</th><td>${esc(e.zone || '—')}</td></tr><tr><th>Lieu précis</th><td>${esc(e.lieu || '—')}</td></tr><tr><th>Personne(s) impliquée(s)</th><td>${esc(noms(e.personne_ids))}</td></tr><tr><th>Poste / tâche</th><td>${esc(e.poste || '—')}</td></tr><tr><th>Siège / nature de la lésion</th><td>${esc([e.siege, e.nature].filter(Boolean).join(' · ') || '—')}</td></tr><tr><th>Jours perdus</th><td>${e.jours_perdus ?? '—'}</td></tr><tr><th>Témoins</th><td>${esc(noms(e.temoin_ids))}</td></tr><tr><th>Enquêteurs</th><td>${esc(noms(e.enqueteur_ids))}</td></tr></table>
      ${e.description ? `<h2>Description</h2><p>${esc(e.description)}</p>` : ''}
      ${(e.faits || []).length > 1 ? `<h2>Arbre des causes</h2><div class="arbre">${arbreSVG(e.faits)}</div>` : ''}
      <h2>Mesures correctives</h2>${mcs.length ? `<table><tr><th>N°</th><th>Mesure</th><th>Responsable</th><th>Échéance</th><th>Statut</th></tr>${mcs.map(d => `<tr><td>${esc(d.numero)}</td><td>${esc(d.titre)}</td><td>${esc(nomP(d.responsable_id))}</td><td>${fd(d.echeance)}</td><td>${esc(DST[d.statut]?.l || '')}</td></tr>`).join('')}</table>` : '<p>Aucune.</p>'}
      ${e.conclusion ? `<h2>Conclusion</h2><p>${esc(e.conclusion)}</p>` : ''}`);
  }
  // Document imprimable (ou PDF) dans une nouvelle fenêtre, sobre, sans thème.
  function imprimer(titre, corps) {
    const w = window.open('', '_blank'); if (!w) { toast('Fenêtre bloquée : autorise les fenêtres surgissantes pour imprimer.'); return; }
    w.document.write(`<!doctype html><html lang="fr-CA"><head><meta charset="utf-8"><title>${esc(titre)}</title><style>
      body{font:12.5px/1.45 "Segoe UI",system-ui,sans-serif;color:#111;margin:24px 32px}h1{font-size:19px;margin:0 0 4px}h2{font-size:14px;margin:18px 0 6px;border-bottom:1px solid #999;padding-bottom:2px}
      table{border-collapse:collapse;width:100%;margin:4px 0}th,td{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f1f1f1;width:28%}
      p{margin:4px 0;white-space:pre-wrap}ul,ol{margin:4px 0;padding-left:20px}.arbre svg{max-width:100%;height:auto}.arbre rect{fill:#fff;stroke:#555}.arbre .fin rect{stroke:#c00;stroke-width:2}.arbre .inh rect{fill:#fff6d6}.arbre text{font:10px sans-serif;fill:#111}.arbre .id{font-weight:700;fill:#555}.arbre .lien{fill:none;stroke:#777}.arbre marker path{fill:#777}
      @media print{body{margin:0}}</style></head><body>${corps}<script>setTimeout(()=>print(),300)<\/script></body></html>`);
    w.document.close();
  }

  /* ================= Cadenassage ================= */
  const fiches = () => [...(S.sstFiches || [])].sort((a, b) => (a.actif === false) - (b.actif === false) || (a.equipement || '').localeCompare(b.equipement || '', 'fr'));
  function ligneCad(x) {
    const enc = x.statut !== 'termine', long = enc && heuresDepuis(x.debut) >= 24;
    return `<div class="ligne sst-ligne" data-sst-det="cad" data-sid="${x.id}"><span></span><div><div class="titre">${tkn(x.numero)} ${esc(x.equipement)}</div><div class="meta">${enc ? pas(`En cours · ${cadPoses(x).length} cadenas`, long ? 'crit' : 'att') : pas('Terminé', 'ok')}${x.secteur ? `<span>${esc(x.secteur)}</span>` : ''}<span>${esc(x.motif || '')}</span><span>${(x.cadenas || []).length} intervenant(s)</span>${x.responsable_id ? `<span>→ ${esc(nomP(x.responsable_id))}</span>` : ''}</div></div><div class="droite">${fdt(x.debut)}</div></div>`;
  }
  function vueCadenassage() {
    const f = F(), sous = ['cours', 'registre', 'fiches'].includes(f.sstCad) ? f.sstCad : 'cours', q = (f.sstCq || '').toLowerCase();
    const cours = cadEnCours(), mois = aujourdhui().slice(0, 7), aReviser = (S.sstFiches || []).filter(x => x.actif !== false && x.revise && ecart(x.revise, aujourdhui()) > 365).length;
    const kpis = `<div class="sst-kpis quatre"><div class="sst-kpi ${cours.length ? 'att' : 'ok'}"><span>Cadenassages en cours</span><strong>${cours.length}</strong><small>${cours.reduce((n, x) => n + cadPoses(x).length, 0)} cadenas posé(s)</small></div><div class="sst-kpi ${cours.filter(x => heuresDepuis(x.debut) >= 24).length ? 'crit' : 'ok'}"><span>En cours depuis 24 h ou plus</span><strong>${cours.filter(x => heuresDepuis(x.debut) >= 24).length}</strong></div><div class="sst-kpi"><span>Ce mois-ci</span><strong>${(S.sstCads || []).filter(x => (x.debut || '').startsWith(mois)).length}</strong></div><div class="sst-kpi ${aReviser ? 'att' : ''}"><span>Fiches actives</span><strong>${(S.sstFiches || []).filter(x => x.actif !== false).length}</strong><small>${aReviser} à réviser (plus d’un an)</small></div></div>`;
    const tete = `<div class="outils">${onglets('sstCad', [['cours', 'En cours', cours.length], ['registre', 'Registre'], ['fiches', 'Fiches']], sous)}${sous === 'registre' ? `<input type="search" id="sstCq" placeholder="Équipement, personne, n° de cadenas…" value="${esc(f.sstCq || '')}"><button class="btn" data-sst-act="export-cad">Exporter (CSV)</button>` : ''}<span class="sst-ressort"></span>${sous === 'fiches' ? '<button class="btn" data-sst-act="nouv-fiche">＋ Nouvelle fiche</button>' : ''}<button class="btn primaire" data-sst-act="nouv-cad">＋ Nouveau cadenassage</button></div>`;
    if (sous === 'fiches') { const l = fiches(); return kpis + tete + bloc('Fiches de cadenassage', l.length, l.length ? `<div class="sst-defile"><table class="sst-table"><thead><tr><th>Équipement</th><th>Code</th><th>Secteur</th><th>Sources d’énergie</th><th>Points</th><th>Révisée le</th><th>Utilisations</th></tr></thead><tbody>${l.map(x => `<tr class="cliquable ${x.actif === false ? 'pale' : ''}" data-sst-act="modif-fiche" data-id="${x.id}"><td><b>${esc(x.equipement)}</b></td><td class="n">${esc(x.code || '—')}</td><td>${esc(x.secteur || '—')}</td><td>${(x.energies || []).map(e => esc(ENERGIES[e] || e)).join(', ') || '—'}</td><td class="n">${(x.points || []).length}</td><td class="n">${x.revise ? fd(x.revise) : '—'}${x.revise && ecart(x.revise, aujourdhui()) > 365 ? ' ' + pas('À réviser', 'att') : ''}</td><td class="n">${(S.sstCads || []).filter(k => k.fiche_id === x.id).length}</td></tr>`).join('')}</tbody></table></div>` : vide('Une fiche décrit, pour un équipement, les sources d’énergie, les points de coupure à cadenasser et les étapes. Elle se présente quand on cadenasse cet équipement.')) + '<p class="aide">Révise chaque fiche au moins une fois par an et après toute modification de l’équipement.</p>'; }
    let l = sous === 'cours' ? cours : [...(S.sstCads || [])];
    if (sous === 'registre' && q) l = l.filter(x => [x.numero, x.equipement, x.secteur, x.motif, nomP(x.responsable_id), (x.cadenas || []).map(k => k.nom + ' ' + k.numero).join(' ')].join(' ').toLowerCase().includes(q));
    l.sort((a, b) => (a.statut === 'termine') - (b.statut === 'termine') || (b.debut || '').localeCompare(a.debut || ''));
    return kpis + tete + bloc(sous === 'cours' ? 'Cadenassages en cours' : 'Registre', l.length, l.length ? l.map(ligneCad).join('') : vide(sous === 'cours' ? 'Aucun cadenassage en cours.' : 'Registre vide. Chaque cadenassage y est inscrit : équipement, intervenants et numéros de cadenas, vérification de l’absence d’énergie, retrait et remise en service.'));
  }
  function ouvrirFiche(x0) {
    const nouveau = !x0, x = x0 || { equipement: '', code: '', secteur: '', energies: [], points: [], etapes: '', epi: '', revise: aujourdhui(), actif: true };
    const dlg = dialogue(`<form><div class="tete-d"><h2>${nouveau ? 'Nouvelle fiche de cadenassage' : 'Fiche · ' + esc(x.equipement)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Équipement</span><input name="equipement" required value="${esc(x.equipement)}" placeholder="Ex. Convoyeur de la zone d’expédition" ${nouveau ? 'autofocus' : ''}></label>
        <label class="champ"><span>Code / n° d’équipement</span><input name="code" value="${esc(x.code || '')}"></label>
        <label class="champ"><span>Secteur</span><select name="secteur">${optSecteurs(x.secteur)}</select></label>
        <fieldset class="champ large sst-cases-l"><legend class="aide">Sources d’énergie</legend>${Object.entries(ENERGIES).map(([k, l]) => `<label><input type="checkbox" name="energies" value="${k}" ${(x.energies || []).includes(k) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</fieldset>
        <label class="champ large"><span>Points de coupure à cadenasser (un par ligne)</span><textarea name="points" required style="min-height:100px" placeholder="Ex. Sectionneur principal — panneau P-3, mur nord">${esc((x.points || []).join('\n'))}</textarea></label>
        <label class="champ large"><span>Étapes particulières et vérification de l’absence d’énergie</span><textarea name="etapes">${esc(x.etapes || '')}</textarea></label>
        <label class="champ"><span>EPI requis</span><input name="epi" value="${esc(x.epi || '')}"></label>
        <label class="champ"><span>Révisée le</span><input type="date" name="revise" value="${esc(x.revise || '')}" max="${aujourdhui()}"></label>
        ${nouveau ? '' : `<label class="champ case large"><input type="checkbox" name="inactive" ${x.actif === false ? 'checked' : ''}><span>Désactivée (équipement retiré)</span></label>`}
      </div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn danger gauche" data-sst-suppr>Supprimer</button>'}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`,
    async fd => {
      const ligne = { equipement: fd.get('equipement').trim(), code: (fd.get('code') || '').trim() || null, secteur: fd.get('secteur') || null, energies: fd.getAll('energies'),
        points: (fd.get('points') || '').split('\n').map(s => s.trim()).filter(Boolean), etapes: (fd.get('etapes') || '').trim() || null, epi: (fd.get('epi') || '').trim() || null, revise: fd.get('revise') || null, actif: !fd.get('inactive') };
      if (!ligne.points.length) { toast('Indique au moins un point de coupure.'); return false; }
      if (!await ecrire(nouveau ? sb.from('sst_fiches_cad').insert(ligne) : sb.from('sst_fiches_cad').update(ligne).eq('id', x.id), nouveau ? 'Fiche créée' : 'Fiche enregistrée')) return false;
      rafraichir();
    });
    dlg.querySelector('[data-sst-suppr]')?.addEventListener('click', async ev => {
      const n = (S.sstCads || []).filter(k => k.fiche_id === x.id).length; if (n) { toast(`${n} cadenassage(s) du registre utilisent cette fiche : désactive-la plutôt.`); return; }
      if (!confirmer(ev.currentTarget)) return; if (await ecrire(sb.from('sst_fiches_cad').delete().eq('id', x.id), 'Fiche supprimée')) { dlg.close(); rafraichir(); }
    });
  }
  function ouvrirCadenassage() {
    const fs = fiches().filter(x => x.actif !== false);
    const dlg = dialogue(`<form><div class="tete-d"><h2>Nouveau cadenassage</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Équipement</span><select name="fiche_id"><option value="">— Équipement sans fiche (saisie libre) —</option>${fs.map(x => `<option value="${x.id}">${esc(x.equipement)}${x.code ? ' · ' + esc(x.code) : ''}</option>`).join('')}</select></label>
        <label class="champ large" data-sst-libre><span>Nom de l’équipement</span><input name="equipement" placeholder="Ex. Compacteur à carton"></label>
        <label class="champ"><span>Secteur</span><select name="secteur">${optSecteurs('')}</select></label>
        <label class="champ"><span>Motif</span><select name="motif">${CAD_MOTIF.map(m => `<option>${esc(m)}</option>`).join('')}</select></label>
        <label class="champ large"><span>Travaux à faire</span><input name="travaux" placeholder="Ex. Remplacer la courroie du rouleau #4"></label>
        <label class="champ"><span>Responsable du cadenassage</span>${choixPersonne('responsable_id', moiId())}</label>
        <div class="champ large" data-sst-proc></div>
        <div class="champ large"><span>Cadenas posés (chaque intervenant pose son propre cadenas)</span><div data-sst-gens class="sst-pile-s"></div><button type="button" class="btn" data-sst-ajoutp>＋ Ajouter un intervenant</button></div>
        <label class="champ case large"><input type="checkbox" name="verif"><span><b>Absence d’énergie vérifiée</b> après la pose des cadenas (essai de démarrage, mesure, purge…)</span></label>
        <label class="champ large"><span>Méthode de vérification</span><input name="methode" placeholder="Ex. Essai de démarrage au panneau, tension mesurée à 0 V"></label>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Inscrire au registre</button></div></form>`,
    async fd => {
      const x = parId(S.sstFiches || [], fd.get('fiche_id'));
      const equipement = x ? x.equipement : (fd.get('equipement') || '').trim(); if (!equipement) { toast('Indique l’équipement.'); return false; }
      const points = x ? x.points.map((p, i) => ({ l: p, fait: !!fd.get('pt' + i) })) : (fd.get('points_libres') || '').split('\n').map(s => s.trim()).filter(Boolean).map(l => ({ l, fait: true }));
      if (x && points.some(p => !p.fait)) { toast('Coche chaque point de coupure cadenassé.'); return false; }
      if (!points.length) { toast('Indique au moins un point de coupure.'); return false; }
      const lignes = [...dlg.querySelectorAll('[data-sst-gens] .sst-cad-p')];
      const cad = []; const t = new Date().toISOString();
      for (const l of lignes) { const sel = l.querySelector('select'), nouv = l.querySelector('[data-nouv]'), num = l.querySelector('[data-num]').value.trim();
        let pid = sel.value; if (pid === '__nouvelle') pid = await creerPersonne(nouv.value); if (!pid && !num) continue;
        if (!pid) { toast('Choisis l’intervenant de chaque cadenas.'); return false; } if (!num) { toast('Indique le n° de cadenas de chaque intervenant.'); return false; }
        cad.push({ id: uid(), personne_id: pid, nom: nomP(pid), numero: num, pose: t, retire: null }); }
      if (!cad.length) { toast('Ajoute au moins un intervenant.'); return false; }
      if (!fd.get('verif')) { toast('Confirme la vérification de l’absence d’énergie avant d’inscrire le cadenassage.'); return false; }
      const ligne = { fiche_id: x?.id || null, equipement, code: x?.code || null, secteur: fd.get('secteur') || null, motif: fd.get('motif'), travaux: (fd.get('travaux') || '').trim() || null,
        responsable_id: await lirePersonne(fd, 'responsable_id'), points, cadenas: cad, verif: { fait: true, methode: (fd.get('methode') || '').trim(), le: t }, statut: 'en_cours', debut: t };
      const r = await ecrire(sb.from('sst_cadenassages').insert(ligne).select('id,numero').single()); if (!r) return false;
      toast(`${r.numero} inscrit au registre`); dlg.close(); await rafraichir(); aller('cadenassage', { k: 'cad', id: r.id }); return false;
    });
    brancherChoix(dlg);
    const proc = () => { const x = parId(S.sstFiches || [], dlg.querySelector('[name=fiche_id]').value); dlg.querySelector('[data-sst-libre]').hidden = !!x; if (x?.secteur) dlg.querySelector('[name=secteur]').value = x.secteur;
      dlg.querySelector('[data-sst-proc]').innerHTML = x ? `<span>Procédure · ${esc(x.equipement)}</span>${(x.energies || []).length ? `<div class="sst-ligne-b">${x.energies.map(e => pas(ENERGIES[e] || e, 'att')).join(' ')}</div>` : ''}<div class="sst-cases-l">${x.points.map((p, i) => `<label><input type="checkbox" name="pt${i}"><span>${esc(p)}</span></label>`).join('')}</div>${x.etapes ? `<p class="sst-texte">${esc(x.etapes)}</p>` : ''}${x.epi ? `<p class="aide">EPI : ${esc(x.epi)}</p>` : ''}${x.revise && ecart(x.revise, aujourdhui()) > 365 ? `<p class="rouge">Fiche non révisée depuis plus d’un an (${fd(x.revise)}).</p>` : ''}`
        : `<span>Points de coupure cadenassés (un par ligne)</span><textarea name="points_libres" placeholder="Ex. Sectionneur du panneau P-2"></textarea><small class="aide">Aucune fiche pour cet équipement : pense à en créer une (Cadenassage › Fiches).</small>`; };
    const ligneP = pid => `<div class="sst-cad-p"><select>${`<option value="">— Intervenant —</option>${gens().map(p => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${esc(p.nom)}</option>`).join('')}<option value="__nouvelle">＋ Nouvelle personne…</option>`}</select><input data-nouv placeholder="Nom" hidden><input data-num placeholder="N° de cadenas"><button type="button" class="btn discret" data-retirer aria-label="Retirer">✕</button></div>`;
    const zone = dlg.querySelector('[data-sst-gens]');
    zone.insertAdjacentHTML('beforeend', ligneP(moiId()));
    zone.addEventListener('change', ev => { if (ev.target.tagName === 'SELECT') { const n = ev.target.parentElement.querySelector('[data-nouv]'); n.hidden = ev.target.value !== '__nouvelle'; } });
    zone.addEventListener('click', ev => { const b = ev.target.closest('[data-retirer]'); if (b && zone.children.length > 1) b.parentElement.remove(); });
    dlg.querySelector('[data-sst-ajoutp]').onclick = () => zone.insertAdjacentHTML('beforeend', ligneP(null));
    dlg.querySelector('[name=fiche_id]').onchange = proc; proc();
  }
  function vueCad(id) {
    const x = parId(S.sstCads || [], id); const retour = `<div class="outils"><button class="btn discret" data-sst-retour="cadenassage">‹ Cadenassage</button></div>`;
    if (!x) return retour + vide('Cadenassage introuvable.');
    const enc = x.statut !== 'termine', poses = cadPoses(x), h = heuresDepuis(x.debut);
    return retour + `<div class="entete-vue"><div><h1>${tkn(x.numero)} ${esc(x.equipement)}</h1><p class="sous-titre">${fdt(x.debut)}${x.fin ? ' → ' + fdt(x.fin) : ''} · ${enc ? pas(`En cours · ${poses.length} cadenas posé(s)`, h >= 24 ? 'crit' : 'att') : pas('Terminé', 'ok')}</p></div><div class="boutons"><button class="btn danger" data-sst-act="suppr-cad" data-id="${x.id}">Supprimer</button></div></div>
      ${enc && h >= 24 ? `<div class="bloc signal"><div class="vide">Cadenassage en cours depuis ${h} h. Vérifie qu’il est toujours requis et que chaque intervenant est informé.</div></div>` : ''}
      <div class="sst-fiche"><div class="sst-pile">
      ${bloc('Cadenas', (x.cadenas || []).length, `<div class="sst-defile"><table class="sst-table"><thead><tr><th>Intervenant</th><th>N° cadenas</th><th>Posé</th><th>Retiré</th><th></th></tr></thead><tbody>${(x.cadenas || []).map(k => `<tr><td><b>${k.personne_id ? lienP(k.personne_id) : esc(k.nom)}</b></td><td class="n">${esc(k.numero)}</td><td class="n">${fdt(k.pose)}</td><td>${k.retire ? `<span class="n">${fdt(k.retire)}</span>${k.force ? `<br>${pas('Retrait forcé', 'crit')} <small class="aide">${esc(k.force.motif)} — autorisé par ${esc(k.force.autorise)}</small>` : ''}` : pas('Posé', 'att')}</td><td class="d">${!k.retire && enc ? `<button class="btn" data-sst-act="cad-retirer" data-id="${x.id}" data-k="${k.id}">✓ Retirer</button> <button class="btn discret" data-sst-act="cad-force" data-id="${x.id}" data-k="${k.id}">Retrait forcé…</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`, enc ? `<button class="btn" data-sst-act="cad-ajoutp" data-id="${x.id}">＋ Intervenant</button>` : '')}
      ${enc ? bloc('Fin du cadenassage', null, poses.length ? vide(`Tous les cadenas doivent être retirés avant la remise en service (${poses.length} encore posé(s)).`) : `<div class="sst-pad"><label class="champ case"><input type="checkbox" id="sstRemise"><span><b>Remise en service vérifiée</b> : outils et personnes dégagés, protecteurs remis en place, personnes concernées avisées.</span></label><label class="champ"><span>Notes</span><textarea id="sstCadNotes">${esc(x.notes || '')}</textarea></label><button class="btn primaire" data-sst-act="cad-fin" data-id="${x.id}">✓ Terminer et remettre en service</button></div>`)
        : bloc('Remise en service', null, `<div class="sst-pad">${x.remise ? `Vérifiée ${fdt(x.remise.le)}.` : '—'}${x.notes ? `<p class="sst-texte">${esc(x.notes)}</p>` : ''}</div>`)}
      </div>
      ${bloc('Intervention', null, `<dl class="sst-def"><dt>Secteur</dt><dd>${esc(x.secteur || '—')}</dd><dt>Code</dt><dd>${esc(x.code || '—')}</dd><dt>Motif</dt><dd>${esc(x.motif || '—')}</dd><dt>Responsable</dt><dd>${lienP(x.responsable_id)}</dd><dt>Travaux</dt><dd>${esc(x.travaux || '—')}</dd><dt>Absence d’énergie</dt><dd>${x.verif?.fait ? `Vérifiée ${fdt(x.verif.le)}${x.verif.methode ? ' — ' + esc(x.verif.methode) : ''}` : '—'}</dd></dl><div class="sst-pad"><b>Points de coupure cadenassés</b><ul class="sst-ol">${(x.points || []).map(p => `<li>${esc(p.l)}</li>`).join('')}</ul></div>`)}</div>`;
  }
  async function majCadenas(x, mut, msg) { const cad = (x.cadenas || []).map(k => ({ ...k })); mut(cad); if (await ecrire(sb.from('sst_cadenassages').update({ cadenas: cad }).eq('id', x.id), msg)) rafraichir(); }
  function retraitForce(x, k) {
    const d = dialogue(`<form><div class="tete-d"><h2>Retrait forcé · cadenas ${esc(k.numero)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><p class="champ large rouge">${esc(k.nom)} : seulement si la personne est absente et injoignable, après s’être assuré qu’elle n’est pas dans la zone dangereuse, selon la procédure de l’entreprise.</p>
      <label class="champ large"><span>Motif et vérifications faites</span><textarea name="motif" required minlength="5"></textarea></label>
      <label class="champ large"><span>Autorisé par</span>${choixPersonne('autorise', null, { requis: true })}</label></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn danger">Confirmer le retrait forcé</button></div></form>`,
    async fd => { const aut = await lirePersonne(fd, 'autorise'); if (!aut) return false; const t = new Date().toISOString();
      await majCadenas(x, L => { const y = L.find(z => z.id === k.id); y.retire = t; y.force = { motif: fd.get('motif').trim(), autorise: nomP(aut), autorise_id: aut, le: t }; }, 'Retrait forcé inscrit au registre'); });
    brancherChoix(d);
  }
  function ajoutIntervenant(x) {
    const d = dialogue(`<form><div class="tete-d"><h2>Ajouter un intervenant</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><label class="champ"><span>Intervenant</span>${choixPersonne('pid', null, { requis: true })}</label><label class="champ"><span>N° de cadenas</span><input name="numero" required></label></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Ajouter</button></div></form>`,
    async fd => { const pid = await lirePersonne(fd, 'pid'); if (!pid) return false; const num = fd.get('numero').trim();
      await majCadenas(x, L => L.push({ id: uid(), personne_id: pid, nom: nomP(pid), numero: num, pose: new Date().toISOString(), retire: null }), `Cadenas ${num} ajouté`); });
    brancherChoix(d);
  }
  function exporterCad() {
    const fx = v => v ? fdt(v) : '';
    const L = [['N°', 'Équipement', 'Code', 'Secteur', 'Motif', 'Travaux', 'Responsable', 'Début', 'Fin', 'Statut', 'Intervenant', 'N° cadenas', 'Posé', 'Retiré', 'Retrait forcé', 'Vérification énergie', 'Remise en service']];
    [...(S.sstCads || [])].sort((a, b) => (b.debut || '').localeCompare(a.debut || '')).forEach(x => ((x.cadenas || []).length ? x.cadenas : [{}]).forEach(k => L.push([x.numero, x.equipement, x.code || '', x.secteur || '', x.motif || '', x.travaux || '', nomP(x.responsable_id), fx(x.debut), fx(x.fin), x.statut === 'termine' ? 'Terminé' : 'En cours', k.nom || '', k.numero || '', fx(k.pose), fx(k.retire), k.force ? `${k.force.motif} (autorisé par ${k.force.autorise})` : '', x.verif?.fait ? `${fx(x.verif.le)} ${x.verif.methode || ''}`.trim() : '', x.remise ? fx(x.remise.le) : ''])));
    telecharger(`registre-cadenassage-${aujourdhui()}.csv`, csv(L));
  }
  function exporterPassages() {
    const L = [['N°', 'Ronde', 'Date', 'Statut', 'Section', 'Résultat', 'Vérification ou emplacement', 'Non-conformité', 'Commentaire', 'Inspecteurs']];
    [...(S.sstPassages || [])].sort((a, b) => (b.date || b.debut || '').localeCompare(a.date || a.debut || '')).forEach(x => { const r = ronde(x.ronde_id), base = [x.numero, r?.nom || '', x.date || '', x.statut];
      const secs = sections(r).filter(s => x.secteurs?.[s.id]); if (!secs.length) { L.push([...base, '', x.sans_detail ? 'Sans détail' : '', '', '', x.commentaires || '', noms(x.inspecteur_ids)]); return; }
      secs.forEach(s => { const res = x.secteurs[s.id]; const ncs = [...(res.items || []).filter(i => i.r === 'NC').map(i => [i.q, i.note]), ...(res.nc || []).map(n => [n.l, n.note])];
        if (!ncs.length) L.push([...base, s.nom, 'Conforme', '', '', res.com || '', noms(x.inspecteur_ids)]); else ncs.forEach(([q, n]) => L.push([...base, s.nom, 'Non conforme', q, n || '', res.com || '', noms(x.inspecteur_ids)])); }); });
    telecharger(`historique-rondes-${aujourdhui()}.csv`, csv(L));
  }

  /* ================= Comité SST ================= */
  const odjDefaut = () => [['std', 'Ouverture de la séance'], ['std', 'Adoption de l’ordre du jour'], ['pv', 'Approbation du procès-verbal de la dernière rencontre'], ['cas', 'Suivi des cas de SST'],
    ['dossiers', 'Suivi des dossiers en cours'], ['divers', 'Questions diverses'], ['prochaine', 'Date et lieu de la prochaine rencontre'], ['std', 'Clôture de la séance']].map(([kind, titre]) => ({ id: 'p' + uid().slice(0, 7), kind, titre, points: [], notes: '', decisions: '' }));
  const odj = r => Array.isArray(r.odj) && r.odj.length ? r.odj : odjDefaut();
  const reunions = () => [...(S.sstReunions || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const precedente = r => reunions().filter(x => x.id !== r.id && x.date < r.date)[0] || null;
  const periode = r => { const p = precedente(r); return { a: r.periode_debut || (p ? plusJours(p.date, 1) : plusJours(r.date, -30)), b: r.periode_fin || r.date }; };
  const titreReunion = r => `Comité SST · ${fd(r.date)}${r.heure ? ' · ' + hh(r.heure) : ''}`;
  const membres = () => [...(S.sstMembres || [])].filter(m => m.actif !== false).sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || nomP(a.personne_id).localeCompare(nomP(b.personne_id), 'fr'));
  const dossiersOuverts = () => (S.sstDossiers || []).filter(d => d.statut !== 'ferme').sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || (a.cree_le || '').localeCompare(b.cree_le || ''));
  const dernierSuivi = (x, sauf) => Object.entries(x.suivis || {}).filter(([k, s]) => k !== sauf && s?.note).map(([, s]) => s).sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0] || null;
  function vueComite() {
    const f = F(), sous = f.sstCom === 'dossiers' ? 'dossiers' : 'reunions', t = aujourdhui(), l = reunions();
    const proch = l.filter(r => r.statut !== 'cloturee' && r.date >= t).sort((a, b) => a.date.localeCompare(b.date))[0];
    const actionsC = (S.sstDemandes || []).filter(d => d.source_type === 'comite' && OUVERTE(d)), dOuv = dossiersOuverts();
    const kpis = `<div class="sst-kpis quatre"><div class="sst-kpi"><span>Prochaine réunion</span><strong class="moyen">${proch ? fd(proch.date) : '—'}</strong><small>${proch ? esc([hh(proch.heure), proch.lieu].filter(Boolean).join(' · ')) : 'aucune convoquée'}</small></div><div class="sst-kpi ${dOuv.length ? 'att' : ''}"><span>Dossiers en cours</span><strong>${dOuv.length}</strong></div><div class="sst-kpi ${actionsC.length ? 'att' : ''}"><span>Actions du comité ouvertes</span><strong>${actionsC.length}</strong><small>${actionsC.filter(enRetardD).length} en retard</small></div><div class="sst-kpi"><span>Réunions tenues</span><strong>${l.filter(r => r.statut === 'cloturee').length}</strong><small>procès-verbaux clôturés</small></div></div>`;
    const tete = `<div class="outils">${onglets('sstCom', [['reunions', 'Réunions'], ['dossiers', 'Dossiers en cours', dOuv.length]], sous)}<span class="sst-ressort"></span>${sous === 'dossiers' ? '<button class="btn" data-sst-act="nouv-dossier">＋ Nouveau dossier</button>' : ''}<button class="btn primaire" data-sst-act="nouv-reunion">＋ Convoquer une réunion</button></div>`;
    if (!membres().length) return kpis + tete + bloc('Membres du comité', 0, vide('Ajoute d’abord les membres du comité dans Configuration › Comité (fiches Parties prenantes).'));
    if (sous === 'dossiers') { const all = f.sstDossTous === '1', liste = (S.sstDossiers || []).filter(d => all || d.statut !== 'ferme').sort((a, b) => (a.statut === 'ferme') - (b.statut === 'ferme') || (a.ordre ?? 0) - (b.ordre ?? 0));
      return kpis + tete + bloc('Dossiers', liste.length, liste.length ? liste.map(d => { const ls = dernierSuivi(d); return `<div class="ligne sst-ligne" data-sst-act="modif-dossier" data-sid="${d.id}"><span></span><div><div class="titre">${esc(d.titre)}</div><div class="meta">${d.statut === 'ferme' ? pas('Fermé', 'ok') : pas('En cours', 'info')}${d.responsable_id ? `<span>→ ${esc(nomP(d.responsable_id))}</span>` : ''}${(d.points || []).length ? `<span>${d.points.length} point(s) à suivre</span>` : ''}${ls ? `<span>Dernier suivi ${fdc(ls.date)} : ${esc(ls.note.slice(0, 90))}${ls.note.length > 90 ? '…' : ''}</span>` : ''}</div></div><div class="droite"></div></div>`; }).join('') : vide('Aucun dossier. Les dossiers ouverts sont repris à chaque réunion, au point « Suivi des dossiers en cours ».'), `<button class="btn discret" data-sst-f="sstDossTous" data-v="${all ? '0' : '1'}">${all ? 'Masquer les fermés' : 'Voir aussi les fermés'}</button>`); }
    return kpis + tete + bloc('Réunions', l.length, l.length ? l.map(r => `<div class="ligne sst-ligne" data-sst-det="reunion" data-sid="${r.id}"><span></span><div><div class="titre">${tkn(r.numero)} ${esc(titreReunion(r))}</div><div class="meta">${r.lieu ? `<span>${esc(r.lieu)}</span>` : ''}<span>${odj(r).length} points à l’ordre du jour</span></div></div><div class="droite">${r.statut === 'cloturee' ? pas('Procès-verbal clôturé', 'ok') : r.date < t ? pas('PV à compléter', 'att') : pas('Convoquée', 'info')}</div></div>`).join('') : vide('Aucune réunion. Convoque une réunion : l’ordre du jour standard est créé, avec le bilan des cas de SST et les dossiers en cours.'));
  }
  function ouvrirReunion(r0) {
    const nouveau = !r0, r = r0 || { date: plusJours(aujourdhui(), 7), heure: '13:30', lieu: (reunions()[0]?.prochaine_lieu || reunions()[0]?.lieu || ''), convoque_ids: membres().map(m => m.personne_id), periode_debut: '', periode_fin: '' };
    const d = dialogue(`<form><div class="tete-d"><h2>${nouveau ? 'Convoquer une réunion' : 'Réunion · ' + esc(r.numero)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ"><span>Date</span><input type="date" name="date" required value="${esc(r.date)}"></label>
        <label class="champ"><span>Heure</span><input type="time" name="heure" value="${esc((r.heure || '').slice(0, 5))}"></label>
        <label class="champ large"><span>Lieu</span><input name="lieu" value="${esc(r.lieu || '')}"></label>
        <label class="champ"><span>Période couverte : du</span><input type="date" name="periode_debut" value="${esc(r.periode_debut || '')}"><small class="aide">Vide : depuis la réunion précédente.</small></label>
        <label class="champ"><span>au</span><input type="date" name="periode_fin" value="${esc(r.periode_fin || '')}"><small class="aide">Vide : date de la réunion.</small></label>
        <div class="champ large"><span>Convoqués</span>${choixPersonnes('convoque_ids', r.convoque_ids || [])}</div>
        ${nouveau ? '<p class="aide champ large">L’ordre du jour standard est créé; les points reportés de la réunion précédente y sont ajoutés.</p>' : `<label class="champ"><span>Statut</span><select name="statut"><option value="convoquee" ${r.statut !== 'cloturee' ? 'selected' : ''}>Convoquée / en cours</option><option value="cloturee" ${r.statut === 'cloturee' ? 'selected' : ''}>Procès-verbal clôturé</option></select></label>`}
      </div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn danger gauche" data-sst-suppr>Supprimer</button>'}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">${nouveau ? 'Convoquer' : 'Enregistrer'}</button></div></form>`,
    async fd => {
      const ligne = { date: fd.get('date'), heure: fd.get('heure') || null, lieu: (fd.get('lieu') || '').trim() || null, periode_debut: fd.get('periode_debut') || null, periode_fin: fd.get('periode_fin') || null, convoque_ids: await lirePersonnes(fd, 'convoque_ids') };
      if (nouveau) {
        const o = odjDefaut(), prec = reunions().filter(x => x.date < ligne.date)[0];
        const reportes = prec ? odj(prec).filter(p => p.reporte && !p.reporte_vers) : [];
        if (reportes.length) { const i = o.findIndex(p => p.kind === 'divers'); o.splice(i, 0, ...reportes.map(p => ({ id: 'p' + uid().slice(0, 7), kind: p.kind, titre: p.titre, points: p.points || [], notes: '', decisions: '', reporte_de: { id: prec.id, date: prec.date } }))); }
        ligne.odj = o;
        const n = await ecrire(sb.from('sst_reunions').insert(ligne).select('id,numero').single()); if (!n) return false;
        if (reportes.length) await sb.from('sst_reunions').update({ odj: odj(prec).map(p => p.reporte && !p.reporte_vers ? { ...p, reporte_vers: n.id } : p) }).eq('id', prec.id);
        toast(`${n.numero} convoquée`); d.close(); await rafraichir(); aller('comite', { k: 'reunion', id: n.id }); return false;
      }
      ligne.statut = fd.get('statut');
      if (!await ecrire(sb.from('sst_reunions').update(ligne).eq('id', r.id), 'Réunion enregistrée')) return false; rafraichir();
    });
    brancherChoix(d);
    d.querySelector('[data-sst-suppr]')?.addEventListener('click', async ev => { if (!confirmer(ev.currentTarget)) return; if (await ecrire(sb.from('sst_reunions').delete().eq('id', r.id), 'Réunion supprimée')) { d.close(); await rafraichir(); aller('comite'); } });
  }
  function bilan(a, b) {
    const ev = (S.sstEnquetes || []).filter(e => dansPeriode(e.date_evenement, a, b)).sort((x, y) => (x.date_evenement || '').localeCompare(y.date_evenement || ''));
    const pass = terminees().filter(x => dansPeriode(x.date, a, b)); let n = 0, ok = 0; pass.forEach(x => Object.values(x.secteurs || {}).forEach(s => { if (!s.fait) return; n++; if (!secNC(s)) ok++; }));
    const dem = S.sstDemandes || [];
    const parG = {}; ev.forEach(e => { parG[e.gravite] = (parG[e.gravite] || 0) + 1; });
    return { ev, pass, nc: pass.filter(x => passNC(x) > 0), recues: dem.filter(d => dansPeriode(d.cree_le, a, b)), fermees: dem.filter(d => d.statut === 'completee' && dansPeriode(d.complete_le, a, b)), retard: dem.filter(enRetardD), parG, conf: n ? Math.round(ok / n * 100) : null };
  }
  function corpsPoint(r, p, i) {
    const lecture = r.statut === 'cloturee', per = periode(r); let auto = '';
    if (p.kind === 'std' && /^ouverture/i.test(p.titre || '')) {
      const ids = [...new Set([...(r.convoque_ids || []), ...membres().map(m => m.personne_id)])];
      auto = `<div class="sst-pres">${ids.map(pid => { const m = (S.sstMembres || []).find(x => x.personne_id === pid), v = r.presences?.[pid]; return `<div><span>${esc(nomP(pid))}<small>${esc(m ? [PARTIE[m.partie], m.role].filter(Boolean).join(' · ') : 'Invité')}</small></span><span class="sst-seg">${Object.entries(PRES).map(([k, x]) => `<button type="button" class="${x.c}" data-sst-pres="${pid}" data-v="${k}" aria-pressed="${v === k}" ${lecture ? 'disabled' : ''} title="${x.l}">${x.l[0]}</button>`).join('')}</span></div>`; }).join('')}</div>`;
    }
    if (p.kind === 'pv') { const pr = precedente(r); auto = pr ? `<p class="aide">Dernière rencontre : ${esc(titreReunion(pr))} — ${pr.statut === 'cloturee' ? 'procès-verbal clôturé' : 'procès-verbal non clôturé'}. <button type="button" class="btn discret" data-sst-act="pv" data-id="${pr.id}">Procès-verbal</button></p>` : '<p class="aide">Aucune rencontre précédente dans ORBITE.</p>'; }
    if (p.kind === 'cas') {
      const B = bilan(per.a, per.b), lta = derniereLTA();
      const mcO = (S.sstDemandes || []).filter(d => d.type === 'mesure' && OUVERTE(d)).sort((a, b) => enRetardD(b) - enRetardD(a) || (a.echeance || '9').localeCompare(b.echeance || '9'));
      auto = `<p class="aide">Période du ${fd(per.a)} au ${fd(per.b)}</p><div class="sst-kpis quatre"><div class="sst-kpi"><span>Jours sans accident avec arrêt</span><strong>${lta ? ecart(lta, aujourdhui()) : '—'}</strong></div><div class="sst-kpi ${B.ev.length ? 'att' : 'ok'}"><span>Événements</span><strong>${B.ev.length}</strong><small>${Object.entries(B.parG).map(([k, n]) => `${n} ${GRAV[k]?.l.toLowerCase()}`).join(' · ') || 'aucun'}</small></div><div class="sst-kpi"><span>Rondes réalisées</span><strong>${B.pass.length}</strong><small>${B.conf === null ? '—' : B.conf + ' % des sections conformes'}</small></div><div class="sst-kpi ${B.retard.length ? 'crit' : ''}"><span>Demandes en retard</span><strong>${B.retard.length}</strong><small>${B.recues.length} reçue(s) · ${B.fermees.length} complétée(s)</small></div></div>
        ${B.ev.length ? B.ev.map(ligneEnquete).join('') : ''}
        ${B.nc.length ? `<details class="sst-guide"><summary>Non-conformités relevées aux rondes (${B.nc.reduce((n, x) => n + passNC(x), 0)})</summary><ol class="sst-ol">${B.nc.flatMap(x => listeNC(x).map(n => `<li>${esc(ronde(x.ronde_id)?.court || '')} › ${esc(n.sec)} › ${esc(n.l)}${n.note ? ' — ' + esc(n.note) : ''}</li>`)).join('')}</ol></details>` : ''}
        <div class="sst-sous-t"><b>Mesures correctives ouvertes</b> <span class="aide">${mcO.length} · ${mcO.filter(enRetardD).length} en retard</span></div>
        ${mcO.map(d => { const mine = d.suivis?.[r.id], prev = dernierSuivi(d, r.id); return `<div class="sst-dossier ${enRetardD(d) ? 'retard' : ''}"><div class="sst-ligne-b">${tkn(d.numero)}<b>${esc(d.titre)}</b><span class="sst-ressort"></span><button type="button" class="btn discret" data-sst-act="ouvrir-demande" data-id="${d.id}">Ouvrir</button></div><div class="meta">${esc(libSource(d))} · → ${esc(d.responsable_id ? nomP(d.responsable_id) : 'responsable à désigner')} · échéance ${fd(d.echeance)} ${enRetardD(d) ? pas('En retard', 'crit') : ''}</div>${prev ? `<p class="aide">Dernier avancement (${fd(prev.date)}) : ${esc(prev.note)}</p>` : ''}<textarea data-sst-msuivi="${d.id}" placeholder="Où en est cette mesure?" ${lecture ? 'disabled' : ''}>${esc(mine?.note || '')}</textarea></div>`; }).join('') || '<p class="aide">Aucune mesure corrective ouverte.</p>'}`;
    }
    if (p.kind === 'dossiers') {
      const ds = dossiersOuverts(), fermesIci = (S.sstDossiers || []).filter(x => x.statut === 'ferme' && x.ferme_reunion === r.id);
      auto = (ds.map(x => { const mine = x.suivis?.[r.id], prev = dernierSuivi(x, r.id); return `<div class="sst-dossier"><div class="sst-ligne-b"><b>${esc(x.titre)}</b>${x.responsable_id ? pas(nomP(x.responsable_id), 'info') : ''}<span class="sst-ressort"></span><button type="button" class="btn discret" data-sst-act="modif-dossier" data-id="${x.id}">Modifier</button></div>${(x.points || []).length ? `<ul class="sst-ol">${x.points.map(y => `<li>${esc(y)}</li>`).join('')}</ul>` : ''}${prev ? `<p class="aide">Dernier suivi (${fd(prev.date)}) : ${esc(prev.note)}</p>` : ''}<div class="sst-ligne-b"><textarea data-sst-dsuivi="${x.id}" placeholder="Suivi de cette réunion…" ${lecture ? 'disabled' : ''}>${esc(mine?.note || '')}</textarea>${lecture ? '' : `<button type="button" class="btn" data-sst-act="fermer-dossier" data-id="${x.id}" data-r="${r.id}">✓ Fermer le dossier</button>`}</div></div>`; }).join('') || '<p class="aide">Aucun dossier en cours.</p>')
        + (fermesIci.length ? `<p class="aide">Fermés à cette réunion : ${esc(fermesIci.map(x => x.titre).join(' · '))}</p>` : '') + (lecture ? '' : '<button type="button" class="btn" data-sst-act="nouv-dossier">＋ Nouveau dossier</button>');
    }
    if (p.kind === 'prochaine') auto = `<div class="sst-grille3"><label class="champ"><span>Date</span><input type="date" data-sst-rchamp="prochaine" value="${esc(r.prochaine || '')}" ${lecture ? 'disabled' : ''}></label><label class="champ"><span>Heure</span><input type="time" data-sst-rchamp="prochaine_heure" value="${esc((r.prochaine_heure || '').slice(0, 5))}" ${lecture ? 'disabled' : ''}></label><label class="champ"><span>Lieu</span><input data-sst-rchamp="prochaine_lieu" value="${esc(r.prochaine_lieu || r.lieu || '')}" ${lecture ? 'disabled' : ''}></label></div>`;
    const acts = (S.sstDemandes || []).filter(d => d.source_type === 'comite' && d.source_id === r.id && d.source_point === p.id);
    const cible = p.reporte && p.reporte_vers ? parId(S.sstReunions || [], p.reporte_vers) : null;
    return `${p.reporte ? `<div class="sst-ligne-b">${pas('Reporté au prochain comité', 'att')}<span class="aide">${cible ? `Ajouté à l’ordre du jour du ${fd(cible.date)}.` : 'Il sera ajouté à la prochaine réunion convoquée.'}</span>${lecture || cible ? '' : `<button type="button" class="btn discret" data-sst-act="annuler-report" data-r="${r.id}" data-p="${i}">Annuler le report</button>`}</div>` : ''}${p.reporte_de ? `<p class="aide">${pas('Reporté', 'info')} Point reporté de la réunion du ${fd(p.reporte_de.date)}.</p>` : ''}
      ${(p.points || []).length ? `<ul class="sst-ol">${p.points.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${auto}
      <div class="sst-grille2"><label class="champ"><span>Discussion</span><textarea data-sst-odj="${i}" data-champ="notes" ${lecture ? 'disabled' : ''}>${esc(p.notes || '')}</textarea></label><label class="champ"><span>Décision ou suite</span><textarea data-sst-odj="${i}" data-champ="decisions" ${lecture ? 'disabled' : ''}>${esc(p.decisions || '')}</textarea></label></div>
      ${acts.length ? acts.map(ligneDemande).join('') : ''}
      ${lecture ? '' : `<div class="sst-ligne-b"><button type="button" class="btn" data-sst-act="action-comite" data-r="${r.id}" data-p="${p.id}">＋ Assigner une action</button>${['point', 'divers', 'cas', 'alarme'].includes(p.kind) ? `<button type="button" class="btn" data-sst-act="point-dossier" data-r="${r.id}" data-p="${i}">＋ Ajouter aux dossiers</button>` : ''}${REPORTABLE.includes(p.kind) && !p.reporte ? `<span class="sst-ressort"></span><button type="button" class="btn discret" data-sst-act="reporter" data-r="${r.id}" data-p="${i}">⤳ Reporter au prochain comité</button>` : ''}</div>`}`;
  }
  function vueReunion(id) {
    const r = parId(S.sstReunions || [], id); const retour = `<div class="outils"><button class="btn discret" data-sst-retour="comite">‹ Comité</button></div>`;
    if (!r) return retour + vide('Réunion introuvable.');
    const o = odj(r), n = o.length, pres = !!S.sstPresent; S.sstSlide = Math.min(S.sstSlide || 0, n - 1);
    const vus = pres ? [[o[S.sstSlide], S.sstSlide]] : o.map((p, i) => [p, i]);
    const presents = Object.entries(r.presences || {}).filter(([, v]) => v === 'present').map(([k]) => nomP(k));
    return (pres ? '' : retour) + `<div class="entete-vue"><div><h1>${tkn(r.numero)} ${esc(titreReunion(r))}</h1><p class="sous-titre">${esc([r.lieu, `Période du ${fd(periode(r).a)} au ${fd(periode(r).b)}`].filter(Boolean).join(' · '))} ${r.statut === 'cloturee' ? pas('Clôturée', 'ok') : ''}</p></div>
      <div class="boutons">${pres ? '<button class="btn" data-sst-act="present-off">Quitter la présentation</button>' : `<button class="btn" data-sst-act="convocation" data-id="${r.id}">Convocation</button><button class="btn" data-sst-act="pv" data-id="${r.id}">Procès-verbal</button><button class="btn" data-sst-act="odj" data-id="${r.id}">Ordre du jour</button><button class="btn" data-sst-act="modif-reunion" data-id="${r.id}">Modifier</button><button class="btn primaire" data-sst-act="present-on">▶ Animer la réunion</button>`}</div></div>
      ${pres ? '' : `<p class="aide">${presents.length ? `<b>Présents :</b> ${esc(presents.join(', '))}` : `<b>Convoqués :</b> ${esc(noms(r.convoque_ids))}`}</p><nav class="sst-toc">${o.map((p, i) => `<a href="#sstPt${i}" data-sst-toc="${i}">${i + 1}. ${esc(p.titre)}${p.reporte ? ' ⤳' : ''}</a>`).join('')}</nav>`}
      <div class="sst-deck ${pres ? 'pres' : ''}">${vus.map(([p, i]) => `<section class="bloc sst-diapo" id="sstPt${i}"><header><h2><span class="sst-no">${String(i + 1).padStart(2, '0')}/${String(n).padStart(2, '0')}</span> ${esc(p.titre)}</h2></header><div class="sst-pad">${corpsPoint(r, p, i)}</div></section>`).join('')}</div>
      ${pres ? `<div class="sst-gros-boutons"><button class="btn" data-sst-act="diapo" data-d="-1" ${S.sstSlide === 0 ? 'disabled' : ''}>‹ Précédent</button><span class="aide">${S.sstSlide + 1} / ${n}</span><button class="btn primaire" data-sst-act="diapo" data-d="1" ${S.sstSlide === n - 1 ? 'disabled' : ''}>Suivant ›</button></div>` : ''}`;
  }
  // Enregistrements de la réunion : un à la fois, sans recharger toute l’app (on reste à la même place).
  let fileReu = Promise.resolve();
  function majReunion(id, patch) { const r = parId(S.sstReunions, id); if (r) Object.assign(r, patch); fileReu = fileReu.then(async () => { const { error } = await sb.from('sst_reunions').update(patch).eq('id', id); if (error) erreur(error); }); return fileReu; }
  function majOdj(id, i, champ, val) { const r = parId(S.sstReunions, id); const o = odj(r).map(p => ({ ...p })); o[i][champ] = val; return majReunion(id, { odj: o }); }
  function ouvrirOdj(r) {
    const o = odj(r);
    const d = dialogue(`<form><div class="tete-d"><h2>Ordre du jour</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><div class="champ large" data-sst-odjl>${o.map((p, i) => ligneOdj(p, i)).join('')}</div>
      <div class="champ large sst-ligne-b"><select data-sst-kind>${Object.entries(ODJ_KINDS).filter(([k]) => ['point', 'alarme', 'divers', 'std'].includes(k)).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><input data-sst-ntitre placeholder="Titre du point"><button type="button" class="btn" data-sst-ajout>＋ Ajouter</button></div></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`,
    async () => { const L = [...d.querySelectorAll('[data-sst-odjl] .sst-odj-l')].map(el => { const base = el.dataset.id ? o.find(p => p.id === el.dataset.id) : null; return { ...(base || { id: 'p' + uid().slice(0, 7), kind: el.dataset.kind, notes: '', decisions: '' }), titre: el.querySelector('[data-t]').value.trim() || 'Point', points: el.querySelector('[data-s]').value.split('\n').map(s => s.trim()).filter(Boolean) }; });
      await majReunion(r.id, { odj: L }); toast('Ordre du jour enregistré'); rendre(); });
    function ligneOdj(p, i) { return `<div class="sst-odj-l" data-id="${p.id || ''}" data-kind="${p.kind}"><div class="sst-ligne-b"><span class="aide">${esc(ODJ_KINDS[p.kind] || '')}</span><input data-t value="${esc(p.titre)}"><button type="button" class="btn discret" data-haut aria-label="Monter">↑</button><button type="button" class="btn discret" data-bas aria-label="Descendre">↓</button>${['point', 'alarme', 'divers'].includes(p.kind) || !p.id ? '<button type="button" class="btn discret" data-ret aria-label="Retirer">✕</button>' : ''}</div><textarea data-s placeholder="Sous-points (un par ligne)" rows="2">${esc((p.points || []).join('\n'))}</textarea></div>`; }
    const L = d.querySelector('[data-sst-odjl]');
    L.addEventListener('click', ev => { const l = ev.target.closest('.sst-odj-l'); if (!l) return; if (ev.target.closest('[data-haut]') && l.previousElementSibling) l.parentNode.insertBefore(l, l.previousElementSibling); if (ev.target.closest('[data-bas]') && l.nextElementSibling) l.parentNode.insertBefore(l.nextElementSibling, l); if (ev.target.closest('[data-ret]')) l.remove(); });
    d.querySelector('[data-sst-ajout]').onclick = () => { const t = d.querySelector('[data-sst-ntitre]').value.trim(); if (!t) return; const k = d.querySelector('[data-sst-kind]').value; const ap = [...L.children].reverse().find(x => x.dataset.kind === 'divers' || x.dataset.kind === 'prochaine'); const html = ligneOdj({ kind: k, titre: t, points: [] }); if (ap) ap.insertAdjacentHTML('beforebegin', html); else L.insertAdjacentHTML('beforeend', html); d.querySelector('[data-sst-ntitre]').value = ''; };
  }
  function ouvrirDossier(x0, preset = {}) {
    const nouveau = !x0, x = x0 || { titre: '', responsable_id: null, points: [], statut: 'en_cours', ...preset };
    const suivis = Object.values(x.suivis || {}).filter(s => s?.note).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const d = dialogue(`<form><div class="tete-d"><h2>${nouveau ? 'Nouveau dossier' : 'Dossier'}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><label class="champ large"><span>Titre</span><input name="titre" required value="${esc(x.titre)}" ${nouveau ? 'autofocus' : ''}></label>
      <label class="champ"><span>Responsable</span>${choixPersonne('responsable_id', x.responsable_id)}</label>
      <label class="champ"><span>Statut</span><select name="statut"><option value="en_cours" ${x.statut !== 'ferme' ? 'selected' : ''}>En cours</option><option value="ferme" ${x.statut === 'ferme' ? 'selected' : ''}>Fermé</option></select></label>
      <label class="champ large"><span>Points à suivre (un par ligne)</span><textarea name="points">${esc((x.points || []).join('\n'))}</textarea></label>
      <label class="champ large"><span>Noter un avancement entre les réunions</span><input name="avancement" placeholder="Daté d’aujourd’hui"></label>
      ${suivis.length ? `<div class="champ large"><span>Suivis</span><ul class="sst-ol">${suivis.map(s => `<li>${fd(s.date)} : ${esc(s.note)}</li>`).join('')}</ul></div>` : ''}</div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn danger gauche" data-sst-suppr>Supprimer</button>'}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`,
    async fd => { const st = fd.get('statut'); const ligne = { titre: fd.get('titre').trim(), responsable_id: await lirePersonne(fd, 'responsable_id'), statut: st, points: (fd.get('points') || '').split('\n').map(s => s.trim()).filter(Boolean), ferme_le: st === 'ferme' ? (x.ferme_le || aujourdhui()) : null };
      const av = (fd.get('avancement') || '').trim(); if (av) ligne.suivis = { ...(x.suivis || {}), ['h-' + Date.now()]: { note: av, date: aujourdhui() } };
      if (!await ecrire(nouveau ? sb.from('sst_dossiers').insert(ligne) : sb.from('sst_dossiers').update(ligne).eq('id', x.id), 'Dossier enregistré')) return false; rafraichir(); });
    brancherChoix(d);
    d.querySelector('[data-sst-suppr]')?.addEventListener('click', async ev => { if (!confirmer(ev.currentTarget)) return; if (await ecrire(sb.from('sst_dossiers').delete().eq('id', x.id), 'Dossier supprimé')) { d.close(); rafraichir(); } });
  }
  function docReunion(r, pv) {
    const o = odj(r), ids = [...new Set([...(r.convoque_ids || []), ...membres().map(m => m.personne_id)])];
    const ligneP = pid => { const m = (S.sstMembres || []).find(x => x.personne_id === pid); return `<tr><td>${esc(nomP(pid))}</td><td>${esc(m ? [PARTIE[m.partie], m.role].filter(Boolean).join(' · ') : 'Invité')}</td>${pv ? `<td>${esc(PRES[r.presences?.[pid]]?.l || '—')}</td>` : ''}</tr>`; };
    const corps = `<h1>${pv ? 'Procès-verbal' : 'Convocation'} · ${esc(titreReunion(r))}</h1><p>${esc(r.numero || '')}${r.lieu ? ' · ' + esc(r.lieu) : ''}</p>
      <h2>${pv ? 'Présences' : 'Convoqués'}</h2><table><tr><th>Nom</th><th>Rôle</th>${pv ? '<th>Présence</th>' : ''}</tr>${ids.map(ligneP).join('')}</table>
      <h2>Ordre du jour</h2>${pv ? o.map((p, i) => { const acts = (S.sstDemandes || []).filter(d => d.source_type === 'comite' && d.source_id === r.id && d.source_point === p.id);
        return `<h3>${i + 1}. ${esc(p.titre)}${p.reporte ? ' (reporté au prochain comité)' : ''}</h3>${(p.points || []).length ? `<ul>${p.points.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${p.notes ? `<p><b>Discussion :</b> ${esc(p.notes)}</p>` : ''}${p.decisions ? `<p><b>Décision :</b> ${esc(p.decisions)}</p>` : ''}${p.kind === 'dossiers' ? (S.sstDossiers || []).filter(x => x.suivis?.[r.id]?.note || x.ferme_reunion === r.id).map(x => `<p><b>${esc(x.titre)}</b>${x.ferme_reunion === r.id ? ' (fermé)' : ''} : ${esc(x.suivis?.[r.id]?.note || '')}</p>`).join('') : ''}${p.kind === 'cas' ? (S.sstDemandes || []).filter(d => d.suivis?.[r.id]?.note).map(d => `<p><b>${esc(d.numero)} ${esc(d.titre)}</b> : ${esc(d.suivis[r.id].note)}</p>`).join('') : ''}${p.kind === 'prochaine' && r.prochaine ? `<p>${fd(r.prochaine)}${r.prochaine_heure ? ', ' + hh(r.prochaine_heure) : ''}${r.prochaine_lieu ? ' · ' + esc(r.prochaine_lieu) : ''}</p>` : ''}${acts.length ? `<table><tr><th>Action</th><th>Responsable</th><th>Échéance</th></tr>${acts.map(d => `<tr><td>${esc(d.numero)} ${esc(d.titre)}</td><td>${esc(nomP(d.responsable_id))}</td><td>${fd(d.echeance)}</td></tr>`).join('')}</table>` : ''}`; }).join('')
        : `<ol>${o.map(p => `<li>${esc(p.titre)}${(p.points || []).length ? `<ul>${p.points.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ol>`}`;
    imprimer(`${pv ? 'PV' : 'Convocation'} ${r.numero || ''}`, corps);
  }

  /* ================= Configuration ================= */
  function vueConfig() {
    const f = F(), sous = ['rondes', 'secteurs', 'comite'].includes(f.sstCfg) ? f.sstCfg : 'rondes';
    const tete = `<div class="outils">${onglets('sstCfg', [['rondes', 'Rondes'], ['secteurs', 'Secteurs'], ['comite', 'Comité et réglages']], sous)}<span class="sst-ressort"></span>${sous === 'rondes' ? '<button class="btn primaire" data-sst-act="nouv-ronde">＋ Nouvelle ronde</button>' : sous === 'secteurs' ? '<button class="btn primaire" data-sst-act="nouv-secteur">＋ Secteur</button>' : '<button class="btn primaire" data-sst-act="nouv-membre">＋ Membre</button>'}</div>`;
    if (sous === 'secteurs') { const l = [...(S.sstSecteurs || [])].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));
      return tete + bloc('Secteurs', l.length, l.length ? `<div class="sst-defile"><table class="sst-table"><thead><tr><th>Ordre</th><th>Secteur</th><th>État</th><th></th></tr></thead><tbody>${l.map((z, i) => `<tr class="${z.actif === false ? 'pale' : ''}"><td class="n">${i + 1}</td><td>${esc(z.nom)}</td><td>${z.actif === false ? pas('Inactif') : pas('Actif', 'ok')}</td><td class="d"><button class="btn discret" data-sst-act="secteur-bouger" data-id="${z.id}" data-d="-1" aria-label="Monter">↑</button><button class="btn discret" data-sst-act="secteur-bouger" data-id="${z.id}" data-d="1" aria-label="Descendre">↓</button><button class="btn discret" data-sst-act="modif-secteur" data-id="${z.id}">Modifier</button></td></tr>`).join('')}</tbody></table></div>` : vide('Aucun secteur. Les secteurs servent aux demandes, enquêtes et fiches de cadenassage.')); }
    if (sous === 'comite') { const l = [...(S.sstMembres || [])].sort((a, b) => (a.actif === false) - (b.actif === false) || (a.ordre ?? 0) - (b.ordre ?? 0));
      return tete + bloc('Ma fiche', null, `<div class="sst-pad"><label class="champ"><span>Ta propre fiche dans Parties prenantes. Elle est proposée d’office comme inspecteur (tournées), enquêteur (enquêtes) et responsable (cadenassages). Laisse « — » si tu ne veux rien de proposé.</span><select data-sst-moi><option value="">—</option>${gens().map(p => `<option value="${p.id}" ${p.id === moiId() ? 'selected' : ''}>${esc(p.nom)}</option>`).join('')}</select></label></div>`)
        + bloc('Membres du comité', l.length, l.length ? `<div class="sst-defile"><table class="sst-table"><thead><tr><th>Membre</th><th>Partie</th><th>Rôle</th><th>État</th><th></th></tr></thead><tbody>${l.map(m => `<tr class="${m.actif === false ? 'pale' : ''}"><td>${lienP(m.personne_id)}</td><td>${esc(PARTIE[m.partie] || '')}</td><td>${esc(m.role || '—')}</td><td>${m.actif === false ? pas('Inactif') : pas('Actif', 'ok')}</td><td class="d"><button class="btn discret" data-sst-act="modif-membre" data-id="${m.id}">Modifier</button></td></tr>`).join('')}</tbody></table></div>` : vide('Aucun membre. Chaque membre est une fiche Parties prenantes (ajout rapide si la personne n’existe pas).')); }
    const l = rondes();
    return tete + bloc('Rondes', l.length, l.length ? `<div class="sst-defile"><table class="sst-table"><thead><tr><th>Ronde</th><th>Fréquence</th><th>Référence</th><th>Sections</th><th>Points</th><th>Dernière hors ORBITE</th><th>État</th></tr></thead><tbody>${l.map(r => `<tr class="cliquable ${r.actif === false ? 'pale' : ''}" data-sst-act="modif-ronde" data-id="${r.id}"><td><b>${esc(r.nom)}</b>${r.court ? `<br><small class="aide">${esc(r.court)}</small>` : ''}</td><td>${esc(FREQ[r.frequence]?.l || '')}</td><td>${esc(r.reference || '—')}</td><td class="n">${sections(r).length}</td><td class="n">${rondePts(r)}</td><td class="n">${r.reprise ? fd(r.reprise) : '—'}</td><td>${r.actif === false ? pas('Inactive') : pas('Active', 'ok')}</td></tr>`).join('')}</tbody></table></div>` : vide('Aucune ronde. Crée une ronde ici, ou charge tes rondes par ton script SQL (hors dépôt).'));
  }
  const texteVersPoints = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean).map(x => { const m = /^\(\s*x\s*(\d+)\s*\)\s*(.+)$/i.exec(x); return m ? { l: m[2].trim(), q: +m[1] } : { l: x }; });
  const pointsVersTexte = pts => (pts || []).map(p => (p.q || 1) > 1 ? `(x${p.q}) ${p.l}` : p.l).join('\n');
  function ouvrirRonde(r0) {
    const nouveau = !r0, r = r0 || { nom: '', court: '', frequence: 'mensuelle', reference: '', unite: 'emplacement', actif: true, ordre: (S.sstRondes || []).length, sections: [], reprise: null };
    const secs = sections(r).map(s => ({ ...s }));
    const d = dialogue(`<form class="sst-large"><div class="tete-d"><h2>${nouveau ? 'Nouvelle ronde' : esc(r.nom)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Nom</span><input name="nom" required value="${esc(r.nom)}" ${nouveau ? 'autofocus' : ''}></label>
        <label class="champ"><span>Nom court (tuiles, action)</span><input name="court" value="${esc(r.court || '')}"></label>
        <label class="champ"><span>Fréquence</span><select name="frequence">${Object.entries(FREQ).map(([k, x]) => `<option value="${k}" ${k === r.frequence ? 'selected' : ''}>${x.l}</option>`).join('')}</select></label>
        <label class="champ"><span>Référence (norme, source)</span><input name="reference" value="${esc(r.reference || '')}"></label>
        <label class="champ"><span>Unité inspectée (au singulier)</span><input name="unite" value="${esc(r.unite || 'emplacement')}" placeholder="extincteur, quai, rangée…"></label>
        <label class="champ"><span>Dernière inspection faite hors ORBITE</span><input type="date" name="reprise" value="${esc(r.reprise || '')}" max="${aujourdhui()}"><small class="aide">Point de départ de l’échéance tant qu’aucun passage plus récent n’existe.</small></label>
        <label class="champ"><span>Ordre</span><input type="number" name="ordre" value="${esc(r.ordre ?? 0)}"></label>
        ${nouveau ? '' : `<label class="champ case large"><input type="checkbox" name="inactive" ${r.actif === false ? 'checked' : ''}><span>Inactive (plus d’échéance ni d’action)</span></label>`}
        <div class="champ large"><span>Sections</span><p class="aide">Emplacements : un par ligne; « (x3) Libellé » pour plusieurs unités au même endroit. Vérifications : une par ligne, répondues Conforme / Non conforme / S.O. pour toute la section.</p><div data-sst-secs class="sst-pile-s"></div><button type="button" class="btn" data-sst-ajsec>＋ Section</button></div>
      </div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn danger gauche" data-sst-suppr>Supprimer</button><button type="button" class="btn" data-sst-dupl>Dupliquer</button>'}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`,
    async fd => {
      lireSecs();
      const ligne = { nom: fd.get('nom').trim(), court: (fd.get('court') || '').trim() || null, frequence: fd.get('frequence'), reference: (fd.get('reference') || '').trim() || null, unite: (fd.get('unite') || '').trim() || 'emplacement',
        reprise: fd.get('reprise') || null, ordre: +fd.get('ordre') || 0, actif: !fd.get('inactive'), sections: secs.filter(s => s.nom.trim()).map(s => ({ id: s.id, nom: s.nom.trim(), points: s.points, items: s.items })) };
      if (!await ecrire(nouveau ? sb.from('sst_rondes').insert(ligne) : sb.from('sst_rondes').update(ligne).eq('id', r.id), nouveau ? 'Ronde créée · action ajoutée' : 'Ronde enregistrée')) return false; rafraichir();
    });
    const zone = d.querySelector('[data-sst-secs]');
    const dessiner = () => { zone.innerHTML = secs.map((s, i) => `<details class="sst-sec" ${s.ouvert ? 'open' : ''} data-i="${i}"><summary><b>${String(i + 1).padStart(2, '0')}</b> <span data-titre>${esc(s.nom || 'Nouvelle section')}</span> <span class="aide">· ${secPts(s)} empl. · ${s.items.length} vérif.</span></summary>
      <div class="sst-grille2"><label class="champ large"><span>Nom de la section</span><input data-nom value="${esc(s.nom)}"></label><label class="champ"><span>Emplacements</span><textarea data-pts rows="5">${esc(pointsVersTexte(s.points))}</textarea></label><label class="champ"><span>Vérifications</span><textarea data-its rows="5">${esc(s.items.join('\n'))}</textarea></label>
      <div class="champ large sst-ligne-b"><button type="button" class="btn discret" data-haut>↑ Monter</button><button type="button" class="btn discret" data-bas>↓ Descendre</button><button type="button" class="btn discret" data-copie>Dupliquer</button><span class="sst-ressort"></span><button type="button" class="btn danger" data-ret>Retirer la section</button></div></div></details>`).join('') || '<p class="aide">Aucune section.</p>'; };
    function lireSecs() { zone.querySelectorAll('.sst-sec').forEach(el => { const s = secs[+el.dataset.i]; s.nom = el.querySelector('[data-nom]').value; s.points = texteVersPoints(el.querySelector('[data-pts]').value); s.items = el.querySelector('[data-its]').value.split('\n').map(x => x.trim()).filter(Boolean); s.ouvert = el.open; }); }
    zone.addEventListener('input', ev => { if (ev.target.matches('[data-nom]')) ev.target.closest('.sst-sec').querySelector('[data-titre]').textContent = ev.target.value || 'Nouvelle section'; });
    zone.addEventListener('click', ev => { const el = ev.target.closest('.sst-sec'); if (!el) return; const i = +el.dataset.i; const b = ev.target.closest('[data-haut],[data-bas],[data-copie],[data-ret]'); if (!b) return; lireSecs();
      if (b.matches('[data-haut]') && i > 0) [secs[i - 1], secs[i]] = [secs[i], secs[i - 1]];
      if (b.matches('[data-bas]') && i < secs.length - 1) [secs[i + 1], secs[i]] = [secs[i], secs[i + 1]];
      if (b.matches('[data-copie]')) secs.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(secs[i])), id: 's' + uid(), nom: secs[i].nom + ' (copie)', ouvert: true });
      if (b.matches('[data-ret]')) { if (!b.dataset.sur) { b.dataset.sur = '1'; b.textContent = 'Confirmer le retrait'; return; } secs.splice(i, 1); }
      dessiner(); });
    d.querySelector('[data-sst-ajsec]').onclick = () => { lireSecs(); secs.push({ id: 's' + uid(), nom: '', points: [], items: secs[secs.length - 1]?.items.slice() || [], ouvert: true }); dessiner(); zone.lastElementChild?.querySelector('[data-nom]')?.focus(); };
    d.querySelector('[data-sst-suppr]')?.addEventListener('click', async ev => { if ((S.sstPassages || []).some(x => x.ronde_id === r.id)) { toast('Cette ronde a des passages : rends-la inactive plutôt.'); return; } if (!confirmer(ev.currentTarget)) return;
      if (r.action_id) await sb.from('sst_rondes').update({ actif: false }).eq('id', r.id);
      if (await ecrire(sb.from('sst_rondes').delete().eq('id', r.id), 'Ronde supprimée')) { d.close(); rafraichir(); } });
    d.querySelector('[data-sst-dupl]')?.addEventListener('click', async () => { lireSecs(); const { id, action_id, cree_le, maj_le, code, ...rest } = r; if (await ecrire(sb.from('sst_rondes').insert({ ...rest, nom: r.nom + ' (copie)', actif: false, sections: secs.map(s => ({ id: 's' + uid(), nom: s.nom, points: s.points, items: s.items })) }), 'Ronde dupliquée (inactive)')) { d.close(); rafraichir(); } });
    dessiner();
  }
  function ouvrirSecteur(z0) {
    const nouveau = !z0, z = z0 || { nom: '', actif: true, ordre: (S.sstSecteurs || []).length };
    const d = dialogue(`<form><div class="tete-d"><h2>${nouveau ? 'Nouveau secteur' : 'Secteur'}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><label class="champ large"><span>Nom</span><input name="nom" required value="${esc(z.nom)}" autofocus></label>${nouveau ? '' : `<label class="champ case large"><input type="checkbox" name="inactif" ${z.actif === false ? 'checked' : ''}><span>Inactif (retiré des listes)</span></label>`}</div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn danger gauche" data-sst-suppr>Supprimer</button>'}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`,
    async fd => { const ligne = { nom: fd.get('nom').trim(), actif: !fd.get('inactif') }; if (nouveau) ligne.ordre = z.ordre;
      if (!await ecrire(nouveau ? sb.from('sst_secteurs').insert(ligne) : sb.from('sst_secteurs').update(ligne).eq('id', z.id), 'Secteur enregistré')) return false; rafraichir(); });
    d.querySelector('[data-sst-suppr]')?.addEventListener('click', async ev => { if (!confirmer(ev.currentTarget)) return; if (await ecrire(sb.from('sst_secteurs').delete().eq('id', z.id), 'Secteur supprimé')) { d.close(); rafraichir(); } });
  }
  async function bougerSecteur(id, dir) {
    const l = [...(S.sstSecteurs || [])].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0)), i = l.findIndex(z => z.id === id), j = i + dir; if (i < 0 || j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    await Promise.all(l.map((z, k) => z.ordre === k ? null : sb.from('sst_secteurs').update({ ordre: k }).eq('id', z.id)).filter(Boolean)); rafraichir();
  }
  function ouvrirMembre(m0) {
    const nouveau = !m0, m = m0 || { personne_id: null, partie: 'employeur', role: '', actif: true, ordre: (S.sstMembres || []).length };
    const roles = ['Coprésident(e) — employeur', 'Coprésident(e) — travailleurs', 'Représentant(e) de l’employeur', 'Représentant(e) des travailleurs', 'Secrétaire du comité', 'Conseiller(ère) en SST', 'Superviseur(e)', 'Responsable de la maintenance', 'Ressources humaines', 'Secouriste', 'Intervenant(e) externe'];
    const d = dialogue(`<form><div class="tete-d"><h2>${nouveau ? 'Nouveau membre' : 'Membre'}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><label class="champ large"><span>Personne</span>${choixPersonne('personne_id', m.personne_id, { requis: true })}</label>
      <label class="champ"><span>Partie</span><select name="partie">${Object.entries(PARTIE).map(([k, l]) => `<option value="${k}" ${k === m.partie ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="champ"><span>Rôle</span><input name="role" list="sstRoles" value="${esc(m.role || '')}"><datalist id="sstRoles">${roles.map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>
      <label class="champ"><span>Ordre</span><input type="number" name="ordre" value="${esc(m.ordre ?? 0)}"></label>
      ${nouveau ? '' : `<label class="champ case"><input type="checkbox" name="inactif" ${m.actif === false ? 'checked' : ''}><span>Ne siège plus</span></label>`}</div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn danger gauche" data-sst-suppr>Retirer</button>'}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`,
    async fd => { const pid = await lirePersonne(fd, 'personne_id'); if (!pid) return false; const ligne = { personne_id: pid, partie: fd.get('partie'), role: (fd.get('role') || '').trim() || null, ordre: +fd.get('ordre') || 0, actif: !fd.get('inactif') };
      if (!await ecrire(nouveau ? sb.from('sst_membres').insert(ligne) : sb.from('sst_membres').update(ligne).eq('id', m.id), 'Membre enregistré')) return false; rafraichir(); });
    brancherChoix(d);
    d.querySelector('[data-sst-suppr]')?.addEventListener('click', async ev => { if (!confirmer(ev.currentTarget)) return; if (await ecrire(sb.from('sst_membres').delete().eq('id', m.id), 'Membre retiré')) { d.close(); rafraichir(); } });
  }

  /* ================= Événements (un seul aiguillage pour toute la vue) ================= */
  function brancher(v) {
    v.querySelectorAll('[data-sst-onglet]').forEach(b => b.onclick = () => { S.sstPresent = false; aller(b.dataset.sstOnglet); });
    v.querySelectorAll('[data-sst-retour]').forEach(b => b.onclick = () => { S.sstPresent = false; aller(b.dataset.sstRetour); });
    v.querySelectorAll('[data-sst-f]').forEach(b => b.onclick = () => { S.filtres = { ...F(), [b.dataset.sstF]: b.dataset.v }; rendre(); });
    v.querySelectorAll('[data-sst-det]').forEach(b => b.onclick = () => aller(F().sstOnglet === 'tournee' ? 'rondes' : (F().sstOnglet || 'tableau'), { k: b.dataset.sstDet, id: b.dataset.id || b.dataset.sid }));
    v.querySelectorAll('[data-sst-action]').forEach(b => b.onclick = ev => { ev.stopPropagation(); const a = parId(S.actions, b.dataset.sstAction); if (a) c.ouvrirAction(a); });
    v.querySelectorAll('[data-sst-pers]').forEach(b => b.onclick = ev => { ev.stopPropagation(); const p = parId(S.personnes, b.dataset.sstPers); if (p) c.ouvrirPersonne(p); });
    v.querySelectorAll('[data-sst-toc]').forEach(a => a.onclick = ev => { ev.preventDefault(); document.getElementById('sstPt' + a.dataset.sstToc)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    const recherche = (id, cle) => { const i = v.querySelector('#' + id); if (i) i.oninput = () => { clearTimeout(i.t); i.t = setTimeout(() => { S.filtres = { ...F(), [cle]: i.value }; rendre(); const n = document.getElementById(id); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); }; };
    recherche('sstDq', 'sstDq'); recherche('sstCq', 'sstCq');
    // Tournée : saisie sans redessiner
    v.querySelectorAll('[data-sst-inote]').forEach(i => i.oninput = () => { T().draft.items[+i.dataset.sstInote].note = i.value; });
    v.querySelectorAll('[data-sst-pnote]').forEach(i => i.oninput = () => { const p = sections(tourRonde())[T().i].points[+i.dataset.sstPnote]; T().draft.nc[p.l] = i.value; });
    v.querySelector('[data-sst-com]')?.addEventListener('input', e => { T().draft.com = e.target.value; });
    v.querySelector('#sstTourCom')?.addEventListener('input', e => { T().com = e.target.value; });
    v.querySelector('#sstTourMc')?.addEventListener('change', e => { T().mc = e.target.checked; });
    // Comité : saisie enregistrée à la sortie du champ
    const rid = F().sstDet?.k === 'reunion' ? F().sstDet.id : null;
    if (rid) {
      v.querySelectorAll('[data-sst-odj]').forEach(t => t.onchange = () => majOdj(rid, +t.dataset.sstOdj, t.dataset.champ, t.value));
      v.querySelectorAll('[data-sst-rchamp]').forEach(t => t.onchange = () => majReunion(rid, { [t.dataset.sstRchamp]: t.value || null }));
      v.querySelectorAll('[data-sst-pres]').forEach(b => b.onclick = () => { const r = parId(S.sstReunions, rid); const pres = { ...(r.presences || {}) }; if (pres[b.dataset.sstPres] === b.dataset.v) delete pres[b.dataset.sstPres]; else pres[b.dataset.sstPres] = b.dataset.v; majReunion(rid, { presences: pres }); rendre(); });
      v.querySelectorAll('[data-sst-dsuivi]').forEach(t => t.onchange = async () => { const x = parId(S.sstDossiers, t.dataset.sstDsuivi); const suivis = { ...(x.suivis || {}), [rid]: { note: t.value.trim(), date: parId(S.sstReunions, rid).date } }; x.suivis = suivis; const { error } = await sb.from('sst_dossiers').update({ suivis }).eq('id', x.id); if (error) erreur(error); });
      v.querySelectorAll('[data-sst-msuivi]').forEach(t => t.onchange = async () => { const x = parId(S.sstDemandes, t.dataset.sstMsuivi); const suivis = { ...(x.suivis || {}), [rid]: { note: t.value.trim(), date: parId(S.sstReunions, rid).date } }; x.suivis = suivis; const { error } = await sb.from('sst_demandes').update({ suivis }).eq('id', x.id); if (error) erreur(error); });
    }
    v.querySelector('[data-sst-moi]')?.addEventListener('change', async e => { const valeur = e.target.value || null; const { error } = await sb.from('reglages').upsert({ cle: 'sst_moi', valeur }); if (error) return erreur(error); const r = S.reglages.find(x => x.cle === 'sst_moi'); if (r) r.valeur = valeur; else S.reglages.push({ cle: 'sst_moi', valeur }); toast('Enregistré'); });
    v.querySelectorAll('[data-sst-act]').forEach(b => b.onclick = ev => { ev.stopPropagation(); agir(b); });
  }
  async function agir(b) {
    const a = b.dataset.sstAct, id = b.dataset.id || b.dataset.sid, t = T(); // data-sid sur les .ligne : app.js réserve .ligne[data-id] aux actions
    const D = t.draft;
    switch (a) {
      case 'tournee': S.sstTour = { phase: 'setup' }; return aller('tournee');
      case 'choisir': return choisirRonde(id);
      case 'demarrer': return choisirRonde(id);
      case 'tour-setup': S.sstTour = { phase: 'setup' }; return rendre();
      case 'tour-quitter': S.sstTour = { phase: 'setup' }; lacher(); return aller('rondes');
      case 'tour-aller': t.i = +b.dataset.k; chargerBrouillon(); rendre(); return window.scrollTo(0, 0);
      case 'tour-fin': t.phase = 'fin'; rendre(); return window.scrollTo(0, 0);
      case 'tour-retour': t.phase = 'run'; chargerBrouillon(); rendre(); return window.scrollTo(0, 0);
      case 'tour-pt': { const p = sections(tourRonde())[t.i].points[+b.dataset.k]; if (D.nc[p.l] !== undefined) delete D.nc[p.l]; else D.nc[p.l] = ''; rendre(); if (D.nc[p.l] !== undefined) document.getElementById('sstPn' + b.dataset.k)?.focus(); return; }
      case 'tour-r': { const k = +b.dataset.k, it = D.items[k]; it.r = it.r === b.dataset.v ? null : b.dataset.v; rendre(); if (it.r === 'NC') document.getElementById('sstIn' + k)?.focus(); return; }
      case 'tour-toutc': D.items.forEach(x => { if (!x.r) x.r = 'C'; }); return rendre();
      case 'tour-passer': { const avant = t.i; if (!tourSuivante() || t.i === avant) { t.i = (t.i + 1) % sections(tourRonde()).length; chargerBrouillon(); } rendre(); return window.scrollTo(0, 0); }
      case 'tour-enreg': return enregistrerSection(b);
      case 'tour-terminer': return terminerRonde(b);
      case 'tour-rapport': S.sstTour = { phase: 'setup' }; return aller('rondes', { k: 'passage', id });
      case 'abandonner': if (!confirmer(b)) return; if (await ecrire(sb.from('sst_passages').update({ statut: 'abandonnee', fin: new Date().toISOString() }).eq('id', id), 'Passage abandonné')) rafraichir(); return;
      case 'suppr-passage': if (!confirmer(b)) return; if (await ecrire(sb.from('sst_passages').delete().eq('id', id), 'Passage supprimé')) { await rafraichir(); aller('rondes'); } return;
      case 'export-passages': return exporterPassages();
      case 'nouv-demande': return ouvrirDemande(null, { type: b.dataset.type || 'danger', source_type: b.dataset.source || 'manuel', source_id: b.dataset.sourceId || null });
      case 'ouvrir-demande': { const d = parId(S.sstDemandes, id); if (d) ouvrirDemande(d); return; }
      case 'nouv-enquete': return ouvrirEnquete(null);
      case 'modif-enquete': return ouvrirEnquete(parId(S.sstEnquetes, id));
      case 'imprimer-enquete': return imprimerEnquete(parId(S.sstEnquetes, id));
      case 'suppr-enquete': if (!confirmer(b)) return; if (await ecrire(sb.from('sst_enquetes').delete().eq('id', id), 'Enquête supprimée')) { await rafraichir(); aller('enquetes'); } return;
      case 'nouv-fiche': return ouvrirFiche(null);
      case 'modif-fiche': return ouvrirFiche(parId(S.sstFiches, id));
      case 'nouv-cad': return ouvrirCadenassage();
      case 'export-cad': return exporterCad();
      case 'suppr-cad': if (!confirmer(b)) return; if (await ecrire(sb.from('sst_cadenassages').delete().eq('id', id), 'Cadenassage supprimé')) { await rafraichir(); aller('cadenassage'); } return;
      case 'cad-retirer': { const x = parId(S.sstCads, id), k = x.cadenas.find(y => y.id === b.dataset.k); return majCadenas(x, L => { L.find(y => y.id === k.id).retire = new Date().toISOString(); }, `Cadenas ${k.numero} de ${k.nom} retiré`); }
      case 'cad-force': { const x = parId(S.sstCads, id); return retraitForce(x, x.cadenas.find(y => y.id === b.dataset.k)); }
      case 'cad-ajoutp': return ajoutIntervenant(parId(S.sstCads, id));
      case 'cad-fin': { const x = parId(S.sstCads, id); if (cadPoses(x).length) return toast('Des cadenas sont encore posés.'); if (!document.getElementById('sstRemise')?.checked) return toast('Confirme la vérification de remise en service.'); const le = new Date().toISOString();
        if (await ecrire(sb.from('sst_cadenassages').update({ statut: 'termine', fin: le, remise: { fait: true, le }, notes: document.getElementById('sstCadNotes').value.trim() || null }).eq('id', id), `${x.numero} terminé · équipement remis en service`)) rafraichir(); return; }
      case 'nouv-reunion': return ouvrirReunion(null);
      case 'modif-reunion': return ouvrirReunion(parId(S.sstReunions, id));
      case 'odj': return ouvrirOdj(parId(S.sstReunions, id));
      case 'convocation': return docReunion(parId(S.sstReunions, id), false);
      case 'pv': return docReunion(parId(S.sstReunions, id), true);
      case 'present-on': S.sstPresent = true; S.sstSlide = 0; rendre(); return window.scrollTo(0, 0);
      case 'present-off': S.sstPresent = false; return rendre();
      case 'diapo': S.sstSlide = (S.sstSlide || 0) + +b.dataset.d; rendre(); return window.scrollTo(0, 0);
      case 'nouv-dossier': return ouvrirDossier(null);
      case 'modif-dossier': return ouvrirDossier(parId(S.sstDossiers, id));
      case 'fermer-dossier': if (await ecrire(sb.from('sst_dossiers').update({ statut: 'ferme', ferme_le: aujourdhui(), ferme_reunion: b.dataset.r }).eq('id', id), 'Dossier fermé')) rafraichir(); return;
      case 'action-comite': return ouvrirDemande(null, { type: 'mesure', source_type: 'comite', source_id: b.dataset.r, source_point: b.dataset.p });
      case 'point-dossier': { const r = parId(S.sstReunions, b.dataset.r), p = odj(r)[+b.dataset.p]; return ouvrirDossier(null, { titre: p.titre, points: p.points || [] }); }
      case 'reporter': await majOdj(b.dataset.r, +b.dataset.p, 'reporte', true); toast('Point reporté au prochain comité'); return rendre();
      case 'annuler-report': await majOdj(b.dataset.r, +b.dataset.p, 'reporte', false); return rendre();
      case 'nouv-ronde': return ouvrirRonde(null);
      case 'modif-ronde': return ouvrirRonde(ronde(id));
      case 'nouv-secteur': return ouvrirSecteur(null);
      case 'modif-secteur': return ouvrirSecteur(parId(S.sstSecteurs, id));
      case 'secteur-bouger': return bougerSecteur(id, +b.dataset.d);
      case 'nouv-membre': return ouvrirMembre(null);
      case 'modif-membre': return ouvrirMembre(parId(S.sstMembres, id));
    }
  }

  /* ================= Recherche globale (Ctrl K) ================= */
  // Même forme que les sources de lot5.js : [groupe, éléments, champs cherchés, titre, détail, ouvrir, rang].
  function sources() {
    if (!actif()) return [];
    return [
      ['SST · Demandes', S.sstDemandes, d => [d.numero, d.titre, d.description, d.zone, nomP(d.responsable_id)], d => `${d.numero} · ${d.titre}`, d => [DTYPE[d.type]?.l, DST[d.statut]?.l, d.echeance && 'éch. ' + fd(d.echeance)].filter(Boolean).join(' · '), d => { aller('demandes'); ouvrirDemande(d); }, d => OUVERTE(d) ? 0 : 1],
      ['SST · Enquêtes', S.sstEnquetes, e => [e.numero, e.titre, e.description, e.lieu, e.zone, noms(e.personne_ids)], e => `${e.numero} · ${e.titre || 'Événement'}`, e => [GRAV[e.gravite]?.l, fd(e.date_evenement)].join(' · '), e => aller('enquetes', { k: 'enquete', id: e.id })],
      ['SST · Rondes', S.sstPassages, x => [x.numero, ronde(x.ronde_id)?.nom, ronde(x.ronde_id)?.court], x => `${x.numero} · ${ronde(x.ronde_id)?.nom || 'Ronde'}`, x => fd(x.date || x.debut), x => aller('rondes', { k: 'passage', id: x.id })],
      ['SST · Cadenassages', S.sstCads, x => [x.numero, x.equipement, x.code, x.secteur, (x.cadenas || []).map(k => k.nom + ' ' + k.numero).join(' ')], x => `${x.numero} · ${x.equipement}`, x => (x.statut === 'termine' ? 'Terminé · ' : 'En cours · ') + fdt(x.debut), x => aller('cadenassage', { k: 'cad', id: x.id })],
      ['SST · Comité', S.sstReunions, r => [r.numero, r.lieu, 'comité', fd(r.date)], r => `${r.numero} · ${titreReunion(r)}`, r => r.statut === 'cloturee' ? 'Clôturée' : 'Convoquée', r => aller('comite', { k: 'reunion', id: r.id })],
    ];
  }
  // Pastille de l’onglet (rondes en retard + demandes critiques ou échues), pour un futur encadré d’accueil.
  const compteAlerte = () => actif() ? enRetardR().length + (S.sstDemandes || []).filter(d => OUVERTE(d) && (d.priorite === 'critique' || enRetardD(d))).length : 0;

  if (Object.keys(lireFile()).length && navigator.onLine) setTimeout(viderFile, 4000);
  return { actif, vues: { sst: vueSst }, sources, compteAlerte };
}
