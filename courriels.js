// ORBITE · Lot 44 : courriels d’étape du déploiement + annuaire des plants
// (migration supabase/migrations/20261218_courriels_etapes.sql).
//
//   Annuaire des plants  commun à tous les projets : un plant = numéro + nom; ses contacts = rôle, nom, courriel.
//                        Lien avec les sites d’un projet par le numéro (sans tenir compte des majuscules ni des espaces).
//                        « Coller depuis Excel » : Numéro ⇥ Rôle ⇥ Nom ⇥ Courriel (⇥ Nom du plant, facultatif).
//   Modèle par étape     dans « Étapes… » : objet, texte (**gras**, _italique_, listes « - »), Cc fixes, rôles visés,
//                        variables {projet} {numero_projet} {etape} {vague} {date_cible} {plants} {tableau_plants} {date} {signature}.
//                        « Copier les modèles d’un autre projet » : par libellé d’étape identique.
//   Courriel d’étape     bouton ✉ (en-tête de vague, ligne de site, fiche de site) : UN courriel groupé pour les plants cochés;
//                        tous leurs contacts en À (rôles hors filtre décochés). Deux façons d’ouvrir Outlook :
//                          • « Ouvrir dans Outlook (.eml) » : brouillon téléchargé (X-Unsent: 1, corps HTML seulement,
//                            le seul format que le nouvel Outlook garde en mode rédaction);
//                          • « Copier + nouveau courriel » : texte mis en forme copié + lien mailto (À, Cc, objet) → Ctrl+V.
//   Au retour            bandeau « Envoyé ? » en haut de l’onglet Déploiement (gardé sur l’appareil jusqu’à la réponse) :
//                        « Cocher l’étape » la coche pour les plants du courriel (ou leurs vagues si l’étape est par vague).
//
//   Sans la migration, actif() est faux : aucun bouton, aucun modèle.
import { numero } from './tickets.js';

const VARS = [
  ['projet', 'titre du projet'], ['numero_projet', 'ex. PRJ-2026-015'], ['etape', 'libellé de l’étape'], ['vague', 'vague(s) des plants'],
  ['date_cible', 'date(s) cible des vagues'], ['plants', '« 32 Drummondville, 45 Victoriaville et 51 Sherbrooke »'],
  ['tableau_plants', 'tableau Numéro | Plant | Statut (seul sur sa ligne)'], ['date', 'date du jour'], ['signature', 'réglage « Signature des courriels »']];
const CLE_ATTENTE = 'orbite-dp-courriel';
const norm = x => (x ?? '').toString().trim().toLowerCase();
const listeAdresses = t => (t || '').split(/[;,\s]+/).map(x => x.trim()).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
const joinFr = l => l.length < 2 ? (l[0] || '') : `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}`;

