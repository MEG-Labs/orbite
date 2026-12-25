// ORBITE · Lot 43 : Retour (navigation) et Annuler (Ctrl+Z) — migration supabase/migrations/20261217_annuler.sql
//
// 1. RETOUR : chaque écran (module, projet, note, tâche pleine page, sous-onglet) devient une entrée de l'historique du
//    navigateur. Bouton Précédent, Alt+←, bouton « retour » de la souris et retour Android ramènent à l'écran précédent,
//    dans le bon onglet ORBITE. Une fenêtre ouverte se ferme d'abord (on reste sur l'écran).
//    Les filtres (recherche, tri…) ne créent pas d'entrée : ils sont gardés avec l'écran.
//
// 2. ANNULER : chaque clic ou touche démarre un « geste ». Les écritures envoyées à Supabase dans les 30 secondes qui
//    suivent portent l'en-tête x-orbite-geste; un déclencheur de la base garde l'état avant / après de chaque ligne
//    touchée (prive.journal), y compris les effets des autres déclencheurs et des suppressions en cascade.
//    Ctrl+Z (hors d'un champ texte : là, Ctrl+Z défait la frappe) ou le bouton « Annuler » du message remet ces lignes
//    comme avant, d'un seul coup (fonction annuler_geste). Pile des 20 derniers gestes de la session.
//    Refusé : registres numérotés ou officiels (décisions DCS, sceaux, rapports, Registre, décorations…), tours de table
//    figés, comptes rendus traités, et toute ligne modifiée depuis (rien n'est écrasé).
//    Les écritures faites sans geste (chargement, rafraîchissement, tâches de fond) ne sont jamais journalisées.

import { fetchDelai } from './horsligne.js'; // lot 48 : délai maximal

const DELAI_GESTE = 30000, MAX_PILE = 20;
const A = { geste: null, depuis: 0, pause: 0, pile: [], actif: true };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => { const r = Math.random() * 16 | 0; return (ch === 'x' ? r : (r & 3 | 8)).toString(16); }));
const estChamp = el => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
const estCtrlZ = e => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z';

export function nouveauGeste() { A.geste = uuid(); A.depuis = Date.now(); }
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', nouveauGeste, true);
  document.addEventListener('keydown', e => { if (!e.repeat && !estCtrlZ(e) && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) nouveauGeste(); }, true);
}
// Écritures en arrière-plan (chargement des données) : jamais rattachées à un geste.
export const sansGeste = async f => { A.pause++; try { return await f(); } finally { A.pause--; } };

function noter(g) {
  const haut = A.pile[A.pile.length - 1];
  if (haut?.g === g) { haut.le = Date.now(); return; }
  A.pile.push({ g, le: Date.now(), lib: '' });
  if (A.pile.length > MAX_PILE) A.pile.shift();
}
// fetch de Supabase : ajoute l'en-tête du geste aux écritures (POST, PATCH, PUT, DELETE) de l'API REST.
export function fetchOrbite(url, opts = {}) {
  const m = (opts.method || 'GET').toUpperCase(), u = String(url?.url || url);
  const g = A.geste;
  const marquer = A.actif && !A.pause && g && Date.now() - A.depuis < DELAI_GESTE && !['GET', 'HEAD', 'OPTIONS'].includes(m)
    && u.includes('/rest/v1/') && !/\/rpc\/(annuler_geste|journal_purger|reclamer_orbite|etat_tables)/.test(u);
  if (!marquer) return u.includes('/rest/v1/') ? fetchDelai(url, opts) : fetch(url, opts);
  const h = new Headers(opts.headers || {}); h.set('x-orbite-geste', g);
  return fetchDelai(url, { ...opts, headers: h }).then(r => { if (r.ok) noter(g); return r; });
}

