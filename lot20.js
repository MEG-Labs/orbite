// ORBITE · Lot 20 : télécommande Spotify sur l’accueil et dans le mode présentation (aucune migration SQL).
// Pilote ce qui joue déjà dans l’app Spotify (ordinateur, téléphone, haut-parleur) par l’API Web de Spotify :
// lecture/pause, précédent/suivant, volume, titre/artiste/pochette, lancer une de ses playlists. Spotify Premium requis
// (Spotify réserve le contrôle de lecture aux comptes Premium).
//
//   Connexion   OAuth « Authorization Code + PKCE » : aucun secret dans le code. L’identifiant client (Client ID) d’une app
//               créée sur developer.spotify.com est gardé dans le réglage « spotify_client_id » (suit le compte). Les jetons
//               restent sur l’appareil (localStorage « orbite-spotify »), jamais en base : chaque appareil se connecte une fois.
//   Adresse de retour  l’adresse d’ORBITE elle-même (affichée dans Réglages › Spotify, à copier dans l’app Spotify).
//   Rafraîchissement   toutes les 5 s tant qu’une tuile est affichée et l’onglet visible; jamais en dehors.
// Où ça s’affiche : encadré « Spotify » de l’accueil (au-dessus de « Habitudes du jour » par défaut, déplaçable), tuile
// « Spotify » du mode présentation (lot12.js), bloc « Spotify » de Réglages.

const CLE_JETONS = 'orbite-spotify';
const CLE_ATTENTE = 'orbite-spotify-attente'; // { verifieur, etat, client_id, retour } le temps de l’aller-retour chez Spotify
const PORTEES = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing', 'playlist-read-private', 'playlist-read-collaborative'];
const API = 'https://api.spotify.com/v1';
const COMPTES = 'https://accounts.spotify.com';

const lireLocal = cle => { try { return JSON.parse(localStorage.getItem(cle) || 'null'); } catch { return null; } };
const ecrireLocal = (cle, v) => { try { v == null ? localStorage.removeItem(cle) : localStorage.setItem(cle, JSON.stringify(v)); } catch { } };
// Adresse de retour : ORBITE elle-même, sans requête ni ancre (doit être identique à celle enregistrée chez Spotify).
export const adresseRetour = () => location.origin + location.pathname;

// PKCE : vérifieur aléatoire et son empreinte SHA-256 en base64url.
const base64url = octets => btoa(String.fromCharCode(...new Uint8Array(octets))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const aleatoire = n => base64url(crypto.getRandomValues(new Uint8Array(n)));
const empreinte = async t => base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));

