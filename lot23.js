// ORBITE · Lot 23 : bureaucratie du Centre — registre des décisions, dossiers de projets, sceau
// (migration supabase/migrations/20261208_bureaucratie_centre.sql). Les rapports sont dans lot24.js.
//
//   Décisions      DCS-AAAA-NNN attribué par la base (année de la date de décision, séquence sans trou). Titre et justification
//                  obligatoires, portée Personnel / Professionnel / Les deux, « Remplace » (l’ancienne passe Remplacée par la
//                  base), liens vers projets, personnes, objets du registre, actions. Rien ne se supprime : « Annuler la
//                  décision… » (motif obligatoire, irréversible). Une décision annulée qui en remplaçait une autre remet
//                  l’ancienne en vigueur (base). Signée par le Centre (fiche « C’est ma fiche »).
//   Dossiers       PRJ-AAAA-NNN (projets.numero_dossier) remplace PRJ-0012 partout (tickets.js). Acte d’ouverture = objectif,
//                  responsable, échéance visée (cible), critère de réussite (formulaire du projet). Acte de clôture quand le
//                  projet passe Terminé, Annulé ou Abandonné : résultat (ou motif d’annulation), bilan en 3 lignes, date. Dossier clos =
//                  lecture seule (base); rouvrir = nouvelle décision DCS (justification obligatoire).
//   Sceau          sceau.js. Apposé seulement sur un acte enregistré (décision, clôture, attribution, rapport émis); chaque
//                  apposition est consignée dans sceaux_apposes (ajout seulement).
import { tout } from './lecture.js';
import { tk, numero, avecNumero } from './tickets.js';
import { boutonPdf } from './pdf.js'; // lot 39 : bouton « PDF ▾ » des fiches
import { sceauSVG, sceauReduitSVG, telechargerPNG } from './sceau.js';
import { dateLongue, aujourdhuiISO, imprimerHtml, plaquetteSVG } from './lot15.js';

export const PORTEES = [['personnel', 'Personnel'], ['professionnel', 'Professionnel'], ['les_deux', 'Les deux']];
export const STATUTS_DEC = { en_vigueur: ['En vigueur', 'Terminé'], remplacee: ['Remplacée', 'En pause'], annulee: ['Annulée', 'Bloqué'] };
export const TYPES_LIEN_DEC = { projet: 'Projet', personne: 'Personne', objet: 'Objet du registre', action: 'Action' };

