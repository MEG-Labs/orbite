// ORBITE · Lot 48 : gestes hors ligne et conflits.
//
// Toutes les écritures passent par fetchHorsLigne (réglé dans app.js). Sans réseau, celles-ci sont gardées sur l'appareil et
// l'interface continue comme si elles avaient réussi :
//   · modifier une tâche, un achat ou une note (PATCH sur un ou plusieurs id);
//   · créer une note, ajouter ou retirer un café; les captures (mettreEnFile).
// Tout le reste (supprimer, créer un projet, registres numérotés…) échoue avec un message, comme avant.
//
// Une entrée de la file = une ligne d'une table. Plusieurs gestes sur la même ligne sont regroupés. « base » garde les valeurs
// d'avant : au retour du réseau, un champ n'est en conflit que si la valeur en ligne n'est ni celle d'avant, ni la mienne.
// Rien n'est écrasé en silence : un conflit attend une réponse.
const CLE = 'orbite-file';
const DELAI = 10000; // réseau très faible : au-delà, on se considère hors ligne
const MODIFIABLES = ['actions', 'achats', 'notes'], CREABLES = ['notes', 'cafes'], RETIRABLES = ['cafes'];
const DERIVES = ['realisee_le', 'chrono_debut', 'duree_reelle_min']; // calculés ici à la place de la base : jamais en conflit
export const estReseau = e => !!e && /fetch|network|load failed|délai réseau/i.test(e.message || String(e));
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));

// fetch avec délai maximal. Un délai dépassé a l'allure d'une panne réseau (« fetch » dans le message).
export async function fetchDelai(url, opts = {}) {
  if (opts.signal) return fetch(url, opts);
  const ctl = new AbortController(), m = setTimeout(() => ctl.abort(), DELAI);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); }
  catch (e) { throw ctl.signal.aborted ? new TypeError('Failed to fetch (délai réseau dépassé)') : e; }
  finally { clearTimeout(m); }
}

/* ================= Comparaison ================= */
const ISO = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/;
const stable = v => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v;
export function egal(a, b) {
  a = a ?? null; b = b ?? null;
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a === 'string' && typeof b === 'string' && ISO.test(a) && ISO.test(b)) return new Date(a).getTime() === new Date(b).getTime();
  if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
  return String(a) === String(b);
}
// Champs en conflit : la valeur en ligne a bougé depuis mon geste, et ce n'est pas celle que je veux.
export const champsEnConflit = (entree, enLigne) => Object.keys(entree.corps).filter(k => !DERIVES.includes(k) && !egal(enLigne[k], entree.corps[k]) && !egal(enLigne[k], entree.base?.[k]));

/* ================= File ================= */
let S = null, baseDe = () => null;
export function lireFile() {
  let f = []; try { f = JSON.parse(localStorage.getItem(CLE) || '[]'); } catch { }
  // Captures gardées par une version d'avant le lot 48 : { table, ligne }.
  return (Array.isArray(f) ? f : []).map(x => x.op ? x : { op: 'creer', table: x.table, id: x.ligne?.id || uuid(), corps: x.ligne || {}, le: x.le });
}
function ecrireFile(f) {
  try { localStorage.setItem(CLE, JSON.stringify(f)); } catch { throw new Error('Mémoire de l’appareil pleine : geste non gardé'); }
  if (S) S.file = f;
}
const trouver = (f, table, id) => f.find(x => x.table === table && x.id === id);
const enlever = e => ecrireFile(lireFile().filter(x => !(x.table === e.table && x.id === e.id)));
const remplacer = e => ecrireFile(lireFile().map(x => x.table === e.table && x.id === e.id ? e : x));

