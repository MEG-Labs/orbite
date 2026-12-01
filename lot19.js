// ORBITE · Lot 19 : Décorations attribuables (migration supabase/migrations/20261203_decorations.sql).
// Les décorations récompensent les PERSONNES : elles vivent avec Parties prenantes et les fiches personnes, pas dans le
// registre des objets.
//
//   Catalogue      FIXE, comme l’échelle des grades (NIVEAUX de lot15.js) : constante DECORATIONS ci-dessous, en un seul
//                  endroit. 8 distinctions, 3 séries. Ne se crée pas et ne se modifie pas dans l’interface.
//   Pièces         chaque décoration en deux formats SVG : medailleSVG() (port formel) et barretteSVG() (port quotidien),
//                  mêmes bandes de ruban dans le même ordre. Métal et losanges viennent UNIQUEMENT de etatDecoration(),
//                  calculé depuis le registre (jamais saisi).
//   Registre       table decorations_attributions : une ligne par attribution, numéro DEC-0X-AAAA-NNN composé par la base,
//                  figé, jamais réutilisé. Pas de suppression : on ANNULE (motif obligatoire). Les annulées restent visibles,
//                  grisées, et sont exclues de tous les contrôles et calculs.
//   Règles         vérifiées deux fois : ici avant l’envoi (verifierAttribution, message clair, validation désactivée) et
//                  par la base (déclencheur prive.decoration_valider + index uniques partiels).
//   Plastron       sur la fiche personne : barrettes par ordre de préséance, rangées de 3, place d’honneur au centre.
// Où ça s’affiche : Parties prenantes › Décorations (catalogue + registre), section « Décorations » de la fiche d’une
// personne, export .txt et impression de la fiche.
import { aujourdhuiISO, dateLongue, telechargerTxt, imprimerHtml } from './lot15.js';

/* =====================================================================
   1. CATALOGUE (fixe, non modifiable dans l’interface)
   ⚠ Les paramètres numériques (seuilsAns, moisMinimum, maxAttributions, delaiRenouvellementAns, maxParAnnee) existent
     AUSSI dans le déclencheur prive.decoration_valider (migration 20261203_decorations.sql) : modifier les deux ensemble.
   ===================================================================== */
export const METAUX = {
  bronze: { fill: '#b07a45', bord: '#7d5227', nom: 'bronze' },
  argent: { fill: '#c9ced6', bord: '#8d939e', nom: 'argent' },
  or:     { fill: '#d3ab2e', bord: '#96741a', nom: 'or' },
};
export const ECHELONS = ['bronze', 'argent', 'or'];
const RANG_ECHELON = { bronze: 1, argent: 2, or: 3 };
const CHARBON = '#26241f';

export const SERIES = [
  { k: 'duree', l: 'A · Durée' },
  { k: 'merite', l: 'B · Mérite' },
  { k: 'confiance', l: 'C · Confiance' },
];
export const SPHERES_DECO = { personnel: 'Personnel', professionnel: 'Professionnel' };

export const REGLES = [
  { t: '1 — Un fait, pas une impression', d: 'Chaque attribution cite un fait précis et daté. « Elle le mérite bien » n’est pas un motif recevable.' },
  { t: '2 — Le critère avant la personne', d: 'On vérifie d’abord que le seuil écrit est atteint. Si le seuil n’y est pas, la décoration attend — elle ne s’ajuste pas.' },
  { t: '3 — Tout est consigné', d: 'Numéro d’attribution, titulaire (son N° P-), date, fait justificatif, sphère et échelon. Pas d’inscription, pas de décoration.' },
  { t: '4 — Cumul encadré', d: 'Quatre décorations se renouvellent par losanges ajoutés au ruban — Fiabilité, Service rendu, Engagement, Entraide — chacune avec son plafond écrit. Les autres sont uniques ou à échelons ; les acquis ne se perdent jamais.' },
  { t: '5 — Deux sphères, un seul jeu', d: 'Personnel et professionnel relèvent des mêmes critères. La sphère de chaque attribution est notée au registre.' },
];

export const REGLES_PORT = [
  'Un seul format par jour : sur la fiche, le plastron est en barrettes ; les médailles vivent dans le catalogue et dans le détail d’une attribution.',
  'Rangées de trois : la rangée du haut porte les distinctions les plus élevées ; la dernière rangée peut être incomplète, centrée.',
  'Place d’honneur au centre : une rangée complète [A, B, C] lue en préséance se porte B — A — C ; une rangée de deux se porte A — B.',
  'Échelons et cumul sur le ruban : métal et losanges calculés depuis le registre.',
  'Une barrette par décoration obtenue, au plus haut échelon et avec ses losanges — jamais une barrette par attribution. Les attributions annulées ne comptent pas.',
];

