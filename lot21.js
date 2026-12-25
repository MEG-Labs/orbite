import { tk, numero, avecNumero } from './tickets.js'; // lot 22 : numéros de tickets
// ORBITE · Lot 21 : tags NFC et vérifications des objets du registre (migration supabase/migrations/20261206_registre_tags_verifications.sql).
//
//   Tag NFC        Le tag contient seulement l’adresse equipement.html?n=<numéro d’enregistrement> : AUCUN secret.
//                  La page du tag réutilise la connexion ORBITE de l’appareil (même site, même session Supabase) : la
//                  sécurité de la base (RLS « proprio tout ») décide de ce qui s’affiche. Sans connexion : rien d’utile.
//                  Écriture depuis la fiche de l’objet : Web NFC (Chrome sur Android seulement). Sur PC, Web NFC n’existe
//                  pas : un QR code ouvre ORBITE sur le téléphone, directement sur la section Tag de l’objet (#tag=NUMÉRO).
//                  La base garde la date d’écriture (tag_ecrit_le) et le n° de série de la puce (tag_numero_serie).
//   Vérifications  Table registre_verifications : ✓ Conforme ou ⚠ Problème (commentaire obligatoire), source tag ou app.
//                  La base applique tout (déclencheurs) : dernière vérification, échéance = date + fréquence de la famille
//                  (frequence_verification_jours, héritée de la famille parente), Problème → « En réparation »,
//                  Conforme sur un objet en réparation → « En service ». Un Problème crée aussi une Action d’ORBITE.
//
// Ce fichier n’importe rien : la page du tag (equipement.html) en réutilise les fonctions exportées sans charger l’app.

/* =====================================================================
   FONCTIONS PARTAGÉES (fiche dans ORBITE + page du tag)
   ===================================================================== */
// Adresses calculées depuis l’emplacement de ce fichier : https://meg-labs.github.io/orbite/… en production.
export const urlTag = numero => new URL(`equipement.html?n=${encodeURIComponent(numero)}`, import.meta.url).href;
export const urlOrbiteObjet = numero => new URL(`./#objet=${encodeURIComponent(numero)}`, import.meta.url).href;
export const urlEcrireDepuisTelephone = numero => new URL(`./#tag=${encodeURIComponent(numero)}`, import.meta.url).href;

export const RESULTATS = { conforme: '✓ Conforme', probleme: '⚠ Problème' };
export const SOURCES = { tag: 'tap sur le tag', app: 'depuis la fiche' };
export const ETATS_LIB = { en_service: 'En service', en_reserve: 'En réserve', en_reparation: 'En réparation', prete: 'Prêté', archive: 'Retiré / archivé' };

// Date du jour à Montréal (AAAA-MM-JJ), comme la base.
export const aujourdhuiMtl = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// « 3 décembre 2026 » pour une date AAAA-MM-JJ (ou le jour d’un horodatage, à Montréal).
export function dateFr(v) {
  if (!v) return '';
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v
    : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(v));
  return new Intl.DateTimeFormat('fr-CA', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso + 'T00:00:00Z'));
}
export const heureFr = v => v ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit' }).format(new Date(v)) : '';
// Écart en jours entre aujourd’hui et une date AAAA-MM-JJ (négatif = passé).
export function ecartJours(iso) {
  if (!iso) return null;
  const a = Date.parse(aujourdhuiMtl() + 'T00:00:00Z'), b = Date.parse(iso + 'T00:00:00Z');
  return Math.round((b - a) / 864e5);
}
export const plusJoursISO = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// Fréquence de vérification d’une famille : la sienne, sinon celle de la famille parente.
export function frequenceDe(familles, famille_id) {
  const f = (familles || []).find(x => x.id === famille_id); if (!f) return null;
  const p = f.parent_id ? (familles || []).find(x => x.id === f.parent_id) : null;
  return f.frequence_verification_jours || p?.frequence_verification_jours || null;
}

