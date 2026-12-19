import { tk, numero, avecNumero } from './tickets.js'; // lot 22 : numéros de tickets
import { boutonPdf, memoriserChamps } from './pdf.js'; // lot 39 : bouton « PDF ▾ » des fiches
// Lot 39 : fiches qui ont un PDF (les autres fiches génériques sont des réglages : postes, unités, budget, cahiers).
const TABLES_PDF = ['vehicules', 'entretiens', 'interventions', 'livres', 'achats', 'abonnements', 'trajets', 'routines', 'notes'];
// Modules ORBITE : véhicules, achats, abonnements, transports, bibliothèque, carnet, routines, revue, organigramme.
export function installerModules(c) {
  const { sb, S, $, esc, toast, parId, aujourdhui, plusJours, jourDate, cleJour, fmtHeure, versLocal, depuisLocal, dialogue, rafraichir, liste, ouvert, enRetard, manquants } = c;

  /* ---------- Outils ---------- */
  const argent = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' });
  const fmtArgent = v => v == null || v === '' ? '' : argent.format(+v);
  const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const MOIS_LONG = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  const pad = n => String(n).padStart(2, '0');
  const ymd = (y, m) => `${y}-${pad(m)}-01`;
  const moisDe = cle => +cle.slice(5, 7);
  const anDe = cle => +cle.slice(0, 4);
  const pastille = (txt, ton = '') => `<span class="pastille ${ton}">${esc(txt)}</span>`;
  const vide = (msg) => `<div class="vide">${msg}</div>`;
  const bloc = (titre, nb, corps, actions = '', cls = '') =>
    `<section class="bloc ${cls}"><header><h2>${titre}${nb != null ? ` <span class="nb">${nb}</span>` : ''}</h2>${actions}</header>${corps}</section>`;
  const entete = (titre, sous, boutons = '') =>
    `<div class="entete-vue"><div><h1>${titre}</h1><p class="sous-titre">${sous}</p></div><div class="boutons">${boutons}</div></div>`;

  /* ---------- Formulaire générique ---------- */
  function champHTML(f, v) {
    const lbl = `<span>${esc(f.l)}</span>`;
    const req = f.req ? 'required' : '';
    const cls = `champ ${f.large ? 'large' : ''}`;
    switch (f.t) {
      case 'textarea': return `<label class="${cls} large"><span>${esc(f.l)}</span><textarea name="${f.k}" rows="${f.rows || 4}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ''}>${esc(v)}</textarea></label>`;
      case 'number': return `<label class="${cls}">${lbl}<input type="number" step="${f.step || 'any'}" name="${f.k}" value="${v ?? ''}" ${req}></label>`;
      case 'date': return `<label class="${cls}">${lbl}<input type="date" name="${f.k}" value="${v || ''}" ${req}></label>`;
      case 'datetime': return `<label class="${cls}">${lbl}<input type="datetime-local" name="${f.k}" value="${versLocal(v)}" ${req}></label>`;
      case 'bool': return `<label class="champ case ${f.large ? 'large' : ''}"><input type="checkbox" name="${f.k}" ${v ? 'checked' : ''}><span>${esc(f.l)}</span></label>`;
      case 'select': {
        const o = typeof f.o === 'function' ? f.o() : f.o;
        return `<label class="${cls}">${lbl}<select name="${f.k}" ${req}>${f.req ? '' : '<option value="">—</option>'}${o.map(x => { const [val, lib] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(val)}" ${String(val) === String(v ?? '') ? 'selected' : ''}>${esc(lib)}</option>`; }).join('')}</select></label>`;
      }
      case 'ref': {
        const o = f.o();
        return `<label class="${cls}">${lbl}<select name="${f.k}" ${req}><option value="">—</option>${o.map(x => `<option value="${x.id}" ${x.id === v ? 'selected' : ''}>${esc(x[f.lib || 'nom'])}</option>`).join('')}</select></label>`;
      }
      case 'multi': {
        const o = typeof f.o === 'function' ? f.o() : f.o; const sel = v || [];
        return `<div class="champ large"><span>${esc(f.l)}</span><div class="types-rapides">${o.map(x => { const [val, lib] = Array.isArray(x) ? x : [x, x]; return `<label><input type="checkbox" name="${f.k}" value="${esc(val)}" ${sel.map(String).includes(String(val)) ? 'checked' : ''}><span>${esc(lib)}</span></label>`; }).join('')}</div></div>`;
      }
      case 'tags': return `<label class="${cls}">${lbl}<input name="${f.k}" value="${esc((v || []).join(', '))}" placeholder="Séparés par des virgules"></label>`;
      default: return `<label class="${cls}">${lbl}<input name="${f.k}" value="${esc(v)}" ${req} ${f.ph ? `placeholder="${esc(f.ph)}"` : ''} ${f.titre ? 'class="titre-saisie"' : ''}></label>`;
    }
  }
  function lire(f, fd) {
    const brut = fd.get(f.k);
    switch (f.t) {
      case 'number': return brut === '' || brut == null ? null : +brut;
      case 'bool': return brut === 'on';
      case 'datetime': return depuisLocal(brut);
      case 'multi': return fd.getAll(f.k).map(x => f.num ? +x : x);
      case 'tags': return (brut || '').split(',').map(s => s.trim()).filter(Boolean);
      case 'select': return brut === '' ? null : (f.num ? +brut : brut);
      default: return (brut ?? '').trim() === '' ? null : brut.trim();
    }
  }
  // Table de liaison (ex. intervention ↔ entretiens) remplacée par différence : on ajoute d’abord ce qui manque, puis on
  // retire ce qui est en trop. Jamais « tout effacer puis tout réinsérer » : une coupure entre les deux ne perd plus rien.
  // Retourne un message d’erreur, ou null.
  async function synchroLiens(table, cle, id, autre, voulus) {
    const lu = await sb.from(table).select(autre).eq(cle, id);
    if (lu.error) return lu.error.message;
    const ont = new Set((lu.data || []).map(x => x[autre]));
    const ajouts = voulus.filter(v => !ont.has(v));
    if (ajouts.length) { const r = await sb.from(table).insert(ajouts.map(v => ({ [cle]: id, [autre]: v }))); if (r.error) return r.error.message; }
    const retraits = [...ont].filter(v => !voulus.includes(v));
    if (retraits.length) { const r = await sb.from(table).delete().eq(cle, id).in(autre, retraits); if (r.error) return r.error.message; }
    return null;
  }
  // supprimable : false quand la fiche ne modifie qu’un champ d’une ligne plus large (ex. la réserve d’un projet) :
  // « Supprimer » effacerait alors toute la ligne (le projet entier), pas seulement ce champ.
  function fiche({ titre, table, champs, ligne = {}, apres, avant, pied = '', supprimable = true }) {
    const nouveau = !ligne.id;
    const pdf = !nouveau && supprimable && TABLES_PDF.includes(table); // lot 39 : bouton « PDF ▾ »
    if (pdf) memoriserChamps(table, ligne, titre, champs);
    const d = dialogue(`<form>
      <div class="tete-d"><h2>${ligne.id ? tk(table, ligne) : ''}${esc(titre)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">${champs.map(f => f.section ? `<p class="section-fiche">${esc(f.section)}</p>` : champHTML(f, ligne[f.k])).join('')}${pied}</div>
      <div class="pied">${nouveau || !supprimable ? '' : '<button type="button" class="btn danger gauche" data-suppr>Supprimer</button>'}
        ${pdf ? boutonPdf(table, ligne.id) : ''}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async (fd, dlg) => {
      const val = {};
      champs.filter(f => f.k && !f.virtuel).forEach(f => { val[f.k] = lire(f, fd); });
      if (avant) { const r = avant(val, fd, dlg); if (r === false) return false; }
      const r = nouveau ? await sb.from(table).insert(val).select('id').single() : await sb.from(table).update(val).eq('id', ligne.id).select('id').single();
      if (r.error) { toast('Échec : ' + r.error.message); return false; }
      // apres() peut renvoyer un message d’erreur : la fiche est enregistrée, mais pas tout ce qui en dépend.
      const probleme = apres ? await apres(r.data.id, val, fd) : null;
      toast(typeof probleme === 'string' ? `${nouveau ? 'Ajouté' : 'Enregistré'}, mais : ${probleme}` : nouveau ? 'Ajouté' : 'Enregistré'); rafraichir();
    });
    const s = d.querySelector('[data-suppr]');
    if (s) s.onclick = async () => {
      if (s.dataset.ok !== '1') { s.dataset.ok = '1'; s.textContent = 'Confirmer la suppression'; return; }
      const { error } = await sb.from(table).delete().eq('id', ligne.id);
      if (error) return toast('Échec : ' + error.message);
      d.close(); toast('Supprimé'); rafraichir();
    };
    return d;
  }
  /* ---------- Lot 26 : objet du registre tenu en miroir d’une fiche (véhicule, livre possédé, achat durable) ---------- */
  const objetReg = (table, r) => (r?.id && c.objetRegistre?.(table, r.id)) || null;
  // Pastille cliquable « VEH-999-001 » (vide si la fiche n’a pas d’objet au registre).
  const pastilleReg = (table, r) => { const o = objetReg(table, r); return o ? `<button type="button" class="tk tk-reg" data-reg-objet="${o.id}" translate="no" title="Ouvrir la fiche du registre">${esc(o.numero_enregistrement)}</button>` : ''; };
  // Ligne « Au registre » au pied d’une fiche; sans objet, rappelle ce qui en crée un.
  const piedReg = (table, r, sansObjet) => {
    const o = objetReg(table, r);
    if (o) return `<div class="champ large reg-miroir-pied"><span>Au registre</span><span class="rangee"><button type="button" class="btn" data-reg-objet="${o.id}"><b translate="no">${esc(o.numero_enregistrement)}</b> ↗</button>
      <span class="aide">${o.etat === 'archive' ? 'Archivé au registre. ' : ''}État, propriétaire, vérifications, tag NFC et liens se gèrent dans la fiche du registre.</span></span></div>`;
    return sansObjet ? `<p class="aide champ large">${esc(sansObjet)}</p>` : '';
  };
  const brancherReg = (racine, fermer) => racine.querySelectorAll('[data-reg-objet]').forEach(b => b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    const o = (S.regObjets || []).find(x => x.id === b.dataset.regObjet); if (!o) return;
    fermer?.(); c.ouvrirObjet?.(o);
  });

  const brancher = (v, sel, fn) => v.querySelectorAll(sel).forEach(el => {
    el.onclick = e => { if (e.target.closest('button, select, input, a') && el !== e.target.closest('button')) return; fn(el, e); };
    if (el.getAttribute('role') === 'button') el.onkeydown = e => { if (e.key === 'Enter') fn(el, e); };
  });

  /* ================= Véhicules ================= */
  function liensIntervention(id) { return S.intEnt.filter(x => x.intervention_id === id).map(x => x.entretien_id); }
  function derniereRealisation(e) {
    const ids = S.intEnt.filter(x => x.entretien_id === e.id).map(x => x.intervention_id);
    return S.interventions.filter(i => ids.includes(i.id) && i.statut === 'Terminée' && i.date).map(i => i.date).sort().pop() || null;
  }
  function statutEntretien(e) {
    if (!e.actif) return { cle: 'inactif', lib: 'Inactif', ordre: 9 };
    if (!e.mois_prevus?.length) return { cle: 'config', lib: 'À configurer', ordre: 4 };
    const auj = aujourdhui(), y = anDe(auj), m = moisDe(auj);
    const debuts = e.mois_prevus.map(mm => mm <= m ? ymd(y, mm) : ymd(y - 1, mm)).sort();
    const courant = debuts.pop();
    const prochains = e.mois_prevus.map(mm => mm > m ? ymd(y, mm) : ymd(y + 1, mm)).sort();
    const prochain = prochains[0];
    const der = derniereRealisation(e);
    const ecart = (y * 12 + m) - (anDe(courant) * 12 + moisDe(courant));
    const moisProchain = (y * 12 + m + 1);
    const estMoisProchain = anDe(prochain) * 12 + moisDe(prochain) === moisProchain;
    if (der && der >= courant) return { cle: 'ok', lib: 'À jour', ordre: 6, der, prochain };
    if (ecart === 0) return { cle: 'mois', lib: 'Ce mois-ci', ordre: 1, der, prochain: courant };
    if (ecart <= 2) return { cle: 'retard', lib: 'En retard', ordre: 0, der, prochain: courant };
    if (estMoisProchain) return { cle: 'avenir', lib: 'À venir', ordre: 2, der, prochain };
    return { cle: 'plan', lib: 'Planifié', ordre: 5, der, prochain };
  }
  const tonStatut = { retard: 'st-Bloqué', mois: 'st-À traiter', avenir: 'st-En attente', ok: 'st-Terminé', config: '', plan: '', inactif: '' };
  function pneusMontes(v) {
    const inter = S.interventions.filter(i => i.vehicule_id === v.id && i.statut === 'Terminée' && i.date).sort((a, b) => b.date.localeCompare(a.date));
    for (const i of inter) {
      const p = liensIntervention(i.id).map(id => parId(S.entretiens, id)?.pneus_poses).find(Boolean);
      if (p) return { pneus: p, date: i.date };
    }
    return null;
  }
  function ligneEntretien(e, montrerVehicule = true) {
    const st = statutEntretien(e); const v = parId(S.vehicules, e.vehicule_id);
    const quandTxt = st.cle === 'ok' ? `Prochain : ${MOIS_LONG[moisDe(st.prochain) - 1].toLowerCase()} ${anDe(st.prochain)}` : st.prochain ? `Période : ${MOIS_LONG[moisDe(st.prochain) - 1].toLowerCase()} ${anDe(st.prochain)}` : 'Indique le ou les mois prévus';
    return `<li class="ligne" data-entretien="${e.id}" role="button" tabindex="0" style="grid-template-columns:auto minmax(0,1fr) auto">
      ${pastille(st.lib, tonStatut[st.cle])}
      <div><div class="titre">${esc(e.entretien)}</div><div class="meta">${montrerVehicule && v ? `<span>${esc(v.nom)}</span>` : ''}<span>${esc(quandTxt)}</span>${st.der ? `<span>Fait le ${esc(jourDate(st.der))}</span>` : ''}${e.rendez_vous ? `<span>RDV ${esc(jourDate(cleJour(e.rendez_vous)))}</span>` : ''}</div></div>
      <div>${['retard', 'mois', 'avenir'].includes(st.cle) ? `<button class="btn" data-fait="${e.id}">Fait</button>` : ''}</div></li>`;
  }

  function vueVehicules(v) {
    setTimeout(() => { const h = c.encartPneus?.(); if (h) v.insertAdjacentHTML('afterbegin', h); });
    const actifs = S.entretiens.filter(e => e.actif);
    const attention = actifs.map(e => [e, statutEntretien(e)]).filter(([, s]) => ['retard', 'mois', 'avenir', 'config'].includes(s.cle)).sort((a, b) => a[1].ordre - b[1].ordre);
    const an = anDe(aujourdhui());
    v.innerHTML = entete('Entretien des véhicules', 'Programme saisonnier, interventions et dépenses par véhicule.',
      `<button class="btn" id="ajVeh">Ajouter un véhicule</button><button class="btn primaire" id="ajInt">Enregistrer une intervention</button>`) + `
      <div class="grille">
        <div class="colonne">
          ${bloc('Ce qui demande mon attention', attention.length, attention.length ? `<ul class="lignes">${attention.map(([e]) => ligneEntretien(e)).join('')}</ul>` : vide('Tout est à jour pour la période en cours.'))}
          ${bloc('Interventions et factures', S.interventions.length, S.interventions.length ? `<table class="tableau"><thead><tr><th>Date</th><th>Intervention</th><th class="opt">Véhicule</th><th class="opt">Km</th><th>Coût</th></tr></thead><tbody>
            ${S.interventions.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(i => `<tr data-inter="${i.id}"><td>${i.date ? esc(jourDate(i.date)) : '—'}</td><td>${tk('interventions', i)}${esc(i.titre)}${i.statut !== 'Terminée' ? ' ' + pastille(i.statut) : ''}</td><td class="opt">${esc(parId(S.vehicules, i.vehicule_id)?.nom)}</td><td class="opt">${i.kilometrage ? i.kilometrage.toLocaleString('fr-CA') : ''}</td><td>${fmtArgent(i.cout_cad)}</td></tr>`).join('')}
          </tbody></table>` : vide('Aucune intervention enregistrée.'))}
        </div>
        <div class="colonne">
          ${S.vehicules.map(vh => {
            const p = pneusMontes(vh); const ents = S.entretiens.filter(e => e.vehicule_id === vh.id);
            const dep = S.interventions.filter(i => i.vehicule_id === vh.id && i.statut === 'Terminée' && i.date?.startsWith(String(an))).reduce((s, i) => s + (+i.cout_cad || 0), 0);
            return `<section class="bloc"><header><h2>${pastilleReg('vehicules', vh)}${esc(vh.nom)}</h2><button class="btn discret" data-veh="${vh.id}">Modifier</button></header>
              <div class="fiche-faits">
                <div><b>${vh.km_actuel ? vh.km_actuel.toLocaleString('fr-CA') + ' km' : '—'}</b><span>${vh.km_releve_le ? 'Relevé le ' + esc(jourDate(vh.km_releve_le)) : 'Kilométrage'}</span></div>
                <div><b>${p ? esc(p.pneus) : '—'}</b><span>Pneus montés</span></div>
                <div><b>${fmtArgent(dep)}</b><span>Dépenses ${an}</span></div>
              </div>
              <ul class="lignes">${ents.map(e => ligneEntretien(e, false)).join('')}</ul>
              <div class="pied-bloc"><button class="btn discret" data-ajent="${vh.id}">Ajouter un entretien</button></div></section>`;
          }).join('') || bloc('Véhicules', 0, vide('Ajoute ton premier véhicule.'))}
        </div>
      </div>`;
    $('#ajVeh').onclick = () => ficheVehicule({ etat: 'En service' });
    $('#ajInt').onclick = () => ficheIntervention({ statut: 'Terminée', date: aujourdhui(), vehicule_id: S.vehicules[0]?.id });
    v.querySelectorAll('[data-veh]').forEach(b => b.onclick = () => ficheVehicule(parId(S.vehicules, b.dataset.veh)));
    brancherReg(v);
    v.querySelectorAll('[data-ajent]').forEach(b => b.onclick = () => ficheEntretien({ vehicule_id: b.dataset.ajent, actif: true, mois_prevus: [] }));
    v.querySelectorAll('[data-fait]').forEach(b => b.onclick = e => { e.stopPropagation(); const en = parId(S.entretiens, b.dataset.fait); ficheIntervention({ statut: 'Terminée', date: aujourdhui(), vehicule_id: en.vehicule_id, titre: en.entretien }, [en.id]); });
    brancher(v, '[data-entretien]', el => ficheEntretien(parId(S.entretiens, el.dataset.entretien)));
    brancher(v, '[data-inter]', el => { const i = parId(S.interventions, el.dataset.inter); ficheIntervention(i, liensIntervention(i.id)); });
  }
  function ficheVehicule(vh) {
    const pied = c.achatsDurables?.() ? piedReg('vehicules', vh, vh.id ? '' : 'À l’enregistrement, le véhicule reçoit sa fiche au registre (VEH-999-NNN).') : '';
    const d = fiche({ titre: vh.id ? vh.nom : 'Nouveau véhicule', table: 'vehicules', ligne: vh, pied, champs: [
      { k: 'nom', l: 'Nom', req: true, large: true, titre: true, ph: 'VW Atlas 2019' },
      { k: 'marque', l: 'Marque' }, { k: 'modele', l: 'Modèle' }, { k: 'annee', l: 'Année', t: 'number', step: 1 },
      { k: 'etat', l: 'État', t: 'select', o: ['En service', 'Vendu', 'Hors service'], req: true },
      { k: 'km_actuel', l: 'Kilométrage actuel', t: 'number', step: 1 }, { k: 'km_releve_le', l: 'Relevé le', t: 'date' },
      { k: 'pneus_reference', l: 'Pneus de référence', t: 'select', o: ['Été', 'Hiver', '4 saisons'] },
      { k: 'dimensions_pneus', l: 'Dimensions des pneus' }, { k: 'immatriculation', l: 'Immatriculation' }, { k: 'niv', l: 'NIV' },
      { k: 'motorisation', l: 'Motorisation' }, { k: 'notes', l: 'Notes', t: 'textarea' },
    ] });
    brancherReg(d, () => d.close());
  }
  function ficheEntretien(e) {
    fiche({ titre: e.id ? e.entretien : 'Nouvel entretien', table: 'entretiens', ligne: e, champs: [
      { k: 'entretien', l: 'Entretien', req: true, large: true, titre: true, ph: 'Pose des pneus d’hiver' },
      { k: 'vehicule_id', l: 'Véhicule', t: 'ref', o: () => S.vehicules, req: true },
      { k: 'categorie', l: 'Catégorie', t: 'select', o: ['Huile moteur', 'Pneus', 'Filtres', 'Freins', 'Batterie', 'Liquides', 'Inspection', 'Autre'] },
      { k: 'mois_prevus', l: 'Mois prévus', t: 'multi', num: true, o: MOIS_LONG.map((m, i) => [i + 1, m]) },
      { k: 'pneus_poses', l: 'Pose de pneus', t: 'select', o: ['Été', 'Hiver'] },
      { k: 'rendez_vous', l: 'Rendez-vous', t: 'datetime' },
      { k: 'intervalle_km', l: 'Intervalle (km)', t: 'number', step: 500 }, { k: 'intervalle_mois', l: 'Intervalle (mois)', t: 'number', step: 1 },
      { k: 'actif', l: 'Actif', t: 'bool' }, { k: 'notes', l: 'Notes', t: 'textarea' },
    ] });
  }
  function ficheIntervention(i, entretiensLies = []) {
    const nouveau = !i.id;
    const cases = vid => S.entretiens.filter(e => e.vehicule_id === vid).map(e => `<label><input type="checkbox" name="entretiens" value="${e.id}" ${entretiensLies.includes(e.id) ? 'checked' : ''}><span>${esc(e.entretien)}</span></label>`).join('') || '<span class="aide">Aucun entretien programmé pour ce véhicule.</span>';
    const d = fiche({ titre: nouveau ? 'Nouvelle intervention' : 'Intervention', table: 'interventions', ligne: i,
      champs: [
        { k: 'titre', l: 'Intervention', req: true, large: true, titre: true, ph: 'Changement d’huile' },
        { k: 'vehicule_id', l: 'Véhicule', t: 'ref', o: () => S.vehicules, req: true },
        { k: 'statut', l: 'Statut', t: 'select', o: ['Planifiée', 'Terminée', 'Annulée'], req: true },
        { k: 'date', l: 'Date', t: 'date' }, { k: 'kilometrage', l: 'Kilométrage', t: 'number', step: 1 },
        { k: 'cout_cad', l: 'Coût (CAD)', t: 'number', step: 0.01 }, { k: 'garage', l: 'Garage ou réalisé par' },
        { k: 'travaux', l: 'Travaux et pièces', t: 'textarea' },
      ],
      pied: `<div class="champ large"><span>Entretiens réalisés</span><div class="types-rapides" id="casesEnt">${cases(i.vehicule_id)}</div></div>`,
      apres: async (id, val, fd) => {
        const err = await synchroLiens('interventions_entretiens', 'intervention_id', id, 'entretien_id', fd.getAll('entretiens'));
        if (err) return 'entretiens liés non enregistrés (' + err + ')';
        const vh = parId(S.vehicules, val.vehicule_id);
        if (val.kilometrage && vh && (!vh.km_actuel || val.kilometrage > vh.km_actuel)) {
          const r = await sb.from('vehicules').update({ km_actuel: val.kilometrage, km_releve_le: val.date || aujourdhui() }).eq('id', vh.id);
          if (r.error) return 'kilométrage du véhicule non mis à jour (' + r.error.message + ')';
        }
      } });
    const sel = d.querySelector('[name=vehicule_id]');
    sel.onchange = () => { d.querySelector('#casesEnt').innerHTML = cases(sel.value); };
  }

  /* ================= Achats ================= */
  const STATUTS_ACHAT = ['À compléter', 'À acheter', 'Commandé', 'Partiellement reçu', 'Reçu', 'Annulé', 'Abandonné'];
  const A_ACHETER = ['À compléter', 'À acheter'];
  // Lot 45 : magasins et départements ordonnés (migration 20261219). Sans la migration (S.achMagasins = null) : texte libre, comme avant.
  // Les colonnes texte achats.magasin / achats.departement restent tenues à jour par la base (déclencheur achats_lieux).
  const lieuxOk = () => Array.isArray(S.achMagasins) && Array.isArray(S.achDepts);
  const parOrdre = (x, y) => (x.ordre - y.ordre) || x.nom.localeCompare(y.nom, 'fr');
  const parItem = (x, y) => (x.item || '').localeCompare(y.item || '', 'fr');
  const magasinsListe = (tous = false) => (S.achMagasins || []).filter(m => tous || !m.archive).sort(parOrdre);
  const deptsDe = (magId, tous = false) => (S.achDepts || []).filter(d => d.magasin_id === magId && (tous || !d.archive)).sort(parOrdre);
  const deux = n => String(n).padStart(2, '0');
  // Numéro du département dans le parcours (01, 02…), compté sur les départements actifs du magasin.
  const rangDept = d => { const i = deptsDe(d.magasin_id).indexOf(d); return i < 0 ? '' : deux(i + 1); };
  const libDept = d => `${rangDept(d) ? rangDept(d) + ' · ' : ''}${d.nom}${d.archive ? ' (archivé)' : ''}`;

  function ligneAchatHtml(a, sansDept) {
    const p = parId(S.projets, a.projet_id);
    const total = a.quantite && a.prix_unitaire ? a.quantite * a.prix_unitaire : null;
    const fait = a.statut === 'Reçu';
    return `<li class="ligne ${['Reçu', 'Annulé', 'Abandonné'].includes(a.statut) ? 'ferme' : ''}" data-achat="${a.id}" role="button" tabindex="0">
      <button class="coche ${fait ? 'fait' : ''}" data-recu="${a.id}" aria-label="${fait ? 'Remettre à acheter' : 'Marquer reçu'} : ${esc(a.item)}"></button>
      <div><div class="titre">${tk('achats', a)}${esc(a.item)}</div><div class="meta">
        ${a.quantite ? `<span>${esc(a.quantite)} ${esc(a.unite || '')}</span>` : '<span class="retard">Quantité à préciser</span>'}
        ${a.departement && !sansDept ? `<span>${esc(a.departement)}</span>` : ''}${p ? `<span>${tk('projets', p)}${esc(p.titre)}</span>` : ''}
        ${a.priorite ? `<span class="retard">${esc(a.priorite)}</span>` : ''}${a.besoin_pour ? `<span>Pour le ${esc(jourDate(a.besoin_pour))}</span>` : ''}
        ${!['À acheter', 'Reçu'].includes(a.statut) ? pastille(a.statut) : ''}${a.budget_ligne_id ? '<span>budget</span>' : ''}${a.facture_chemin ? '<span>facture</span>' : ''}</div></div>
      <div class="droite">${fmtArgent(total)}</div></li>`;
  }
  // Utilisée aussi par les blocs Budget et Achats d’un projet (.map(ligneAchat)) : un seul paramètre.
  function ligneAchat(a) { return ligneAchatHtml(a, false); }

  // Sections d’un magasin dans l’ordre du parcours; les articles sans département viennent en dernier.
  function sectionsDepts(magId, its) {
    const ds = deptsDe(magId, true);
    const secs = ds.map(d => ({ titre: libDept(d), items: its.filter(a => a.departement_id === d.id).sort(parItem) })).filter(s => s.items.length);
    const sans = its.filter(a => !a.departement_id || !ds.some(d => d.id === a.departement_id)).sort(parItem);
    if (sans.length) secs.push({ titre: 'Sans département', items: sans });
    return secs;
  }
  function corpsAcheterOrdonne(items) {
    const blocs = magasinsListe(true).map(m => {
      const its = items.filter(a => a.magasin_id === m.id);
      if (!its.length) return '';
      const corps = sectionsDepts(m.id, its).map(s => `<h3 class="ach-dept">${esc(s.titre)}</h3><ul class="lignes">${s.items.map(a => ligneAchatHtml(a, true)).join('')}</ul>`).join('');
      return bloc(esc(m.nom), its.length, corps, `<button type="button" class="btn" data-parcours="${m.id}">En magasin ▸</button>`, 'ach-mag');
    });
    const sans = items.filter(a => !a.magasin_id).sort(parItem);
    if (sans.length) blocs.push(bloc('Magasin à préciser', sans.length, `<ul class="lignes">${sans.map(ligneAchat).join('')}</ul>`));
    return blocs.join('') || bloc('Liste', 0, vide('Rien à acheter. Note un article dès que tu y penses.'));
  }

  function vueAchats(v) {
    const lieux = lieuxOk();
    if (lieux && S.filtres.sous === 'parcours') return vueParcours(v);
    let onglet = S.filtres.achats || 'acheter';
    if (onglet === 'magasins' && !lieux) onglet = 'acheter';
    const groupes = { acheter: A_ACHETER, recevoir: ['Commandé', 'Partiellement reçu'], historique: ['Reçu', 'Annulé', 'Abandonné'] };
    const items = onglet === 'magasins' ? [] : S.achats.filter(a => groupes[onglet].includes(a.statut)).sort((a, b) => b.cree_le.localeCompare(a.cree_le));
    let corps;
    if (onglet === 'magasins') corps = corpsMagasins();
    else if (onglet === 'acheter') {
      if (lieux) corps = corpsAcheterOrdonne(items);
      else {
        const parMag = {};
        items.forEach(a => (parMag[a.magasin || 'Magasin à préciser'] ||= []).push(a));
        corps = Object.keys(parMag).sort().map(m => bloc(esc(m), parMag[m].length, `<ul class="lignes">${parMag[m].map(ligneAchat).join('')}</ul>`)).join('') || bloc('Liste', 0, vide('Rien à acheter. Note un article dès que tu y penses.'));
      }
    } else corps = bloc(onglet === 'recevoir' ? 'À recevoir' : 'Historique', items.length, items.length ? `<ul class="lignes">${items.map(ligneAchat).join('')}</ul>` : vide(onglet === 'recevoir' ? 'Aucune commande en attente.' : 'Rien dans l’historique.'));
    const onglets = [['acheter', 'À acheter'], ['recevoir', 'À recevoir'], ['historique', 'Historique'], ...(lieux ? [['magasins', 'Magasins']] : [])];
    const nbOnglet = k => k === 'magasins' ? magasinsListe().length : S.achats.filter(a => groupes[k].includes(a.statut)).length;
    // Premier magasin (dans l’ordre) qui a quelque chose à acheter : cible du bouton « En magasin » de l’en-tête.
    const premierMag = lieux ? magasinsListe().find(m => S.achats.some(a => a.magasin_id === m.id && A_ACHETER.includes(a.statut))) : null;
    v.innerHTML = entete('Achats', lieux ? 'Tout ce qu’il faut acheter, par magasin et dans l’ordre du parcours. Le projet est facultatif.' : 'Tout ce qu’il faut acheter, par magasin. Le projet est facultatif.',
      `${premierMag ? `<button class="btn" data-parcours="${premierMag.id}">En magasin</button>` : ''}<button class="btn primaire" id="ajAchat">Ajouter un article</button>`) + `
      <div class="outils"><div class="onglets">
        ${onglets.map(([k, l]) => `<button aria-pressed="${onglet === k}" data-onglet="${k}">${l} <span class="nb">${nbOnglet(k)}</span></button>`).join('')}
      </div></div><div class="pile">${corps}</div>`;
    v.querySelectorAll('[data-onglet]').forEach(b => b.onclick = () => { S.filtres.achats = b.dataset.onglet; c.rendre(); });
    v.querySelectorAll('[data-parcours]').forEach(b => b.onclick = e => { e.stopPropagation(); ouvrirParcours(b.dataset.parcours); });
    $('#ajAchat').onclick = () => ficheAchat({ statut: 'À acheter', unite: 'unité', quantite: 1 });
    v.querySelectorAll('[data-recu]').forEach(b => b.onclick = async e => {
      e.stopPropagation(); const a = parId(S.achats, b.dataset.recu);
      const { error } = await sb.from('achats').update({ statut: a.statut === 'Reçu' ? 'À acheter' : 'Reçu' }).eq('id', a.id);
      if (error) return toast('Échec : ' + error.message);
      toast(a.statut === 'Reçu' ? 'Remis à acheter' : 'Reçu'); rafraichir();
    });
    brancher(v, '[data-achat]', el => ficheAchat(parId(S.achats, el.dataset.achat)));
    if (onglet === 'magasins') brancherMagasins(v);
  }

  /* ---------- Lot 45 : mode « En magasin » (parcours) ---------- */
  // Écran plein (S.filtres.sous = 'parcours' : une entrée dans l’historique, le bouton Retour ramène à la liste).
  // Les articles touchés pendant le parcours (S.filtres.achatsParcours.vus) restent affichés, barrés, jusqu’à la sortie.
  function ouvrirParcours(magId) {
    S.filtres.sous = 'parcours'; S.filtres.achatsParcours = { mag: magId, vus: [] };
    c.rendre(); window.scrollTo(0, 0);
  }
  function quitterParcours() {
    delete S.filtres.sous; delete S.filtres.achatsParcours; S.filtres.achats = 'acheter';
    rafraichir(); window.scrollTo(0, 0);
  }
  function vueParcours(v) {
    const p = S.filtres.achatsParcours ||= { mag: null, vus: [] };
    p.vus ||= [];
    const mags = magasinsListe();
    if (!mags.some(m => m.id === p.mag)) {
      p.mag = (mags.find(m => S.achats.some(a => a.magasin_id === m.id && A_ACHETER.includes(a.statut))) || mags[0])?.id || null;
      p.vus = [];
    }
    const recu = a => a.statut === 'Reçu';
    const its = S.achats.filter(a => a.magasin_id === p.mag && (A_ACHETER.includes(a.statut) || p.vus.includes(a.id)));
    const total = its.length, faits = its.filter(recu).length, reste = total - faits;
    const secs = p.mag ? sectionsDepts(p.mag, its) : [];
    const meta = a => [a.quantite ? `${+a.quantite} ${a.unite || ''}`.trim() : 'Quantité à préciser', numero('achats', a), a.notes ? a.notes.split('\n')[0].slice(0, 60) : ''].filter(Boolean).map(esc).join(' · ');
    const prio = a => /^[12]/.test(a.priorite || '') ? `<span class="pc-prio">${esc(a.priorite.replace(/^\d\s*—\s*/, ''))}</span>` : '';
    v.innerHTML = `<div class="parcours">
      <div class="parcours-tete"><h1>En magasin</h1><button type="button" class="btn" id="pcQuitter">Quitter</button></div>
      <div class="parcours-barre">
        <label class="champ"><span>Magasin</span><select id="pcMag">${mags.map(m => `<option value="${m.id}" ${m.id === p.mag ? 'selected' : ''}>${esc(m.nom)}</option>`).join('')}</select></label>
        <div class="parcours-compte" aria-live="polite"><b>${faits} / ${total}</b><span>${total ? reste ? `reste ${reste} article${reste > 1 ? 's' : ''}` : 'parcours complet' : ''}</span></div>
      </div>
      <div class="parcours-jauge" role="progressbar" aria-label="Articles pris" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${faits}"><span style="width:${total ? Math.round(faits / total * 100) : 0}%"></span></div>
      ${total ? secs.map(s => {
        const r = s.items.filter(a => !recu(a)).length;
        return `<section class="parcours-dept"><h2><span>${esc(s.titre)}</span><span class="aide">${r ? `${r} à prendre` : 'complet'}</span></h2>
          <ul>${s.items.map(a => `<li><button type="button" class="parcours-art ${recu(a) ? 'recu' : ''}" data-pc="${a.id}" aria-pressed="${recu(a)}">
            <span class="pc-boite" aria-hidden="true"></span>
            <span class="pc-texte"><span class="pc-nom">${esc(a.item)}</span><span class="pc-meta">${meta(a)}</span></span>
            ${recu(a) ? '<span class="pc-tampon">Reçu</span>' : prio(a)}</button></li>`).join('')}</ul></section>`;
      }).join('') : vide(mags.length ? 'Rien à acheter dans ce magasin.' : 'Aucun magasin. Ajoute-en un dans l’onglet Magasins.')}
      <div class="parcours-pied"><button type="button" class="btn primaire" id="pcFin">Terminer le parcours</button>
        <p class="aide">Un toucher : reçu. Un second toucher : remis à acheter.</p></div>
    </div>`;
    v.querySelector('#pcQuitter').onclick = quitterParcours;
    v.querySelector('#pcFin').onclick = quitterParcours;
    v.querySelector('#pcMag').onchange = e => { p.mag = e.target.value; p.vus = []; c.rendre(); };
    v.querySelectorAll('[data-pc]').forEach(b => b.onclick = async () => {
      const a = parId(S.achats, b.dataset.pc); if (!a) return;
      const avant = a.statut, apres = avant === 'Reçu' ? 'À acheter' : 'Reçu';
      if (!p.vus.includes(a.id)) p.vus.push(a.id);
      // Affichage immédiat (réseau lent en magasin), puis enregistrement; retour en arrière si l’écriture échoue.
      a.statut = apres; c.rendre();
      document.querySelector(`[data-pc="${a.id}"]`)?.focus({ preventScroll: true });
      const { error } = await sb.from('achats').update({ statut: apres }).eq('id', a.id);
      if (error) { a.statut = avant; c.rendre(); return toast('Non enregistré : ' + error.message); }
      toast(apres === 'Reçu' ? `Reçu : ${a.item}` : `Remis à acheter : ${a.item}`);
    });
  }

  /* ---------- Lot 45 : onglet Magasins (ordre du parcours) ---------- */
  function corpsMagasins() {
    const ouverts = (k, id) => S.achats.filter(a => a[k] === id && A_ACHETER.includes(a.statut)).length;
    const mags = magasinsListe();
    const blocs = mags.map(m => {
      const ds = deptsDe(m.id), n = ouverts('magasin_id', m.id);
      return `<section class="bloc mag-bloc" data-ordre-id="${m.id}">
        <header><button type="button" class="poignee-ord" data-poignee aria-label="Déplacer le magasin ${esc(m.nom)} (flèches haut et bas au clavier)">⠿</button>
          <h2><button type="button" class="mag-lien" data-mag-ouvrir="${m.id}" title="Renommer ou archiver">${esc(m.nom)}</button> <span class="nb">${ds.length}</span></h2>
          <span class="aide">${n ? `${n} à acheter` : 'rien à acheter'}</span></header>
        <ol class="mag-depts">${ds.map((d, i) => { const k = ouverts('departement_id', d.id); return `<li class="mag-dept" data-ordre-id="${d.id}">
          <button type="button" class="poignee-ord" data-poignee aria-label="Déplacer ${esc(d.nom)} (flèches haut et bas au clavier)">⠿</button>
          <span class="mag-rang">${deux(i + 1)}</span>
          <button type="button" class="mag-lien mag-nom" data-dept-ouvrir="${d.id}" title="Renommer ou archiver">${esc(d.nom)}</button>
          <span class="aide">${k ? `${k} à acheter` : '—'}</span></li>`; }).join('')}</ol>
        ${ds.length ? '' : '<p class="aide mag-vide">Aucun département. Ajoute-les dans l’ordre de ton parcours.</p>'}
        <button type="button" class="btn mag-ajout" data-dept-ajouter="${m.id}">＋ Ajouter un département</button></section>`;
    }).join('');
    const archMags = (S.achMagasins || []).filter(m => m.archive).sort(parOrdre);
    const archDepts = (S.achDepts || []).filter(d => d.archive && !parId(S.achMagasins, d.magasin_id)?.archive).sort(parOrdre);
    const nbArch = archMags.length + archDepts.length;
    const archives = nbArch ? `<details class="bloc mag-archives"><summary>Archivés <span class="nb">${nbArch}</span></summary><ul class="lignes">
      ${archMags.map(m => `<li class="ligne ferme"><div><div class="titre">${esc(m.nom)}</div><div class="meta"><span>Magasin</span></div></div><button type="button" class="btn" data-restaurer="achats_magasins:${m.id}">Restaurer</button></li>`).join('')}
      ${archDepts.map(d => `<li class="ligne ferme"><div><div class="titre">${esc(d.nom)}</div><div class="meta"><span>Département de ${esc(parId(S.achMagasins, d.magasin_id)?.nom || '?')}</span></div></div><button type="button" class="btn" data-restaurer="achats_departements:${d.id}">Restaurer</button></li>`).join('')}
    </ul></details>` : '';
    return `<p class="aide mag-consigne">Place les magasins et leurs départements dans l’ordre où tu les traverses : glisse la poignée ⠿ (ou ↑ ↓ au clavier). La liste À acheter et le mode En magasin suivent cet ordre. Touche un nom pour le renommer ou l’archiver.</p>
      <div class="mag-liste">${blocs}</div>${mags.length ? '' : bloc('Magasins', 0, vide('Aucun magasin. Ajoute le premier.'))}
      <div class="rangee"><button type="button" class="btn primaire" id="ajMagasin">＋ Magasin</button></div>${archives}`;
  }
  function brancherMagasins(v) {
    const liste = v.querySelector('.mag-liste');
    if (liste) rendreOrdonnable(liste, '.mag-bloc', 'achats_magasins');
    v.querySelectorAll('.mag-depts').forEach(ol => rendreOrdonnable(ol, '.mag-dept', 'achats_departements'));
    v.querySelector('#ajMagasin').onclick = () => ficheLieu('achats_magasins', {});
    v.querySelectorAll('[data-mag-ouvrir]').forEach(b => b.onclick = () => ficheLieu('achats_magasins', parId(S.achMagasins, b.dataset.magOuvrir)));
    v.querySelectorAll('[data-dept-ouvrir]').forEach(b => b.onclick = () => ficheLieu('achats_departements', parId(S.achDepts, b.dataset.deptOuvrir)));
    v.querySelectorAll('[data-dept-ajouter]').forEach(b => b.onclick = () => ficheLieu('achats_departements', { magasin_id: b.dataset.deptAjouter }));
    v.querySelectorAll('[data-restaurer]').forEach(b => b.onclick = async () => {
      const [table, id] = b.dataset.restaurer.split(':');
      const { error } = await sb.from(table).update({ archive: false }).eq('id', id);
      if (error) return toast('Échec : ' + error.message);
      toast('Restauré'); rafraichir();
    });
  }
  // Fiche d’un magasin ou d’un département : nom; Archiver (s’il sert à un achat) ou Supprimer (sinon).
  function ficheLieu(table, l) {
    const estMag = table === 'achats_magasins';
    const cle = estMag ? 'magasin_id' : 'departement_id';
    const nb = l.id ? S.achats.filter(a => a[cle] === l.id).length : 0;
    const mag = estMag ? null : parId(S.achMagasins, l.magasin_id);
    const freres = estMag ? (S.achMagasins || []) : (S.achDepts || []).filter(x => x.magasin_id === l.magasin_id);
    const pied = l.id ? `<div class="champ large"><span>${nb ? 'Archiver' : 'Supprimer'}</span><span class="rangee">
      <button type="button" class="btn ${nb ? '' : 'danger'}" data-lieu-retirer>${nb ? (estMag ? 'Archiver le magasin' : 'Archiver le département') : (estMag ? 'Supprimer le magasin' : 'Supprimer le département')}</button>
      <span class="aide">${nb ? `${nb} achat${nb > 1 ? 's y sont rattachés' : ' y est rattaché'} (historique compris) : ${estMag ? 'le magasin' : 'le département'} ne peut qu’être archivé. Il disparaît des listes et du parcours; ses achats le gardent.`
        : estMag ? 'Aucun achat rattaché. Ses départements sont supprimés avec lui.' : 'Aucun achat rattaché.'}</span></span></div>` : '';
    const d = fiche({ titre: l.id ? l.nom : estMag ? 'Nouveau magasin' : `Nouveau département · ${mag?.nom || ''}`, table, ligne: l, supprimable: false, pied,
      champs: [{ k: 'nom', l: estMag ? 'Nom du magasin' : 'Nom du département ou rayon', req: true, large: true, titre: true }],
      avant: val => {
        if (l.id) return;
        val.ordre = Math.max(0, ...freres.filter(x => !x.archive).map(x => x.ordre)) + 1; // à la fin du parcours
        if (!estMag) val.magasin_id = l.magasin_id;
      } });
    const b = d.querySelector('[data-lieu-retirer]');
    if (b) b.onclick = async () => {
      if (!nb && b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Confirmer la suppression'; return; }
      const r = nb ? await sb.from(table).update({ archive: true }).eq('id', l.id) : await sb.from(table).delete().eq('id', l.id);
      if (r.error) return toast('Échec : ' + r.error.message);
      d.close(); toast(nb ? 'Archivé' : 'Supprimé'); rafraichir();
    };
  }
  // Glisser-déposer d’une liste ordonnée (souris et doigt, poignée [data-poignee]); ↑ ↓ au clavier sur la poignée.
  // Même principe que les encadrés de l’accueil : fantôme qui suit le pointeur, trou à l’endroit du dépôt, défilement auto.
  function rendreOrdonnable(liste, sel, table) {
    const elements = () => [...liste.querySelectorAll(`:scope > ${sel}`)];
    elements().forEach(el => {
      const h = el.querySelector(':scope > [data-poignee], :scope > header > [data-poignee]'); if (!h) return;
      h.addEventListener('keydown', e => {
        if (e.key === 'ArrowUp' && el.previousElementSibling?.matches(sel)) liste.insertBefore(el, el.previousElementSibling);
        else if (e.key === 'ArrowDown' && el.nextElementSibling?.matches(sel)) liste.insertBefore(el.nextElementSibling, el);
        else return;
        e.preventDefault(); h.focus(); enregistrerOrdre(liste, sel, table);
      });
      h.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        h.setPointerCapture(e.pointerId);
        const r = el.getBoundingClientRect();
        const g = { dy: e.clientY - r.top, y: e.clientY };
        const fantome = el.cloneNode(true); fantome.classList.add('fantome-ordre'); fantome.removeAttribute('data-ordre-id');
        Object.assign(fantome.style, { width: r.width + 'px', left: r.left + 'px', top: r.top + 'px' });
        const trou = document.createElement(el.tagName === 'LI' ? 'li' : 'div'); trou.className = 'trou-ordre'; trou.style.height = r.height + 'px';
        // L’élément reste dans la page (masqué) : la capture du pointeur sur sa poignée doit survivre au glissement.
        el.after(trou); el.classList.add('ordre-masque');
        document.body.appendChild(fantome); document.body.classList.add('glisse-ordre');
        if (e.pointerType !== 'mouse' && navigator.vibrate) navigator.vibrate(15);
        const bandeau = document.querySelector('.bandeau');
        const placer = () => {
          fantome.style.top = g.y - g.dy + 'px';
          const autres = elements().filter(f => f !== el);
          const avant = autres.find(f => { const fr = f.getBoundingClientRect(); return g.y < fr.top + fr.height / 2; });
          if (avant) { if (trou.nextElementSibling !== avant) liste.insertBefore(trou, avant); }
          else { const dernier = autres[autres.length - 1]; if (dernier && trou.previousElementSibling !== dernier) dernier.after(trou); }
        };
        const defil = setInterval(() => {
          const av = scrollY;
          if (g.y < 80 + (bandeau?.offsetHeight || 0)) window.scrollBy(0, -14); else if (g.y > innerHeight - 110) window.scrollBy(0, 14);
          if (scrollY !== av) placer();
        }, 16);
        const bouger = ev => { g.y = ev.clientY; placer(); };
        const finir = () => {
          clearInterval(defil);
          h.removeEventListener('pointermove', bouger); h.removeEventListener('pointerup', finir); h.removeEventListener('pointercancel', finir);
          fantome.remove(); trou.replaceWith(el); el.classList.remove('ordre-masque'); document.body.classList.remove('glisse-ordre');
          enregistrerOrdre(liste, sel, table);
        };
        h.addEventListener('pointermove', bouger); h.addEventListener('pointerup', finir); h.addEventListener('pointercancel', finir);
      });
    });
  }
  async function enregistrerOrdre(liste, sel, table) {
    const src = table === 'achats_magasins' ? S.achMagasins : S.achDepts;
    const ids = [...liste.querySelectorAll(`:scope > ${sel}`)].map(el => el.dataset.ordreId);
    const changes = ids.map((id, i) => [parId(src, id), i + 1]).filter(([x, o]) => x && x.ordre !== o);
    if (!changes.length) return;
    changes.forEach(([x, o]) => { x.ordre = o; });
    // Numéros visibles (01, 02…) remis à jour tout de suite, avant la réponse du serveur.
    liste.querySelectorAll(`:scope > ${sel} > .mag-rang`).forEach((s, i) => { s.textContent = deux(i + 1); });
    const res = await Promise.all(changes.map(([x, o]) => sb.from(table).update({ ordre: o }).eq('id', x.id)));
    const err = res.find(r => r.error)?.error;
    toast(err ? 'Ordre non enregistré : ' + err.message : 'Ordre enregistré');
    rafraichir();
  }

  function ficheAchat(a) {
    const lieux = lieuxOk();
    const magasins = [...new Set([...S.achats.map(x => x.magasin).filter(Boolean)])];
    const postes = () => S.budget.slice().sort((x, y) => (x.lot || '').localeCompare(y.lot || '') || x.poste.localeCompare(y.poste))
      .map(l => [l.id, `${parId(S.projets, l.projet_id)?.titre || ''} · ${(l.lot || '').replace(/^\d+ · /, '')} · ${l.poste}`]);
    // Lot 45 : listes déroulantes. « ＋ Nouveau… » fait apparaître un champ de nom; la base crée le magasin ou le
    // département (à la fin de l’ordre) à l’enregistrement. Les archivés ne sont proposés que s’ils sont déjà choisis.
    const optsMag = () => [...(S.achMagasins || []).filter(m => !m.archive || m.id === a.magasin_id).sort(parOrdre).map(m => [m.id, m.archive ? `${m.nom} (archivé)` : m.nom]),
      ['__nouveau', '＋ Nouveau magasin…']];
    const optsDept = magId => !magId ? [] : magId === '__nouveau' ? [['__nouveau', '＋ Nouveau département…']]
      : [...deptsDe(magId, true).filter(d => !d.archive || d.id === a.departement_id).map(d => [d.id, libDept(d)]), ['__nouveau', '＋ Nouveau département…']];
    const champsLieu = lieux ? [
      { k: 'magasin_id', l: 'Magasin', t: 'select', o: optsMag },
      { k: 'departement_id', l: 'Département ou rayon', t: 'select', o: () => optsDept(a.magasin_id) },
      { k: 'magasin_nouveau', l: 'Nom du nouveau magasin', virtuel: true },
      { k: 'departement_nouveau', l: 'Nom du nouveau département', virtuel: true },
    ] : [];
    const pied = `<div class="champ large facture"><span>Photo ou PDF de la facture</span>
      ${a.facture_chemin ? `<div class="rangee"><button type="button" class="btn" data-voir-facture>Voir la facture</button><span class="aide">Une nouvelle photo remplace l’ancienne.</span></div>` : ''}
      <input type="file" name="facture" accept="image/*,application/pdf"></div>` + (c.achatsDurables?.() ? piedReg('achats', a, '') : '');
    const d = fiche({ titre: a.id ? a.item : 'Nouvel article', table: 'achats', ligne: a, pied, avant: lieux ? (val, fd) => {
      const nom = k => (fd.get(k) || '').toString().trim();
      if (val.magasin_id === '__nouveau') {
        if (!nom('magasin_nouveau')) { toast('Donne un nom au nouveau magasin.'); return false; }
        val.magasin_id = null; val.magasin = nom('magasin_nouveau');
      }
      if (val.departement_id === '__nouveau') {
        if (!nom('departement_nouveau')) { toast('Donne un nom au nouveau département.'); return false; }
        val.departement_id = null; val.departement = nom('departement_nouveau');
      }
    } : undefined, apres: async (id, val, fd) => {
      const f = fd.get('facture');
      if (!f || !f.size) return;
      // Les problèmes de facture sont renvoyés à fiche(), qui les affiche (un toast ici serait aussitôt remplacé par « Enregistré »).
      if (f.size > 10 * 1024 * 1024) return 'facture trop lourde (10 Mo max.), non envoyée';
      const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
      const chemin = `${id}/${Date.now()}.${ext}`;
      const up = await sb.storage.from('factures').upload(chemin, f, { contentType: f.type || undefined, upsert: false });
      if (up.error) return 'facture non envoyée (' + up.error.message + ')';
      // L’achat pointe d’abord vers la nouvelle facture; l’ancienne n’est retirée qu’ensuite.
      const maj = await sb.from('achats').update({ facture_chemin: chemin }).eq('id', id);
      if (maj.error) { await sb.storage.from('factures').remove([chemin]); return 'facture non reliée à l’achat (' + maj.error.message + ')'; }
      if (a.facture_chemin) await sb.storage.from('factures').remove([a.facture_chemin]);
    }, champs: [
      { k: 'item', l: 'Article', req: true, large: true, titre: true },
      { k: 'statut', l: 'Statut', t: 'select', o: STATUTS_ACHAT, req: true },
      ...(lieux ? champsLieu : [{ k: 'magasin', l: 'Magasin', ph: magasins.join(', ') }]),
      { k: 'quantite', l: 'Quantité', t: 'number' }, { k: 'unite', l: 'Unité', ph: 'unité, paquet, boîte…' },
      ...(lieux ? [] : [{ k: 'departement', l: 'Département ou rayon' }]), { k: 'priorite', l: 'Priorité', t: 'select', o: ['1 — Urgent', '2 — Bientôt', '3 — Quand possible'] },
      { k: 'prix_unitaire', l: 'Prix unitaire (CAD)', t: 'number', step: 0.01 }, { k: 'montant_paye', l: 'Montant payé (CAD)', t: 'number', step: 0.01 },
      { k: 'besoin_pour', l: 'Besoin pour le', t: 'date' }, { k: 'projet_id', l: 'Projet', t: 'ref', o: () => S.projets, lib: 'titre' },
      ...(c.achatsDurables?.() ? [{ section: 'Bien durable' },
        { k: 'durable', l: 'Bien durable : le garder au registre (BIEN-999-NNN)', t: 'bool' }, { k: 'garantie_jusqu_au', l: 'Garantie jusqu’au', t: 'date' }] : []),
      { section: 'Commande en ligne' },
      { k: 'commande_le', l: 'Commandé le', t: 'date' }, { k: 'reception_prevue', l: 'Réception prévue', t: 'date' },
      { k: 'quantite_recue', l: 'Quantité reçue', t: 'number' }, { k: 'reference', l: 'Référence produit' },
      { k: 'lien', l: 'Lien produit', large: true },
      { section: 'Budget' },
      { k: 'budget_ligne_id', l: 'Poste de budget (passe à « Payé » quand l’article est reçu)', t: 'select', o: postes, large: true },
      { k: 'notes', l: 'Notes', t: 'textarea' },
    ] });
    if (lieux) {
      // Département filtré selon le magasin choisi; changer de magasin vide le département.
      const sm = d.querySelector('[name=magasin_id]'), sd = d.querySelector('[name=departement_id]');
      const lm = d.querySelector('[name=magasin_nouveau]').closest('label'), ld = d.querySelector('[name=departement_nouveau]').closest('label');
      const maj = () => {
        lm.hidden = sm.value !== '__nouveau'; ld.hidden = sd.value !== '__nouveau';
        sd.disabled = !sm.value; sd.title = sm.value ? '' : 'Choisis d’abord un magasin';
      };
      sm.onchange = () => {
        sd.innerHTML = '<option value="">—</option>' + optsDept(sm.value || null).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
        maj(); if (sm.value === '__nouveau') d.querySelector('[name=magasin_nouveau]').focus();
      };
      sd.onchange = () => { maj(); if (sd.value === '__nouveau') d.querySelector('[name=departement_nouveau]').focus(); };
      maj();
    }
    brancherReg(d, () => d.close());
    const vf = d.querySelector('[data-voir-facture]');
    if (vf) vf.onclick = async () => {
      const { data, error } = await sb.storage.from('factures').createSignedUrl(a.facture_chemin, 300);
      if (error) return toast('Échec : ' + error.message);
      window.open(data.signedUrl, '_blank', 'noopener');
    };
  }

  /* ================= Abonnements ================= */
  const FACTEUR = { Hebdomadaire: 52 / 12, Mensuel: 1, Trimestriel: 1 / 3, Semestriel: 1 / 6, Annuel: 1 / 12 };
  function deciderAvant(a) {
    const ref = a.fin_essai || a.prochaine_facturation; if (!ref) return null;
    return plusJours(ref, -((a.preavis_jours || 0) + 7));
  }
  function vueAbonnements(v) {
    const auj = aujourdhui(), dans14 = plusJours(auj, 14);
    const actifs = S.abonnements.filter(a => ['Actif', 'Essai', 'À résilier'].includes(a.statut));
    const mensuel = actifs.filter(a => FACTEUR[a.frequence] && a.montant).reduce((s, a) => s + a.montant * FACTEUR[a.frequence], 0);
    const incomplets = actifs.filter(a => !a.frequence || !a.montant || !a.prochaine_facturation && !a.date_fin);
    const bientot = actifs.filter(a => [a.prochaine_facturation, a.fin_essai, deciderAvant(a)].some(d => d && d <= dans14)).sort((a, b) => (a.prochaine_facturation || '9').localeCompare(b.prochaine_facturation || '9'));
    const lignes = S.abonnements.slice().sort((a, b) => (a.statut === 'Résilié') - (b.statut === 'Résilié') || (a.prochaine_facturation || '9999').localeCompare(b.prochaine_facturation || '9999'));
    v.innerHTML = entete('Abonnements', 'Prix, fréquence, prochaine facturation et essais.', '<button class="btn primaire" id="ajAbo">Ajouter un abonnement</button>') + `
      <section class="compteurs trois" aria-label="Budget">
        <div class="compteur calme"><b>${fmtArgent(mensuel)}</b><span>Par mois (équivalent)</span></div>
        <div class="compteur calme"><b>${fmtArgent(mensuel * 12)}</b><span>Par année</span></div>
        <div class="compteur ${incomplets.length ? 'attention' : 'calme'}"><b>${incomplets.length}</b><span>Fiches à compléter</span></div>
      </section>
      ${bientot.length ? bloc('Dans les 14 prochains jours', bientot.length, `<ul class="lignes">${bientot.map(a => {
        const da = deciderAvant(a);
        return `<li class="ligne" data-abo="${a.id}" role="button" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="titre">${tk('abonnements', a)}${esc(a.nom)}</div><div class="meta">
          ${a.prochaine_facturation ? `<span>Facturation ${esc(jourDate(a.prochaine_facturation))}</span>` : ''}${a.fin_essai ? `<span class="retard">Fin d’essai ${esc(jourDate(a.fin_essai))}</span>` : ''}
          ${da && a.decision && a.decision !== 'Garder' ? `<span class="retard">Décider avant le ${esc(jourDate(da))}</span>` : ''}${a.decision ? pastille(a.decision, a.decision === 'Garder' ? 'st-Terminé' : 'st-À traiter') : ''}</div></div>
          <div class="droite">${fmtArgent(a.montant)}</div></li>`; }).join('')}</ul>`, '', 'signal') : ''}
      ${bloc('Tous mes abonnements', S.abonnements.length, `<table class="tableau"><thead><tr><th>Service</th><th>Montant</th><th class="opt">Fréquence</th><th>Prochaine</th><th class="opt">Statut</th><th class="opt">Décision</th></tr></thead><tbody>
        ${lignes.map(a => `<tr data-abo="${a.id}"><td>${tk('abonnements', a)}${esc(a.nom)}${a.tarif_verifie ? '' : ' <span class="aide">tarif à vérifier</span>'}</td><td>${fmtArgent(a.montant) || '<span class="aide">À renseigner</span>'}</td>
          <td class="opt">${esc(a.frequence) || '<span class="aide">À renseigner</span>'}</td><td>${a.prochaine_facturation ? esc(jourDate(a.prochaine_facturation)) : a.date_fin ? 'Fin ' + esc(jourDate(a.date_fin)) : '—'}</td>
          <td class="opt">${esc(a.statut)}</td><td class="opt">${esc(a.decision || '')}</td></tr>`).join('')}</tbody></table>`)}`;
    $('#ajAbo').onclick = () => ficheAbonnement({ statut: 'Actif', devise: 'CAD', frequence: 'Mensuel', renouvellement: 'Automatique' });
    brancher(v, '[data-abo]', el => ficheAbonnement(parId(S.abonnements, el.dataset.abo)));
  }
  function ficheAbonnement(a) {
    fiche({ titre: a.id ? a.nom : 'Nouvel abonnement', table: 'abonnements', ligne: a, champs: [
      { k: 'nom', l: 'Service', req: true, large: true, titre: true },
      { k: 'statut', l: 'Statut', t: 'select', o: ['Actif', 'Essai', 'À résilier', 'Résilié', 'En pause'], req: true },
      { k: 'categorie', l: 'Catégorie', t: 'select', o: ['Divertissement', 'Téléphone et Internet', 'Logiciels', 'Maison', 'Transport', 'Santé', 'Finances', 'Autre'] },
      { k: 'montant', l: 'Montant par cycle', t: 'number', step: 0.01 }, { k: 'devise', l: 'Devise', t: 'select', o: ['CAD', 'USD', 'EUR'] },
      { k: 'frequence', l: 'Fréquence', t: 'select', o: Object.keys(FACTEUR) }, { k: 'renouvellement', l: 'Renouvellement', t: 'select', o: ['Automatique', 'Manuel'] },
      { k: 'prochaine_facturation', l: 'Prochaine facturation', t: 'date' }, { k: 'date_fin', l: 'Date de fin (contrat)', t: 'date' },
      { k: 'debut_essai', l: 'Début d’essai', t: 'date' }, { k: 'fin_essai', l: 'Fin d’essai', t: 'date' },
      { k: 'preavis_jours', l: 'Préavis (jours)', t: 'number', step: 1 }, { k: 'decision', l: 'Décision', t: 'select', o: ['Garder', 'Réduire', 'Annuler', 'À évaluer'] },
      { k: 'tarif_verifie', l: 'Tarif vérifié', t: 'bool' }, { k: 'resilie_le', l: 'Résilié le', t: 'date' },
      { k: 'compte', l: 'Compte utilisé' }, { k: 'moyen_paiement', l: 'Moyen de paiement', ph: 'Ex. Visa perso (pas le numéro)' },
      { k: 'lien_gestion', l: 'Lien pour gérer ou annuler', large: true }, { k: 'notes', l: 'Notes', t: 'textarea' },
    ] });
  }

  /* ================= Transports familiaux ================= */
  const MODELE_SEMAINE = [
    { code: 'AM_DEPOT', h: '07:40', lib: 'Déposer les trois enfants', enfants: 'Trois enfants' },
    { code: 'MIDI_RETOUR', h: '11:10', lib: 'Récupérer les trois enfants', enfants: 'Trois enfants' },
    { code: 'MIDI_DEPOT', h: '12:20', lib: 'Déposer les trois enfants', enfants: 'Trois enfants' },
    { code: 'PM_RETOUR', h: '14:09', lib: 'Récupérer Édouard', enfants: 'Édouard' },
  ];
  const JOURS = ['LUNDI', 'MARDI', 'MERCREDI', 'JEUDI', 'VENDREDI', 'SAMEDI', 'DIMANCHE'];
  const STATUTS_TRAJET = ['À attribuer', 'À confirmer', 'Confirmé', 'Fait', 'Annulé'];
  // Les semaines commencent le dimanche.
  function dimancheDe(cle) { const d = new Date(cle + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); }
  const responsables = () => [...new Set(['Maman', 'Papa', 'Mamie', ...S.trajets.map(t => t.responsable).filter(Boolean)])];
  function ligneTrajet(t) {
    return `<li class="ligne trajet ${t.statut === 'Annulé' ? 'ferme' : ''}" data-trajet="${t.id}">
      <div class="heure">${t.date_heure ? esc(fmtHeure.format(new Date(t.date_heure))) : '—'}</div>
      <div><div class="titre">${tk('trajets', t)}${esc(t.titre.split(' • ').pop())}</div><div class="meta">${t.enfants ? `<span>${esc(t.enfants)}</span>` : ''}${t.depart || t.destination ? `<span>${esc(t.depart || '?')} → ${esc(t.destination || '?')}</span>` : ''}${(() => { const e = c.conflitDe(t); return e ? `<span class="retard">${t.responsable ? 'Conflit' : 'Tu es pris'} : ${esc(e.titre)}${e.horaire ? '' : ' ' + esc(fmtHeure.format(new Date(e.planifie_debut)))}</span>` : ''; })()}${(() => {
        // Événement de l’agenda qui correspond à ce trajet : rappel neutre, et attribution en un geste si personne n’est inscrit.
        const e = c.agendaDe(t); if (!e) return '';
        return `<span class="a-agenda">À l’agenda : ${tk('actions', e)}${esc(e.titre)} ${esc(fmtHeure.format(new Date(e.planifie_debut)))}</span>${!t.responsable && !['Fait', 'Annulé'].includes(t.statut) ? `<button class="btn discret btn-moi" data-moi="${t.id}">C’est moi</button>` : ''}`;
      })()}</div></div>
      <div class="selecteurs">
        <select data-resp="${t.id}" aria-label="Responsable">${['', ...responsables()].map(r => `<option value="${esc(r)}" ${r === (t.responsable || '') ? 'selected' : ''}>${r ? esc(r) : 'Qui?'}</option>`).join('')}</select>
        <select data-stt="${t.id}" aria-label="Statut" class="stt-${esc(t.statut)}">${STATUTS_TRAJET.map(s => `<option ${s === t.statut ? 'selected' : ''}>${s}</option>`).join('')}</select>
      </div></li>`;
  }
  function vueTransports(v) {
    const base = S.filtres.semaine || dimancheDe(aujourdhui());
    const fin = plusJours(base, 7);
    const items = S.trajets.filter(t => t.date_heure && cleJour(t.date_heure) >= base && cleJour(t.date_heure) < fin).sort((a, b) => a.date_heure.localeCompare(b.date_heure));
    const parJour = {}; items.forEach(t => (parJour[cleJour(t.date_heure)] ||= []).push(t));
    const aAttribuer = items.filter(t => t.statut !== 'Annulé' && (!t.responsable || t.statut === 'À attribuer')).length;
    const auj = aujourdhui();
    v.innerHTML = entete('Transports familiaux', `Semaine du ${esc(jourDate(base))}${aAttribuer ? ` · <span class="retard">${aAttribuer} trajet${aAttribuer > 1 ? 's' : ''} à attribuer</span>` : ''}`,
      `<button class="btn" id="genSem">Créer la semaine type</button><button class="btn primaire" id="ajTraj">Ajouter un trajet</button>`) + `
      <div class="outils"><div class="onglets">
        <button data-sem="-7">‹ Précédente</button><button data-sem="0" aria-pressed="${base === dimancheDe(auj)}">Cette semaine</button><button data-sem="7">Suivante ›</button>
      </div></div>
      ${Object.keys(parJour).length ? Object.keys(parJour).map(j => `<section class="jour ${j === auj ? 'aujourdhui' : ''}"><h3>${esc(c.jourLong(j))}${j === auj ? ' · aujourd’hui' : ''}</h3><ul class="lignes">${parJour[j].map(ligneTrajet).join('')}</ul></section>`).join('')
        : bloc('Semaine', 0, vide('Aucun trajet cette semaine. « Créer la semaine type » ajoute les 20 trajets du lundi au vendredi, sans responsable.'))}`;
    v.querySelectorAll('[data-sem]').forEach(b => b.onclick = () => { const n = +b.dataset.sem; S.filtres.semaine = n === 0 ? dimancheDe(auj) : plusJours(base, n); c.rendre(); });
    $('#ajTraj').onclick = () => ficheTrajet({ statut: 'À attribuer' });
    $('#genSem').onclick = async e => {
      const b = e.currentTarget; if (b.disabled) return; b.disabled = true; // double clic : une seule création
      try { await creerSemaineType(); } finally { b.disabled = false; }
    };
    const creerSemaineType = async () => {
      const existantes = new Set(S.trajets.map(t => t.cle_occurrence));
      const nouveaux = [];
      for (let i = 0; i < 5; i++) {
        const jour = plusJours(base, i + 1); // lundi à vendredi
        for (const m of MODELE_SEMAINE) {
          const cle = `${jour}|${m.code}`;
          if (existantes.has(cle)) continue;
          nouveaux.push({ cle_occurrence: cle, titre: `${JOURS[i]} • ${m.lib}`, date_heure: depuisLocal(`${jour}T${m.h}`), enfants: m.enfants, statut: 'À attribuer' });
        }
      }
      if (!nouveaux.length) return toast('La semaine type existe déjà');
      const { error } = await sb.from('trajets').insert(nouveaux);
      if (error) return toast('Échec : ' + error.message);
      toast(`${nouveaux.length} trajets créés`); rafraichir();
    };
    v.querySelectorAll('[data-resp]').forEach(s => s.onchange = async () => {
      const t = parId(S.trajets, s.dataset.resp);
      const maj = { responsable: s.value || null };
      if (s.value && t.statut === 'À attribuer') maj.statut = 'Confirmé';
      const { error } = await sb.from('trajets').update(maj).eq('id', t.id);
      if (error) return toast('Échec : ' + error.message);
      toast('Responsable : ' + (s.value || 'aucun')); rafraichir();
    });
    v.querySelectorAll('[data-moi]').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const { error } = await sb.from('trajets').update({ responsable: c.moiTransport(), statut: 'Confirmé' }).eq('id', b.dataset.moi);
      if (error) return toast('Échec : ' + error.message);
      toast('Trajet à ta charge'); rafraichir();
    });
    v.querySelectorAll('[data-stt]').forEach(s => s.onchange = async () => {
      const { error } = await sb.from('trajets').update({ statut: s.value }).eq('id', s.dataset.stt);
      if (error) return toast('Échec : ' + error.message);
      toast(s.value); rafraichir();
    });
    v.querySelectorAll('[data-trajet] .titre').forEach(el => { el.style.cursor = 'pointer'; el.onclick = () => ficheTrajet(parId(S.trajets, el.closest('[data-trajet]').dataset.trajet)); });
  }
  function ficheTrajet(t) {
    fiche({ titre: t.id ? 'Trajet' : 'Nouveau trajet', table: 'trajets', ligne: t, champs: [
      { k: 'titre', l: 'Trajet', req: true, large: true, titre: true, ph: 'LUNDI • Déposer les trois enfants' },
      { k: 'date_heure', l: 'Date et heure', t: 'datetime', req: true },
      { k: 'statut', l: 'Statut', t: 'select', o: STATUTS_TRAJET, req: true },
      { k: 'responsable', l: 'Responsable', t: 'select', o: responsables },
      { k: 'enfants', l: 'Enfant(s)' }, { k: 'depart', l: 'Départ' }, { k: 'destination', l: 'Destination' },
    ] });
  }
  function trajetsDuJour() {
    const auj = aujourdhui();
    return S.trajets.filter(t => t.date_heure && cleJour(t.date_heure) === auj && t.statut !== 'Annulé').sort((a, b) => a.date_heure.localeCompare(b.date_heure));
  }

  /* ================= Bibliothèque ================= */
  const STATUTS_LIVRE = ['À lire', 'En lecture', 'En pause', 'Terminé', 'Abandonné'];
  const ENVIES = [[1, '1 — Mon prochain livre'], [2, '2 — Bientôt'], [3, '3 — Un jour']];
  const NOTES = [[5, '5 — Coup de cœur'], [4, '4 — Très bon'], [3, '3 — Correct'], [2, '2 — Bof'], [1, '1 — À éviter']];
  function carteLivre(l) {
    const pct = l.longueur && l.position ? Math.min(100, Math.round(100 * l.position / l.longueur)) : 0;
    return `<div class="projet" data-livre="${l.id}" role="button" tabindex="0">
      <div class="tete"><span class="nom">${tk('livres', l)}${esc(l.titre)}</span>${l.note ? `<span class="etoiles" aria-label="${l.note} sur 5">${'★'.repeat(l.note)}${'☆'.repeat(5 - l.note)}</span>` : ''}</div>
      <div class="prochaine">${[l.auteur, l.format, l.disponibilite].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</div>
      ${l.statut === 'En lecture' ? `<div class="chiffres"><span>${l.position || 0} / ${l.longueur || '?'} ${esc((l.unite || 'pages').toLowerCase())}</span>${l.commence_le ? `<span>Depuis le ${esc(jourDate(l.commence_le))}</span>` : ''}</div>
        <div class="jauge" aria-hidden="true"><i style="width:${pct}%"></i></div>${l.repere ? `<div class="geste">▸ ${esc(l.repere)}</div>` : ''}
        <div class="pied-bloc" style="padding:8px 0 0"><button class="btn" data-avance="${l.id}">Mettre à jour ma page</button></div>` : ''}
      ${l.statut === 'Terminé' ? `<div class="chiffres">${l.termine_le ? `<span>Terminé le ${esc(jourDate(l.termine_le))}</span>` : ''}${l.conseille_par ? `<span>Conseillé par ${esc(l.conseille_par)}</span>` : ''}</div>${l.avis ? `<div class="geste">« ${esc(l.avis)} »</div>` : ''}` : ''}
      ${l.statut === 'À lire' && l.pourquoi ? `<div class="geste">${esc(l.pourquoi)}</div>` : ''}
    </div>`;
  }
  function vueBibliotheque(v) {
    const L = S.livres;
    const enLecture = L.filter(l => l.statut === 'En lecture');
    const prochain = L.filter(l => l.statut === 'À lire' && l.envie === 1);
    const aLire = L.filter(l => l.statut === 'À lire' && l.envie !== 1);
    const avis = L.filter(l => l.statut === 'Terminé' && (!l.avis || !l.note));
    const termines = L.filter(l => l.statut === 'Terminé').sort((a, b) => (b.termine_le || '').localeCompare(a.termine_le || ''));
    const an = String(anDe(aujourdhui()));
    const cartes = arr => `<div class="cartes-projets">${arr.map(carteLivre).join('')}</div>`;
    v.innerHTML = entete('Bibliothèque et lectures', `${termines.filter(l => l.termine_le?.startsWith(an)).length} livre(s) lu(s) en ${an}. Idéalement, un seul livre en lecture à la fois.`, '<button class="btn primaire" id="ajLivre">Ajouter un livre</button>') + `
      <div class="pile">
        <h2 class="titre-section">En ce moment <span class="nb">${enLecture.length}</span></h2>${enLecture.length ? cartes(enLecture) : bloc('', null, vide('Aucun livre en lecture.'))}
        ${avis.length ? `<h2 class="titre-section">Avis à rédiger <span class="nb">${avis.length}</span></h2>${cartes(avis)}` : ''}
        <h2 class="titre-section">Mon prochain livre</h2>${prochain.length ? cartes(prochain) : bloc('', null, vide('Choisis « Envie : 1 — Mon prochain livre » sur un titre à lire.'))}
        ${aLire.length ? `<h2 class="titre-section">À lire <span class="nb">${aLire.length}</span></h2>${cartes(aLire)}` : ''}
        <h2 class="titre-section">Terminés <span class="nb">${termines.length}</span></h2>${termines.length ? cartes(termines) : bloc('', null, vide('Aucun livre terminé.'))}
      </div>`;
    $('#ajLivre').onclick = () => ficheLivre({ statut: 'À lire', unite: 'Pages' });
    v.querySelectorAll('[data-avance]').forEach(b => b.onclick = e => { e.stopPropagation(); avancerLivre(parId(S.livres, b.dataset.avance)); });
    brancher(v, '[data-livre]', el => ficheLivre(parId(S.livres, el.dataset.livre)));
  }
  function avancerLivre(l) {
    c.dialogue(`<form><div class="tete-d"><h2>${tk('livres', l)}${esc(l.titre)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps"><label class="champ"><span>Où j’en suis (${esc((l.unite || 'pages').toLowerCase())})</span><input type="number" name="position" value="${l.position ?? ''}" min="0" autofocus></label>
      <label class="champ"><span>Sur</span><input type="number" name="longueur" value="${l.longueur ?? ''}" min="0"></label>
      <label class="champ large"><span>Repère de reprise</span><input name="repere" value="${esc(l.repere)}" placeholder="Reprendre au chapitre 8"></label>
      <label class="champ case large"><input type="checkbox" name="fini"><span>Je l’ai terminé</span></label></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div></form>`, async fd => {
      const maj = { position: fd.get('position') ? +fd.get('position') : null, longueur: fd.get('longueur') ? +fd.get('longueur') : null, repere: fd.get('repere') || null };
      if (fd.get('fini') === 'on') Object.assign(maj, { statut: 'Terminé', termine_le: aujourdhui(), position: maj.longueur || maj.position });
      const { error } = await sb.from('livres').update(maj).eq('id', l.id);
      if (error) { toast('Échec : ' + error.message); return false; }
      toast(maj.statut ? 'Bravo, livre terminé' : 'Progression enregistrée'); rafraichir();
    });
  }
  function ficheLivre(l) {
    const pied = c.achatsDurables?.() ? piedReg('livres', l, 'Un livre dont la disponibilité est « Possédé » reçoit sa fiche au registre (LIV-999-NNN), pour le prêter et le retrouver.') : '';
    const d = fiche({ titre: l.id ? l.titre : 'Nouveau livre', table: 'livres', ligne: l, pied, champs: [
      { k: 'titre', l: 'Titre', req: true, large: true, titre: true }, { k: 'auteur', l: 'Auteur' },
      { k: 'statut', l: 'Statut', t: 'select', o: STATUTS_LIVRE, req: true }, { k: 'envie', l: 'Envie', t: 'select', o: ENVIES, num: true },
      { k: 'format', l: 'Format', t: 'select', o: ['Papier', 'Numérique', 'Audio'] }, { k: 'disponibilite', l: 'Disponibilité', t: 'select', o: ['À trouver', 'Possédé', 'Emprunté', 'Bibliothèque', 'Abonnement'] },
      { k: 'unite', l: 'Unité', t: 'select', o: ['Pages', 'Pourcentage', 'Minutes', 'Chapitres'] }, { k: 'longueur', l: 'Longueur totale', t: 'number', step: 1 },
      { k: 'position', l: 'Position actuelle', t: 'number', step: 1 }, { k: 'repere', l: 'Repère de reprise' },
      { k: 'commence_le', l: 'Commencé le', t: 'date' }, { k: 'termine_le', l: 'Terminé le', t: 'date' },
      { k: 'genres', l: 'Genres', t: 'tags' }, { k: 'langue', l: 'Langue', t: 'select', o: ['Français', 'Anglais', 'Autre'] },
      { k: 'conseille_par', l: 'Conseillé par' }, { k: 'a_recommander', l: 'À recommander à' },
      { k: 'pourquoi', l: 'Pourquoi le lire', t: 'textarea', rows: 2 },
      { section: 'Mon avis' },
      { k: 'note', l: 'Note sur 5', t: 'select', o: NOTES, num: true }, { k: 'coup_de_coeur', l: 'Coup de cœur', t: 'bool' },
      { k: 'avis', l: 'Mon avis', t: 'textarea', rows: 3, ph: 'De quoi parle-t-il? Qu’est-ce qui m’a plu, moins plu? À qui le conseiller?' },
      { k: 'a_retenir', l: 'À retenir', t: 'textarea', rows: 3 }, { k: 'citations', l: 'Citations et passages', t: 'textarea', rows: 3 },
      { k: 'lien', l: 'Lien du livre', large: true },
    ] });
    brancherReg(d, () => d.close());
  }

  /* ================= Carnet ================= */
  const TYPES_NOTE = ['Note', 'Idée', 'Compte rendu', 'Décision', 'Référence', 'Bilan'];
  /* Cahiers : regroupent des notes (facultatif); un cahier ou une note peut être lié à un projet ou à une tâche. */
  const COULEURS_CAHIER = [['Orange', '#F26B21'], ['Bleu', '#3E8ED0'], ['Vert', '#4FB286'], ['Jaune', '#E8B23A'], ['Violet', '#9B7BE0'], ['Rose', '#E0679B'], ['Gris', '#8FA8B8']];
  const cahiersActifs = () => (S.cahiers || []).filter(x => !x.archive).sort((a, b) => a.titre.localeCompare(b.titre));
  const notesDuCahier = id => S.notes.filter(n => n.cahier_id === id && !n.archivee);
  const lienAction = id => { const a = id && parId(S.actions, id); return a ? `<span class="lien-obj">✓ ${tk('actions', a)}${esc(a.titre)}</span>` : ''; };
  const lienProjet = id => { const p = id && parId(S.projets, id); return p ? `<span class="lien-obj">▸ ${tk('projets', p)}${esc(p.titre)}</span>` : ''; };
  // Tâches proposées pour un lien : ouvertes, plus celle déjà liée.
  const actionsLiables = courant => S.actions.filter(a => a.id === courant || (['À traiter', 'À faire', 'En cours', 'En pause', 'En attente', 'Bloqué'].includes(a.statut) && a.type !== 'Routine'))
    .sort((a, b) => a.titre.localeCompare(b.titre));

  function ligneNote(n, { cahier = true } = {}) {
    const p = parId(S.projets, n.projet_id), ch = cahier && n.cahier_id && parId(S.cahiers || [], n.cahier_id);
    const ext = (c.texteBrut ? c.texteBrut(n.contenu) : (n.contenu || '')).replace(/\s+/g, ' ').trim().slice(0, 160);
    return `<li class="ligne" data-note="${n.id}" role="button" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="titre">${tk('notes', n)}${esc(n.titre)}</div>
      <div class="meta">${pastille(n.type)}${ch ? `<span class="pastille pastille-cahier" style="--cahier:${esc(ch.couleur || '#8FA8B8')}">${esc(ch.titre)}</span>` : ''}${p ? `<span>${tk('projets', p)}${esc(p.titre)}</span>` : ''}${lienAction(n.action_id)}${(n.mots_cles || []).map(m => `<span>#${esc(m)}</span>`).join('')}</div>${ext ? `<div class="geste extrait">${esc(ext)}${n.contenu.length > 160 ? '…' : ''}</div>` : ''}</div>
      <div class="droite">${n.date ? esc(jourDate(n.date)) : ''}</div></li>`;
  }
  function carteCahier(ch) {
    const n = notesDuCahier(ch.id).length;
    return `<button class="cahier" data-cahier="${ch.id}" style="--cahier:${esc(ch.couleur || '#8FA8B8')}"><b>${esc(ch.titre)}</b><small>${n} note${n > 1 ? 's' : ''}</small>${lienProjet(ch.projet_id)}${lienAction(ch.action_id)}</button>`;
  }

  // Domaine d’une note : le sien, sinon celui de son projet (ou du premier projet parent qui en a un).
  function domaineNote(n) {
    if (n.domaine_id) return n.domaine_id;
    let p = n.projet_id && parId(S.projets, n.projet_id), k = 0;
    while (p && !p.domaine_id && p.parent_id && k++ < 10) p = parId(S.projets, p.parent_id);
    return p?.domaine_id || null;
  }
  // Groupes dans l’ordre : domaines selon leur ordre, projets par titre; « Sans … » à la fin.
  function grouper(items, cle) {
    const g = new Map(); items.forEach(n => { const k = cle(n) || ''; if (!g.has(k)) g.set(k, []); g.get(k).push(n); });
    return [...g.entries()];
  }
  const nomDomaine = id => id ? (parId(S.domaines, id)?.nom || 'Domaine retiré') : 'Sans domaine';
  const nomProjet = id => id ? (parId(S.projets, id)?.titre || 'Projet retiré') : 'Sans projet';
  const ordreDom = ([a], [b]) => (!a) - (!b) || (parId(S.domaines, a)?.ordre ?? 99) - (parId(S.domaines, b)?.ordre ?? 99) || nomDomaine(a).localeCompare(nomDomaine(b), 'fr');
  const ordreProj = ([a], [b]) => (!a) - (!b) || nomProjet(a).localeCompare(nomProjet(b), 'fr');
  function notesClassees(items, classer, avecCahier) {
    const lst = l => `<ul class="lignes">${l.map(n => ligneNote(n, { cahier: avecCahier })).join('')}</ul>`;
    const nb = l => `${l.length} note${l.length > 1 ? 's' : ''}`;
    if (classer === 'domaine') return grouper(items, domaineNote).sort(ordreDom).map(([k, l]) => bloc(esc(nomDomaine(k)), l.length, lst(l))).join('');
    if (classer === 'projet') return grouper(items, n => n.projet_id).sort(ordreProj).map(([k, l]) => bloc(esc(nomProjet(k)), l.length, lst(l))).join('');
    if (classer === 'domaine-projet') return grouper(items, domaineNote).sort(ordreDom).map(([k, l]) => bloc(esc(nomDomaine(k)), l.length,
      grouper(l, n => n.projet_id).sort(ordreProj).map(([kp, lp]) => `<h3 class="sous-groupe-notes">${esc(nomProjet(kp))} <span class="nb">${lp.length}</span></h3>${lst(lp)}`).join(''))).join('');
    return bloc(nb(items), null, lst(items));
  }

  function vueCarnet(v) {
    const f = S.filtres; const type = f.typeNote || ''; const q = (f.qn || '').toLowerCase(); const arch = !!f.archives;
    const sel = f.cahier || ''; // '' = toutes, 'aucun' = sans cahier, sinon id de cahier
    const ch = sel && sel !== 'aucun' ? parId(S.cahiers || [], sel) : null;
    if (sel && sel !== 'aucun' && !ch) f.cahier = '';
    // Classement facultatif par domaine et projet (lot 9) : choix gardé dans le réglage `carnet_classement`.
    const classer = f.classer || S.reglages.find(r => r.cle === 'carnet_classement')?.valeur?.classer || 'date';
    const domF = f.domNote || '', projF = f.projNote || '';
    const items = S.notes.filter(n => n.archivee === arch && (!type || n.type === type) && (!q || [n.titre, n.contenu].some(x => (x || '').toLowerCase().includes(q)))
        && (!sel || (sel === 'aucun' ? !n.cahier_id : n.cahier_id === sel))
        && (!domF || (domF === 'aucun' ? !domaineNote(n) : domaineNote(n) === domF)) && (!projF || (projF === 'aucun' ? !n.projet_id : n.projet_id === projF)))
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.cree_le.localeCompare(a.cree_le));
    const cahiers = cahiersActifs();
    const sansCahier = S.notes.filter(n => !n.archivee && !n.cahier_id).length;
    v.innerHTML = entete(ch ? esc(ch.titre) : 'Carnet', ch ? (esc(ch.description || '') || 'Cahier') : 'Notes, idées, comptes rendus, décisions et bilans.',
      `${ch ? '<button class="btn" id="modCahier">Modifier le cahier</button>' : '<button class="btn" id="ajCahier">Nouveau cahier</button>'}<button class="btn primaire" id="ajNote">Nouvelle note</button>`) + `
      ${ch && (ch.projet_id || ch.action_id) ? `<div class="meta liens-cahier">${lienProjet(ch.projet_id)}${lienAction(ch.action_id)}</div>` : ''}
      <div class="cahiers-barre" role="tablist" aria-label="Cahiers">
        <button class="cahier-onglet" data-filtre-cahier="" aria-pressed="${!sel}">Toutes <span class="nb">${S.notes.filter(n => !n.archivee).length}</span></button>
        <button class="cahier-onglet" data-filtre-cahier="aucun" aria-pressed="${sel === 'aucun'}">Sans cahier <span class="nb">${sansCahier}</span></button>
        ${cahiers.map(x => `<button class="cahier-onglet" data-filtre-cahier="${x.id}" aria-pressed="${sel === x.id}" style="--cahier:${esc(x.couleur || '#8FA8B8')}"><i></i>${esc(x.titre)} <span class="nb">${notesDuCahier(x.id).length}</span></button>`).join('')}
      </div>
      ${!sel && cahiers.length ? `<div class="grille-cahiers">${cahiers.map(carteCahier).join('')}</div>` : ''}
      <div class="outils"><input type="search" id="qn" placeholder="Chercher dans les notes" value="${esc(f.qn || '')}" aria-label="Chercher">
        <select id="tn" aria-label="Type"><option value="">Tous les types</option>${TYPES_NOTE.map(t => `<option ${t === type ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <div class="onglets"><button aria-pressed="${!arch}" data-arch="0">Actives</button><button aria-pressed="${arch}" data-arch="1">Archives</button></div></div>
      <div class="outils outils-classement">
        <label class="choix-groupe"><span>Classer par</span><select id="classerNotes">${[['date', 'Date (sans regrouper)'], ['domaine', 'Domaine'], ['projet', 'Projet'], ['domaine-projet', 'Domaine, puis projet']].map(([k, l]) => `<option value="${k}" ${k === classer ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <select id="domNote" aria-label="Domaine"><option value="">Tous les domaines</option><option value="aucun" ${domF === 'aucun' ? 'selected' : ''}>Sans domaine</option>${S.domaines.map(d => `<option value="${d.id}" ${d.id === domF ? 'selected' : ''}>${esc(d.nom)}</option>`).join('')}</select>
        <select id="projNote" aria-label="Projet"><option value="">Tous les projets</option><option value="aucun" ${projF === 'aucun' ? 'selected' : ''}>Sans projet</option>${S.projets.filter(p => S.notes.some(n => n.projet_id === p.id)).sort((a, b) => a.titre.localeCompare(b.titre, 'fr')).map(p => `<option value="${p.id}" ${p.id === projF ? 'selected' : ''}>${esc(avecNumero('projets', p, p.titre))}</option>`).join('')}</select></div>
      ${items.length ? notesClassees(items, classer, !ch) : bloc('0 note', null, vide(q || type || domF || projF ? 'Aucune note pour ces filtres.' : ch ? 'Ce cahier est vide.' : 'Le carnet est vide.'))}`;
    const qn = $('#qn');
    qn.oninput = () => { clearTimeout(vueCarnet.t); vueCarnet.t = setTimeout(() => { S.filtres.qn = qn.value; const p = qn.selectionStart; c.rendre(); const n = $('#qn'); n.focus(); n.setSelectionRange(p, p); }, 200); };
    $('#tn').onchange = e => { S.filtres.typeNote = e.target.value; c.rendre(); };
    $('#classerNotes').onchange = async e => {
      const val = { classer: e.target.value }; S.filtres.classer = val.classer;
      const r = S.reglages.find(x => x.cle === 'carnet_classement'); if (r) r.valeur = val; else S.reglages.push({ cle: 'carnet_classement', valeur: val });
      c.rendre(); const { error } = await sb.from('reglages').upsert({ cle: 'carnet_classement', valeur: val }); if (error) toast('Classement non enregistré : ' + error.message);
    };
    $('#domNote').onchange = e => { S.filtres.domNote = e.target.value; c.rendre(); };
    $('#projNote').onchange = e => { S.filtres.projNote = e.target.value; c.rendre(); };
    v.querySelectorAll('[data-arch]').forEach(b => b.onclick = () => { S.filtres.archives = b.dataset.arch === '1'; c.rendre(); });
    v.querySelectorAll('[data-filtre-cahier]').forEach(b => b.onclick = () => { S.filtres.cahier = b.dataset.filtreCahier; c.rendre(); window.scrollTo(0, 0); });
    v.querySelectorAll('[data-cahier]').forEach(b => b.onclick = () => { S.filtres.cahier = b.dataset.cahier; c.rendre(); window.scrollTo(0, 0); });
    $('#ajNote').onclick = () => ficheNote({ type: 'Note', date: aujourdhui(), cahier_id: ch?.id || null, projet_id: ch?.projet_id || null, action_id: ch?.action_id || null });
    const ac = $('#ajCahier'); if (ac) ac.onclick = () => ficheCahier({});
    const mc = $('#modCahier'); if (mc) mc.onclick = () => ficheCahier(ch);
    brancher(v, '[data-note]', el => ficheNote(parId(S.notes, el.dataset.note)));
  }
  function ficheCahier(ch) {
    const n = ch.id ? notesDuCahier(ch.id).length : 0;
    fiche({ titre: ch.id ? ch.titre : 'Nouveau cahier', table: 'cahiers', ligne: { couleur: COULEURS_CAHIER[0][1], ...ch }, champs: [
      { k: 'titre', l: 'Nom du cahier', req: true, large: true, titre: true },
      { k: 'description', l: 'Description', t: 'textarea', rows: 2 },
      { k: 'couleur', l: 'Couleur', t: 'select', o: COULEURS_CAHIER.map(([l, h]) => [h, l]) },
      { k: 'projet_id', l: 'Projet lié', t: 'ref', o: () => S.projets, lib: 'titre' },
      { k: 'action_id', l: 'Tâche liée', t: 'ref', o: () => actionsLiables(ch.action_id), lib: 'titre' },
      { k: 'archive', l: 'Archivé', t: 'bool' },
    ], pied: ch.id && n ? `<p class="aide champ large" style="margin:0">Supprimer le cahier garde ses ${n} note${n > 1 ? 's' : ''}, qui passent dans « Sans cahier ».</p>` : '',
    apres: id => { if (!ch.id && S.vue === 'carnet') S.filtres.cahier = id; } });
  }
  function ficheNote(n) {
    if (c.ouvrirNote) return c.ouvrirNote(n); // lot 9 : note en pleine page, dans son onglet
    const evt = n.action_id ? parId(S.actions, n.action_id) : null;
    const issues = n.id ? S.actions.filter(a => a.note_id === n.id) : [];
    const pied = n.id ? `<div class="champ large pied-note">
      ${evt && evt.type === 'Événement' ? `<span class="aide">Événement : ${tk('actions', evt)}${esc(evt.titre)}${evt.planifie_debut ? ' · ' + esc(jourDate(cleJour(evt.planifie_debut))) : ''}</span>` : ''}
      ${issues.length ? `<span class="aide">${issues.length} tâche${issues.length > 1 ? 's' : ''} créée${issues.length > 1 ? 's' : ''} depuis cette note</span>` : ''}
      <button type="button" class="btn" data-creer-actions>Créer les tâches « - [ ] »</button></div>` : '';
    const d = fiche({ titre: n.id ? n.titre : 'Nouvelle note', table: 'notes', ligne: n, pied, champs: [
      { k: 'titre', l: 'Titre', req: true, large: true, titre: true },
      { k: 'type', l: 'Type', t: 'select', o: TYPES_NOTE, req: true }, { k: 'date', l: 'Date', t: 'date' },
      { k: 'contenu', l: 'Contenu', t: 'textarea', rows: 14 },
      { k: 'cahier_id', l: 'Cahier', t: 'ref', o: () => (S.cahiers || []).filter(x => !x.archive || x.id === n.cahier_id).sort((a, b) => a.titre.localeCompare(b.titre)), lib: 'titre' },
      { k: 'action_id', l: 'Tâche ou événement lié', t: 'ref', o: () => actionsLiables(n.action_id), lib: 'titre' },
      { k: 'projet_id', l: 'Projet', t: 'ref', o: () => S.projets, lib: 'titre' }, { k: 'domaine_id', l: 'Domaine', t: 'ref', o: () => S.domaines },
      { k: 'mots_cles', l: 'Mots-clés', t: 'multi', o: ['À explorer', 'Important', 'Réutilisable'] },
      { k: 'archivee', l: 'Archivée', t: 'bool' },
    ] });
    const b = d.querySelector('[data-creer-actions]');
    if (b) b.onclick = async () => {
      b.disabled = true;
      const zone = d.querySelector('[name=contenu]');
      const nouveau = await c.creerActionsDepuisNote({ ...n, projet_id: d.querySelector('[name=projet_id]').value || null, domaine_id: d.querySelector('[name=domaine_id]').value || null }, zone.value);
      if (nouveau != null) zone.value = nouveau;
      b.disabled = false;
    };
    // Choisir un cahier lié à un projet ou une tâche reprend ces liens s’ils sont vides.
    const selC = d.querySelector('[name=cahier_id]');
    if (selC) selC.addEventListener('change', () => {
      const x = parId(S.cahiers || [], selC.value); if (!x) return;
      const sp = d.querySelector('[name=projet_id]'), sa = d.querySelector('[name=action_id]');
      if (x.projet_id && sp && !sp.value) sp.value = x.projet_id;
      if (x.action_id && sa && !sa.value) sa.value = x.action_id;
    });
  }

  /* Notes et cahiers liés à un projet ou à une tâche : bloc réutilisable. */
  function blocNotesLiees({ projet_id = null, action_id = null }) {
    const cle = projet_id ? 'projet_id' : 'action_id', id = projet_id || action_id;
    const cahiers = (S.cahiers || []).filter(x => x[cle] === id && !x.archive);
    const notes = S.notes.filter(n => n[cle] === id && !n.archivee);
    const corps = cahiers.length || notes.length
      ? `${cahiers.length ? `<div class="grille-cahiers petite">${cahiers.map(carteCahier).join('')}</div>` : ''}${notes.length ? `<ul class="lignes">${notes.map(n => ligneNote(n)).join('')}</ul>` : ''}`
      : vide(projet_id ? 'Aucune note ni cahier lié à ce projet.' : 'Aucune note ni cahier lié.');
    return bloc('Notes et cahiers', cahiers.length + notes.length, corps,
      `<div class="boutons-entete"><button class="btn discret" data-nouvelle-note>+ Note</button><button class="btn discret" data-nouveau-cahier>+ Cahier</button></div>`);
  }
  function brancherNotesLiees(racine, { projet_id = null, action_id = null, titre = '', domaine_id = null, avant = () => {} }) {
    brancher(racine, '[data-note]', el => { avant(); ficheNote(parId(S.notes, el.dataset.note)); });
    racine.querySelectorAll('[data-cahier]').forEach(b => b.onclick = () => { avant(); S.vue = 'carnet'; S.filtres = { cahier: b.dataset.cahier }; history.replaceState(null, '', '#carnet'); c.rendre(); window.scrollTo(0, 0); });
    racine.querySelectorAll('[data-nouvelle-note]').forEach(b => b.onclick = () => { avant(); ficheNote({ type: 'Note', date: aujourdhui(), projet_id, action_id, domaine_id, titre: titre ? 'Note · ' + titre : '' }); });
    racine.querySelectorAll('[data-nouveau-cahier]').forEach(b => b.onclick = () => { avant(); ficheCahier({ titre, projet_id, action_id }); });
  }

  /* ================= Routines ================= */
  const JOURS_SEM = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  function realisations7j(r) {
    const depuis = plusJours(aujourdhui(), -6);
    return S.actions.filter(a => a.routine_id === r.id && a.statut === 'Terminé' && a.realisee_le && cleJour(a.realisee_le) >= depuis).length;
  }
  /* Habitudes du jour (accueil) : routines actives prévues aujourd’hui, cochables en un toucher. */
  const faiteAujourdhui = r => S.actions.find(a => a.routine_id === r.id && a.statut === 'Terminé' && a.realisee_le && cleJour(a.realisee_le) === aujourdhui());
  function habitudesDuJour() {
    const jour = JOURS_SEM[(new Date(aujourdhui() + 'T12:00:00').getDay() + 6) % 7];
    // Sans jours précisés, une routine quotidienne compte chaque jour; les autres n’apparaissent que leurs jours.
    return S.routines.filter(r => r.active && (r.jours?.length ? r.jours.includes(jour) : r.frequence === 'Quotidienne'))
      .sort((a, b) => (a.horaire || '').localeCompare(b.horaire || '') || a.nom.localeCompare(b.nom));
  }
  function blocHabitudes() {
    const H = habitudesDuJour();
    if (!H.length) return '';
    const faites = H.filter(faiteAujourdhui).length;
    return `<section class="bloc habitudes"><header><h2>Habitudes du jour <span class="nb">${faites}/${H.length}</span></h2><button class="btn discret" data-aller="routines">Toutes</button></header>
      <ul class="habitudes-liste">${H.map(r => {
        const f = faiteAujourdhui(r), n = realisations7j(r);
        return `<li><button class="habitude ${f ? 'faite' : ''}" data-habitude="${r.id}" aria-pressed="${!!f}" title="${f ? 'Fait — toucher pour annuler' : 'Marquer comme fait'}">
          <span class="case-h" aria-hidden="true">${f ? '✓' : ''}</span><span class="nom-h">${esc(r.nom)}</span>${r.horaire ? `<small>${esc(r.horaire)}</small>` : ''}
          <small class="serie-h">${n}${r.cible_7j ? '/' + r.cible_7j : ''} · 7 j</small></button></li>`; }).join('')}</ul></section>`;
  }
  function brancherHabitudes(v) {
    v.querySelectorAll('[data-habitude]').forEach(b => b.onclick = async e => {
      e.stopPropagation(); b.disabled = true;
      const r = parId(S.routines, b.dataset.habitude), f = faiteAujourdhui(r);
      const { error } = f ? await sb.from('actions').delete().eq('id', f.id)
        : await sb.from('actions').insert({ titre: r.nom, type: 'Routine', statut: 'Terminé', routine_id: r.id, realisee_le: new Date().toISOString(), planifie_debut: depuisLocal(aujourdhui() + 'T00:00'), journee_entiere: true, domaine_id: r.domaine_id, hors_projet: true });
      if (error) { b.disabled = false; return toast('Échec : ' + error.message); }
      toast(f ? 'Annulé : ' + r.nom : 'Bravo : ' + r.nom); rafraichir();
    });
  }
  function vueRoutines(v) {
    const R = S.routines.slice().sort((a, b) => b.active - a.active || a.nom.localeCompare(b.nom));
    v.innerHTML = entete('Routines et équilibre', 'Tes habitudes et leur rythme sur les sept derniers jours.', '<button class="btn primaire" id="ajRout">Nouvelle routine</button>') +
      bloc('Mes pratiques', R.length, R.length ? `<ul class="lignes">${R.map(r => {
        const n = realisations7j(r); const cible = r.cible_7j; const dom = parId(S.domaines, r.domaine_id);
        const pct = cible ? Math.min(100, Math.round(100 * n / cible)) : 0;
        return `<li class="ligne ${r.active ? '' : 'ferme'}" data-routine="${r.id}" role="button" tabindex="0" style="grid-template-columns:minmax(0,1fr) auto"><div>
          <div class="titre">${esc(r.nom)}</div><div class="meta">${r.frequence ? `<span>${esc(r.frequence)}</span>` : ''}${r.jours?.length ? `<span>${esc(r.jours.map(j => j.slice(0, 3)).join(' '))}</span>` : ''}${r.horaire ? `<span>${esc(r.horaire)}</span>` : ''}${dom ? `<span>${esc(dom.nom)}</span>` : ''}</div>
          ${r.consigne ? `<div class="geste">${esc(r.consigne)}</div>` : ''}
          <div class="chiffres"><span>${n}${cible ? ' / ' + cible : ''} sur 7 jours</span></div>${cible ? `<div class="jauge" aria-hidden="true"><i style="width:${pct}%"></i></div>` : ''}</div>
          <div>${r.active ? `<button class="btn" data-faitr="${r.id}">Fait aujourd’hui</button>` : ''}</div></li>`; }).join('')}</ul>`
        : vide('Aucune routine pour l’instant. Crée une habitude (ex. « Revue hebdomadaire », « Marche 30 min ») avec une cible sur 7 jours.'));
    $('#ajRout').onclick = () => ficheRoutine({ active: true, frequence: 'Hebdomadaire', type: 'Habitude' });
    v.querySelectorAll('[data-faitr]').forEach(b => b.onclick = async e => {
      e.stopPropagation(); const r = parId(S.routines, b.dataset.faitr);
      if (b.disabled) return; b.disabled = true; // double clic : une seule réalisation (le rendu suivant recrée le bouton)
      const maintenant = new Date().toISOString();
      const { error } = await sb.from('actions').insert({ titre: r.nom, type: 'Routine', statut: 'Terminé', routine_id: r.id, realisee_le: maintenant, planifie_debut: depuisLocal(aujourdhui() + 'T00:00'), journee_entiere: true, domaine_id: r.domaine_id, hors_projet: true });
      if (error) { b.disabled = false; return toast('Échec : ' + error.message); }
      toast('Bravo : ' + r.nom); rafraichir();
    });
    brancher(v, '[data-routine]', el => ficheRoutine(parId(S.routines, el.dataset.routine)));
  }
  function ficheRoutine(r) {
    fiche({ titre: r.id ? r.nom : 'Nouvelle routine', table: 'routines', ligne: r, champs: [
      { k: 'nom', l: 'Routine', req: true, large: true, titre: true },
      { k: 'type', l: 'Type', t: 'select', o: ['Habitude', 'Entretien', 'Administration', 'Revue'] },
      { k: 'frequence', l: 'Fréquence', t: 'select', o: ['Quotidienne', 'Hebdomadaire', 'Mensuelle', 'Trimestrielle', 'Annuelle', 'Personnalisée'] },
      { k: 'jours', l: 'Jours', t: 'multi', o: JOURS_SEM }, { k: 'horaire', l: 'Horaire souhaité', ph: 'Matin, 6 h 30…' },
      { k: 'cible_7j', l: 'Cible sur 7 jours', t: 'number', step: 1 }, { k: 'domaine_id', l: 'Domaine', t: 'ref', o: () => S.domaines },
      { k: 'consigne', l: 'Consigne', t: 'textarea', rows: 2 }, { k: 'active', l: 'Active', t: 'bool' },
    ] });
  }

  /* ================= Revue hebdomadaire ================= */
  function semaineIso(cle) { const d = new Date(cle + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 3 - (d.getUTCDay() + 6) % 7); const a = new Date(Date.UTC(d.getUTCFullYear(), 0, 4, 12)); return `${d.getUTCFullYear()}-S${pad(1 + Math.round(((d - a) / 864e5 - 3 + (a.getUTCDay() + 6) % 7) / 7))}`; }
  const CHECKLIST = [
    'Vider les captures : classer, planifier, déléguer ou abandonner.',
    'Traiter les retards et les blocages; prévoir les relances.',
    'Vérifier les jalons et les rendez-vous des deux prochaines semaines.',
    'Donner une prochaine action à chaque projet actif.',
    'Choisir le résultat principal de la semaine et les projets qui peuvent attendre.',
    'Avant d’ouvrir un nouveau chantier, décider lequel ralentir ou mettre en pause.',
    'Vérifier la charge prévue et laisser une marge.',
    'Ajuster les routines qui ne correspondent plus à la réalité.',
    'Vérifier les renouvellements et fins d’essai des abonnements.',
  ];
  /* ---------- Rappel de la revue hebdo ---------- */
  // La revue est « due » du vendredi à revue_heure (19 h par défaut) jusqu’au dimanche soir, tant que
  // « Revue terminée » n’a pas été cliqué pour la semaine en cours (réglage revue_faite, suit le compte).
  // Notification : Edge Function rappels (vendredi 19 h, relances samedi et dimanche à revue_relance_heure, 10 h par défaut).
  const reglageVal = (k, def) => S.reglages.find(r => r.cle === k)?.valeur ?? def;
  const revueFaite = () => { const f = reglageVal('revue_faite', null); return f?.semaine === semaineIso(aujourdhui()) ? f : null; };
  function revueDue() {
    const j = new Date(aujourdhui() + 'T12:00:00').getDay(); // 5 = vendredi, 6 = samedi, 0 = dimanche
    const heure = +new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
    return ((j === 5 && heure >= +reglageVal('revue_heure', 19)) || j === 6 || j === 0) && !revueFaite();
  }
  function bandeauRevue() {
    if (!revueDue()) return '';
    return `<div class="alerte-revue" data-aller="revue" role="button" tabindex="0"><b>Revue hebdo à faire</b> · environ 20 minutes
      <span>Vider les captures, débloquer les projets, choisir une semaine réaliste. Toucher pour commencer.</span></div>`;
  }
  // Pop-up à l’ouverture d’ORBITE (et au retour dans l’app après au moins 2 h), tant que la revue est due.
  let popupRevueLe = 0;
  function proposerRevue() {
    if (!revueDue() || S.vue === 'revue' || document.querySelector('dialog[open]') || Date.now() - popupRevueLe < 2 * 3600e3) return;
    popupRevueLe = Date.now();
    const j = new Date(aujourdhui() + 'T12:00:00').getDay();
    dialogue(`<form><div class="tete-d"><h2>📋 Ta revue hebdo</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps" style="grid-template-columns:1fr"><p style="margin:0">${j === 5 ? 'C’est vendredi soir : le bon moment pour ta revue de la semaine.' : 'Ta revue de la semaine n’est pas encore faite.'}</p>
      <p class="aide" style="margin:0">Environ 20 minutes : vider les captures, traiter les retards, donner une suite aux projets, vérifier la charge des 14 prochains jours. Termine par « Revue terminée » pour arrêter les rappels de la semaine.</p></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Plus tard</button><button type="submit" class="btn primaire">Commencer</button></div></form>`,
      () => { S.vue = 'revue'; S.filtres = {}; history.replaceState(null, '', '#revue'); c.rendre(); window.scrollTo(0, 0); }).classList.add('petit');
  }
  async function marquerRevue(faite) {
    const valeur = faite ? { semaine: semaineIso(aujourdhui()), le: new Date().toISOString() } : null;
    const { error } = faite ? await sb.from('reglages').upsert({ cle: 'revue_faite', valeur }) : await sb.from('reglages').delete().eq('cle', 'revue_faite');
    if (error) return toast('Échec : ' + error.message);
    S.reglages = S.reglages.filter(r => r.cle !== 'revue_faite'); if (faite) S.reglages.push({ cle: 'revue_faite', valeur });
    toast(faite ? '✓ Revue terminée · plus de rappel cette semaine' : 'Revue rouverte'); c.rendre();
  }

  function vueRevue(v) {
    const sem = semaineIso(aujourdhui()); const cle = 'orbite-revue-' + sem;
    let coches = []; try { coches = JSON.parse(localStorage.getItem(cle) || '[]'); } catch { }
    const auj = aujourdhui(), dans14 = plusJours(auj, 14);
    const captures = S.actions.filter(a => a.statut === 'À traiter');
    const retards = S.actions.filter(a => enRetard(a) || (['Bloqué', 'En attente'].includes(a.statut)));
    const sansSuite = S.projets.filter(p => p.statut === 'Actif' && !p.prochaine_action);
    const charge = S.actions.filter(a => ouvert(a) && a.planifie_debut && cleJour(a.planifie_debut) >= auj && cleJour(a.planifie_debut) <= dans14);
    const minutes = charge.reduce((s, a) => s + (a.duree_min || (a.planifie_fin ? (new Date(a.planifie_fin) - new Date(a.planifie_debut)) / 6e4 : 0)), 0);
    const abos = S.abonnements.filter(a => ['Actif', 'Essai'].includes(a.statut) && [a.prochaine_facturation, a.fin_essai].some(d => d && d >= auj && d <= dans14));
    const aCompleter = S.actions.filter(a => manquants(a).length);
    const faite = revueFaite();
    const boutonFin = faite
      ? `<span class="revue-faite">✓ Faite le ${esc(new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Toronto', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(faite.le)))}</span><button class="btn discret" id="revueRouvrir">Annuler</button>`
      : '<button class="btn primaire" id="revueFin" title="Arrête les rappels de revue pour cette semaine">✓ Revue terminée</button>';
    v.innerHTML = entete('Revue hebdomadaire', `${esc(sem)} · Vider ce qui s’accumule, débloquer les projets, choisir une semaine réaliste. Environ 20 minutes.`, boutonFin) + `
      <div class="grille">
        <div class="colonne">
          ${bloc('1. Vider les captures', captures.length, liste(captures, 'Aucune capture à trier.'))}
          ${bloc('2. Traiter les retards et les blocages', retards.length, liste(retards, 'Aucun retard ni blocage.'))}
          ${bloc('3. Donner une suite aux projets', sansSuite.length, sansSuite.length ? sansSuite.map(c.carteProjet).join('') : vide('Chaque projet actif a une prochaine action.'))}
          ${bloc('4. Vérifier la charge des 14 prochains jours', charge.length, `<div class="vide" style="color:var(--craie)">${charge.length} élément(s) planifié(s), environ ${Math.round(minutes / 60)} h réservées.</div>${liste(charge.sort((a, b) => a.planifie_debut.localeCompare(b.planifie_debut)), '')}`)}
          ${abos.length ? bloc('5. Abonnements à décider', abos.length, `<ul class="lignes">${abos.map(a => `<li class="ligne" style="grid-template-columns:minmax(0,1fr) auto" data-aller="abonnements"><div><div class="titre">${tk('abonnements', a)}${esc(a.nom)}</div><div class="meta"><span>${esc(jourDate(a.fin_essai || a.prochaine_facturation))}</span>${a.decision ? `<span>${esc(a.decision)}</span>` : ''}</div></div><div class="droite">${fmtArgent(a.montant)}</div></li>`).join('')}</ul>`) : ''}
          ${aCompleter.length ? bloc('Fiches à corriger', aCompleter.length, liste(aCompleter, '')) : ''}
        </div>
        <div class="colonne">${c.blocBienEtre ? c.blocBienEtre() : ''}${bloc('Ma checklist', `${coches.length}/${CHECKLIST.length}`, `<ul class="lignes">${CHECKLIST.map((t, i) => `<li class="ligne ${coches.includes(i) ? 'ferme' : ''}" style="grid-template-columns:22px minmax(0,1fr)"><button class="coche ${coches.includes(i) ? 'fait' : ''}" data-check="${i}" aria-label="${esc(t)}"></button><div class="titre" style="font-weight:400">${esc(t)}</div></li>`).join('')}</ul>
          <div class="pied-bloc"><span class="aide">Termine par un résultat principal pour la semaine, puis note ton bilan dans le carnet.</span><button class="btn" id="bilan">Écrire le bilan</button></div>`)}</div>
      </div>`;
    v.querySelectorAll('[data-check]').forEach(b => b.onclick = e => {
      e.stopPropagation(); const i = +b.dataset.check;
      coches = coches.includes(i) ? coches.filter(x => x !== i) : [...coches, i];
      try { localStorage.setItem(cle, JSON.stringify(coches)); } catch { }
      c.rendre();
    });
    v.querySelectorAll('[data-aller]').forEach(el => el.onclick = () => { S.vue = el.dataset.aller; c.rendre(); });
    const rf = $('#revueFin'); if (rf) rf.onclick = () => marquerRevue(true);
    const ro = $('#revueRouvrir'); if (ro) ro.onclick = () => marquerRevue(false);
    $('#bilan').onclick = () => ficheNote({ type: 'Bilan', date: auj, titre: `Revue ${sem}`, contenu: 'Résultat principal de la semaine :\n\nCe qui avance :\n\nCe qui attend :\n\nÀ ralentir ou mettre en pause :\n' });
  }

  /* ================= Organigramme ================= */
  const NIVEAUX = { 1: 'Présidence / DG', 2: 'VP exécutive / principale', 3: 'Vice-présidence', 4: 'Direction principale', 5: 'Direction', 6: 'Direction adjointe', 7: 'Gestion / supervision', 8: 'Chef d’équipe', 9: 'Professionnel / spécialiste', 10: 'Technicien / soutien' };
  /* Périmètre de l’organigramme : toutes les compagnies, une compagnie ou une unité (et ses sous-unités). */
  const sousUnites = id => { const r = new Set([id]); let ajout = true; while (ajout) { ajout = false; S.unites.forEach(u => { if (u.parent_id && r.has(u.parent_id) && !r.has(u.id)) { r.add(u.id); ajout = true; } }); } return r; };
  const compagnieDe = id => { let u = parId(S.unites, id), garde = 0; while (u?.parent_id && garde++ < 20) u = parId(S.unites, u.parent_id); return u?.id || null; };
  function perimetre() {
    const id = S.filtres.orgUnite;
    const u = id && parId(S.unites, id);
    if (!u) return null;
    const unites = sousUnites(u.id), cie = compagnieDe(u.id), estCie = !u.parent_id;
    // Une personne est gardée si elle appartient à la compagnie (ou si sa compagnie n’est pas renseignée).
    const ciesDe = x => c.compagniesDe(x).map(l => compagnieDe(l.compagnie_id)); // lot 16 : plusieurs compagnies
    const garderPersonne = x => { const l = ciesDe(x); return !l.length || l.includes(cie); };
    const tousTit = pid => S.titulaires.filter(t => t.poste_id === pid).map(t => parId(S.personnes, t.personne_id)).filter(Boolean);
    const postes = new Set(S.postes.filter(p => unites.has(p.unite_id) || (estCie && tousTit(p.id).some(x => ciesDe(x).includes(cie)))).map(p => p.id));
    return { postes, unites, garderPersonne };
  }
  const titulaires = pid => { const pr = perimetre(); return S.titulaires.filter(t => t.poste_id === pid).map(t => parId(S.personnes, t.personne_id)).filter(Boolean).filter(x => !pr || pr.garderPersonne(x)); };
  const posteVisible = p => { const pr = perimetre(); return !pr || pr.postes.has(p.id); };
  // Un poste est une racine s’il n’a pas de supérieur visible dans le périmètre.
  const racinePoste = p => posteVisible(p) && (!p.superieur_id || !posteVisible(parId(S.postes, p.superieur_id) || {}));
  function optionsUnites() {
    const lignes = [];
    const ajouter = (u, n) => { lignes.push(`<option value="${u.id}" ${S.filtres.orgUnite === u.id ? 'selected' : ''}>${'\u00a0\u00a0'.repeat(n)}${n ? '└ ' : ''}${esc(u.nom)}</option>`);
      S.unites.filter(x => x.parent_id === u.id).sort((a, b) => a.nom.localeCompare(b.nom)).forEach(x => ajouter(x, n + 1)); };
    S.unites.filter(u => !u.parent_id).sort((a, b) => (a.categorie !== 'Organisation') - (b.categorie !== 'Organisation') || a.nom.localeCompare(b.nom)).forEach(u => ajouter(u, 0));
    return lignes.join('');
  }
  function noeudPoste(p, profondeur = 0) {
    const enfants = S.postes.filter(x => x.superieur_id === p.id && posteVisible(x)).sort((a, b) => (a.niveau || 99) - (b.niveau || 99) || a.titre.localeCompare(b.titre));
    const tit = titulaires(p.id); const u = parId(S.unites, p.unite_id);
    const moi = tit.some(x => x.notion_id === '3f7d3833158f817d866ad8dfd702076b');
    return `<li class="noeud ${moi ? 'moi' : ''}">
      <div class="poste" data-poste="${p.id}" role="button" tabindex="0">
        <div class="titre">${esc(p.titre)}${p.statut !== 'Pourvu' ? ' ' + pastille(p.statut, p.statut === 'Vacant' ? 'st-Bloqué' : 'st-En attente') : ''}</div>
        <div class="meta">${tit.length ? `<span>${tit.map(x => `<a href="#" data-pers="${x.id}">${esc(x.nom)}</a>`).join(', ')}</span>` : '<span>Aucun titulaire</span>'}${u ? `<span>${esc(u.nom)}</span>` : ''}</div>
      </div>
      ${enfants.length ? `<details ${profondeur < 2 || enfants.some(e => titulaires(e.id).some(x => x.notion_id === '3f7d3833158f817d866ad8dfd702076b')) ? 'open' : ''}><summary>${enfants.length} poste${enfants.length > 1 ? 's' : ''} rattaché${enfants.length > 1 ? 's' : ''}</summary><ul class="arbre">${enfants.map(e => noeudPoste(e, profondeur + 1)).join('')}</ul></details>` : ''}
    </li>`;
  }
  function noeudUnite(u) {
    const sous = S.unites.filter(x => x.parent_id === u.id).sort((a, b) => a.nom.localeCompare(b.nom));
    const postes = S.postes.filter(p => p.unite_id === u.id).sort((a, b) => (a.niveau || 99) - (b.niveau || 99));
    return `<li class="noeud"><div class="poste" data-unite="${u.id}" role="button" tabindex="0"><div class="titre">${esc(u.nom)} ${pastille(u.categorie)}</div>
      <div class="meta">${postes.map(p => `<span>${esc(p.titre)}${titulaires(p.id).length ? ' : ' + titulaires(p.id).map(x => esc(x.nom)).join(', ') : ''}</span>`).join('') || '<span>Aucun poste</span>'}</div></div>
      ${sous.length ? `<ul class="arbre">${sous.map(noeudUnite).join('')}</ul>` : ''}</li>`;
  }
  /* ---------- Organigramme en diagramme ---------- */
  // Arbre de haut en bas. Quand tous les enfants d’un nœud sont des feuilles, ils s’empilent en colonne pour rester compacts.
  const MOI_NOTION = '3f7d3833158f817d866ad8dfd702076b';
  const enfantsPoste = p => S.postes.filter(x => x.superieur_id === p.id && posteVisible(x)).sort((a, b) => (a.niveau || 99) - (b.niveau || 99) || a.titre.localeCompare(b.titre));
  const enfantsUnite = u => S.unites.filter(x => x.parent_id === u.id).sort((a, b) => a.nom.localeCompare(b.nom));
  function boitePoste(p) {
    const pr = perimetre();
    const tit = titulaires(p.id), u0 = parId(S.unites, p.unite_id), u = u0 && (!pr || pr.unites.has(u0.id)) ? u0 : null, moi = tit.some(x => x.notion_id === MOI_NOTION);
    return `<div class="oc-boite ${moi ? 'moi' : ''} ${p.statut !== 'Pourvu' ? 'vacant' : ''}" data-poste="${p.id}" role="button" tabindex="0">
      <b>${esc(p.titre)}</b>
      <span class="oc-noms">${tit.length ? tit.map(x => `<a href="#" data-pers="${x.id}">${esc(x.nom)}</a>`).join(', ') : `<i>${esc(p.statut === 'Pourvu' ? 'Aucun titulaire' : p.statut)}</i>`}</span>
      ${u ? `<small>${esc(u.nom)}</small>` : ''}</div>`;
  }
  function boiteUnite(u) {
    const postes = S.postes.filter(p => p.unite_id === u.id);
    return `<div class="oc-boite" data-unite="${u.id}" role="button" tabindex="0" title="${esc(u.mandat || '')}"><b>${u.code ? `<span class="oc-code">${esc(u.code)}</span> ` : ''}${esc(u.nom)}</b><small>${esc(u.categorie || '')}${postes.length ? ` · ${postes.length} poste${postes.length > 1 ? 's' : ''}` : ''}</small></div>`;
  }
  function noeudDiagramme(x, enfants, boite) {
    const e = enfants(x);
    const pile = e.length > 2 && e.every(y => !enfants(y).length);
    return `<li>${boite(x)}${e.length ? `<ul class="${pile ? 'oc-pile' : ''}">${e.map(y => noeudDiagramme(y, enfants, boite)).join('')}</ul>` : ''}</li>`;
  }
  function diagramme(mode, racinesP, racinesU) {
    const z = +(S.filtres.orgZoom || 1);
    const arbre = mode === 'postes' ? racinesP.map(p => noeudDiagramme(p, enfantsPoste, boitePoste)).join('') : racinesU.map(u => noeudDiagramme(u, enfantsUnite, boiteUnite)).join('');
    return `<section class="bloc oc-bloc"><header><h2>Diagramme</h2><div class="oc-zoom"><button class="btn discret" data-zoom="-1" aria-label="Réduire">−</button><span>${Math.round(z * 100)} %</span><button class="btn discret" data-zoom="1" aria-label="Agrandir">+</button><button class="btn discret" data-zoom="0">Ajuster</button></div></header>
      <div class="oc-zone"><ul class="oc" style="zoom:${z}">${arbre}</ul></div></section>`;
  }
  const vueOrgMemo = () => { try { return localStorage.getItem('orbite-org-vue') || 'liste'; } catch { return 'liste'; } };

  function vueOrganigramme(v) {
    if (S.filtres.orgUnite === undefined) { try { S.filtres.orgUnite = localStorage.getItem('orbite-org-unite') || ''; } catch { S.filtres.orgUnite = ''; } }
    if (S.filtres.orgUnite && !parId(S.unites, S.filtres.orgUnite)) S.filtres.orgUnite = '';
    const mode = S.filtres.org || 'postes';
    const affichage = S.filtres.orgVue || vueOrgMemo();
    const racines = S.postes.filter(racinePoste).sort((a, b) => (a.niveau || 99) - (b.niveau || 99) || a.titre.localeCompare(b.titre));
    const uFiltre = S.filtres.orgUnite && parId(S.unites, S.filtres.orgUnite);
    const unitesRacines = (uFiltre ? [uFiltre] : S.unites.filter(u => !u.parent_id)).sort((a, b) => (a.categorie !== 'Organisation') - (b.categorie !== 'Organisation') || a.nom.localeCompare(b.nom));
    const pr = perimetre();
    const postesVus = pr ? S.postes.filter(p => pr.postes.has(p.id)) : S.postes;
    const vacants = postesVus.filter(p => p.statut !== 'Pourvu').length;
    v.innerHTML = entete('Organigramme et structure', `${uFiltre ? esc(uFiltre.nom) + ' · ' : ''}${postesVus.length} postes, ${pr ? pr.unites.size : S.unites.length} unités${vacants ? `, ${vacants} poste(s) vacant(s) ou à renseigner` : ''}.`,
      `<button class="btn" id="ajUnite">Ajouter une unité</button><button class="btn primaire" id="ajPoste">Ajouter un poste</button>`) + `
      <div class="outils"><div class="onglets"><button aria-pressed="${mode === 'postes'}" data-org="postes">Postes et hiérarchie</button><button aria-pressed="${mode === 'unites'}" data-org="unites">Unités</button></div>
        <div class="onglets"><button aria-pressed="${affichage === 'liste'}" data-orgvue="liste">Liste</button><button aria-pressed="${affichage === 'diagramme'}" data-orgvue="diagramme">Diagramme</button></div>
        <select id="orgUnite" aria-label="Compagnie ou unité"><option value="">Toutes les compagnies</option>${optionsUnites()}</select></div>
      ${affichage === 'diagramme' ? diagramme(mode, racines, unitesRacines)
        : `<section class="bloc organigramme"><ul class="arbre racine">${mode === 'postes' ? racines.map(p => noeudPoste(p)).join('') : unitesRacines.map(noeudUnite).join('')}</ul></section>`}`;
    v.querySelectorAll('[data-org]').forEach(b => b.onclick = () => { S.filtres.org = b.dataset.org; c.rendre(); });
    v.querySelector('#orgUnite').onchange = e => { S.filtres.orgUnite = e.target.value; S.filtres.orgZoom = 0; try { localStorage.setItem('orbite-org-unite', e.target.value); } catch { } c.rendre(); };
    v.querySelectorAll('[data-orgvue]').forEach(b => b.onclick = () => { S.filtres.orgVue = b.dataset.orgvue; try { localStorage.setItem('orbite-org-vue', b.dataset.orgvue); } catch { } c.rendre(); });
    const zone = v.querySelector('.oc-zone'), oc = v.querySelector('.oc');
    if (zone && oc) {
      // « Ajuster » : la plus grande échelle qui fait tenir tout l’arbre en largeur (entre 40 % et 100 %).
      const ajuster = () => { oc.style.zoom = 1; const z = Math.max(.4, Math.min(1, (zone.clientWidth - 30) / oc.getBoundingClientRect().width)); S.filtres.orgZoom = Math.floor(z * 20) / 20; };
      if (!S.filtres.orgZoom) { ajuster(); oc.style.zoom = S.filtres.orgZoom; v.querySelector('.oc-zoom span').textContent = Math.round(S.filtres.orgZoom * 100) + ' %'; }
      v.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => {
        const d = +b.dataset.zoom;
        if (d === 0) ajuster(); else S.filtres.orgZoom = Math.max(.25, Math.min(2, Math.round(((S.filtres.orgZoom || 1) + d * .1) * 10) / 10));
        c.rendre();
      });
      // Roulette (ou pincement sur pavé tactile) : zoom centré sur le pointeur, sans redessiner.
      const etiquette = v.querySelector('.oc-zoom span');
      zone.addEventListener('wheel', e => {
        e.preventDefault();
        const z0 = S.filtres.orgZoom || 1;
        const z1 = Math.max(.25, Math.min(2, z0 * Math.exp(-e.deltaY * (e.deltaMode === 1 ? .05 : .0015))));
        if (z1 === z0) return;
        const r = zone.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        const px = (zone.scrollLeft + mx) / z0, py = (zone.scrollTop + my) / z0;
        oc.style.zoom = z1; S.filtres.orgZoom = z1;
        zone.scrollLeft = px * z1 - mx; zone.scrollTop = py * z1 - my;
        etiquette.textContent = Math.round(z1 * 100) + ' %';
      }, { passive: false });
      // Glisser pour se déplacer dans le diagramme (souris); le tactile défile nativement.
      let glisse = null;
      zone.onpointerdown = e => { if (e.pointerType !== 'mouse' || e.button !== 0) return; glisse = { x: e.clientX, y: e.clientY, l: zone.scrollLeft, t: zone.scrollTop, bouge: false }; };
      zone.onpointermove = e => { if (!glisse) return; const dx = e.clientX - glisse.x, dy = e.clientY - glisse.y;
        if (!glisse.bouge && Math.hypot(dx, dy) > 5) { glisse.bouge = true; zone.classList.add('glisse'); zone.setPointerCapture(e.pointerId); }
        if (glisse.bouge) { zone.scrollLeft = glisse.l - dx; zone.scrollTop = glisse.t - dy; } };
      zone.onpointerup = zone.onpointercancel = () => { if (glisse?.bouge) zone.addEventListener('click', ev => ev.stopPropagation(), { capture: true, once: true }); glisse = null; zone.classList.remove('glisse'); };
      // Centrer sur mon poste.
      const moi = oc.querySelector('.oc-boite.moi');
      if (moi) requestAnimationFrame(() => { const r = moi.getBoundingClientRect(), rz = zone.getBoundingClientRect(); zone.scrollLeft += r.left - rz.left - zone.clientWidth / 2 + r.width / 2; });
    }
    $('#ajPoste').onclick = () => fichePoste({ statut: 'Pourvu' });
    $('#ajUnite').onclick = () => ficheUnite({ categorie: 'Département', actif: true });
    v.querySelectorAll('[data-pers]').forEach(a => a.onclick = e => { e.preventDefault(); e.stopPropagation(); c.ouvrirPersonne(parId(S.personnes, a.dataset.pers)); });
    brancher(v, '[data-poste]', el => fichePoste(parId(S.postes, el.dataset.poste)));
    brancher(v, '[data-unite]', el => ficheUnite(parId(S.unites, el.dataset.unite)));
  }
  /* Hiérarchie : chaque compagnie a la sienne. Le supérieur d’un poste est choisi parmi les postes de la même compagnie
     (celle de l’unité du poste), sans ses subordonnés (pas de boucle). */
  const subordonnes = id => { const r = new Set(); let plus = true; while (plus) { plus = false; S.postes.forEach(x => { if (x.superieur_id && (x.superieur_id === id || r.has(x.superieur_id)) && !r.has(x.id) && x.id !== id) { r.add(x.id); plus = true; } }); } return r; };
  const cheminUnite = id => { const n = []; let u = parId(S.unites, id), g = 0; while (u && g++ < 20) { n.unshift(u.nom); u = u.parent_id && parId(S.unites, u.parent_id); } return n; };
  const titulairesNoms = pid => S.titulaires.filter(t => t.poste_id === pid).map(t => parId(S.personnes, t.personne_id)?.nom).filter(Boolean);
  function superieursPossibles(p, uniteId) {
    const cie = uniteId && compagnieDe(uniteId);
    if (!cie) return [];
    const exclus = p.id ? subordonnes(p.id) : new Set();
    return S.postes.filter(x => x.id !== p.id && !exclus.has(x.id) && x.unite_id && compagnieDe(x.unite_id) === cie)
      .sort((a, b) => (a.niveau || 99) - (b.niveau || 99) || a.titre.localeCompare(b.titre, 'fr'));
  }
  function brancherHierarchie(d, p) {
    const selU = d.querySelector('[name=unite_id]'), selS = d.querySelector('[name=superieur_id]');
    // Unités regroupées par compagnie, avec leur chemin (Compagnie › Direction › Département).
    const valU = selU.value;
    const racines = S.unites.filter(u => !u.parent_id).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    selU.innerHTML = '<option value="">— Choisis l’unité (définit la compagnie)</option>' + racines.map(r => {
      const membres = [...sousUnites(r.id)].map(id => parId(S.unites, id)).filter(Boolean)
        .map(u => [u, cheminUnite(u.id)]).sort((a, b) => a[1].join(' › ').localeCompare(b[1].join(' › '), 'fr'));
      return `<optgroup label="${esc(r.nom)}">${membres.map(([u, ch]) => `<option value="${u.id}" ${u.id === valU ? 'selected' : ''}>${esc(ch.length > 1 ? ch.slice(1).join(' › ') : u.nom + ' (compagnie)')}</option>`).join('')}</optgroup>`;
    }).join('');
    const aide = document.createElement('p'); aide.className = 'aide aide-hierarchie'; aide.style.margin = '4px 0 0';
    selS.closest('label').appendChild(aide);
    // Dernier supérieur choisi : revient s’il redevient possible (ex. retour à la compagnie d’origine).
    let voulu = selS.value;
    selS.addEventListener('change', () => { voulu = selS.value; });
    const remplir = () => {
      const avant = voulu, liste = superieursPossibles(p, selU.value);
      const cie = selU.value && parId(S.unites, compagnieDe(selU.value));
      selS.disabled = !selU.value;
      selS.innerHTML = `<option value="">${selU.value ? '— Aucun (sommet de la hiérarchie)' : '— Choisis d’abord l’unité'}</option>` + liste.map(x => {
        const noms = titulairesNoms(x.id), u = parId(S.unites, x.unite_id);
        return `<option value="${x.id}" ${x.id === avant ? 'selected' : ''}>${esc(x.titre)}${u ? ' — ' + esc(u.nom) : ''}${noms.length ? ' · ' + esc(noms.join(', ')) : x.statut === 'Vacant' ? ' · (vacant)' : ''}</option>`;
      }).join('');
      const perdu = avant && !liste.some(x => x.id === avant);
      aide.textContent = !selU.value ? 'La hiérarchie est propre à chaque compagnie : choisis l’unité du poste pour voir ses supérieurs possibles.'
        : perdu ? `Le supérieur choisi n’est pas dans ${cie?.nom || 'cette compagnie'} : à choisir de nouveau.`
        : `Postes de ${cie?.nom || 'la compagnie'} seulement${p.id ? ' (ses subordonnés sont exclus)' : ''}.`;
    };
    // Titulaires : personnes de la compagnie du poste (rattachées à la compagnie ou à l’un de ses départements)
    // et personnes sans compagnie. Une personne déjà titulaire mais d’une autre compagnie reste affichée (⚠)
    // pour ne pas être retirée sans le vouloir.
    const selT = d.querySelector('[name=_tit]');
    let titChoisis = new Set([...selT.selectedOptions].map(o => o.value));
    selT.addEventListener('change', () => { titChoisis = new Set([...selT.selectedOptions].map(o => o.value)); });
    const lbT = selT.closest('label').querySelector('span');
    // Lot 16 : une personne peut avoir plusieurs compagnies.
    const ciesDePersonne = x => c.compagniesDe(x).map(l => compagnieDe(l.compagnie_id)).filter(Boolean);
    const remplirTit = () => {
      const cieId = selU.value && compagnieDe(selU.value), cie = cieId && parId(S.unites, cieId);
      const tri = l => l.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
      const opt = (x, suffixe = '') => `<option value="${x.id}" ${titChoisis.has(x.id) ? 'selected' : ''}>${esc(x.nom)}${suffixe}</option>`;
      const pers = S.personnes.filter(x => x.nature !== 'Organisation');
      const groupe = (lib, l, suf) => l.length ? `<optgroup label="${esc(lib)}">${tri(l).map(x => opt(x, suf)).join('')}</optgroup>` : '';
      if (!cieId) { selT.innerHTML = groupe('Toutes les personnes', pers); lbT.textContent = 'Titulaires (choisis l’unité pour ne voir que sa compagnie · Ctrl ou Cmd pour plusieurs)'; return; }
      const deCie = pers.filter(x => ciesDePersonne(x).includes(cieId)), sans = pers.filter(x => !ciesDePersonne(x).length);
      const autres = pers.filter(x => ciesDePersonne(x).length && !ciesDePersonne(x).includes(cieId) && titChoisis.has(x.id));
      selT.innerHTML = groupe(cie?.nom || 'Compagnie', deCie) + groupe('Sans compagnie', sans) + groupe('Autre compagnie (déjà titulaire)', autres, ' ⚠');
      lbT.textContent = `Titulaires : ${cie?.nom || 'compagnie'} et personnes sans compagnie (Ctrl ou Cmd pour plusieurs)`;
    };
    selU.addEventListener('change', remplir);
    selU.addEventListener('change', remplirTit);
    remplir(); remplirTit();
  }
  // Unité parente : regroupée par compagnie, sans l’unité elle-même ni ses sous-unités (pas de boucle).
  function brancherUniteParente(d, u) {
    const sel = d.querySelector('[name=parent_id]'); if (!sel) return;
    const val = sel.value;
    const exclus = u.id ? sousUnites(u.id) : new Set();
    const racines = S.unites.filter(x => !x.parent_id).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    sel.innerHTML = '<option value="">— Aucune (c’est une compagnie, au sommet)</option>' + racines.filter(r => !exclus.has(r.id)).map(r => {
      const membres = [...sousUnites(r.id)].filter(id => !exclus.has(id)).map(id => parId(S.unites, id)).filter(Boolean)
        .map(x => [x, cheminUnite(x.id)]).sort((a, b) => a[1].join(' › ').localeCompare(b[1].join(' › '), 'fr'));
      return `<optgroup label="${esc(r.nom)}">${membres.map(([x, ch]) => `<option value="${x.id}" ${x.id === val ? 'selected' : ''}>${esc(ch.length > 1 ? ch.slice(1).join(' › ') : x.nom + ' (compagnie)')}</option>`).join('')}</optgroup>`;
    }).join('');
    const aide = document.createElement('p'); aide.className = 'aide'; aide.style.margin = '4px 0 0';
    aide.textContent = u.id ? 'L’unité elle-même et ses sous-unités sont exclues (pas de boucle).' : 'Choisis l’unité dont elle relève; elle fera partie de la même compagnie.';
    sel.closest('label').appendChild(aide);
  }
  function fichePoste(p) {
    // Nouveau poste depuis un organigramme filtré sur une compagnie ou une unité : l’unité est préremplie.
    if (!p.id && !p.unite_id && S.filtres.orgUnite && parId(S.unites, S.filtres.orgUnite)) p = { ...p, unite_id: S.filtres.orgUnite };
    const tit = p.id ? S.titulaires.filter(t => t.poste_id === p.id).map(t => t.personne_id) : [];
    const d = fiche({ titre: p.id ? p.titre : 'Nouveau poste', table: 'postes', ligne: { ...p, _tit: tit }, avant: val => {
      if (val.superieur_id && !superieursPossibles(p, val.unite_id).some(x => x.id === val.superieur_id)) { toast('Le supérieur doit être un poste de la même compagnie'); return false; }
    }, champs: [
      { k: 'titre', l: 'Poste', req: true, large: true, titre: true },
      { k: 'niveau', l: 'Niveau', t: 'select', num: true, o: Object.entries(NIVEAUX).map(([k, l]) => [k, `${pad(k)} — ${l}`]) },
      { k: 'statut', l: 'Statut', t: 'select', o: ['Pourvu', 'Vacant', 'À renseigner'], req: true },
      { k: 'unite_id', l: 'Unité', t: 'ref', o: () => S.unites },
      { k: 'superieur_id', l: 'Supérieur hiérarchique', t: 'ref', o: () => S.postes.filter(x => x.id !== p.id).sort((a, b) => a.titre.localeCompare(b.titre)), lib: 'titre' },
      { k: 'mission', l: 'Mission', t: 'textarea', rows: 2 },
    ], pied: `<label class="champ large"><span>Titulaires (Ctrl ou Cmd pour en choisir plusieurs)</span><select name="_tit" multiple size="6">${S.personnes.map(x => `<option value="${x.id}" ${tit.includes(x.id) ? 'selected' : ''}>${esc(x.nom)}</option>`).join('')}</select></label>`,
    apres: async (id, val, fd) => {
      const err = await synchroLiens('postes_titulaires', 'poste_id', id, 'personne_id', fd.getAll('_tit'));
      if (err) return 'titulaires non enregistrés (' + err + ')';
    } });
    brancherHierarchie(d, p);
  }
  function ficheUnite(u) {
    const d = fiche({ titre: u.id ? u.nom : 'Nouvelle unité', table: 'unites', ligne: u, champs: [
      { k: 'nom', l: 'Unité', req: true, large: true, titre: true },
      { k: 'categorie', l: 'Catégorie', t: 'select', o: ['Organisation', 'Division', 'Direction', 'Site', 'Département', 'Équipe'], req: true },
      { k: 'code', l: 'Code' }, { k: 'parent_id', l: 'Unité parente', t: 'ref', o: () => S.unites.filter(x => x.id !== u.id) },
      { k: 'mandat', l: 'Mandat', t: 'textarea', rows: 3 }, { k: 'actif', l: 'Active', t: 'bool' },
    ], avant: val => {
      if (u.id && val.parent_id && sousUnites(u.id).has(val.parent_id)) { toast('Une unité ne peut pas relever d’elle-même ni de ses sous-unités'); return false; }
    } });
    brancherUniteParente(d, u);
  }

  /* ================= Plus (menu mobile) ================= */
  // Thèmes : la préférence suit le compte (réglage « theme ») et est copiée sur l’appareil pour s’appliquer sans flash.
  const THEMES = [
    { k: 'classique', l: 'ORBITE', d: 'Anthracite et orange', c: ['#0B1F2A', '#F26B21', '#E6EDF2'] },
    { k: 'cyberpunk', l: 'Cyberpunk', d: 'Néon magenta et cyan', c: ['#07060D', '#FF2E88', '#00E5FF'] },
    { k: 'ardoise', l: 'Ardoise & laiton', d: 'Sombre — encre, ardoise et laiton', c: ['#14161a', '#b9975b', '#ece7d9'] },
    { k: 'ardoise-clair', l: 'Ardoise & laiton clair', d: 'Crème, ardoise et laiton', c: ['#fdfcf9', '#1e293b', '#b9975b'] },
    { k: 'operations', l: 'Opérations', d: 'Sombre — bleu nuit et orange', c: ['#070d1d', '#213f90', '#ff8600'] },
    { k: 'operations-clair', l: 'Opérations clair', d: 'Béton clair, bleu et orange', c: ['#f6f7f9', '#213f90', '#ff8600'] },
    { k: 'registre40', l: 'Registre 40', d: 'Sombre — carton de nuit, encre et tampons', c: ['#2a241c', '#e8dcbf', '#c3abe3'] },
    { k: 'registre40-clair', l: 'Registre 40 clair', d: 'Papier jauni, encre et tampons', c: ['#e9ddc0', '#2b231a', '#982c23'] },
  ];
  // Thème de l’appareil quand aucun choix n’a encore été fait.
  const THEME_DEFAUT = 'ardoise';
  const COULEUR_BARRE = { cyberpunk: '#07060D', ardoise: '#1d1f24', 'ardoise-clair': '#1d1f24', operations: '#1b3374', 'operations-clair': '#213f90', registre40: '#1f1a14', 'registre40-clair': '#cdb88c' };
  function appliquerTheme(k) {
    const lien = document.getElementById('themeCss');
    if (lien) lien.media = k === 'cyberpunk' ? 'all' : 'not all';
    document.documentElement.dataset.theme = k;
    const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = COULEUR_BARRE[k] || '#0B1F2A';
    try { localStorage.setItem('orbite-theme', k); } catch { }
  }
  const themeActuel = () => { try { return localStorage.getItem('orbite-theme') || THEME_DEFAUT; } catch { return THEME_DEFAUT; } };
  // Bloc « Thème » : dans Plus (mobile) et en haut de Réglages (ordinateur).
  function blocTheme() {
    const actuel = themeActuel();
    return `<section class="bloc choix-theme"><header><h2>Thème</h2></header><div class="themes" role="radiogroup" aria-label="Thème">${THEMES.map(t => `<button class="theme ${t.k === actuel ? 'choisi' : ''}" role="radio" aria-checked="${t.k === actuel}" data-theme="${t.k}"><span class="nuances">${t.c.map(x => `<i style="background:${x}"></i>`).join('')}</span><b>${t.l}</b><small>${t.d}</small></button>`).join('')}</div></section>`;
  }
  function brancherTheme(el) {
    const boutons = el.querySelectorAll('button.theme[data-theme]');
    boutons.forEach(b => b.onclick = async () => {
      const k = b.dataset.theme; appliquerTheme(k);
      boutons.forEach(x => { const oui = x === b; x.classList.toggle('choisi', oui); x.setAttribute('aria-checked', oui); });
      const { error } = await sb.from('reglages').upsert({ cle: 'theme', valeur: k });
      if (!error) { const r = S.reglages.find(x => x.cle === 'theme'); if (r) r.valeur = k; else S.reglages.push({ cle: 'theme', valeur: k }); }
    });
  }
  function vuePlus(v) {
    v.innerHTML = entete('Tous les espaces', 'Choisis un module.') + blocTheme() + `<div class="grille-modules">${c.MODULES.filter(m => !m.principal).map(m => `<button class="tuile" data-vue="${m.k}">${c.ico(m.k)}<span>${m.l}</span></button>`).join('')}</div>`;
    v.querySelectorAll('.tuile').forEach(b => b.onclick = () => { S.vue = b.dataset.vue; S.filtres = {}; c.rendre(); });
    brancherTheme(v);
  }
  // Réglages : le même bloc Thème, juste sous l’en-tête de la vue.
  function complementReglages(v) {
    const ent = v.querySelector('.entete-vue');
    if (ent) ent.insertAdjacentHTML('afterend', blocTheme()); else v.insertAdjacentHTML('afterbegin', blocTheme());
    brancherTheme(v.querySelector('.choix-theme'));
  }
  // Au chargement : le thème du compte l’emporte (choix fait sur un autre appareil).
  function synchroTheme() { const k = S.reglages.find(x => x.cle === 'theme')?.valeur; if (k && k !== themeActuel()) appliquerTheme(k); }

  /* ================= Encarts de l'accueil ================= */
  // Deux encadrés séparés pour pouvoir les placer indépendamment sur l'accueil (réorganisation).
  function encartsAccueil() { return encartTransports() + encartSurveiller(); }
  function encartTransports() {
    const traj = trajetsDuJour();
    return bloc('Transports du jour', traj.length, traj.length ? `<ul class="lignes">${traj.map(t => {
        // Fait (statut) ou heure passée : crochet et ligne atténuée.
        const fait = t.statut === 'Fait' || new Date(t.date_heure) < new Date();
        return `<li class="ligne trajet-jour${fait ? ' trajet-fait' : ''}" style="grid-template-columns:52px minmax(0,1fr) auto" data-aller="transports" ${fait ? 'title="Fait"' : ''}><div class="heure">${fait ? '<span class="crochet-fait" aria-label="Fait">✓</span>' : ''}${esc(fmtHeure.format(new Date(t.date_heure)))}</div><div><div class="titre">${tk('trajets', t)}${esc(t.titre.split(' • ').pop())}</div><div class="meta"><span>${esc(t.enfants || '')}</span></div></div><div>${t.responsable ? pastille(t.responsable, 'st-Terminé') : pastille('À attribuer', 'st-Bloqué')}</div></li>`; }).join('')}</ul>` : vide('Aucun transport aujourd’hui.'), '<button class="btn discret" data-aller="transports">Semaine</button>');
  }
  function encartSurveiller() {
    const entretiens = S.entretiens.filter(e => e.actif).map(e => [e, statutEntretien(e)]).filter(([, s]) => ['retard', 'mois'].includes(s.cle));
    const achats = S.achats.filter(a => ['À compléter', 'À acheter'].includes(a.statut));
    const dans7 = plusJours(aujourdhui(), 7);
    const abos = S.abonnements.filter(a => ['Actif', 'Essai'].includes(a.statut) && [a.prochaine_facturation, a.fin_essai].some(d => d && d >= aujourdhui() && d <= dans7));
    const lecture = S.livres.find(l => l.statut === 'En lecture');
    const lignes = [];
    if (entretiens.length) lignes.push(['vehicules', `${entretiens.length} entretien${entretiens.length > 1 ? 's' : ''} à faire`, entretiens.map(([e]) => e.entretien + ' · ' + (parId(S.vehicules, e.vehicule_id)?.modele || '')).slice(0, 2).join(', ')]);
    if (achats.length) lignes.push(['achats', `${achats.length} article${achats.length > 1 ? 's' : ''} à acheter`, achats.slice(0, 3).map(a => a.item).join(', ')]);
    if (abos.length) lignes.push(['abonnements', `${abos.length} facturation${abos.length > 1 ? 's' : ''} cette semaine`, abos.map(a => `${a.nom} ${fmtArgent(a.montant)}`).join(', ')]);
    if (lecture) lignes.push(['bibliotheque', 'En lecture : ' + lecture.titre, lecture.longueur ? `${lecture.position || 0} / ${lecture.longueur}` : '']);
    return lignes.length ? bloc('À surveiller', null, `<ul class="lignes">${lignes.map(([k, t, d]) => `<li class="ligne" style="grid-template-columns:22px minmax(0,1fr)" data-aller="${k}"><span class="ico-mini">${c.ico(k)}</span><div><div class="titre">${esc(t)}</div>${d ? `<div class="meta"><span>${esc(d)}</span></div>` : ''}</div></li>`).join('')}</ul>`) : '';
  }

  /* ================= Projet : budget ================= */
  const TAXES_QC = 14.975;
  const htLigne = l => (+l.quantite || 0) * (+l.prix_unitaire_ht || 0) + (+l.heures || 0) * (+l.tarif_horaire_ht || 0) + (+l.autres_frais_ht || 0);
  const ttcLigne = l => htLigne(l) * (1 + (l.taxes_pct ?? TAXES_QC) / 100);
  const STATUTS_BUDGET = ['À chiffrer', 'Estimation', 'Soumission', 'Engagé', 'Payé', 'Exclu'];
  function blocBudget(p) {
    const lignes = S.budget.filter(l => l.projet_id === p.id);
    if (!lignes.length && !p.budget_prevu) return bloc('Budget', null, vide('Aucun poste de dépense.'), `<button class="btn discret" data-ajbudget="${p.id}">Ajouter un poste</button>`);
    const actives = lignes.filter(l => l.statut !== 'Exclu');
    const somme = f => actives.reduce((t, l) => t + (f(l) || 0), 0);
    const ht = somme(htLigne), ttc = somme(ttcLigne), engage = somme(l => +l.engage_ttc), paye = somme(l => +l.paye_ttc);
    const reserve = ttc * (+p.reserve_pct || 0) / 100;
    const aChiffrer = actives.filter(l => l.statut === 'À chiffrer' || !htLigne(l)).length;
    const valides = actives.filter(l => l.chiffrage_valide).length;
    const lots = [...new Set(lignes.map(l => l.lot || 'Sans lot'))].sort();
    const ouverts = S.filtres.lotsOuverts || (S.filtres.lotsOuverts = new Set());
    const tuile = (lib, val, sous = '') => `<div class="tuile-budget"><span>${lib}</span><strong>${val}</strong>${sous ? `<small>${sous}</small>` : ''}</div>`;
    const ecart = p.budget_prevu ? (+p.budget_prevu) - (ttc + reserve) : null;
    const corps = `
      <div class="tuiles-budget">
        ${tuile('Estimé HT', fmtArgent(ht))}
        ${tuile('Estimé TTC', fmtArgent(ttc + reserve), p.reserve_pct ? `dont réserve ${p.reserve_pct} % : ${fmtArgent(reserve)}` : 'réserve 0 %')}
        ${tuile('Engagé / payé', `${fmtArgent(engage)} / ${fmtArgent(paye)}`)}
        ${tuile('Chiffrage', `${actives.length - aChiffrer} / ${actives.length}`, `${aChiffrer} à chiffrer · ${valides} validés`)}
        ${p.budget_prevu ? tuile('Budget prévu', fmtArgent(p.budget_prevu), `<span class="${ecart < 0 ? 'neg' : ''}">écart ${fmtArgent(ecart)}</span>`) : ''}
      </div>
      ${lots.map(lot => {
        const ls = lignes.filter(l => (l.lot || 'Sans lot') === lot).sort((a, b) => (a.statut === 'À chiffrer') - (b.statut === 'À chiffrer') || a.poste.localeCompare(b.poste));
        const tLot = ls.filter(l => l.statut !== 'Exclu').reduce((t, l) => t + ttcLigne(l), 0);
        const nbAC = ls.filter(l => l.statut === 'À chiffrer').length;
        return `<details class="lot-budget" data-lot="${esc(lot)}" ${ouverts.has(lot) ? 'open' : ''}><summary><span class="titre">${esc(lot)}</span><span class="meta">${ls.length} poste${ls.length > 1 ? 's' : ''}${nbAC ? ` · ${nbAC} à chiffrer` : ''}</span><span class="montant">${fmtArgent(tLot)}</span></summary>
          <ul class="lignes">${ls.map(l => `<li class="ligne ligne-budget ${l.statut === 'Exclu' ? 'exclu' : ''}" data-budget="${l.id}" role="button" tabindex="0"><div><div class="titre">${esc(l.poste)}</div><div class="meta">${pastille(l.statut, l.statut === 'À chiffrer' ? 'st-Bloqué' : ['Engagé', 'Payé'].includes(l.statut) ? 'st-Terminé' : '')}${l.quantite != null ? `<span>${+l.quantite} ${esc(l.unite || '')} × ${fmtArgent(l.prix_unitaire_ht)}</span>` : ''}${l.fournisseur ? `<span>${esc(l.fournisseur)}</span>` : ''}${l.chiffrage_valide ? '<span>✓ validé</span>' : ''}${(() => { const ach = S.achats.filter(x => x.budget_ligne_id === l.id && x.statut !== 'Annulé'); return ach.length ? `<span>${ach.length} achat${ach.length > 1 ? 's' : ''}${ach.some(x => x.facture_chemin) ? ' · facture' : ''}</span>` : ''; })()}</div></div><div class="droite">${htLigne(l) ? fmtArgent(ttcLigne(l)) : '—'}</div></li>`).join('')}</ul></details>`;
      }).join('')}
      <p class="note-budget">TTC calculé avec ${TAXES_QC} % (TPS + TVQ) quand une ligne n’a pas de taux.</p>`;
    return bloc('Budget', lignes.length, corps, `<div class="boutons"><button class="btn discret" data-reserve="${p.id}">Réserve</button><button class="btn discret" data-ajbudget="${p.id}">Ajouter</button></div>`, 'bloc-budget');
  }
  function ficheBudget(l) {
    fiche({ titre: l.id ? l.poste : 'Nouveau poste de dépense', table: 'budget_lignes', ligne: l, champs: [
      { k: 'poste', l: 'Poste de dépense', req: true, large: true, titre: true },
      { k: 'lot', l: 'Lot', ph: 'ex. 04 · Plomberie' },

      { k: 'statut', l: 'Statut', t: 'select', o: STATUTS_BUDGET, req: true },
      { section: 'Matériel' }, { k: 'quantite', l: 'Quantité', t: 'number' }, { k: 'unite', l: 'Unité' }, { k: 'prix_unitaire_ht', l: 'Prix unitaire HT', t: 'number' },
      { section: 'Main-d’œuvre et frais' }, { k: 'heures', l: 'Heures', t: 'number' }, { k: 'tarif_horaire_ht', l: 'Tarif horaire HT', t: 'number' }, { k: 'autres_frais_ht', l: 'Autres frais HT', t: 'number' },
      { k: 'taxes_pct', l: `Taxes % (vide = ${TAXES_QC})`, t: 'number' },
      { section: 'Suivi' }, { k: 'engage_ttc', l: 'Engagé TTC', t: 'number' }, { k: 'paye_ttc', l: 'Payé TTC', t: 'number' },
      { k: 'fournisseur', l: 'Fournisseur' }, { k: 'date_paiement', l: 'Paiement prévu', t: 'date' }, { k: 'chiffrage_valide', l: 'Chiffrage validé', t: 'bool' },
      { k: 'notes', l: 'Notes / hypothèses', t: 'textarea', rows: 3 },
    ], avant: val => { val.projet_id = l.projet_id; } });
  }

  /* ================= Projet : compléments ================= */
  function complementsProjet(p) {
    const parts = S.participations.filter(x => x.projet_id === p.id);
    const achats = S.achats.filter(a => a.projet_id === p.id);
    return `
      ${blocBudget(p)}
      ${bloc('Parties prenantes', parts.length, parts.length ? `<ul class="lignes">${parts.map(x => { const pe = parId(S.personnes, x.personne_id); return `<li class="ligne" style="grid-template-columns:minmax(0,1fr)"><div><div class="titre">${esc(pe?.nom)}</div><div class="meta">${(x.roles || []).map(r => pastille(r)).join('')}${x.mandat ? `<span>${esc(x.mandat)}</span>` : ''}</div></div></li>`; }).join('')}</ul>` : vide('Aucune partie prenante.'), `<button class="btn discret" data-ajpart="${p.id}">Ajouter</button>`)}
      ${achats.length ? bloc('Achats', achats.length, `<ul class="lignes">${achats.map(ligneAchat).join('')}</ul>`) : ''}
      ${blocNotesLiees({ projet_id: p.id })}`;
  }
  function brancherProjet(v, p) {
    brancher(v, '[data-budget]', el => ficheBudget(parId(S.budget, el.dataset.budget)));
    v.querySelectorAll('[data-ajbudget]').forEach(b => b.onclick = () => { const ouv = v.querySelector('details.lot-budget[open]'); ficheBudget({ projet_id: p.id, statut: 'À chiffrer', lot: ouv?.dataset.lot || null }); });
    v.querySelectorAll('details.lot-budget').forEach(d => d.ontoggle = () => { const o = S.filtres.lotsOuverts || (S.filtres.lotsOuverts = new Set()); d.open ? o.add(d.dataset.lot) : o.delete(d.dataset.lot); });
    v.querySelectorAll('[data-reserve]').forEach(b => b.onclick = () => fiche({ titre: 'Réserve pour imprévus', table: 'projets', supprimable: false, ligne: { id: p.id, reserve_pct: p.reserve_pct }, champs: [{ k: 'reserve_pct', l: 'Réserve (% du TTC)', t: 'number', req: true }] }));
    brancherNotesLiees(v, { projet_id: p.id, titre: p.titre, domaine_id: p.domaine_id });
    brancher(v, '[data-achat]', el => ficheAchat(parId(S.achats, el.dataset.achat)));
    v.querySelectorAll('[data-ajpart]').forEach(b => b.onclick = () => fiche({ titre: 'Partie prenante', table: 'participations', ligne: { projet_id: p.id, statut: 'Actif', roles: [] }, champs: [
      { k: 'projet_id', l: 'Projet', t: 'ref', o: () => S.projets, lib: 'titre', req: true },
      { k: 'personne_id', l: 'Personne', t: 'ref', o: () => S.personnes, req: true },
      { k: 'roles', l: 'Rôles', t: 'multi', o: ['Sponsor', 'Lead / chargé de projet', 'Responsable de volet', 'Équipe de réalisation', 'Client / bénéficiaire', 'Fournisseur / expert', 'Approbateur'] },
      { k: 'mandat', l: 'Mandat', t: 'textarea', rows: 2 },
    ] }));
  }

  return {
    synchroTheme, complementReglages,
    vues: { vehicules: vueVehicules, achats: vueAchats, abonnements: vueAbonnements, transports: vueTransports, bibliotheque: vueBibliotheque, carnet: vueCarnet, routines: vueRoutines, revue: vueRevue, organigramme: vueOrganigramme, plus: vuePlus },
    revueDue, bandeauRevue, proposerRevue, semaineIso, ficheUnite,
    encartsAccueil, encartTransports, encartSurveiller, blocHabitudes, brancherHabitudes, complementsProjet, brancherProjet, ficheAchat, ficheNote, ficheCahier,
    // Lots 29-35 : onglet Budget de la page projet et axe Budget de la santé.
    blocBudget, blocAchatsProjet: p => { const achats = S.achats.filter(a => a.projet_id === p.id); return achats.length ? bloc('Achats', achats.length, `<ul class="lignes">${achats.map(ligneAchat).join('')}</ul>`) : ''; },
    coutPrevu: p => { const lignes = S.budget.filter(l => l.projet_id === p.id && l.statut !== 'Exclu'); const ttc = lignes.reduce((t, l) => t + (ttcLigne(l) || 0), 0); return ttc + ttc * (+p.reserve_pct || 0) / 100; },
    // Lot 26 : ouvre la fiche source d’un objet miroir du registre.
    ouvrirSource: (table, id) => { const f = { vehicules: [ficheVehicule, S.vehicules], livres: [ficheLivre, S.livres], achats: [ficheAchat, S.achats] }[table]; const r = f && parId(f[1], id); if (r) f[0](r); else toast('Fiche source introuvable (supprimée?).'); }, blocNotesLiees, brancherNotesLiees,
  };
}