// Bandes de ruban : [couleur, largeur en %], de gauche à droite, total 100. Mêmes bandes pour la médaille et la barrette.
export const DECORATIONS = [
  { id: 'presence', num: 'DEC-01', nom: 'Médaille de la Présence', serie: 'duree', serieLabel: 'Série A · Durée',
    objet: 'La durée, tout simplement : être là, encore, après des années.',
    critere: 'Présence continue et active dans le cercle — personnel ou professionnel — sans interruption de plus de 12 mois.',
    seuil: '3 ans (bronze), 7 ans (argent), 15 ans (or), comptés depuis la date d’entrée dans le cercle, consignée à l’attribution. L’échelon se décerne le jour où le seuil est atteint.',
    cumul: 'Un seul port, au plus haut échelon atteint. Le médaillon et le losange du ruban prennent le métal de l’échelon. Une montée d’échelon est une nouvelle ligne au registre ; le plastron n’affiche que l’échelon le plus haut.',
    motif: 'anneau', motifNom: 'Anneau', metal: 'bronze', preseance: 8,
    ruban: [['#8d939e', 14], ['#26354d', 24], ['#e8e6df', 24], ['#26354d', 24], ['#8d939e', 14]],
    rubanTexte: 'Bleu nuit et argent, bandes régulières comme les années qui se succèdent.',
    seuilsAns: { bronze: 3, argent: 7, or: 15 },
    champPeriode: 'Date d’entrée dans le cercle', rappel: 'Présence continue, sans interruption de plus de 12 mois.' },
  { id: 'fiabilite', num: 'DEC-02', nom: 'Médaille de la Fiabilité', serie: 'duree', serieLabel: 'Série A · Durée',
    objet: 'Douze mois d’engagements tenus — la constance, pas l’exploit.',
    critere: 'Sur 12 mois consécutifs, chaque engagement pris envers le Centre a été tenu, ou renégocié avant son échéance. Zéro promesse tombée sans nouvelles.',
    seuil: 'Vérifié par le Centre sur le registre des engagements et promesses. Un seul manquement sans avis remet le compteur à zéro — sans autre conséquence.',
    cumul: 'Renouvelable par périodes de 12 mois : un losange argent par période supplémentaire, jusqu’à trois ; à la 5e période, les trois losanges argent sont remplacés par un losange or. Plafond atteint ensuite.',
    motif: 'losange', motifNom: 'Losange plein', metal: 'argent', preseance: 7,
    ruban: [['#26241f', 22], ['#e8e6df', 14], ['#7a2230', 28], ['#e8e6df', 14], ['#26241f', 22]],
    rubanTexte: 'Bordeaux central encadré de charbon — la promesse au centre, tenue des deux côtés.',
    moisMinimum: 12, maxAttributions: 5, unite: ['période', 'f'],
    champPeriode: 'Début de la période de 12 mois', rappel: 'Vérifié au registre des engagements : aucun engagement tombé sans nouvelles sur la période.' },
  { id: 'service', num: 'DEC-03', nom: 'Médaille du Service rendu', serie: 'merite', serieLabel: 'Série B · Mérite',
    objet: 'Un fait précis, au-delà du rôle attendu, le jour où ça comptait.',
    critere: 'Un service identifiable et daté, qui dépassait ce que le rôle de la personne exigeait : dépannage, remplacement, coup de main décisif non sollicité.',
    seuil: 'Le fait est décrit en une phrase au registre, avec sa date. Pas de fait identifiable, pas d’attribution — même rétroactivement.',
    cumul: 'Un losange par fait supplémentaire ; échelon argent au 4e fait, or au 8e fait. À chaque montée d’échelon, les losanges sont remplacés par un seul losange du nouveau métal, puis un losange s’ajoute par fait, jusqu’à trois. Plafond : 11 faits.',
    motif: 'oblique', motifNom: 'Barre oblique', metal: 'bronze', preseance: 6,
    ruban: [['#2e4a38', 30], ['#e8e6df', 12], ['#c9862b', 16], ['#e8e6df', 12], ['#2e4a38', 30]],
    rubanTexte: 'Vert profond et ocre — le terrain, le geste concret.',
    maxAttributions: 11, unite: ['fait', 'm'] },
  { id: 'engagement', num: 'DEC-04', nom: 'Médaille de l’Engagement', serie: 'merite', serieLabel: 'Série B · Mérite',
    objet: 'Un dossier porté de bout en bout — jusqu’à la clôture, pas jusqu’à l’effort.',
    critere: 'Avoir porté un projet, un dossier ou une responsabilité définie jusqu’à sa clôture constatée : livrable remis, dossier fermé, relève assurée.',
    seuil: 'La clôture fait foi (date de fermeture du dossier). Un dossier abandonné en route, même après de longs efforts, n’ouvre pas le droit.',
    cumul: 'Unique par dossier, attribuable pour des dossiers distincts : un losange or par dossier clos supplémentaire, jusqu’à trois (4 dossiers au total).',
    motif: 'double', motifNom: 'Losange double', metal: 'or', preseance: 3,
    ruban: [['#7a2230', 26], ['#e8e6df', 10], ['#c9a227', 28], ['#e8e6df', 10], ['#7a2230', 26]],
    rubanTexte: 'Bordeaux et or — le poids d’un dossier mené à terme.',
    maxAttributions: 4, unite: ['dossier', 'm'], champObjet: 'Dossier', exempleObjet: 'Ex. Déménagement du bureau' },
  { id: 'transmission', num: 'DEC-05', nom: 'Médaille de la Transmission', serie: 'merite', serieLabel: 'Série B · Mérite',
    objet: 'Un savoir qui ne dépend plus d’une seule personne.',
    critere: 'Avoir transmis un savoir de façon durable : procédure rédigée, formation donnée, relève formée — avec une trace qu’un tiers peut réutiliser sans l’auteur.',
    seuil: 'La trace existe et a servi au moins une fois à quelqu’un d’autre. Expliquer de vive voix, sans trace, ne suffit pas.',
    cumul: 'Unique. Renouvellement possible après 5 ans pour une transmission d’un autre domaine ; la barrette reste unique au plastron, sans losange.',
    motif: 'transmission', motifNom: 'Losange évidé à point', metal: 'argent', preseance: 5,
    ruban: [['#26354d', 28], ['#c9a227', 8], ['#e8e6df', 28], ['#c9a227', 8], ['#26354d', 28]],
    rubanTexte: 'Bleu nuit fileté d’or — le savoir qui passe d’une main à l’autre.',
    delaiRenouvellementAns: 5, unite: ['transmission', 'f'], champObjet: 'Domaine', exempleObjet: 'Ex. Comptabilité du ménage' },
  { id: 'entraide', num: 'DEC-06', nom: 'Médaille de l’Entraide', serie: 'merite', serieLabel: 'Série B · Mérite',
    objet: 'L’intervention qui a changé l’issue d’une mauvaise journée — ou d’une crise.',
    critere: 'Intervention décisive lors d’une situation difficile : urgence, imprévu majeur, crise — là où l’absence d’aide aurait eu un coût réel et identifiable.',
    seuil: 'La situation et le coût évité sont décrits au registre. L’aide ordinaire du quotidien relève du Service rendu (DEC-03), pas de l’Entraide.',
    cumul: 'Unique par événement, attribuable pour des événements distincts : un losange or par événement supplémentaire, jusqu’à trois (4 événements au total).',
    motif: 'entraide', motifNom: 'Deux pointes affrontées', metal: 'or', preseance: 4,
    ruban: [['#c9862b', 24], ['#e8e6df', 16], ['#7a2230', 20], ['#e8e6df', 16], ['#c9862b', 24]],
    rubanTexte: 'Ocre et bordeaux — l’urgence, puis le retour au calme.',
    maxAttributions: 4, unite: ['événement', 'm'], champObjet: 'Événement', exempleObjet: 'Ex. Dégât d’eau de février' },
  { id: 'confiance', num: 'DEC-07', nom: 'Médaille de la Confiance', serie: 'confiance', serieLabel: 'Série C · Confiance',
    objet: 'Une responsabilité sensible, confiée et honorée dans la durée.',
    critere: 'Avoir reçu et honoré une responsabilité sensible — accès, argent, enfants, information confidentielle — sur une période probante, sans aucun manquement.',
    seuil: 'Période minimale de 12 mois dans la responsabilité. Attribution consignée au registre, sans que le contenu sensible y soit jamais décrit : le fait justificatif nomme la nature de la responsabilité et la période, jamais son contenu.',
    cumul: 'Échelon unique. Ne se cumule pas, ne se compare pas : elle atteste un lien, pas un classement.',
    motif: 'confiance', motifNom: 'Anneau à losange', metal: 'argent', preseance: 2,
    ruban: [['#26241f', 24], ['#8d939e', 12], ['#274d4f', 28], ['#8d939e', 12], ['#26241f', 24]],
    rubanTexte: 'Bleu pétrole profond entre charbon et argent — ce qui se confie ne se montre pas.',
    moisMinimum: 12, maxAttributions: 1,
    champPeriode: 'Début de la responsabilité', rappel: 'Nommer la nature de la responsabilité et la période — jamais son contenu.' },
  { id: 'centre', num: 'DEC-08', nom: 'Distinction du Centre', serie: 'confiance', serieLabel: 'Série C · Confiance',
    objet: 'La contribution après laquelle le cercle ne fonctionne plus comme avant.',
    critere: 'Contribution exceptionnelle qui change durablement le fonctionnement du cercle : pas un effort remarquable, un avant et un après.',
    seuil: 'Au plus une attribution par année civile, et elle peut ne pas être décernée. Décision motivée par écrit au registre, sans exception.',
    cumul: 'Échelon unique, non cumulable. La plus haute distinction du jeu : elle ouvre l’ordre de préséance.',
    motif: 'centre', motifNom: 'Disque à losange évidé (niveau 20)', metal: 'or', preseance: 1,
    ruban: [['#26241f', 18], ['#c9a227', 64], ['#26241f', 18]],
    rubanTexte: 'Or plein entre deux bandes charbon — les couleurs du niveau 20, reprises telles quelles.',
    maxAttributions: 1, maxParAnnee: 1,
    rappel: 'Décision motivée : le fait justificatif décrit l’avant et l’après.' },
];
export const deco = num => DECORATIONS.find(d => d.num === num || d.id === num) || null;
export const PRESEANCE = DECORATIONS.slice().sort((a, b) => a.preseance - b.preseance).map(d => d.num);

/* =====================================================================
   2. CALCULS (sans DOM) : dates, rang, état d’une pièce, plastron, règles
   ===================================================================== */
// Mois ajoutés à une date AAAA-MM-JJ, jour ramené à la fin du mois si besoin (comme date + interval de Postgres) :
// 2024-02-29 + 36 mois → 2027-02-28.
export function ajouterMois(iso, mois) {
  const [y, m, d] = iso.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1 + mois, 1));
  const fin = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(d, fin));
  return base.toISOString().slice(0, 10);
}
const ajouterAns = (iso, ans) => ajouterMois(iso, ans * 12);
// Comparaison des dossiers, domaines et événements : comme lower(btrim(…)) de la base (casse et espaces de bout).
export const cleObjet = t => (t ?? '').toString().trim().toLowerCase();

// Attributions non annulées d’une personne pour une décoration, dans l’ordre du rang : date d’attribution puis création.
export function actives(attributions, personneId, num) {
  return (attributions || []).filter(a => !a.annulee && a.personne_id === personneId && (!num || a.decoration_num === num))
    .sort((a, b) => String(a.date_attribution).localeCompare(String(b.date_attribution)) || String(a.cree_le || '').localeCompare(String(b.cree_le || '')));
}
// Rang d’une attribution (1, 2…) parmi les non annulées de la même personne et de la même décoration; null si annulée.
export function rangDe(a, attributions) {
  if (!a || a.annulee) return null;
  const i = actives(attributions, a.personne_id, a.decoration_num).findIndex(x => x.id === a.id);
  return i < 0 ? null : i + 1;
}

const repete = (metal, k) => Array.from({ length: Math.max(0, k) }, () => metal);
// État de la pièce après n attributions (tableaux de la section 4 de la spécification). echelonMax : DEC-01 seulement.
export function etatPourRang(num, n, echelonMax) {
  const d = deco(num); if (!d || n < 1) return null;
  if (d.maxAttributions) n = Math.min(n, d.maxAttributions);
  switch (num) {
    case 'DEC-01': { const m = echelonMax || 'bronze'; return { metal: m, losanges: [m], n }; }
    case 'DEC-02': return { metal: 'argent', losanges: n >= 5 ? ['or'] : repete('argent', n - 1), n };
    case 'DEC-03':
      if (n >= 8) return { metal: 'or', losanges: repete('or', Math.min(n - 7, 3)), n };
      if (n >= 4) return { metal: 'argent', losanges: repete('argent', Math.min(n - 3, 3)), n };
      return { metal: 'bronze', losanges: repete('bronze', n - 1), n };
    case 'DEC-04': case 'DEC-06': return { metal: 'or', losanges: repete('or', Math.min(n - 1, 3)), n };
    default: return { metal: d.metal, losanges: [], n };   // DEC-05, DEC-07, DEC-08 : barrette unique, sans losange
  }
}
// État d’une décoration pour une personne, depuis SES attributions (les annulées sont ignorées). null = non obtenue.
// Seule source du métal et des losanges affichés.
export function etatDecoration(num, attributions) {
  const l = (attributions || []).filter(a => !a.annulee && a.decoration_num === num);
  if (!l.length) return null;
  const echelonMax = num === 'DEC-01' ? l.map(a => a.echelon).filter(Boolean).sort((a, b) => RANG_ECHELON[b] - RANG_ECHELON[a])[0] : null;
  return etatPourRang(num, l.length, echelonMax);
}

