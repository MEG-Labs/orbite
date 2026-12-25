#!/usr/bin/env node
// ORBITE · Lot 47 : transforme une sauvegarde (orbite-AAAA-MM-JJ.json) en script SQL de restauration.
//   node outils/restaurer.mjs orbite-2026-12-27.json                 → base NEUVE : schéma + données
//   node outils/restaurer.mjs orbite-2026-12-27.json --table notes   → une table : remet seulement les lignes disparues
// Le script produit est à lire avant de l'exécuter. Voir docs/RESTAURATION.md. Ne jamais mettre ces fichiers dans le dépôt.
import { readFileSync, writeFileSync } from 'node:fs';

const [fichier, ...args] = process.argv.slice(2);
if (!fichier) { console.error('Usage : node outils/restaurer.mjs orbite-AAAA-MM-JJ.json [--table nom]'); process.exit(1); }
const s = JSON.parse(readFileSync(fichier, 'utf8'));
if (s.format !== 2 || !s.schema_sql) { console.error('Sauvegarde d’avant le lot 47 : elle ne contient ni le schéma ni toutes les tables.'); process.exit(1); }
const i = args.indexOf('--table'), seule = i >= 0 ? args[i + 1] : null;
const id = n => '"' + String(n).replace(/"/g, '""') + '"';
const LOT = 500;
function citer(txt) { let m = 'orb'; while (txt.includes(`$${m}$`)) m += 'x'; return `$${m}$${txt}$${m}$`; }
function inserer(t, lignes, conflit = '') {
  const cols = t.colonnes.map(id).join(', '), out = [];
  for (let d = 0; d < lignes.length; d += LOT)
    out.push(`insert into public.${id(t.nom)} (${cols}) overriding system value\n  select ${cols} from jsonb_populate_recordset(null::public.${id(t.nom)}, ${citer(JSON.stringify(lignes.slice(d, d + LOT)))}::jsonb)${conflit};`);
  return out.join('\n');
}
const L = [`-- ORBITE · restauration produite depuis ${s.genere_le}${seule ? ` · table ${seule} seulement` : ''}`, 'begin;'];
if (seule) {
  const t = s.inventaire.find(x => x.nom === seule);
  if (!t) { console.error(`Table absente de la sauvegarde : ${seule}`); process.exit(1); }
  L.push('set local session_replication_role = replica; -- les déclencheurs ne rejouent pas leurs effets', inserer(t, s.tables[t.nom] || [], ' on conflict do nothing'));
} else {
  L.push(s.schema_sql, 'set local session_replication_role = replica;');
  for (const t of s.inventaire) { const l = s.tables[t.nom] || []; if (l.length) L.push(`-- ${t.nom} : ${l.length}`, inserer(t, l)); }
  for (const q of s.sequences) L.push(`select setval('${q.nom}', ${q.valeur}, true);`);
}
L.push('commit;', '');
const sortie = fichier.replace(/\.json$/, '') + (seule ? `-${seule}` : '') + '-restauration.sql';
writeFileSync(sortie, L.join('\n'));
console.log(`${sortie} : ${seule ? 1 : s.inventaire.length} table(s), ${Object.entries(s.tables).reduce((n, [k, v]) => n + (!seule || k === seule ? v.length : 0), 0)} lignes.`);
