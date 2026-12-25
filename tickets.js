// ORBITE · Lot 22 : numéros de tickets (migration supabase/migrations/20261207_numeros_tickets.sql).
// Un seul endroit pour le format : PRÉFIXE-NNNN (4 chiffres, 5 au-delà de 9999).
//   Actions : série commune (actions.ref), préfixe selon le type : Tâche TCH · Événement EVT · Jalon JAL · Rappel RAP.
//             Les routines (habitudes cochées) ont un numéro en base mais ne l’affichent pas.
//   Modules : une série chacun (colonne ref) : projets PRJ · notes NOT · achats ACH · bacs à sable BAC · trajets TRJ ·
//             interventions INT · abonnements ABO · livres LIV.
// Les numéros sont attribués par la base, jamais par l’interface, et ne changent jamais.
// Lot 23 : les projets portent leur n° de DOSSIER PRJ-AAAA-NNN (projets.numero_dossier), qui remplace PRJ-0012 partout;
//          les décisions DCS-AAAA-NNN (decisions.numero) et les rapports RAP-AAAA-T4 / RAP-AAAA-A (rapports.numero)
//          ont leur numéro en toutes lettres en base. Sans la migration 20261208, les projets gardent PRJ-0012.
// Lot 25 : les exceptions d’horaire HOR-AAAA-NNN (horaires_exceptions.numero), en toutes lettres en base.
// Ce fichier n’importe rien : la page du tag (equipement.html) et le service des rappels peuvent en reprendre la logique.

export const PREFIXES_ACTIONS = { 'Tâche': 'TCH', 'Événement': 'EVT', 'Jalon': 'JAL', 'Rappel': 'RAP' };
export const PREFIXES = { projets: 'PRJ', notes: 'NOT', achats: 'ACH', bacs_sable: 'BAC', trajets: 'TRJ', interventions: 'INT', abonnements: 'ABO', livres: 'LIV',
  // Lots 30-34 (migration 20261212) : livrables LVB (LIV est pris par les livres), risques RSQ, bloquants BLQ,
  // demandes de changement DMC (DEC est pris par les décorations, DCS par les décisions), leçons apprises LEC.
  livrables: 'LVB', risques: 'RSQ', bloquants: 'BLQ', demandes_changement: 'DMC', lecons: 'LEC' };
// Tous les préfixes connus, pour reconnaître un numéro tapé dans la recherche.
export const TOUS_PREFIXES = [...Object.values(PREFIXES_ACTIONS), ...Object.values(PREFIXES), 'DCS', 'RAP', 'HOR'];
// Tables dont le numéro est stocké en toutes lettres (et non calculé depuis ref).
const NUMERO_STOCKE = { projets: 'numero_dossier', decisions: 'numero', rapports: 'numero', horaires_exceptions: 'numero' };

const prefixe = (table, o) => table === 'actions' ? PREFIXES_ACTIONS[o?.type] : PREFIXES[table];

// « TCH-0386 », ou '' (pas de numéro : migration pas faite, routine, fiche pas encore enregistrée).
export function numero(table, o) {
  if (o && NUMERO_STOCKE[table] && o[NUMERO_STOCKE[table]]) return o[NUMERO_STOCKE[table]];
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

// Numéro tapé dans la recherche : « 386 », « #386 », « tch386 », « TCH-0386 », « prj 12 », « PRJ-2026-012 »,
// « dcs 2026 4 », « RAP-2026-T4 ». Renvoie { prefixe (ou null), annee (ou null), n, brut } ou null si ce n’est pas un numéro.
const normal = t => (t || '').toString().toUpperCase().replace(/[\s#]+/g, '').replace(/[‐-―−]/g, '-');
export function lireNumero(q) {
  const brut = normal(q);
  const r = /^(RAP)-?(\d{4})-?(T[1-4]|A)$/.exec(brut);
  if (r) return { prefixe: 'RAP', annee: +r[2], n: null, brut: `RAP-${r[2]}-${r[3]}` };
  const m = /^\s*#?\s*([a-z]{3})?[\s\-#]*(?:(\d{4})[\s\-]+)?0*(\d{1,6})\s*$/i.exec(q || '');
  if (!m) return null;
  const p = m[1] ? m[1].toUpperCase() : null;
  if (p && !TOUS_PREFIXES.includes(p)) return null;
  return { prefixe: p, annee: m[2] ? +m[2] : null, n: +m[3], brut };
}
// La fiche porte-t-elle ce numéro? (même série; préfixe vérifié s’il a été tapé)
export function correspondNumero(table, o, lu) {
  if (!lu || !o) return false;
  const stocke = NUMERO_STOCKE[table] && o[NUMERO_STOCKE[table]];
  if (stocke) {
    if (normal(stocke) === lu.brut) return true;
    const m = /^([A-Z]{3})-(\d{4})-(\d+)$/.exec(stocke); // PRJ-2026-012, DCS-2026-004
    return !!m && lu.n != null && (!lu.prefixe || lu.prefixe === m[1]) && (!lu.annee || lu.annee === +m[2]) && lu.n === +m[3];
  }
  if (o.ref == null || +o.ref !== lu.n || lu.annee) return false;
  const p = prefixe(table, o);
  return !!p && (!lu.prefixe || lu.prefixe === p);
}