// Plastron : décorations obtenues → rangées affichées (préséance, rangées de 3, place d’honneur au centre).
export function dispositionPlastron(nums) {
  const tries = [...new Set(nums)].filter(deco).sort((a, b) => deco(a).preseance - deco(b).preseance);
  const rangees = [];
  for (let i = 0; i < tries.length; i += 3) {
    const r = tries.slice(i, i + 3);
    rangees.push(r.length === 3 ? [r[1], r[0], r[2]] : r);
  }
  return rangees;
}

const ordinal = (n, genre) => n === 1 ? (genre === 'f' ? '1re' : '1er') : n + 'e';
const pluriel = (k, mot) => `${k} ${mot}${k > 1 ? 's' : ''}`;
// Losanges en mots : « 2 losanges argent », « 1 losange or », « sans losange ».
export function losangesEnMots(losanges) {
  if (!losanges?.length) return 'sans losange';
  const m = losanges[0];
  return `${pluriel(losanges.length, 'losange')} ${m}`;
}
// Échelon ou rang d’une attribution, en mots (registre, liste de la fiche) : « échelon argent », « 2e dossier », « unique ».
export function libRang(a, rang) {
  const d = deco(a.decoration_num);
  if (a.decoration_num === 'DEC-01') return `échelon ${a.echelon || '?'}`;
  if (!rang) return '—';
  if (d.unite) return `${ordinal(rang, d.unite[1])} ${d.unite[0]}`;
  return 'attribution unique';
}
// Ce que l’attribution changera à la pièce (formulaire) : « 4e fait — passage à l’échelon argent ».
export function libRangPrevu(num, avant, apres) {
  const d = deco(num);
  if (!apres) return '';
  const desc = e => num === 'DEC-01' || ['DEC-05', 'DEC-07', 'DEC-08'].includes(num) ? '' : losangesEnMots(e.losanges);
  if (num === 'DEC-01') return avant ? `Montée d’échelon : ${avant.metal} → ${apres.metal}` : `Échelon ${apres.metal} — 1re attribution`;
  if (!d.unite) return 'Attribution unique';
  let t = `${ordinal(apres.n, d.unite[1])} ${d.unite[0]}`;
  if (num === 'DEC-05') return t + (apres.n > 1 ? ' — la barrette reste unique, sans losange' : ' — barrette sans losange');
  if (avant && avant.metal !== apres.metal) t += ` — passage à l’échelon ${apres.metal} (${desc(apres)})`;
  else if (num === 'DEC-02' && apres.n === 5) t += ' — losange or (remplace les 3 argent)';
  else if (avant && avant.losanges.length === apres.losanges.length && avant.losanges[0] === apres.losanges[0]) t += ` — ${desc(apres)} (maximum affiché atteint)`;
  else t += ` — ${apres.n === 1 ? 'la pièce, sans losange' : desc(apres)}`;
  return t;
}

// Échelons DEC-01 atteints à une date, strictement supérieurs à l’échelon actuel.
export function echelonsPossibles(periodeDebut, dateAttribution, actuel) {
  return ECHELONS.filter(e => (!actuel || RANG_ECHELON[e] > RANG_ECHELON[actuel])
    && periodeDebut && dateAttribution && dateAttribution >= ajouterAns(periodeDebut, deco('DEC-01').seuilsAns[e]));
}

// Contrôles d’une nouvelle attribution, dans l’ordre de la spécification (sections 4 et 6).
// n = { personne_id, decoration_num, date_attribution, sphere, fait_justificatif, periode_debut, objet_reference, echelon }
// toutes = toutes les attributions connues (annulées comprises : elles sont ignorées ici). personne = sa fiche.
// Retour : null si tout va bien, sinon { type: 'regle' | 'champ', msg }. Une « règle » bloque l’envoi (plafond, unicité,
// seuil); un « champ » manquant est signalé à l’envoi. Mêmes refus et mêmes phrases que le déclencheur de la base.
export function verifierAttribution(n, toutes, personne) {
  const champ = msg => ({ type: 'champ', msg }), regle = msg => ({ type: 'regle', msg });
  if (!personne) return champ('Choisis le titulaire : une personne du répertoire.');
  if (personne.nature && personne.nature !== 'Personne') return regle('Seule une personne (pas une équipe ni une compagnie) peut recevoir une décoration.');
  if (!personne.numero_enregistrement) return regle('Cette personne n’a pas encore de fiche (N° P-) : attribue-lui d’abord un grade, puis la décoration.');
  const d = deco(n.decoration_num); if (!d) return champ('Choisis la décoration.');
  if (!n.date_attribution) return champ('La date d’attribution est obligatoire.');
  const mes = actives(toutes, personne.id, d.num), k = mes.length, dt = n.date_attribution;
  const pd = n.periode_debut || null, obj = (n.objet_reference || '').trim();

  let r = null;
  switch (d.num) {
    case 'DEC-01': {
      const actuel = etatDecoration('DEC-01', mes)?.metal || null;
      if (actuel === 'or') { r = regle('Progression : la Médaille de la Présence de cette personne est déjà à l’échelon or; seul un échelon supérieur peut être décerné.'); break; }
      if (!pd) break;
      if (n.echelon) {
        const seuil = ajouterAns(pd, d.seuilsAns[n.echelon]);
        if (actuel && RANG_ECHELON[n.echelon] <= RANG_ECHELON[actuel]) r = regle(`Progression : la Médaille de la Présence de cette personne est déjà à l’échelon ${actuel}; seul un échelon supérieur peut être décerné.`);
        else if (dt < seuil) r = regle(`Seuil non atteint : l’échelon ${n.echelon} de la Médaille de la Présence demande ${d.seuilsAns[n.echelon]} ans dans le cercle (à partir du ${seuil}).`);
      } else if (!echelonsPossibles(pd, dt, actuel).length) {
        const prochain = ECHELONS.find(e => !actuel || RANG_ECHELON[e] > RANG_ECHELON[actuel]);
        r = regle(`Seuil non atteint : l’échelon ${prochain} de la Médaille de la Présence demande ${d.seuilsAns[prochain]} ans dans le cercle (à partir du ${ajouterAns(pd, d.seuilsAns[prochain])}).`);
      }
      break;
    }
    case 'DEC-02':
      if (k >= d.maxAttributions) { r = regle(`Plafond atteint : la Médaille de la Fiabilité compte déjà ${d.maxAttributions} périodes pour cette personne (losange or).`); break; }
      if (!pd) break;
      if (dt < ajouterMois(pd, d.moisMinimum)) { r = regle(`Seuil non atteint : la période de 12 mois commencée le ${pd} se termine le ${ajouterMois(pd, d.moisMinimum)}.`); break; }
      for (const e of mes) {
        const finE = ajouterMois(e.periode_debut, d.moisMinimum);
        if (pd < finE && e.periode_debut < ajouterMois(pd, d.moisMinimum)) { r = regle(`Chevauchement : cette période chevauche celle commencée le ${e.periode_debut} (elle se termine le ${finE}).`); break; }
      }
      break;
    case 'DEC-03':
      if (k >= d.maxAttributions) r = regle(`Plafond atteint : la Médaille du Service rendu compte déjà ${d.maxAttributions} faits pour cette personne.`);
      break;
    case 'DEC-04': case 'DEC-06':
      if (obj && mes.some(e => cleObjet(e.objet_reference) === cleObjet(obj)))
        r = regle(d.num === 'DEC-04' ? 'Ce dossier a déjà valu la Médaille de l’Engagement à cette personne.' : 'Cet événement a déjà valu la Médaille de l’Entraide à cette personne.');
      else if (k >= d.maxAttributions)
        r = regle(d.num === 'DEC-04' ? `Plafond atteint : la Médaille de l’Engagement compte déjà ${d.maxAttributions} dossiers pour cette personne.` : `Plafond atteint : la Médaille de l’Entraide compte déjà ${d.maxAttributions} événements pour cette personne.`);
      break;
    case 'DEC-05':
      for (const e of mes) {
        if (obj && cleObjet(e.objet_reference) === cleObjet(obj)) { r = regle(`Domaine déjà décoré : la Médaille de la Transmission a déjà été décernée à cette personne pour « ${e.objet_reference} ».`); break; }
        const des = ajouterAns(e.date_attribution, d.delaiRenouvellementAns);
        if (dt < des) { r = regle(`Délai non atteint : une nouvelle Médaille de la Transmission demande ${d.delaiRenouvellementAns} ans après celle du ${e.date_attribution} (possible à partir du ${des}).`); break; }
      }
      break;
    case 'DEC-07':
      if (k >= 1) { r = regle('Unicité : cette personne a déjà la Médaille de la Confiance (une seule par personne).'); break; }
      if (pd && dt < ajouterMois(pd, d.moisMinimum)) r = regle(`Seuil non atteint : la Médaille de la Confiance demande 12 mois dans la responsabilité (à partir du ${ajouterMois(pd, d.moisMinimum)}).`);
      break;
    case 'DEC-08': {
      if (k >= 1) { r = regle('Unicité : cette personne a déjà reçu la Distinction du Centre (une seule par personne).'); break; }
      const an = dt.slice(0, 4);
      if ((toutes || []).some(a => !a.annulee && a.decoration_num === 'DEC-08' && String(a.date_attribution).slice(0, 4) === an))
        r = regle(`Unicité : la Distinction du Centre a déjà été décernée en ${an} (au plus une par année civile).`);
      break;
    }
  }
  if (r) return r;

  // Champs obligatoires (signalés à l’envoi).
  if (!n.sphere || !SPHERES_DECO[n.sphere]) return champ('Choisis la sphère du fait : personnel ou professionnel.');
  if (d.champPeriode && !pd) return champ(`${d.champPeriode} : champ obligatoire pour la ${d.nom}.`);
  if (d.num === 'DEC-01' && !n.echelon) return champ('L’échelon (bronze, argent ou or) est obligatoire pour la Médaille de la Présence.');
  if (d.champObjet && !obj) return champ(`${d.champObjet} : champ obligatoire pour la ${d.nom}.`);
  if (!(n.fait_justificatif || '').trim()) return champ('Le fait justificatif est obligatoire : un fait précis et daté.');
  return null;
}