// Délai d’alerte « Bientôt » d’une échéance : 30 jours par défaut (RENOUVELER_AVANT_JOURS de lot15.js), ramené au tiers de
// la fréquence de vérification quand elle est plus courte (arrondi au jour supérieur, au moins 1 jour). Sans ça, un objet
// vérifié tous les 30 jours serait « Bientôt » dès sa vérification. Ex. : fréquence 30 → 10 j; 7 → 3 j; 90 ou plus → 30 j.
export const DELAI_ALERTE_DEFAUT = 30;
export const delaiAlerte = (freq, defaut = DELAI_ALERTE_DEFAUT) => freq ? Math.min(defaut, Math.max(1, Math.ceil(freq / 3))) : defaut;

// Action d’ORBITE créée pour un problème signalé. Elle arrive dans « À trier » (sans domaine) pour être classée.
export function ligneActionProbleme(o, commentaire, source) {
  return {
    titre: `⚠ ${o.numero_enregistrement} · ${o.libelle} — problème signalé`,
    type: 'Tâche', statut: 'À faire', priorite: 2, hors_projet: true,
    reference_externe: o.numero_enregistrement,
    probleme_signale: commentaire,
    emplacement: o.localisation || null,
    demande_recue_le: aujourdhuiMtl(),
    notes: `Signalé ${source === 'tag' ? 'au tap du tag NFC' : 'depuis la fiche du registre'} le ${dateFr(aujourdhuiMtl())}.\nFiche : ${urlTag(o.numero_enregistrement)}`,
  };
}

// Enregistre une vérification (et, pour un problème, l’Action liée). La base met l’objet à jour.
// Renvoie { verif, action, objet, erreur, avertissement } ; objet = la ligne de l’objet relue après la mise à jour.
export async function enregistrerVerification(sb, o, { resultat, commentaire = '', source = 'app' }) {
  commentaire = (commentaire || '').trim();
  if (resultat === 'probleme' && !commentaire) return { erreur: 'Décris le problème en quelques mots.' };
  let action = null, avertissement = '';
  if (resultat === 'probleme') {
    const ra = await sb.from('actions').insert(ligneActionProbleme(o, commentaire, source)).select('*').single();
    if (ra.error) avertissement = `Vérification enregistrée, mais l’Action n’a pas pu être créée : ${ra.error.message}`;
    else action = ra.data;
  }
  const rv = await sb.from('registre_verifications')
    .insert({ objet_id: o.id, resultat, commentaire: commentaire || null, source, action_id: action?.id || null })
    .select('*').single();
  if (rv.error) {
    // Pas d’Action orpheline : si la vérification est refusée, l’Action qui vient d’être créée est retirée.
    if (action) await sb.from('actions').delete().eq('id', action.id);
    return { erreur: messageErreurVerif(rv.error) };
  }
  const ro = await sb.from('registre_objets').select('*').eq('id', o.id).single();
  return { verif: rv.data, action, objet: ro.error ? null : ro.data, avertissement };
}
export function messageErreurVerif(e) {
  const m = e?.message || '';
  if (/archiv/i.test(m)) return 'Cet objet est retiré / archivé : il ne se vérifie plus.';
  if (/probleme_decrit/.test(m)) return 'Décris le problème en quelques mots.';
  if (/registre_verifications/.test(m) && /does not exist|n’existe pas|not find/i.test(m)) return 'La migration 20261206_registre_tags_verifications.sql n’a pas encore été exécutée dans Supabase.';
  return 'Échec : ' + m;
}

/* =====================================================================
   INTÉGRATION DANS LE REGISTRE (lot17.js)
   ===================================================================== */