export function garderCreation(table, ligne) {
  const e = { op: 'creer', table, id: ligne.id || uuid(), corps: ligne, le: new Date().toISOString() };
  ecrireFile([...lireFile().filter(x => !(x.table === table && x.id === e.id)), e]);
  return e;
}
// Champs que la base calcule d'habitude « maintenant » : on fixe l'heure du geste, pas celle de l'envoi.
function completerAction(ligne, corps, e, le) {
  if (!('statut' in corps) || corps.statut === ligne.statut) return corps;
  const r = { ...corps };
  if (r.statut === 'Terminé' && !('realisee_le' in r) && !ligne.realisee_le) r.realisee_le = le;
  if (!('chrono_debut' in r)) {
    if (ligne.statut === 'En cours' && ligne.chrono_debut) {
      const min = Math.max(0, Math.round((new Date(le) - new Date(ligne.chrono_debut)) / 6e4));
      if (!('duree_reelle_min' in r)) r.duree_reelle_min = (ligne.duree_reelle_min || 0) + min;
      if (new Date(le) > new Date(ligne.chrono_debut)) (e.seances ||= []).push({ id: uuid(), type: 'chrono', action_id: ligne.id, debut: ligne.chrono_debut, fin: le });
    }
    if (r.statut === 'En cours') r.chrono_debut = le; else if (ligne.chrono_debut) r.chrono_debut = null;
  }
  return r;
}
// Renvoie la ligne telle qu'elle sera, ou null si cette ligne est inconnue sur l'appareil.
function garderModification(table, id, corps) {
  const f = lireFile(), le = new Date().toISOString();
  let e = trouver(f, table, id);
  const origine = baseDe(table, id);
  if (!e && !origine) return null;
  if (!e) { e = { op: 'modifier', table, id, corps: {}, base: {}, le }; f.push(e); }
  const courante = { ...(origine || {}), ...e.corps, id };
  const complet = table === 'actions' && e.op === 'modifier' ? completerAction(courante, corps, e, le) : corps;
  if (e.op === 'modifier') for (const k of Object.keys(complet)) if (!(k in e.base)) e.base[k] = origine?.[k] ?? null;
  e.corps = { ...e.corps, ...complet }; e.le = le; delete e.erreur; delete e.conflit;
  ecrireFile(f);
  return { ...courante, ...complet };
}