export function installerLot20(c) {
  const { S, esc, toast } = c;
  let etat = null;            // dernier état du lecteur (/me/player), ou null
  let message = '';           // explication affichée dans la tuile (aucun appareil, Premium requis…)
  let playlists = null, playlistsLe = 0;
  let minuterie = null, enVol = false, attenteVolume = null, retourEnCours = null;

  const clientId = () => S.reglages?.find(r => r.cle === 'spotify_client_id')?.valeur || lireLocal(CLE_JETONS)?.client_id || '';
  const jetons = () => lireLocal(CLE_JETONS);
  const connecte = () => !!jetons()?.refresh;

  /* ---------- Connexion (PKCE) ---------- */
  async function connecter() {
    const id = clientId();
    if (!id) return toast('Indique d’abord le Client ID de ton app Spotify (Réglages › Spotify).');
    const verifieur = aleatoire(64), etatAleatoire = aleatoire(16);
    ecrireLocal(CLE_ATTENTE, { verifieur, etat: etatAleatoire, client_id: id, retour: adresseRetour(), ancre: location.hash });
    const q = new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: adresseRetour(), scope: PORTEES.join(' '),
      code_challenge_method: 'S256', code_challenge: await empreinte(verifieur), state: etatAleatoire });
    location.assign(`${COMPTES}/authorize?${q}`);
  }
  // Retour de Spotify (?code=…&state=…) : échange du code contre les jetons, puis l’adresse est nettoyée.
  async function terminerConnexion() {
    const p = new URLSearchParams(location.search);
    if (!p.has('state') || !(p.has('code') || p.has('error'))) return;
    const attente = lireLocal(CLE_ATTENTE);
    if (!attente || attente.etat !== p.get('state')) return; // pas une connexion lancée ici : on ne touche à rien
    ecrireLocal(CLE_ATTENTE, null);
    history.replaceState(null, '', attente.retour + (attente.ancre || ''));
    if (p.has('error')) { setTimeout(() => toast('Connexion Spotify annulée : ' + p.get('error')), 800); return; }
    const r = await fetch(`${COMPTES}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: attente.retour, client_id: attente.client_id, code_verifier: attente.verifieur }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) { setTimeout(() => toast('Connexion Spotify refusée : ' + (j.error_description || j.error || r.status)), 800); return; }
    ecrireLocal(CLE_JETONS, { client_id: attente.client_id, acces: j.access_token, refresh: j.refresh_token, expire: Date.now() + (j.expires_in - 60) * 1000 });
    setTimeout(() => toast('Spotify connecté sur cet appareil 🎵'), 800);
  }
  function deconnecter() { ecrireLocal(CLE_JETONS, null); etat = null; playlists = null; message = ''; majTuile(); }

  // Jeton d’accès valide (rafraîchi au besoin). Un seul rafraîchissement à la fois.
  async function acces() {
    const t = jetons(); if (!t?.refresh) return null;
    if (t.acces && Date.now() < t.expire) return t.acces;
    if (!retourEnCours) retourEnCours = (async () => {
      const r = await fetch(`${COMPTES}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: t.client_id || clientId() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.access_token) {
        // Jeton révoqué ou app supprimée : on se déconnecte proprement (il faudra se reconnecter).
        if (r.status === 400 || r.status === 401) { ecrireLocal(CLE_JETONS, null); message = 'Connexion Spotify expirée : reconnecte-toi dans Réglages › Spotify.'; }
        return null;
      }
      ecrireLocal(CLE_JETONS, { ...t, acces: j.access_token, refresh: j.refresh_token || t.refresh, expire: Date.now() + (j.expires_in - 60) * 1000 });
      return j.access_token;
    })().finally(() => { retourEnCours = null; });
    return retourEnCours;
  }

  /* ---------- API ---------- */
  // Renvoie { ok, status, data, raison }. raison : 'appareil' (aucun appareil actif), 'premium', 'connexion', 'reseau'.
  async function api(methode, chemin, corps, essai = 0) {
    const jeton = await acces(); if (!jeton) return { ok: false, raison: 'connexion' };
    let r;
    try {
      r = await fetch(API + chemin, { method: methode, headers: { Authorization: 'Bearer ' + jeton, ...(corps ? { 'Content-Type': 'application/json' } : {}) },
        body: corps ? JSON.stringify(corps) : undefined });
    } catch { return { ok: false, raison: 'reseau' }; }
    if (r.status === 401 && !essai) { const t = jetons(); if (t) ecrireLocal(CLE_JETONS, { ...t, expire: 0 }); return api(methode, chemin, corps, 1); }
    const texte = await r.text(); let data = null; try { data = texte ? JSON.parse(texte) : null; } catch { }
    if (r.ok) return { ok: true, status: r.status, data };
    const raisonApi = data?.error?.reason || '';
    const raison = r.status === 404 || raisonApi === 'NO_ACTIVE_DEVICE' ? 'appareil' : r.status === 403 && raisonApi === 'PREMIUM_REQUIRED' ? 'premium' : 'autre';
    return { ok: false, status: r.status, data, raison, texte: data?.error?.message || `Erreur ${r.status}` };
  }
  const EXPLICATIONS = {
    appareil: 'Aucun appareil Spotify actif : ouvre Spotify sur ton ordinateur ou ton téléphone, puis réessaie.',
    premium: 'Spotify Premium est requis pour contrôler la lecture.',
    connexion: 'Spotify n’est pas connecté sur cet appareil (Réglages › Spotify).',
    reseau: 'Spotify injoignable (réseau).',
  };
  const expliquer = r => EXPLICATIONS[r.raison] || r.texte || 'Action refusée par Spotify.';

  async function lireEtat() {
    if (!connecte()) { etat = null; return; }
    const r = await api('GET', '/me/player?additional_types=episode');
    if (r.ok) { etat = r.status === 204 ? null : r.data; message = etat ? '' : EXPLICATIONS.appareil; }
    else if (r.raison !== 'reseau') { etat = null; message = expliquer(r); }
  }
  // Aucun appareil actif : on prend celui qui est disponible (l’ordinateur d’abord) et on y transfère la lecture.
  async function appareilDisponible() {
    const r = await api('GET', '/me/player/devices'); if (!r.ok) return null;
    const l = r.data?.devices || [];
    return l.find(d => d.is_active) || l.find(d => d.type === 'Computer') || l[0] || null;
  }
  // Commande; si aucun appareil n’est actif, on réessaie une fois sur un appareil disponible.
  async function commande(methode, chemin, corps) {
    if (enVol) return; enVol = true;
    try {
      let r = await api(methode, chemin, corps);
      if (!r.ok && r.raison === 'appareil') {
        const d = await appareilDisponible();
        if (d) r = await api(methode, chemin + (chemin.includes('?') ? '&' : '?') + 'device_id=' + encodeURIComponent(d.id), corps);
      }
      if (!r.ok) toast(expliquer(r));
      await new Promise(res => setTimeout(res, 350)); // Spotify met un instant à refléter la commande
      await lireEtat(); majTuile();
    } finally { enVol = false; }
  }
  async function chargerPlaylists(force = false) {
    if (!connecte() || (!force && playlists && Date.now() - playlistsLe < 10 * 6e4)) return;
    const r = await api('GET', '/me/playlists?limit=50');
    if (r.ok) { playlists = (r.data?.items || []).filter(Boolean).map(p => ({ uri: p.uri, nom: p.name })); playlistsLe = Date.now(); majTuile(); }
  }

  /* ---------- Tuile du mode présentation ---------- */
  const IC = {
    prec: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9 12z" fill="currentColor"/></svg>',
    suiv: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l11-7z" fill="currentColor"/></svg>',
    jouer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor"/></svg>',
  };
  function corpsTuile() {
    if (!clientId() || !connecte()) return `<div class="vide">${esc(message || 'Spotify n’est pas connecté sur cet appareil.')} <button type="button" class="btn" data-sp-reglages>Réglages › Spotify</button></div>`;
    const it = etat?.item, joue = !!etat?.is_playing, app = etat?.device;
    const image = it?.album?.images?.slice(-2)[0]?.url || it?.images?.[0]?.url || it?.show?.images?.[0]?.url || '';
    const artistes = it?.artists ? it.artists.map(a => a.name).join(', ') : it?.show?.name || '';
    const volOk = app && app.supports_volume !== false && app.volume_percent != null;
    return `<div class="sp-lecteur">
        ${image ? `<img class="sp-pochette" src="${esc(image)}" alt="" width="64" height="64" loading="lazy">` : '<div class="sp-pochette sp-sans" aria-hidden="true">♫</div>'}
        <div class="sp-titre">${it ? `<b>${esc(it.name)}</b><small>${esc(artistes)}</small>` : `<small>${esc(message || 'Rien en lecture')}</small>`}
          ${app ? `<small class="sp-appareil">sur ${esc(app.name)}</small>` : ''}</div>
      </div>
      <div class="sp-boutons" role="group" aria-label="Commandes Spotify">
        <button type="button" class="btn" data-sp="prec" aria-label="Morceau précédent" title="Précédent">${IC.prec}</button>
        <button type="button" class="btn primaire sp-jouer" data-sp="${joue ? 'pause' : 'jouer'}" aria-label="${joue ? 'Pause' : 'Lecture'}" title="${joue ? 'Pause' : 'Lecture'}">${joue ? IC.pause : IC.jouer}</button>
        <button type="button" class="btn" data-sp="suiv" aria-label="Morceau suivant" title="Suivant">${IC.suiv}</button>
        <label class="sp-volume" title="${volOk ? 'Volume' : 'Volume non réglable sur cet appareil'}"><span aria-hidden="true">🔊</span>
          <input type="range" min="0" max="100" step="5" value="${volOk ? app.volume_percent : 0}" data-sp-volume aria-label="Volume" ${volOk ? '' : 'disabled'}></label>
      </div>
      <select data-sp-playlist aria-label="Lancer une playlist"><option value="">${playlists ? 'Lancer une playlist…' : 'Chargement des playlists…'}</option>
        ${(playlists || []).map(p => `<option value="${esc(p.uri)}" ${etat?.context?.uri === p.uri ? 'selected' : ''}>${esc(p.nom)}</option>`).join('')}</select>`;
  }
  // HTML complet de la tuile du mode présentation (appelé par lot12 à chaque dessin du tableau).
  const tuile = () => `<section class="pr-tuile pr-spotify"><header><h2>Spotify</h2></header><div class="pr-corps" data-sp-corps>${corpsTuile()}</div></section>`;
  // Encadré de l’accueil (déplaçable comme les autres). Vide si Spotify n’est pas réglé : il ne s’affiche alors pas.
  const encart = () => actif() ? `<section class="bloc bloc-spotify"><header><h2>🎵 Spotify</h2></header><div class="sp-accueil" data-sp-corps>${corpsTuile()}</div></section>` : '';
  // Mise à jour sur place (sans redessiner la page) de chaque tuile affichée (accueil et mode présentation),
  // en laissant tranquille celle dont on bouge le volume ou la playlist.
  function majTuile() {
    document.querySelectorAll('[data-sp-corps]').forEach(z => {
      if (z.contains(document.activeElement) && document.activeElement.matches('[data-sp-volume], [data-sp-playlist]')) return;
      z.innerHTML = corpsTuile(); brancherUne(z);
    });
  }
  function brancher(racine) {
    if (racine.matches?.('[data-sp-corps]')) return brancherUne(racine);
    racine.querySelectorAll('[data-sp-corps]').forEach(brancherUne);
  }
  // Accueil : branche l’encadré et lance le rafraîchissement (il s’arrête seul quand plus aucune tuile n’est affichée).
  function brancherAccueil(v) { if (!v.querySelector('[data-sp-corps]')) return; brancher(v); demarrer(); }
  function brancherUne(z) {
    z.querySelector('[data-sp-reglages]')?.addEventListener('click', () => { c.fermerPresentation?.(); c.ouvrirReglages?.(); });
    z.querySelectorAll('[data-sp]').forEach(b => b.onclick = () => {
      const k = b.dataset.sp;
      if (k === 'jouer') commande('PUT', '/me/player/play');
      else if (k === 'pause') commande('PUT', '/me/player/pause');
      else if (k === 'suiv') commande('POST', '/me/player/next');
      else if (k === 'prec') commande('POST', '/me/player/previous');
    });
    const vol = z.querySelector('[data-sp-volume]');
    if (vol) vol.oninput = () => { clearTimeout(attenteVolume); attenteVolume = setTimeout(() => commande('PUT', `/me/player/volume?volume_percent=${+vol.value}`), 300); };
    const pl = z.querySelector('[data-sp-playlist]');
    if (pl) pl.onchange = () => { if (pl.value) { const uri = pl.value; pl.blur(); commande('PUT', '/me/player/play', { context_uri: uri }); } };
  }
  // Rafraîchissement tant qu’une tuile est affichée (accueil ou mode présentation) et que l’onglet est visible.
  // Plus aucune tuile à l’écran (autre module, mode présentation fermé) : le rafraîchissement s’arrête de lui-même.
  const tuileAffichee = () => !!document.querySelector('[data-sp-corps]');
  async function rafraichir() {
    if (!tuileAffichee()) return arreter(true);
    if (document.hidden || !connecte()) return;
    await lireEtat(); majTuile();
  }
  function demarrer() {
    if (minuterie || !clientId()) return;
    rafraichir(); chargerPlaylists();
    minuterie = setInterval(rafraichir, 5000);
  }
  // Fermeture du mode présentation : on continue si l’encadré de l’accueil est encore là, dessous.
  function arreter(force = false) { if (!force && tuileAffichee()) return; clearInterval(minuterie); minuterie = null; }
  const actif = () => !!clientId();

  /* ---------- Réglages › Spotify ---------- */
  function blocReglages() {
    const id = clientId(), ok = connecte();
    return `<section class="bloc" id="blocSpotify"><header><h2>🎵 Spotify</h2>${ok ? '<span class="pastille st-Terminé">Connecté sur cet appareil</span>' : ''}</header>
      <div class="sp-reglages">
        <p class="aide">Télécommande Spotify sur l’accueil et dans le mode présentation (Spotify Premium requis). À faire une seule fois :</p>
        <ol class="aide">
          <li>Sur <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a>, crée une app (nom libre, ex. « ORBITE »), API cochée : <b>Web API</b>.</li>
          <li>Dans « Redirect URIs », colle exactement cette adresse : <code class="sp-adresse">${esc(adresseRetour())}</code> <button type="button" class="btn discret" data-sp-copier>Copier</button></li>
          <li>Copie le <b>Client ID</b> de l’app ici, enregistre, puis « Connecter Spotify ».</li>
        </ol>
        <div class="rangee"><input name="sp_client" value="${esc(id)}" placeholder="Client ID (32 caractères)" autocomplete="off" spellcheck="false" aria-label="Client ID Spotify">
          <button type="button" class="btn" data-sp-enregistrer>Enregistrer</button>
          ${ok ? '<button type="button" class="btn" data-sp-deconnecter>Déconnecter cet appareil</button>' : `<button type="button" class="btn primaire" data-sp-connecter ${id ? '' : 'disabled'}>Connecter Spotify</button>`}</div>
        <p class="aide">Le Client ID n’est pas un secret (il suit ton compte ORBITE). La connexion, elle, reste sur cet appareil : connecte chaque appareil une fois.</p>
      </div></section>`;
  }
  function complementReglages(v) {
    const col = v.querySelectorAll('.grille > .colonne')[1] || v.querySelector('.grille > .colonne') || v;
    col.insertAdjacentHTML('beforeend', blocReglages());
    const b = v.querySelector('#blocSpotify'); if (!b) return;
    b.querySelector('[data-sp-copier]').onclick = () => navigator.clipboard?.writeText(adresseRetour()).then(() => toast('Adresse copiée'), () => toast(adresseRetour()));
    b.querySelector('[data-sp-enregistrer]').onclick = async () => {
      const val = b.querySelector('[name=sp_client]').value.trim();
      if (val && !/^[0-9a-f]{32}$/i.test(val)) return toast('Le Client ID Spotify fait 32 caractères (chiffres et lettres a à f).');
      // reglages.valeur n’accepte pas de valeur vide : retirer le Client ID supprime la ligne.
      const { error } = val ? await c.sb.from('reglages').upsert({ cle: 'spotify_client_id', valeur: val })
        : await c.sb.from('reglages').delete().eq('cle', 'spotify_client_id');
      if (error) return toast('Échec : ' + error.message);
      S.reglages = S.reglages.filter(x => x.cle !== 'spotify_client_id');
      if (val) S.reglages.push({ cle: 'spotify_client_id', valeur: val });
      toast(val ? 'Client ID enregistré' : 'Client ID retiré'); c.rendre();
    };
    b.querySelector('[data-sp-connecter]')?.addEventListener('click', connecter);
    b.querySelector('[data-sp-deconnecter]')?.addEventListener('click', () => { deconnecter(); toast('Spotify déconnecté de cet appareil'); c.rendre(); });
  }

  terminerConnexion().catch(() => {});
  return { actif, tuile, encart, brancher, brancherAccueil, demarrer, arreter, complementReglages, chargerPlaylists };
}
