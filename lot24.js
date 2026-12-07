// ORBITE · Lot 24 : rapports du Centre (migration supabase/migrations/20261208_bureaucratie_centre.sql, table rapports).
//
//   Numéros    RAP-AAAA-T1 … T4 (trimestriels), RAP-AAAA-A (annuel), calculés par la base. Premier : RAP-2026-T4 (lancement
//              d’ORBITE le 7 novembre 2026, rapport partiel assumé comme tel).
//   Cycle      Préparer (brouillon : compilé depuis ORBITE, recompilable, Mot du Centre modifiable) → Émettre (après la fin de
//              la période, base) : contenu figé (copie JSON), date d’émission, sceau daté apposé et consigné. Un rapport émis
//              ne se modifie plus et ne se supprime pas (base). PDF : impression du navigateur (« Enregistrer en PDF »).
//   Contenu    1 Décisions · 2 Promesses (taux de tenue) · 3 Décorations · 4 Dossiers · 5 Grades · 6 Registre des objets ·
//              7 Mot du Centre (seul passage rédigé à la main). L’annuel ajoute une page de statistiques comparatives
//              (année vs année précédente).
//   Règles de calcul (période = du premier au dernier jour, dates à l’heure de Montréal) :
//     Promesses : actions promises (à une personne, ou interruption avec demandeur), créées dans la période.
//       Tenue = terminée au plus tard à son échéance. Rompue = terminée après l’échéance, ou échéance dépassée sans être
//       terminée (à la fin de la période, ou aujourd’hui si la période n’est pas finie). Sans échéance : comptée à part,
//       hors du taux. Annulée : comptée à part, hors du taux. Taux de tenue = tenues ÷ (tenues + rompues).
//     Décisions : entrées en vigueur = datées dans la période; remplacées = leur remplaçante est datée dans la période;
//       annulées = annulées dans la période.
//     Dossiers : ouverts (date d’ouverture) et clos (date de clôture) dans la période, avec les bilans.
//     Grades : changements consignés dans la période (historique depuis la migration 20261208); cartes échues à la fin
//       de la période (« valide jusqu’au » dépassé).
//     Registre : objets enregistrés dans la période, vérifications (conformes / problèmes), échéances dépassées à la fin.
import { aujourdhuiISO, dateLongue, imprimerHtml, codeGrade } from './lot15.js';
import { deco } from './lot19.js';
import { numero, avecNumero } from './tickets.js';

const LANCEMENT = '2026-11-07';
const PREMIER = { annee: 2026, trimestre: 4 };
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export function periode(type, annee, trimestre) {
  if (type === 'annuel') return { debut: `${annee}-01-01`, fin: `${annee}-12-31` };
  const m1 = (trimestre - 1) * 3 + 1, fin = new Date(Date.UTC(annee, m1 + 2, 0)).toISOString().slice(0, 10);
  return { debut: `${annee}-${String(m1).padStart(2, '0')}-01`, fin };
}
export const numeroRapport = (type, annee, trimestre) => `RAP-${annee}-${type === 'annuel' ? 'A' : 'T' + trimestre}`;
export function libPeriode(type, annee, trimestre) {
  if (type === 'annuel') return `Rapport annuel ${annee}`;
  const m1 = (trimestre - 1) * 3;
  return `Rapport trimestriel · ${MOIS[m1]} à ${MOIS[m1 + 2]} ${annee}`;
}