/* ================= Message (toast) avec « Annuler » ================= */
// Appelé par toast() : si une écriture vient d'avoir lieu (moins de 4 s), le message prend le bouton « Annuler »
// et devient le libellé de l'action dans la pile.
export function decorerToast(el, msg, esc) {
  const haut = A.pile[A.pile.length - 1];
  if (!haut || Date.now() - haut.le > 4000 || /^Annulé|ne s’annule pas|Rien à annuler|Annulation/.test(msg)) { el.textContent = msg; return 2200; }
  if (!haut.lib) haut.lib = msg;
  el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="toast-annuler" data-g="${haut.g}" title="Annuler cette action (Ctrl+Z)">Annuler</button>`;
  el.querySelector('.toast-annuler').onclick = () => annulerGeste(haut.g);
  return 6000;
}

/* ================= Annuler ================= */
let ctx = null;
export function installerAnnuler(c) {
  ctx = c;
  document.addEventListener('keydown', e => {
    if (!estCtrlZ(e) || !ctx.S.session || estChamp(document.activeElement)) return;
    e.preventDefault(); annulerDernier();
  });
  // Ménage du journal (lignes de plus de 2 jours), sans bloquer le démarrage.
  return { purger: () => ctx.sb.rpc('journal_purger').then(() => {}, () => {}), pile: () => A.pile.slice() };
}
let enCours = false;
function annulerDernier() {
  const haut = A.pile[A.pile.length - 1];
  if (!haut) return ctx.toast('Rien à annuler dans cette session.');
  annulerGeste(haut.g);
}
async function annulerGeste(g) {
  if (enCours) return; enCours = true;
  const i = A.pile.findIndex(x => x.g === g), item = A.pile[i];
  A.geste = null; // rien d'autre ne doit se rattacher au geste annulé
  try {
    const { data, error } = await ctx.sb.rpc('annuler_geste', { p_geste: g });
    if (error) {
      if (/annuler_geste/.test(error.message || '') && /function|fonction|schema cache/i.test(error.message || '')) return ctx.toast('Annuler demande la migration 20261217_annuler.sql (Supabase › SQL Editor).');
      return ctx.toast('Annulation impossible : ' + error.message);
    }
    if (!data?.ok) {
      if (data?.definitif && i >= 0) A.pile.splice(i, 1); // refus définitif : on passe à l'action précédente au prochain Ctrl+Z
      return ctx.toast(data?.message || 'Annulation impossible.');
    }
    if (i >= 0) A.pile.splice(i, 1);
    await sansGeste(() => ctx.rafraichir());
    ctx.toast(`Annulé${item?.lib ? ` : ${item.lib}` : ''} (${data.n} ligne${data.n > 1 ? 's' : ''} remise${data.n > 1 ? 's' : ''} comme avant)`);
  } finally { enCours = false; }
}

/* ================= Retour (historique du navigateur) ================= */
// Clés de S.filtres qui désignent un écran (sous-onglet, fiche) : elles créent une entrée. Les autres filtres non.
const CLES_ECRAN = /onglet|^sous$|^tourMode$|^tourVoir$|^dpVue$|^gpTravail$|^gpRaid$|^compagnieId$|^mode$|^vueAgenda$/i;
const N = { restauration: false, pop: 0, replace: null };
const propre = f => { try { return JSON.parse(JSON.stringify(f || {}, (k, v) => v instanceof Set || v instanceof Map ? undefined : v)); } catch { return {}; } };
export function installerRetour({ S, rendre, L9 }) {
  // replaceState(null, …) appelé partout dans ORBITE pour changer l'adresse : on garde l'état de l'entrée.
  const rs = history.replaceState.bind(history);
  N.replace = rs;
  history.replaceState = (st, t, url) => rs(st ?? history.state, t, url);
  const etat = () => {
    const f = propre(S.filtres), ecran = Object.keys(f).filter(k => CLES_ECRAN.test(k)).sort().map(k => `${k}=${f[k] ?? ''}`).join('&');
    const tab = L9.ongletActif?.() || null;
    return { orbite: 1, tab, vue: S.vue, projetId: S.projetId || null, noteId: S.noteId || null, actionId: S.actionId || null, filtres: f,
      cle: [tab, S.vue, S.projetId || '', S.noteId || '', S.actionId || '', ecran].join('|'),
      url: S.vue === 'accueil' ? location.pathname : '#' + S.vue };
  };
  // Appelé à la fin de chaque rendu.
  function apresRendu() {
    if (!S.session) return;
    const st = etat(), cur = history.state;
    if (N.restauration || !cur?.orbite || cur.cle === st.cle) { N.restauration = false; rs(st, '', st.url); return; }
    history.pushState(st, '', st.url);
  }
  window.addEventListener('popstate', e => {
    if (!S.session) return;
    N.pop = Date.now();
    const dlg = [...document.querySelectorAll('dialog[open]')].pop();
    if (dlg) { // une fenêtre ouverte : on la ferme et on reste sur l'écran
      const st = etat(); dlg.close(); history.pushState(st, '', st.url); return;
    }
    const st = e.state; if (!st?.orbite) return;
    N.restauration = true;
    const onglets = L9.onglets?.() || [], t = st.tab && onglets.find(x => x.id === st.tab);
    if (t && st.tab !== L9.ongletActif?.()) {
      Object.assign(t, { vue: st.vue, filtres: st.filtres || {}, projetId: st.projetId, noteId: st.noteId, actionId: st.actionId });
      L9.activer(st.tab);
    } else {
      Object.assign(S, { vue: st.vue, filtres: st.filtres || {}, projetId: st.projetId, noteId: st.noteId, actionId: st.actionId, reorg: false });
      rendre(); window.scrollTo(0, 0);
    }
  });
  // Le changement d'adresse qui accompagne un retour ne doit pas être pris pour un lien direct (#agenda…).
  const venantDuRetour = () => Date.now() - N.pop < 400;
  return { apresRendu, venantDuRetour };
}