/* =====================================================================
   3. DESSIN DES PIÈCES (SVG) — sur le patron de plaquetteSVG(grade)
   Couleurs de pièces : elles ne passent pas par les variables du thème et ne changent pas avec lui.
   ===================================================================== */
let idSvg = 0;
const nouvelId = () => 'dec' + (++idSvg).toString(36);
const escA = t => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Motif au centre du médaillon, repère (0, 0), rayon 15. Jamais de chevron.
function motifSVG(motif, m) {
  switch (motif) {
    case 'anneau': return `<circle r="13" fill="none" stroke="${m}" stroke-width="4"/><circle r="3.4" fill="${m}"/>`;
    case 'losange': return `<polygon points="0,-15 11,0 0,15 -11,0" fill="${m}"/>`;
    case 'oblique': return `<rect x="-15" y="-4.2" width="30" height="8.4" fill="${m}" transform="rotate(-45)"/>`;
    case 'double': return `<polygon points="0,-15 11,0 0,15 -11,0" fill="none" stroke="${m}" stroke-width="3"/><polygon points="0,-7.5 5.5,0 0,7.5 -5.5,0" fill="${m}"/>`;
    case 'transmission': return `<polygon points="0,-15 11,0 0,15 -11,0" fill="none" stroke="${m}" stroke-width="3"/><circle r="3.2" fill="${m}"/>`;
    case 'entraide': return `<polygon points="-13,-11 -3,0 -13,11" fill="${m}"/><polygon points="13,-11 3,0 13,11" fill="${m}" opacity=".55"/>`;
    case 'confiance': return `<circle r="14" fill="none" stroke="${m}" stroke-width="3.4"/><polygon points="0,-8 6,0 0,8 -6,0" fill="${m}"/>`;
    case 'centre': return `<circle r="15" fill="${m}"/><polygon points="0,-9 6.5,0 0,9 -6.5,0" fill="${CHARBON}"/>`;
  }
  return '';
}
// Losanges alignés et centrés en (cx, cy). Demi-largeur w, demi-hauteur h, pas entre centres, épaisseur du bord.
function losangesSVG(losanges, cx, cy, w, h, pas, trait) {
  const k = Math.min(losanges.length, 3); let s = '';
  for (let i = 0; i < k; i++) {
    const x = +(cx + (i - (k - 1) / 2) * pas).toFixed(2), met = METAUX[losanges[i]] || METAUX.or;
    s += `<polygon points="${x},${cy - h} ${x + w},${cy} ${x},${cy + h} ${x - w},${cy}" fill="${met.fill}" stroke="${met.bord}" stroke-width="${trait}" stroke-linejoin="miter"/>`;
  }
  return s;
}
// Bandes verticales du ruban entre x0 et x0 + largeur.
function bandesSVG(ruban, x0, y0, largeur, hauteur) {
  let x = x0, s = '';
  for (const [col, pct] of ruban) {
    const w = largeur * pct / 100;
    s += `<rect x="${x.toFixed(2)}" y="${y0}" width="${(w + 0.05).toFixed(2)}" height="${hauteur}" fill="${col}"/>`;
    x += w;
  }
  return s;
}
const etatDe = (d, etat) => ({ metal: etat?.metal || d.metal, losanges: etat?.losanges || [] });
function ariaPiece(format, d, e) {
  const parts = [];
  if (['DEC-01', 'DEC-03'].includes(d.num) || e.metal !== d.metal) parts.push(`échelon ${e.metal}`);
  if (d.num !== 'DEC-01' && e.losanges.length) parts.push(losangesEnMots(e.losanges));
  return `${format} — ${d.nom}${parts.length ? ', ' + parts.join(', ') : ''}`;
}

// Médaille : viewBox 120 × 170. Ruban (34,2)–(86,2) en pointe inversée jusqu’à y 96 (pointe en (60,88)), anneau, médaillon.
export function medailleSVG(d, etat, largeur = 84) {
  d = typeof d === 'string' ? deco(d) : d; if (!d) return '';
  const e = etatDe(d, etat), met = METAUX[e.metal], id = nouvelId();
  const forme = '34,2 86,2 86,96 60,88 34,96';
  // Losanges : même taille physique que sur la barrette (ruban de 32 mm sur 52 unités, barrette de 36 mm sur 144).
  return `<svg class="medaille" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 170" width="${largeur}" height="${Math.round(largeur * 170 / 120)}" role="img" aria-label="${escA(ariaPiece('Médaille', d, e))}">
    <defs><clipPath id="${id}"><polygon points="${forme}"/></clipPath></defs>
    <g clip-path="url(#${id})">${bandesSVG(d.ruban, 34, 2, 52, 96)}<polygon points="50,2 70,2 60,88" fill="rgba(0,0,0,.16)"/></g>
    <polygon points="${forme}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1"/>
    ${losangesSVG(e.losanges, 60, 30, 3, 4.6, 8.5, 0.6)}
    <circle cx="60" cy="99" r="5.5" fill="none" stroke="${met.bord}" stroke-width="3"/>
    <circle cx="60" cy="132" r="31" fill="${met.fill}" stroke="${met.bord}" stroke-width="1.6"/>
    <circle cx="60" cy="132" r="25.5" fill="${CHARBON}" stroke="${met.fill}" stroke-opacity=".65" stroke-width="1.2"/>
    <g transform="translate(60,132)">${motifSVG(d.motif, met.fill)}</g>
  </svg>`;
}

// Barrette : viewBox 144 × 40, coins arrondis (4), bandes du ruban, contour sombre et liseré clair; losanges centrés.
export function barretteSVG(d, etat, largeur = 108) {
  d = typeof d === 'string' ? deco(d) : d; if (!d) return '';
  const e = etatDe(d, etat), id = nouvelId();
  return `<svg class="barrette" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 40" width="${largeur}" height="${Math.round(largeur * 40 / 144)}" role="img" aria-label="${escA(ariaPiece('Barrette', d, e))}">
    <defs><clipPath id="${id}"><rect x="1" y="1" width="142" height="38" rx="4"/></clipPath></defs>
    <g clip-path="url(#${id})">${bandesSVG(d.ruban, 1, 1, 142, 38)}</g>
    <rect x="2.6" y="2.6" width="138.8" height="34.8" rx="2.8" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="1"/>
    <rect x="1" y="1" width="142" height="38" rx="4" fill="none" stroke="rgba(0,0,0,.4)" stroke-width="1.6"/>
    ${losangesSVG(e.losanges, 72, 20, 6.5, 10, 19, 1.4)}
  </svg>`;
}

// Plastron (HTML) : rangées de barrettes centrées. etats = { 'DEC-03': {metal, losanges}, … } (décorations obtenues).
export function plastronHTML(etats, largeur = 96) {
  const rangees = dispositionPlastron(Object.keys(etats));
  if (!rangees.length) return '';
  return `<div class="plastron" role="group" aria-label="Plastron de barrettes, par ordre de préséance">${rangees.map(r =>
    `<div class="plastron-rangee">${r.map(num => `<span class="plastron-piece" title="${escA(deco(num).num + ' · ' + deco(num).nom)}">${barretteSVG(num, etats[num], largeur)}</span>`).join('')}</div>`).join('')}</div>`;
}

/* =====================================================================
   4. INTERFACE
   ===================================================================== */