export function installerCourriels(c) {
  const { sb, S, esc, toast, parId, dialogue, rafraichir, aujourdhui, jourDate, jourLong, D } = c;
  const rendre = () => c.rendre();
  const actif = () => Array.isArray(S.plants) && Array.isArray(S.plantsContacts) && Array.isArray(S.depEtapes);
  const aModele = e => !!e && !e.auto && !!((e.courriel_corps || '').trim() || (e.courriel_objet || '').trim());
  const etapesModele = pid => D.etapes(pid).filter(aModele);
  const plantDe = num => S.plants.find(x => norm(x.numero) === norm(num)) || null;
  const contactsPlant = pl => pl ? S.plantsContacts.filter(x => x.plant_id === pl.id).sort((a, b) => (a.role || '~').localeCompare(b.role || '~', 'fr') || (a.nom || '').localeCompare(b.nom || '', 'fr')) : [];
  const contactsSite = s => contactsPlant(plantDe(s.numero));
  const signature = () => S.reglages?.find(r => r.cle === 'courriel_signature')?.valeur || '';
  const roles = () => [...new Set(S.plantsContacts.map(x => (x.role || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const messageErreur = e => {
    const m = (e?.message || String(e)).replace(/^.*?ERROR:\s*/, '');
    return /annuaire_plants_numero_u/.test(m) ? 'ce numéro de plant existe déjà.' : /annuaire_contacts_u/.test(m) ? 'ce courriel existe déjà pour ce plant.'
      : /annuaire_contacts_courriel/.test(m) ? 'adresse courriel invalide.' : m;
  };

  /* ================= Texte du courriel ================= */
  function variables(p, e, ss) {
    const vs = [...new Set(ss.map(s => s.vague_id).filter(Boolean))].map(id => parId(S.depVagues, id)).filter(Boolean);
    const cibles = [...new Set(vs.map(v => v.cible).filter(Boolean))].sort();
    return {
      projet: p.titre || '', numero_projet: numero('projets', p) || p.numero_dossier || '', etape: e?.libelle || '',
      vague: joinFr(vs.map(v => v.nom)), date_cible: joinFr(cibles.map(jourDate)), plants: joinFr(ss.map(s => `${s.numero} ${s.nom}`)),
      date: jourLong ? jourLong(aujourdhui()) : jourDate(aujourdhui()), signature: signature(),
    };
  }
  // Objet : variables remplacées, texte brut.
  const remplir = (t, v) => (t || '').replace(/\{([a-z_]+)\}/g, (m, k) => k === 'tableau_plants' ? '' : k in v ? v[k] : m).replace(/\s+/g, ' ').trim();
  // Corps : HTML (pour Outlook) et texte brut (repli), à partir du même modèle.
  function corps(t, v, ss) {
    const STAT = { a_faire: 'À faire', en_deploiement: 'En déploiement', deploye: 'Déployé', na: 'Non applicable' };
    const cellule = x => `<td style="border:1px solid #bbb;padding:3px 10px">${esc(x)}</td>`;
    const tableHtml = `<table style="border-collapse:collapse;margin:4px 0 12px;font-size:10.5pt"><tr>${['Numéro', 'Plant', 'Statut'].map(h => `<th style="border:1px solid #bbb;padding:3px 10px;background:#eee;text-align:left">${h}</th>`).join('')}</tr>${ss.map(s => `<tr>${cellule(s.numero)}${cellule(s.nom)}${cellule(STAT[s.statut] || '')}</tr>`).join('')}</table>`;
    const tableTxt = ss.map(s => `  ${s.numero} — ${s.nom} — ${STAT[s.statut] || ''}`).join('\n');
    const jetons = [];
    const jeton = val => { jetons.push(val); return `\u0001${jetons.length - 1}\u0002`; };
    const inline = l => esc(l).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(«])_([^_\n]+?)_(?=[\s.,;:!?)»]|$)/g, '$1<i>$2</i>');
    const blocs = []; let para = [], liste = [];
    const fermerPara = () => { if (para.length) blocs.push(`<p style="margin:0 0 11px">${para.join('<br>')}</p>`); para = []; };
    const fermerListe = () => { if (liste.length) blocs.push(`<ul style="margin:0 0 11px;padding-left:22px">${liste.map(x => `<li>${x}</li>`).join('')}</ul>`); liste = []; };
    const lignesTxt = [];
    for (const brute of (t || '').replace(/\r/g, '').split('\n')) {
      if (brute.trim() === '{tableau_plants}') { fermerPara(); fermerListe(); blocs.push(tableHtml); lignesTxt.push(tableTxt); continue; }
      // Variables → jetons (leur valeur n’est pas interprétée comme du gras/italique); signature : retours de ligne gardés.
      const l = brute.replace(/\{([a-z_]+)\}/g, (m, k) => k === 'tableau_plants' ? '' : k in v ? jeton(v[k]) : m);
      const txt = l.replace(/\u0001(\d+)\u0002/g, (m, i) => jetons[+i]).replace(/\*\*(.+?)\*\*/g, '$1').replace(/(^|[\s(«])_([^_\n]+?)_(?=[\s.,;:!?)»]|$)/g, '$1$2');
      lignesTxt.push(txt);
      const h = inline(l).replace(/\u0001(\d+)\u0002/g, (m, i) => esc(jetons[+i]).replace(/\n/g, '<br>'));
      if (!l.trim()) { fermerPara(); fermerListe(); continue; }
      const m = l.match(/^\s*[-•]\s+(.*)$/);
      if (m) { fermerPara(); liste.push(h.replace(/^\s*[-•]\s+/, '')); } else { fermerListe(); para.push(h); }
    }
    fermerPara(); fermerListe();
    return { html: `<html><head><meta charset="utf-8"></head><body style="font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#222">${blocs.join('\n')}</body></html>`, apercu: blocs.join(''), texte: lignesTxt.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
  }

  /* ================= Ouvrir Outlook ================= */
  const b64 = str => { const o = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < o.length; i += 0x8000) s += String.fromCharCode(...o.subarray(i, i + 0x8000)); return btoa(s); };
  const entete = t => /^[\x20-\x7e]*$/.test(t) ? t : `=?UTF-8?B?${b64(t)}?=`;
  function eml({ a, cc, objet, html }) {
    return ['X-Unsent: 1', `To: ${a.join(', ')}`, ...(cc.length ? [`Cc: ${cc.join(', ')}`] : []), `Subject: ${entete(objet)}`, 'MIME-Version: 1.0',
      'Content-Type: text/html; charset="utf-8"', 'Content-Transfer-Encoding: base64', '', b64(html).replace(/.{1,76}/g, '$&\r\n')].join('\r\n');
  }
  function telecharger(texte, nom) {
    const url = URL.createObjectURL(new Blob([texte], { type: 'message/rfc822' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: nom });
    // Dans la fenêtre ouverte s’il y en a une (hors d’elle, le lien est inerte et le nom du fichier est perdu).
    ([...document.querySelectorAll('dialog[open]')].pop() || document.body).appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  // Nom de fichier en ASCII (lettres, chiffres, espaces, . _ -) : un accent ou un tiret long fait perdre le nom dans certains navigateurs.
  const nomFichier = (e, objet) => `${(objet || e.libelle || 'Courriel').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2013\u2014]/g, '-')
    .replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Courriel'}.eml`;
  async function copierEtMailto({ a, cc, objet, html, texte }) {
    let ok = false;
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([texte], { type: 'text/plain' }) })]); ok = true; }
    catch { try { await navigator.clipboard.writeText(texte); ok = true; } catch { } }
    const lien = `mailto:${a.map(encodeURIComponent).join(',')}?${cc.length ? `cc=${cc.map(encodeURIComponent).join(',')}&` : ''}subject=${encodeURIComponent(objet)}`;
    if (lien.length > 1900) toast('Attention : beaucoup d’adresses, Outlook pourrait en couper. Vérifie les destinataires.');
    location.href = lien;
    toast(ok ? 'Texte copié : dans le nouveau courriel, fais Ctrl+V' : 'Copie impossible : utilise « Ouvrir dans Outlook (.eml) »');
  }

  /* ================= En attente de réponse (« Envoyé ? ») ================= */
  const lireAttente = () => { try { return JSON.parse(localStorage.getItem(CLE_ATTENTE) || 'null'); } catch { return null; } };
  const ecrireAttente = x => { try { x ? localStorage.setItem(CLE_ATTENTE, JSON.stringify(x)) : localStorage.removeItem(CLE_ATTENTE); } catch { } };
  function bandeau(p) {
    const x = lireAttente(); if (!actif() || !x || x.projet_id !== p.id) return '';
    const e = parId(S.depEtapes, x.etape_id);
    const ou = x.vague ? `pour <b>${esc(x.vague)}</b> (${x.site_ids.length} plant${x.site_ids.length > 1 ? 's' : ''})` : `pour ${x.site_ids.length} plant${x.site_ids.length > 1 ? 's' : ''}`;
    return `<div class="bloc signal gp-bandeau dp-attente"><div>✉ Courriel « <b>${esc(e?.libelle || 'étape supprimée')}</b> » ouvert ${ou}. <b>Envoyé ?</b>
        <div class="aide">${esc(x.objet || '')}</div></div>
      <div class="gp-boutons"><label class="aide">Fait le <input type="date" data-dp-courriel-le value="${esc(aujourdhui())}"></label>
        ${e ? '<button type="button" class="btn primaire" data-dp="courriel-cocher">Cocher l’étape</button>' : ''}<button type="button" class="btn" data-dp="courriel-pas">Pas encore</button>
        ${x.eml ? '<button type="button" class="btn discret" data-dp="courriel-rouvrir">Rouvrir le brouillon</button>' : ''}</div></div>`;
  }
  async function cocherAttente(v) {
    const x = lireAttente(); if (!x) return;
    const e = parId(S.depEtapes, x.etape_id); if (!e) { ecrireAttente(null); return rendre(); }
    const le = v.querySelector('[data-dp-courriel-le]')?.value || aujourdhui();
    const ss = x.site_ids.map(id => parId(S.depSites, id)).filter(s => s && s.statut !== 'na');
    const valeur = e.champ ? null : `Courriel : ${x.objet || e.libelle}`.slice(0, 200);
    let n = 0, sansVague = 0; const erreurs = [];
    if (e.portee === 'vague') {
      sansVague = ss.filter(s => !s.vague_id).length;
      for (const vid of new Set(ss.map(s => s.vague_id).filter(Boolean))) {
        if (S.depCoches.some(k => k.etape_id === e.id && k.vague_id === vid)) continue;
        const err = await D.appliquerCoche({ etape: e, vagueId: vid, fait: true, le, valeur }); if (err) erreurs.push(err); else n++;
      }
    } else {
      for (const s of ss) {
        if (S.depCoches.some(k => k.etape_id === e.id && k.site_id === s.id)) continue;
        const err = await D.appliquerCoche({ etape: e, site: s, fait: true, le, valeur }); if (err) erreurs.push(err); else n++;
      }
    }
    ecrireAttente(null);
    toast(erreurs.length ? `Échec en partie : ${D.messageErreur(erreurs[0])}` : `« ${e.libelle} » cochée${e.portee === 'vague' ? ` pour ${n} vague${n > 1 ? 's' : ''}` : ` pour ${n} plant${n > 1 ? 's' : ''}`}${n ? '' : ' (déjà faite)'}${sansVague ? ` · ${sansVague} plant${sansVague > 1 ? 's' : ''} sans vague non coché${sansVague > 1 ? 's' : ''}` : ''}`);
    await rafraichir();
  }
  const handlers = v => ({
    'courriel-cocher': () => cocherAttente(v),
    'courriel-pas': () => { ecrireAttente(null); toast('D’accord : l’étape n’est pas cochée.'); rendre(); },
    'courriel-rouvrir': () => { const x = lireAttente(); if (x?.eml) telecharger(x.eml, x.fichier || 'Courriel.eml'); },
  });

  /* ================= Fenêtre « Courriel d’étape » ================= */
  // depart : { etapeId, vagueId, siteIds } — siteIds = plants cochés au départ (depuis une ligne ou une fiche de site).
  function ouvrirCourriel(p, depart = {}) {
    if (!actif()) return;
    const es = etapesModele(p.id);
    if (!es.length) return toast('Aucune étape n’a de modèle de courriel : ouvre « Étapes… » et remplis « Modèle de courriel ».');
    const vs = D.vagues(p.id), tous = D.sites(p.id).filter(s => s.statut !== 'na');
    let e = parId(es, depart.etapeId) || es[0];
    let source = depart.vagueId || (depart.siteIds?.length === 1 ? parId(S.depSites, depart.siteIds[0])?.vague_id : null) || 'tous';
    if (source !== 'tous' && !vs.some(v => v.id === source)) source = 'tous';
    const coches = new Set(), decoches = new Set(); // sites cochés; contacts décochés à la main (id)
    let objetModifie = false, texte = e.courriel_corps || '';
    const sitesSource = () => source === 'tous' ? tous : tous.filter(s => s.vague_id === source);
    const faite = s => !!D.cocheDe(s, e);
    function precocher() {
      coches.clear();
      if (depart.siteIds?.length) depart.siteIds.forEach(id => { const s = parId(S.depSites, id); if (s && contactsSite(s).length) coches.add(id); });
      else sitesSource().filter(s => !faite(s) && contactsSite(s).length).forEach(s => coches.add(s.id));
    }
    precocher();
    const rolesVises = () => (e.courriel_roles || '').split(',').map(norm).filter(Boolean);
    const vise = k => { const r = rolesVises(); return !r.length || r.includes(norm(k.role)); };
    const choisis = () => sitesSource().filter(s => coches.has(s.id)).concat(depart.siteIds ? tous.filter(s => coches.has(s.id) && !sitesSource().includes(s)) : []);

    const d = dialogue(`<form>
      <div class="tete-d"><h2>Courriel d’étape · ${esc(p.titre)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps ce-corps">
        <label class="champ"><span>Étape</span><select name="etape">${es.map(x => `<option value="${x.id}" ${x.id === e.id ? 'selected' : ''}>${esc(x.libelle)}${x.portee === 'vague' ? ' (une fois pour la vague)' : ''}</option>`).join('')}</select></label>
        <label class="champ"><span>Plants proposés</span><select name="source"><option value="tous">Tous les sites du projet (${tous.length})</option>${vs.map(v => `<option value="${v.id}" ${v.id === source ? 'selected' : ''}>${esc(v.nom)} (${tous.filter(s => s.vague_id === v.id).length})</option>`).join('')}</select></label>
        <div class="champ large"><span data-ce-titre-plants>Plants inclus</span><div class="ce-plants" data-ce-plants></div></div>
        <div class="champ ce-gauche"><span data-ce-titre-dest>Destinataires (À)</span><div data-ce-dest></div>
          <label class="champ"><span>Autres adresses (À)</span><input name="autres" placeholder="adresse@exemple.com; …" autocomplete="off"></label>
          <label class="champ"><span>Cc</span><input name="cc" value="${esc(e.courriel_cc || '')}" autocomplete="off"></label></div>
        <div class="champ ce-droite"><span>Objet</span><input name="objet" autocomplete="off">
          <span style="margin-top:8px">Aperçu</span><div class="ce-apercu" data-ce-apercu></div>
          <details class="ce-retouche"><summary>Retoucher le texte (ce courriel seulement; le modèle ne change pas)</summary><textarea name="texte" rows="10"></textarea></details></div>
      </div>
      <div class="pied"><span class="aide gauche" data-ce-info></span><button type="button" class="btn" data-fermer>Annuler</button>
        <button type="button" class="btn" data-ce-copier title="Copie le texte mis en forme et ouvre un nouveau courriel (destinataires + objet) : fais Ctrl+V dans le corps">Copier + nouveau courriel</button>
        <button type="submit" class="btn primaire" title="Télécharge un brouillon .eml : ouvre-le, il s’affiche dans Outlook prêt à envoyer">Ouvrir dans Outlook (.eml)</button></div>
    </form>`, async () => { const r = preparer(); if (!r) return false; telecharger(r.eml, r.fichier); retenir(r, true); });
    d.classList.add('gp-large', 'ce-dialogue');
    const $ = s => d.querySelector(s);
    const zP = $('[data-ce-plants]'), zD = $('[data-ce-dest]'), zA = $('[data-ce-apercu]'), objet = $('[name=objet]'), ta = $('[name=texte]');
    ta.value = texte;

    function destinataires() {
      const vus = new Set(), a = [];
      for (const s of choisis()) for (const k of contactsSite(s)) if (estCoche(k)) { const m = norm(k.courriel); if (!vus.has(m)) { vus.add(m); a.push(k.courriel.trim()); } }
      for (const m of listeAdresses($('[name=autres]').value)) if (!vus.has(norm(m))) { vus.add(norm(m)); a.push(m); }
      return a;
    }
    // Un contact hors des rôles visés est décoché par défaut : « +id » le recoche à la main.
    const estCoche = k => vise(k) ? !decoches.has(k.id) : decoches.has('+' + k.id);
    function dessinerPlants() {
      const l = sitesSource().concat(depart.siteIds ? tous.filter(s => depart.siteIds.includes(s.id) && !sitesSource().includes(s)) : []);
      $('[data-ce-titre-plants]').textContent = `Plants inclus · ${choisis().length} sur ${l.length}`;
      zP.innerHTML = l.length ? l.map(s => {
        const n = contactsSite(s).length, f = faite(s);
        return `<label class="${n ? '' : 'ce-manque'}"><input type="checkbox" data-ce-site="${s.id}" ${coches.has(s.id) ? 'checked' : ''} ${n ? '' : 'disabled'}>
          <span><b translate="no">${esc(s.numero)}</b> ${esc(s.nom)} <small>· ${n ? `${n} contact${n > 1 ? 's' : ''}` : 'aucun contact'}${f ? ' · étape déjà faite' : ''}</small>
          ${n ? '' : `<button type="button" class="btn discret ce-ajout" data-ce-ajout="${s.id}">＋ contact</button>`}</span></label>`;
      }).join('') : '<p class="aide">Aucun site.</p>';
    }
    function dessinerDest() {
      const ss = choisis();
      zD.innerHTML = ss.length ? ss.map(s => {
        const ks = contactsSite(s), n = ks.filter(estCoche).length;
        return `<details class="ce-dest" ${ss.length <= 3 ? 'open' : ''}><summary><span><b translate="no">${esc(s.numero)}</b> ${esc(s.nom)}</span><span class="aide">${n}/${ks.length}</span></summary>
          ${ks.map(k => `<label><input type="checkbox" data-ce-contact="${k.id}" ${estCoche(k) ? 'checked' : ''}><span class="aide">${esc(k.role || '—')}</span><span>${esc(k.nom || '')}</span><span class="ce-mail">${esc(k.courriel)}</span></label>`).join('')}</details>`;
      }).join('') : '<p class="aide">Coche au moins un plant.</p>';
      $('[data-ce-titre-dest]').textContent = `Destinataires (À) · ${destinataires().length}`;
    }
    function dessinerApercu() {
      const ss = choisis(), v = variables(p, e, ss);
      if (!objetModifie) objet.value = remplir(e.courriel_objet || e.libelle, v);
      const r = corps(ta.value, v, ss);
      zA.innerHTML = `<div class="ce-hd"><b>Objet :</b> ${esc(objet.value)}</div>${r.apercu || '<p style="color:#777">(texte vide)</p>'}`;
      const exclus = sitesSource().filter(s => !contactsSite(s).length).map(s => s.numero);
      $('[data-ce-info]').textContent = exclus.length ? `Sans contact (exclu${exclus.length > 1 ? 's' : ''}) : ${exclus.join(', ')}` : '';
      $('[data-ce-titre-dest]').textContent = `Destinataires (À) · ${destinataires().length}`;
    }
    const tout = () => { dessinerPlants(); dessinerDest(); dessinerApercu(); };
    function preparer() {
      const ss = choisis(), a = destinataires(), cc = listeAdresses($('[name=cc]').value);
      if (!a.length) { toast('Aucun destinataire : coche des plants qui ont des contacts, ou ajoute une adresse.'); return null; }
      const r = corps(ta.value, variables(p, e, ss), ss), ob = objet.value.trim() || e.libelle;
      return { a, cc, objet: ob, html: r.html, texte: r.texte, ss, eml: eml({ a, cc, objet: ob, html: r.html }), fichier: nomFichier(e, ob) };
    }
    function retenir(r, avecEml) {
      const vids = [...new Set(r.ss.map(s => s.vague_id).filter(Boolean))];
      ecrireAttente({ projet_id: p.id, etape_id: e.id, site_ids: r.ss.map(s => s.id), objet: r.objet, quand: new Date().toISOString(),
        vague: vids.length === 1 ? parId(S.depVagues, vids[0])?.nom || '' : '',
        eml: avecEml ? r.eml : null, fichier: r.fichier });
      setTimeout(rendre, 300);
    }
    $('[name=etape]').onchange = ev => { e = parId(es, ev.target.value); objetModifie = false; ta.value = e.courriel_corps || ''; $('[name=cc]').value = e.courriel_cc || ''; decoches.clear(); if (!depart.siteIds) precocher(); tout(); };
    $('[name=source]').onchange = ev => { source = ev.target.value; depart.siteIds = null; precocher(); tout(); };
    objet.oninput = () => { objetModifie = true; dessinerApercu(); };
    ta.oninput = dessinerApercu;
    $('[name=autres]').oninput = dessinerApercu;
    zP.addEventListener('change', ev => { const id = ev.target.dataset.ceSite; if (!id) return; ev.target.checked ? coches.add(id) : coches.delete(id); dessinerPlants(); dessinerDest(); dessinerApercu(); });
    zP.addEventListener('click', ev => {
      const b = ev.target.closest('[data-ce-ajout]'); if (!b) return; ev.preventDefault();
      const s = parId(S.depSites, b.dataset.ceAjout);
      ficheContact({ numero: s.numero, plantNom: s.nom }, () => { if (contactsSite(s).length) coches.add(s.id); tout(); });
    });
    zD.addEventListener('change', ev => {
      const id = ev.target.dataset.ceContact; if (!id) return; const k = parId(S.plantsContacts, id);
      if (vise(k)) ev.target.checked ? decoches.delete(id) : decoches.add(id); else ev.target.checked ? decoches.add('+' + id) : decoches.delete('+' + id);
      dessinerDest(); dessinerApercu();
    });
    $('[data-ce-copier]').onclick = async () => { const r = preparer(); if (!r) return; retenir(r, false); d.close(); await copierEtMailto(r); };
    tout();
  }

  /* ================= Annuaire des plants ================= */
  async function assurerPlant(num, nom) {
    const ex = plantDe(num);
    if (ex) { if (nom && nom.trim() && nom.trim() !== ex.nom) { const { error } = await sb.from('annuaire_plants').update({ nom: nom.trim() }).eq('id', ex.id); if (error) throw error; ex.nom = nom.trim(); } return ex; }
    const nomP = (nom || '').trim() || S.depSites.find(s => norm(s.numero) === norm(num))?.nom || `Plant ${num}`;
    const { data, error } = await sb.from('annuaire_plants').insert({ numero: num.trim(), nom: nomP }).select('*').single();
    if (error) throw error;
    S.plants.push(data); return data;
  }
  // k : contact existant, ou { numero, plantNom } pour un nouveau.
  function ficheContact(k, apres = () => {}) {
    const nouveau = !k.id, pl = nouveau ? plantDe(k.numero) : parId(S.plants, k.plant_id);
    const nums = [...new Map([...S.plants.map(x => [norm(x.numero), [x.numero, x.nom]]), ...S.depSites.map(s => [norm(s.numero), [s.numero, s.nom]])]).values()];
    const d = dialogue(`<form>
      <div class="tete-d"><h2>${nouveau ? 'Nouveau contact' : 'Contact'}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ"><span>Numéro du plant *</span><input name="numero" required list="ce-nums" value="${esc(pl?.numero || k.numero || '')}" ${nouveau && !k.numero ? 'autofocus' : ''} autocomplete="off"></label>
        <label class="champ"><span>Nom du plant</span><input name="plant_nom" value="${esc(pl?.nom || k.plantNom || '')}" placeholder="Repris du site si vide"></label>
        <label class="champ"><span>Rôle</span><input name="role" list="ce-roles" value="${esc(k.role || '')}" placeholder="Ex. Directeur" ${nouveau && k.numero ? 'autofocus' : ''} autocomplete="off"></label>
        <label class="champ"><span>Nom</span><input name="nom" value="${esc(k.nom || '')}" autocomplete="off"></label>
        <label class="champ large"><span>Courriel *</span><input name="courriel" type="email" required value="${esc(k.courriel || '')}" autocomplete="off"></label>
        <datalist id="ce-nums">${nums.map(([n, nm]) => `<option value="${esc(n)}">${esc(nm)}</option>`).join('')}</datalist>
        <datalist id="ce-roles">${roles().map(r => `<option value="${esc(r)}">`).join('')}</datalist>
        <p class="aide champ large">Le nom du plant vaut pour tous les projets. Un plant est relié aux sites de déploiement par son numéro.</p>
      </div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn danger gauche" data-ce-suppr>Supprimer</button>'}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async fd => {
      const t = n => (fd.get(n) || '').toString().trim();
      try {
        const plant = await assurerPlant(t('numero'), t('plant_nom'));
        const ligne = { plant_id: plant.id, role: t('role') || null, nom: t('nom') || null, courriel: t('courriel') };
        const r = nouveau ? await sb.from('annuaire_contacts').insert(ligne) : await sb.from('annuaire_contacts').update(ligne).eq('id', k.id);
        if (r.error) throw r.error;
      } catch (err) { toast('Échec : ' + messageErreur(err)); return false; }
      toast(nouveau ? 'Contact ajouté' : 'Contact enregistré'); await rafraichir(); apres();
    });
    const x = d.querySelector('[data-ce-suppr]');
    if (x) x.onclick = async () => {
      if (x.dataset.ok !== '1') { x.dataset.ok = '1'; x.textContent = 'Confirmer la suppression'; return; }
      const { error } = await sb.from('annuaire_contacts').delete().eq('id', k.id);
      if (error) return toast('Échec : ' + messageErreur(error));
      d.close(); toast('Contact supprimé'); await rafraichir(); apres();
    };
  }
  // Coller depuis Excel : Numéro ⇥ Rôle ⇥ Nom ⇥ Courriel (⇥ Nom du plant). Même plant + même courriel = mise à jour.
  function coller(apres) {
    const d = dialogue(`<form>
      <div class="tete-d"><h2>Coller des contacts</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <p class="aide champ large">Copie des lignes d’Excel avec ces colonnes, dans cet ordre : <b>Numéro du plant · Rôle · Nom · Courriel</b> (et, facultatif, <b>Nom du plant</b>).
          Une ligne d’en-tête est ignorée. Un contact déjà présent (même plant, même courriel) est mis à jour. Les plants inconnus sont créés (nom repris du site d’un projet, sinon « Plant N »).</p>
        <label class="champ large"><span>Lignes</span><textarea name="lignes" rows="12" autofocus placeholder="32&#9;Directeur&#9;J. Tremblay&#9;dir32@exemple.com"></textarea></label>
        <p class="aide champ large" data-ce-lu></p>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Importer</button></div>
    </form>`, async fd => {
      const l = lire(fd.get('lignes') || '');
      if (!l.ok.length) { toast('Aucune ligne valide.'); return false; }
      let ajout = 0, maj = 0; const erreurs = [];
      for (const x of l.ok) {
        try {
          const pl = await assurerPlant(x.numero, x.plantNom);
          const ex = S.plantsContacts.find(k => k.plant_id === pl.id && norm(k.courriel) === norm(x.courriel));
          const ligne = { plant_id: pl.id, role: x.role || null, nom: x.nom || null, courriel: x.courriel };
          const r = ex ? await sb.from('annuaire_contacts').update(ligne).eq('id', ex.id) : await sb.from('annuaire_contacts').insert(ligne).select('*').single();
          if (r.error) throw r.error;
          if (ex) { Object.assign(ex, ligne); maj++; } else { S.plantsContacts.push(r.data); ajout++; }
        } catch (err) { erreurs.push(`${x.numero} ${x.courriel} : ${messageErreur(err)}`); }
      }
      toast(`${ajout} contact${ajout > 1 ? 's' : ''} ajouté${ajout > 1 ? 's' : ''}, ${maj} mis à jour${erreurs.length ? ` · ${erreurs.length} en erreur (${erreurs[0]})` : ''}`);
      await rafraichir(); apres();
    });
    function lire(t) {
      const ok = [], ko = [];
      t.split(/\r?\n/).map(x => x.trim()).filter(Boolean).forEach((ligne, i) => {
        const c2 = ligne.split('\t').map(x => x.trim());
        if (i === 0 && /courriel|e-?mail/i.test(ligne) && !/@/.test(ligne)) return;
        const courriel = c2[3] && /@/.test(c2[3]) ? c2[3] : c2.find(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
        if (!c2[0] || !courriel) { ko.push(ligne); return; }
        ok.push({ numero: c2[0], role: c2[1] || '', nom: c2[2] || '', courriel, plantNom: c2[4] || '' });
      });
      return { ok, ko };
    }
    const ta = d.querySelector('[name=lignes]'), info = d.querySelector('[data-ce-lu]');
    ta.oninput = () => { const l = lire(ta.value); info.textContent = `${l.ok.length} ligne${l.ok.length > 1 ? 's' : ''} lisible${l.ok.length > 1 ? 's' : ''}${l.ko.length ? ` · ${l.ko.length} ignorée${l.ko.length > 1 ? 's' : ''} (numéro ou courriel manquant)` : ''}`; };
  }
  function ouvrirAnnuaire(p) {
    if (!actif()) return;
    let q = '', filtre = p ? 'projet' : 'tous';
    const d = dialogue(`<form>
      <div class="tete-d"><h2>Annuaire des plants</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="ce-annu-outils"><input type="search" data-ce-q placeholder="Rechercher un plant, un nom, un courriel…" autocomplete="off">
        <select data-ce-filtre><option value="tous">Tous les plants</option>${p ? `<option value="projet" selected>Sites de ${esc(numero('projets', p) || p.titre)}</option><option value="manque">Sites de ${esc(numero('projets', p) || p.titre)} sans contact</option>` : ''}</select>
        <span class="ce-espace"></span><button type="button" class="btn" data-ce-coller>Coller depuis Excel…</button><button type="button" class="btn primaire" data-ce-nouveau>＋ Contact</button></div>
      <div class="ce-annu" data-ce-liste></div>
      <div class="pied"><span class="aide gauche">Commun à tous les projets. Les contacts ne sont pas des fiches de Parties prenantes.</span><button type="submit" class="btn primaire">Fermer</button></div>
    </form>`, async () => {});
    d.classList.add('gp-large', 'ce-dialogue');
    const zone = d.querySelector('[data-ce-liste]');
    function dessiner() {
      // Plants à montrer : ceux de l’annuaire + (avec un projet) ses sites qui n’y sont pas encore.
      const sitesP = p ? D.sites(p.id).filter(s => s.statut !== 'na') : [];
      let groupes;
      if (filtre === 'tous') groupes = S.plants.map(pl => ({ numero: pl.numero, nom: pl.nom, pl }));
      else groupes = sitesP.map(s => ({ numero: s.numero, nom: plantDe(s.numero)?.nom || s.nom, pl: plantDe(s.numero) }));
      if (filtre === 'manque') groupes = groupes.filter(g => !contactsPlant(g.pl).length);
      const qq = norm(q);
      if (qq) groupes = groupes.filter(g => [g.numero, g.nom, ...contactsPlant(g.pl).flatMap(k => [k.role, k.nom, k.courriel])].some(x => norm(x).includes(qq)));
      groupes.sort((a, b) => a.numero.localeCompare(b.numero, 'fr', { numeric: true }));
      zone.innerHTML = groupes.length ? `<div class="ce-annu-l ce-th"><span>Plant</span><span>Rôle</span><span>Nom</span><span>Courriel</span><span></span></div>${groupes.map(g => {
        const ks = contactsPlant(g.pl);
        return `<div class="ce-annu-l ce-groupe ${ks.length ? '' : 'ce-manque'}"><span><b translate="no">${esc(g.numero)}</b> ${esc(g.nom)}</span><span></span><span></span><span class="aide">${ks.length ? `${ks.length} contact${ks.length > 1 ? 's' : ''}` : 'aucun contact'}</span><span><button type="button" class="btn discret" data-ce-ajout-n="${esc(g.numero)}" data-ce-ajout-nom="${esc(g.nom)}" title="Ajouter un contact à ce plant">＋</button></span></div>
          ${ks.map(k => `<div class="ce-annu-l"><span></span><span>${esc(k.role || '—')}</span><span>${esc(k.nom || '')}</span><span class="ce-mail">${esc(k.courriel)}</span><span><button type="button" class="btn discret" data-ce-modif="${k.id}" aria-label="Modifier">✎</button></span></div>`).join('')}`;
      }).join('')}` : `<p class="aide" style="padding:12px 16px">${filtre === 'manque' ? 'Tous les sites de ce projet ont au moins un contact.' : 'Aucun plant. « ＋ Contact » ou « Coller depuis Excel… » pour commencer.'}</p>`;
    }
    d.querySelector('[data-ce-q]').oninput = ev => { q = ev.target.value; dessiner(); };
    d.querySelector('[data-ce-filtre]').onchange = ev => { filtre = ev.target.value; dessiner(); };
    d.querySelector('[data-ce-coller]').onclick = () => coller(dessiner);
    d.querySelector('[data-ce-nouveau]').onclick = () => ficheContact({}, dessiner);
    d.querySelector('[data-ce-q]').addEventListener('keydown', ev => { if (ev.key === 'Enter') ev.preventDefault(); });
    zone.addEventListener('click', ev => {
      const m = ev.target.closest('[data-ce-modif]'), a = ev.target.closest('[data-ce-ajout-n]');
      if (m) ficheContact(parId(S.plantsContacts, m.dataset.ceModif), dessiner);
      if (a) ficheContact({ numero: a.dataset.ceAjoutN, plantNom: a.dataset.ceAjoutNom }, dessiner);
    });
    dessiner();
  }

  /* ================= Éditeur « Étapes… » : modèle de courriel ================= */
  function editeurModele(l) {
    if (!actif() || l.auto) return '';
    const a = aModele(l);
    return `<details class="dp-modele" data-modele ${l._ouvert ? 'open' : ''}><summary>✉ Modèle de courriel <span class="dp-badge-m ${a ? 'ok' : ''}">${a ? 'modèle' : 'aucun'}</span></summary>
      <div class="dp-modele-corps">
        <input data-k="c_objet" value="${esc(l.courriel_objet || '')}" placeholder="Objet (ex. {projet} — Avis de déploiement, {vague})" aria-label="Objet du courriel">
        <div class="dp-puces">${VARS.map(([k, t]) => `<button type="button" class="dp-puce" data-var="${k}" title="${esc(t)}">{${k}}</button>`).join('')}</div>
        <textarea data-k="c_corps" rows="8" placeholder="Bonjour,&#10;&#10;Le déploiement arrive dans vos magasins : **{plants}**, {vague}.&#10;&#10;{tableau_plants}&#10;&#10;- point 1;&#10;- point 2.&#10;&#10;{signature}" aria-label="Texte du courriel">${esc(l.courriel_corps || '')}</textarea>
        <div class="dp-modele-l2"><input data-k="c_cc" value="${esc(l.courriel_cc || '')}" placeholder="Cc fixes (facultatif) : a@exemple.com; b@exemple.com" aria-label="Cc fixes">
          <input data-k="c_roles" value="${esc(l.courriel_roles || '')}" list="ce-roles-et" placeholder="Rôles visés (vide = tous) : Directeur, Gérant" aria-label="Rôles visés"></div>
        <span class="aide">**gras**, _italique_, une ligne qui commence par « - » = liste. {tableau_plants} seul sur sa ligne. Sans texte ni objet : pas de modèle (pas de bouton ✉).</span>
      </div></details>`;
  }
  function lireModele(el, l) {
    const v = k => el.querySelector(`[data-k=${k}]`);
    if (!v('c_corps')) return;
    l.courriel_objet = v('c_objet').value; l.courriel_corps = v('c_corps').value; l.courriel_cc = v('c_cc').value; l.courriel_roles = v('c_roles').value;
    l._ouvert = el.querySelector('[data-modele]')?.open || false;
  }
  const champsModele = l => actif() ? { courriel_objet: (l.courriel_objet || '').trim() || null, courriel_corps: (l.courriel_corps || '').trim() ? l.courriel_corps.replace(/\s+$/, '') : null,
    courriel_cc: (l.courriel_cc || '').trim() || null, courriel_roles: (l.courriel_roles || '').trim() || null } : {};
  // Haut et bas de la fenêtre « Étapes… » : copier d’un autre projet, signature.
  function hautEtapes(p) {
    if (!actif()) return '';
    const autres = (S.projets || []).filter(x => x.id !== p.id && D.etapes(x.id).some(aModele));
    return `<div class="champ large dp-copier-m">${autres.length ? `<span>Copier les modèles d’un autre projet (étapes de même libellé)</span>
      <div class="dp-copier-l"><select data-ce-src>${autres.map(x => `<option value="${x.id}">${esc(numero('projets', x) || '')} ${esc(x.titre)} (${D.etapes(x.id).filter(aModele).length})</option>`).join('')}</select>
        <label class="champ case"><input type="checkbox" data-ce-rempl><span>remplacer les modèles déjà remplis</span></label><button type="button" class="btn" data-ce-copier-m>Copier</button></div>`
      : '<span class="aide">Aucun autre projet n’a encore de modèle de courriel à copier.</span>'}<datalist id="ce-roles-et">${roles().map(r => `<option value="${esc(r)}">`).join('')}</datalist></div>`;
  }
  const basEtapes = () => actif() ? `<details class="champ large dp-signature"><summary>Signature des courriels (variable {signature}, tous les projets)</summary>
      <textarea name="ce_signature" rows="4" placeholder="Ton nom&#10;Ton titre&#10;Téléphone">${esc(signature())}</textarea></details>` : '';
  // Branche « Copier » : lignes = tableau de l’éditeur; lire/dessiner = fonctions de l’éditeur.
  function brancherHaut(d, { lignes, lire, dessiner }) {
    const b = d.querySelector('[data-ce-copier-m]'); if (!b) return;
    b.onclick = () => {
      lire();
      const src = d.querySelector('[data-ce-src]').value, rempl = d.querySelector('[data-ce-rempl]').checked;
      const modeles = D.etapes(src).filter(aModele); let n = 0;
      for (const l of lignes()) {
        if (l.auto || (aModele(l) && !rempl)) continue;
        const m = modeles.find(x => norm(x.libelle) === norm(l.libelle)); if (!m) continue;
        Object.assign(l, { courriel_objet: m.courriel_objet, courriel_corps: m.courriel_corps, courriel_cc: m.courriel_cc, courriel_roles: m.courriel_roles }); n++;
      }
      dessiner();
      toast(n ? `${n} modèle${n > 1 ? 's' : ''} copié${n > 1 ? 's' : ''} (enregistre pour garder)` : 'Aucune étape de même libellé à remplir.');
    };
  }
  async function sauverSignature(fd) {
    if (!actif() || !fd.has('ce_signature')) return null;
    const v = (fd.get('ce_signature') || '').toString().replace(/\s+$/, '');
    if (v === signature()) return null;
    const { error } = await sb.from('reglages').upsert({ cle: 'courriel_signature', valeur: v });
    return error ? error.message : null;
  }
  // Insère une variable au curseur du dernier champ (objet ou texte) touché dans la ligne.
  function insererVariable(bouton) {
    const el = bouton.closest('.dp-modele-corps'); if (!el) return;
    const champ = el._dernier || el.querySelector('[data-k=c_corps]'), t = `{${bouton.dataset.var}}`;
    const a = champ.selectionStart ?? champ.value.length, b = champ.selectionEnd ?? a;
    champ.value = champ.value.slice(0, a) + t + champ.value.slice(b);
    champ.focus(); champ.setSelectionRange(a + t.length, a + t.length);
  }
  const suivreFocus = zone => zone.addEventListener('focusin', ev => { const k = ev.target.dataset?.k; if (k === 'c_objet' || k === 'c_corps') { const el = ev.target.closest('.dp-modele-corps'); if (el) el._dernier = ev.target; } });

  /* ================= Boutons dans l’onglet ================= */
  const projetAModele = pid => actif() && etapesModele(pid).length > 0;
  const boutonSite = s => projetAModele(s.projet_id) && s.statut !== 'na'
    ? `<button type="button" class="dp-mail ${contactsSite(s).length ? '' : 'manque'}" data-dp="courriel-site" data-dpid="${s.id}" title="${contactsSite(s).length ? 'Courriel d’étape pour ce plant' : 'Aucun contact pour ce plant dans l’annuaire'}" aria-label="Courriel d’étape">✉</button>` : '';
  const boutonVague = v => projetAModele(v.projet_id) ? `<button type="button" class="btn discret" data-dp="courriel" data-dpid="${v.id}" title="Un courriel groupé aux plants de la vague">✉ Courriel d’étape…</button>` : '';
  const boutonAnnuaire = () => actif() ? '<button type="button" class="btn discret" data-dp="annuaire">Annuaire des plants…</button>' : '';

  return { actif, aModele, bandeau, handlers, ouvrirCourriel, ouvrirAnnuaire, ficheContact, editeurModele, lireModele, champsModele, hautEtapes, basEtapes, brancherHaut,
    sauverSignature, insererVariable, suivreFocus, boutonSite, boutonVague, boutonAnnuaire, contactsSite,
    _test: { corps, remplir, eml, joinFr } };
}
