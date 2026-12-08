import { tk, numero, avecNumero } from './tickets.js'; // lot 22 : numéros de tickets
// ORBITE · Lot 18 : Point projets du lundi (migration supabase/migrations/20261203_point_projets.sql).
// Chaque semaine, un pop-up passe en revue tous les projets actifs, un projet par écran (environ 1 minute chacun) :
//   1. Météo (🟢 sur la bonne voie · 🟡 à surveiller · 🔴 en difficulté), pré-remplie avec la santé calculée (sante()).
//   2. Ce qui a avancé depuis lundi dernier : tâches du projet terminées depuis le lundi précédent + une ligne libre.
//   3. Prochaine action concrète, pré-remplie; « En faire une tâche » crée une tâche « À faire » du projet.
//   4. Bloquant ou besoin de quelqu’un : « Oui » crée une tâche « En attente » de la personne ou compagnie (Délégations).
//   5. La date cible tient-elle ? Oui / nouvelle date / pas de cible (le projet est mis à jour).
//   6. Décision à prendre ou à escalader (facultatif).
//   7. Statut : Actif / En pause / Terminé / Annulé / Abandonné (le projet est mis à jour).
// Puis une dernière étape : résumé, 8. trois priorités de la semaine (affichées en tête de l’Accueil), 9. charge
// (« Trop chargée » propose des projets à mettre en pause).
// Quand : à la première ouverture d’ORBITE à partir du lundi; « Plus tard » le repropose 2 h après; il revient chaque
// jour jusqu’à « Terminer le point projets » (projets_points_semaines.termine_le). Ouvrable aussi depuis Projets.
// Les réponses sont gardées par semaine (projets_points) : section « Suivi hebdo » dans la page d’un projet.
// Indépendant de la Revue hebdo du vendredi (modules.js).

const METEOS = [['vert', '🟢', 'Sur la bonne voie'], ['jaune', '🟡', 'À surveiller'], ['rouge', '🔴', 'En difficulté']];
const DE_SANTE = { ok: 'vert', risque: 'jaune', ko: 'rouge' };
const LIB_SANTE = { ok: 'En santé', risque: 'À surveiller', ko: 'En retard', neutre: 'Sans tâches' };
const CHARGES = [['legere', 'Légère'], ['normale', 'Normale'], ['chargee', 'Trop chargée']];
const STATUTS = ['Actif', 'En pause', 'Terminé', 'Annulé', 'Abandonné'];
const CLE_PLUS_TARD = 'orbite-point-projets-plus-tard';
const DELAI_PLUS_TARD = 2 * 3600e3;