export function installerLot24(c) {
  const { sb, S, esc, toast, parId, dialogue, rendre } = c;
  const actif = () => Array.isArray(S.rapports);
  const MSG_MIGRATION = 'Ce module demande la migration <code>20261208_bureaucratie_centre.sql</code> (dossier supabase/migrations). Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.';
  const mtl = v => !v ? '' : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(v));
  const dans = (v, p) => { const j = mtl(v); return !!j && j >= p.debut && j <= p.fin; };
  const L23 = () => c.lot23();

  /* =====================================================================
     COMPILATION
     ===================================================================== */
  function compiler(type, annee, trimestre) {
    const p = periode(type, annee, trimestre), auj = aujourdhuiISO(), ref = p.fin < auj ? p.fin : auj;
    const C = { numero: numeroRapport(type, annee, trimestre), type, annee, trimestre: trimestre || null, debut: p.debut, fin: p.fin, compile_le: new Date().toISOString(),
      partiel: p.debut < LANCEMENT && p.fin >= LANCEMENT ? `Période partielle : ORBITE est en service depuis le ${dateLongue(LANCEMENT)}.` : '' };

    // 1. Décisions
    const D = S.decisions || [], decN = id => D.find(x => x.id === id);
    C.decisions = {
      nouvelles: D.filter(d => dans(d.date_decision, p)).sort((a, b) => a.sequence - b.sequence)
        .map(d => ({ numero: d.numero, titre: d.titre, date: d.date_decision, statut: d.statut, remplace: d.remplace_id ? decN(d.remplace_id)?.numero || '' : '' })),
      remplacees: D.filter(d => d.statut === 'remplacee').map(d => ({ d, par: D.find(x => x.remplace_id === d.id && x.statut !== 'annulee') }))
        .filter(x => x.par && dans(x.par.date_decision, p)).map(x => ({ numero: x.d.numero, titre: x.d.titre, par: x.par.numero })),
      annulees: D.filter(d => d.statut === 'annulee' && dans(d.annulee_le, p)).map(d => ({ numero: d.numero, titre: d.titre, motif: d.motif_annulation || '' })),
    };

    // 2. Promesses
    const estPromesse = a => a.type !== 'Événement' && (a.promis_a_id || (a.interruption && a.demandeur));
    const pr = { faites: 0, tenues: 0, rompues: 0, en_cours: 0, sans_echeance: 0, annulees: 0, liste: [] };
    (S.actions || []).filter(a => estPromesse(a) && dans(a.cree_le, p)).forEach(a => {
      pr.faites++;
      let etat;
      if (a.statut === 'Annulé') etat = 'annulee';
      else if (a.statut === 'Abandonné') etat = 'rompues'; // lot 27 : une promesse abandonnée n’a pas été tenue
      else if (!a.echeance) etat = 'sans_echeance';
      else if (a.statut === 'Terminé') etat = mtl(a.realisee_le || a.maj_le) <= a.echeance ? 'tenues' : 'rompues';
      else etat = a.echeance < ref ? 'rompues' : 'en_cours';
      pr[etat === 'annulee' ? 'annulees' : etat]++;
      pr.liste.push({ numero: numero('actions', a), titre: a.titre, a: parId(S.personnes || [], a.promis_a_id)?.nom || a.demandeur || '', echeance: a.echeance || '', etat });
    });
    pr.taux = pr.tenues + pr.rompues ? Math.round(100 * pr.tenues / (pr.tenues + pr.rompues)) : null;
    C.promesses = pr;

    // 3. Décorations
    const att = (S.decoAttributions || []).filter(a => !a.annulee && dans(a.date_attribution, p));
    const compte = (l, k) => Object.entries(l.reduce((m, x) => { m[k(x)] = (m[k(x)] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'));
    C.decorations = { total: att.length,
      parDistinction: compte(att, a => `${a.decoration_num} · ${deco(a.decoration_num)?.nom || ''}`).map(([k, n]) => ({ k, n })),
      parPersonne: compte(att, a => parId(S.personnes || [], a.personne_id)?.nom || 'Personne retirée').map(([k, n]) => ({ k, n })),
      liste: att.sort((a, b) => a.date_attribution.localeCompare(b.date_attribution)).map(a => ({ numero: a.numero_attribution, nom: deco(a.decoration_num)?.nom || a.decoration_num, personne: parId(S.personnes || [], a.personne_id)?.nom || '', date: a.date_attribution })) };

    // 4. Dossiers
    const P = S.projets || [];
    C.dossiers = {
      ouverts: P.filter(x => dans(x.date_ouverture || x.cree_le, p)).map(x => ({ numero: numero('projets', x), titre: x.titre, date: x.date_ouverture || mtl(x.cree_le), objectif: x.objectif || '' })).sort((a, b) => a.numero.localeCompare(b.numero)),
      clos: P.filter(x => x.date_cloture && dans(x.date_cloture, p)).map(x => ({ numero: numero('projets', x), titre: x.titre, statut: x.statut, date: x.date_cloture,
        resultat: ['Annulé', 'Abandonné'].includes(x.statut) ? x.motif_annulation : x.resultat_obtenu, marche: x.bilan_marche || '', coince: x.bilan_coince || '', autrement: x.bilan_autrement || '' })).sort((a, b) => a.numero.localeCompare(b.numero)),
      actifsFin: P.filter(x => !x.date_cloture && mtl(x.date_ouverture || x.cree_le) <= p.fin && !['Terminé', 'Annulé', 'Abandonné'].includes(x.statut)).length,
      clotureACompleter: P.filter(x => ['Terminé', 'Annulé', 'Abandonné'].includes(x.statut) && !x.date_cloture).map(x => numero('projets', x)),
    };

    // 5. Grades
    const g = v => v == null ? '—' : `${v} (${codeGrade(v)})`;
    C.grades = {
      changements: (S.gradesHist || []).filter(h => dans(h.change_le, p)).sort((a, b) => String(a.change_le).localeCompare(String(b.change_le)))
        .map(h => ({ nom: parId(S.personnes || [], h.personne_id)?.nom || 'Personne retirée', ancien: g(h.ancien_grade), nouveau: g(h.nouveau_grade), date: mtl(h.change_le) })),
      cartesEchues: (S.personnes || []).filter(x => x.grade != null && x.valide_jusqu_au && x.valide_jusqu_au < ref)
        .map(x => ({ nom: x.nom, numero: x.numero_enregistrement || '', jusquau: x.valide_jusqu_au })).sort((a, b) => a.jusquau.localeCompare(b.jusquau)),
      historiqueDepuis: '2026-12-08',
    };

    // 6. Registre des objets
    const O = S.regObjets || [], V = S.regVerifs || [];
    const vp = V.filter(v => dans(v.date_verification, p));
    C.registre = {
      nouveaux: O.filter(o => dans(o.cree_le, p)).map(o => ({ numero: o.numero_enregistrement, libelle: o.libelle })),
      verifications: { total: vp.length, conformes: vp.filter(v => v.resultat === 'conforme').length, problemes: vp.filter(v => v.resultat === 'probleme').length },
      echeancesDepassees: O.filter(o => o.etat !== 'archive' && o.date_echeance && o.date_echeance < ref).map(o => ({ numero: o.numero_enregistrement, libelle: o.libelle, echeance: o.date_echeance })),
    };

    // Annuel : statistiques comparatives avec l’année précédente.
    if (type === 'annuel') {
      const prec = annee - 1 >= PREMIER.annee ? compilerResume('annuel', annee - 1) : null;
      const r = resume(C);
      C.comparatif = { annee_prec: annee - 1, lignes: Object.entries(r).map(([k, v]) => [k, v, prec ? prec[k] : null]) };
    }
    return C;
  }
  const compilerResume = (type, annee, tri) => resume(compiler(type, annee, tri));
  function resume(C) {
    return {
      'Décisions entrées en vigueur': C.decisions.nouvelles.length, 'Décisions remplacées': C.decisions.remplacees.length, 'Décisions annulées': C.decisions.annulees.length,
      'Promesses faites': C.promesses.faites, 'Taux de tenue (%)': C.promesses.taux, 'Attributions de décorations': C.decorations.total,
      'Dossiers ouverts': C.dossiers.ouverts.length, 'Dossiers clos': C.dossiers.clos.length, 'Changements de grade': C.grades.changements.length,
      'Objets enregistrés': C.registre.nouveaux.length, 'Vérifications': C.registre.verifications.total,
    };
  }

  /* =====================================================================
     RENDU DU RAPPORT (papier)
     ===================================================================== */
  function corpsRapport(C, mot) {
    const t = (lignes, vide = '(aucun)') => lignes.length ? `<table class="acte-table">${lignes.map(([a, b]) => `<tr><th>${esc(a)}</th><td>${b}</td></tr>`).join('')}</table>` : `<p class="aide-papier">${vide}</p>`;
    const d = C.decisions, pr = C.promesses, dc = C.decorations, ds = C.dossiers, g = C.grades, r = C.registre;
    const ETAT = { tenues: 'tenue', rompues: 'rompue', en_cours: 'en cours', sans_echeance: 'sans échéance', annulee: 'annulée' };
    return `${C.partiel ? `<p class="aide-papier"><i>${esc(C.partiel)}</i></p>` : ''}
      <h3>1. Décisions</h3><p>${d.nouvelles.length} entrée${d.nouvelles.length > 1 ? 's' : ''} en vigueur · ${d.remplacees.length} remplacée${d.remplacees.length > 1 ? 's' : ''} · ${d.annulees.length} annulée${d.annulees.length > 1 ? 's' : ''}</p>
      ${t(d.nouvelles.map(x => [x.numero, `${esc(x.titre)} <span class="aide-papier">(${esc(x.date)}${x.remplace ? ', remplace ' + esc(x.remplace) : ''}${x.statut !== 'en_vigueur' ? ', aujourd’hui ' + (x.statut === 'annulee' ? 'annulée' : 'remplacée') : ''})</span>`]))}
      ${d.remplacees.length ? t(d.remplacees.map(x => [x.numero, `${esc(x.titre)} <i>— remplacée par ${esc(x.par)}</i>`])) : ''}
      ${d.annulees.length ? t(d.annulees.map(x => [x.numero, `${esc(x.titre)} <i>— annulée : ${esc(x.motif)}</i>`])) : ''}
      <h3>2. Promesses</h3><p>${pr.faites} faite${pr.faites > 1 ? 's' : ''} · ${pr.tenues} tenue${pr.tenues > 1 ? 's' : ''} · ${pr.rompues} rompue${pr.rompues > 1 ? 's' : ''} · ${pr.en_cours} en cours · ${pr.sans_echeance} sans échéance${pr.annulees ? ` · ${pr.annulees} annulée${pr.annulees > 1 ? 's' : ''}` : ''}
        — <b>taux de tenue ${pr.taux == null ? 'non calculable (aucune promesse échue)' : pr.taux + ' %'}</b>${pr.taux != null ? ` (${pr.tenues} sur ${pr.tenues + pr.rompues} échues)` : ''} · alimente la DEC-02 Fiabilité</p>
      ${t(pr.liste.map(x => [x.numero || '—', `${esc(x.titre)} <span class="aide-papier">· à ${esc(x.a)}${x.echeance ? ' · échéance ' + esc(x.echeance) : ''} · ${ETAT[x.etat] || x.etat}</span>`]), '(aucune promesse faite dans la période)')}
      <h3>3. Décorations</h3><p>${dc.total} attribution${dc.total > 1 ? 's' : ''}</p>
      ${dc.total ? `<div class="deux-col">${t(dc.parDistinction.map(x => [x.k, String(x.n)]))}${t(dc.parPersonne.map(x => [x.k, String(x.n)]))}</div>` : ''}
      <h3>4. Dossiers</h3><p>${ds.ouverts.length} ouvert${ds.ouverts.length > 1 ? 's' : ''} · ${ds.clos.length} clos · ${ds.actifsFin} en cours à la fin de la période${ds.clotureACompleter.length ? ` · clôture à compléter : ${esc(ds.clotureACompleter.join(', '))}` : ''}</p>
      ${t(ds.ouverts.map(x => [x.numero, `${esc(x.titre)} <span class="aide-papier">(ouvert le ${esc(x.date)})</span>`]), '(aucun dossier ouvert)')}
      ${ds.clos.map(x => `<div class="bilan-papier"><b>${esc(x.numero)} · ${esc(x.titre)}</b> — ${esc(x.statut.toLowerCase())} le ${esc(x.date)}<br>${['Annulé', 'Abandonné'].includes(x.statut) ? 'Motif' : 'Résultat'} : ${esc(x.resultat || '—')}<br>
        Ce qui a marché : ${esc(x.marche || '—')} · Ce qui a coincé : ${esc(x.coince || '—')} · À refaire autrement : ${esc(x.autrement || '—')}</div>`).join('')}
      <h3>5. Grades</h3>${t(g.changements.map(x => [x.nom, `${esc(x.ancien)} → ${esc(x.nouveau)} <span class="aide-papier">(${esc(x.date)})</span>`]), `(aucun changement consigné; historique tenu depuis le ${dateLongue(g.historiqueDepuis)})`)}
      <p>Cartes échues à renouveler : ${g.cartesEchues.length ? g.cartesEchues.map(x => `${esc(x.nom)}${x.numero ? ' (' + esc(x.numero) + ')' : ''}, échue le ${esc(x.jusquau)}`).join(' · ') : 'aucune'}</p>
      <h3>6. Registre des objets</h3><p>${r.nouveaux.length} objet${r.nouveaux.length > 1 ? 's' : ''} enregistré${r.nouveaux.length > 1 ? 's' : ''} · ${r.verifications.total} vérification${r.verifications.total > 1 ? 's' : ''} (${r.verifications.conformes} conforme${r.verifications.conformes > 1 ? 's' : ''}, ${r.verifications.problemes} problème${r.verifications.problemes > 1 ? 's' : ''}) · ${r.echeancesDepassees.length} échéance${r.echeancesDepassees.length > 1 ? 's' : ''} dépassée${r.echeancesDepassees.length > 1 ? 's' : ''}</p>
      ${r.echeancesDepassees.length ? t(r.echeancesDepassees.map(x => [x.numero, `${esc(x.libelle)} <span class="aide-papier">(échéance ${esc(x.echeance)})</span>`])) : ''}
      ${C.comparatif ? `<h3>Statistiques comparatives · ${C.annee} vs ${C.comparatif.annee_prec}</h3><table class="acte-table comparatif"><tr><th></th><th>${C.annee}</th><th>${C.comparatif.annee_prec}</th></tr>
        ${C.comparatif.lignes.map(([k, a, b]) => `<tr><th>${esc(k)}</th><td>${a ?? '—'}</td><td>${b ?? '<span class="aide-papier">—</span>'}</td></tr>`).join('')}</table>` : ''}
      <h3>7. Mot du Centre</h3><p class="mot-papier">${mot ? esc(mot) : '<span class="aide-papier">(à rédiger)</span>'}</p>`;
  }
  function htmlRapport(r, C, { sceller }) {
    return L23().pageActe({ registre: `${libPeriode(r.type, r.annee, r.trimestre)} · du ${C.debut} au ${C.fin}`, numero: r.numero, titre: '', date: r.date_emission || '',
      sceller, filigrane: r.statut === 'emis' ? '' : 'BROUILLON — non émis', corps: corpsRapport(C, r.mot_du_centre) });
  }

  /* =====================================================================
     VUE « RAPPORTS »
     ===================================================================== */
  // Périodes attendues : chaque trimestre depuis T4 2026 jusqu’au trimestre en cours, et chaque année depuis 2026.
  function attendus() {
    const auj = aujourdhuiISO(), an = +auj.slice(0, 4), tri = Math.floor((+auj.slice(5, 7) - 1) / 3) + 1, l = [];
    for (let a = PREMIER.annee; a <= an; a++) {
      for (let t = a === PREMIER.annee ? PREMIER.trimestre : 1; t <= (a === an ? tri : 4); t++) l.push({ type: 'trimestriel', annee: a, trimestre: t });
      l.push({ type: 'annuel', annee: a, trimestre: null });
    }
    return l.map(x => ({ ...x, numero: numeroRapport(x.type, x.annee, x.trimestre), ...periode(x.type, x.annee, x.trimestre) }));
  }
  function etatLigne(x, r) {
    const auj = aujourdhuiISO();
    if (r?.statut === 'emis') return `<span class="pastille st-Terminé" data-st="Terminé">Émis</span><span>le ${esc(r.date_emission)}</span>`;
    const limite = x.type === 'annuel' ? `${x.annee + 1}-01-31` : (() => { const d = new Date(x.fin + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 15); return d.toISOString().slice(0, 10); })();
    const quand = x.fin >= auj ? `Période en cours · à émettre du ${dateLongue(plusUn(x.fin))} au ${dateLongue(limite)}` : auj > limite ? `<span class="retard">En retard : à émettre au plus tard le ${dateLongue(limite)}</span>` : `À émettre d’ici le ${dateLongue(limite)}`;
    return `${r ? '<span class="pastille st-À traiter" data-st="À traiter">Brouillon</span>' : ''}<span>${quand}</span>`;
  }
  const plusUn = iso => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
  function vueRapports(v) {
    const tete = `<div class="entete-vue"><div><h1>Rapports du Centre</h1><p class="sous-titre">Compilés depuis ORBITE, numérotés, scellés et archivés. Un rapport émis ne se modifie plus (un erratum serait une nouvelle pièce).</p></div></div>`;
    if (!actif()) { v.innerHTML = tete + `<section class="bloc"><div class="vide">${MSG_MIGRATION}</div></section>`; return; }
    const l = attendus().reverse();
    v.innerHTML = tete + `<section class="bloc"><ul class="lignes">${l.map(x => {
      const r = S.rapports.find(y => y.numero === x.numero);
      return `<li class="ligne ligne-dcs ${r?.statut === 'emis' ? '' : x.fin >= aujourdhuiISO() && !r ? 'passe' : ''}" data-rap="${x.numero}" role="button" tabindex="0">
        <span class="reg-num dcs-num">${esc(x.numero)}</span>
        <div><div class="titre">${esc(libPeriode(x.type, x.annee, x.trimestre))}${x.debut < LANCEMENT && x.fin >= LANCEMENT ? ' <span class="aide">(partiel : lancement d’ORBITE le 7 novembre 2026)</span>' : ''}</div>
          <div class="meta">${etatLigne(x, r)}</div></div>
        <div class="droite">${r?.statut === 'emis' ? 'Ouvrir' : r ? 'Continuer' : 'Préparer'}</div></li>`;
    }).join('')}</ul></section>${L23().blocAppositions()}`;
    v.querySelectorAll('[data-rap]').forEach(el => { const go = () => ouvrirParNumero(el.dataset.rap); el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter') go(); }; });
  }
  async function ouvrirParNumero(num) {
    const x = attendus().find(y => y.numero === num); if (!x) return;
    let r = S.rapports.find(y => y.numero === num);
    if (!r) {
      const ins = await sb.from('rapports').insert({ type: x.type, annee: x.annee, trimestre: x.trimestre, periode_debut: x.debut, periode_fin: x.fin, contenu: compiler(x.type, x.annee, x.trimestre) }).select('*').single();
      if (ins.error) return toast('Échec : ' + ins.error.message);
      r = ins.data; S.rapports.push(r); toast(`${r.numero} préparé (brouillon)`);
    }
    ouvrirRapport(r);
  }

  /* =====================================================================
     FICHE D’UN RAPPORT (aperçu, Mot du Centre, émission)
     ===================================================================== */
  function ouvrirRapport(r) {
    if (!r) return;
    const emis = r.statut === 'emis', auj = aujourdhuiISO();
    let C = emis ? r.contenu : compiler(r.type, r.annee, r.trimestre);
    const peutEmettre = !emis && r.periode_fin < auj;
    const d = dialogue(`<form class="fiche-rapport">
      <div class="tete-d"><h2><span class="tk">${esc(r.numero)}</span>${esc(libPeriode(r.type, r.annee, r.trimestre))}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><div class="champ large apercu-rapport" data-apercu>${htmlRapport(r, C, { sceller: emis })}</div>
        ${emis ? '' : `<label class="champ large"><span>7. Mot du Centre <i class="aide">(un paragraphe libre — le seul passage rédigé à la main)</i></span><textarea name="mot" rows="4">${esc(r.mot_du_centre || '')}</textarea></label>
        <p class="aide champ large">${peutEmettre ? 'À l’émission : contenu recompilé puis figé, numéro et sceau daté du jour, consigné au registre des appositions. Irréversible.' : `L’émission s’ouvre après la fin de la période (le ${esc(dateLongue(plusUn(r.periode_fin)))}). D’ici là, le brouillon se recompile à chaque ouverture.`}</p>`}</div>
      <div class="pied">${emis ? `<span class="aide gauche">Émis le ${esc(r.date_emission)} · contenu figé</span><button type="button" class="btn" data-imprimer>🖨 Imprimer / PDF (scellé)</button>`
        : `<button type="button" class="btn gauche" data-apercu-pdf>🖨 Aperçu PDF (brouillon)</button><button type="button" class="btn" data-fermer>Fermer</button><button type="submit" class="btn">Enregistrer le brouillon</button>
           <button type="button" class="btn primaire" data-emettre ${peutEmettre ? '' : 'disabled'}>Émettre ${esc(r.numero)}</button>`}</div>
    </form>`, async fd => {
      if (emis) return;
      const u = await sb.from('rapports').update({ mot_du_centre: (fd.get('mot') || '').toString().trim() || null, contenu: C }).eq('id', r.id).select('*').single();
      if (u.error) { toast('Échec : ' + u.error.message); return false; }
      Object.assign(r, u.data); toast('Brouillon enregistré'); rendre();
    });
    d.classList.add('dialogue-rapport');
    const mot = d.querySelector('[name=mot]');
    if (mot) mot.oninput = () => { r.mot_du_centre = mot.value; d.querySelector('[data-apercu]').innerHTML = htmlRapport(r, C, { sceller: false }); };
    d.querySelector('[data-apercu-pdf]')?.addEventListener('click', () => imprimerHtml(htmlRapport({ ...r, mot_du_centre: mot?.value }, C, { sceller: false })));
    d.querySelector('[data-imprimer]')?.addEventListener('click', async () => { await L23().apposer('rapport', r.id, r.numero, 'Rapport (impression / PDF)'); imprimerHtml(htmlRapport(r, r.contenu, { sceller: true })); });
    const be = d.querySelector('[data-emettre]');
    if (be) be.onclick = async () => {
      if (be.dataset.ok !== '1') { be.dataset.ok = '1'; be.textContent = `Confirmer l’émission de ${r.numero} (irréversible)`; return; }
      be.disabled = true;
      C = compiler(r.type, r.annee, r.trimestre);
      const u = await sb.from('rapports').update({ statut: 'emis', date_emission: aujourdhuiISO(), contenu: C, mot_du_centre: (mot?.value || '').trim() || null }).eq('id', r.id).select('*').single();
      if (u.error) { be.disabled = false; return toast('Échec : ' + u.error.message); }
      Object.assign(r, u.data);
      await L23().apposer('rapport', r.id, r.numero, 'Émission');
      toast(`${r.numero} émis et scellé`); d.close(); rendre(); ouvrirRapport(r);
    };
  }

  /* ---------- Recherche globale (Ctrl K) ---------- */
  function sources() {
    if (!actif()) return [];
    return [['Rapports', S.rapports, r => [r.numero, libPeriode(r.type, r.annee, r.trimestre)], r => `${r.numero} · ${libPeriode(r.type, r.annee, r.trimestre)}`,
      r => r.statut === 'emis' ? `Émis le ${r.date_emission}` : 'Brouillon', r => ouvrirRapport(r)]];
  }

  return { actif, vues: { rapports: vueRapports }, ouvrirRapport, compiler, sources };
}