export function installerLot21(c) {
  const { sb, S, esc, toast, parId } = c;
  // Actif seulement si la migration 20261206 est faite (la table des vérifications a pu être lue).
  const actif = () => Array.isArray(S.regVerifs);
  const nfcDispo = () => typeof window !== 'undefined' && 'NDEFReader' in window;
  const verrouDispo = () => nfcDispo() && 'makeReadOnly' in NDEFReader.prototype;
  const verifsDe = o => (S.regVerifs || []).filter(v => v.objet_id === o.id)
    .sort((a, b) => String(b.date_verification).localeCompare(String(a.date_verification)) || String(b.cree_le).localeCompare(String(a.cree_le)));

  /* ---------- Section « Tag NFC » de la fiche ---------- */
  function etatTag(o) {
    if (!o.tag_ecrit_le) return '<span class="aide">Aucun tag écrit pour cet objet.</span>';
    return `🏷 Tag écrit le <b>${esc(dateFr(o.tag_ecrit_le))}</b> à ${esc(heureFr(o.tag_ecrit_le))}${o.tag_numero_serie ? ` · puce <span class="reg-num">${esc(o.tag_numero_serie)}</span>` : ' · n° de puce non lu'}`;
  }
  function sectionTag(o) {
    if (!actif() || !o.id) return '';
    const archive = o.etat === 'archive';
    return `<p class="section-fiche">Tag NFC</p>
      <div class="champ large reg-tag">
        <p class="reg-tag-etat" data-tag-etat>${etatTag(o)}</p>
        <div class="reg-tag-url"><span class="aide">Adresse écrite sur le tag (aucun secret) :</span> <code data-tag-url>${esc(urlTag(o.numero_enregistrement))}</code></div>
        ${archive ? '<p class="aide">Objet retiré / archivé : on n’écrit plus de tag pour lui.</p>' : `
        <div class="reg-tag-boutons">
          ${nfcDispo() ? `<button type="button" class="btn primaire" data-tag-ecrire>📡 ${o.tag_ecrit_le ? 'Réécrire le tag' : 'Écrire le tag'}</button>` : ''}
          <button type="button" class="btn ${nfcDispo() ? '' : 'primaire'}" data-tag-qr>▦ Écrire depuis mon téléphone</button>
          <button type="button" class="btn" data-tag-copier>Copier l’adresse</button>
          <a class="btn" href="${esc(urlTag(o.numero_enregistrement))}" target="_blank" rel="noopener">Tester ↗</a>
          ${o.tag_ecrit_le ? '<button type="button" class="btn discret" data-tag-oublier title="Le tag est perdu ou retiré de l’objet">Tag retiré…</button>' : ''}
        </div>
        ${verrouDispo() ? `<label class="case-mini"><input type="checkbox" data-tag-verrou> Verrouiller le tag après l’écriture (lecture seule, <b>irréversible</b> : il ne pourra plus jamais être réécrit)</label>` : ''}
        ${nfcDispo() ? '' : '<p class="aide">Cet appareil ne peut pas écrire de tag (Web NFC existe seulement dans Chrome sur Android). « Écrire depuis mon téléphone » affiche un QR code : scanne-le avec le téléphone, ORBITE s’ouvre sur cette section, puis touche « Écrire le tag ».</p>'}
        <div class="reg-tag-qr" data-tag-qr-zone hidden></div>
        <div class="reg-tag-statut" data-tag-statut role="status" aria-live="polite" hidden></div>`}
      </div>`;
  }

  function brancherTag(d, o, signaler) {
    const zone = d.querySelector('.reg-tag'); if (!zone) return;
    const statut = (type, html) => { const s = zone.querySelector('[data-tag-statut]'); if (!s) return; s.hidden = !html; s.className = `reg-tag-statut ${type}`; s.innerHTML = html || ''; };
    const url = urlTag(o.numero_enregistrement);

    zone.querySelector('[data-tag-copier]')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(url); toast('Adresse copiée'); }
      catch { statut('info', `Copie impossible ici : sélectionne l’adresse ci-dessus.`); }
    });

    // PC : QR code qui ouvre ORBITE sur le téléphone, directement sur la section Tag de cet objet.
    zone.querySelector('[data-tag-qr]')?.addEventListener('click', async () => {
      const q = zone.querySelector('[data-tag-qr-zone]');
      if (!q.hidden) { q.hidden = true; return; }
      try {
        const { default: qrcode } = await import('./qrcode-lib.js');
        const lien = urlEcrireDepuisTelephone(o.numero_enregistrement);
        const qr = qrcode(0, 'M'); qr.addData(lien); qr.make();
        q.innerHTML = `<div class="reg-qr-image">${qr.createSvgTag({ cellSize: 5, margin: 4, scalable: true })}</div>
          <ol class="reg-qr-etapes"><li>Scanne ce code avec l’appareil photo du téléphone Android.</li>
          <li>ORBITE s’ouvre dans Chrome sur la fiche <b class="reg-num">${esc(o.numero_enregistrement)}</b>, section Tag NFC (connecte-toi si on te le demande).</li>
          <li>Touche <b>📡 Écrire le tag</b>, puis colle le tag au dos du téléphone jusqu’au message vert.</li></ol>
          <p class="aide">Lien du QR : <code>${esc(lien)}</code></p>`;
        q.hidden = false;
      } catch (e) { statut('err', 'QR code impossible à créer : ' + esc(e.message || e)); }
    });

    // Tag perdu ou retiré : on efface la trace (l’objet redevient « sans tag »).
    zone.querySelector('[data-tag-oublier]')?.addEventListener('click', async e => {
      const b = e.currentTarget;
      if (b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Confirmer : plus de tag sur cet objet'; return; }
      const r = await sb.from('registre_objets').update({ tag_ecrit_le: null, tag_numero_serie: null }).eq('id', o.id).select('*').single();
      if (r.error) return statut('err', 'Échec : ' + esc(r.error.message));
      Object.assign(o, r.data); majObjetLocal(r.data); signaler();
      zone.querySelector('[data-tag-etat]').innerHTML = etatTag(o); b.remove(); toast('Objet marqué sans tag');
    });

    // Android : écriture Web NFC. Le scan démarre AVANT l’écriture : à l’approche du tag, Chrome fournit son n° de série
    // (événement « reading », contenu d’avant) et écrit la nouvelle adresse. L’écriture remplace tout le contenu du tag.
    const bEcrire = zone.querySelector('[data-tag-ecrire]');
    let enCours = null;
    bEcrire?.addEventListener('click', async () => {
      if (enCours) { enCours.abort(); return; } // 2e clic = annuler
      if (location.protocol !== 'https:') return statut('err', 'Écriture refusée : ORBITE doit être ouvert en https (adresse publiée), sinon le tag pointerait vers une adresse locale.');
      const verrou = zone.querySelector('[data-tag-verrou]')?.checked;
      const ac = new AbortController(); enCours = ac;
      const libelleBouton = bEcrire.textContent; bEcrire.textContent = '✕ Annuler';
      statut('attente', '📡 <b>Approche le tag du dos du téléphone…</b><br>Garde-le immobile jusqu’au message vert (sans coque épaisse entre les deux; sur du métal, il faut un tag « on-metal »).');
      let serie = null;
      const ndef = new NDEFReader();
      try {
        ndef.onreading = ev => { serie = ev.serialNumber || serie; };
        ndef.onreadingerror = () => { }; // tag vierge ou illisible : sans effet sur l’écriture
        await ndef.scan({ signal: ac.signal }).catch(() => { }); // lecture refusée = pas de n° de série, l’écriture continue
        await ndef.write({ records: [{ recordType: 'url', data: url }] }, { overwrite: true, signal: ac.signal });
        await new Promise(r => setTimeout(r, 400)); // laisse arriver l’événement de lecture
        if (verrou) {
          statut('attente', '🔒 Adresse écrite. <b>Garde le tag en place</b> : verrouillage…');
          await ndef.makeReadOnly({ signal: ac.signal });
        }
        const r = await sb.from('registre_objets').update({ tag_ecrit_le: new Date().toISOString(), tag_numero_serie: serie ? serie.toLowerCase() : null }).eq('id', o.id).select('*').single();
        if (r.error) statut('err', `Le tag est écrit, mais ORBITE n’a pas pu le noter : ${esc(r.error.message)}. Réessaie (le tag peut être réécrit${verrou ? ', sauf s’il est verrouillé' : ''}).`);
        else {
          Object.assign(o, r.data); majObjetLocal(r.data); signaler();
          zone.querySelector('[data-tag-etat]').innerHTML = etatTag(o);
          statut('ok', `✓ <b>Tag écrit : ${esc(o.numero_enregistrement)}</b>${verrou ? ' · verrouillé' : ''}${serie ? '' : '<br>N° de puce non lu (sans importance pour le fonctionnement).'}<br>Colle-le sur l’objet, puis fais un tap de contrôle : la fiche doit s’ouvrir.`);
          toast('Tag écrit');
        }
      } catch (e) {
        if (e?.name === 'AbortError') statut('info', 'Écriture annulée.');
        else if (e?.name === 'NotAllowedError') statut('err', '✕ Permission NFC refusée. Autorise le NFC pour ce site (cadenas de la barre d’adresse › Autorisations), puis réessaie.');
        else if (e?.name === 'NotSupportedError') statut('err', '✕ NFC désactivé ou absent : active le NFC dans les réglages Android, puis réessaie.');
        else statut('err', `✕ Écriture échouée : ${esc(e?.message || e)}<br>Réessaie en gardant le tag immobile contre le téléphone. Si l’adresse ne tient pas, prends un tag NTAG215 ou 216.`);
      } finally {
        ac.abort(); enCours = null; bEcrire.textContent = o.tag_ecrit_le ? '📡 Réécrire le tag' : libelleBouton;
      }
    });
  }

  /* ---------- Section « Vérifications » de la fiche ---------- */
  function ligneVerif(v) {
    const act = v.action_id ? parId(S.actions || [], v.action_id) : null;
    return `<li class="reg-verif ${v.resultat}">
      <span class="reg-verif-res">${RESULTATS[v.resultat] || esc(v.resultat)}</span>
      <span>${esc(dateFr(v.date_verification))} <span class="aide">· ${esc(SOURCES[v.source] || v.source)}${v.cree_le ? ` à ${esc(heureFr(v.cree_le))}` : ''}</span></span>
      ${v.commentaire ? `<span class="reg-verif-com">${esc(v.commentaire)}</span>` : ''}
      ${act ? `<button type="button" class="btn discret" data-verif-action="${act.id}">${esc(numero('actions', act) || 'Action')} · ${esc(act.statut)} ↗</button>` : v.action_id ? '<span class="aide">Action supprimée</span>' : ''}</li>`;
  }
  function sectionVerifs(o, famille_id) {
    if (!actif() || !o.id) return '';
    const l = verifsDe(o), freq = frequenceDe(S.regFamilles, famille_id || o.famille_id);
    const archive = o.etat === 'archive';
    return `<p class="section-fiche">Vérifications</p>
      <div class="champ large reg-verifs">
        <p class="aide">${freq ? `Fréquence de la famille : tous les <b>${freq} jours</b>. Une vérification conforme met l’échéance au ${esc(dateFr(plusJoursISO(aujourdhuiMtl(), freq)))} (si faite aujourd’hui).` : 'Aucune fréquence réglée pour cette famille (Réglages › Registre) : l’échéance ne bouge pas toute seule.'}</p>
        ${archive ? '<p class="aide">Objet retiré / archivé : il ne se vérifie plus.</p>' : `
        <div class="reg-verif-boutons">
          <button type="button" class="btn primaire" data-verif="conforme">✓ Conforme aujourd’hui</button>
          <button type="button" class="btn" data-verif-probleme>⚠ Signaler un problème</button>
        </div>
        <div class="reg-verif-probleme" hidden>
          <textarea rows="3" maxlength="1000" data-verif-com placeholder="Ce qui ne va pas (obligatoire). Ex. : anse fissurée, ne ferme plus." aria-label="Description du problème"></textarea>
          <div class="reg-verif-boutons"><button type="button" class="btn primaire" data-verif="probleme">Enregistrer le problème et créer l’Action</button>
          <button type="button" class="btn discret" data-verif-annuler>Annuler</button></div>
          <p class="aide">L’objet passera « En réparation ». Une vérification conforme plus tard le remettra « En service ».</p>
        </div>`}
        <div class="reg-tag-statut" data-verif-statut role="status" aria-live="polite" hidden></div>
        <ul class="reg-verifs-liste" data-verif-liste>${l.slice(0, 20).map(ligneVerif).join('') || '<li class="aide">Aucune vérification enregistrée.</li>'}</ul>
        ${l.length > 20 ? `<p class="aide">… et ${l.length - 20} vérification${l.length - 20 > 1 ? 's' : ''} plus ancienne${l.length - 20 > 1 ? 's' : ''} (dans le .txt et l’impression).</p>` : ''}
      </div>`;
  }

  // majFormulaire(objet) : remet dans le formulaire ouvert les valeurs que la base vient de changer (dates, état).
  function brancherVerifs(d, o, { majFormulaire, signaler, ouvrirAction }) {
    const zone = d.querySelector('.reg-verifs'); if (!zone) return;
    const statut = (type, html) => { const s = zone.querySelector('[data-verif-statut]'); s.hidden = !html; s.className = `reg-tag-statut ${type}`; s.innerHTML = html || ''; };
    const boite = zone.querySelector('.reg-verif-probleme'), com = zone.querySelector('[data-verif-com]');
    const brancherListe = () => zone.querySelectorAll('[data-verif-action]').forEach(b => b.onclick = () => {
      const a = parId(S.actions || [], b.dataset.verifAction); if (a && ouvrirAction) { d.close(); ouvrirAction(a); }
    });
    brancherListe();
    zone.querySelector('[data-verif-probleme]')?.addEventListener('click', () => { boite.hidden = false; com.focus(); });
    zone.querySelector('[data-verif-annuler]')?.addEventListener('click', () => { boite.hidden = true; com.value = ''; });
    zone.querySelectorAll('[data-verif]').forEach(b => b.addEventListener('click', async () => {
      const resultat = b.dataset.verif;
      if (resultat === 'probleme' && !com.value.trim()) { statut('err', 'Décris le problème en quelques mots.'); com.focus(); return; }
      zone.querySelectorAll('[data-verif]').forEach(x => x.disabled = true);
      statut('attente', 'Enregistrement…');
      const r = await enregistrerVerification(sb, o, { resultat, commentaire: resultat === 'probleme' ? com.value : '', source: 'app' });
      zone.querySelectorAll('[data-verif]').forEach(x => x.disabled = false);
      if (r.erreur) return statut('err', esc(r.erreur));
      S.regVerifs.push(r.verif);
      if (r.action) (S.actions || (S.actions = [])).push(r.action);
      if (r.objet) { Object.assign(o, r.objet); majObjetLocal(r.objet); majFormulaire?.(r.objet); }
      signaler();
      boite.hidden = true; com.value = '';
      zone.querySelector('[data-verif-liste]').innerHTML = verifsDe(o).slice(0, 20).map(ligneVerif).join('');
      brancherListe();
      const ech = o.date_echeance ? ` Échéance : ${esc(dateFr(o.date_echeance))}.` : '';
      statut(r.avertissement ? 'err' : 'ok', resultat === 'conforme'
        ? `✓ Vérification conforme enregistrée.${ech} État : ${esc(ETATS_LIB[o.etat] || o.etat)}.`
        : `⚠ Problème enregistré. L’objet est « En réparation »${r.action ? ` et l’Action${numero('actions', r.action) ? ' ' + esc(numero('actions', r.action)) : ''} est créée (dans « À trier »)` : ''}.${r.avertissement ? '<br>' + esc(r.avertissement) : ''}`);
      toast(resultat === 'conforme' ? 'Vérification enregistrée' : 'Problème enregistré');
    }));
  }

  // La liste du registre (S.regObjets) suit les changements faits depuis la fiche, sans tout recharger.
  function majObjetLocal(ligne) {
    const i = (S.regObjets || []).findIndex(x => x.id === ligne.id);
    if (i >= 0) S.regObjets[i] = { ...S.regObjets[i], ...ligne };
  }

  /* ---------- Réglages › Registre : fréquence de vérification de la famille ---------- */
  function champFrequence(f, pa) {
    if (!actif()) return '';
    const herite = pa?.frequence_verification_jours;
    return `<label class="champ"><span>Fréquence de vérification (jours)</span><input type="number" name="frequence_verification_jours" min="1" max="3650" step="1" inputmode="numeric" value="${esc(f.frequence_verification_jours ?? '')}" placeholder="${herite ? `${herite} (hérité de ${esc(pa.nom)})` : 'Aucune'}">
      <small class="aide">Ex. 30 = vérifier tous les 30 jours. Une vérification conforme met l’échéance à sa date + ce nombre de jours. L’alerte « Bientôt » commence au tiers de la fréquence avant l’échéance (30 → 10 j avant), au plus ${DELAI_ALERTE_DEFAUT} j. ${pa ? 'Vide = celle de la famille parente.' : 'Vide = pas d’échéance automatique.'}</small></label>`;
  }
  function lireFrequence(fd) {
    if (!actif()) return {};
    const v = (fd.get('frequence_verification_jours') || '').toString().trim();
    if (v === '') return { frequence_verification_jours: null };
    const n = Math.round(+v);
    return Number.isFinite(n) && n >= 1 && n <= 3650 ? { frequence_verification_jours: n } : { erreur: 'Fréquence de vérification : un nombre de jours entre 1 et 3650.' };
  }

  /* ---------- Liste du registre ---------- */
  const enteteTag = () => actif() ? '<th class="opt" title="Tag NFC écrit">🏷</th>' : '';
  const celluleTag = o => actif() ? `<td class="opt" title="${o.tag_ecrit_le ? `Tag écrit le ${esc(dateFr(o.tag_ecrit_le))}` : 'Sans tag'}">${o.tag_ecrit_le ? '🏷' : ''}</td>` : '';
  const filtreTag = (f, opt) => actif() ? `<select id="regTag" aria-label="Tag NFC">${opt('', 'Avec ou sans tag', f.tag)}${opt('avec', 'Avec tag NFC', f.tag)}${opt('sans', 'Sans tag NFC', f.tag)}</select>` : '';
  const passeFiltreTag = (o, f) => !f.tag || (f.tag === 'avec' ? !!o.tag_ecrit_le : !o.tag_ecrit_le);

  /* ---------- Export .txt et impression ---------- */
  const ligneTagTexte = o => actif() ? [['Tag NFC', o.tag_ecrit_le ? `écrit le ${dateFr(o.tag_ecrit_le)}${o.tag_numero_serie ? ` (puce ${o.tag_numero_serie})` : ''}` : 'aucun']] : [];
  const verifsTexte = o => actif() ? verifsDe(o).map(v => `${dateFr(v.date_verification)} — ${v.resultat === 'conforme' ? 'Conforme' : 'Problème'} (${SOURCES[v.source] || v.source})${v.commentaire ? ` : ${v.commentaire}` : ''}`) : [];

  return { actif, sectionTag, brancherTag, sectionVerifs, brancherVerifs, champFrequence, lireFrequence, enteteTag, celluleTag, filtreTag, passeFiltreTag, ligneTagTexte, verifsTexte };
}
