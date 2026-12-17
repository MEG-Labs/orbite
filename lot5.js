import { tk, numero, avecNumero, lireNumero, correspondNumero } from './tickets.js'; // lot 22 : numéros de tickets
// ORBITE : conflits de transport, charge du jour, comptes rendus, règles de classement,
// ligne de temps des projets, pneus d'hiver selon la météo, recherche globale.
export function installerLot5(c) {
  const { sb, S, $, esc, toast, parId, aujourdhui, plusJours, jourDate, jourLong, cleJour, fmtHeure, dialogue, rafraichir, ouvert } = c;
  const bloc = (titre, nb, corps, actions = '', cls = '') =>
    `<section class="bloc ${cls}"><header><h2>${titre}${nb != null ? ` <span class="nb">${nb}</span>` : ''}</h2>${actions}</header>${corps}</section>`;
  const vide = m => `<div class="vide">${m}</div>`;
  const reglage = cle => S.reglages.find(r => r.cle === cle)?.valeur;
  const hm = d => fmtHeure.format(new Date(d));
  const minutesLocales = d => { const [h, m] = hm(d).replace(/\s/g, '').split('h').map(Number); return h * 60 + (m || 0); };
  const duree = min => min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ' ' + String(min % 60).padStart(2, '0') : ''}` : `${min} min`;

  /* ================= 1. Conflits trajets / événements ================= */
  const moi = () => reglage('moi_transport') || 'Papa';
  const evtsHoraires = () => S.actions.filter(a => a.type === 'Événement' && !a.journee_entiere && a.planifie_debut && !['Annulé', 'Abandonné'].includes(a.statut));
  // Présence requise par défaut (colonne absente ou vide = requise, comme avant la migration 20261204).
  const presenceRequise = e => e.presence_requise !== false;
  // Un trajet occupe de 30 min avant à 30 min après son heure.
  function chevauche(dh, e) {
    const t = new Date(dh).getTime(), d = new Date(e.planifie_debut).getTime();
    const f = Math.max(new Date(e.planifie_fin || e.planifie_debut).getTime(), d + 30 * 6e4);
    return t - 30 * 6e4 < f && t + 30 * 6e4 > d;
  }
  // Un événement de l’agenda qui EST le trajet (ex. « Pick-up Édouard » à 14 h pour le trajet de 14 h 09) n’est pas un conflit :
  // il chevauche le trajet et son titre nomme un des enfants ou un geste de transport.
  const sansAccent = s => (s || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const MOTS_VIDES = ['les', 'des', 'deux', 'trois', 'quatre', 'cinq', 'et', 'avec'];
  const GESTE_TRANSPORT = /pick ?-?up|recuper|depos|drop|cherch|reconduir|transport|covoit|lift/;
  function correspond(t, e) {
    if (!t?.date_heure || !chevauche(t.date_heure, e)) return false;
    const titre = sansAccent(e.titre);
    const noms = sansAccent(t.enfants).split(/[^a-z]+/).filter(m => m.length >= 3 && !MOTS_VIDES.includes(m));
    return noms.some(n => titre.includes(n)) || GESTE_TRANSPORT.test(titre);
  }
  function agendaDe(t) {
    if (!t?.date_heure || t.statut === 'Annulé') return null;
    return evtsHoraires().find(e => correspond(t, e)) || null;
  }
  // Lot 25 : un trajet est aussi en conflit quand son responsable (moi ou une autre personne reliée à sa fiche) est, selon
  // son horaire, dans un lieu qui bloque les trajets (ex. Au bureau). Le conflit avec l’agenda passe en premier (le mien).
  // Le conflit d’horaire est un pseudo-événement { horaire: true, titre, personne_id, bloc, planifie_debut }.
  const horaires = () => c.horaires?.();
  function conflitDe(t) {
    if (!t?.date_heure || ['Annulé', 'Fait'].includes(t.statut)) return null;
    const agenda = !t.responsable || t.responsable === moi()
      ? evtsHoraires().find(e => presenceRequise(e) && chevauche(t.date_heure, e) && !correspond(t, e)) || null // présence facultative : pas un conflit
      : null;
    return agenda || horaires()?.conflitTrajet(t) || null;
  }
  function conflits() {
    const auj = aujourdhui(), fin = plusJours(auj, 7), maintenant = Date.now();
    return S.trajets.filter(t => t.date_heure && new Date(t.date_heure).getTime() > maintenant && cleJour(t.date_heure) <= fin)
      .map(t => [t, conflitDe(t)]).filter(([t, e]) => e && (t.responsable === moi() || e.horaire)).sort((a, b) => a[0].date_heure.localeCompare(b[0].date_heure));
  }
  function blocConflits() {
    const liste = conflits();
    if (!liste.length) return '';
    const tous = [...new Set(['Maman', 'Papa', 'Mamie', ...S.trajets.map(t => t.responsable).filter(Boolean)])];
    return bloc('Conflits famille et travail', liste.length, `<ul class="lignes">${liste.map(([t, e]) => {
      const j = cleJour(t.date_heure), autres = tous.filter(r => r !== (t.responsable || moi()));
      return `<li class="ligne ligne-conflit" style="grid-template-columns:minmax(0,1fr) auto"><div>
        <div class="titre">${esc(t.titre.split(' • ').pop())}${t.responsable && t.responsable !== moi() ? ` <span class="aide">· ${esc(t.responsable)}</span>` : ''}</div>
        <div class="meta"><span>${esc(j === aujourdhui() ? 'Aujourd’hui' : j === plusJours(aujourdhui(), 1) ? 'Demain' : jourLong(j))} ${esc(hm(t.date_heure))}</span>
          <span class="retard">${e.horaire ? esc(e.titre) : `pendant « ${esc(e.titre)} » ${esc(hm(e.planifie_debut))}${e.planifie_fin ? '–' + esc(hm(e.planifie_fin)) : ''}`}</span></div></div>
        <div class="boutons-conflit">${e.horaire && e.bloc?.travail ? `<button class="btn discret" data-partir="${t.id}" title="Crée une exception « Horaire modifié » ce jour-là">Partir plus tôt</button>` : ''}
        <select data-deleguer="${t.id}" aria-label="Déléguer le trajet"><option value="">Déléguer à…</option>${autres.map(r => `<option>${esc(r)}</option>`).join('')}</select></div></li>`;
    }).join('')}</ul>`, '<button class="btn discret" data-aller="transports">Transports</button>', 'signal');
  }
  function brancherConflits(v) {
    v.querySelectorAll('[data-partir]').forEach(b => b.onclick = () => {
      const t = parId(S.trajets, b.dataset.partir), e = t && conflitDe(t);
      if (e?.horaire) horaires().partirPlusTot(t, e.personne_id);
    });
    v.querySelectorAll('[data-deleguer]').forEach(s => s.onchange = async () => {
      if (!s.value) return;
      const { error } = await sb.from('trajets').update({ responsable: s.value, statut: 'À confirmer' }).eq('id', s.dataset.deleguer);
      if (error) return toast('Échec : ' + error.message);
      toast(`Trajet délégué à ${s.value} (à confirmer)`); rafraichir();
    });
  }

  /* ================= 3. Charge de la journée ================= */
  // Journée de travail : 8 h–17 h, ou mon horaire du jour (lot 25 : lignes « compte pour ma journée de travail » de ma fiche).
  // Un jour sans travail à mon horaire (congé, férié, vacances…) s’affiche comme une fin de semaine.
  const DEFAUT_DE = 8 * 60, DEFAUT_A = 17 * 60;
  function bornes() {
    const tr = horaires()?.travailDu?.(aujourdhui());
    if (tr && !tr.libre) return { de: tr.debut, a: tr.fin, horaire: tr, libre: null };
    return { de: DEFAUT_DE, a: DEFAUT_A, horaire: null, libre: tr?.libre ? tr.raison : null };
  }
  let JOUR_DE = DEFAUT_DE, JOUR_A = DEFAUT_A; // fixées à chaque calcul de la charge
  // Plage [début, fin] en minutes du jour, bornée à la journée de travail ; un élément sans fin occupe 30 min.
  function plage(a, auj) {
    return [Math.max(JOUR_DE, minutesLocales(a.planifie_debut)), Math.min(JOUR_A, a.planifie_fin && cleJour(a.planifie_fin) === auj ? minutesLocales(a.planifie_fin) : minutesLocales(a.planifie_debut) + (a.duree_min || 30))];
  }
  function fusionner(liste) {
    const occ = [];
    for (const [d, f] of [...liste].sort((a, b) => a[0] - b[0])) { const der = occ[occ.length - 1]; if (der && d <= der[1]) der[1] = Math.max(der[1], f); else occ.push([d, f]); }
    return occ;
  }
  function chargeDuJour() {
    const auj = aujourdhui(), bj = bornes();
    JOUR_DE = bj.de; JOUR_A = bj.a;
    // Événements où ma présence n’est pas requise (colonne presence_requise = false) : montrés en hachuré, jamais comptés
    // comme occupés (temps en rendez-vous, plages libres, « Placer mes actions »).
    const duJour = evtsHoraires().filter(e => cleJour(e.planifie_debut) === auj)
      .map(e => [...plage({ ...e, duree_min: null }, auj), e]).filter(([d, f]) => f > d);
    const evts = duJour.filter(([, , e]) => presenceRequise(e)), facultatifs = duJour.filter(([, , e]) => !presenceRequise(e));
    // Blocs de travail : tâches placées à une heure précise aujourd’hui (plans « quand »).
    const blocs = S.actions.filter(a => a.type !== 'Événement' && !a.journee_entiere && a.planifie_debut && !['Annulé', 'Abandonné'].includes(a.statut) && cleJour(a.planifie_debut) === auj)
      .map(a => [...plage(a, auj), a]).filter(([d, f]) => f > d);
    const occ = fusionner(evts.map(([d, f]) => [d, f]));
    const pris = occ.reduce((s, [d, f]) => s + f - d, 0);
    const tout = fusionner([...evts, ...blocs].map(([d, f]) => [d, f]));
    const maintenant = minutesLocales(new Date());
    const libres = []; let cur = Math.max(JOUR_DE, maintenant);
    for (const [d, f] of tout) { if (d - cur >= 30) libres.push([cur, d]); cur = Math.max(cur, f); }
    if (JOUR_A - cur >= 30) libres.push([cur, JOUR_A]);
    return { evts, facultatifs, blocs, occ, tout, pris, libres, maintenant, JOUR_DE, JOUR_A, horaire: bj.horaire, libre: bj.libre };
  }
  const hhmm = m => `${Math.floor(m / 60)} h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''}`;
  function blocCharge() {
    const { occ, evts, facultatifs, blocs, pris, libres, maintenant, horaire, libre } = chargeDuJour();
    // La barre couvre des heures entières (graduations); la journée de travail réelle sert aux plages libres.
    const BARRE_DE = Math.floor(JOUR_DE / 60) * 60, BARRE_A = Math.ceil(JOUR_A / 60) * 60;
    const pct = m => ((m - BARRE_DE) / (BARRE_A - BARRE_DE) * 100).toFixed(2);
    const fini = maintenant >= JOUR_A;
    const jourSem = new Date(aujourdhui() + 'T12:00:00').getDay();
    // Avec un horaire : fin de semaine = aucun travail à mon horaire ce jour-là (un samedi travaillé compte comme un jour de travail).
    const finDeSemaine = horaire ? false : libre ? true : jourSem === 0 || jourSem === 6;
    const plageTxt = `${hhmm(JOUR_DE)}–${hhmm(JOUR_A)}`;
    const texteLibre = finDeSemaine ? (libre ? libre.charAt(0).toUpperCase() + libre.slice(1) : 'Fin de semaine') : fini ? 'Journée de travail terminée' : libres.length ? 'Libre : ' + libres.slice(0, 4).map(([d, f]) => `${hhmm(d)}–${hhmm(f)}`).join(' · ') : `Aucune plage libre de 30 min d’ici ${hhmm(JOUR_A)}`;
    return `<div class="charge${finDeSemaine ? ' charge-fds' : ''}" title="${finDeSemaine ? esc(libre || 'Fin de semaine') : horaire ? `Ton horaire : ${esc(horaire.lieu)} ${plageTxt}` : 'Plage de travail 8 h – 17 h'}">
      <div class="charge-texte"><b>${pris ? duree(pris) : '0 h'}</b> ${finDeSemaine ? `d’événements (${plageTxt})` : `en rendez-vous (${plageTxt})`}${horaire ? ` · <span class="leg-h">${esc(horaire.lieu)}${horaire.exception ? ' (exception)' : ''}</span>` : ''} · <span>${esc(texteLibre)}</span>${blocs.length ? ` · <span class="leg-t">${blocs.length} tâche${blocs.length > 1 ? 's' : ''} placée${blocs.length > 1 ? 's' : ''}</span>` : ''}${facultatifs.length ? ` · <span class="leg-f">${facultatifs.length} facultatif${facultatifs.length > 1 ? 's' : ''}</span>` : ''}</div>
      <div class="charge-barre" aria-hidden="true">${Array.from({ length: (BARRE_A - BARRE_DE) / 60 - 1 }, (_, k) => `<u style="left:${pct(BARRE_DE + (k + 1) * 60)}%"></u>`).join('')}${JOUR_DE > BARRE_DE ? `<s style="left:0;width:${pct(JOUR_DE)}%"></s>` : ''}${JOUR_A < BARRE_A ? `<s style="left:${pct(JOUR_A)}%;width:${(100 - pct(JOUR_A)).toFixed(2)}%"></s>` : ''}${facultatifs.map(([d, f, e]) => `<i class="f" style="left:${pct(d)}%;width:${(pct(f) - pct(d)).toFixed(2)}%" title="Présence facultative · ${hhmm(d)}–${hhmm(f)} · ${esc(avecNumero('actions', e, e.titre))}"></i>`).join('')}${blocs.map(([d, f, a]) => `<i class="t${a.statut === 'Terminé' ? ' fait' : ''}" style="left:${pct(d)}%;width:${(pct(f) - pct(d)).toFixed(2)}%" title="Tâche placée · ${hhmm(d)}–${hhmm(f)} · ${esc(a.titre)}"></i>`).join('')}${occ.map(([d, f]) => `<i style="left:${pct(d)}%;width:${(pct(f) - pct(d)).toFixed(2)}%" title="${hhmm(d)}–${hhmm(f)} · ${esc(evts.filter(([a, b]) => a < f && b > d).map(([, , e]) => e.titre).join(', '))}"></i>`).join('')}
        ${maintenant > BARRE_DE && maintenant < BARRE_A ? `<b style="left:${pct(maintenant)}%"></b>` : ''}</div>
      <div class="charge-graduations" aria-hidden="true">${Array.from({ length: (BARRE_A - BARRE_DE) / 60 + 1 }, (_, k) => `<span style="left:${pct(BARRE_DE + k * 60)}%">${BARRE_DE / 60 + k} h</span>`).join('')}</div></div>`;
  }

  /* ================= 4. Note de rencontre depuis un événement : préparation, puis compte rendu ================= */
  // Une seule note par événement : « Préparation » en haut (objectif, ordre du jour, documents, contexte tiré d’ORBITE),
  // « Compte rendu » en bas (participants, décisions, actions « - [ ] »). Créée par le bouton de la fiche de l’événement.
  // Patron modifiable dans Réglages (réglage `patron_rencontre`). Variables : {titre} {date} {heure} {lieu} {projet} {contexte}.
  const PATRON_RENCONTRE = `## Préparation
