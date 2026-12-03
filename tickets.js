// ORBITE · Lot 22 : numéros de tickets (migration supabase/migrations/20261207_numeros_tickets.sql).
// Un seul endroit pour le format : PRÉFIXE-NNNN (4 chiffres, 5 au-delà de 9999).
//   Actions : série commune (actions.ref), préfixe selon le type : Tâche TCH · Événement EVT · Jalon JAL · Rappel RAP.
//             Les routines (habitudes cochées) ont un numéro en base mais ne l’affichent pas.
//   Modules : une série chacun (colonne ref) : projets PRJ · notes NOT · achats ACH · bacs à sable BAC · trajets TRJ ·
//             interventions INT · abonnements ABO · livres LIV.
// Les numéros sont attribués par la base, jamais par l’interface, et ne changent jamais.
// Ce fichier n’importe rien : la page du tag (equipement.html) et le service des rappels peuvent en reprendre la logique.

export const PREFIXES_ACTIONS = { 'Tâche': 'TCH', 'Événement': 'EVT', 'Jalon': 'JAL', 'Rappel': 'RAP' };
export const PREFIXES = { projets: 'PRJ', notes: 'NOT', achats: 'ACH', bacs_sable: 'BAC', trajets: 'TRJ', interventions: 'INT', abonnements: 'ABO', livres: 'LIV' };
// Tous les préfixes connus, pour reconnaître un numéro tapé dans la recherche.
export const TOUS_PREFIXES = [...Object.values(PREFIXES_ACTIONS), ...Object.values(PREFIXES)];

const prefixe = (table, o) => table === 'actions' ? PREFIXES_ACTIONS[o?.type] : PREFIXES[table];

// « TCH-0386 », ou '' (pas de numéro : migration pas faite, routine, fiche pas encore enregistrée).
export function numero(table, o) {
  const p = o && o.ref != null ? prefixe(table, o) : null;
  return p ? `${p}-${String(o.ref).padStart(4, '0')}` : '';
}
// Pastille HTML du numéro, à placer devant un titre. Vide s’il n’y a pas de numéro.
export function tk(table, o) {
  const n = numero(table, o);
  return n ? `<span class="tk" translate="no">${n}</span>` : '';
}
// Texte « TCH-0386 · Titre » (listes déroulantes, info-bulles, messages, notifications).
export function avecNumero(table, o, titre) {
  const n = numero(table, o);
  return n ? `${n} · ${titre ?? ''}` : (titre ?? '');
}

// Numéro tapé dans la recherche : « 386 », « #386 », « tch386 », « TCH-0386 », « prj 12 ».
// Renvoie { prefixe (ou null), n } ou null si ce n’est pas un numéro.
export function lireNumero(q) {
  const m = /^\s*#?\s*([a-z]{3})?[\s\-#]*0*(\d{1,6})\s*$/i.exec(q || '');
  if (!m) return null;
  const p = m[1] ? m[1].toUpperCase() : null;
  if (p && !TOUS_PREFIXES.includes(p)) return null;
  return { prefixe: p, n: +m[2] };
}
// La fiche porte-t-elle ce numéro? (même série; préfixe vérifié s’il a été tapé)
export function correspondNumero(table, o, lu) {
  if (!lu || !o || o.ref == null || +o.ref !== lu.n) return false;
  const p = prefixe(table, o);
  return !!p && (!lu.prefixe || lu.prefixe === p);
}