/* ================= Interception des écritures ================= */
function lireRequete(url, opts) {
  const u = new URL(String(url?.url || url)), m = (opts.method || 'GET').toUpperCase();
  const t = u.pathname.match(/\/rest\/v1\/(\w+)$/)?.[1];
  if (!t || m === 'GET') return null;
  const filtres = [...u.searchParams.keys()].filter(k => !['select', 'columns'].includes(k));
  let ids = null;
  if (filtres.length === 1 && filtres[0] === 'id') {
    const v = u.searchParams.get('id');
    ids = v.startsWith('eq.') ? [v.slice(3)] : v.startsWith('in.(') ? v.slice(4, -1).split(',').map(x => x.replace(/^"|"$/g, '')).filter(Boolean) : null;
  }
  let corps = null; try { corps = JSON.parse(opts.body); } catch { }
  return { m, t, ids, corps, objet: !!corps && typeof corps === 'object' && !Array.isArray(corps), filtres: filtres.length };
}
function reponse(opts, lignes, statut) {
  const h = new Headers(opts.headers || {});
  if (!/return=representation/.test(h.get('prefer') || '')) return new Response(null, { status: statut });
  const un = /pgrst\.object/.test(h.get('accept') || '');
  return new Response(JSON.stringify(un ? lignes[0] : lignes), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
function garder(q, opts) {
  if (q.m === 'PATCH') {
    if (q.ids.some(id => !trouver(lireFile(), q.t, id) && !baseDe(q.t, id))) return null; // ligne inconnue : on ne devine pas
    return reponse(opts, q.ids.map(id => garderModification(q.t, id, q.corps)), 204);
  }
  if (q.m === 'POST') { garderCreation(q.t, q.corps); return reponse(opts, [{ ...DEFAUTS[q.t]?.(), ...q.corps }], 201); }
  // Retirer un café : s'il n'est pas encore envoyé, il disparaît simplement de la file.
  const f = lireFile().filter(x => !(x.table === q.t && q.ids.includes(x.id) && x.op === 'creer'));
  const dejaLocal = lireFile().filter(x => x.table === q.t && x.op === 'creer').map(x => x.id);
  ecrireFile([...f, ...q.ids.filter(id => !dejaLocal.includes(id)).map(id => ({ op: 'retirer', table: q.t, id, corps: {}, le: new Date().toISOString() }))]);
  return reponse(opts, [], 204);
}
const DEFAUTS = {
  notes: () => { const n = new Date().toISOString(); return { type: 'Note', mots_cles: [], archivee: false, contenu: '', cree_le: n, maj_le: n }; },
  actions: () => { const n = new Date().toISOString(); return { statut: 'À traiter', cree_le: n, maj_le: n }; },
};
const recentes = new Map(); // « table|id » → champs écrits en ligne depuis le dernier chargement (la base de comparaison suit)

/* ---------- Session sans réseau ---------- */
// Le jeton dure 1 h. Sans réseau, Supabase tenterait de le renouveler jusqu'à 30 s avant CHAQUE requête. On lui rend plutôt la
// session gardée sur l'appareil, pour 2 minutes : elle ne donne accès à rien en ligne, elle évite seulement l'attente. Le vrai
// renouvellement se fait au retour du réseau, avec le même jeton de renouvellement (jamais consommé entre-temps).
let auRetour = () => {}, renouveler = () => {};
function sessionGardee() { try { return JSON.parse(localStorage.getItem(Object.keys(localStorage).find(x => /^sb-.*-auth-token$/.test(x)))); } catch { return null; } }
// Provisoire = le jeton lui-même est expiré, peu importe la durée annoncée à Supabase (vrai aussi après avoir rouvert l'app).
function provisoire() {
  try { const p = sessionGardee().access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(atob(p)).exp * 1000 < Date.now(); } catch { return false; }
}
async function fetchJeton(url, opts) {
  try {
    if (navigator.onLine === false) throw new TypeError('Failed to fetch');
    const etait = provisoire(), r = await fetchDelai(url, opts);
    if (r.ok && etait) setTimeout(() => auRetour(), 50); // la nouvelle session est enregistrée juste après la réponse
    return r;
  } catch (e) {
    const s = sessionGardee();
    if (!s?.user || !s.refresh_token) throw e;
    return new Response(JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, token_type: 'bearer', expires_in: 120, user: s.user }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
}
export const fetchHorsLigne = suite => async (url, opts = {}) => {
  const adresse = String(url?.url || url);
  if (/\/auth\/v1\/token\?.*refresh_token/.test(adresse)) return fetchJeton(url, opts);
  // Réseau revenu, mais jeton encore provisoire : on le renouvelle, et la requête compte comme hors ligne d'ici là.
  const suivant = async (u, o) => { const r = await suite(u, o); if (r.status === 401 && provisoire()) { setTimeout(() => renouveler(), 0); throw new TypeError('Failed to fetch (session à renouveler)'); } return r; };
  const q = lireRequete(url, opts);
  const gardable = q && ((q.m === 'PATCH' && q.ids?.length && q.objet && MODIFIABLES.includes(q.t))
    || (q.m === 'POST' && q.objet && !q.filtres && CREABLES.includes(q.t)) || (q.m === 'DELETE' && q.ids?.length && RETIRABLES.includes(q.t)));
  if (!gardable) return suivant(url, opts);
  // L'id est choisi ici : si la réponse se perd en route, le renvoi ne crée pas de doublon.
  if (q.m === 'POST' && !q.corps.id) { q.corps.id = uuid(); opts = { ...opts, body: JSON.stringify(q.corps) }; }
  // Ligne créée hors ligne et pas encore envoyée : le changement rejoint sa création.
  const local = q.m !== 'POST' && lireFile().some(x => x.op === 'creer' && x.table === q.t && q.ids.includes(x.id));
  if (local || navigator.onLine === false) { const r = garder(q, opts); if (r) { apresGeste(); return r; } }
  let r;
  try { r = await suivant(url, opts); }
  catch (e) { const g = estReseau(e) || e?.name === 'AbortError' ? garder(q, opts) : null; if (!g) throw e; apresGeste(); return g; }
  if (r.ok && q.m === 'PATCH') q.ids.forEach(id => {
    const k = q.t + '|' + id; recentes.set(k, { ...recentes.get(k), ...q.corps });
    // Un geste plus ancien attendait sur les mêmes champs : celui-ci, plus récent, l'a remplacé.
    const e = trouver(lireFile(), q.t, id);
    if (e?.op === 'modifier') {
      const retires = Object.keys(q.corps); if (retires.includes('statut')) { retires.push(...DERIVES); delete e.seances; }
      retires.forEach(x => { delete e.corps[x]; delete e.base[x]; }); delete e.conflit;
      if (Object.keys(e.corps).length) remplacer(e); else enlever(e);
    }
  });
  return r;
};
let apresGeste = () => {};

/* ================= Installation ================= */
// c : { S, sbDirect (client sans interception), ligneBrute(table, id), rafraichir, rendre, toast, esc, dialogue, decrire }
export function installerHorsLigne(c) {
  S = c.S; S.file = lireFile();
  baseDe = (t, id) => { const l = c.ligneBrute(t, id); return l ? { ...l, ...recentes.get(t + '|' + id) } : null; };
  apresGeste = () => { if (navigator.onLine !== false) planifier(); };
  const sb = c.sbDirect;
  const reprendre = () => { if (S.session) return vider().then(() => { if (S.horsLigne) return c.rafraichir(); }).catch(() => {}); };
  auRetour = reprendre; renouveler = () => c.renouveler();
  let essai = null;
  const planifier = () => { clearTimeout(essai); essai = setTimeout(() => vider(), 15000); };

  // Remet les gestes en attente par-dessus les données chargées.
  function appliquer() {
    for (const e of lireFile()) {
      if (e.op === 'modifier') { const l = (S[e.table] || []).find(x => x.id === e.id); if (l) Object.assign(l, e.corps); }
      else if (e.op === 'creer' && Array.isArray(S[e.table]) && !S[e.table].some(x => x.id === e.id)) S[e.table].push({ ...DEFAUTS[e.table]?.(), ...e.corps, id: e.id });
      else if (e.op === 'retirer' && Array.isArray(S[e.table])) S[e.table] = S[e.table].filter(x => x.id !== e.id);
    }
  }
  const chargee = t => { for (const k of [...recentes.keys()]) if (k.startsWith(t + '|')) recentes.delete(k); };

  async function ecrire(e, corps) {
    const r = await sb.from(e.table).update(corps).eq('id', e.id);
    if (r.error) return r.error;
    for (const s of e.seances || []) { const x = await sb.from('seances').insert(s); if (x.error && x.error.code !== '23505') return x.error; }
    return null;
  }
  async function envoyer(e) {
    if (e.op === 'creer') { const { error } = await sb.from(e.table).insert({ ...e.corps, id: e.id }); return error?.code === '23505' ? null : error; }
    if (e.op === 'retirer') return (await sb.from(e.table).delete().eq('id', e.id)).error;
    const { data, error } = await sb.from(e.table).select(['id', ...Object.keys(e.corps)].join(',')).eq('id', e.id).maybeSingle();
    if (error) return error;
    if (!data) { e.conflit = { supprimee: true }; return null; }
    const ks = champsEnConflit(e, data);
    if (ks.length) { e.conflit = { champs: ks, enLigne: Object.fromEntries(Object.keys(e.corps).map(k => [k, data[k]])) }; return null; }
    return ecrire(e, e.corps);
  }
  let cours = null;
  function vider() {
    if (cours) return cours;
    clearTimeout(essai);
    cours = (navigator.locks ? navigator.locks.request('orbite-file', viderFile) : viderFile()).finally(() => { cours = null; });
    return cours;
  }
  async function viderFile() {
    if (!lireFile().length || navigator.onLine === false || !S.session) return;
    let envoyes = 0;
    for (const x of lireFile()) {
      const e = structuredClone(x); delete e.erreur; delete e.conflit;
      let err; try { err = await envoyer(e); } catch (er) { err = er; }
      if (estReseau(err) || /JWT/.test(err?.message || '')) { if (provisoire()) c.renouveler(); planifier(); break; }
      // Un nouveau geste est arrivé sur cette ligne pendant l'envoi : on garde la nouvelle version, reprise au prochain passage.
      const maintenant = trouver(lireFile(), e.table, e.id);
      if (!maintenant) continue;
      if (maintenant.le !== e.le) { if (!err && !e.conflit && maintenant.op === 'creer') { maintenant.op = 'modifier'; maintenant.base = { ...e.corps }; remplacer(maintenant); } planifier(); continue; }
      if (err) { e.erreur = err.message || String(err); remplacer(e); continue; }
      if (e.conflit) { remplacer(e); continue; }
      enlever(e); envoyes++;
    }
    const conflits = lireFile().filter(x => x.conflit).length, erreurs = lireFile().filter(x => x.erreur).length;
    if (envoyes || conflits || erreurs) await c.rafraichir();
    if (envoyes) c.toast(`${envoyes} geste${envoyes > 1 ? 's' : ''} hors ligne envoyé${envoyes > 1 ? 's' : ''}`);
    if (conflits && !document.querySelector('dialog[open]') && !document.activeElement?.closest?.('.page-note, .page-tache')) trancher();
  }

  /* ---------- Conflits : une question à la fois ---------- */
  const bref = le => c.quand(le);
  function trancher() {
    const e = lireFile().find(x => x.conflit); if (!e) return;
    const reste = lireFile().filter(x => x.conflit).length, d0 = c.decrire(e), supp = e.conflit.supprimee, ks = e.conflit.champs || [];
    const longNote = e.table === 'notes' && ks.includes('contenu');
    const d = c.dialogue(`<form class="conflit">
      <div class="tete-d"><h2>Modifié aux deux endroits</h2><button type="button" class="btn discret" data-fermer aria-label="Plus tard">✕</button></div>
      <div class="corps">
        <p class="large conflit-quoi">${d0}</p>
        <p class="large aide">${supp ? `Tu l’as modifié hors ligne ${c.esc(bref(e.le))}, mais il a été supprimé en ligne entre-temps.`
          : `Tu l’as modifié hors ligne ${c.esc(bref(e.le))}. Entre-temps, il a aussi changé en ligne. Quelle version gardes-tu?`}${reste > 1 ? ` (1 sur ${reste})` : ''}</p>
        ${supp ? '' : `<div class="large conflit-cols">
          <section><h3>Ma version (hors ligne)</h3>${ks.map(k => `<dl><dt>${c.esc(c.libChamp(k))}</dt><dd>${c.valeur(k, e.corps[k])}</dd></dl>`).join('')}</section>
          <section><h3>Version en ligne</h3>${ks.map(k => `<dl><dt>${c.esc(c.libChamp(k))}</dt><dd>${c.valeur(k, e.conflit.enLigne[k])}</dd></dl>`).join('')}</section></div>`}
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Plus tard</button><span style="flex:1"></span>
        ${supp ? `<button type="button" class="btn primaire" data-choix="ligne">Laisser supprimé</button>`
          : `${longNote ? '<button type="button" class="btn" data-choix="deux">Garder les deux</button>' : ''}<button type="button" class="btn" data-choix="ligne">Garder celle en ligne</button><button type="submit" class="btn primaire" data-choix="mienne">Garder la mienne</button>`}</div></form>`, async () => false);
    d.querySelectorAll('[data-choix]').forEach(b => b.onclick = async ev => {
      ev.preventDefault(); d.querySelectorAll('button').forEach(x => { x.disabled = true; });
      let err = null;
      if (b.dataset.choix === 'mienne') err = await ecrire(e, e.corps);
      else if (b.dataset.choix === 'deux') {
        const o = baseDe('notes', e.id) || {}, mienne = { ...o, ...e.corps };
        err = (await sb.from('notes').insert({ titre: `${mienne.titre || 'Sans titre'} (copie hors ligne)`, contenu: mienne.contenu, type: mienne.type || 'Note', date: mienne.date, mots_cles: mienne.mots_cles || [], projet_id: mienne.projet_id || null, domaine_id: mienne.domaine_id || null, cahier_id: mienne.cahier_id || null })).error;
      }
      if (err) { d.querySelectorAll('button').forEach(x => { x.disabled = false; }); c.toast('Échec : ' + err.message); return; }
      enlever(e); d.close(); await c.rafraichir(); trancher();
    });
  }
  function bandeau() {
    const f = S.file || [], n = f.length, k = f.filter(x => x.conflit).length, r = f.filter(x => x.erreur).length, pl = n > 1 ? 's' : '';
    if (S.horsLigne) return `<div class="bandeau-horsligne">Hors ligne · données ${c.esc(bref(S.horsLigne))}. ${n ? `<b>${n} geste${pl} gardé${pl}</b> sur cet appareil, envoyé${pl} au retour du réseau.` : 'Tâches, achats, notes, cafés et captures marchent; ils seront envoyés au retour du réseau.'}</div>`;
    if (!n) return '';
    return `<div class="bandeau-horsligne">${k ? `<b>${k} conflit${k > 1 ? 's' : ''}</b> à trancher.` : r ? `<b>${r} geste${r > 1 ? 's' : ''} refusé${r > 1 ? 's' : ''}</b> par la base : ${c.esc(f.find(x => x.erreur).erreur)}` : `${n} geste${pl} en attente d’envoi.`}
      <button type="button" class="btn discret" data-file="${k ? 'trancher' : r ? 'abandonner' : 'envoyer'}">${k ? 'Trancher' : r ? 'Abandonner ces gestes' : 'Envoyer maintenant'}</button></div>`;
  }
  function brancher(racine) {
    const b = racine.querySelector('[data-file]'); if (!b) return;
    b.onclick = () => {
      if (b.dataset.file === 'trancher') return trancher();
      if (b.dataset.file === 'envoyer') { b.disabled = true; return vider().then(() => c.rendre()); }
      if (!b.dataset.sur) { b.dataset.sur = 1; b.textContent = 'Confirmer l’abandon'; return; }
      ecrireFile(lireFile().filter(x => !x.erreur)); c.rafraichir();
    };
  }
  window.addEventListener('online', () => { if (provisoire()) c.renouveler(); else reprendre(); });
  window.addEventListener('offline', () => { if (S.session && !S.horsLigne) { S.horsLigne = S.chargeLe || new Date().toISOString(); if (!document.querySelector('dialog[open]') && !document.activeElement?.closest?.('.page-note, .page-tache')) c.rendre(); } });
  return { appliquer, chargee, vider, trancher, bandeau, brancher, enAttente: (t, id) => !!trouver(lireFile(), t, id), oublier: () => { try { localStorage.removeItem(CLE); } catch { } S.file = []; } };
}