export function installerLot23(c) {
  const { sb, S, esc, toast, parId, dialogue, rendre, rafraichir } = c;
  const actif = () => Array.isArray(S.decisions);
  const dossiersActifs = () => (S.projets || []).some(p => p.numero_dossier);
  const MSG_MIGRATION = 'Ce module demande la migration <code>20261208_bureaucratie_centre.sql</code> (dossier supabase/migrations). Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.';
  const norm = t => (t ?? '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const centre = () => (S.personnes || []).find(p => p.est_titulaire) || null;
  const libPortee = k => PORTEES.find(x => x[0] === k)?.[1] || k || '';
  const tampon = d => { const [l, st] = STATUTS_DEC[d.statut] || [d.statut, '']; return `<span class="pastille st-${st}" data-st="${st}">${l}</span>`; };
  const decision = id => parId(S.decisions || [], id);
  const remplacante = d => (S.decisions || []).find(x => x.remplace_id === d.id && x.statut !== 'annulee');
  const liensDe = d => (S.decisionsLiens || []).filter(l => l.decision_id === d.id);
  const jour = iso => iso ? String(iso).slice(0, 10) : '';

  /* =====================================================================
     SIGNATURE, SCEAU, APPOSITIONS
     ===================================================================== */
  function signatureHtml(date) {
    const ce = centre();
    if (!ce) return '<span class="aide">Aucune fiche « C’est ma fiche » : coche-la sur ta fiche personne (Parties prenantes) pour signer au nom du Centre.</span>';
    return `<span class="signe-centre">${ce.grade === 20 ? plaquetteSVG(20, 18) : ''}<b>${esc(ce.nom)}</b> · ${esc(ce.numero_enregistrement || '')}${ce.numero_personnel ? ' · ' + esc(ce.numero_personnel) : ''}${date ? ` · <span class="aide">${esc(date)}</span>` : ''}</span>`;
  }
  const numeroCentre = () => centre()?.numero_personnel || '';
  const sceau = (date, taille = 150) => sceauSVG({ bas: numeroCentre(), date, taille });
  // Consigne une apposition du sceau (registre en ajout seulement). Ne bloque jamais l’impression.
  async function apposer(type_acte, acte_id, numero_acte, document) {
    const r = await sb.from('sceaux_apposes').insert({ type_acte, acte_id: acte_id || null, numero_acte, document }).select('*').single();
    if (r.error) { toast('Sceau apposé, mais non consigné : ' + r.error.message); return; }
    (S.sceaux || (S.sceaux = [])).unshift(r.data);
  }
  // Page d’acte imprimable (papier clair, fiable à l’impression comme à l’écran).
  function pageActe({ registre, numero: num, titre, lignes = [], date, sceller = true, filigrane = '', corps = '' }) {
    const ce = centre();
    return `<div class="acte-papier">
      <div class="acte-tete"><div><b>CENTRE</b><br><span>${esc(registre)}</span></div><div class="acte-num">${esc(num)}</div></div>
      ${filigrane ? `<p class="acte-filigrane">${esc(filigrane)}</p>` : ''}
      ${titre ? `<h2 class="acte-titre">${esc(titre)}</h2>` : ''}
      ${lignes.length ? `<table class="acte-table">${lignes.filter(([, v]) => v).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : ''}
      ${corps}
      <div class="acte-pied"><div>Signé par le Centre<br><b>${esc(ce?.nom || '—')}</b>${ce?.numero_enregistrement ? ' · ' + esc(ce.numero_enregistrement) : ''}${ce?.numero_personnel ? ' · ' + esc(ce.numero_personnel) : ''}<br>
        <span>${sceller ? 'Scellé le ' + esc(aujourdhuiISO()) : 'Non scellé'}</span></div>${sceller ? sceau(date, 140) : ''}</div>
    </div>`;
  }
  async function imprimerScelle(html, type, id, num, document = 'Acte scellé (impression)') {
    await apposer(type, id, num, document);
    imprimerHtml(html);
  }
  async function pngScelle(type, id, num, date) {
    try { await telechargerPNG(sceau(date, 200), `sceau-${num}.png`); await apposer(type, id, num, 'Sceau PNG'); toast('Sceau téléchargé et consigné'); }
    catch (e) { toast('Échec : ' + (e.message || e)); }
  }

  /* =====================================================================
     LIENS (projets, personnes, objets, actions)
     ===================================================================== */
  function cible(l) {
    switch (l.type_cible) {
      case 'projet': { const p = parId(S.projets || [], l.cible_id); return p ? { html: tk('projets', p) + esc(p.titre), texte: avecNumero('projets', p, p.titre) } : null; }
      case 'personne': { const p = parId(S.personnes || [], l.cible_id); return p ? { html: '👤 ' + esc(p.nom), texte: p.nom } : null; }
      case 'objet': { const o = parId(S.regObjets || [], l.cible_id); return o ? { html: `<span class="tk">${esc(o.numero_enregistrement)}</span>${esc(o.libelle)}`, texte: `${o.numero_enregistrement} · ${o.libelle}` } : null; }
      case 'action': { const a = parId(S.actions || [], l.cible_id); return a ? { html: tk('actions', a) + esc(a.titre), texte: avecNumero('actions', a, a.titre) } : null; }
    }
    return null;
  }
  function candidatsLien(q) {
    const mots = norm(q).split(/\s+/).filter(Boolean); if (!mots.length) return [];
    const ok = t => { const n = norm(t); return mots.every(m => n.includes(m)); };
    return [
      ...(S.projets || []).filter(p => ok(avecNumero('projets', p, p.titre))).map(p => ({ type_cible: 'projet', cible_id: p.id })),
      ...(S.personnes || []).filter(p => ok(p.nom)).map(p => ({ type_cible: 'personne', cible_id: p.id })),
      ...(S.regObjets || []).filter(o => ok(`${o.numero_enregistrement} ${o.libelle}`)).map(o => ({ type_cible: 'objet', cible_id: o.id })),
      ...(S.actions || []).filter(a => a.type !== 'Routine' && ok(avecNumero('actions', a, a.titre))).map(a => ({ type_cible: 'action', cible_id: a.id })),
    ].slice(0, 10);
  }

  /* =====================================================================
     VUE « DÉCISIONS »
     ===================================================================== */
  function ligneDecision(d) {
    const rp = remplacante(d), anc = d.remplace_id && decision(d.remplace_id);
    const liens = liensDe(d).map(cible).filter(Boolean);
    return `<li class="ligne ligne-dcs ${d.statut === 'annulee' ? 'ferme' : d.statut === 'remplacee' ? 'passe' : ''}" data-dcs="${d.id}" role="button" tabindex="0">
      <span class="reg-num dcs-num">${esc(d.numero)}</span>
      <div><div class="titre">${esc(d.titre)}</div>
        <div class="meta">${tampon(d)}<span>${esc(libPortee(d.portee))}</span>${anc ? `<span>Remplace ${esc(anc.numero)}</span>` : ''}${d.statut === 'remplacee' && rp ? `<span>Remplacée par ${esc(rp.numero)}</span>` : ''}
          ${d.statut === 'annulee' ? `<span class="retard">Annulée : ${esc(d.motif_annulation || '')}</span>` : ''}${liens.slice(0, 3).map(x => `<span>${x.html}</span>`).join('')}${liens.length > 3 ? `<span>+${liens.length - 3}</span>` : ''}</div></div>
      <div class="droite">${esc(d.date_decision)}</div></li>`;
  }
  function vueDecisions(v) {
    const tete = `<div class="entete-vue"><div><h1>Registre des décisions</h1><p class="sous-titre">Ce que le Centre a décidé, quand, pourquoi, et ce que ça remplace. La décision fait foi.</p></div>
      <div class="boutons">${actif() ? '<button class="btn primaire" id="nouvelleDcs">Nouvelle décision</button>' : ''}</div></div>`;
    if (!actif()) { v.innerHTML = tete + `<section class="bloc"><div class="vide">${MSG_MIGRATION}</div></section>`; return; }
    const f = S.filtres;
    const annees = [...new Set(S.decisions.map(d => d.annee))].sort((a, b) => b - a);
    const an = f.anDcs ?? (annees[0] ? String(annees[0]) : '');
    const opt = (val, lib, cur) => `<option value="${esc(val)}" ${String(val) === String(cur ?? '') ? 'selected' : ''}>${esc(lib)}</option>`;
    v.innerHTML = tete + `<div class="outils">
        <input type="search" id="qDcs" placeholder="Numéro (DCS-2026-004), titre, justification…" value="${esc(f.qDcs || '')}" aria-label="Chercher une décision">
        <select id="anDcs" aria-label="Année">${opt('', 'Toutes les années', an)}${annees.map(a => opt(a, a, an)).join('')}</select>
        <select id="stDcs" aria-label="Statut">${opt('', 'Tous les statuts', f.stDcs)}${Object.entries(STATUTS_DEC).map(([k, [l]]) => opt(k, l, f.stDcs)).join('')}</select>
        <select id="poDcs" aria-label="Portée">${opt('', 'Toutes les portées', f.poDcs)}${PORTEES.map(([k, l]) => opt(k, l, f.poDcs)).join('')}</select></div>
      <section class="bloc"><header><h2><span id="titreDcs"></span> <span class="nb" id="nbDcs"></span></h2><span class="aide">Séquence annuelle sans trou : les annulées restent dans la suite.</span></header>
        <ul class="lignes" id="listeDcs"></ul></section>`;
    const dessiner = () => {
      const mots = norm(f.qDcs).split(/\s+/).filter(Boolean);
      const l = S.decisions.filter(d => (!an || String(d.annee) === an) && (!f.stDcs || d.statut === f.stDcs) && (!f.poDcs || d.portee === f.poDcs)
        && (!mots.length || mots.every(m => norm([d.numero, d.titre, d.justification, d.motif_annulation, ...liensDe(d).map(x => cible(x)?.texte)].join(' ')).includes(m))))
        .sort((a, b) => b.annee - a.annee || b.sequence - a.sequence);
      v.querySelector('#titreDcs').textContent = an ? `Décisions ${an}` : 'Décisions';
      v.querySelector('#nbDcs').textContent = l.length;
      v.querySelector('#listeDcs').innerHTML = l.map(ligneDecision).join('') || `<li class="vide">${S.decisions.length ? 'Aucune décision pour ces filtres.' : 'Aucune décision consignée. « Nouvelle décision » ouvre le registre (DCS-AAAA-001).'}</li>`;
      v.querySelectorAll('[data-dcs]').forEach(el => { const go = () => ouvrirDecision(decision(el.dataset.dcs)); el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter') go(); }; });
    };
    v.querySelector('#qDcs').oninput = e => { f.qDcs = e.target.value; dessiner(); };
    [['anDcs', 'anDcs'], ['stDcs', 'stDcs'], ['poDcs', 'poDcs']].forEach(([id, k]) => v.querySelector('#' + id).onchange = e => { f[k] = e.target.value; rendre(); });
    v.querySelector('#nouvelleDcs').onclick = () => ouvrirDecision({});
    dessiner();
  }

  /* =====================================================================
     FICHE D’UNE DÉCISION
     ===================================================================== */
  function numeroPrevu(date) {
    const an = +(date || aujourdhuiISO()).slice(0, 4);
    const n = Math.max(0, ...(S.decisions || []).filter(d => d.annee === an).map(d => d.sequence)) + 1;
    return `DCS-${an}-${String(n).padStart(3, '0')}`;
  }
  // pre : valeurs proposées pour une nouvelle décision (ex. consignée depuis une note) : titre, date_decision, note_id, liens.
  function ouvrirDecision(d = {}, pre = {}) {
    if (!actif()) return toast('Le registre des décisions demande sa migration Supabase.');
    d = d || {};
    const nouveau = !d.id, fige = d.statut === 'annulee';
    const v = { date_decision: aujourdhuiISO(), portee: 'les_deux', ...pre, ...d };
    let liens = nouveau ? (pre.liens || []).slice() : liensDe(d).map(l => ({ type_cible: l.type_cible, cible_id: l.cible_id }));
    const remplacables = S.decisions.filter(x => x.id !== d.id && (x.statut === 'en_vigueur' || x.id === d.remplace_id)).sort((a, b) => b.annee - a.annee || b.sequence - a.sequence);
    const dis = fige ? 'disabled' : '';
    const dlg = dialogue(`<form class="fiche-dcs">
      <div class="tete-d"><h2>${nouveau ? 'Nouvelle décision' : `<span class="tk">${esc(d.numero)}</span>${esc(d.titre)}`}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        ${fige ? `<p class="avert champ large">Annulée le ${esc(jour(d.annulee_le))} : ${esc(d.motif_annulation || '')}. Elle reste au registre, en lecture seule.</p>` : ''}
        <label class="champ"><span>Numéro${nouveau ? ' <i class="aide">(prévu)</i>' : ''}</span><input class="reg-num reg-num-lecture" data-num readonly tabindex="-1" value="${esc(nouveau ? numeroPrevu(v.date_decision) : d.numero)}">
          <small class="aide">${nouveau ? 'Attribué par la base à l’enregistrement, puis figé.' : 'Figé. La date reste dans la même année.'}</small></label>
        <label class="champ"><span>Date de la décision *</span><input type="date" name="date_decision" required value="${esc(v.date_decision || '')}" ${dis}></label>
        <label class="champ large"><span>Titre * <i class="aide">(une phrase, à l’infinitif ou au présent)</i></span><input name="titre" required maxlength="200" value="${esc(v.titre || '')}" ${dis} ${nouveau ? 'autofocus' : ''}></label>
        <label class="champ large"><span>Justification * <i class="aide">(1 à 3 phrases : le fait ou le raisonnement qui la fonde)</i></span><textarea name="justification" rows="3" required ${dis}>${esc(v.justification || '')}</textarea></label>
        <fieldset class="champ"><legend class="aide">Portée *</legend><div class="choix-radios">${PORTEES.map(([k, l]) => `<label><input type="radio" name="portee" value="${k}" ${v.portee === k ? 'checked' : ''} ${dis}> ${l}</label>`).join('')}</div></fieldset>
        <label class="champ"><span>Remplace</span><select name="remplace_id" ${dis || (!nouveau && d.remplace_id ? '' : '')}><option value="">— Aucune</option>${remplacables.map(x => `<option value="${x.id}" ${x.id === v.remplace_id ? 'selected' : ''}>${esc(x.numero)} · ${esc(x.titre)}</option>`).join('')}</select>
          <small class="aide">L’ancienne passe « Remplacée par … » automatiquement.</small></label>
        ${!nouveau && remplacante(d) ? `<p class="aide champ large">Remplacée par <b>${esc(remplacante(d).numero)}</b> · ${esc(remplacante(d).titre)}</p>` : ''}
        <div class="champ large"><span>Liens</span><div class="dcs-chips" data-chips></div>
          ${fige ? '' : '<input type="search" data-lien-q placeholder="Lier à : projet, personne, objet du registre, action…" autocomplete="off" aria-label="Chercher ce que la décision concerne"><div class="reg-resultats" data-lien-res></div>'}</div>
        <div class="champ large"><span>Signé par le Centre</span><div>${signatureHtml(nouveau ? '' : jour(d.cree_le))}</div></div>
      </div>
      <div class="pied">${!nouveau && !fige ? '<button type="button" class="btn danger gauche" data-annuler>Annuler la décision…</button>' : ''}
        ${nouveau ? '' : boutonPdf('decisions', d.id)}${nouveau ? '' : '<button type="button" class="btn" data-acte>🖨 Acte scellé</button><button type="button" class="btn discret" data-png title="Sceau daté de la décision, en image (Word, PDF)">Sceau PNG</button>'}
        <button type="button" class="btn" data-fermer>${fige ? 'Fermer' : 'Annuler'}</button>${fige ? '' : '<button type="submit" class="btn primaire">Enregistrer</button>'}</div>
    </form>`, async fd => {
      if (fige) return;
      const ligne = { date_decision: fd.get('date_decision'), titre: (fd.get('titre') || '').toString().trim(), justification: (fd.get('justification') || '').toString().trim(),
        portee: fd.get('portee'), remplace_id: fd.get('remplace_id') || null };
      if (!ligne.titre || !ligne.justification) { toast('Titre et justification sont obligatoires : une décision sans motif n’est pas enregistrée.'); return false; }
      if (!ligne.portee) { toast('Choisis la portée.'); return false; }
      if (nouveau && v.note_id) ligne.note_id = v.note_id;
      const r = nouveau ? await sb.from('decisions').insert(ligne).select('*').single() : await sb.from('decisions').update(ligne).eq('id', d.id).select('*').single();
      if (r.error) { toast(messageErreur(r.error)); return false; }
      const err = await enregistrerLiens(r.data.id, nouveau ? [] : liensDe(d), liens);
      toast(`${nouveau ? 'Consignée' : 'Enregistrée'} : ${r.data.numero}${err ? ' (liens : ' + err + ')' : ''}`);
      await recharger(); rendre();
    });
    dlg.classList.add('dialogue-dcs');
    const f = dlg.querySelector('form');
    const chips = dlg.querySelector('[data-chips]');
    const dessinerChips = () => {
      chips.innerHTML = liens.map((l, i) => { const x = cible(l); return x ? `<span class="pastille dcs-chip">${x.html}${fige ? '' : ` <button type="button" class="btn discret" data-retirer="${i}" aria-label="Retirer ce lien">✕</button>`}</span>` : ''; }).join('') || '<span class="aide">Aucun lien.</span>';
      chips.querySelectorAll('[data-retirer]').forEach(b => b.onclick = () => { liens.splice(+b.dataset.retirer, 1); dessinerChips(); });
    };
    dessinerChips();
    const q = dlg.querySelector('[data-lien-q]'), res = dlg.querySelector('[data-lien-res]');
    if (q) {
      q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); res.querySelector('button')?.click(); } });
      q.oninput = () => {
        const l = candidatsLien(q.value).filter(x => !liens.some(y => y.type_cible === x.type_cible && y.cible_id === x.cible_id));
        res.innerHTML = l.map((x, i) => `<button type="button" data-i="${i}"><span class="aide">${TYPES_LIEN_DEC[x.type_cible]}</span> ${cible(x).html}</button>`).join('') || (q.value.trim() ? '<span class="aide">Rien trouvé.</span>' : '');
        res.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { liens.push(l[+b.dataset.i]); q.value = ''; res.innerHTML = ''; dessinerChips(); q.focus(); });
      };
    }
    if (nouveau) f.elements.date_decision.addEventListener('change', e => { dlg.querySelector('[data-num]').value = numeroPrevu(e.target.value); });
    dlg.querySelector('[data-annuler]')?.addEventListener('click', () => { dlg.close(); ouvrirAnnulation(d); });
    dlg.querySelector('[data-acte]')?.addEventListener('click', () => imprimerScelle(acteDecision(d), 'decision', d.id, d.numero));
    dlg.querySelector('[data-png]')?.addEventListener('click', () => pngScelle('decision', d.id, d.numero, d.date_decision));
    return dlg;
  }
  async function enregistrerLiens(id, avant, apres) {
    const cle = l => l.type_cible + ':' + l.cible_id;
    const garder = new Set(apres.map(cle));
    const retirer = avant.filter(l => !garder.has(cle(l)));
    const ajouter = apres.filter(l => !avant.some(x => cle(x) === cle(l))).map(l => ({ decision_id: id, type_cible: l.type_cible, cible_id: l.cible_id }));
    if (retirer.length) { const r = await sb.from('decisions_liens').delete().in('id', retirer.map(l => l.id)); if (r.error) return r.error.message; }
    if (ajouter.length) { const r = await sb.from('decisions_liens').insert(ajouter); if (r.error) return r.error.message; }
    return null;
  }
  function ouvrirAnnulation(d) {
    dialogue(`<form><div class="tete-d"><h2>Annuler <span class="tk">${esc(d.numero)}</span></h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><p class="champ large">« ${esc(d.titre)} »</p>
        <label class="champ large"><span>Motif de l’annulation *</span><textarea name="motif" rows="3" required autofocus></textarea></label>
        <p class="aide champ large">Irréversible. La décision reste au registre (numéro gardé dans la séquence), grisée, avec ce motif.${d.remplace_id ? ` Elle remplaçait ${esc(decision(d.remplace_id)?.numero || '')} : celle-ci redevient en vigueur.` : ''}</p></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Retour</button><button type="submit" class="btn danger">Annuler la décision</button></div></form>`, async fd => {
      const motif = (fd.get('motif') || '').toString().trim();
      if (!motif) { toast('Le motif est obligatoire.'); return false; }
      const r = await sb.from('decisions').update({ statut: 'annulee', motif_annulation: motif }).eq('id', d.id);
      if (r.error) { toast(messageErreur(r.error)); return false; }
      toast(`${d.numero} annulée`); await recharger(); rendre();
    });
  }
  function acteDecision(d) {
    const anc = d.remplace_id && decision(d.remplace_id), rp = remplacante(d);
    return pageActe({ registre: 'Registre des décisions', numero: d.numero, titre: d.titre, date: d.date_decision,
      filigrane: d.statut === 'annulee' ? `ANNULÉE — ${d.motif_annulation || ''}` : d.statut === 'remplacee' ? `REMPLACÉE PAR ${rp?.numero || ''}` : '',
      lignes: [['Date', d.date_decision], ['Portée', libPortee(d.portee)], ['Remplace', anc ? `${anc.numero} — ${anc.titre}` : ''],
        ['Justification', d.justification], ['Liens', liensDe(d).map(cible).filter(Boolean).map(x => x.texte).join(' · ')]] });
  }
  function messageErreur(e) {
    const m = e?.message || '';
    if (/justification_remplie|titre_rempli/.test(m)) return 'Titre et justification sont obligatoires.';
    return m.startsWith('Une ') || m.startsWith('La ') || m.startsWith('On ') || m.startsWith('Le ') ? m : 'Échec : ' + m;
  }
  async function recharger() {
    const [d, l, s] = await Promise.all([tout(() => sb.from('decisions').select('*')), tout(() => sb.from('decisions_liens').select('*')), tout(() => sb.from('sceaux_apposes').select('*').order('date_apposition', { ascending: false }))]);
    if (!d.error) S.decisions = d.data; if (!l.error) S.decisionsLiens = l.data; if (!s.error) S.sceaux = s.data;
  }
  // Depuis une note (Engagements › Décisions des notes) : la décision arrive pré-remplie.
  function consigner({ titre, date, note_id, projet_id }) {
    const liens = projet_id ? [{ type_cible: 'projet', cible_id: projet_id }] : [];
    return ouvrirDecision({}, { titre: titre ? titre.charAt(0).toUpperCase() + titre.slice(1) : '', date_decision: date || aujourdhuiISO(), note_id, liens });
  }
  // Décisions liées à un objet d’ORBITE (page de projet, etc.).
  const decisionsLiees = (type, id) => (S.decisions || []).filter(d => liensDe(d).some(l => l.type_cible === type && l.cible_id === id))
    .sort((a, b) => b.annee - a.annee || b.sequence - a.sequence);

  /* =====================================================================
     DOSSIERS DE PROJETS
     ===================================================================== */
  const estClos = p => !!p?.date_cloture;
  const ouvertureComplete = p => !!(p.objectif && p.critere_reussite);
  const clotureDue = p => ['Terminé', 'Annulé', 'Abandonné'].includes(p.statut) && !p.date_cloture;
  // Lot 27 : Annulé et Abandonné se closent avec un motif (colonne motif_annulation), Terminé avec le résultat obtenu.
  const sansResultat = p => ['Annulé', 'Abandonné'].includes(p.statut);
  const libMotif = p => p.statut === 'Abandonné' ? 'Motif d’abandon' : 'Motif d’annulation';
  function etatActes(p) {
    if (estClos(p)) return '✓ Ouverture · ✓ Clôture 🔒';
    const o = ouvertureComplete(p) ? '✓ Ouverture' : '<span class="aide">Ouverture à compléter</span>';
    return clotureDue(p) ? `${o} · <span class="retard">Clôture à compléter</span>` : o;
  }
  function tableDossiers(projets) {
    if (!dossiersActifs()) return `<section class="bloc"><div class="vide">${MSG_MIGRATION}</div></section>`;
    const l = projets.slice().sort((a, b) => String(b.numero_dossier).localeCompare(String(a.numero_dossier)));
    const st = p => p.statut === 'Terminé' ? 'Terminé' : sansResultat(p) ? 'Bloqué' : p.statut === 'Actif' ? 'En cours' : 'En pause';
    return `<section class="bloc"><table class="tableau tableau-dossiers"><thead><tr><th>N° de dossier</th><th>Projet</th><th>Statut</th><th class="opt">Ouvert le</th><th class="opt">Clos le</th><th>Actes</th></tr></thead><tbody>
      ${l.map(p => `<tr data-projet="${p.id}" role="button" tabindex="0"><td class="reg-num">${esc(p.numero_dossier || numero('projets', p))}</td><td>${esc(p.titre)}</td>
        <td><span class="pastille st-${st(p)}" data-st="${st(p)}">${esc(p.statut)}</span></td><td class="opt">${esc(p.date_ouverture || '—')}</td><td class="opt">${esc(p.date_cloture || '—')}</td><td>${etatActes(p)}</td></tr>`).join('')
      || '<tr><td colspan="6" class="aide">Aucun projet dans ce statut.</td></tr>'}</tbody></table></section>`;
  }
  // Blocs de la page d’un projet : bandeau « clos », actes d’ouverture et de clôture, décisions liées.
  function bandeauClos(p) {
    if (!estClos(p)) return '';
    return `<div class="bandeau-clos" role="status">🔒 Dossier ${esc(p.numero_dossier)} clos le ${esc(p.date_cloture)} — lecture seule.
      <button class="btn" data-rouvrir>Rouvrir le dossier…</button> <span class="aide">(la réouverture est consignée comme décision DCS)</span></div>`;
  }
  function blocsProjet(p) {
    if (!dossiersActifs()) return '';
    const resp = parId(S.personnes || [], p.responsable_id);
    const dl = (k, v) => `<dt>${esc(k)}</dt><dd>${v ? esc(v) : '<span class="aide">—</span>'}</dd>`;
    const ouverture = `<section class="bloc"><header><h2>Acte d’ouverture</h2><span class="aide">${esc(p.date_ouverture || '')}${centre() ? ' · signé ' + esc(centre().numero_enregistrement || 'Centre') : ''}</span></header>
      <dl class="acte-dl">${dl('Objectif', p.objectif)}${dl('Sponsor / responsable', resp?.nom)}${dl('Échéance visée', p.cible)}${dl('Critère de réussite', p.critere_reussite)}</dl>
      ${estClos(p) ? '' : `<div class="pied-bloc"><span class="aide">${ouvertureComplete(p) ? '' : 'À compléter : objectif en une phrase et critère de réussite.'}</span><button class="btn" data-acte-ouverture>${ouvertureComplete(p) ? 'Modifier' : 'Compléter'}</button></div>`}</section>`;
    let cloture = '';
    if (estClos(p)) cloture = `<section class="bloc"><header><h2>Acte de clôture</h2>${sceauReduitSVG({ taille: 34 })}</header>
      <dl class="acte-dl">${sansResultat(p) ? dl(libMotif(p), p.motif_annulation) : dl('Résultat obtenu', p.resultat_obtenu)}
        ${dl('Ce qui a marché', p.bilan_marche)}${dl('Ce qui a coincé', p.bilan_coince)}${dl('Ce qu’on referait autrement', p.bilan_autrement)}${dl('Date de clôture', p.date_cloture)}</dl>
      <div class="pied-bloc"><span></span><button class="btn" data-imprimer-cloture>🖨 Acte de clôture scellé</button></div></section>`;
    else if (clotureDue(p)) cloture = `<section class="bloc signal"><header><h2>Acte de clôture</h2></header><div class="vide">Le projet est ${esc(p.statut.toLowerCase())} : clos le dossier (résultat ou motif, bilan en trois lignes).</div>
      <div class="pied-bloc"><span></span><button class="btn primaire" data-clore>Clore le dossier…</button></div></section>`;
    const dcs = actif() ? decisionsLiees('projet', p.id) : [];
    const blocDcs = dcs.length ? `<section class="bloc"><header><h2>Décisions <span class="nb">${dcs.length}</span></h2></header><ul class="lignes">${dcs.map(ligneDecision).join('')}</ul></section>` : '';
    return ouverture + cloture + blocDcs;
  }
  function brancherProjet(v, p) {
    v.querySelector('[data-rouvrir]')?.addEventListener('click', () => ouvrirReouverture(p));
    v.querySelector('[data-clore]')?.addEventListener('click', () => ouvrirCloture(p));
    v.querySelector('[data-acte-ouverture]')?.addEventListener('click', () => c.ouvrirProjet(p));
    v.querySelector('[data-imprimer-cloture]')?.addEventListener('click', () => imprimerScelle(acteCloture(p), 'cloture', p.id, p.numero_dossier, 'Acte de clôture (impression)'));
    v.querySelectorAll('[data-dcs]').forEach(el => { const go = () => ouvrirDecision(decision(el.dataset.dcs)); el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter') go(); }; });
  }
  function acteCloture(p) {
    const resp = parId(S.personnes || [], p.responsable_id);
    return pageActe({ registre: 'Dossiers de projets · acte de clôture', numero: p.numero_dossier, titre: p.titre, date: p.date_cloture,
      lignes: [['Ouvert le', p.date_ouverture], ['Objectif', p.objectif], ['Sponsor / responsable', resp?.nom], ['Échéance visée', p.cible], ['Critère de réussite', p.critere_reussite],
        ['Statut', p.statut], [sansResultat(p) ? libMotif(p) : 'Résultat obtenu', sansResultat(p) ? p.motif_annulation : p.resultat_obtenu],
        ['Ce qui a marché', p.bilan_marche], ['Ce qui a coincé', p.bilan_coince], ['Ce qu’on referait autrement', p.bilan_autrement], ['Clos le', p.date_cloture]] });
  }
  function ouvrirCloture(p) {
    if (!p || !dossiersActifs()) return;
    const annule = sansResultat(p);
    dialogue(`<form><div class="tete-d"><h2>Clore le dossier <span class="tk">${esc(p.numero_dossier)}</span></h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><p class="aide champ large">${esc(p.titre)} · ${esc(p.statut)}. Une fois clos, le dossier est en lecture seule (réouverture = décision DCS).</p>
        <label class="champ large"><span>${annule ? libMotif(p) + ' *' : 'Résultat obtenu *'}</span><textarea name="principal" rows="2" required autofocus>${esc(annule ? p.motif_annulation || '' : p.resultat_obtenu || '')}</textarea></label>
        <label class="champ large"><span>Ce qui a marché</span><input name="bilan_marche" maxlength="300" value="${esc(p.bilan_marche || '')}"></label>
        <label class="champ large"><span>Ce qui a coincé</span><input name="bilan_coince" maxlength="300" value="${esc(p.bilan_coince || '')}"></label>
        <label class="champ large"><span>Ce qu’on referait autrement</span><input name="bilan_autrement" maxlength="300" value="${esc(p.bilan_autrement || '')}"></label>
        <label class="champ"><span>Date de clôture *</span><input type="date" name="date_cloture" required value="${esc(aujourdhuiISO())}"></label></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Plus tard</button><button type="submit" class="btn primaire">Clore et sceller</button></div></form>`, async fd => {
      const t = k => (fd.get(k) || '').toString().trim() || null;
      const ligne = { date_cloture: t('date_cloture'), bilan_marche: t('bilan_marche'), bilan_coince: t('bilan_coince'), bilan_autrement: t('bilan_autrement'),
        [annule ? 'motif_annulation' : 'resultat_obtenu']: t('principal') };
      if (!ligne[annule ? 'motif_annulation' : 'resultat_obtenu']) { toast(annule ? `Le ${libMotif(p).toLowerCase()} est obligatoire.` : 'Le résultat obtenu est obligatoire.'); return false; }
      const r = await sb.from('projets').update(ligne).eq('id', p.id);
      if (r.error) { toast('Échec : ' + r.error.message); return false; }
      await apposer('cloture', p.id, p.numero_dossier, 'Acte de clôture');
      toast(`Dossier ${p.numero_dossier} clos et scellé`); rafraichir();
    });
  }
  function ouvrirReouverture(p) {
    dialogue(`<form><div class="tete-d"><h2>Rouvrir <span class="tk">${esc(p.numero_dossier)}</span></h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><p class="champ large">La réouverture est une décision du Centre : elle reçoit un numéro DCS et apparaît au registre et dans les rapports.</p>
        <label class="champ large"><span>Pourquoi rouvrir? (justification) *</span><textarea name="justification" rows="3" required autofocus></textarea></label>
        <fieldset class="champ"><legend class="aide">Portée *</legend><div class="choix-radios">${PORTEES.map(([k, l]) => `<label><input type="radio" name="portee" value="${k}" ${k === 'les_deux' ? 'checked' : ''}> ${l}</label>`).join('')}</div></fieldset>
        <p class="aide champ large">Le projet repasse « Actif ». L’acte de clôture précédent reste visible jusqu’à la prochaine clôture.</p></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Consigner et rouvrir</button></div></form>`, async fd => {
      const justification = (fd.get('justification') || '').toString().trim();
      if (!justification) { toast('La justification est obligatoire.'); return false; }
      if (!actif()) { toast('Le registre des décisions demande sa migration Supabase.'); return false; }
      const r = await sb.from('decisions').insert({ date_decision: aujourdhuiISO(), titre: `Rouvrir le dossier ${p.numero_dossier} — ${p.titre}`, justification, portee: fd.get('portee') || 'les_deux' }).select('*').single();
      if (r.error) { toast(messageErreur(r.error)); return false; }
      await enregistrerLiens(r.data.id, [], [{ type_cible: 'projet', cible_id: p.id }]);
      const u = await sb.from('projets').update({ date_cloture: null, statut: 'Actif', reouverture_decision_id: r.data.id }).eq('id', p.id);
      if (u.error) { toast(`Décision ${r.data.numero} consignée, mais dossier non rouvert : ${u.error.message}`); await recharger(); rendre(); return; }
      toast(`Dossier rouvert · ${r.data.numero}`); await recharger(); rafraichir();
    });
  }
  // Formulaire d’un projet clos : lecture seule, avec « Rouvrir… ».
  function ouvrirDossierClos(p) {
    const d = dialogue(`<form><div class="tete-d"><h2><span class="tk">${esc(p.numero_dossier)}</span>${esc(p.titre)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><p class="champ large">🔒 Dossier clos le <b>${esc(p.date_cloture)}</b> : il est en lecture seule. Pour le modifier, rouvre-le (la réouverture est consignée comme décision DCS).</p></div>
      <div class="pied">${boutonPdf('projets', p.id)}<button type="button" class="btn" data-fermer>Fermer</button><button type="button" class="btn primaire" data-rouvrir>Rouvrir le dossier…</button></div></form>`, () => {});
    d.querySelector('[data-rouvrir]').onclick = () => { d.close(); ouvrirReouverture(p); };
  }
  // Champs de l’acte d’ouverture dans le formulaire du projet (création ou modification).
  function champsOuverture(p) {
    if (!dossiersActifs()) return '';
    return `<p class="section-fiche">Acte d’ouverture${p.numero_dossier ? ` · ${esc(p.numero_dossier)}` : ' · n° PRJ-AAAA-NNN attribué à la création'}</p>
      <label class="champ large"><span>Objectif <i class="aide">(une phrase)</i></span><input name="objectif" maxlength="300" value="${esc(p.objectif || '')}" placeholder="Ce que le projet doit accomplir"></label>
      <label class="champ large"><span>Critère de réussite <i class="aide">(à quoi on saura que c’est fait)</i></span><input name="critere_reussite" maxlength="300" value="${esc(p.critere_reussite || '')}"></label>
      <p class="aide champ large">Sponsor / responsable et échéance visée : champs « Responsable » et « Cible » ci-dessus.</p>`;
  }
  const lireOuverture = fd => dossiersActifs() ? { objectif: (fd.get('objectif') || '').toString().trim() || null, critere_reussite: (fd.get('critere_reussite') || '').toString().trim() || null } : {};

  /* =====================================================================
     ATTRIBUTION DE DÉCORATION : ACTE SCELLÉ (appelé par lot19.js)
     ===================================================================== */
  function imprimerAttribution(a, d, p, details = []) {
    if (!actif()) return toast('Le sceau demande la migration 20261208.');
    const html = pageActe({ registre: 'Registre d’attribution des décorations', numero: a.numero_attribution, titre: d?.nom || a.decoration_num, date: a.date_attribution,
      lignes: [['Titulaire', p ? `${p.nom}${p.numero_enregistrement ? ' · ' + p.numero_enregistrement : ''}` : ''], ['Date d’attribution', a.date_attribution], ...details, ['Fait justificatif', a.fait_justificatif]] });
    return imprimerScelle(html, 'attribution', a.id, a.numero_attribution, 'Acte d’attribution (impression)');
  }

  /* =====================================================================
     REGISTRE DES APPOSITIONS (affiché dans la page Rapports)
     ===================================================================== */
  const TYPES_ACTE = { decision: 'Décision', rapport: 'Rapport', attribution: 'Attribution', cloture: 'Clôture de dossier', document: 'Document' };
  function blocAppositions() {
    const l = S.sceaux || [];
    const heure = iso => { const d = new Date(iso || Date.now()); return isNaN(d) ? '' : new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(d); };
    return `<section class="bloc"><header><h2>Registre des appositions du sceau <span class="nb">${l.length}</span></h2>${sceauReduitSVG({ taille: 30 })}</header>
      ${l.length ? `<table class="tableau"><thead><tr><th>Apposé le</th><th>Acte</th><th class="opt">Type</th><th>Document</th></tr></thead><tbody>
        ${l.slice(0, 200).map(x => `<tr><td>${esc(heure(x.date_apposition))}</td><td class="reg-num">${esc(x.numero_acte)}</td><td class="opt">${esc(TYPES_ACTE[x.type_acte] || x.type_acte)}</td><td>${esc(x.document || '')}</td></tr>`).join('')}</tbody></table>`
        : '<div class="vide">Aucune apposition. Le sceau s’appose sur un acte enregistré : décision (🖨 Acte scellé), clôture de dossier, attribution, rapport émis.</div>'}</section>`;
  }

  /* ---------- Recherche globale (Ctrl K) ---------- */
  function sources() {
    if (!actif()) return [];
    return [['Décisions', S.decisions, d => [d.numero, d.titre, d.justification], d => `${d.numero} · ${d.titre}`,
      d => [STATUTS_DEC[d.statut]?.[0], libPortee(d.portee), d.date_decision].filter(Boolean).join(' · '), d => ouvrirDecision(d), d => d.statut === 'en_vigueur' ? 0 : 1]];
  }

  return { actif, vues: { decisions: vueDecisions }, ouvrirDecision, consigner, decisionsLiees, sources,
    estClos, tableDossiers, bandeauClos, blocsProjet, brancherProjet, ouvrirCloture, ouvrirDossierClos, champsOuverture, lireOuverture, clotureDue,
    imprimerAttribution, blocAppositions, apposer, pageActe, sceau, signatureHtml, centre, recharger };
}