export function installerLot18(c) {
  const { sb, S, esc, toast, parId, dialogue, rafraichir, rendre, aujourdhui, plusJours, sante, PRIOS } = c;

  const actif = () => Array.isArray(S.points) && Array.isArray(S.pointsSemaines);
  const emoji = m => METEOS.find(x => x[0] === m)?.[1] || '·';
  // Lundi de la semaine d’une date AAAA-MM-JJ (les semaines commencent le lundi).
  const lundiDe = cle => { const d = new Date(cle + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); }; // midi UTC : indépendant du fuseau de l’appareil
  const semaine = () => lundiDe(aujourdhui());
  const fmtCourt = new Intl.DateTimeFormat('fr-CA', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  const court = cle => cle ? fmtCourt.format(new Date(cle + 'T00:00:00Z')) : '';
  const fmtJourSem = new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Toronto', weekday: 'short' });
  const point = (sem, pid) => (S.points || []).find(x => x.semaine === sem && x.projet_id === pid);
  const bilan = sem => (S.pointsSemaines || []).find(x => x.semaine === sem);
  const fait = () => !!bilan(semaine())?.termine_le;
  // Projets du point : tous les actifs, par priorité (1 en premier) puis titre.
  const projetsDuPoint = () => S.projets.filter(p => p.statut === 'Actif' && !p.archive_le)
    .sort((a, b) => (a.priorite || 9) - (b.priorite || 9) || a.titre.localeCompare(b.titre, 'fr'));
  // Tâches du projet terminées depuis le lundi précédent.
  const tachesFaites = p => { const depuis = plusJours(semaine(), -7);
    return S.actions.filter(a => a.projet_id === p.id && a.statut === 'Terminé' && a.type !== 'Événement' && a.realisee_le && aujourdhuiDe(a.realisee_le) >= depuis)
      .sort((a, b) => String(a.realisee_le).localeCompare(String(b.realisee_le))); };
  const aujourdhuiDe = iso => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  const gens = val => S.personnes.filter(p => p.actif !== false || p.id === val).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

  /* =====================================================================
     DÉCLENCHEMENT
     ===================================================================== */
  function plusTard() { try { localStorage.setItem(CLE_PLUS_TARD, String(Date.now())); } catch { } }
  function enSourdine() { try { return Date.now() - (+localStorage.getItem(CLE_PLUS_TARD) || 0) < DELAI_PLUS_TARD; } catch { return false; } }
  // Appelé à l’ouverture d’ORBITE et au retour dans l’app.
  function proposer() {
    if (!actif() || fait() || !projetsDuPoint().length || enSourdine() || document.querySelector('dialog[open]')) return;
    ouvrir();
  }

  /* =====================================================================
     LE POP-UP
     ===================================================================== */
  function ouvrir(depart) {
    if (!actif()) return toast('Le point projets demande sa migration Supabase (20261203_point_projets.sql).');
    if (document.querySelector('dialog.point-projets')) return;
    const sem = semaine();
    const liste = projetsDuPoint();
    // Projets déjà traités cette semaine mais passés à un autre statut entre-temps : on les garde dans le point.
    (S.points || []).filter(x => x.semaine === sem).forEach(x => { const p = parId(S.projets, x.projet_id); if (p && !liste.includes(p)) liste.push(p); });
    if (!liste.length) return toast('Aucun projet actif.');
    // Reprise : premier projet sans réponse cette semaine (sinon la dernière étape).
    let i = depart ?? liste.findIndex(p => !point(sem, p.id));
    if (i < 0) i = liste.length;
    const d = dialogue(`<form novalidate><div class="tete-d"><h2>📋 Point projets · semaine du ${esc(court(sem))}</h2><button type="button" class="btn discret" data-pp-tard aria-label="Plus tard">✕</button></div>
      <div class="corps pp-corps"></div><div class="pied pp-pied"></div></form>`, async (fd, dlg) => {
      const f = dlg.querySelector('form');
      if (!f.checkValidity()) { f.reportValidity(); return false; }
      const btns = f.querySelectorAll('.pp-pied button'); btns.forEach(b => b.disabled = true);
      try {
        if (i < liste.length) { if (await enregistrerProjet(f, liste[i], sem) === false) return false; i++; dessiner(); return false; }
        return await terminer(f, sem, liste);
      } finally { btns.forEach(b => b.disabled = false); }
    });
    d.classList.add('point-projets');
    const corps = d.querySelector('.pp-corps'), pied = d.querySelector('.pp-pied');
    d.querySelector('[data-pp-tard]').onclick = () => { plusTard(); d.close(); toast('Point projets : je te le redemande dans 2 h'); };
    d.addEventListener('cancel', () => plusTard()); // Échap

    function dessiner() {
      if (i < liste.length) { corps.innerHTML = etapeProjet(liste[i], i, liste.length, sem); brancherProjet(corps, liste[i]); }
      else { corps.innerHTML = etapeFin(sem, liste); brancherFin(corps, sem, liste); }
      pied.innerHTML = `${i > 0 ? '<button type="button" class="btn gauche" data-pp-prec>← Précédent</button>' : ''}
        <button type="button" class="btn" data-pp-plus-tard>Plus tard</button>
        ${i < liste.length ? '<button type="button" class="btn" data-pp-passer>Passer ce projet</button><button type="submit" class="btn primaire">Suivant →</button>'
          : '<button type="submit" class="btn primaire">✓ Terminer le point projets</button>'}`;
      const prec = pied.querySelector('[data-pp-prec]'); if (prec) prec.onclick = () => { i--; dessiner(); };
      pied.querySelector('[data-pp-plus-tard]').onclick = () => { plusTard(); d.close(); toast('Point projets : je te le redemande dans 2 h'); };
      const pas = pied.querySelector('[data-pp-passer]'); if (pas) pas.onclick = async () => {
        pas.disabled = true;
        const p = liste[i], ex = point(sem, p.id);
        if (!ex) { const r = await sauverPoint({ semaine: sem, projet_id: p.id, passe: true, meteo_calculee: sante(p), statut_avant: p.statut, cible_avant: p.cible || null });
          if (!r) { pas.disabled = false; return; } }
        i++; dessiner();
      };
      corps.scrollTop = 0;
      corps.querySelector('[data-premier]')?.focus();
    }
    dessiner();
    return d;
  }

  /* ---------- Étape « un projet » ---------- */
  const seg = (name, choix, val, { large = false, req = false } = {}) => `<div class="pp-seg${large ? ' large' : ''}" role="radiogroup">${choix.map(([v, lib], k) =>
    `<label><input type="radio" name="${name}" value="${esc(v)}" ${String(v) === String(val ?? '') ? 'checked' : ''} ${req && !k ? 'required' : ''} ${k === 0 && large ? 'data-premier' : ''}><span>${lib}</span></label>`).join('')}</div>`;

  function etapeProjet(p, i, n, sem) {
    const ex = point(sem, p.id), s = sante(p);
    const hist = [3, 2, 1].map(k => point(plusJours(sem, -7 * k), p.id)).map(x => `<span class="pp-meteo-case m-${x?.meteo || 'aucune'}" title="${x?.meteo ? esc(METEOS.find(m => m[0] === x.meteo)[2]) : 'Pas de point'}">${x?.meteo ? emoji(x.meteo) : '·'}</span>`).join('');
    const faites = tachesFaites(p);
    const meteo = ex?.meteo || DE_SANTE[s] || '';
    const prochaine = ex ? ex.prochaine_action ?? '' : p.prochaine_action || '';
    const bloq = ex ? ex.bloquant : false;
    const cibleRep = ex?.cible_reponse || (p.cible ? 'oui' : 'aucune');
    const statut = ex?.statut_apres || p.statut;
    const reste = n - i;
    const pourquoi = s === 'ko' ? 'tâche en retard ou cible dépassée' : s === 'risque' ? (p.nb_bloquees ? `${p.nb_bloquees} tâche${p.nb_bloquees > 1 ? 's' : ''} bloquée${p.nb_bloquees > 1 ? 's' : ''} ou en attente` : 'pas de prochaine action') : s === 'ok' ? 'tâches à jour' : 'aucune tâche liée';
    return `<div class="pp-prog"><span>Projet ${i + 1} / ${n}</span><div class="pp-barre"><i style="width:${Math.round(i / n * 100)}%"></i></div><span>≈ ${reste} min restante${reste > 1 ? 's' : ''}</span></div>
      <div class="pp-proj"><div><h3>${tk('projets', p)}${esc(p.titre)}</h3><div class="meta">
          ${parId(S.domaines, p.domaine_id) ? `<span>${esc(parId(S.domaines, p.domaine_id).nom)}</span>` : ''}
          <span>Cible : ${p.cible ? esc(court(p.cible) + ' ' + p.cible.slice(0, 4)) : 'aucune'}</span>
          <span>Tâches : ${p.nb_terminees || 0} / ${p.nb_taches || 0} terminées</span>${p.priorite ? `<span>Priorité ${esc(PRIOS[p.priorite] || p.priorite)}</span>` : ''}</div></div>
        <div class="pp-hist"><small>3 semaines précédentes</small><div>${hist}</div></div></div>

      <div class="pp-q"><b>1. Météo cette semaine <small>${DE_SANTE[s] ? `pré-rempli : santé calculée « ${LIB_SANTE[s]} » (${esc(pourquoi)})` : `santé calculée : ${esc(pourquoi)}`}</small></b>
        ${seg('meteo', METEOS.map(([v, e, l]) => [v, `${e} ${l}`]), meteo, { large: true, req: true })}</div>

      <div class="pp-q"><b>2. Qu’est-ce qui a avancé depuis lundi dernier ?</b>
        ${faites.length ? `<ul class="pp-faites">${faites.map(a => `<li>${tk('actions', a)}${esc(a.titre)} <span class="aide">(${esc(fmtJourSem.format(new Date(a.realisee_le)))})</span></li>`).join('')}</ul>` : '<span class="aide">Aucune tâche de ce projet terminée depuis lundi dernier.</span>'}
        <input name="avance" maxlength="300" placeholder="Autre chose à noter? (facultatif)" value="${esc(ex?.avance || '')}"></div>

      <div class="pp-q"><b>3. Prochaine action concrète <small>${p.prochaine_action ? 'pré-remplie : prochaine tâche ouverte du projet' : 'aucune tâche ouverte pour l’instant'}</small></b>
        <div class="pp-ligne"><input name="prochaine" maxlength="200" value="${esc(prochaine)}" placeholder="Le prochain geste concret">
          <label class="champ case"><input type="checkbox" name="creer_tache" ${ex?.tache_id ? 'checked disabled' : ''}><span data-lib-tache>${ex?.tache_id ? 'Tâche créée' : 'En faire une tâche'}</span></label></div></div>

      <div class="pp-q"><b>4. Un bloquant ou besoin de quelqu’un ?</b>
        ${seg('bloquant', [['non', 'Non'], ['oui', 'Oui']], bloq ? 'oui' : 'non')}
        <div class="pp-ligne pp-si-bloquant" ${bloq ? '' : 'hidden'}>
          <select name="bloquant_qui" aria-label="Qui"><option value="">— Qui? (personne ou compagnie)</option>${gens(ex?.bloquant_qui_id).map(x => `<option value="${x.id}" ${x.id === ex?.bloquant_qui_id ? 'selected' : ''}>${esc(x.nom)}${x.nature === 'Organisation' ? ' (compagnie)' : ''}</option>`).join('')}</select>
          <input name="bloquant_quoi" maxlength="200" placeholder="Quoi? (ex. confirmer le délai de livraison)" value="${esc(ex?.bloquant_quoi || '')}"></div>
        <span class="aide pp-si-bloquant" ${bloq ? '' : 'hidden'}>→ crée une tâche « En attente » de cette personne dans le projet (visible dans Délégations)${c.gestion?.()?.actif() ? ' et un bloquant BLQ au registre RAID' : ''}.</span></div>

      <div class="pp-q"><b>5. La date cible tient-elle ? <small>${p.cible ? esc(court(p.cible) + ' ' + p.cible.slice(0, 4)) : 'pas de cible actuellement'}</small></b>
        ${seg('cible', p.cible ? [['oui', 'Oui'], ['nouvelle', 'Nouvelle date'], ['aucune', 'Pas de cible']] : [['aucune', 'Pas de cible'], ['nouvelle', 'Fixer une date']], cibleRep)}
        <input type="date" name="cible_apres" class="pp-si-cible" value="${esc(ex?.cible_reponse === 'nouvelle' ? ex.cible_apres || '' : '')}" ${cibleRep === 'nouvelle' ? '' : 'hidden'} aria-label="Nouvelle date cible"></div>

      <div class="pp-q"><b>6. Une décision à prendre ou à escalader ? <small>facultatif${c.gestion?.()?.actif() ? ' · devient une décision à prendre du projet' : ''}</small></b>
        <input name="decision" maxlength="300" placeholder="Ex. budget supplémentaire à faire approuver" value="${esc(ex?.decision || '')}"></div>

      <div class="pp-q"><b>7. Statut</b>${seg('statut', STATUTS.map(s => [s, s]), statut)}</div>
      ${c.gestion?.()?.questionPoint ? c.gestion().questionPoint(p, ex) : ''}`;
  }

  function brancherProjet(z, p) {
    const f = z.closest('form');
    const majBloquant = () => { const oui = f.elements.bloquant.value === 'oui';
      z.querySelectorAll('.pp-si-bloquant').forEach(e => e.hidden = !oui);
      f.elements.bloquant_qui.required = oui; f.elements.bloquant_quoi.required = oui; };
    const majCible = () => { const n = f.elements.cible.value === 'nouvelle'; const e = f.elements.cible_apres; e.hidden = !n; e.required = n; };
    // « En faire une tâche » : coché d’office quand le texte n’est pas déjà la prochaine tâche ouverte du projet.
    const cb = f.elements.creer_tache, lib = z.querySelector('[data-lib-tache]');
    const majTache = () => { if (cb.disabled && lib.textContent === 'Tâche créée') return;
      const v = f.elements.prochaine.value.trim(), deja = v && v === (p.prochaine_action || '');
      cb.disabled = !v || deja; cb.checked = !!v && !deja; lib.textContent = deja ? 'Déjà une tâche ouverte' : 'En faire une tâche'; };
    z.querySelectorAll('[name=bloquant]').forEach(r => r.onchange = majBloquant);
    z.querySelectorAll('[name=cible]').forEach(r => r.onchange = majCible);
    f.elements.prochaine.oninput = majTache;
    majBloquant(); majCible(); majTache();
  }

  async function sauverPoint(ligne) {
    const { data, error } = await sb.from('projets_points').upsert(ligne, { onConflict: 'semaine,projet_id' }).select().single();
    if (error) { toast('Échec : ' + error.message); return null; }
    S.points = (S.points || []).filter(x => !(x.semaine === data.semaine && x.projet_id === data.projet_id)).concat(data);
    return data;
  }

  // « Suivant » : les réponses sont gardées et appliquées au projet (tâche, attente, cible, statut).
  async function enregistrerProjet(f, p, sem) {
    const ex = point(sem, p.id) || {};
    const v = k => { const x = (f.elements[k]?.value ?? '').toString().trim(); return x === '' ? null : x; };
    const ligne = {
      semaine: sem, projet_id: p.id, passe: false, meteo: v('meteo'), meteo_calculee: ex.meteo_calculee || sante(p),
      taches_faites: tachesFaites(p).map(a => a.titre), avance: v('avance'), prochaine_action: v('prochaine'),
      tache_id: ex.tache_id || null, bloquant: v('bloquant') === 'oui', bloquant_qui_id: null, bloquant_quoi: null, attente_id: ex.attente_id || null,
      cible_reponse: v('cible'), cible_avant: ex.cible_reponse ? ex.cible_avant : (p.cible || null), cible_apres: null,
      decision: v('decision'), statut_avant: ex.statut_avant || p.statut, statut_apres: v('statut') || p.statut,
    };
    if (ligne.bloquant) { ligne.bloquant_qui_id = v('bloquant_qui'); ligne.bloquant_quoi = v('bloquant_quoi'); }
    ligne.cible_apres = ligne.cible_reponse === 'nouvelle' ? v('cible_apres') : ligne.cible_reponse === 'oui' ? ligne.cible_avant : null;

    // Prochaine action → tâche du projet (une seule par semaine; revenir sur le projet met son titre à jour).
    if (ligne.prochaine_action && (f.elements.creer_tache.checked || ex.tache_id)) {
      if (ex.tache_id) await sb.from('actions').update({ titre: ligne.prochaine_action }).eq('id', ex.tache_id);
      else {
        const r = await sb.from('actions').insert({ titre: ligne.prochaine_action, type: 'Tâche', statut: 'À faire', projet_id: p.id, domaine_id: p.domaine_id || null }).select('id').single();
        if (r.error) { toast('Tâche non créée : ' + r.error.message); return false; }
        ligne.tache_id = r.data.id;
      }
    }
    // Bloquant → tâche « En attente » de la personne (Délégations). Répondre « Non » ensuite l’annule.
    if (ligne.bloquant) {
      const champs = { titre: ligne.bloquant_quoi, en_attente_de_id: ligne.bloquant_qui_id };
      if (ex.attente_id) await sb.from('actions').update(champs).eq('id', ex.attente_id);
      else {
        const r = await sb.from('actions').insert({ ...champs, type: 'Tâche', statut: 'En attente', projet_id: p.id, domaine_id: p.domaine_id || null }).select('id').single();
        if (r.error) { toast('Attente non créée : ' + r.error.message); return false; }
        ligne.attente_id = r.data.id;
      }
    } else if (ex.attente_id) { await sb.from('actions').update({ statut: 'Annulé' }).eq('id', ex.attente_id); ligne.attente_id = null; }
    // Projet : date cible et statut.
    const maj = {};
    if (ligne.cible_reponse !== 'oui' && (ligne.cible_apres || null) !== (p.cible || null)) maj.cible = ligne.cible_apres;
    if (ligne.statut_apres !== p.statut) maj.statut = ligne.statut_apres;
    if (Object.keys(maj).length) {
      const { error } = await sb.from('projets').update(maj).eq('id', p.id);
      if (error) { toast('Projet non mis à jour : ' + error.message); return false; }
      Object.assign(p, maj); // la suite du point voit déjà la nouvelle valeur
    }
    // Lots 29-35 : bloquant → BLQ, décision → décision à prendre, question 8 → risque RSQ (colonnes de la migration 20261212).
    const G = c.gestion?.();
    if (G?.actif()) { try { await G.apresPoint(p, ligne, ex, v); } catch (e) { toast('Registres du projet non mis à jour : ' + (e?.message || e)); } }
    return !!(await sauverPoint(ligne));
  }

  /* ---------- Dernière étape ---------- */
  function etapeFin(sem, liste) {
    const pts = liste.map(p => point(sem, p.id)).filter(Boolean);
    const nb = m => pts.filter(x => x.meteo === m).length;
    const b = bilan(sem) || {};
    const candidats = liste.filter(p => (point(sem, p.id)?.statut_apres || p.statut) === 'Actif');
    const prio = new Set(b.priorites || []);
    const charge = b.charge || '';
    const details = [
      [pts.filter(x => x.bloquant).length, 'bloquant', 'bloquants'], [pts.filter(x => x.cible_reponse === 'nouvelle').length, 'date cible déplacée', 'dates cibles déplacées'],
      [pts.filter(x => x.statut_apres === 'En pause' && x.statut_avant !== 'En pause').length, 'projet mis en pause', 'projets mis en pause'],
      [pts.filter(x => ['Terminé', 'Annulé', 'Abandonné'].includes(x.statut_apres) && x.statut_avant !== x.statut_apres).length, 'projet fermé', 'projets fermés'],
      [liste.length - pts.length + pts.filter(x => x.passe).length, 'projet passé', 'projets passés']].filter(x => x[0]).map(([n, s, pl]) => `${n} ${n > 1 ? pl : s}`);
    return `<div class="pp-prog"><span>Dernière étape</span><div class="pp-barre"><i style="width:100%"></i></div><span>${liste.length} / ${liste.length}</span></div>
      <div class="pp-resume"><span>🟢 ${nb('vert')}</span><span>🟡 ${nb('jaune')}</span><span>🔴 ${nb('rouge')}</span>${details.length ? `<span class="aide">· ${esc(details.join(' · '))}</span>` : ''}</div>
      <div class="pp-q"><b>8. Tes 3 projets prioritaires de la semaine <small data-nb-prio>${prio.size} / 3 choisis</small></b>
        <div class="types-rapides pp-prio">${candidats.map(p => `<label><input type="checkbox" name="priorites" value="${p.id}" ${prio.has(p.id) ? 'checked' : ''}><span>${emoji(point(sem, p.id)?.meteo)} ${esc(p.titre)}</span></label>`).join('') || '<span class="aide">Aucun projet actif.</span>'}</div>
        <span class="aide">Affichés en tête de l’Accueil toute la semaine (« Priorités de la semaine »).</span></div>
      <div class="pp-q"><b>9. Ta charge pour la semaine</b>${seg('charge', CHARGES, charge, { large: true })}
        <div class="bloc pp-pause" ${charge === 'chargee' ? '' : 'hidden'}></div></div>`;
  }
  function brancherFin(z, sem, liste) {
    const f = z.closest('form');
    const majPrio = () => {
      const cases = [...z.querySelectorAll('[name=priorites]')], n = cases.filter(x => x.checked).length;
      cases.forEach(x => { x.disabled = !x.checked && n >= 3; });
      z.querySelector('[data-nb-prio]').textContent = `${n} / 3 choisi${n > 1 ? 's' : ''}`;
      majPause();
    };
    // « Trop chargée » : projets actifs non prioritaires, priorité la plus basse, sans cible dans les 30 prochains jours.
    const majPause = () => {
      const zone = z.querySelector('.pp-pause'), trop = f.elements.charge?.value === 'chargee';
      zone.hidden = !trop; if (!trop) return;
      const prios = new Set([...z.querySelectorAll('[name=priorites]:checked')].map(x => x.value)), limite = plusJours(aujourdhui(), 30);
      const deja = new Set([...zone.querySelectorAll('[name=en_pause]:checked')].map(x => x.value));
      const sugg = liste.filter(p => (point(sem, p.id)?.statut_apres || p.statut) === 'Actif' && !prios.has(p.id) && !(p.cible && p.cible <= limite))
        .sort((a, b) => (b.priorite || 9) - (a.priorite || 9) || a.titre.localeCompare(b.titre, 'fr')).slice(0, 4);
      zone.innerHTML = sugg.length ? `<p>Projets à mettre en pause? Les moins prioritaires, sans échéance dans les 30 prochains jours. Coche ceux à mettre en pause :</p>
        <div class="types-rapides">${sugg.map(p => `<label><input type="checkbox" name="en_pause" value="${p.id}" ${deja.has(p.id) ? 'checked' : ''}><span>⏸ ${esc(p.titre)}</span></label>`).join('')}</div>`
        : '<p>Aucun projet évident à mettre en pause (les autres ont une échéance proche ou sont prioritaires).</p>';
    };
    z.querySelectorAll('[name=priorites]').forEach(x => x.onchange = majPrio);
    z.querySelectorAll('[name=charge]').forEach(x => x.onchange = majPause);
    majPrio();
  }

  async function terminer(f, sem, liste) {
    const priorites = [...f.querySelectorAll('[name=priorites]:checked')].map(x => x.value);
    const enPause = [...f.querySelectorAll('[name=en_pause]:checked')].map(x => x.value);
    const charge = f.elements.charge?.value || null;
    if (enPause.length) {
      const { error } = await sb.from('projets').update({ statut: 'En pause' }).in('id', enPause);
      if (error) { toast('Projets non mis en pause : ' + error.message); return false; }
    }
    const { error } = await sb.from('projets_points_semaines').upsert({ semaine: sem, priorites, charge, en_pause: enPause, termine_le: new Date().toISOString() }, { onConflict: 'semaine' });
    if (error) { toast('Échec : ' + error.message); return false; }
    try { localStorage.removeItem(CLE_PLUS_TARD); } catch { }
    toast(`✓ Point projets terminé${enPause.length ? ` · ${enPause.length} projet${enPause.length > 1 ? 's' : ''} en pause` : ''}`);
    rafraichir();
  }

  /* =====================================================================
     ACCUEIL : priorités de la semaine, et rappel si le point n’est pas fait
     ===================================================================== */
  function encartPriorites() {
    if (!actif()) return '';
    const sem = semaine(), b = bilan(sem);
    if (!b?.termine_le) {
      if (!projetsDuPoint().length) return '';
      const n = (S.points || []).filter(x => x.semaine === sem).length;
      return `<section class="bloc signal pp-rappel"><header><h2>📋 Point projets de la semaine ${n ? `<span class="nb">${n} / ${projetsDuPoint().length} faits</span>` : 'à faire'}</h2><button class="btn primaire" data-pp-ouvrir>${n ? 'Continuer' : 'Commencer'}</button></header></section>`;
    }
    const ps = (b.priorites || []).map(id => parId(S.projets, id)).filter(Boolean);
    if (!ps.length) return '';
    return `<section class="bloc pp-priorites"><header><h2>🎯 Priorités de la semaine</h2><button class="btn discret" data-pp-ouvrir title="Revoir le point projets">Point projets</button></header>
      <ul class="lignes">${ps.map(p => `<li class="ligne" data-pp-projet="${p.id}" role="button" tabindex="0" style="grid-template-columns:28px minmax(0,1fr)">
        <span aria-hidden="true">${emoji(point(sem, p.id)?.meteo)}</span><div><div class="titre">${tk('projets', p)}${esc(p.titre)}</div>
        <div class="meta">${p.prochaine_action ? `<span>▸ ${esc(p.prochaine_action)}</span>` : '<span>Aucune prochaine action</span>'}${p.cible ? `<span>Cible ${esc(court(p.cible))}</span>` : ''}</div></div></li>`).join('')}</ul></section>`;
  }
  function brancher(v) {
    v.querySelectorAll('[data-pp-ouvrir]').forEach(b => b.onclick = e => { e.stopPropagation(); ouvrir(); });
    v.querySelectorAll('[data-pp-projet]').forEach(el => {
      const go = () => { S.vue = 'projet'; S.projetId = el.dataset.ppProjet; rendre(); window.scrollTo(0, 0); };
      el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter') go(); };
    });
  }

  /* =====================================================================
     PAGE D’UN PROJET : « Suivi hebdo »
     ===================================================================== */
  function blocProjet(p) {
    if (!actif()) return '';
    const pts = (S.points || []).filter(x => x.projet_id === p.id).sort((a, b) => b.semaine.localeCompare(a.semaine));
    if (!pts.length) return '';
    const sem = semaine();
    const bande = [7, 6, 5, 4, 3, 2, 1, 0].map(k => { const s = plusJours(sem, -7 * k), x = point(s, p.id);
      return `<span class="pp-meteo-case m-${x?.meteo || 'aucune'}" title="Semaine du ${esc(court(s))}${x?.meteo ? ' : ' + esc(METEOS.find(m => m[0] === x.meteo)[2]) : x?.passe ? ' : passé' : ' : pas de point'}">${x?.meteo ? emoji(x.meteo) : '·'}</span>`; }).join('');
    const qui = id => parId(S.personnes, id)?.nom || '';
    return `<section class="bloc pp-suivi"><header><h2>Suivi hebdo <span class="nb">${pts.length} semaine${pts.length > 1 ? 's' : ''}</span></h2></header>
      <div style="padding:12px 14px"><div class="pp-bande">${bande}<span class="aide">← 8 semaines · cette semaine →</span></div>
      <ul class="pp-semaines">${pts.slice(0, 12).map(x => {
        const l = [
          [x.taches_faites?.length || x.avance ? 'Avancé' : '', [x.taches_faites?.join('; '), x.avance].filter(Boolean).join(' — ')],
          ['Prochaine action', x.prochaine_action || ''],
          ['Attente', x.bloquant ? `${qui(x.bloquant_qui_id)}${x.bloquant_quoi ? ` — ${x.bloquant_quoi}` : ''}` : ''],
          ['Décision', x.decision || ''],
          ['Cible', x.cible_reponse === 'nouvelle' ? `${court(x.cible_avant) || 'aucune'} → ${court(x.cible_apres)}` : x.cible_reponse === 'aucune' && x.cible_avant ? 'retirée' : ''],
          ['Statut', x.statut_apres && x.statut_apres !== x.statut_avant ? `${x.statut_avant} → ${x.statut_apres}` : ''],
        ].filter(([k, val]) => k && val);
        return `<li><div class="pp-sem-tete"><b>${esc(court(x.semaine))}</b> <span>${x.passe ? '<span class="aide">projet passé</span>' : `${emoji(x.meteo)} ${esc(METEOS.find(m => m[0] === x.meteo)?.[2] || '')}`}</span></div>
          ${l.length ? `<dl>${l.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>`).join('')}</dl>` : ''}</li>`; }).join('')}</ul></div></section>`;
  }

  // Point du lundi encore à faire cette semaine (la mêlée perso du lundi attend qu’il soit terminé).
  const aFaire = () => actif() && !fait() && projetsDuPoint().length > 0;
  return { actif, proposer, ouvrir, encartPriorites, brancher, blocProjet, aFaire };
}
