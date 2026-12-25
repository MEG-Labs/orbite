// ORBITE · Lot 37 : déploiement par sites (migration supabase/migrations/20261213_deploiement_sites.sql).
//
//   Un projet « multi-sites » (case « Ce projet se déploie sur plusieurs sites » dans Modifier le projet) reçoit l’onglet
//   Déploiement, peu importe son gabarit :
//     Sites      numéro, nom, statut, vague, note. Statuts :
//                  À faire → En déploiement (en service, période de support : « en support depuis N j »)
//                  → Déployé (« Fermer le support », toujours à la main). Non applicable : exclu de l’avancement.
//     Vagues     groupes de sites avec une date cible. « Mettre dans une vague… » depuis les sites cochés de « Sans vague ».
//                Lot 42 : « ⇄ Déplacer des sites… » depuis une vague (vers une autre vague, une nouvelle, ou Sans vague);
//                « ⇉ Fusionner des vagues… » (barre d’outils, ou fiche d’une vague) regroupe des vagues dans une vague gardée.
//     Étapes     liste commune du projet, dans l’ordre (bouton « Étapes… ») :
//                  par site  : cochée site par site;
//                  par vague : cochée une fois pour la vague (ex. un billet par vague), vaut pour tous ses sites;
//                  automatique « Vague déterminée » : faite dès que le site a une vague;
//                  mise en service : la cocher met le site En déploiement à la date de l’étape (règle de la base).
//                « ✓ Étape pour la vague… » coche une étape pour tous les sites d’une vague d’un coup.
//     Aperçu     bloc « Déploiement » (barre d’avancement et sites en support).
//
//   Vagues repliables (lot 37 b) : ▸/▾ devant le nom d’une vague (ou de « Sans vague ») la réduit à une ligne de résumé
//                (barre d’avancement, nombres par statut, étapes par vague faites, cible dépassée). « Tout réduire » /
//                « Tout déplier » dans la barre d’outils. L’état est gardé sur l’appareil (localStorage orbite-dp-replies).
//
//   Sans la migration, actif() est faux : ni case dans Modifier, ni onglet.

import { installerCourriels } from './courriels.js'; // lot 44 : courriels d’étape + annuaire des plants

const STATUTS = { a_faire: 'À faire', en_deploiement: 'En déploiement', deploye: 'Déployé', na: 'Non applicable' };
const CLS = { a_faire: '', en_deploiement: 'sup', deploye: 'dep', na: 'na' };
const FILTRES = [['tous', 'Tous'], ['a_faire', 'À faire'], ['en_deploiement', 'En déploiement'], ['deploye', 'Déployés'], ['na', 'N/A']];