export function installerLot19(c) {
  const { sb, S, esc, toast, parId, dialogue, ouvrirPersonne } = c;
  const rendre = () => c.rendre();
  const actif = () => Array.isArray(S.decoAttributions);
  const MSG_MIGRATION = 'Les décorations demandent la migration <code>20261203_decorations.sql</code> (dossier supabase/migrations). Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.';
  const norm = t => (t ?? '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const toutes = () => S.decoAttributions || [];
  const personne = id => parId(S.personnes, id);
  const libPers = p => p ? `${p.numero_enregistrement ? p.numero_enregistrement + ' · ' : ''}${p.nom}` : 'Personne retirée';
  // Titulaires possibles : personnes du répertoire qui ont une fiche (N° P-).
  const titulaires = () => S.personnes.filter(p => (p.nature || 'Personne') === 'Personne' && p.numero_enregistrement)
    .sort((a, b) => String(a.numero_enregistrement).localeCompare(String(b.numero_enregistrement), 'fr', { numeric: true }));

  // Format des pièces affichées (catalogue, aperçu du formulaire) : retenu sur cet appareil.
  const FORMATS = [['deux', 'Les deux'], ['medailles', 'Médailles'], ['barrettes', 'Barrettes']];
  let format = 'deux';
  try { format = localStorage.getItem('orbite-deco-format') || 'deux'; } catch { }
  const choisirFormat = f => { format = f; try { localStorage.setItem('orbite-deco-format', f); } catch { } };
  const voitMedaille = () => format !== 'barrettes', voitBarrette = () => format !== 'medailles';

  async function recharger() {
    const r = await sb.from('decorations_attributions').select('*').order('date_attribution', { ascending: false });
    if (!r.error) S.decoAttributions = r.data;
    return !r.error;
  }
  // Refus de la base : message « DECORATION: … » affiché tel quel; doublons d’index traduits.
  function messageErreur(e) {
    const m = e?.message || '';
    const i = m.indexOf('DECORATION:'); if (i >= 0) return m.slice(i + 11).trim();
    if (e?.code === '23505' || /duplicate key/.test(m)) {
      if (/dec07_personne/.test(m)) return 'Unicité : cette personne a déjà la Médaille de la Confiance (une seule par personne).';
      if (/dec08_personne/.test(m)) return 'Unicité : cette personne a déjà reçu la Distinction du Centre (une seule par personne).';
      if (/dec08_annee/.test(m)) return 'Unicité : la Distinction du Centre a déjà été décernée cette année civile.';
      if (/dec01_echelon/.test(m)) return 'Progression : cet échelon de la Médaille de la Présence est déjà décerné à cette personne.';
      if (/objet_unique/.test(m)) return 'Ce dossier ou cet événement a déjà été décoré pour cette personne.';
    }
    return 'Échec : ' + m;
  }

  /* ---------- État d’une personne ---------- */
  const attributionsDe = pid => toutes().filter(a => a.personne_id === pid);
  function etatsDe(pid) {
    const l = attributionsDe(pid), r = {};
    DECORATIONS.forEach(d => { const e = etatDecoration(d.num, l); if (e) r[d.num] = e; });
    return r;
  }
  const libSphere = s => SPHERES_DECO[s] || s || '';
  const libObjet = a => a.objet_reference ? `${deco(a.decoration_num)?.champObjet || 'Objet'} : ${a.objet_reference}` : '';
  const trierRecent = l => l.slice().sort((a, b) => String(b.date_attribution).localeCompare(String(a.date_attribution)) || String(b.cree_le || '').localeCompare(String(a.cree_le || '')));
  // État de la pièce telle qu’elle était avec CETTE attribution (détail, registre).
  function etatALaLigne(a) {
    const r = rangDe(a, toutes()); if (!r) return null;
    const avant = actives(toutes(), a.personne_id, a.decoration_num).slice(0, r);
    return etatDecoration(a.decoration_num, avant);
  }

  /* =====================================================================
     VUE « DÉCORATIONS » (sous-onglet de Parties prenantes)
     ===================================================================== */
  function vueDecorations(v) {
    const f = S.filtres, sous = f.decoSous === 'registre' ? 'registre' : 'catalogue';
    v.innerHTML = `<div class="entete-vue deco-entete"><div><p class="sous-titre">Huit distinctions, trois séries, les mêmes critères pour le personnel et le professionnel. Le catalogue est fixe; chaque attribution est numérotée et consignée.</p></div>
        <div class="boutons">${actif() ? '<button class="btn primaire" data-deco-nouvelle>Nouvelle attribution</button>' : ''}</div></div>
      <div class="outils"><div class="onglets" role="tablist">
        <button aria-pressed="${sous === 'catalogue'}" data-deco-sous="catalogue">Catalogue</button>
        <button aria-pressed="${sous === 'registre'}" data-deco-sous="registre">Registre d’attribution <span class="nb">${toutes().length}</span></button>
      </div></div>
      <div class="deco-zone"></div>`;
    const z = v.querySelector('.deco-zone');
    if (sous === 'registre') vueRegistre(z); else vueCatalogue(z);
    v.querySelectorAll('[data-deco-sous]').forEach(b => b.onclick = () => { S.filtres = { sous: 'decorations', decoSous: b.dataset.decoSous }; rendre(); });
    const n = v.querySelector('[data-deco-nouvelle]'); if (n) n.onclick = () => ouvrirAttribution({});
  }

  /* ---------- Catalogue ---------- */
  function carteDeco(d) {
    const ecrin = `${voitMedaille() ? medailleSVG(d, null, 92) : ''}${voitBarrette() ? barretteSVG(d, null, 112) : ''}`;
    return `<article class="deco-carte" data-serie="${d.serie}">
      <div class="deco-ecrin ${format}">${ecrin}</div>
      <div class="deco-texte">
        <div class="deco-tete"><span class="reg-num">${d.num}</span><span class="pastille">${esc(d.serieLabel)}</span><span class="pastille">Perso · Pro</span></div>
        <h3>${esc(d.nom)}</h3>
        <p class="deco-objet">${esc(d.objet)}</p>
        <dl>
          <dt>Critère</dt><dd>${esc(d.critere)}</dd>
          <dt>Seuil &amp; preuve</dt><dd>${esc(d.seuil)}</dd>
          <dt>Échelons &amp; cumul</dt><dd>${esc(d.cumul)}</dd>
          <dt>Ruban</dt><dd><span class="deco-nuancier" aria-hidden="true">${d.ruban.map(([col, pct]) => `<i style="background:${col};flex:${pct}" title="${col} · ${pct} %"></i>`).join('')}</span>${esc(d.rubanTexte)}</dd>
        </dl>
        <p class="deco-technique">Médaille Ø 36 mm · ${esc(METAUX[d.metal].nom)}${['DEC-01', 'DEC-03'].includes(d.num) ? ' (puis selon l’échelon)' : ''} · ruban 32 mm · barrette 36 × 10 mm · motif : ${esc(d.motifNom.toLowerCase())}</p>
      </div>
    </article>`;
  }
  function vueCatalogue(z) {
    const f = S.filtres;
    const serie = SERIES.some(s => s.k === f.decoSerie) ? f.decoSerie : '';
    const reference = Object.fromEntries(DECORATIONS.map(d => [d.num, null]));
    z.innerHTML = `
      <section class="deco-regles" aria-label="Règles d’attribution">${REGLES.map(r => `<div class="deco-regle"><b>${esc(r.t)}</b><p>${esc(r.d)}</p></div>`).join('')}</section>
      <div class="outils deco-outils">
        <div class="onglets" role="group" aria-label="Format des pièces">${FORMATS.map(([k, l]) => `<button aria-pressed="${format === k}" data-deco-format="${k}">${l}</button>`).join('')}</div>
        <div class="onglets" role="group" aria-label="Série">${[['', 'Toutes'], ...SERIES.map(s => [s.k, s.l])].map(([k, l]) => `<button aria-pressed="${serie === k}" data-deco-serie="${k}">${esc(l)}</button>`).join('')}</div>
      </div>
      <div class="deco-catalogue"></div>
      <section class="bloc deco-reference"><header><h2>Plastron de référence — les 8 distinctions</h2></header>
        <div class="deco-reference-corps">
          <div class="deco-ecrin plastron-ecrin">${plastronHTML(reference, 92)}</div>
          <ol class="deco-port">${REGLES_PORT.map(r => `<li>${esc(r)}</li>`).join('')}</ol>
        </div>
        <p class="aide deco-preseance">Préséance : ${PRESEANCE.map(n => `${n} ${esc(deco(n).nom.replace(/^Médaille (de la |de l’|du )/, '').replace(/^Distinction du /, ''))}`).join(' › ')}</p>
      </section>`;
    const dessiner = () => {
      z.querySelector('.deco-catalogue').innerHTML = DECORATIONS.filter(d => !S.filtres.decoSerie || d.serie === S.filtres.decoSerie).map(carteDeco).join('');
      z.querySelectorAll('[data-deco-format]').forEach(b => b.setAttribute('aria-pressed', b.dataset.decoFormat === format));
      z.querySelectorAll('[data-deco-serie]').forEach(b => b.setAttribute('aria-pressed', b.dataset.decoSerie === (S.filtres.decoSerie || '')));
    };
    // Basculeur et filtre : sans rechargement, seul le catalogue est redessiné.
    z.querySelectorAll('[data-deco-format]').forEach(b => b.onclick = () => { choisirFormat(b.dataset.decoFormat); dessiner(); });
    z.querySelectorAll('[data-deco-serie]').forEach(b => b.onclick = () => { S.filtres.decoSerie = b.dataset.decoSerie; dessiner(); });
    dessiner();
  }

  /* ---------- Registre d’attribution ---------- */
  function texteRecherche(a) {
    const p = personne(a.personne_id), d = deco(a.decoration_num);
    return norm([a.numero_attribution, p?.nom, p?.numero_enregistrement, a.fait_justificatif, a.objet_reference, d?.nom].filter(Boolean).join(' '));
  }
  function filtrer(f) {
    const mots = norm(f.dq).split(/\s+/).filter(Boolean);
    return trierRecent(toutes().filter(a => {
      if (f.dAnnulees === false && a.annulee) return false;
      if (f.dDeco && a.decoration_num !== f.dDeco) return false;
      if (f.dSerie && deco(a.decoration_num)?.serie !== f.dSerie) return false;
      if (f.dSphere && a.sphere !== f.dSphere) return false;
      if (f.dAnnee && String(a.date_attribution).slice(0, 4) !== f.dAnnee) return false;
      if (f.dPers && a.personne_id !== f.dPers) return false;
      if (mots.length) { const t = texteRecherche(a); if (!mots.every(m => t.includes(m))) return false; }
      return true;
    }));
  }
  function ligneRegistre(a) {
    const d = deco(a.decoration_num), p = personne(a.personne_id), rang = rangDe(a, toutes());
    return `<tr data-deco-attr="${a.id}" class="${a.annulee ? 'reg-archive deco-annulee' : ''}">
      <td class="reg-num">${esc(a.numero_attribution)}${a.annulee ? '<br><span class="pastille st-Bloqué">Annulée</span>' : ''}</td>
      <td><button type="button" class="lien-pers" data-deco-pers="${a.personne_id}">${esc(libPers(p))}</button></td>
      <td><span class="deco-cellule">${barretteSVG(d, a.annulee ? null : etatALaLigne(a), 54)}<span><span class="reg-num">${d.num}</span> ${esc(d.nom)}</span></span></td>
      <td class="reg-num">${esc(a.date_attribution)}</td>
      <td class="deco-fait">${esc(a.fait_justificatif)}${a.annulee ? `<br><small class="aide">Annulée${a.annulee_le ? ' le ' + esc(dateLongue(String(a.annulee_le).slice(0, 10))) : ''} : ${esc(a.motif_annulation || '')}</small>` : ''}</td>
      <td class="opt">${esc(libSphere(a.sphere))} · ${esc(a.annulee ? (a.echelon ? 'échelon ' + a.echelon : '—') : libRang(a, rang))}</td>
      <td class="opt">${esc(a.objet_reference || '')}</td>
      <td>${a.annulee ? '' : `<button type="button" class="btn discret" data-deco-annuler="${a.id}">Annuler</button>`}</td></tr>`;
  }
  function brancherLignes(z) {
    z.querySelectorAll('[data-deco-attr]').forEach(r => r.onclick = e => { if (e.target.closest('button')) return; ouvrirDetail(parId(toutes(), r.dataset.decoAttr)); });
    z.querySelectorAll('[data-deco-pers]').forEach(b => b.onclick = e => { e.stopPropagation(); const p = personne(b.dataset.decoPers); if (p) ouvrirPersonne(p); });
    z.querySelectorAll('[data-deco-annuler]').forEach(b => b.onclick = e => { e.stopPropagation(); ouvrirAnnulation(parId(toutes(), b.dataset.decoAnnuler)); });
  }
  function vueRegistre(z) {
    if (!actif()) { z.innerHTML = `<section class="bloc"><div class="vide">${MSG_MIGRATION}</div></section>`; return; }
    const f = S.filtres;
    const opt = (val, lib, cur) => `<option value="${esc(val)}" ${val === (cur || '') ? 'selected' : ''}>${esc(lib)}</option>`;
    const annees = [...new Set(toutes().map(a => String(a.date_attribution).slice(0, 4)))].sort().reverse();
    const gens = [...new Set(toutes().map(a => a.personne_id))].map(personne).filter(Boolean).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    z.innerHTML = `<div class="outils">
        <input type="search" id="decoQ" placeholder="Numéro, nom du titulaire, fait, dossier…" value="${esc(f.dq || '')}" aria-label="Chercher dans le registre d’attribution">
        <select id="decoFDeco" aria-label="Décoration">${opt('', 'Toutes les décorations', f.dDeco)}${DECORATIONS.map(d => opt(d.num, `${d.num} · ${d.nom}`, f.dDeco)).join('')}</select>
        <select id="decoFSerie" aria-label="Série">${opt('', 'Toutes les séries', f.dSerie)}${SERIES.map(s => opt(s.k, s.l, f.dSerie)).join('')}</select>
        <select id="decoFSphere" aria-label="Sphère">${opt('', 'Toutes les sphères', f.dSphere)}${Object.entries(SPHERES_DECO).map(([k, l]) => opt(k, l, f.dSphere)).join('')}</select>
        <select id="decoFAnnee" aria-label="Année">${opt('', 'Toutes les années', f.dAnnee)}${annees.map(a => opt(a, a, f.dAnnee)).join('')}</select>
        <select id="decoFPers" aria-label="Titulaire">${opt('', 'Tous les titulaires', f.dPers)}${gens.map(p => opt(p.id, libPers(p), f.dPers)).join('')}</select>
        <label class="case-vides"><input type="checkbox" id="decoFAnnulees" ${f.dAnnulees === false ? '' : 'checked'}> Afficher les annulées</label>
      </div>
      <section class="bloc"><header><h2>Registre d’attribution <span class="nb" id="decoNb"></span></h2></header>
        <div class="deco-tableau-defile"><table class="tableau tableau-registre tableau-deco"><thead><tr><th>N° d’attribution</th><th>Titulaire</th><th>Décoration</th><th>Date</th><th>Fait justificatif</th><th class="opt">Sphère · échelon ou rang</th><th class="opt">Objet</th><th><span class="sr">Action</span></th></tr></thead>
        <tbody id="decoCorps"></tbody></table></div></section>`;
    const dessiner = () => {
      const l = filtrer(S.filtres);
      z.querySelector('#decoNb').textContent = l.length;
      z.querySelector('#decoCorps').innerHTML = l.map(ligneRegistre).join('') ||
        `<tr><td colspan="8" class="aide">${toutes().length ? 'Aucune attribution ne correspond à la recherche ou aux filtres.' : 'Aucune attribution au registre pour l’instant. « Nouvelle attribution » ouvre le formulaire.'}</td></tr>`;
      brancherLignes(z);
    };
    z.querySelector('#decoQ').oninput = e => { S.filtres.dq = e.target.value; dessiner(); };
    [['decoFDeco', 'dDeco'], ['decoFSerie', 'dSerie'], ['decoFSphere', 'dSphere'], ['decoFAnnee', 'dAnnee'], ['decoFPers', 'dPers']]
      .forEach(([id, k]) => { z.querySelector('#' + id).onchange = e => { S.filtres[k] = e.target.value; dessiner(); }; });
    z.querySelector('#decoFAnnulees').onchange = e => { S.filtres.dAnnulees = e.target.checked; dessiner(); };
    dessiner();
  }

  /* =====================================================================
     FORMULAIRE « NOUVELLE ATTRIBUTION »
     ===================================================================== */
  // apres() : appelé après une création réussie (ex. redessiner la section de la fiche personne restée ouverte).
  function ouvrirAttribution(pre = {}, apres) {
    if (!actif()) return toast('Les décorations demandent leur migration Supabase (20261203_decorations.sql).');
    const gens = titulaires(), sansFiche = S.personnes.filter(p => (p.nature || 'Personne') === 'Personne' && !p.numero_enregistrement).length;
    const p0 = pre.personne_id ? personne(pre.personne_id) : null;
    const optsPers = q => {
      const mots = norm(q).split(/\s+/).filter(Boolean);
      return '<option value="">— Choisir le titulaire</option>' + gens.filter(p => !mots.length || mots.every(m => norm(libPers(p)).includes(m)) || p.id === p0?.id)
        .map(p => `<option value="${p.id}">${esc(libPers(p))}</option>`).join('');
    };
    const d = dialogue(`<form class="fiche-deco" novalidate>
      <div class="tete-d"><h2>Nouvelle attribution</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <div class="champ large"><span>Titulaire * (personne du répertoire, avec son N° P-)</span>
          <span class="reg-lien-champ">${p0 ? '' : '<input type="search" data-cherche-pers placeholder="Chercher : nom ou P-0001" aria-label="Chercher le titulaire" autocomplete="off">'}
          <select name="personne_id" aria-label="Titulaire" ${p0 ? '' : 'autofocus'}>${optsPers('')}</select></span>
          ${sansFiche ? `<small class="aide">${sansFiche} personne${sansFiche > 1 ? 's' : ''} sans fiche (sans N° P-) n’apparai${sansFiche > 1 ? 'ssent' : 't'} pas : ouvre la personne et attribue-lui d’abord un grade.</small>` : ''}</div>
        <label class="champ large"><span>Décoration *</span><select name="decoration_num">
          <option value="">— Choisir la décoration</option>${SERIES.map(s => `<optgroup label="${esc('Série ' + s.l)}">${DECORATIONS.filter(x => x.serie === s.k).map(x => `<option value="${x.num}">${x.num} · ${esc(x.nom)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label class="champ"><span>Date d’attribution *</span><input type="date" name="date_attribution" value="${aujourdhuiISO()}" required></label>
        <div class="champ"><span>Sphère *</span><div class="deco-spheres">${Object.entries(SPHERES_DECO).map(([k, l]) => `<label class="case-vides"><input type="radio" name="sphere" value="${k}"> ${l}</label>`).join('')}</div></div>
        <label class="champ" data-si="periode" hidden><span data-lib-periode>Début</span><input type="date" name="periode_debut"></label>
        <label class="champ" data-si="echelon" hidden><span>Échelon *</span><select name="echelon"></select></label>
        <label class="champ" data-si="objet" hidden><span data-lib-objet>Objet</span><input name="objet_reference" maxlength="120" autocomplete="off"></label>
        <div class="champ large aide" data-domaines hidden></div>
        <p class="champ large deco-rappel" data-rappel hidden></p>
        <label class="champ large"><span>Fait justificatif * <i class="aide">(un fait précis et daté)</i></span><textarea name="fait_justificatif" rows="3" required></textarea></label>
        <label class="champ large"><span>Notes</span><textarea name="notes" rows="2"></textarea></label>
        <div class="champ large deco-previsu">
          <div class="deco-ecrin ${format}" data-apercu aria-live="polite"></div>
          <div><span class="aide">Rang obtenu</span><p class="deco-rang" data-rang>—</p>
            <label class="champ"><span>N° d’attribution</span><input class="reg-num reg-num-lecture" data-numero readonly tabindex="-1" value="Attribué par la base à l’enregistrement" aria-readonly="true"></label></div>
        </div>
        <p class="champ large deco-blocage" data-blocage role="alert" hidden></p>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire" data-valider>Attribuer</button></div>
    </form>`, async fd => {
      if (cree) return false; // déjà attribuée : la fenêtre se ferme d’elle-même
      const n = lire();
      const p = personne(n.personne_id);
      const v = verifierAttribution(n, toutes(), p);
      if (v) { montrerBlocage(v.msg); toast(v.msg); return false; }
      const ligne = { personne_id: n.personne_id, decoration_num: n.decoration_num, date_attribution: n.date_attribution, sphere: n.sphere,
        fait_justificatif: n.fait_justificatif.trim(), notes: (fd.get('notes') || '').toString().trim() || null,
        periode_debut: deco(n.decoration_num).champPeriode ? n.periode_debut : null,
        objet_reference: deco(n.decoration_num).champObjet ? n.objet_reference.trim() : null,
        echelon: n.decoration_num === 'DEC-01' ? n.echelon : null };
      const r = await sb.from('decorations_attributions').insert(ligne).select('*').single();
      if (r.error) { const m = messageErreur(r.error); montrerBlocage(m); toast(m); return false; }
      // Numéro attribué par la base : affiché en lecture seule, puis la fenêtre se ferme (comme le lot 17).
      cree = true;
      f.querySelector('[data-numero]').value = r.data.numero_attribution;
      setTimeout(() => { f.querySelector('[data-valider]').disabled = true; });
      toast(`Attribuée : ${r.data.numero_attribution}`);
      await recharger();
      setTimeout(() => { if (d.open) d.close(); rendre(); apres?.(); }, 1400);
      return false;
    });
    let cree = false;
    d.classList.add('dialogue-registre');
    const f = d.querySelector('form'), el = f.elements;
    if (p0) el.personne_id.value = p0.id;
    const cherche = f.querySelector('[data-cherche-pers]');
    if (cherche) cherche.oninput = () => { const garde = el.personne_id.value; el.personne_id.innerHTML = optsPers(cherche.value); el.personne_id.value = garde;
      if (!el.personne_id.value && el.personne_id.options.length === 2) el.personne_id.selectedIndex = 1; maj(); };
    const lire = () => ({
      personne_id: el.personne_id.value, decoration_num: el.decoration_num.value, date_attribution: el.date_attribution.value,
      sphere: f.querySelector('input[name=sphere]:checked')?.value || '', fait_justificatif: el.fait_justificatif.value,
      periode_debut: el.periode_debut.value || null, objet_reference: el.objet_reference.value, echelon: el.echelon.value || null,
    });
    const montrerBlocage = msg => { const b = f.querySelector('[data-blocage]'); b.textContent = msg || ''; b.hidden = !msg; };
    let dernierTitulaire = null;
    function maj() {
      const n = lire(), dd = deco(n.decoration_num), p = personne(n.personne_id);
      // Sphère : celle de la fiche par défaut, si elle est d’un seul côté.
      if (p && p.id !== dernierTitulaire) {
        dernierTitulaire = p.id;
        if (!n.sphere && SPHERES_DECO[p.sphere]) { f.querySelector(`input[name=sphere][value=${p.sphere}]`).checked = true; n.sphere = p.sphere; }
      }
      const mes = p ? actives(toutes(), p.id, n.decoration_num) : [];
      // Champs propres à la décoration.
      const siP = !!dd?.champPeriode, siO = !!dd?.champObjet, siE = dd?.num === 'DEC-01';
      f.querySelector('[data-si=periode]').hidden = !siP; f.querySelector('[data-si=objet]').hidden = !siO; f.querySelector('[data-si=echelon]').hidden = !siE;
      if (siP) {
        f.querySelector('[data-lib-periode]').textContent = dd.champPeriode + ' *';
        // DEC-01 : pas de champ « date d’entrée » sur la fiche personne; on reprend celle d’une Présence déjà décernée.
        if (siE && !el.periode_debut.value && mes.length) { el.periode_debut.value = mes[mes.length - 1].periode_debut || ''; n.periode_debut = el.periode_debut.value || null; }
      }
      if (siO) { f.querySelector('[data-lib-objet]').textContent = dd.champObjet + ' *'; el.objet_reference.placeholder = dd.exempleObjet || ''; }
      if (siE) {
        const actuel = etatDecoration('DEC-01', mes)?.metal || null, possibles = echelonsPossibles(n.periode_debut, n.date_attribution, actuel);
        const garde = possibles.includes(el.echelon.value) ? el.echelon.value : possibles[possibles.length - 1] || '';
        el.echelon.innerHTML = possibles.length ? possibles.map(e => `<option value="${e}">${e[0].toUpperCase() + e.slice(1)} (${dd.seuilsAns[e]} ans)</option>`).join('')
          : `<option value="">${n.periode_debut ? 'Aucun échelon atteint à cette date' : 'Indique la date d’entrée'}</option>`;
        el.echelon.value = garde; n.echelon = garde || null;
      }
      const dom = f.querySelector('[data-domaines]');
      const dejaDom = dd?.num === 'DEC-05' ? mes.map(a => `« ${a.objet_reference} » (${a.date_attribution})`) : [];
      dom.hidden = !dejaDom.length; dom.textContent = dejaDom.length ? `Domaines déjà décorés pour cette personne : ${dejaDom.join(', ')}. À toi de juger qu’il s’agit bien d’un autre domaine.` : '';
      const rap = f.querySelector('[data-rappel]'); rap.hidden = !dd?.rappel; rap.textContent = dd?.rappel || '';
      // Rang et aperçu : la pièce telle qu’elle sera après l’attribution.
      const avant = p && dd ? etatDecoration(dd.num, mes) : null;
      const pseudo = { personne_id: p?.id, decoration_num: dd?.num, echelon: n.echelon, annulee: false };
      const apres = p && dd ? etatDecoration(dd.num, [...mes, pseudo]) : null;
      f.querySelector('[data-rang]').textContent = p && dd ? libRangPrevu(dd.num, avant, apres) : 'Choisis le titulaire et la décoration.';
      const ap = f.querySelector('[data-apercu]');
      ap.className = `deco-ecrin ${format}`;
      ap.innerHTML = dd ? `${voitMedaille() ? medailleSVG(dd, apres || null, 80) : ''}${barretteSVG(dd, apres || null, 112)}` : '<span class="aide">Aperçu de la pièce</span>';
      // Règle qui bloque déjà : affichée avant l’envoi, validation désactivée.
      const v = p && dd ? verifierAttribution(n, toutes(), p) : null;
      montrerBlocage(v?.type === 'regle' ? v.msg : '');
      f.querySelector('[data-valider]').disabled = v?.type === 'regle';
    }
    f.addEventListener('input', e => { if (!e.target.matches('[data-cherche-pers], [name=fait_justificatif], [name=notes]')) maj(); });
    f.addEventListener('change', maj);
    // Le changement de décoration repart d’un formulaire propre pour ses champs propres.
    el.decoration_num.addEventListener('change', () => { el.periode_debut.value = ''; el.objet_reference.value = ''; el.echelon.innerHTML = ''; maj(); }, true);
    if (p0) el.decoration_num.focus();
    maj();
    return d;
  }

  /* ---------- Annulation (motif obligatoire, irréversible) ---------- */
  function ouvrirAnnulation(a, apres) {
    if (!a || a.annulee) return;
    const d = deco(a.decoration_num), p = personne(a.personne_id);
    dialogue(`<form>
      <div class="tete-d"><h2>Annuler ${esc(a.numero_attribution)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <p class="champ large">${esc(d.nom)} · ${esc(libPers(p))} · ${esc(a.date_attribution)}</p>
        <label class="champ large"><span>Motif de l’annulation *</span><textarea name="motif" rows="3" required autofocus></textarea></label>
        <label class="champ large case"><input type="checkbox" name="confirme" required><span>Je confirme : l’annulation est irréversible. La ligne et son numéro restent au registre, grisés; l’attribution sort du plastron et des contrôles. Le numéro ne sera jamais réattribué.</span></label>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Retour</button><button type="submit" class="btn danger">Annuler l’attribution</button></div>
    </form>`, async fd => {
      const motif = (fd.get('motif') || '').toString().trim();
      if (!motif) { toast('Le motif de l’annulation est obligatoire.'); return false; }
      if (!fd.get('confirme')) { toast('Coche la confirmation : l’annulation est irréversible.'); return false; }
      const { error } = await sb.from('decorations_attributions').update({ annulee: true, motif_annulation: motif }).eq('id', a.id);
      if (error) { toast(messageErreur(error)); return false; }
      toast(`${a.numero_attribution} annulée`);
      await recharger(); rendre(); apres?.();
    });
  }

  /* ---------- Détail d’une attribution (médaille, fait et notes modifiables) ---------- */
  function ouvrirDetail(a, apres) {
    if (!a) return;
    const d = deco(a.decoration_num), p = personne(a.personne_id), e = a.annulee ? null : etatALaLigne(a), rang = rangDe(a, toutes());
    const ligne = (k, v) => v ? `<div class="champ"><span>${k}</span><b>${esc(v)}</b></div>` : '';
    const dlg = dialogue(`<form>
      <div class="tete-d"><h2><span class="reg-num">${esc(a.numero_attribution)}</span> · ${esc(d.nom)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <div class="champ large deco-previsu"><div class="deco-ecrin deux">${medailleSVG(d, e, 92)}${barretteSVG(d, e, 112)}</div>
          <div>${a.annulee ? `<p class="deco-blocage">Annulée${a.annulee_le ? ' le ' + esc(dateLongue(String(a.annulee_le).slice(0, 10))) : ''} : ${esc(a.motif_annulation || '')}</p>` : `<p class="deco-rang">${esc(libRang(a, rang))}</p><p class="aide">${esc(e ? (a.decoration_num === 'DEC-01' ? 'échelon ' + e.metal : losangesEnMots(e.losanges)) : '')}</p>`}</div></div>
        <div class="champ"><span>Titulaire</span><button type="button" class="lien-pers" data-ouvrir-pers>${esc(libPers(p))}</button></div>
        ${ligne('Date d’attribution', dateLongue(a.date_attribution))}
        ${ligne('Sphère', libSphere(a.sphere))}
        ${ligne('Échelon', a.echelon)}
        ${ligne(d.champPeriode || '', a.periode_debut ? dateLongue(a.periode_debut) : '')}
        ${ligne(d.champObjet || '', a.objet_reference)}
        <label class="champ large"><span>Fait justificatif *</span><textarea name="fait_justificatif" rows="3" required>${esc(a.fait_justificatif)}</textarea></label>
        <label class="champ large"><span>Notes</span><textarea name="notes" rows="2">${esc(a.notes || '')}</textarea></label>
        <p class="aide champ large">Titulaire, décoration, date, sphère, échelon, début de période et objet sont figés : pour les corriger, annule l’attribution (motif obligatoire) et crée-en une nouvelle.</p>
      </div>
      <div class="pied">${a.annulee ? '' : '<button type="button" class="btn danger gauche" data-annuler>Annuler l’attribution…</button>'}
        <button type="button" class="btn" data-fermer>Fermer</button><button type="submit" class="btn primaire">Enregistrer</button></div>
    </form>`, async fd => {
      const fait = (fd.get('fait_justificatif') || '').toString().trim();
      if (!fait) { toast('Le fait justificatif ne peut pas être vidé.'); return false; }
      const { error } = await sb.from('decorations_attributions').update({ fait_justificatif: fait, notes: (fd.get('notes') || '').toString().trim() || null }).eq('id', a.id);
      if (error) { toast(messageErreur(error)); return false; }
      toast('Enregistré'); await recharger(); rendre(); apres?.();
    });
    dlg.querySelector('[data-ouvrir-pers]').onclick = () => { if (p) { dlg.close(); ouvrirPersonne(p); } };
    const an = dlg.querySelector('[data-annuler]'); if (an) an.onclick = () => { dlg.close(); ouvrirAnnulation(a, apres); };
  }

  /* =====================================================================
     SECTION « DÉCORATIONS » DE LA FICHE PERSONNE
     ===================================================================== */
  function sectionDecorations(p) {
    if (!p?.id || (p.nature && p.nature !== 'Personne')) return '';
    return `<fieldset class="fiche-decos" data-decos><legend>Décorations</legend><div class="champ large" data-decos-corps></div></fieldset>`;
  }
  function htmlSection(p) {
    if (!actif()) return `<p class="aide">${MSG_MIGRATION}</p>`;
    const etats = etatsDe(p.id), liste = trierRecent(attributionsDe(p.id));
    const bouton = p.numero_enregistrement ? '<button type="button" class="btn" data-deco-attribuer>Attribuer une décoration</button>'
      : '<span class="aide">Une décoration demande une fiche (N° P-) : choisis d’abord un grade et enregistre.</span>';
    if (!Object.keys(etats).length) return `<div class="deco-fiche-vide"><span class="aide">Aucune décoration à ce jour</span>${bouton}</div>${liste.length ? listeFiche(liste) : ''}`;
    return `<div class="deco-ecrin plastron-ecrin">${plastronHTML(etats, 96)}</div>${listeFiche(liste)}<div class="rangee">${bouton}</div>`;
  }
  function listeFiche(liste) {
    return `<ul class="deco-liste">${liste.map(a => {
      const d = deco(a.decoration_num);
      return `<li class="${a.annulee ? 'reg-archive' : ''}"><button type="button" class="reg-aller" data-deco-detail="${a.id}">
        <b class="reg-num">${esc(a.numero_attribution)}</b> ${esc(d.nom)} <span class="aide">${esc([a.date_attribution, libSphere(a.sphere), a.annulee ? 'annulée' : libRang(a, rangDe(a, toutes())), a.objet_reference].filter(Boolean).join(' · '))}</span>
        <span class="deco-fait-court">${esc(a.fait_justificatif)}</span>${a.annulee ? ` <span class="aide">— Annulée : ${esc(a.motif_annulation || '')}</span>` : ''}</button></li>`;
    }).join('')}</ul>`;
  }
  function brancherDecorations(dlg, p) {
    const zone = dlg.querySelector('[data-decos-corps]'); if (!zone) return;
    const dessiner = () => {
      const actuelle = personne(p.id) || p;
      zone.innerHTML = htmlSection(actuelle);
      const b = zone.querySelector('[data-deco-attribuer]'); if (b) b.onclick = () => ouvrirAttribution({ personne_id: p.id }, dessiner);
      zone.querySelectorAll('[data-deco-detail]').forEach(x => x.onclick = () => ouvrirDetail(parId(toutes(), x.dataset.decoDetail), dessiner));
    };
    dessiner();
  }

  /* ---------- Export .txt et impression de la fiche (obtenues seulement, en préséance, annulées exclues) ---------- */
  function obtenues(pid) {
    const etats = etatsDe(pid);
    return PRESEANCE.filter(n => etats[n]).map(n => ({ d: deco(n), e: etats[n], l: actives(toutes(), pid, n) }));
  }
  const resumeEtat = (d, e) => d.num === 'DEC-01' ? `échelon ${e.metal}` : ['DEC-03'].includes(d.num) ? `échelon ${e.metal}, ${losangesEnMots(e.losanges)}` : losangesEnMots(e.losanges);
  function texteDecorations(pid) {
    if (!actif() || !pid) return '';
    const o = obtenues(pid);
    const L = ['', 'DÉCORATIONS', '-----------'];
    if (!o.length) { L.push('Aucune décoration à ce jour.'); return L.join('\n'); }
    o.forEach(({ d, e, l }) => {
      L.push(`${d.num} · ${d.nom} — ${resumeEtat(d, e)}`);
      l.forEach(a => L.push(`  ${a.numero_attribution} · ${a.date_attribution} · ${libSphere(a.sphere)}${a.echelon ? ' · échelon ' + a.echelon : ''}${a.objet_reference ? ' · ' + libObjet(a) : ''}`, `    Fait : ${a.fait_justificatif}`));
    });
    return L.join('\n');
  }
  function htmlDecorations(pid) {
    if (!actif() || !pid) return '';
    const o = obtenues(pid); if (!o.length) return '';
    return `<section class="impression-decos"><h2>Décorations</h2>${plastronHTML(etatsDe(pid), 120)}
      <ol>${o.map(({ d, e, l }) => `<li><b>${d.num} · ${esc(d.nom)}</b> — ${esc(resumeEtat(d, e))}<ul>${l.map(a => `<li>${esc(a.numero_attribution)} · ${esc(a.date_attribution)} · ${esc(libSphere(a.sphere))}${a.objet_reference ? ' · ' + esc(libObjet(a)) : ''} — ${esc(a.fait_justificatif)}</li>`).join('')}</ul></li>`).join('')}</ol></section>`;
  }

  return { actif, vueDecorations, sectionDecorations, brancherDecorations, texteDecorations, htmlDecorations, ouvrirAttribution };
}