Objectif :
Résultat attendu (décision, livrable) :

Ordre du jour / questions :
- 

Documents / à apporter :
- 

{contexte}

## Compte rendu
Participants :

Points discutés :
- 

Décisions :
- 

Actions (une par ligne, « - [ ] » devient une tâche; finir par « @Nom » = je délègue, « → Nom » = je promets) :
- [ ] `;
  const patronRencontre = () => { const p = reglage('patron_rencontre'); return typeof p === 'string' && p.trim() ? p : PATRON_RENCONTRE; };
  function noteDe(a) { return S.notes.find(n => n.action_id === a.id); }
  const finEvt = a => new Date(a.planifie_fin || a.planifie_debut || Date.now()).getTime();
  // Libellé du bouton de la fiche : Préparer avant la fin de la rencontre, Compte rendu après.
  const libRencontre = a => { const n = noteDe(a), apres = a.planifie_debut && finEvt(a) < Date.now(); return n ? (apres ? 'Ouvrir le compte rendu' : 'Ouvrir la préparation') : (apres ? 'Compte rendu' : 'Préparer'); };
  // Contexte tiré d’ORBITE au moment de la préparation (texte figé dans la note : il ne se met pas à jour tout seul).
  function contexteRencontre(a) {
    const lignes = [], ech = x => x.echeance ? `, échéance ${jourDate(x.echeance)}` : '';
    const p = parId(S.projets, a.projet_id);
    if (p) {
      lignes.push(`Projet : ${p.titre}${p.statut ? ` (${p.statut})` : ''}`);
      const ouv = S.actions.filter(x => x.projet_id === p.id && x.id !== a.id && ouvert(x) && x.type !== 'Événement')
        .sort((x, y) => (x.echeance || '9').localeCompare(y.echeance || '9')).slice(0, 8);
      if (ouv.length) { lignes.push('Tâches ouvertes du projet :'); ouv.forEach(x => lignes.push(`- ${x.titre} (${x.statut}${ech(x)})`)); }
    }
    // Participants reconnus : nom complet d’une fiche de Parties prenantes dans le titre, le lieu ou les notes de l’événement.
    const texte = ' ' + sansAccent([a.titre, a.lieu, a.notes].join(' ')).replace(/[^a-z0-9]+/g, ' ') + ' ';
    const gens = S.personnes.filter(x => x.nature !== 'Organisation' && x.nom && x.nom.trim().includes(' ')
      && texte.includes(' ' + sansAccent(x.nom).replace(/[^a-z0-9]+/g, ' ').trim() + ' '));
    gens.forEach(x => {
      const promis = S.actions.filter(t => ouvert(t) && t.promis_a_id === x.id);
      const deleg = S.actions.filter(t => ouvert(t) && (t.delegue_a_id === x.id || t.en_attente_de_id === x.id));
      if (!promis.length && !deleg.length) return;
      lignes.push(`Avec ${x.nom} :`);
      promis.forEach(t => lignes.push(`- Je lui dois : ${t.titre}${ech(t)}`));
      deleg.forEach(t => lignes.push(`- Il ou elle me doit : ${t.titre}${ech(t)}`));
    });
    // Dernière rencontre du même nom (événement récurrent ou importé) qui a une note : ses suivis encore ouverts.
    const meme = sansAccent(a.titre).trim();
    const prec = S.actions.filter(x => x.type === 'Événement' && x.id !== a.id && sansAccent(x.titre).trim() === meme && x.planifie_debut
      && (!a.planifie_debut || x.planifie_debut < a.planifie_debut) && noteDe(x)).sort((x, y) => y.planifie_debut.localeCompare(x.planifie_debut))[0];
    if (prec) {
      const n = noteDe(prec);
      lignes.push(`Dernière rencontre : ${jourDate(cleJour(prec.planifie_debut))} (note « ${n.titre} »)`);
      const suivis = S.actions.filter(t => t.note_id === n.id && ouvert(t));
      suivis.forEach(t => lignes.push(`- Suivi encore ouvert : ${t.titre}${ech(t)}`));
      const dec = (n.contenu || '').split('\n'); const i = dec.findIndex(l => /^\s*d[ée]cisions?\s*:/i.test(l));
      if (i >= 0) dec.slice(i + 1).filter(l => /^\s*-\s+\S/.test(l) && !/^\s*-\s*\[/.test(l)).slice(0, 5).forEach(l => lignes.push(`- Décidé la dernière fois : ${l.replace(/^\s*-\s+/, '')}`));
    }
    return lignes.length ? `### Contexte (ORBITE, ${jourDate(aujourdhui())})\n${lignes.join('\n')}` : '';
  }
  function remplirPatron(a) {
    const vals = { titre: a.titre || '', date: a.planifie_debut ? jourLong(cleJour(a.planifie_debut)) : '', heure: a.planifie_debut && !a.journee_entiere ? hm(a.planifie_debut) : '',
      lieu: a.lieu || '', projet: parId(S.projets, a.projet_id)?.titre || '', contexte: contexteRencontre(a) };
    return patronRencontre().replace(/\{(titre|date|heure|lieu|projet|contexte)\}/g, (_, k) => vals[k])
      .replace(/\n{3,}/g, '\n\n'); // contexte vide : pas de grand trou
  }
  // Double clic sur « Compte rendu » : une seule note créée pour la rencontre (le 2e clic attend le 1er).
  const crEnCours = {};
  function compteRendu(a) {
    if (!crEnCours[a.id]) crEnCours[a.id] = creerCompteRendu(a).finally(() => { delete crEnCours[a.id]; });
    return crEnCours[a.id];
  }
  async function creerCompteRendu(a) {
    let n = noteDe(a);
    if (!n) {
      const ligne = { titre: `Rencontre — ${a.titre}`, type: 'Compte rendu', date: a.planifie_debut ? cleJour(a.planifie_debut) : aujourdhui(),
        projet_id: a.projet_id || null, domaine_id: a.domaine_id || null, action_id: a.id, contenu: remplirPatron(a) };
      const { data, error } = await sb.from('notes').insert(ligne).select('*').single();
      if (error) return toast('Échec : ' + error.message);
      S.notes.push(data); n = data;
    }
    c.ficheNote(n);
  }
  // Lignes « - [ ] … » du contenu : crée une tâche par ligne, puis les marque « - [→] ».
  async function creerActionsDepuisNote(n, contenu) {
    const lignes = (contenu || '').split('\n');
    const aCreer = lignes.map((l, i) => [i, l.match(/^\s*-\s*\[ \]\s*(.+\S)\s*$/)?.[1]]).filter(([, t]) => t);
    if (!aCreer.length) { toast('Aucune ligne « - [ ] … » à transformer'); return null; }
    // Fin de ligne « @Nom » : déléguée à cette personne. « → Nom » (ou « -> Nom ») : promise à cette personne.
    // Un nom absent du répertoire reste dans le titre, pour ne rien perdre.
    let inconnus = 0, promises = 0, deleguees = 0;
    const promisOk = c.colonnePromis ? c.colonnePromis() : false;
    const lignesActions = aCreer.map(([, brut]) => {
      let titre = brut; const l = { type: 'Tâche', statut: 'À faire', projet_id: n.projet_id || null, domaine_id: n.domaine_id || null, note_id: n.id, hors_projet: !n.projet_id };
      // Ordre libre en fin de ligne (« … @Rémi → Jean-Pierre » ou l’inverse) : chaque marque est lue une seule fois.
      const vus = new Set();
      const lire = () => {
        const pr = !vus.has('pr') && promisOk && titre.match(/^(.*\S)\s*(?:→|->)\s*([^@→]+?)\s*$/);
        if (pr) { vus.add('pr'); const p = c.personneParNom?.(pr[2]); if (p) { l.promis_a_id = p.id; titre = pr[1]; promises++; } else inconnus++; return !!p; }
        const dl = !vus.has('dl') && titre.match(/^(.*\S)\s+@([^@→]+?)\s*$/);
        if (dl) { vus.add('dl'); const p = c.personneParNom?.(dl[2]); if (p) { l.delegue_a_id = p.id; l.dans_perimetre = false; titre = dl[1]; deleguees++; } else inconnus++; return !!p; }
        return false;
      };
      while (lire()) { /* une marque retirée peut en découvrir une autre */ }
      return { ...l, titre };
    });
    const { error } = await sb.from('actions').insert(lignesActions);
    if (error) { toast('Échec : ' + error.message); return null; }
    aCreer.forEach(([i]) => { lignes[i] = lignes[i].replace('[ ]', '[→]'); });
    const nouveau = lignes.join('\n');
    // Les cases traitées passent à « [→] » dans la note. Si cette écriture échoue (deux essais), on le dit : sinon un
    // nouveau clic sur « Créer les tâches » recréerait les mêmes tâches.
    let maj = await sb.from('notes').update({ contenu: nouveau }).eq('id', n.id);
    if (maj.error) maj = await sb.from('notes').update({ contenu: nouveau }).eq('id', n.id);
    const details = [promises && `${promises} promise${promises > 1 ? 's' : ''}`, deleguees && `${deleguees} déléguée${deleguees > 1 ? 's' : ''}`,
      inconnus && `${inconnus} nom${inconnus > 1 ? 's' : ''} absent${inconnus > 1 ? 's' : ''} du répertoire, gardé${inconnus > 1 ? 's' : ''} dans le titre`].filter(Boolean).join(', ');
    toast(`${aCreer.length} tâche${aCreer.length > 1 ? 's' : ''} créée${aCreer.length > 1 ? 's' : ''}${details ? ' · ' + details : ''}`
      + (maj.error ? ` · ⚠ cases non marquées dans la note (${maj.error.message}) : ne reclique pas sur « Créer les tâches »` : ''));
    return nouveau;
  }

  /* ================= 5. Règles de classement ================= */
  function blocRegles() {
    const regles = (S.regles || []).slice().sort((a, b) => a.motif.localeCompare(b.motif));
    const projets = S.projets.filter(p => !p.archive_le && !['Terminé', 'Annulé', 'Abandonné'].includes(p.statut)); // lot 44 : mêmes projets que les autres listes de choix
    const sansProjet = S.actions.filter(a => a.type === 'Événement' && !a.projet_id && ouvert(a)).length;
    return bloc('Classement automatique', regles.length, `<div class="reglage">
      <p>Quand le titre d’un événement contient un mot-clé, il est relié au projet. S’applique aux nouveaux événements importés ou saisis.</p>
      <ul class="lignes">${regles.map(r => `<li class="ligne" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="titre">« ${esc(r.motif)} »</div><div class="meta"><span>→ ${esc(parId(S.projets, r.projet_id)?.titre || '?')}</span></div></div><button class="btn discret" data-suppr-regle="${r.id}">Retirer</button></li>`).join('') || '<li class="ligne"><span class="aide">Aucune règle. Exemple : « GOMD » → projet GOMD.</span></li>'}</ul>
      <div class="rangee"><input id="motifRegle" placeholder="Mot-clé (ex. GOMD)" aria-label="Mot-clé" style="max-width:180px">
        <select id="projetRegle" aria-label="Projet">${projets.map(p => `<option value="${p.id}">${esc(p.titre)}</option>`).join('')}</select>
        <button class="btn primaire" id="ajRegle">Ajouter</button></div>
      <div class="rangee"><button class="btn" id="appRegles" ${regles.length ? '' : 'disabled'}>Appliquer aux événements existants</button><span class="aide">${sansProjet} événement${sansProjet > 1 ? 's' : ''} ouvert${sansProjet > 1 ? 's' : ''} sans projet</span></div></div>`);
  }
  function blocPatron() {
    const perso = typeof reglage('patron_rencontre') === 'string' && reglage('patron_rencontre').trim();
    return bloc('📝 Patron de rencontre', null, `<div class="reglage"><p>Texte de la note créée par « Préparer » dans la fiche d’un événement : la préparation en haut, le compte rendu en bas, dans la même note.${perso ? '' : ' <i>(patron d’origine)</i>'}</p>
      <p class="aide">Variables remplacées à la création : <code>{titre}</code> <code>{date}</code> <code>{heure}</code> <code>{lieu}</code> <code>{projet}</code> et <code>{contexte}</code> (projet et ses tâches ouvertes, ce que tu dois aux participants reconnus et ce qu’ils te doivent, suivis et décisions de la dernière rencontre du même nom). « ## » = titre, « - » = puce, « - [ ] » = tâche à créer. Garde « Décisions : » suivi de lignes « - » pour le registre des décisions.</p>
      <textarea id="patronRencontre" rows="16" spellcheck="true" style="width:100%;font:13px/1.45 var(--mono)">${esc(patronRencontre())}</textarea>
      <div class="rangee" style="margin-top:8px"><button class="btn primaire" id="enrPatron">Enregistrer le patron</button><button class="btn discret" id="defPatron">Revenir au patron d’origine</button></div></div>`);
  }
  function brancherPatron(v) {
    const ta = v.querySelector('#patronRencontre'); if (!ta) return;
    v.querySelector('#enrPatron').onclick = async () => {
      const t = ta.value.replace(/\r/g, '');
      if (await ecrire('patron_rencontre', t.trim() ? t : PATRON_RENCONTRE)) { const r = S.reglages.find(x => x.cle === 'patron_rencontre'); if (r) r.valeur = t; else S.reglages.push({ cle: 'patron_rencontre', valeur: t }); toast('Patron enregistré : les prochaines notes de rencontre l’utiliseront'); }
    };
    v.querySelector('#defPatron').onclick = () => { ta.value = PATRON_RENCONTRE; toast('Patron d’origine remis dans la case : « Enregistrer » pour confirmer'); };
  }
  function blocMoi() {
    const choix = [...new Set(['Papa', 'Maman', 'Mamie', ...S.trajets.map(t => t.responsable).filter(Boolean)])];
    return bloc('Transports', null, `<div class="reglage"><p>Qui es-tu dans les trajets? Sert à repérer les conflits avec ton agenda et à t’envoyer tes rappels de trajet.</p>
      <div class="rangee"><select id="moiTransport" aria-label="Moi dans les transports">${choix.map(r => `<option ${r === moi() ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></div></div>`);
  }
  async function ecrire(cle, valeur) {
    const { error } = await sb.from('reglages').upsert({ cle, valeur });
    if (error) { toast('Échec : ' + error.message); return false; }
    return true;
  }
  function complementReglages(v) {
    const col = v.querySelectorAll('.grille > .colonne')[1] || v;
    col.insertAdjacentHTML('beforeend', blocRegles() + blocMoi() + blocPatron());
    brancherPatron(v);
    $('#ajRegle').onclick = async () => {
      const motif = $('#motifRegle').value.trim(), projet_id = $('#projetRegle').value;
      if (!motif || !projet_id) return toast('Indique un mot-clé et un projet');
      const { error } = await sb.from('regles_classement').insert({ motif, projet_id });
      if (error) return toast('Échec : ' + error.message);
      toast('Règle ajoutée'); rafraichir();
    };
    v.querySelectorAll('[data-suppr-regle]').forEach(b => b.onclick = async () => {
      const { error } = await sb.from('regles_classement').delete().eq('id', b.dataset.supprRegle);
      if (error) return toast('Échec : ' + error.message);
      toast('Règle retirée'); rafraichir();
    });
    $('#appRegles').onclick = async () => {
      const { data, error } = await sb.rpc('appliquer_regles_classement');
      if (error) return toast('Échec : ' + error.message);
      toast(`${data} événement${data > 1 ? 's' : ''} classé${data > 1 ? 's' : ''}`); rafraichir();
    };
    $('#moiTransport').onchange = async e => { if (await ecrire('moi_transport', e.target.value)) { toast('Enregistré'); rafraichir(); } };
  }

  /* ================= 6. Jalons et ligne de temps ================= */
  function blocLigneTemps(p) {
    const jalons = S.actions.filter(a => a.projet_id === p.id && a.type === 'Jalon' && !['Annulé', 'Abandonné'].includes(a.statut))
      .map(a => ({ a, date: a.echeance || (a.planifie_debut && cleJour(a.planifie_debut)) })).sort((x, y) => (x.date || '9').localeCompare(y.date || '9'));
    const dates = jalons.map(j => j.date).filter(Boolean);
    const auj = aujourdhui();
    const bouton = `<button class="btn discret" data-ajjalon="${p.id}">Ajouter un jalon</button>`;
    if (!jalons.length && !p.debut && !p.cible) return bloc('Ligne de temps', null, vide('Ajoute une date de début, une cible ou des jalons au projet.'), bouton);
    const debut = [p.debut, ...dates].filter(Boolean).sort()[0] || auj;
    const fin = [p.cible, ...dates, plusJours(debut, 14)].filter(Boolean).sort().pop();
    const jours = d => Math.round((new Date(d + 'T12:00:00Z') - new Date(debut + 'T12:00:00Z')) / 864e5);
    const total = Math.max(1, jours(fin));
    const pos = d => Math.min(100, Math.max(0, jours(d) / total * 100)).toFixed(2);
    const etat = j => j.a.statut === 'Terminé' ? 'fait' : j.date && j.date < auj ? 'retard' : 'avenir';
    const avancement = auj <= debut ? 0 : auj >= fin ? 100 : +pos(auj);
    return bloc('Ligne de temps', jalons.length, `
      <div class="ligne-temps" role="img" aria-label="Du ${esc(jourDate(debut))} au ${esc(jourDate(fin))}, ${jalons.length} jalons">
        <div class="lt-axe"><div class="lt-ecoule" style="width:${avancement}%"></div>
          ${jalons.filter(j => j.date).map((j, i) => `<span class="lt-jalon ${etat(j)}" style="left:${pos(j.date)}%" title="${esc(avecNumero('actions', j.a, j.a.titre))} · ${esc(jourDate(j.date))}">${i + 1}</span>`).join('')}
          ${auj > debut && auj < fin ? `<span class="lt-auj" style="left:${pos(auj)}%"><em>auj.</em></span>` : ''}</div>
        <div class="lt-bornes"><span>${p.debut ? 'Début ' : ''}${esc(jourDate(debut))}</span><span>${p.cible && fin === p.cible ? 'Cible ' : ''}${esc(jourDate(fin))}</span></div></div>
      <ul class="lignes">${jalons.map((j, i) => `<li class="ligne lt-ligne ${etat(j)}" data-ouvrir="${j.a.id}" role="button" tabindex="0"><span class="lt-num">${j.date ? i + 1 : '·'}</span>
        <div><div class="titre">${tk('actions', j.a)}${esc(j.a.titre)}</div><div class="meta"><span>${j.date ? esc(jourDate(j.date)) : 'Date à fixer'}</span>${etat(j) === 'retard' ? '<span class="retard">en retard</span>' : ''}${etat(j) === 'fait' ? '<span>atteint</span>' : ''}</div></div></li>`).join('') || '<li class="ligne"><span class="aide">Aucun jalon. Un jalon marque une étape clé : livraison, décision, mise en service.</span></li>'}</ul>`, bouton, 'bloc-ligne-temps');
  }
  function brancherLigneTemps(v, p) {
    v.querySelectorAll('[data-ajjalon]').forEach(b => b.onclick = () => c.ouvrirAction({ type: 'Jalon', statut: 'À faire', projet_id: p.id, domaine_id: p.domaine_id }));
    v.querySelectorAll('.lt-ligne[data-ouvrir]').forEach(el => { el.onclick = () => c.ouvrirAction(parId(S.actions, el.dataset.ouvrir)); el.onkeydown = e => { if (e.key === 'Enter') el.onclick(); }; });
  }

  /* ================= 8. Météo et pneus d'hiver ================= */
  // Au Québec, les pneus d'hiver sont obligatoires du 1er décembre au 15 mars.
  function alertePneus() {
    const auj = aujourdhui(), m = +auj.slice(5, 7), j = +auj.slice(8, 10);
    if (!(m === 10 || m === 11)) return null;
    const meteo = c.meteo();
    const froid = meteo && Math.min(meteo.t, meteo.ressenti ?? meteo.t) < 7;
    if (!froid && !(m === 11 && j >= 15)) return null;
    const vehicules = S.vehicules.filter(v => v.etat !== 'Vendu').filter(v => {
      const e = S.entretiens.find(x => x.vehicule_id === v.id && x.actif && x.pneus_poses === 'Hiver');
      if (!e) return false;
      const fait = S.interventions.some(i => i.vehicule_id === v.id && i.statut === 'Terminée' && i.date >= `${auj.slice(0, 4)}-09-01`
        && S.intEnt.some(x => x.intervention_id === i.id && x.entretien_id === e.id));
      return !fait;
    });
    if (!vehicules.length) return null;
    const restant = Math.round((new Date(`${auj.slice(0, 4)}-12-01T12:00:00Z`) - new Date(auj + 'T12:00:00Z')) / 864e5);
    return { vehicules, restant, temp: meteo ? Math.round(meteo.t) : null };
  }
  function encartPneus() {
    const a = alertePneus(); if (!a) return '';
    return `<div class="alerte-pneus" data-aller="vehicules" role="button" tabindex="0">
      <b>Pneus d’hiver</b> · ${a.temp != null ? `${a.temp}° dehors · ` : ''}obligatoires dans ${a.restant} jour${a.restant > 1 ? 's' : ''} (1er décembre)
      <span>${a.vehicules.map(v => esc(v.nom)).join(', ')} : prends rendez-vous</span></div>`;
  }

  /* ================= 9. Recherche globale ================= */
  const norm = s => (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function sources() {
    return [
      ['Actions et événements', S.actions, a => [numero('actions', a), a.titre, a.notes, a.prochain_geste, a.reference_externe, a.lieu], a => avecNumero('actions', a, a.titre), a => [a.type, a.planifie_debut ? jourDate(cleJour(a.planifie_debut)) : a.echeance ? 'Échéance ' + jourDate(a.echeance) : '', a.statut].filter(Boolean).join(' · '), a => c.ouvrirAction(a), a => ouvert(a) ? 0 : 1],
      ['Projets', S.projets, p => [numero('projets', p), p.titre, p.resultat_attendu, p.notes], p => avecNumero('projets', p, p.titre), p => p.statut, p => { S.vue = 'projet'; S.projetId = p.id; c.rendre(); }],
      ['Personnes', S.personnes, p => [p.nom, p.courriel, p.fonction], p => p.nom, p => [p.fonction, p.courriel].filter(Boolean).join(' · '), p => c.ouvrirPersonne(p)],
      ['Notes', S.notes, n => [numero('notes', n), n.titre, n.contenu], n => avecNumero('notes', n, n.titre), n => [n.type, n.date && jourDate(n.date)].filter(Boolean).join(' · '), n => c.ficheNote(n)],
      ['Budget', S.budget, b => [b.poste, b.lot, b.fournisseur, b.notes], b => b.poste, b => [parId(S.projets, b.projet_id)?.titre, b.lot].filter(Boolean).join(' · '), b => { S.vue = 'projet'; S.projetId = b.projet_id; c.rendre(); }],
      ['Achats', S.achats, a => [numero('achats', a), a.item, a.magasin, a.reference, a.notes], a => avecNumero('achats', a, a.item), a => [a.statut, a.magasin].filter(Boolean).join(' · '), a => c.ficheAchat(a)],
      ['Livres', S.livres, l => [numero('livres', l), l.titre, l.auteur], l => avecNumero('livres', l, l.titre), l => [l.auteur, l.statut].filter(Boolean).join(' · '), () => aller('bibliotheque')],
      ['Abonnements', S.abonnements, a => [numero('abonnements', a), a.nom, a.notes], a => avecNumero('abonnements', a, a.nom), a => a.statut, () => aller('abonnements')],
      ['Véhicules', S.vehicules, v => [v.nom, v.marque, v.modele, v.immatriculation], v => v.nom, v => [v.marque, v.modele].filter(Boolean).join(' '), () => aller('vehicules')],
      // Lot 22 : modules numérotés absents de la recherche jusqu’ici.
      ['Trajets', S.trajets || [], t => [numero('trajets', t), t.titre, t.enfants, t.depart, t.destination, t.responsable], t => avecNumero('trajets', t, t.titre), t => [t.date_heure ? jourDate(cleJour(t.date_heure)) : '', t.statut].filter(Boolean).join(' · '), () => aller('transports')],
      ['Interventions (véhicules)', S.interventions || [], i => [numero('interventions', i), i.titre, i.notes], i => avecNumero('interventions', i, i.titre), i => [i.date && jourDate(i.date), parId(S.vehicules || [], i.vehicule_id)?.nom].filter(Boolean).join(' · '), () => aller('vehicules')],
      ['Bacs à sable', S.bacs || [], b => [numero('bacs_sable', b), b.nom, b.description, (b.mots_cles || []).join(' ')], b => avecNumero('bacs_sable', b, b.nom), b => parId(S.personnes, b.proprietaire_id)?.nom || 'Sans propriétaire', () => aller('bacs')],
      ...(c.sourcesRegistre ? c.sourcesRegistre() : []), // lot 17 (objets), lot 23 (décisions), lot 24 (rapports) : objets du registre (numéro, référence externe, libellé, champs)
    ];
  }
  function aller(vue) { S.vue = vue; S.filtres = {}; c.rendre(); }
  // Lot 22 : table de chaque groupe de résultats, pour reconnaître un numéro de ticket tapé (386, #386, TCH-0386, prj 12).
  const TABLE_GROUPE = { 'Actions et événements': 'actions', 'Projets': 'projets', 'Notes': 'notes', 'Achats': 'achats', 'Livres': 'livres',
    'Abonnements': 'abonnements', 'Trajets': 'trajets', 'Interventions (véhicules)': 'interventions', 'Bacs à sable': 'bacs_sable',
    'Décisions': 'decisions', 'Rapports': 'rapports', 'Exceptions d’horaire': 'horaires_exceptions', // lot 23-25
    'Livrables': 'livrables', 'Risques': 'risques', 'Bloquants': 'bloquants', 'Demandes de changement': 'demandes_changement', 'Leçons apprises': 'lecons' }; // lots 30-34
  function chercher(q) {
    const mots = norm(q).split(/\s+/).filter(Boolean);
    if (!mots.length) return [];
    // Numéro de ticket tapé : la fiche qui porte ce numéro passe en tête de son groupe (Entrée l’ouvre directement).
    const lu = lireNumero(q);
    return sources().map(([groupe, items, champs, titre, detail, ouvrir, rang]) => {
      const table = TABLE_GROUPE[groupe];
      if (lu && table) {
        const exacts = items.filter(x => correspondNumero(table, x, lu));
        if (exacts.length) return { groupe, total: exacts.length, res: exacts.map(x => ({ x, titre: titre(x), detail: detail(x), ouvrir, score: -10 })), numero: true };
      }
      const res = items.filter(x => { const t = norm(champs(x).join(' ')); return mots.every(m => t.includes(m)); })
        .map(x => ({ x, titre: titre(x), detail: detail(x), ouvrir, score: (norm(titre(x)).startsWith(mots[0]) ? 0 : norm(titre(x)).includes(mots[0]) ? 1 : 2) + (rang ? rang(x) : 0) }))
        .sort((a, b) => a.score - b.score);
      return { groupe, total: res.length, res: res.slice(0, 6) };
    }).filter(g => g.total).sort((a, b) => (b.numero ? 1 : 0) - (a.numero ? 1 : 0)); // groupes avec le numéro exact en premier
  }
  function surligner(txt, q) {
    let h = esc(txt);
    norm(q).split(/\s+/).filter(m => m.length > 1).forEach(m => {
      const i = norm(txt).indexOf(m); if (i < 0) return;
      const brut = txt.slice(i, i + m.length); h = h.replace(esc(brut), `<mark>${esc(brut)}</mark>`);
    });
    return h;
  }
  function ouvrirRecherche() {
    if (document.querySelector('dialog.recherche')) return;
    const d = dialogue(`<form class="form-recherche" role="search">
      <div class="tete-d"><input type="search" name="q" id="rq" placeholder="Chercher partout : tâche, personne, note, n° (TCH-0386, PRJ-2026-012, DCS-2026-004)…" autocomplete="off" aria-label="Chercher partout" autofocus>
        <button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps resultats" id="rres" role="listbox"><p class="aide">Tape au moins deux lettres. Entrée ouvre le premier résultat · Échap ferme.</p></div>
    </form>`, () => { const p = d.querySelector('[data-r]'); if (p) p.click(); return false; });
    d.classList.add('recherche');
    const inp = d.querySelector('#rq'), zone = d.querySelector('#rres');
    let actuels = [];
    const dessiner = () => {
      const q = inp.value.trim();
      if (q.length < 2) { zone.innerHTML = '<p class="aide">Tape au moins deux lettres. Entrée ouvre le premier résultat · Échap ferme.</p>'; actuels = []; return; }
      const groupes = chercher(q); actuels = [];
      zone.innerHTML = groupes.length ? groupes.map(g => `<div class="groupe-res"><h3>${esc(g.groupe)} <span class="nb">${g.total}</span></h3>${g.res.map(r => { actuels.push(r); return `<button type="button" class="res" role="option" data-r="${actuels.length - 1}"><span class="titre">${surligner(r.titre || '(sans titre)', q)}</span><span class="meta">${esc(r.detail || '')}</span></button>`; }).join('')}</div>`).join('')
        : `<p class="aide">Rien trouvé pour « ${esc(q)} ».</p>`;
      zone.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { const r = actuels[+b.dataset.r]; d.close(); r.ouvrir(r.x); });
    };
    inp.oninput = dessiner;
    inp.onkeydown = e => { if (e.key === 'ArrowDown') { e.preventDefault(); zone.querySelector('[data-r]')?.focus(); } if (e.key === 'Escape') { e.preventDefault(); d.close(); } };
    zone.onkeydown = e => {
      const tous = [...zone.querySelectorAll('[data-r]')], i = tous.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' && i < tous.length - 1) { e.preventDefault(); tous[i + 1].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? tous[i - 1] : inp).focus(); }
    };
    inp.focus();
  }

  return { conflitDe, agendaDe, moi, blocConflits, brancherConflits, blocCharge, chargeDuJour, minutesLocales, noteDe, compteRendu, libRencontre, creerActionsDepuisNote, complementReglages,
    blocLigneTemps, brancherLigneTemps, encartPneus, alertePneus, ouvrirRecherche };
}