export function installerDeploiement(c) {
  const { sb, S, esc, toast, parId, dialogue, rafraichir, aujourdhui, jourDate } = c;
  const rendre = () => c.rendre();
  const actif = () => [S.depProjets, S.depVagues, S.depEtapes, S.depSites, S.depCoches].every(Array.isArray);
  const estActive = p => actif() && !!p && S.depProjets.some(d => d.projet_id === p.id && d.actif);
  const choisis = new Map(); // projet_id → Set(site_id) cochés dans « Sans vague » (le temps de la session)
  // Vagues réduites (ids de vagues, et « sans:<projet_id> » pour Sans vague), gardées sur cet appareil.
  const CLE_REPLIS = 'orbite-dp-replies';
  const replis = (() => { try { return new Set(JSON.parse(localStorage.getItem(CLE_REPLIS) || '[]')); } catch { return new Set(); } })();
  const sauverReplis = () => { try { localStorage.setItem(CLE_REPLIS, JSON.stringify([...replis])); } catch { } };
  const plier = (cle, reduit) => `<button type="button" class="dp-plier" data-dp="replier" data-dpid="${esc(cle)}" aria-expanded="${!reduit}" title="${reduit ? 'Déplier' : 'Réduire'}">${reduit ? '▸' : '▾'}</button>`;

  /* ================= Données ================= */
  const parNum = (a, b) => a.numero.localeCompare(b.numero, 'fr', { numeric: true });
  const sites = pid => S.depSites.filter(s => s.projet_id === pid).sort(parNum);
  const vagues = pid => S.depVagues.filter(v => v.projet_id === pid).sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || (a.cible || '9').localeCompare(b.cible || '9') || a.nom.localeCompare(b.nom, 'fr', { numeric: true }));
  const etapes = pid => S.depEtapes.filter(e => e.projet_id === pid).sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
  const vague = id => id ? parId(S.depVagues, id) : null;
  // Coche qui rend une étape faite pour ce site (null si non faite). Étape automatique : un objet virtuel.
  function cocheDe(s, e) {
    if (e.auto === 'vague_assignee') return s.vague_id ? { auto: true } : null;
    if (e.portee === 'vague') return s.vague_id ? S.depCoches.find(x => x.etape_id === e.id && x.vague_id === s.vague_id) || null : null;
    return S.depCoches.find(x => x.etape_id === e.id && x.site_id === s.id) || null;
  }
  const cocheVague = (v, e) => S.depCoches.find(x => x.etape_id === e.id && x.vague_id === v.id) || null;
  const nbFaites = (s, es) => es.filter(e => cocheDe(s, e)).length;
  const ecartJours = (de, a) => Math.round((new Date(a + 'T12:00:00Z') - new Date(de + 'T12:00:00Z')) / 864e5);
  const courtD = d => d ? jourDate(d) : '';
  const messageErreur = e => {
    const m = (e?.message || String(e)).replace(/^.*?ERROR:\s*/, '');
    return /deploiement_sites_unique/.test(m) ? 'ce numéro de site existe déjà dans ce projet.' : /deploiement_etapes_une_mes/.test(m) ? 'une seule étape peut mettre le site en service.' : m;
  };
  function compte(pid) {
    const ss = sites(pid), n = k => ss.filter(s => s.statut === k).length;
    const k = { total: ss.length, af: n('a_faire'), sup: n('en_deploiement'), dep: n('deploye'), na: n('na') };
    k.vises = k.total - k.na;
    k.sansVague = ss.filter(s => s.statut === 'a_faire' && !s.vague_id).length;
    return k;
  }
  const pct = (x, sur) => sur ? Math.round(100 * x / sur) : 0;
  // Lot 44 : courriels d’étape et annuaire des plants (inactif sans la migration 20261218_courriels_etapes.sql).
  const K = installerCourriels({ ...c, D: { etapes, vagues, sites, cocheDe, appliquerCoche: x => appliquerCoche(x), messageErreur } });

  /* ================= Petits morceaux d’affichage ================= */
  const bloc = (titre, nb, corps, outils = '', cls = '') => `<section class="bloc ${cls}"><header><h2>${titre}${nb != null ? ` <span class="nb">${nb}</span>` : ''}</h2>${outils ? `<div class="gp-boutons">${outils}</div>` : ''}</header>${corps}</section>`;
  const vide = t => `<div class="vide">${esc(t)}</div>`;
  const statut = s => `<span class="dp-st ${CLS[s.statut]}">${STATUTS[s.statut]}</span>`;
  const num = s => `<span class="dp-num" translate="no">${esc(s.numero)}</span>`;
  function barre(k) {
    return `<div class="dp-barre" role="img" aria-label="${k.dep} déployés, ${k.sup} en déploiement, ${k.af} à faire, sur ${k.vises} sites visés">
      <i class="dp-b-dep" style="width:${pct(k.dep, k.vises)}%"></i><i class="dp-b-sup" style="width:${pct(k.sup, k.vises)}%"></i></div>`;
  }
  function tuiles(k) {
    return `<div class="dp-tuiles">
      <div class="dp-tuile"><span>Sites visés</span><strong>${k.vises}</strong><small>${k.total} site${k.total > 1 ? 's' : ''}${k.na ? ` · ${k.na} non applicable${k.na > 1 ? 's' : ''}` : ''}</small></div>
      <div class="dp-tuile"><span>À faire</span><strong>${k.af}</strong><small>${k.sansVague} sans vague</small></div>
      <div class="dp-tuile"><span>En déploiement</span><strong>${k.sup}</strong><small>en période de support</small></div>
      <div class="dp-tuile"><span>Déployés</span><strong>${k.dep}</strong><small>support terminé</small></div>
      <div class="dp-tuile"><span>Mis en service</span><strong>${pct(k.sup + k.dep, k.vises)} %</strong><small>${k.sup + k.dep} sur ${k.vises} (en déploiement + déployés)</small></div>
    </div>
    ${barre(k)}
    <div class="dp-legende"><span><b class="dp-b-dep"></b>Déployés ${k.dep}</span><span><b class="dp-b-sup"></b>En déploiement ${k.sup}</span><span><b></b>À faire ${k.af}</span>${k.na ? `<span>Non applicable ${k.na} (exclu du total)</span>` : ''}</div>`;
  }
  function ligneSite(s, es, { caseACocher = false, montrerVague = false, sel = null } = {}) {
    const v = vague(s.vague_id), f = nbFaites(s, es), auj = aujourdhui(), meta = [];
    if (montrerVague) meta.push(esc(v ? v.nom : 'Sans vague'));
    if (s.statut === 'en_deploiement' && s.mise_en_service) meta.push(`Mis en service le ${esc(courtD(s.mise_en_service))}`, `<b class="dp-support">en support depuis ${ecartJours(s.mise_en_service, auj)} j</b>`);
    else if (s.statut === 'deploye') meta.push(`Mis en service le ${esc(courtD(s.mise_en_service))}`, `support fermé le ${esc(courtD(s.ferme_le))}`);
    else if (s.statut === 'a_faire' && v?.cible) meta.push(`<span class="${v.cible < auj ? 'retard' : ''}">Cible : ${esc(courtD(v.cible))}</span>`);
    if (s.note) meta.push(esc(s.note));
    const prog = s.statut === 'na' || !es.length ? '' : `<span class="dp-etapes" title="${f} étape${f > 1 ? 's' : ''} faite${f > 1 ? 's' : ''} sur ${es.length}">${es.map(e => `<i class="${cocheDe(s, e) ? 'ok' : ''}"></i>`).join('')}</span><span class="aide">${f}/${es.length}</span>`;
    return `<li class="ligne gp-ligne dp-ligne${caseACocher ? '' : ' sans-case'}" data-dp="site" data-dpid="${s.id}" role="button" tabindex="0">
      ${caseACocher ? `<input type="checkbox" class="dp-case" data-dp="choisir" data-dpid="${s.id}" ${sel?.has(s.id) ? 'checked' : ''} aria-label="Choisir ${esc(s.numero)} ${esc(s.nom)}">` : ''}
      <div><div class="titre">${num(s)}${esc(s.nom)}</div>${meta.length ? `<div class="meta">${meta.map(m => `<span>${m}</span>`).join('')}</div>` : ''}</div>
      <div class="dp-droite">${prog}${statut(s)}${K.boutonSite(s)}${s.statut === 'en_deploiement' ? `<button type="button" class="btn" data-dp="fermer" data-dpid="${s.id}" title="Fin de la période de support : le site passe à Déployé">Fermer le support ›</button>` : ''}</div></li>`;
  }

  /* ================= Onglet Déploiement ================= */
  function onglet(p) {
    if (!actif()) return vide('Le module Déploiement n’est pas installé (migration 20261213_deploiement_sites.sql).');
    const k = compte(p.id), es = etapes(p.id), vs = vagues(p.id), ss = sites(p.id);
    const filtre = S.filtres?.dpFiltre || 'tous', mode = S.filtres?.dpVue || 'vagues';
    const passe = s => filtre === 'tous' || s.statut === filtre;
    const nbF = { tous: k.total, a_faire: k.af, en_deploiement: k.sup, deploye: k.dep, na: k.na };
    const outils = `<div class="dp-outils">
      <div class="dp-gauche"><div class="onglets">${FILTRES.map(([f, l]) => `<button type="button" data-dp="filtre" data-f="${f}" aria-pressed="${filtre === f}">${l} ${nbF[f]}</button>`).join('')}</div>
        <div class="onglets">${[['vagues', 'Par vague'], ['liste', 'Liste']].map(([m, l]) => `<button type="button" data-dp="vue" data-m="${m}" aria-pressed="${mode === m}">${l}</button>`).join('')}</div>
        ${mode === 'vagues' && vs.length ? `<div class="onglets"><button type="button" data-dp="replier-tout" data-m="1">▸ Tout réduire</button><button type="button" data-dp="replier-tout" data-m="0">▾ Tout déplier</button></div>` : ''}</div>
      <div class="gp-boutons">${K.boutonAnnuaire()}<button type="button" class="btn discret" data-dp="etapes">Étapes (${es.length})…</button>${vs.length > 1 ? '<button type="button" class="btn discret" data-dp="fusionner" title="Regrouper plusieurs vagues en une seule">⇉ Fusionner des vagues…</button>' : ''}<button type="button" class="btn" data-dp="nouvelle-vague">＋ Vague</button>
        <button type="button" class="btn" data-dp="coller">＋ Sites…</button><button type="button" class="btn" data-dp="nouveau-site">＋ Site</button></div></div>`;
    if (!ss.length) return `${K.bandeau(p)}${outils}${bloc('Sites', 0, vide('Aucun site. « ＋ Sites… » colle une liste (un site par ligne : numéro, puis nom), « ＋ Site » en ajoute un.'))}`;
    let corps = '';
    if (mode === 'liste') {
      const l = ss.filter(passe);
      corps = bloc('Tous les sites', l.length, l.length ? `<ul class="lignes">${l.map(s => ligneSite(s, es, { montrerVague: true })).join('')}</ul>` : vide('Aucun site pour ce filtre.'), '<span class="aide">Tri : numéro de site</span>');
    } else {
      for (const v of vs) {
        const tous = ss.filter(s => s.vague_id === v.id), l = tous.filter(passe);
        if (filtre !== 'tous' && !l.length) continue;
        const n = st => tous.filter(s => s.statut === st).length;
        const kv = { af: n('a_faire'), sup: n('en_deploiement'), dep: n('deploye'), na: n('na') }; kv.vises = tous.length - kv.na;
        const { sup, dep } = kv, reduit = replis.has(v.id);
        const esV = es.filter(e => e.portee === 'vague' && !e.auto);
        const parVague = esV.map(e => { const x = cocheVague(v, e); return `<span class="dp-pv ${x ? 'ok' : ''}" title="${esc(e.libelle)}">${x ? '✓' : '○'} ${esc(e.libelle)}${x?.valeur ? ` · ${esc(x.valeur)}` : ''}</span>`; }).join('');
        const enRetard = v.cible && v.cible < aujourdhui() && kv.af > 0;
        const titre = `${plier(v.id, reduit)}${esc(v.nom)}${v.cible ? ` <span class="aide dp-cible ${enRetard ? 'retard' : ''}">· cible ${esc(courtD(v.cible))}</span>` : ''}`;
        // Vague réduite : une ligne de résumé à la place des sites.
        const resume = `<div class="dp-resume" data-dp="replier" data-dpid="${esc(v.id)}" title="Déplier">${barre(kv)}<div class="dp-legende"><span>${pct(sup + dep, kv.vises)} % mis en service</span><span>${kv.af} à faire</span><span>${sup} en déploiement</span><span>${dep} déployé${dep > 1 ? 's' : ''}</span>${kv.na ? `<span>${kv.na} N/A</span>` : ''}${esV.length ? `<span>étapes de vague ${esV.filter(e => cocheVague(v, e)).length}/${esV.length}</span>` : ''}${enRetard ? '<span class="retard">cible dépassée</span>' : ''}${filtre !== 'tous' ? `<span>${l.length} pour ce filtre</span>` : ''}</div></div>`;
        corps += bloc(titre, tous.length,
          reduit ? resume : `${parVague ? `<div class="dp-pv-ligne">${parVague}</div>` : ''}${l.length ? `<ul class="lignes">${l.map(s => ligneSite(s, es)).join('')}</ul>` : vide('Aucun site dans cette vague. Coche des sites dans « Sans vague », puis « Mettre dans une vague… », ou « ⇄ Déplacer des sites… » depuis une autre vague.')}`,
          reduit ? `${K.boutonVague(v)}<button type="button" class="btn discret" data-dp="vague" data-dpid="${v.id}">Modifier</button>`
            : `<span class="aide">${sup} en déploiement · ${dep} déployé${dep > 1 ? 's' : ''}</span>${K.boutonVague(v)}<button type="button" class="btn discret" data-dp="etape-vague" data-dpid="${v.id}" title="Cocher une étape pour tous les sites de la vague">✓ Étape pour la vague…</button>${tous.length ? `<button type="button" class="btn discret" data-dp="deplacer" data-dpid="${v.id}" title="Envoyer des sites de cette vague dans une autre vague">⇄ Déplacer des sites…</button>` : ''}<button type="button" class="btn discret" data-dp="vague" data-dpid="${v.id}">Modifier</button>`,
          reduit ? 'dp-reduit' : '');
      }
      const sans = ss.filter(s => !s.vague_id && s.statut !== 'na' && passe(s));
      if (sans.length) {
        const sel = choisis.get(p.id) || new Set();
        [...sel].forEach(id => { if (!sans.some(s => s.id === id)) sel.delete(id); });
        const cleSans = 'sans:' + p.id;
        if (replis.has(cleSans)) corps += bloc(`${plier(cleSans, true)}Sans vague`, sans.length, `<div class="dp-resume" data-dp="replier" data-dpid="${esc(cleSans)}" title="Déplier"><div class="dp-legende"><span>${sans.length} site${sans.length > 1 ? 's' : ''} à mettre dans une vague</span></div></div>`, '', 'dp-reduit');
        else corps += bloc(`${plier(cleSans, false)}Sans vague`, sans.length, `<div class="dp-selection"><span>${sel.size ? `${sel.size} site${sel.size > 1 ? 's' : ''} choisi${sel.size > 1 ? 's' : ''}` : 'Coche des sites pour les mettre dans une vague.'}</span>
          <span class="gp-boutons"><button type="button" class="btn discret" data-dp="tout-cocher">${sel.size === sans.length ? 'Tout décocher' : 'Tout cocher'}</button><button type="button" class="btn ${sel.size ? 'primaire' : ''}" data-dp="assigner" ${sel.size ? '' : 'disabled'}>Mettre dans une vague…</button></span></div>
          <ul class="lignes">${sans.map(s => ligneSite(s, es, { caseACocher: true, sel })).join('')}</ul>`);
      }
      const na = ss.filter(s => s.statut === 'na' && passe(s));
      if (na.length) corps += `<details class="bloc dp-repli" ${filtre === 'na' ? 'open' : ''}><summary><h2>Non applicable <span class="nb">${na.length}</span></h2><span class="aide">exclu de l’avancement</span></summary>
        <ul class="lignes">${na.map(s => ligneSite(s, es)).join('')}</ul></details>`;
      if (!corps) corps = bloc('Sites', 0, vide('Aucun site pour ce filtre.'));
    }
    return `${K.bandeau(p)}${tuiles(k)}${outils}${corps}`;
  }

  /* ================= Bloc de l’Aperçu ================= */
  function blocApercu(p) {
    if (!estActive(p)) return '';
    const k = compte(p.id), auj = aujourdhui();
    const sup = sites(p.id).filter(s => s.statut === 'en_deploiement').sort((a, b) => (a.mise_en_service || '').localeCompare(b.mise_en_service || ''));
    const prochaine = vagues(p.id).find(v => v.cible && v.cible >= auj && sites(p.id).some(s => s.vague_id === v.id && s.statut === 'a_faire'));
    return bloc('Déploiement', `${k.sup + k.dep}/${k.vises}`, `<div class="dp-apercu">${barre(k)}
        <div class="dp-legende"><span>${k.dep} déployé${k.dep > 1 ? 's' : ''}</span><span>${k.sup} en déploiement</span><span>${k.af} à faire</span></div>
        ${prochaine ? `<div class="aide">Prochaine vague : <b>${esc(prochaine.nom)}</b> · cible ${esc(courtD(prochaine.cible))}</div>` : ''}</div>
      ${sup.length ? `<ul class="lignes dp-trait">${sup.map(s => `<li class="ligne gp-ligne dp-ligne sans-case" data-dp="site" data-dpid="${s.id}" role="button" tabindex="0"><div><div class="titre">${num(s)}${esc(s.nom)}</div><div class="meta"><span>en support depuis ${ecartJours(s.mise_en_service, auj)} j</span></div></div></li>`).join('')}</ul>` : ''}`,
      '<button type="button" class="btn discret" data-gp="aller" data-o="deploiement">Onglet Déploiement ›</button>');
  }

  /* ================= Branchements ================= */
  function brancher(v, p) {
    if (!actif()) return;
    const sel = () => { if (!choisis.has(p.id)) choisis.set(p.id, new Set()); return choisis.get(p.id); };
    const H = {
      filtre: el => { S.filtres = { ...S.filtres, dpFiltre: el.dataset.f }; rendre(); },
      vue: el => { S.filtres = { ...S.filtres, dpVue: el.dataset.m }; rendre(); },
      replier: el => { const k = el.dataset.dpid; replis.has(k) ? replis.delete(k) : replis.add(k); sauverReplis(); rendre(); },
      'replier-tout': el => { const cles = [...vagues(p.id).map(x => x.id), 'sans:' + p.id]; cles.forEach(k => el.dataset.m === '1' ? replis.add(k) : replis.delete(k)); sauverReplis(); rendre(); },
      site: el => { const s = parId(S.depSites, el.dataset.dpid); if (s) ficheSite(s); },
      'nouveau-site': () => ficheSite({ projet_id: p.id, statut: 'a_faire' }),
      coller: () => collerSites(p),
      fermer: el => { const s = parId(S.depSites, el.dataset.dpid); if (s) fermerSupport(s, el); },
      choisir: el => { el.checked ? sel().add(el.dataset.dpid) : sel().delete(el.dataset.dpid); rendre(); },
      'tout-cocher': () => {
        const sans = sites(p.id).filter(s => !s.vague_id && s.statut !== 'na' && ((S.filtres?.dpFiltre || 'tous') === 'tous' || s.statut === S.filtres.dpFiltre));
        if (sel().size === sans.length) sel().clear(); else sans.forEach(s => sel().add(s.id));
        rendre();
      },
      assigner: () => assigner(p, [...sel()]),
      vague: el => { const x = parId(S.depVagues, el.dataset.dpid); if (x) ficheVague(x); },
      'nouvelle-vague': () => ficheVague({ projet_id: p.id }),
      'etape-vague': el => { const x = parId(S.depVagues, el.dataset.dpid); if (x) etapePourVague(x); },
      deplacer: el => { const x = parId(S.depVagues, el.dataset.dpid); if (x) deplacer(x); }, // lot 42
      fusionner: () => fusionner(p), // lot 42
      etapes: () => gererEtapes(p),
      // Lot 44 : courriels d’étape, annuaire, bandeau « Envoyé ? ».
      courriel: el => K.ouvrirCourriel(p, { vagueId: el.dataset.dpid }),
      'courriel-site': el => K.ouvrirCourriel(p, { siteIds: [el.dataset.dpid] }),
      annuaire: () => K.ouvrirAnnuaire(p),
      ...K.handlers(v),
    };
    v.addEventListener('click', e => {
      const el = e.target.closest('[data-dp]'); if (!el || !v.contains(el)) return;
      // Bouton ou case dans une ligne : seule l’action du bouton (pas l’ouverture de la fiche).
      if (el.dataset.dp === 'site' && e.target.closest('button, input, a')) return;
      const h = H[el.dataset.dp]; if (!h) return;
      if (el.dataset.dp !== 'choisir') e.preventDefault();
      e.stopPropagation(); h(el, e);
    });
    v.addEventListener('keydown', e => { if (e.key !== 'Enter') return; const el = e.target.closest('[data-dp="site"][role=button]'); if (el && e.target === el) H.site(el); });
  }

  /* ================= Actions ================= */
  async function maj(table, id, champs) {
    const { error } = await sb.from(table).update(champs).eq('id', id);
    if (error) { toast('Échec : ' + messageErreur(error)); return false; }
    return true;
  }
  // « Fermer le support » : deux clics sur le même bouton (le 2e confirme).
  async function fermerSupport(s, el) {
    if (el && el.dataset.ok !== '1') { el.dataset.ok = '1'; el.textContent = 'Confirmer : Déployé'; el.classList.add('primaire'); return; }
    if (!await maj('deploiement_sites', s.id, { statut: 'deploye' })) return;
    toast(`${s.numero} ${s.nom} : Déployé (support fermé)`);
    rafraichir();
  }
  // Étapes faites ou défaites : insertion, mise à jour (date, valeur) ou suppression d’une coche.
  async function appliquerCoche({ etape, site, vagueId, fait, le, valeur }) {
    const ex = site ? S.depCoches.find(x => x.etape_id === etape.id && x.site_id === site.id) : S.depCoches.find(x => x.etape_id === etape.id && x.vague_id === vagueId);
    if (fait && !ex) return (await sb.from('deploiement_coches').insert({ etape_id: etape.id, site_id: site?.id || null, vague_id: site ? null : vagueId, fait_le: le || aujourdhui(), valeur: valeur || null })).error;
    if (fait && ex && ((le || null) !== (ex.fait_le || null) || (valeur || null) !== (ex.valeur || null))) return (await sb.from('deploiement_coches').update({ fait_le: le || null, valeur: valeur || null }).eq('id', ex.id)).error;
    if (!fait && ex) return (await sb.from('deploiement_coches').delete().eq('id', ex.id)).error;
    return null;
  }
  // Liste d’étapes cochables dans une fiche (site ou vague). Renvoie le HTML; les champs sont nommés e_<id>, d_<id>, v_<id>.
  function listeEtapes(es, quoi) {
    return `<ol class="dp-check">${es.map((e, i) => {
      const x = quoi.cocheDe(e), modifiable = quoi.modifiable(e), id = e.id;
      const sous = e.auto ? '<span class="dp-auto">automatique : faite quand le site a une vague</span>'
        : !modifiable ? `<span class="dp-auto">se coche dans la vague${quoi.vagueNom ? ` (${esc(quoi.vagueNom)})` : ''}</span>` : '';
      return `<li><input type="checkbox" class="dp-case" name="e_${id}" ${x ? 'checked' : ''} ${modifiable ? '' : 'disabled'} aria-label="${esc(e.libelle)}">
        <div><span class="dp-n">${i + 1}.</span> ${esc(e.libelle)} ${sous}${quoi.courriel && K.aModele(e) ? ` <button type="button" class="btn discret dp-mail-mini" data-dp-courriel="${e.id}" title="Courriel d’étape pour ce plant">✉ courriel</button>` : ''}
          ${e.champ && (modifiable || x?.valeur) ? `<div class="dp-sous"><input name="v_${id}" placeholder="${esc(e.champ)}" aria-label="${esc(e.champ)}" value="${esc(x?.valeur || '')}" ${modifiable ? '' : 'disabled'}></div>` : ''}
          ${e.mise_en_service ? '<span class="dp-bascule">↳ Cocher cette étape met le site en service : statut En déploiement, date de mise en service = date de l’étape.</span>' : ''}</div>
        <span class="dp-quand">${modifiable ? `<input type="date" name="d_${id}" value="${esc(x?.fait_le || '')}" aria-label="Fait le" title="Fait le (vide = aujourd’hui en cochant)">` : x?.auto ? 'fait' : x ? (x.fait_le ? esc(courtD(x.fait_le)) : 'fait') : ''}</span></li>`;
    }).join('')}</ol>`;
  }
  // Lit la liste d’étapes d’une fiche : [{ etape, fait, le, valeur }] pour les étapes modifiables.
  const lireEtapes = (es, fd, modifiable) => es.filter(modifiable).map(e => ({ etape: e, fait: fd.get('e_' + e.id) === 'on', le: (fd.get('d_' + e.id) || '').toString() || null, valeur: (fd.get('v_' + e.id) || '').toString().trim() || null }));

  /* ---------- Fiche d’un site ---------- */
  function ficheSite(s) {
    const nouveau = !s.id, es = nouveau ? [] : etapes(s.projet_id), vs = vagues(s.projet_id), v = vague(s.vague_id), auj = aujourdhui();
    const modifiable = e => !e.auto && e.portee !== 'vague';
    const d = dialogue(`<form>
      <div class="tete-d"><h2>${nouveau ? 'Nouveau site' : `${num(s)}${esc(s.nom)}`}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ"><span>Numéro *</span><input name="numero" required value="${esc(s.numero || '')}" ${nouveau ? 'autofocus' : ''} maxlength="20"></label>
        <label class="champ"><span>Nom *</span><input name="nom" required value="${esc(s.nom || '')}"></label>
        <label class="champ"><span>Statut</span><select name="statut">${Object.entries(STATUTS).map(([k, l]) => `<option value="${k}" ${k === s.statut ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="champ"><span>Vague</span><select name="vague_id"><option value="">— Sans vague</option>${vs.map(x => `<option value="${x.id}" ${x.id === s.vague_id ? 'selected' : ''}>${esc(x.nom)}${x.cible ? ` · cible ${esc(courtD(x.cible))}` : ''}</option>`).join('')}</select></label>
        <label class="champ" data-si="en_deploiement deploye"><span>Mis en service le</span><input type="date" name="mise_en_service" value="${esc(s.mise_en_service || '')}"></label>
        <label class="champ" data-si="deploye"><span>Support fermé le</span><input type="date" name="ferme_le" value="${esc(s.ferme_le || '')}"></label>
        ${s.statut === 'en_deploiement' && s.mise_en_service ? `<div class="dp-encart">En période de support depuis le <b>${esc(courtD(s.mise_en_service))}</b> (${ecartJours(s.mise_en_service, auj)} jours). Quand le site n’a plus besoin de toi : <b>Fermer le support</b> (le site passe à Déployé).</div>` : ''}
        ${es.length ? `<p class="section-fiche">Étapes · ${nbFaites(s, es)} sur ${es.length}</p>${listeEtapes(es, { cocheDe: e => cocheDe(s, e), modifiable, vagueNom: v?.nom, courriel: K.actif() && s.statut !== 'na' })}` : nouveau ? '<p class="aide champ large">Les étapes se cochent une fois le site créé.</p>' : ''}
        <label class="champ large"><span>Note</span><textarea name="note" rows="2">${esc(s.note || '')}</textarea></label>
      </div>
      <div class="pied">${nouveau ? '' : '<button type="button" class="btn danger gauche" data-dp-suppr>Supprimer</button>'}
        ${s.statut === 'en_deploiement' ? '<button type="button" class="btn" data-dp-fermer>Fermer le support → Déployé</button>' : ''}
        <button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async fd => {
      const t = k => (fd.get(k) || '').toString().trim() || null;
      const ligne = { numero: t('numero'), nom: t('nom'), vague_id: t('vague_id'), note: t('note') };
      // Statut et dates : envoyés seulement s’ils ont changé (sinon une étape de mise en service cochée dans la même
      // fenêtre serait annulée par l’ancien statut).
      if (t('statut') !== s.statut) ligne.statut = t('statut');
      if (t('mise_en_service') !== (s.mise_en_service || null) && ['en_deploiement', 'deploye'].includes(ligne.statut || s.statut)) ligne.mise_en_service = t('mise_en_service');
      if (t('ferme_le') !== (s.ferme_le || null) && (ligne.statut || s.statut) === 'deploye') ligne.ferme_le = t('ferme_le');
      if (nouveau) {
        const r = await sb.from('deploiement_sites').insert({ ...ligne, projet_id: s.projet_id, statut: ligne.statut || 'a_faire' });
        if (r.error) { toast('Échec : ' + messageErreur(r.error)); return false; }
        toast(`Site ${ligne.numero} ajouté`); await rafraichir(); return;
      }
      if (!await maj('deploiement_sites', s.id, ligne)) return false;
      for (const x of lireEtapes(es, fd, modifiable)) {
        const err = await appliquerCoche({ ...x, site: s });
        if (err) { toast(`Enregistré, mais étape « ${x.etape.libelle} » : ${messageErreur(err)}`); await rafraichir(); return; }
      }
      toast('Enregistré'); await rafraichir();
    });
    // Champs de dates selon le statut choisi.
    const st = d.querySelector('[name=statut]');
    const montrer = () => d.querySelectorAll('[data-si]').forEach(el => { el.hidden = !el.dataset.si.split(' ').includes(st.value); });
    st.onchange = montrer; montrer();
    // Lot 44 : ✉ d’une étape → fenêtre « Courriel d’étape » pour ce plant (la fiche se ferme sans enregistrer).
    d.querySelectorAll('[data-dp-courriel]').forEach(b => b.onclick = () => { const p = parId(S.projets, s.projet_id); d.close(); if (p) K.ouvrirCourriel(p, { etapeId: b.dataset.dpCourriel, siteIds: [s.id] }); });
    const f = d.querySelector('[data-dp-fermer]');
    if (f) f.onclick = async () => { if (f.dataset.ok !== '1') { f.dataset.ok = '1'; f.textContent = 'Confirmer : Déployé'; f.classList.add('primaire'); return; } d.close(); await fermerSupport(s); };
    const x = d.querySelector('[data-dp-suppr]');
    if (x) x.onclick = async () => {
      if (x.dataset.ok !== '1') { x.dataset.ok = '1'; x.textContent = 'Confirmer (ses étapes cochées sont effacées)'; return; }
      const { error } = await sb.from('deploiement_sites').delete().eq('id', s.id);
      if (error) return toast('Échec : ' + messageErreur(error));
      d.close(); toast('Site supprimé'); rafraichir();
    };
  }

  /* ---------- Coller une liste de sites ---------- */
  // Une ligne par site : « numéro<TAB>nom<TAB>note » (copié d’Excel) ou « numéro nom », « numéro ; nom », « numéro - nom ».
  function lireListe(texte) {
    return texte.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
      const cols = l.includes('\t') ? l.split('\t').map(x => x.trim()) : null;
      if (cols) return { numero: cols[0], nom: cols[1] || '', note: cols.slice(2).filter(Boolean).join(' · ') || null };
      const m = l.match(/^(\S+?)\s*(?:[;|]|\s-\s|\s)\s*(.+)$/);
      return m ? { numero: m[1], nom: m[2].trim(), note: null } : { numero: l, nom: '', note: null };
    });
  }
  function collerSites(p) {
    const d = dialogue(`<form>
      <div class="tete-d"><h2>Ajouter des sites</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Un site par ligne : numéro, puis nom (une 3e colonne d’Excel devient la note)</span>
          <textarea name="liste" rows="10" required autofocus placeholder="01&#9;Premier site&#10;02&#9;Deuxième site"></textarea></label>
        <p class="aide champ large" data-apercu>Colle des lignes copiées d’Excel (colonnes séparées par des tabulations) ou écris « 12 Nom du site ».</p>
        <p class="aide champ large">Les numéros déjà présents dans le projet sont ignorés. Tous les sites ajoutés sont « À faire », sans vague.</p>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Ajouter</button></div>
    </form>`, async fd => {
      const existants = new Set(sites(p.id).map(s => s.numero)), vus = new Set();
      const l = lireListe(fd.get('liste') || '').filter(x => x.numero && x.nom && !existants.has(x.numero) && !vus.has(x.numero) && vus.add(x.numero));
      if (!l.length) { toast('Aucun nouveau site à ajouter (numéro et nom requis, numéros pas déjà présents).'); return false; }
      const { error } = await sb.from('deploiement_sites').insert(l.map(x => ({ ...x, projet_id: p.id, statut: 'a_faire' })));
      if (error) { toast('Échec : ' + messageErreur(error)); return false; }
      toast(`${l.length} site${l.length > 1 ? 's' : ''} ajouté${l.length > 1 ? 's' : ''}`); await rafraichir();
    });
    const ta = d.querySelector('textarea'), ap = d.querySelector('[data-apercu]');
    ta.oninput = () => {
      const existants = new Set(sites(p.id).map(s => s.numero)), l = lireListe(ta.value);
      const ok = l.filter(x => x.numero && x.nom && !existants.has(x.numero)), deja = l.filter(x => existants.has(x.numero)).length, inc = l.filter(x => !x.nom).length;
      ap.textContent = l.length ? `${ok.length} site${ok.length > 1 ? 's' : ''} à ajouter${ok[0] ? ` (ex. « ${ok[0].numero} » → « ${ok[0].nom} »)` : ''}${deja ? ` · ${deja} déjà présent${deja > 1 ? 's' : ''}` : ''}${inc ? ` · ${inc} ligne${inc > 1 ? 's' : ''} sans nom` : ''}.` : 'Colle des lignes copiées d’Excel (colonnes séparées par des tabulations) ou écris « 12 Nom du site ».';
    };
  }

  /* ---------- Mettre des sites dans une vague ---------- */
  function assigner(p, ids) {
    if (!ids.length) return;
    const vs = vagues(p.id);
    const d = dialogue(`<form>
      <div class="tete-d"><h2>Mettre ${ids.length} site${ids.length > 1 ? 's' : ''} dans une vague</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Vague</span><select name="vague">${vs.map(v => `<option value="${v.id}">${esc(v.nom)}${v.cible ? ` · cible ${esc(courtD(v.cible))}` : ''}</option>`).join('')}<option value="__nouvelle" ${vs.length ? '' : 'selected'}>＋ Nouvelle vague…</option></select></label>
        <label class="champ" data-nv><span>Nom de la nouvelle vague *</span><input name="nom" value="Vague ${vs.length + 1}"></label>
        <label class="champ" data-nv><span>Date cible</span><input type="date" name="cible"></label>
        <p class="aide champ large">${ids.map(id => { const s = parId(S.depSites, id); return s ? `${esc(s.numero)} ${esc(s.nom)}` : ''; }).filter(Boolean).join(' · ')}</p>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Mettre dans la vague</button></div>
    </form>`, async fd => {
      let vid = fd.get('vague');
      if (vid === '__nouvelle') {
        const nom = (fd.get('nom') || '').toString().trim(); if (!nom) { toast('Indique le nom de la vague'); return false; }
        const r = await sb.from('deploiement_vagues').insert({ projet_id: p.id, nom, cible: fd.get('cible') || null, ordre: vs.length + 1 }).select('id').single();
        if (r.error) { toast('Échec : ' + messageErreur(r.error)); return false; }
        vid = r.data.id;
      }
      const { error } = await sb.from('deploiement_sites').update({ vague_id: vid }).in('id', ids);
      if (error) { toast('Échec : ' + messageErreur(error)); return false; }
      choisis.get(p.id)?.clear();
      toast(`${ids.length} site${ids.length > 1 ? 's' : ''} dans la vague`); await rafraichir();
    });
    const sel = d.querySelector('[name=vague]'), montrer = () => d.querySelectorAll('[data-nv]').forEach(el => { el.hidden = sel.value !== '__nouvelle'; });
    sel.onchange = montrer; montrer();
  }

  /* ---------- Fiche d’une vague ---------- */
  function ficheVague(v) {
    const nouveau = !v.id, pid = v.projet_id, es = etapes(pid).filter(e => e.portee === 'vague' && !e.auto);
    const ss = nouveau ? [] : sites(pid).filter(s => s.vague_id === v.id);
    const d = dialogue(`<form>
      <div class="tete-d"><h2>${nouveau ? 'Nouvelle vague' : esc(v.nom)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ"><span>Nom *</span><input name="nom" required value="${esc(v.nom || `Vague ${vagues(pid).length + 1}`)}" ${nouveau ? 'autofocus' : ''}></label>
        <label class="champ"><span>Date cible</span><input type="date" name="cible" value="${esc(v.cible || '')}"></label>
        <label class="champ"><span>Ordre</span><input type="number" name="ordre" min="1" step="1" value="${esc(v.ordre ?? vagues(pid).length + 1)}"></label>
        <label class="champ large"><span>Note</span><textarea name="note" rows="2">${esc(v.note || '')}</textarea></label>
        ${!nouveau && es.length ? `<p class="section-fiche">Étapes de la vague (valent pour ses ${ss.length} site${ss.length > 1 ? 's' : ''})</p>${listeEtapes(es, { cocheDe: e => cocheVague(v, e), modifiable: () => true })}` : ''}
        ${!nouveau ? `<p class="aide champ large">${ss.length ? `Sites : ${ss.map(s => `${esc(s.numero)} ${esc(s.nom)}`).join(' · ')}` : 'Aucun site dans cette vague.'}</p>` : ''}
      </div>
      <div class="pied">${nouveau ? '' : `<button type="button" class="btn danger gauche" data-dp-suppr>Supprimer</button>${vagues(pid).length > 1 ? '<button type="button" class="btn" data-dp-fusion>Fusionner dans une autre vague…</button>' : ''}`}<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async fd => {
      const ligne = { nom: (fd.get('nom') || '').toString().trim(), cible: fd.get('cible') || null, ordre: fd.get('ordre') ? Math.round(+fd.get('ordre')) : 1, note: (fd.get('note') || '').toString().trim() || null };
      if (nouveau) {
        const { error } = await sb.from('deploiement_vagues').insert({ ...ligne, projet_id: pid });
        if (error) { toast('Échec : ' + messageErreur(error)); return false; }
        toast('Vague ajoutée'); await rafraichir(); return;
      }
      if (!await maj('deploiement_vagues', v.id, ligne)) return false;
      for (const x of lireEtapes(es, fd, () => true)) {
        const err = await appliquerCoche({ ...x, vagueId: v.id });
        if (err) { toast(`Enregistré, mais étape « ${x.etape.libelle} » : ${messageErreur(err)}`); await rafraichir(); return; }
      }
      toast('Enregistré'); await rafraichir();
    });
    const fu = d.querySelector('[data-dp-fusion]');
    if (fu) fu.onclick = () => { d.close(); fusionner({ id: pid }, v.id); }; // lot 42
    const x = d.querySelector('[data-dp-suppr]');
    if (x) x.onclick = async () => {
      if (x.dataset.ok !== '1') { x.dataset.ok = '1'; x.textContent = `Confirmer (${ss.length} site${ss.length > 1 ? 's' : ''} → Sans vague)`; return; }
      const { error } = await sb.from('deploiement_vagues').delete().eq('id', v.id);
      if (error) return toast('Échec : ' + messageErreur(error));
      d.close(); toast('Vague supprimée; ses sites sont « Sans vague » (statuts inchangés)'); rafraichir();
    };
  }

  /* ---------- Changer des sites de vague (lot 42) ----------
     Depuis une vague : « Déplacer des sites… » coche des sites et les envoie dans une autre vague, une nouvelle vague ou
     « Sans vague ». Si la vague d'arrivée a déjà son étape « mise en service » cochée (étape par vague), une case (décochée
     par défaut) propose de passer les sites déplacés encore À faire En déploiement à la date de cette coche.
     Un site qui quitte une vague garde son statut (jamais rétrogradé automatiquement). */
  const etapeMesVague = pid => etapes(pid).find(e => e.mise_en_service && e.portee === 'vague' && !e.auto) || null;
  async function deplacerSites(pid, ids, dest, { mes: appliquerMes = false } = {}) {
    if (!ids.length) return null;
    const r = await sb.from('deploiement_sites').update({ vague_id: dest || null }).in('id', ids);
    if (r.error) return r.error;
    const mes = appliquerMes && dest && etapeMesVague(pid), c2 = mes && S.depCoches.find(x => x.etape_id === mes.id && x.vague_id === dest);
    if (c2) {
      const r2 = await sb.from('deploiement_sites').update({ statut: 'en_deploiement', mise_en_service: c2.fait_le || aujourdhui() }).in('id', ids).eq('statut', 'a_faire');
      if (r2.error) return r2.error;
    }
    return null;
  }
  const libVague = v => `${esc(v.nom)}${v.cible ? ` · cible ${esc(courtD(v.cible))}` : ''}`;
  function deplacer(v) {
    const pid = v.projet_id, ss = sites(pid).filter(s => s.vague_id === v.id), autres = vagues(pid).filter(x => x.id !== v.id);
    if (!ss.length) return toast('Aucun site dans cette vague.');
    const mes = etapeMesVague(pid);
    const d = dialogue(`<form>
      <div class="tete-d"><h2>Déplacer des sites de « ${esc(v.nom)} »</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <fieldset class="champ large"><legend>Sites à déplacer <button type="button" class="btn discret" data-dp-tous>Tout cocher</button></legend>
          <div class="dp-choix-sites">${ss.map(s => `<label class="champ case"><input type="checkbox" name="site" value="${s.id}"><span>${esc(s.numero)} ${esc(s.nom)} <i class="aide">${esc(STATUTS[s.statut])}</i></span></label>`).join('')}</div></fieldset>
        <label class="champ large"><span>Vers</span><select name="dest">${autres.map(x => `<option value="${x.id}">${libVague(x)}</option>`).join('')}<option value="__nouvelle" ${autres.length ? '' : 'selected'}>＋ Nouvelle vague…</option><option value="__sans">— Sans vague</option></select></label>
        <label class="champ" data-nv><span>Nom de la nouvelle vague *</span><input name="nom" value="Vague ${vagues(pid).length + 1}"></label>
        <label class="champ" data-nv><span>Date cible</span><input type="date" name="cible"></label>
        <label class="champ case large" data-dp-mes hidden><input type="checkbox" name="mes"><span></span></label>
        <p class="aide champ large" data-dp-apercu></p>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Déplacer</button></div>
    </form>`, async fd => {
      const ids = fd.getAll('site');
      if (!ids.length) { toast('Coche au moins un site.'); return false; }
      let dest = fd.get('dest');
      if (dest === '__nouvelle') {
        const nom = (fd.get('nom') || '').toString().trim(); if (!nom) { toast('Indique le nom de la vague'); return false; }
        const r = await sb.from('deploiement_vagues').insert({ projet_id: pid, nom, cible: fd.get('cible') || null, ordre: vagues(pid).length + 1 }).select('id').single();
        if (r.error) { toast('Échec : ' + messageErreur(r.error)); return false; }
        dest = r.data.id;
      }
      const err = await deplacerSites(pid, ids, dest === '__sans' ? null : dest, { mes: fd.get('mes') === 'on' });
      if (err) { toast('Échec : ' + messageErreur(err)); await rafraichir(); return false; }
      toast(`${ids.length} site${ids.length > 1 ? 's' : ''} déplacé${ids.length > 1 ? 's' : ''}`); await rafraichir();
    });
    const sel = d.querySelector('[name=dest]'), ap = d.querySelector('[data-dp-apercu]');
    const maj2 = () => {
      d.querySelectorAll('[data-nv]').forEach(el => { el.hidden = sel.value !== '__nouvelle'; });
      const ids = [...d.querySelectorAll('[name=site]:checked')].map(x => x.value), dest = parId(S.depVagues, sel.value);
      const af = ids.filter(id => parId(S.depSites, id)?.statut === 'a_faire').length;
      const c2 = dest && mes && S.depCoches.find(x => x.etape_id === mes.id && x.vague_id === dest.id);
      const esV = etapes(pid).filter(e => e.portee === 'vague' && !e.auto && !e.mise_en_service);
      const perdues = dest || sel.value === '__sans' || sel.value === '__nouvelle' ? esV.filter(e => cocheVague(v, e) && !(dest && cocheVague(dest, e))).map(e => e.libelle) : [];
      const zm = d.querySelector('[data-dp-mes]'); zm.hidden = !(c2 && af);
      if (c2 && af) zm.querySelector('span').innerHTML = `Passer ${af > 1 ? `les ${af} sites` : 'le site'} À faire En déploiement, mis en service le ${esc(courtD(c2.fait_le) || aujourdhui())} <i class="aide">(la mise en service de « ${esc(dest.nom)} » est déjà cochée). Sinon, ${af > 1 ? 'ils restent' : 'il reste'} À faire.</i>`;
      ap.innerHTML = [`${ids.length} site${ids.length > 1 ? 's' : ''} coché${ids.length > 1 ? 's' : ''}. Les statuts et les étapes par site ne changent pas.`,
        perdues.length ? `Étapes par vague faites ici mais pas dans la vague d’arrivée : ${esc(perdues.join(', '))} (à refaire pour ces sites).` : ''].filter(Boolean).join('<br>');
    };
    d.querySelector('[data-dp-tous]').onclick = () => { const cs = [...d.querySelectorAll('[name=site]')], tous = cs.every(x => x.checked); cs.forEach(x => { x.checked = !tous; }); maj2(); };
    d.querySelectorAll('[name=site]').forEach(x => x.onchange = maj2); sel.onchange = maj2; maj2();
  }

  /* ---------- Fusionner des vagues (lot 42) ----------
     Une vague gardée reçoit tous les sites des vagues cochées, puis celles-ci sont supprimées.
     Étapes par vague : la vague gardée garde ses coches; les sites reçus en profitent. Si sa « mise en service » est déjà
     cochée, une case (décochée par défaut) propose de passer les sites reçus À faire En déploiement.
     Une étape faite seulement dans une vague fusionnée peut être reportée sur la vague gardée (case, décochée par défaut :
     reporter vaut alors pour TOUS les sites de la vague gardée). Reporter l'étape « mise en service » fait passer
     les sites À faire de la vague gardée En déploiement (règle de la base). */
  function fusionner(p, sourceId) {
    const vs = vagues(p.id);
    if (vs.length < 2) return toast('Il faut au moins deux vagues pour fusionner.');
    const iS = vs.findIndex(x => x.id === sourceId);
    const cibleDefaut = iS > 0 ? vs[iS - 1] : vs.find(x => x.id !== sourceId);
    const esV = etapes(p.id).filter(e => e.portee === 'vague' && !e.auto);
    const d = dialogue(`<form>
      <div class="tete-d"><h2>Fusionner des vagues</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Vague gardée</span><select name="cible">${vs.map(x => `<option value="${x.id}" ${x.id === cibleDefaut?.id ? 'selected' : ''}>${libVague(x)}</option>`).join('')}</select></label>
        <fieldset class="champ large"><legend>Vagues à fusionner dedans (elles seront supprimées)</legend><div class="dp-choix-sites" data-dp-sources></div></fieldset>
        <label class="champ"><span>Nom de la vague gardée *</span><input name="nom" required></label>
        <label class="champ"><span>Date cible</span><input type="date" name="date"></label>
        <div class="champ large" data-dp-etapes></div>
        <p class="aide champ large" data-dp-apercu></p>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Fusionner</button></div>
    </form>`, async fd => {
      const cible = parId(S.depVagues, fd.get('cible')), srcs = fd.getAll('src').map(id => parId(S.depVagues, id)).filter(x => x && x.id !== cible.id);
      if (!srcs.length) { toast('Coche au moins une vague à fusionner.'); return false; }
      const nom = (fd.get('nom') || '').toString().trim(); if (!nom) { toast('Indique le nom de la vague gardée'); return false; }
      const ids = sites(p.id).filter(s => srcs.some(x => x.id === s.vague_id)).map(s => s.id);
      // 1. Sites des vagues fusionnées → vague gardée (cohérence « mise en service » si elle est déjà cochée dans la vague gardée).
      let err = await deplacerSites(p.id, ids, cible.id, { mes: fd.get('mes_recus') === 'on' });
      if (err) { toast('Échec (sites) : ' + messageErreur(err)); await rafraichir(); return false; }
      // 2. Étapes reportées sur la vague gardée (date et valeur de la première vague fusionnée qui l'avait).
      for (const e of esV) {
        if (fd.get('rep_' + e.id) !== 'on' || cocheVague(cible, e)) continue;
        const src = srcs.map(x => cocheVague(x, e)).filter(Boolean).sort((a, b) => (a.fait_le || '').localeCompare(b.fait_le || ''))[0];
        if (!src) continue;
        err = (await sb.from('deploiement_coches').insert({ etape_id: e.id, vague_id: cible.id, fait_le: src.fait_le, valeur: src.valeur })).error;
        if (err) { toast(`Sites déplacés, mais étape « ${e.libelle} » non reportée : ${messageErreur(err)}`); await rafraichir(); return false; }
      }
      // 3. Vague gardée : nom, date cible; notes des vagues fusionnées ajoutées à la sienne.
      const notes = [cible.note, ...srcs.filter(x => x.note).map(x => `(${x.nom}) ${x.note}`)].filter(Boolean).join('\n') || null;
      if (!await maj('deploiement_vagues', cible.id, { nom, cible: fd.get('date') || null, note: notes })) { await rafraichir(); return false; }
      // 4. Vagues fusionnées supprimées (leurs coches partent avec elles; les statuts des sites ne bougent pas).
      err = (await sb.from('deploiement_vagues').delete().in('id', srcs.map(x => x.id))).error;
      if (err) { toast('Sites déplacés, mais vagues non supprimées : ' + messageErreur(err)); await rafraichir(); return false; }
      replis.delete(cible.id); sauverReplis();
      toast(`${srcs.length + 1} vagues fusionnées dans « ${nom} » · ${ids.length} site${ids.length > 1 ? 's' : ''} déplacé${ids.length > 1 ? 's' : ''}`); await rafraichir();
    });
    const selC = d.querySelector('[name=cible]'), zSrc = d.querySelector('[data-dp-sources]'), zEt = d.querySelector('[data-dp-etapes]'), ap = d.querySelector('[data-dp-apercu]');
    const coches0 = new Set(sourceId ? [sourceId] : []);
    const dessinerSources = () => {
      const c0 = selC.value, deja = new Set([...zSrc.querySelectorAll('[name=src]:checked')].map(x => x.value));
      const choisies = zSrc.children.length ? deja : coches0;
      zSrc.innerHTML = vs.filter(x => x.id !== c0).map(x => { const n = sites(p.id).filter(s => s.vague_id === x.id).length;
        return `<label class="champ case"><input type="checkbox" name="src" value="${x.id}" ${choisies.has(x.id) ? 'checked' : ''}><span>${libVague(x)} <i class="aide">(${n} site${n > 1 ? 's' : ''})</i></span></label>`; }).join('');
      zSrc.querySelectorAll('[name=src]').forEach(x => x.onchange = apercu);
      const cv = parId(S.depVagues, c0);
      d.querySelector('[name=nom]').value = cv.nom; d.querySelector('[name=date]').value = cv.cible || '';
      apercu();
    };
    function apercu() {
      const cible = parId(S.depVagues, selC.value), srcs = [...zSrc.querySelectorAll('[name=src]:checked')].map(x => parId(S.depVagues, x.value));
      const ss = sites(p.id).filter(s => srcs.some(x => x.id === s.vague_id)), nCible = sites(p.id).filter(s => s.vague_id === cible.id).length;
      const dates = [cible, ...srcs].map(x => x.cible).filter(Boolean).sort();
      zEt.innerHTML = esV.length ? `<p class="section-fiche">Étapes par vague</p><table class="gp-table dp-fus"><thead><tr><th>Étape</th><th>${esc(cible.nom)} (gardée)</th>${srcs.map(x => `<th>${esc(x.nom)}</th>`).join('')}<th>Après la fusion</th></tr></thead><tbody>
        ${esV.map(e => { const cc = cocheVague(cible, e), cs = srcs.map(x => cocheVague(x, e)), ailleurs = cs.some(Boolean);
          const etat = x => x ? `✓ ${esc(courtD(x.fait_le) || 'fait')}${x.valeur ? ` · ${esc(x.valeur)}` : ''}` : '○';
          const afR = ss.filter(s => s.statut === 'a_faire').length;
          const apres = cc ? `<span class="dp-ok">✓ gardée — les ${ss.length} sites reçus l’ont aussi</span>${e.mise_en_service && afR ? `<label class="champ case"><input type="checkbox" name="mes_recus"><span>Passer les ${afR} sites reçus À faire En déploiement <i class="aide">(mis en service le ${esc(courtD(cc.fait_le) || 'jour de la coche')}). Sinon, ils restent À faire.</i></span></label>` : ''}`
            : ailleurs ? `<label class="champ case"><input type="checkbox" name="rep_${e.id}"><span>Reporter sur la vague gardée <i class="aide">(vaudra pour ses ${nCible + ss.length} sites${e.mise_en_service ? ' : ceux À faire passent En déploiement' : ''}). Sinon : à refaire pour les sites reçus.</i></span></label>`
            : '○ à faire';
          return `<tr><td>${esc(e.libelle)}${e.mise_en_service ? ' <span class="aide">(mise en service)</span>' : ''}</td><td>${etat(cc)}</td>${cs.map(x => `<td>${etat(x)}</td>`).join('')}<td>${apres}</td></tr>`; }).join('')}</tbody></table>` : '';
      ap.innerHTML = srcs.length ? `${ss.length} site${ss.length > 1 ? 's' : ''} passe${ss.length > 1 ? 'nt' : ''} dans « ${esc(cible.nom)} » (${nCible + ss.length} au total). ${srcs.length > 1 ? 'Les vagues' : 'La vague'} ${srcs.map(x => `« ${esc(x.nom)} »`).join(', ')} ${srcs.length > 1 ? 'seront supprimées' : 'sera supprimée'}. Statuts et étapes par site inchangés.${dates.length > 1 ? ` Dates cibles en jeu : ${dates.map(x => esc(courtD(x))).join(', ')}.` : ''}`
        : 'Coche au moins une vague à fusionner dans la vague gardée.';
    }
    selC.onchange = () => { zSrc.innerHTML = ''; coches0.clear(); dessinerSources(); };
    dessinerSources();
  }

  /* ---------- Cocher une étape pour toute une vague ---------- */
  function etapePourVague(v) {
    const es = etapes(v.projet_id).filter(e => !e.auto), ss = sites(v.projet_id).filter(s => s.vague_id === v.id && s.statut !== 'na');
    if (!es.length) return toast('Aucune étape à cocher : ajoute des étapes (bouton « Étapes… »).');
    const d = dialogue(`<form>
      <div class="tete-d"><h2>Étape pour ${esc(v.nom)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Étape</span><select name="etape">${es.map(e => `<option value="${e.id}">${esc(e.libelle)}${e.portee === 'vague' ? ' (une fois pour la vague)' : ''}</option>`).join('')}</select></label>
        <label class="champ"><span>Fait le</span><input type="date" name="le" value="${aujourdhui()}"></label>
        <label class="champ" data-valeur><span data-valeur-lib>Valeur</span><input name="valeur"></label>
        <p class="aide champ large" data-explique></p>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Cocher</button></div>
    </form>`, async fd => {
      const e = parId(S.depEtapes, fd.get('etape')), le = fd.get('le') || aujourdhui(), valeur = (fd.get('valeur') || '').toString().trim() || null;
      if (e.portee === 'vague') {
        const err = await appliquerCoche({ etape: e, vagueId: v.id, fait: true, le, valeur });
        if (err) { toast('Échec : ' + messageErreur(err)); return false; }
        toast(`« ${e.libelle} » cochée pour ${v.nom}`); await rafraichir(); return;
      }
      const manquants = ss.filter(s => !S.depCoches.some(x => x.etape_id === e.id && x.site_id === s.id));
      if (!manquants.length) { toast('Cette étape est déjà cochée pour tous les sites de la vague.'); return false; }
      const { error } = await sb.from('deploiement_coches').insert(manquants.map(s => ({ etape_id: e.id, site_id: s.id, fait_le: le, valeur })));
      if (error) { toast('Échec : ' + messageErreur(error)); return false; }
      toast(`« ${e.libelle} » cochée pour ${manquants.length} site${manquants.length > 1 ? 's' : ''}`); await rafraichir();
    });
    const sel = d.querySelector('[name=etape]'), val = d.querySelector('[data-valeur]'), ex = d.querySelector('[data-explique]');
    const maj2 = () => {
      const e = parId(S.depEtapes, sel.value);
      val.hidden = !e.champ; d.querySelector('[data-valeur-lib]').textContent = e.champ || 'Valeur';
      const manq = ss.filter(s => !S.depCoches.some(x => x.etape_id === e.id && x.site_id === s.id)).length;
      ex.textContent = e.portee === 'vague' ? `Cochée une seule fois, elle vaut pour les ${ss.length} sites de la vague.`
        : `Cochée pour les ${manq} site${manq > 1 ? 's' : ''} de la vague qui ne l’ont pas encore (sur ${ss.length}).${e.mise_en_service ? ' Ces sites passent En déploiement à cette date.' : ''}`;
    };
    sel.onchange = maj2; maj2();
  }

  /* ---------- Gérer les étapes du projet ---------- */
  function gererEtapes(p) {
    let lignes = etapes(p.id).map(e => ({ ...e }));
    const retirees = [];
    const nbCoches = id => S.depCoches.filter(x => x.etape_id === id).length;
    const d = dialogue(`<form>
      <div class="tete-d"><h2>Étapes du déploiement</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">${K.hautEtapes(p)}<div class="champ large" data-lignes></div>
        <div class="champ large"><button type="button" class="btn" data-ajout>＋ Étape</button></div>${K.basEtapes()}
        <p class="aide champ large">Par site : cochée site par site. Par vague : cochée une fois pour la vague, vaut pour tous ses sites (ex. un billet par vague).
          « Mise en service » : la cocher met le site En déploiement (une seule étape; changer d’étape ne modifie pas les sites déjà en service).
          La portée d’une étape déjà cochée ne change plus.</p></div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async fd => {
      lire();
      if (lignes.some(l => !l.libelle.trim())) { toast('Chaque étape doit avoir un libellé.'); return false; }
      for (const l of retirees) { const { error } = await sb.from('deploiement_etapes').delete().eq('id', l.id); if (error) { toast('Échec : ' + messageErreur(error)); return false; } }
      // Retirer d’abord l’ancienne « mise en service » (index unique), puis enregistrer dans l’ordre.
      const ordonnees = [...lignes.filter(l => !l.mise_en_service), ...lignes.filter(l => l.mise_en_service)];
      for (const l of ordonnees) {
        const ligne = { ordre: lignes.indexOf(l) + 1, libelle: l.libelle.trim(), portee: l.portee, champ: (l.champ || '').trim() || null, mise_en_service: !!l.mise_en_service, ...(l.auto ? {} : K.champsModele(l)) };
        const r = l.id ? await sb.from('deploiement_etapes').update(ligne).eq('id', l.id) : await sb.from('deploiement_etapes').insert({ ...ligne, projet_id: p.id, auto: l.auto || null });
        if (r.error) { toast(`Échec (« ${ligne.libelle} ») : ${messageErreur(r.error)}`); await rafraichir(); return false; }
      }
      const errSig = await K.sauverSignature(fd);
      toast(errSig ? `Étapes enregistrées, mais signature : ${errSig}` : 'Étapes enregistrées'); await rafraichir();
    });
    d.classList.add('gp-large');
    const zone = d.querySelector('[data-lignes]');
    function lire() {
      zone.querySelectorAll('[data-i]').forEach(el => {
        const l = lignes[+el.dataset.i];
        l.libelle = el.querySelector('[data-k=libelle]').value;
        if (!l.auto) { l.portee = el.querySelector('[data-k=portee]').value; l.champ = el.querySelector('[data-k=champ]').value; l.mise_en_service = el.querySelector('[data-k=mes]').checked; K.lireModele(el, l); }
      });
    }
    function dessiner() {
      zone.innerHTML = lignes.length ? lignes.map((l, i) => {
        const coches = l.id ? nbCoches(l.id) : 0;
        return `<div class="dp-etape-ed" data-i="${i}">
          <span class="dp-n">${i + 1}.</span>
          <input data-k="libelle" value="${esc(l.libelle || '')}" placeholder="Libellé de l’étape" aria-label="Libellé de l’étape ${i + 1}">
          <span class="dp-ed-boutons"><button type="button" class="btn discret" data-haut="${i}" ${i ? '' : 'disabled'} aria-label="Monter">↑</button><button type="button" class="btn discret" data-bas="${i}" ${i < lignes.length - 1 ? '' : 'disabled'} aria-label="Descendre">↓</button>
            <button type="button" class="btn discret" data-retirer="${i}" title="${coches ? `${coches} coche${coches > 1 ? 's' : ''} seront effacées` : 'Retirer'}" aria-label="Retirer">✕</button></span>
          <div class="dp-ed-opts">${l.auto ? '<span class="dp-auto">automatique : faite quand le site a une vague</span>' : `
            <select data-k="portee" ${coches ? 'disabled title="Déjà cochée : portée fixe"' : ''} aria-label="Portée"><option value="site" ${l.portee !== 'vague' ? 'selected' : ''}>Par site</option><option value="vague" ${l.portee === 'vague' ? 'selected' : ''}>Par vague</option></select>
            <input data-k="champ" value="${esc(l.champ || '')}" placeholder="Valeur à saisir (facultatif, ex. N° de billet)" aria-label="Valeur à saisir">
            <label class="champ case"><input type="radio" name="mes" data-k="mes" ${l.mise_en_service ? 'checked' : ''}><span>Mise en service</span></label>`}</div>${K.editeurModele(l)}</div>`;
      }).join('') : '<p class="aide">Aucune étape.</p>';
    }
    zone.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.var) { K.insererVariable(b); return; } // lot 44 : variable insérée au curseur, sans redessiner
      lire();
      if (b.dataset.haut) { const i = +b.dataset.haut; [lignes[i - 1], lignes[i]] = [lignes[i], lignes[i - 1]]; }
      if (b.dataset.bas) { const i = +b.dataset.bas; [lignes[i + 1], lignes[i]] = [lignes[i], lignes[i + 1]]; }
      if (b.dataset.retirer) {
        const i = +b.dataset.retirer, l = lignes[i], n = l.id ? nbCoches(l.id) : 0;
        if (n && b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = `Confirmer (${n} coche${n > 1 ? 's' : ''} effacée${n > 1 ? 's' : ''})`; return; }
        if (l.id) retirees.push(l); lignes.splice(i, 1);
      }
      dessiner();
    });
    K.suivreFocus(zone); K.brancherHaut(d, { lignes: () => lignes, lire, dessiner });
    d.querySelector('[data-ajout]').onclick = () => { lire(); lignes.push({ libelle: '', portee: 'site', champ: '', mise_en_service: false }); dessiner(); zone.querySelector('[data-i]:last-child [data-k=libelle]')?.focus(); };
    dessiner();
  }

  /* ================= Modifier le projet : la case « multi-sites » ================= */
  function champProjet(p) {
    if (!actif()) return '';
    return `<label class="champ case large"><input type="checkbox" name="dep_multi" ${estActive(p) ? 'checked' : ''}><span>Ce projet se déploie sur plusieurs sites (onglet Déploiement : sites, vagues, étapes)</span></label>`;
  }
  // Après l’enregistrement du projet. Renvoie un message d’erreur ou null.
  async function enregistrerProjet(pid, fd) {
    if (!actif() || !pid) return null;
    const veut = fd.get('dep_multi') === 'on', ex = S.depProjets.find(d => d.projet_id === pid);
    if (!ex && !veut) return null;
    if (ex && ex.actif === veut) return null;
    const r = ex ? await sb.from('deploiements').update({ actif: veut }).eq('projet_id', pid) : await sb.from('deploiements').insert({ projet_id: pid, actif: true });
    if (r.error) return messageErreur(r.error);
    // Première activation : deux étapes de départ (modifiables avec « Étapes… »).
    if (veut && !S.depEtapes.some(e => e.projet_id === pid)) {
      const r2 = await sb.from('deploiement_etapes').insert([
        { projet_id: pid, ordre: 1, libelle: 'Vague déterminée', portee: 'site', auto: 'vague_assignee' },
        { projet_id: pid, ordre: 2, libelle: 'Mise en service', portee: 'site', mise_en_service: true }]);
      if (r2.error) return messageErreur(r2.error);
    }
    return null;
  }

  return { actif, estActive, onglet, blocApercu, brancher, champProjet, enregistrerProjet };
}
