// ORBITE · Lot 19 : Décorations attribuables (migration supabase/migrations/20261203_decorations.sql).
// Les décorations récompensent les PERSONNES : elles vivent avec Parties prenantes et les fiches personnes, pas dans le
// registre des objets.
//
//   Catalogue      FIXE, comme l’échelle des grades (NIVEAUX de lot15.js) : constante DECORATIONS ci-dessous, en un seul
//                  endroit. 12 distinctions, 4 séries (v3 : DEC-09 à DEC-12, migration 20261205_decorations_v3.sql).
//                  Ne se crée pas et ne se modifie pas dans l’interface.
//   Pièces         pièce formelle — medailleSVG(), croixSVG() (DEC-09, DEC-10), fourragereSVG() (DEC-12, sans barrette) —
//                  et barretteSVG() (port quotidien), mêmes bandes de ruban dans le même ordre. Formes associées :
//                  plaqueSVG() (DEC-08), agrafeSVG() / agrafesDe() (dérivées de objet_reference), aiguilletteSVG().
//                  Métal, losanges et torsades viennent UNIQUEMENT de etatDecoration(), calculé depuis le registre.
//   Insignes       table insignes_fonction (aiguillettes, AIG-AAAA-NNN) : portés pendant le mandat seulement (règle 6).
//   Registre       table decorations_attributions : une ligne par attribution, numéro DEC-0X-AAAA-NNN composé par la base,
//                  figé, jamais réutilisé. Pas de suppression : on ANNULE (motif obligatoire). Les annulées restent visibles,
//                  grisées, et sont exclues de tous les contrôles et calculs.
//   Règles         vérifiées deux fois : ici avant l’envoi (verifierAttribution, message clair, validation désactivée) et
//                  par la base (déclencheur prive.decoration_valider + index uniques partiels).
//   Plastron       sur la fiche personne : barrettes par ordre de préséance, rangées de 3, place d’honneur au centre,
//                  rangée incomplète EN HAUT (v3). La fourragère est hors plastron.
// Où ça s’affiche : Parties prenantes › Décorations (catalogue + registre), section « Décorations » de la fiche d’une
// personne, export .txt et impression de la fiche.
import { tout } from './lecture.js';
import { aujourdhuiISO, dateLongue, telechargerTxt, imprimerHtml } from './lot15.js';

/* =====================================================================
   1. CATALOGUE (fixe, non modifiable dans l’interface)
   ⚠ Les paramètres numériques (seuilsAns, moisMinimum, maxAttributions, delaiRenouvellementAns, maxParAnnee) existent
     AUSSI dans le déclencheur prive.decoration_valider (migrations 20261203_decorations.sql, puis 20261205_decorations_v3.sql
     qui le remplace) : modifier les deux ensemble.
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
  { k: 'collectif', l: 'D · Commémoration et collectif' },
];
export const SPHERES_DECO = { personnel: 'Personnel', professionnel: 'Professionnel' };

export const REGLES = [
  { t: '1 — Un fait, pas une impression', d: 'Chaque attribution cite un fait précis et daté. « Elle le mérite bien » n’est pas un motif recevable.' },
  { t: '2 — Le critère avant la personne', d: 'On vérifie d’abord que le seuil écrit est atteint. Si le seuil n’y est pas, la décoration attend — elle ne s’ajuste pas.' },
  { t: '3 — Tout est consigné', d: 'Numéro d’attribution, titulaire (son N° P-), date, fait justificatif, sphère et échelon. Pas d’inscription, pas de décoration.' },
  { t: '4 — Cumul encadré', d: 'Plusieurs décorations se renouvellent par losanges ajoutés au ruban — Fiabilité, Service rendu, Engagement, Entraide, Vigilance, Initiative — chacune avec son plafond écrit. Les autres sont uniques ou à échelons ; les acquis ne se perdent jamais.' },
  { t: '5 — Deux sphères, un seul jeu', d: 'Personnel et professionnel relèvent des mêmes critères. La sphère de chaque attribution est notée au registre.' },
  { t: '6 — Les insignes de fonction suivent le mandat', d: 'Les aiguillettes se portent pendant le mandat seulement et se retirent à sa fin ; l’attribution reste au registre comme historique. Les décorations acquises, elles, ne se perdent jamais.' },
];

export const REGLES_PORT = [
  'Un seul format par jour : sur la fiche, le plastron est en barrettes ; médailles, croix, plaque, fourragère et aiguillettes vivent dans le catalogue, le détail d’une attribution et la vue Formel.',
  'Rangées de trois : les rangées pleines se remplissent par préséance décroissante ; la rangée incomplète restante se place EN HAUT, centrée.',
  'Place d’honneur au centre : une rangée pleine [A, B, C] lue en préséance se porte B — A — C ; la rangée incomplète se lit en préséance simple (A — B).',
  'Échelons et cumul sur le ruban : métal et losanges calculés depuis le registre.',
  'Une barrette par décoration obtenue, au plus haut échelon et avec ses losanges — jamais une barrette par attribution. Les annulées ne comptent pas. Onze barrettes au plus.',
  'Croix au cou : la Vigilance et l’Initiative se portent en sautoir court aux occasions formelles ; leur barrette compte au plastron.',
  'Plaque du Centre : à la poitrine gauche, aux occasions solennelles, avec la médaille.',
  'Fourragère : à l’épaule gauche, hors plastron.',
  'Aiguillettes : à l’épaule droite, pendant le mandat seulement.',
  'Agrafes : sur le ruban de la pièce formelle (Engagement, Entraide, Initiative, Commémorative) ; la barrette garde les losanges seulement.',
];

// Bandes de ruban : [couleur, largeur en %], de gauche à droite, total 100. Mêmes bandes pour la médaille et la barrette.
export const DECORATIONS = [
  { id: 'presence', num: 'DEC-01', nom: 'Médaille de la Présence', serie: 'duree', serieLabel: 'Série A · Durée',
    objet: 'La durée, tout simplement : être là, encore, après des années.',
    critere: 'Présence continue et active dans le cercle — personnel ou professionnel — sans interruption de plus de 12 mois.',
    seuil: '3 ans (bronze), 7 ans (argent), 15 ans (or), comptés depuis la date d’entrée dans le cercle, consignée à l’attribution. L’échelon se décerne le jour où le seuil est atteint.',
    cumul: 'Un seul port, au plus haut échelon atteint. Le médaillon et le losange du ruban prennent le métal de l’échelon. Une montée d’échelon est une nouvelle ligne au registre ; le plastron n’affiche que l’échelon le plus haut.',
    motif: 'anneau', motifNom: 'Anneau', metal: 'bronze', preseance: 10, court: 'Présence',
    ruban: [['#8d939e', 14], ['#26354d', 24], ['#e8e6df', 24], ['#26354d', 24], ['#8d939e', 14]],
    rubanTexte: 'Bleu nuit et argent, bandes régulières comme les années qui se succèdent.',
    seuilsAns: { bronze: 3, argent: 7, or: 15 },
    champPeriode: 'Date d’entrée dans le cercle', rappel: 'Présence continue, sans interruption de plus de 12 mois.' },
  { id: 'fiabilite', num: 'DEC-02', nom: 'Médaille de la Fiabilité', serie: 'duree', serieLabel: 'Série A · Durée',
    objet: 'Douze mois d’engagements tenus — la constance, pas l’exploit.',
    critere: 'Sur 12 mois consécutifs, chaque engagement pris envers le Centre a été tenu, ou renégocié avant son échéance. Zéro promesse tombée sans nouvelles.',
    seuil: 'Vérifié par le Centre sur le registre des engagements et promesses. Un seul manquement sans avis remet le compteur à zéro — sans autre conséquence.',
    cumul: 'Renouvelable par périodes de 12 mois : un losange argent par période supplémentaire, jusqu’à trois ; à la 5e période, les trois losanges argent sont remplacés par un losange or. Plafond atteint ensuite.',
    motif: 'losange', motifNom: 'Losange plein', metal: 'argent', preseance: 9, court: 'Fiabilité',
    ruban: [['#26241f', 22], ['#e8e6df', 14], ['#7a2230', 28], ['#e8e6df', 14], ['#26241f', 22]],
    rubanTexte: 'Bordeaux central encadré de charbon — la promesse au centre, tenue des deux côtés.',
    moisMinimum: 12, maxAttributions: 5, unite: ['période', 'f'],
    champPeriode: 'Début de la période de 12 mois', rappel: 'Vérifié au registre des engagements : aucun engagement tombé sans nouvelles sur la période.' },
  { id: 'service', num: 'DEC-03', nom: 'Médaille du Service rendu', serie: 'merite', serieLabel: 'Série B · Mérite',
    objet: 'Un fait précis, au-delà du rôle attendu, le jour où ça comptait.',
    critere: 'Un service identifiable et daté, qui dépassait ce que le rôle de la personne exigeait : dépannage, remplacement, coup de main décisif non sollicité.',
    seuil: 'Le fait est décrit en une phrase au registre, avec sa date. Pas de fait identifiable, pas d’attribution — même rétroactivement.',
    cumul: 'Un losange par fait supplémentaire ; échelon argent au 4e fait, or au 8e fait. À chaque montée d’échelon, les losanges sont remplacés par un seul losange du nouveau métal, puis un losange s’ajoute par fait, jusqu’à trois. Plafond : 11 faits.',
    motif: 'oblique', motifNom: 'Barre oblique', metal: 'bronze', preseance: 8, court: 'Service rendu',
    ruban: [['#2e4a38', 30], ['#e8e6df', 12], ['#c9862b', 16], ['#e8e6df', 12], ['#2e4a38', 30]],
    rubanTexte: 'Vert profond et ocre — le terrain, le geste concret.',
    maxAttributions: 11, unite: ['fait', 'm'] },
  { id: 'engagement', num: 'DEC-04', nom: 'Médaille de l’Engagement', serie: 'merite', serieLabel: 'Série B · Mérite',
    objet: 'Un dossier porté de bout en bout — jusqu’à la clôture, pas jusqu’à l’effort.',
    critere: 'Avoir porté un projet, un dossier ou une responsabilité définie jusqu’à sa clôture constatée : livrable remis, dossier fermé, relève assurée.',
    seuil: 'La clôture fait foi (date de fermeture du dossier). Un dossier abandonné en route, même après de longs efforts, n’ouvre pas le droit.',
    cumul: 'Unique par dossier, attribuable pour des dossiers distincts : un losange or par dossier clos supplémentaire, jusqu’à trois (4 dossiers au total).',
    motif: 'double', motifNom: 'Losange double', metal: 'or', preseance: 5, court: 'Engagement', agrafes: true,
    ruban: [['#7a2230', 26], ['#e8e6df', 10], ['#c9a227', 28], ['#e8e6df', 10], ['#7a2230', 26]],
    rubanTexte: 'Bordeaux et or — le poids d’un dossier mené à terme.',
    maxAttributions: 4, unite: ['dossier', 'm'], champObjet: 'Dossier', exempleObjet: 'Ex. Déménagement du bureau' },
  { id: 'transmission', num: 'DEC-05', nom: 'Médaille de la Transmission', serie: 'merite', serieLabel: 'Série B · Mérite',
    objet: 'Un savoir qui ne dépend plus d’une seule personne.',
    critere: 'Avoir transmis un savoir de façon durable : procédure rédigée, formation donnée, relève formée — avec une trace qu’un tiers peut réutiliser sans l’auteur.',
    seuil: 'La trace existe et a servi au moins une fois à quelqu’un d’autre. Expliquer de vive voix, sans trace, ne suffit pas.',
    cumul: 'Unique. Renouvellement possible après 5 ans pour une transmission d’un autre domaine ; la barrette reste unique au plastron, sans losange.',
    motif: 'transmission', motifNom: 'Losange évidé à point', metal: 'argent', preseance: 7, court: 'Transmission',
    ruban: [['#26354d', 28], ['#c9a227', 8], ['#e8e6df', 28], ['#c9a227', 8], ['#26354d', 28]],
    rubanTexte: 'Bleu nuit fileté d’or — le savoir qui passe d’une main à l’autre.',
    delaiRenouvellementAns: 5, unite: ['transmission', 'f'], champObjet: 'Domaine', exempleObjet: 'Ex. Comptabilité du ménage' },
  { id: 'entraide', num: 'DEC-06', nom: 'Médaille de l’Entraide', serie: 'merite', serieLabel: 'Série B · Mérite',
    objet: 'L’intervention qui a changé l’issue d’une mauvaise journée — ou d’une crise.',
    critere: 'Intervention décisive lors d’une situation difficile : urgence, imprévu majeur, crise — là où l’absence d’aide aurait eu un coût réel et identifiable.',
    seuil: 'La situation et le coût évité sont décrits au registre. L’aide ordinaire du quotidien relève du Service rendu (DEC-03), pas de l’Entraide.',
    cumul: 'Unique par événement, attribuable pour des événements distincts : un losange or par événement supplémentaire, jusqu’à trois (4 événements au total).',
    motif: 'entraide', motifNom: 'Deux pointes affrontées', metal: 'or', preseance: 6, court: 'Entraide', agrafes: true,
    ruban: [['#c9862b', 24], ['#e8e6df', 16], ['#7a2230', 20], ['#e8e6df', 16], ['#c9862b', 24]],
    rubanTexte: 'Ocre et bordeaux — l’urgence, puis le retour au calme.',
    maxAttributions: 4, unite: ['événement', 'm'], champObjet: 'Événement', exempleObjet: 'Ex. Dégât d’eau de février' },
  { id: 'confiance', num: 'DEC-07', nom: 'Médaille de la Confiance', serie: 'confiance', serieLabel: 'Série C · Confiance',
    objet: 'Une responsabilité sensible, confiée et honorée dans la durée.',
    critere: 'Avoir reçu et honoré une responsabilité sensible — accès, argent, enfants, information confidentielle — sur une période probante, sans aucun manquement.',
    seuil: 'Période minimale de 12 mois dans la responsabilité. Attribution consignée au registre, sans que le contenu sensible y soit jamais décrit : le fait justificatif nomme la nature de la responsabilité et la période, jamais son contenu.',
    cumul: 'Échelon unique. Ne se cumule pas, ne se compare pas : elle atteste un lien, pas un classement.',
    motif: 'confiance', motifNom: 'Anneau à losange', metal: 'argent', preseance: 2, court: 'Confiance',
    ruban: [['#26241f', 24], ['#8d939e', 12], ['#274d4f', 28], ['#8d939e', 12], ['#26241f', 24]],
    rubanTexte: 'Bleu pétrole profond entre charbon et argent — ce qui se confie ne se montre pas.',
    moisMinimum: 12, maxAttributions: 1,
    champPeriode: 'Début de la responsabilité', rappel: 'Nommer la nature de la responsabilité et la période — jamais son contenu.' },
  { id: 'centre', num: 'DEC-08', nom: 'Distinction du Centre', serie: 'confiance', serieLabel: 'Série C · Confiance',
    objet: 'La contribution après laquelle le cercle ne fonctionne plus comme avant.',
    critere: 'Contribution exceptionnelle qui change durablement le fonctionnement du cercle : pas un effort remarquable, un avant et un après.',
    seuil: 'Au plus une attribution par année civile, et elle peut ne pas être décernée. Décision motivée par écrit au registre, sans exception.',
    cumul: 'Échelon unique, non cumulable. La plus haute distinction du jeu : elle ouvre l’ordre de préséance.',
    motif: 'centre', motifNom: 'Disque à losange évidé (niveau 20)', metal: 'or', preseance: 1, court: 'Centre', plaque: true,
    ruban: [['#26241f', 18], ['#c9a227', 64], ['#26241f', 18]],
    rubanTexte: 'Or plein entre deux bandes charbon — les couleurs du niveau 20, reprises telles quelles.',
    maxAttributions: 1, maxParAnnee: 1,
    rappel: 'Décision motivée : le fait justificatif décrit l’avant et l’après.' },
  // ---- v3 : DEC-09 à DEC-12 ----
  { id: 'vigilance', num: 'DEC-09', nom: 'Croix de la Vigilance', serie: 'merite', serieLabel: 'Série B · Mérite', forme: 'croix',
    objet: 'Le danger vu avant l’incident.',
    critere: 'Prévention documentée : un danger repéré, signalé et corrigé avant qu’il cause un incident — ou une année complète d’inspections de sécurité complétées sans omission.',
    seuil: 'Le danger et sa correction sont décrits au registre avec leurs dates ; pour la voie annuelle, le registre d’inspections fait foi.',
    cumul: 'Deux voies : fait ponctuel ou année d’inspections. Un losange argent par attribution supplémentaire, toutes voies confondues, jusqu’à trois ; à la 5e, les trois losanges argent sont remplacés par un losange or. Plafond atteint ensuite.',
    port: 'Croix au cou (sautoir court) aux occasions formelles ; barrette au quotidien. Le ruban du sautoir et la barrette portent les mêmes couleurs, dans le même ordre.',
    motif: 'vigilance', motifNom: 'Croix pattée, anneau et point', metal: 'argent', preseance: 3, court: 'Vigilance',
    ruban: [['#26241f', 18], ['#d9a521', 20], ['#26241f', 24], ['#d9a521', 20], ['#26241f', 18]],
    rubanTexte: 'Charbon et jaune vigilance — le danger signalé avant qu’il devienne un incident. Mêmes couleurs au sautoir et à la barrette.',
    specs: 'Croix 40 × 40 mm · argent · ruban de cou 25 mm · barrette 36 × 10 mm · motif : croix pattée, anneau et point',
    moisMinimum: 12, maxAttributions: 5, unite: ['attribution', 'f'], deuxVoies: true,
    champPeriode: 'Début de la période de 12 mois', champObjet: 'Référence du danger', objetFacultatif: true, exempleObjet: 'Ex. Garde-corps de l’escalier arrière',
    rappelAnnuel: 'Année complète d’inspections complétées sans omission — le registre d’inspections fait foi.',
    rappel: 'Le danger, sa signalisation et sa correction sont décrits au fait justificatif, avec leurs dates.' },
  { id: 'initiative', num: 'DEC-10', nom: 'Croix de l’Initiative', serie: 'merite', serieLabel: 'Série B · Mérite', forme: 'croix',
    objet: 'Ce qui n’existait pas, et qui existe parce que quelqu’un l’a commencé.',
    critere: 'Initiative prise sans mandat, ayant produit un résultat durable et vérifiable : outil, processus, économie, service nouveau.',
    seuil: 'Le résultat est en service ou constaté, avec sa date. Une idée sans suite ne suffit pas.',
    cumul: 'Unique par initiative, attribuable pour des initiatives distinctes : un losange or par initiative supplémentaire, jusqu’à trois (4 initiatives au total). Chaque initiative donne aussi une agrafe nominative sur le ruban de la croix.',
    port: 'Croix au cou (sautoir court) aux occasions formelles ; barrette au quotidien. Mêmes couleurs au sautoir et à la barrette.',
    motif: 'initiative', motifNom: 'Croix de sautoir, losange plein', metal: 'or', preseance: 4, court: 'Initiative', agrafes: true,
    ruban: [['#7a2230', 24], ['#c9a227', 14], ['#26354d', 24], ['#c9a227', 14], ['#7a2230', 24]],
    rubanTexte: 'Bordeaux et bleu nuit filetés d’or — le point de départ et l’horizon. Mêmes couleurs au sautoir et à la barrette.',
    specs: 'Croix 40 × 40 mm · or · ruban de cou 25 mm · barrette 36 × 10 mm · motif : croix de sautoir, losange plein',
    maxAttributions: 4, unite: ['initiative', 'f'], champObjet: 'Initiative', exempleObjet: 'Ex. Nouveau tableau de suivi' },
  { id: 'commemorative', num: 'DEC-11', nom: 'Médaille commémorative du cercle', serie: 'collectif', serieLabel: 'Série D · Commémoration et collectif',
    objet: 'Être là quand le cercle a franchi une étape.',
    critere: 'Présence active attestée à un événement fondateur ou anniversaire du cercle : lancement, jubilé, étape majeure déclarée par le Centre.',
    seuil: 'L’événement est déclaré au registre avec sa date ; la liste des présents fait foi.',
    cumul: 'Une attribution par événement, sans plafond d’événements. Sur la médaille, une agrafe nominative par événement ; sur la barrette, un losange bronze par événement supplémentaire, jusqu’à trois.',
    port: 'Médaille aux occasions formelles ; barrette au quotidien. Elle ferme l’ordre de préséance, après la Présence.',
    motif: 'commemo', motifNom: 'Anneau et losange évidé', metal: 'bronze', preseance: 11, court: 'Commémorative', agrafes: true,
    ruban: [['#26354d', 30], ['#c9a227', 10], ['#e8e6df', 20], ['#c9a227', 10], ['#26354d', 30]],
    rubanTexte: 'Bleu nuit et blanc filetés d’or — les couleurs d’une étape franchie ensemble.',
    unite: ['événement', 'm'], champObjet: 'Événement', exempleObjet: 'Ex. Lancement du cercle',
    rappel: 'L’événement doit avoir été déclaré par le Centre ; la liste des présents fait foi.' },
  { id: 'fourragere', num: 'DEC-12', nom: 'Fourragère d’équipe', serie: 'collectif', serieLabel: 'Série D · Commémoration et collectif', forme: 'fourragere',
    objet: 'Ce qu’aucun membre n’aurait fait seul.',
    critere: 'Accomplissement collectif documenté d’une équipe définie : projet livré ensemble, crise traversée ensemble.',
    seuil: 'L’équipe, le fait et la date sont décrits au registre ; chaque membre reçoit sa propre attribution numérotée, pour le même fait.',
    cumul: 'Unique par accomplissement ; un deuxième accomplissement ajoute une torsade au cordon, jusqu’à trois.',
    port: 'Cordon tressé porté à l’épaule gauche, hors plastron. Pas de barrette : port formel seulement.',
    motif: '', motifNom: 'Cordon tressé', metal: 'or', preseance: 99, court: 'Fourragère', horsPlastron: true, collectif: true,
    ruban: [['#c9a227', 50], ['#26354d', 50]],
    rubanTexte: 'Tresse or et ardoise, ferrets en métal doré aux extrémités des brins pendants.',
    specs: 'Cordon tressé, longueur ~60 cm · ferrets métal doré · port : épaule gauche',
    maxAttributions: 3, unite: ['accomplissement', 'm'], champObjet: 'Accomplissement', exempleObjet: 'Ex. Projet livré ensemble',
    rappel: 'Une attribution numérotée par membre, pour le même fait.' },
];
// Port et fiche technique par défaut (médailles DEC-01 à DEC-08).
DECORATIONS.forEach(d => {
  d.forme = d.forme || 'medaille';
  d.port = d.port || (d.plaque ? 'Médaille aux occasions formelles, avec la plaque du Centre à la poitrine gauche aux occasions solennelles ; barrette au quotidien.'
    : 'Médaille aux occasions formelles ; barrette au quotidien.');
  d.specs = d.specs || `Médaille Ø 36 mm · ${d.metal}${['DEC-01', 'DEC-03'].includes(d.num) ? ' (puis selon l’échelon)' : ''} · ruban 32 mm · barrette 36 × 10 mm · motif : ${d.motifNom.toLowerCase()}${d.plaque ? ' · plaque Ø 70 mm' : ''}`;
});
export const deco = num => DECORATIONS.find(d => d.num === num || d.id === num) || null;
// Ordre de préséance du plastron (DEC-12, hors plastron, n’y figure pas).
export const PRESEANCE = DECORATIONS.filter(d => !d.horsPlastron).sort((a, b) => a.preseance - b.preseance).map(d => d.num);
// Ordre d’affichage complet (export, impression) : préséance, puis la fourragère.
export const ORDRE_COMPLET = [...PRESEANCE, ...DECORATIONS.filter(d => d.horsPlastron).map(d => d.num)];

// Insignes de fonction (aiguillettes) : modèles et filières. Couleurs déduites du modèle et de la filière, jamais libres.
export const MODELES_INSIGNE = { centre: 'Centre', delegation: 'Délégation' };
export const FILIERES = { execution: 'exécution', direction: 'direction' };
export const libInsigne = (modele, filiere) => modele === 'centre' ? 'Aiguillette du Centre' : `Aiguillette de délégation — ${FILIERES[filiere] || '?'}`;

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
    case 'DEC-02': case 'DEC-09': return { metal: 'argent', losanges: n >= 5 ? ['or'] : repete('argent', n - 1), n };
    case 'DEC-10': return { metal: 'or', losanges: repete('or', Math.min(n - 1, 3)), n };
    case 'DEC-11': return { metal: 'bronze', losanges: repete('bronze', Math.min(n - 1, 3)), n };   // sans plafond d’événements
    case 'DEC-12': return { metal: 'or', losanges: [], torsades: Math.min(n, 3), n };                // torsades, pas de losange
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

// Plastron (v3) : décorations obtenues → rangées affichées, de haut en bas. Les rangées pleines prennent les pièces par
// préséance décroissante, par groupes de 3, affichées B — A — C (place d’honneur au centre). La rangée incomplète
// restante (1 ou 2 pièces, les plus basses en préséance) se place EN HAUT, centrée, en préséance simple.
// DEC-12 (fourragère) est hors plastron.
export function dispositionPlastron(nums) {
  const tries = [...new Set(nums)].filter(n => deco(n) && !deco(n).horsPlastron).sort((a, b) => deco(a).preseance - deco(b).preseance);
  const pleines = tries.length - tries.length % 3, rangees = [];
  if (pleines < tries.length) rangees.push(tries.slice(pleines));
  for (let i = 0; i < pleines; i += 3) { const r = tries.slice(i, i + 3); rangees.push([r[1], r[0], r[2]]); }
  return rangees;
}
// Agrafes nominatives d’une décoration (DEC-04, 06, 10, 11), dérivées des attributions non annulées : une par attribution,
// en ordre chronologique, texte = objet_reference, métal = celui du rang (losange du rang, ou métal de la pièce au rang 1).
export function agrafesDe(num, attributions) {
  const d = deco(num); if (!d?.agrafes) return [];
  return (attributions || []).filter(a => !a.annulee && a.decoration_num === num && a.objet_reference)
    .sort((a, b) => String(a.date_attribution).localeCompare(String(b.date_attribution)) || String(a.cree_le || '').localeCompare(String(b.cree_le || '')))
    .map((a, i) => { const e = etatPourRang(num, i + 1); return { texte: a.objet_reference, metal: e.losanges[e.losanges.length - 1] || e.metal }; });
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
  if (num === 'DEC-12') return t + ` — ${pluriel(apres.torsades, 'torsade')} au cordon`;
  if (avant && avant.metal !== apres.metal) t += ` — passage à l’échelon ${apres.metal} (${desc(apres)})`;
  else if (['DEC-02', 'DEC-09'].includes(num) && apres.n === 5) t += ' — losange or (remplace les 3 argent)';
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
    case 'DEC-04': case 'DEC-06': case 'DEC-10': case 'DEC-11': case 'DEC-12': {
      const DOUBLON = { 'DEC-04': 'Ce dossier a déjà valu la Médaille de l’Engagement à cette personne.',
        'DEC-06': 'Cet événement a déjà valu la Médaille de l’Entraide à cette personne.',
        'DEC-10': 'Cette initiative a déjà valu la Croix de l’Initiative à cette personne.',
        'DEC-11': 'Cet événement a déjà valu la Médaille commémorative du cercle à cette personne.',
        'DEC-12': 'Cet accomplissement a déjà valu la Fourragère d’équipe à cette personne.' };
      const PLAFOND = { 'DEC-04': `Plafond atteint : la Médaille de l’Engagement compte déjà ${d.maxAttributions} dossiers pour cette personne.`,
        'DEC-06': `Plafond atteint : la Médaille de l’Entraide compte déjà ${d.maxAttributions} événements pour cette personne.`,
        'DEC-10': `Plafond atteint : la Croix de l’Initiative compte déjà ${d.maxAttributions} initiatives pour cette personne.`,
        'DEC-12': `Plafond atteint : la Fourragère d’équipe compte déjà ${d.maxAttributions} accomplissements (${d.maxAttributions} torsades) pour cette personne.` };
      if (obj && mes.some(e => cleObjet(e.objet_reference) === cleObjet(obj))) r = regle(DOUBLON[d.num]);
      else if (d.maxAttributions && k >= d.maxAttributions) r = regle(PLAFOND[d.num]);   // DEC-11 : aucun plafond
      break;
    }
    case 'DEC-09':
      if (k >= d.maxAttributions) { r = regle(`Plafond atteint : la Croix de la Vigilance compte déjà ${d.maxAttributions} attributions pour cette personne.`); break; }
      if (!pd) break;   // voie ponctuelle : ni seuil ni chevauchement
      if (dt < ajouterMois(pd, d.moisMinimum)) { r = regle(`Seuil non atteint : l’année d’inspections commencée le ${pd} se termine le ${ajouterMois(pd, d.moisMinimum)}.`); break; }
      for (const e of mes.filter(e => e.periode_debut)) {
        const finE = ajouterMois(e.periode_debut, d.moisMinimum);
        if (pd < finE && e.periode_debut < ajouterMois(pd, d.moisMinimum)) { r = regle(`Chevauchement : cette année d’inspections chevauche celle commencée le ${e.periode_debut} (elle se termine le ${finE}).`); break; }
      }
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
  if (d.deuxVoies) { if (n.voie === 'annuelle' && !pd) return champ(`${d.champPeriode} : champ obligatoire en voie annuelle (année d’inspections).`); }
  else if (d.champPeriode && !pd) return champ(`${d.champPeriode} : champ obligatoire pour la ${d.nom}.`);
  if (d.num === 'DEC-01' && !n.echelon) return champ('L’échelon (bronze, argent ou or) est obligatoire pour la Médaille de la Présence.');
  if (d.champObjet && !d.objetFacultatif && !obj) return champ(`${d.champObjet} : champ obligatoire pour la ${d.nom}.`);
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
    case 'commemo': return `<circle r="14" fill="none" stroke="${m}" stroke-width="3.4"/><polygon points="0,-8 6,0 0,8 -6,0" fill="none" stroke="${m}" stroke-width="2.6"/>`;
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

// Texte coupé proprement : jamais de débordement ni de retour à la ligne, ellipse « … » si trop long.
export const tronquer = (t, n) => { t = String(t ?? '').trim(); return t.length <= n ? t : t.slice(0, Math.max(1, n - 1)).trimEnd() + '…'; };
// Agrafes empilées sur le ruban d’une pièce formelle, en ordre chronologique, entre y0 et y1. largeurA(y) = largeur utile
// du ruban à la hauteur y (constante pour la médaille, décroissante pour le ruban de cou des croix).
function agrafesRubanSVG(agrafes, y0, y1, largeurA) {
  const k = (agrafes || []).length; if (!k) return '';
  const pas = Math.min(9, (y1 - y0) / k), h = Math.max(2.6, Math.min(6.5, pas - 1.4));
  return agrafes.map((a, i) => {
    const y = +(y0 + i * pas).toFixed(2), w = Math.min(44, largeurA(y + h) - 4), m = METAUX[a.metal] || METAUX.or;
    const fs = +Math.min(4.2, h * 0.68).toFixed(2), nb = Math.max(3, Math.floor((w - 3) / (fs * 0.62 + 0.3)));
    return `<g><title>${escA(a.texte)}</title><rect x="${(60 - w / 2).toFixed(2)}" y="${y}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.8" fill="${m.fill}" stroke="${m.bord}" stroke-width="0.5"/>
      <text x="60" y="${(y + h / 2).toFixed(2)}" dominant-baseline="central" text-anchor="middle" font-family="ui-monospace, Consolas, monospace" font-size="${fs}" font-weight="600" letter-spacing="0.3" fill="${CHARBON}">${escA(tronquer(a.texte, nb))}</text></g>`;
  }).join('');
}

// Médaille : viewBox 120 × 170. Ruban (34,2)–(86,2) en pointe inversée jusqu’à y 96 (pointe en (60,88)), anneau, médaillon.
// agrafes : [{ texte, metal }] (agrafesDe), empilées sur le ruban sous les losanges — pièce formelle seulement.
export function medailleSVG(d, etat, largeur = 84, agrafes = []) {
  d = typeof d === 'string' ? deco(d) : d; if (!d) return '';
  const e = etatDe(d, etat), met = METAUX[e.metal], id = nouvelId();
  const forme = '34,2 86,2 86,96 60,88 34,96';
  // Losanges : même taille physique que sur la barrette (ruban de 32 mm sur 52 unités, barrette de 36 mm sur 144).
  return `<svg class="medaille" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 170" width="${largeur}" height="${Math.round(largeur * 170 / 120)}" role="img" aria-label="${escA(ariaPiece('Médaille', d, e) + ariaAgrafes(agrafes))}">
    <defs><clipPath id="${id}"><polygon points="${forme}"/></clipPath></defs>
    <g clip-path="url(#${id})">${bandesSVG(d.ruban, 34, 2, 52, 96)}<polygon points="50,2 70,2 60,88" fill="rgba(0,0,0,.16)"/></g>
    <polygon points="${forme}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1"/>
    ${losangesSVG(e.losanges, 60, 30, 3, 4.6, 8.5, 0.6)}
    ${agrafesRubanSVG(agrafes, 40, 82, () => 52)}
    <circle cx="60" cy="99" r="5.5" fill="none" stroke="${met.bord}" stroke-width="3"/>
    <circle cx="60" cy="132" r="31" fill="${met.fill}" stroke="${met.bord}" stroke-width="1.6"/>
    <circle cx="60" cy="132" r="25.5" fill="${CHARBON}" stroke="${met.fill}" stroke-opacity=".65" stroke-width="1.2"/>
    <g transform="translate(60,132)">${motifSVG(d.motif, met.fill)}</g>
  </svg>`;
}

// Barrette : viewBox 144 × 40, coins arrondis (4), bandes du ruban, contour sombre et liseré clair; losanges centrés.
export function barretteSVG(d, etat, largeur = 108) {
  d = typeof d === 'string' ? deco(d) : d; if (!d || d.forme === 'fourragere') return '';   // la fourragère n’a pas de barrette
  const e = etatDe(d, etat), id = nouvelId();
  return `<svg class="barrette" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 40" width="${largeur}" height="${Math.round(largeur * 40 / 144)}" role="img" aria-label="${escA(ariaPiece('Barrette', d, e))}">
    <defs><clipPath id="${id}"><rect x="1" y="1" width="142" height="38" rx="4"/></clipPath></defs>
    <g clip-path="url(#${id})">${bandesSVG(d.ruban, 1, 1, 142, 38)}</g>
    <rect x="2.6" y="2.6" width="138.8" height="34.8" rx="2.8" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="1"/>
    <rect x="1" y="1" width="142" height="38" rx="4" fill="none" stroke="rgba(0,0,0,.4)" stroke-width="1.6"/>
    ${losangesSVG(e.losanges, 72, 20, 6.5, 10, 19, 1.4)}
  </svg>`;
}
const ariaAgrafes = ag => ag?.length ? `, ${ag.length > 1 ? ag.length + ' agrafes' : 'agrafe'} : ${ag.map(a => a.texte).join(', ')}` : '';

// Croix au cou (DEC-09, DEC-10) : viewBox 120 × 170. Ruban de cou (sautoir court) en trapèze (28,0)–(92,0)–(70,86)–(50,86),
// mêmes bandes que la barrette mais en HORIZONTAL (lues de haut en bas); anneau en (60,90); croix centrée en (60,124).
// Losanges (cumul) et agrafes sur le ruban de cou, comme sur la médaille.
export function croixSVG(d, etat, largeur = 94, agrafes = []) {
  d = typeof d === 'string' ? deco(d) : d; if (!d) return '';
  const e = etatDe(d, etat), met = METAUX[e.metal], id = nouvelId(), forme = '28,0 92,0 70,86 50,86';
  let y = 0, bandes = '';
  for (const [col, pct] of d.ruban) { const h = 86 * pct / 100; bandes += `<rect x="28" y="${y.toFixed(2)}" width="64" height="${(h + 0.05).toFixed(2)}" fill="${col}"/>`; y += h; }
  const croix = d.motif === 'initiative'
    ? `<rect x="-27" y="-5.5" width="54" height="11" fill="${met.fill}" stroke="${met.bord}" stroke-width="1.2" transform="rotate(45)"/>
       <rect x="-27" y="-5.5" width="54" height="11" fill="${met.fill}" stroke="${met.bord}" stroke-width="1.2" transform="rotate(-45)"/>
       <polygon points="0,-11 8,0 0,11 -8,0" fill="${met.fill}" stroke="${met.bord}" stroke-width="1.6"/>`
    : ['-6,-8 6,-8 10,-27 -10,-27', '-10,27 10,27 6,8 -6,8', '-8,-6 -8,6 -27,10 -27,-10', '8,-6 8,6 27,10 27,-10']
        .map(p => `<polygon points="${p}" fill="${met.fill}" stroke="${met.bord}" stroke-width="1.3" stroke-linejoin="round"/>`).join('')
      + `<circle r="8.5" fill="${CHARBON}" stroke="${met.fill}" stroke-width="2.4"/><circle r="2.6" fill="${met.fill}"/>`;
  return `<svg class="croix" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 170" width="${largeur}" height="${Math.round(largeur * 170 / 120)}" role="img" aria-label="${escA(ariaPiece('Croix au cou', d, e) + ariaAgrafes(agrafes))}">
    <defs><clipPath id="${id}"><polygon points="${forme}"/></clipPath></defs>
    <g clip-path="url(#${id})">${bandes}</g>
    <polygon points="${forme}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1"/>
    ${losangesSVG(e.losanges, 60, 20, 3, 4.6, 8.5, 0.6)}
    ${agrafesRubanSVG(agrafes, 30, 80, yy => 64 - 44 * yy / 86)}
    <circle cx="60" cy="90" r="4.5" fill="none" stroke="${met.bord}" stroke-width="2.6"/>
    <g transform="translate(60,124)">${croix}</g>
  </svg>`;
}

// Plaque du Centre (3e format de DEC-08, affichage seulement) : disque or rayonnant, 8 rayons courts en losanges.
export function plaqueSVG(largeur = 150) {
  const or = METAUX.or;
  const rayons = Array.from({ length: 8 }, (_, i) => `<polygon points="0,-47 6.5,-31 0,-26 -6.5,-31" fill="${or.fill}" stroke="${or.bord}" stroke-width="1" transform="rotate(${i * 45})"/>`).join('');
  return `<svg class="plaque" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="${largeur}" height="${largeur}" role="img" aria-label="Plaque du Centre — disque or rayonnant, losange évidé au centre">
    <g transform="translate(60,60)">${rayons}
      <circle r="26" fill="${or.fill}" stroke="${or.bord}" stroke-width="1.6"/><circle r="19" fill="${CHARBON}"/>
      <polygon points="0,-10.5 7.5,0 0,10.5 -7.5,0" fill="none" stroke="${or.fill}" stroke-width="2.4"/></g>
  </svg>`;
}

// Tresse : deux passages de trait pointillé, le second décalé (technique commune à la fourragère et aux aiguillettes).
const tresse = (geo, c1, c2, ep, dash, decal, op) =>
  `<${geo} fill="none" stroke="${c1}" stroke-width="${ep}" stroke-dasharray="${dash}" stroke-linecap="butt"/>` +
  (c2 ? `<${geo} fill="none" stroke="${c2}" stroke-width="${ep}" stroke-dasharray="${dash}" stroke-dashoffset="${decal}" opacity="${op}"/>` : '');
const ferret = (xb, fw, met) => `<rect x="${xb - fw / 2}" y="146" width="${fw}" height="9" fill="${met.fill}" stroke="${met.bord}" stroke-width="1"/>
  <polygon points="${xb - fw / 2},155 ${xb + fw / 2},155 ${xb},172" fill="${met.fill}" stroke="${met.bord}" stroke-width="1"/>`;

// Fourragère d’équipe (DEC-12) : cordon or et ardoise, épaule gauche. etat.torsades (1 à 3, depuis etatDecoration) :
// chaque accomplissement supplémentaire ajoute un brin à la boucle (boucle intérieure) et un brin pendant.
export function fourragereSVG(etat, largeur = 150) {
  const t = Math.max(1, Math.min(3, etat?.torsades || 1)), OR = '#c9a227', ARD = '#26354d', met = METAUX.or;
  const boucle = 'path d="M75 10 C44 10 33 38 39 64 C44 86 59 98 75 98 C91 98 106 86 111 64 C117 38 106 10 75 10 Z"';
  let s = '';
  for (let i = 0; i < t; i++) {
    const k = [1, 0.8, 0.62][i];
    s += `<g transform="translate(75,54) scale(${k}) translate(-75,-54)">${tresse(boucle, OR, ARD, 11, '10 6', 8, 0.85)}</g>`;
  }
  const nb = t + 1, haut = [63, 87], bas = [59, 91], fw = nb > 2 ? 8 : 10;
  const xs = (a, b) => Array.from({ length: nb }, (_, i) => +(a + (b - a) * i / (nb - 1)).toFixed(2));
  const xh = xs(...haut), xb = xs(...bas);
  xh.forEach((x, i) => { s += tresse(`line x1="${x}" y1="96" x2="${xb[i]}" y2="146"`, OR, ARD, 8, '8 5', 6.5, 0.8); });
  xb.forEach(x => { s += ferret(x, fw, met); });
  return `<svg class="fourragere" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 190" width="${largeur}" height="${Math.round(largeur * 190 / 150)}" role="img" aria-label="Fourragère d’équipe — cordon tressé or et ardoise, porté à l’épaule gauche${t > 1 ? `, ${t} torsades` : ''}">${s}</svg>`;
}

// Aiguillette (insigne de fonction, épaule droite). Couleurs DÉDUITES du modèle et de la filière, jamais passées librement :
// centre → or, double torsade · délégation exécution → argent · délégation direction → or.
export function aiguilletteSVG(modele, filiere, largeur = 128) {
  const met = modele === 'delegation' && filiere === 'execution' ? METAUX.argent : METAUX.or;
  const [c1, c2] = [met.fill, met.bord];
  let s = tresse('path d="M36 84 C36 28 104 28 104 84"', c1, c2, 11, '9 6', 7.5, 0.75);
  if (modele === 'centre') s += tresse('path d="M46 84 C46 42 94 42 94 84"', c1, c2, 9, '9 6', 7.5, 0.75);   // double torsade
  s += tresse('line x1="54" y1="84" x2="50" y2="140"', c1, null, 8, '8 5') + tresse('line x1="86" y1="84" x2="90" y2="140"', c1, null, 8, '8 5');
  s += `<circle cx="70" cy="86" r="6" fill="${met.fill}" stroke="${met.bord}" stroke-width="1"/>`;
  s += [[45, 50], [85, 90]].map(([x, p]) => `<rect x="${x}" y="140" width="10" height="9" fill="${met.fill}" stroke="${met.bord}" stroke-width="1"/>
    <polygon points="${x},149 ${x + 10},149 ${p},166" fill="${met.fill}" stroke="${met.bord}" stroke-width="1"/>`).join('');
  const aria = modele === 'centre' ? 'Aiguillette du Centre — or, double torsade'
    : `Aiguillette de délégation — ${met.nom}, délégation ${filiere === 'execution' ? 'd’exécution' : 'de direction'}`;
  return `<svg class="aiguillette" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 190" width="${largeur}" height="${Math.round(largeur * 190 / 140)}" role="img" aria-label="${escA(aria)}">${s}</svg>`;
}

// Agrafe nominative seule (catalogue, formes associées) : barrette de métal 32 × 5 mm sur un ruban vertical.
export function agrafeSVG(texte, metal = 'or', ruban = DECORATIONS[3].ruban, largeur = 170) {
  const m = METAUX[metal] || METAUX.or;
  return `<svg class="agrafe" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 170 96" width="${largeur}" height="${Math.round(largeur * 96 / 170)}" role="img" aria-label="${escA('Agrafe nominative — « ' + texte + ' »')}">
    ${bandesSVG(ruban, 45, 0, 80, 96)}
    <rect x="24" y="39" width="122" height="18" rx="2" fill="${m.fill}" stroke="${m.bord}" stroke-width="1.4"/>
    <rect x="26" y="41" width="118" height="14" rx="1.2" fill="none" stroke="rgba(0,0,0,.18)" stroke-width="1"/>
    <text x="85" y="48.5" dominant-baseline="central" text-anchor="middle" font-family="ui-monospace, Consolas, monospace" font-size="12.5" font-weight="600" letter-spacing="3" fill="${CHARBON}">${escA(tronquer(texte, 10))}</text>
  </svg>`;
}

// Pièce formelle selon la forme : médaille, croix au cou ou fourragère.
export function pieceFormelleSVG(d, etat, largeur = 92, agrafes = []) {
  d = typeof d === 'string' ? deco(d) : d; if (!d) return '';
  if (d.forme === 'croix') return croixSVG(d, etat, largeur, agrafes);
  if (d.forme === 'fourragere') return fourragereSVG(etat, Math.round(largeur * 1.15));
  return medailleSVG(d, etat, largeur, agrafes);
}

// Médailles montées (montage de cour, vue « Formel » de la fiche personne) — affichage seulement.
// pieces : [{ num, etat, agrafes }] déjà triées par préséance (PRESEANCE), la plus haute à gauche.
// Composition dans le repère de la médaille (viewBox 120 × 170) : un ruban = 52 unités = 32 mm.
//   · barrette de support derrière le haut des rubans ; rubans CONTIGUS pleine hauteur (bandesSVG, proportions de DECORATIONS),
//     filet de 1 px (non mis à l’échelle) entre deux rubans ; losanges (losangesSVG) et agrafes (agrafesRubanSVG) en haut du ruban ;
//   · barre de suspension au métal de la pièce sous chaque ruban ;
//   · pendentif = la pièce dessinée par medailleSVG() / croixSVG(), recadrée sous son ruban (clipPath : anneau + pièce),
//     agrandie de MONTAGE_ECHELLE pour que le pas (= largeur d’un ruban) recouvre ≈ 37 % du diamètre de la voisine ;
//   · bords inférieurs alignés sur une ligne de base commune : les croix, plus courtes, pendent plus bas (maillon allongé) ;
//   · empilement : pendentifs dessinés de droite à gauche, la plus haute préséance par-dessus. Losanges et agrafes restent
//     au-dessus de la zone des pendentifs : jamais recouverts.
// Métal, losanges et agrafes viennent de l’état (etatDecoration / agrafesDe) : rien n’est recalculé ici.
const MONTAGE_RUBAN = 52, MONTAGE_ECHELLE = 1.33, MONTAGE_MARGE = 18;   // marge : le médaillon déborde de son ruban de ≈ 15 unités
export const MONTAGE_CHEVAUCHEMENT = Math.round((1 - MONTAGE_RUBAN / (62 * MONTAGE_ECHELLE)) * 100);   // ≈ 37 % (médaille Ø 62 unités)
export function montageSVG(pieces, pxParRuban = 50) {
  const l = (pieces || []).map(p => ({ ...p, d: deco(p.num) })).filter(p => p.d && !p.d.horsPlastron);
  if (!l.length) return '';
  const R = MONTAGE_RUBAN, k = MONTAGE_ECHELLE, M = MONTAGE_MARGE, n = l.length;
  const HAUT_RUBAN = 4, BAS_RUBAN = 112, BARRE = 96;                   // rubans de y 4 à 112 ; barres de suspension 96–100
  const BASE = 100 + (163 - 92) * k;                                    // ligne de base : bas de la médaille (y 163 de son repère)
  const W = n * R + 2 * M, H = Math.ceil(BASE + 4);
  const axe = i => M + i * R + R / 2;
  const id = nouvelId();
  let rubans = '', filets = '', haut = '', barres = '', pendentifs = '', defs = '';
  const libelles = [];
  l.forEach((p, i) => {
    const e = etatDe(p.d, p.etat), met = METAUX[e.metal] || METAUX.or, x = M + i * R, cx = axe(i);
    rubans += bandesSVG(p.d.ruban, x, HAUT_RUBAN, R, BAS_RUBAN - HAUT_RUBAN);
    if (i) filets += `<line x1="${x}" y1="${HAUT_RUBAN}" x2="${x}" y2="${BAS_RUBAN}" stroke="rgba(0,0,0,.35)" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    haut += losangesSVG(e.losanges, cx, 32, 3, 4.6, 8.5, 0.6)
      + (p.agrafes?.length ? `<g transform="translate(${cx - 60},2)">${agrafesRubanSVG(p.agrafes, 40, 82, () => 52)}</g>` : '');
    barres += `<rect x="${x + 1.5}" y="${BARRE}" width="${R - 3}" height="4" rx="1" fill="${met.fill}" stroke="${met.bord}" stroke-width="0.8"/>`;
    // Pièce existante, dessinée à 120 × 170 (unités du repère), puis recadrée et suspendue.
    const croix = p.d.forme === 'croix';
    let svg = croix ? croixSVG(p.d, p.etat, 120, p.agrafes || []) : medailleSVG(p.d, p.etat, 120, p.agrafes || []);
    const lib = (svg.match(/aria-label="([^"]*)"/) || [, ''])[1];
    libelles.push(lib);
    svg = svg.replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true" focusable="false"');
    const clip = `${id}c${i}`;
    if (croix) {
      // Croix : anneau en (60,90), bas de la croix : 147 (Initiative, bras en X) ou 151 (Vigilance).
      const bas = p.d.motif === 'initiative' ? 147 : 151, hautAnneau = 86.3;
      const y0 = BASE - (bas - hautAnneau) * k;                         // haut de l’anneau, une fois la croix alignée en bas
      defs += `<clipPath id="${clip}"><rect x="0" y="${hautAnneau}" width="120" height="${170 - hautAnneau}"/></clipPath>`;
      barres += `<rect x="${cx - 1.6}" y="${BARRE + 4}" width="3.2" height="${(y0 - BARRE - 3).toFixed(2)}" fill="${met.fill}" stroke="${met.bord}" stroke-width="0.6"/>`;
      pendentifs = `<g><title>${escA(p.d.num + ' — ' + p.d.nom)}</title><g transform="translate(${cx},${BASE.toFixed(2)}) scale(${k}) translate(-60,-${bas})"><g clip-path="url(#${clip})">${svg}</g></g></g>` + pendentifs;
    } else {
      // Médaille : anneau en (60,99) ; on garde l’anneau (sous la pointe du ruban) et le médaillon, pas le ruban trapèze.
      defs += `<clipPath id="${clip}"><rect x="52" y="91.5" width="16" height="4.6"/><rect x="0" y="96" width="120" height="74"/></clipPath>`;
      pendentifs = `<g><title>${escA(p.d.num + ' — ' + p.d.nom)}</title><g transform="translate(${cx},100) scale(${k}) translate(-60,-92)"><g clip-path="url(#${clip})">${svg}</g></g></g>` + pendentifs;
    }
  });
  // Ordre DOM = de droite à gauche pour l’empilement ; l’ordre de lecture (préséance) est porté par le libellé d’ensemble.
  const aria = `Médailles montées — ${n} pièce${n > 1 ? 's' : ''}, en ordre de préséance : ${libelles.join(' ; ')}`;
  const largeur = Math.round(W * pxParRuban / R);
  return `<svg class="montage" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${largeur}" height="${Math.round(largeur * H / W)}" role="img" aria-label="${escA(aria)}">
    <defs>${defs}</defs>
    <rect x="${M - 3}" y="0" width="${n * R + 6}" height="9" rx="1.5" fill="#34322c" stroke="#121110" stroke-width="1"/>
    ${rubans}${filets}
    <rect x="${M}" y="${HAUT_RUBAN}" width="${n * R}" height="${BAS_RUBAN - HAUT_RUBAN}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1" vector-effect="non-scaling-stroke"/>
    ${barres}${haut}${pendentifs}
  </svg>`;
}
// Montage responsive : une rangée sur écran large ; sous le seuil (≈ 30 px par ruban, cf. styles.css), rangées montées de
// 5 pièces au plus, en préséance conservée (chaque rangée est un montage complet). La plaque du Centre est à part.
export const MONTAGE_PAR_RANGEE = 5;
export function montageHTML(pieces, plaque = false) {
  const l = (pieces || []).filter(p => deco(p.num) && !deco(p.num).horsPlastron);
  if (!l.length) return '';
  const n = l.length, rangees = [];
  for (let i = 0; i < n; i += MONTAGE_PAR_RANGEE) rangees.push(l.slice(i, i + MONTAGE_PAR_RANGEE));
  const pl = plaque ? `<figure class="montage-plaque">${plaqueSVG(84)}<figcaption>Plaque du Centre — tenue solennelle</figcaption></figure>` : '';
  return `<div class="deco-ecrin deco-montage">${pl}
    <div class="montage-une n${n}">${montageSVG(l)}</div>
    ${n > MONTAGE_PAR_RANGEE ? `<div class="montage-replie n${n}">${rangees.map(r => montageSVG(r)).join('')}</div>` : ''}
  </div>`;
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
  // v3 : « Formel » remplace « Médailles » (médailles, croix, plaque, fourragère, aiguillettes).
  const FORMATS = [['deux', 'Les deux'], ['formel', 'Formel'], ['barrettes', 'Barrettes']];
  let format = 'deux';
  try { format = localStorage.getItem('orbite-deco-format') || 'deux'; } catch { }
  if (format === 'medailles') format = 'formel';
  if (!FORMATS.some(([k]) => k === format)) format = 'deux';
  const choisirFormat = f => { format = f; try { localStorage.setItem('orbite-deco-format', f); } catch { } };
  const voitMedaille = () => format !== 'barrettes', voitBarrette = () => format !== 'formel';
  const NOTE_SANS_BARRETTE = 'La fourragère et les aiguillettes n’ont pas d’équivalent en barrette — port formel seulement.';

  // Insignes de fonction (table insignes_fonction, migration 20261205_decorations_v3.sql). Absente → null.
  const insignesActifs = () => Array.isArray(S.insignes);
  const insignes = () => S.insignes || [];
  const MSG_MIGRATION_V3 = 'Les insignes de fonction et les décorations DEC-09 à DEC-12 demandent la migration <code>20261205_decorations_v3.sql</code>. Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.';

  async function recharger() {
    const [r, i] = await Promise.all([
      tout(() => sb.from('decorations_attributions').select('*').order('date_attribution', { ascending: false })),
      tout(() => sb.from('insignes_fonction').select('*').order('date_debut', { ascending: false }))]);
    if (!r.error) S.decoAttributions = r.data;
    S.insignes = i.error ? null : i.data;
    return !r.error;
  }
  // Refus de la base : message « DECORATION: … » ou « INSIGNE: … » affiché tel quel; doublons d’index traduits.
  function messageErreur(e) {
    const m = e?.message || '';
    // Code poussé avant la migration v3 : le déclencheur v2 répond « Décoration inconnue » pour DEC-09 à DEC-12.
    if (/Décoration inconnue/.test(m)) return 'Cette décoration demande la migration 20261205_decorations_v3.sql (catalogue DEC-09 à DEC-12) : exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.';
    const i = m.indexOf('DECORATION:'); if (i >= 0) return m.slice(i + 11).trim();
    const j = m.indexOf('INSIGNE:'); if (j >= 0) return m.slice(j + 8).trim();
    // Code poussé avant la migration v3 : le CHECK v2 ne connaît que DEC-01 à DEC-08.
    if (/decorations_num_valide/.test(m)) return 'Cette décoration demande la migration 20261205_decorations_v3.sql (catalogue DEC-09 à DEC-12) : exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.';
    if (e?.code === '23505' || /duplicate key/.test(m)) {
      if (/insignes_actif_unique/.test(m)) return 'Cette personne porte déjà une aiguillette active de ce modèle : clôture d’abord le mandat en cours.';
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
  // DEC-09 : la voie se lit sur periode_debut (nul = fait ponctuel).
  const libVoie = a => a.decoration_num !== 'DEC-09' ? '' : a.periode_debut ? `année d’inspections (dès le ${a.periode_debut})` : 'fait ponctuel';
  const agrafesPersonne = (pid, num) => agrafesDe(num, attributionsDe(pid));
  // Agrafes portées sur la pièce telle qu’elle était avec CETTE attribution (détail).
  const agrafesALaLigne = a => { const r = rangDe(a, toutes()); return r ? agrafesDe(a.decoration_num, actives(toutes(), a.personne_id, a.decoration_num).slice(0, r)) : []; };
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
    v.innerHTML = `<div class="entete-vue deco-entete"><div><p class="sous-titre">Douze distinctions, quatre séries, les mêmes critères pour le personnel et le professionnel. Le catalogue est fixe; chaque attribution est numérotée et consignée.</p></div>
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
    const sansBarrette = d.forme === 'fourragere';
    const ecrin = `${voitMedaille() ? pieceFormelleSVG(d, null, 92) : ''}${voitMedaille() && d.plaque ? plaqueSVG(96) : ''}${voitBarrette() ? barretteSVG(d, null, 112) : ''}`
      + (sansBarrette ? '<small class="deco-note-ecrin">Pas d’équivalent en barrette — port formel seulement.</small>' : '');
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
          <dt>Port</dt><dd>${esc(d.port)}</dd>
          <dt>${d.forme === 'fourragere' ? 'Cordon' : 'Ruban'}</dt><dd><span class="deco-nuancier" aria-hidden="true">${d.ruban.map(([col, pct]) => `<i style="background:${col};flex:${pct}" title="${col} · ${pct} %"></i>`).join('')}</span>${esc(d.rubanTexte)}</dd>
        </dl>
        <p class="deco-technique">${esc(d.specs)}</p>
      </div>
    </article>`;
  }
  // Formes associées : plaque du Centre, aiguillettes, agrafes (exemples génériques). Formelles seulement.
  function formesAssociees() {
    if (!voitMedaille()) return `<p class="aide deco-note">${NOTE_SANS_BARRETTE}</p>`;
    const forme = (svg, titre, texte) => `<article class="deco-forme"><div class="deco-ecrin">${svg}</div><div><h3>${titre}</h3><p>${texte}</p></div></article>`;
    return `<div class="deco-formes">
      ${forme(medailleSVG('DEC-08', null, 70) + plaqueSVG(110), 'Plaque du Centre <span class="reg-num">DEC-08 · 3e format</span>', 'Disque or rayonnant, Ø 70 mm, huit rayons courts en losanges, losange évidé au centre. Portée à la poitrine gauche, aux occasions solennelles, avec la médaille. Affichage seulement : aucune ligne ni aucun numéro au registre.')}
      ${forme(aiguilletteSVG('centre', null, 104), 'Aiguillette du Centre', 'Cordon or à double torsade, épaule droite. Réservée à ta propre fiche, portée pendant le mandat seulement (règle 6). Numérotée AIG-AAAA-NNN.')}
      ${forme(aiguilletteSVG('delegation', 'execution', 96) + aiguilletteSVG('delegation', 'direction', 96), 'Aiguillette de délégation', 'Cordon argent pour une délégation d’exécution, or pour une délégation de direction. Épaule droite, pendant le mandat seulement ; se retire à sa fin, l’insigne reste à l’historique.')}
      ${forme(agrafeSVG('PROJET A', 'or') , 'Agrafes nominatives', 'Barrette de métal 32 × 5 mm sur le ruban de la pièce formelle, gravée du nom du fait : dossier (Engagement), événement (Entraide, Commémorative), initiative (Initiative). Une par attribution, empilées en ordre chronologique ; métal du rang. Le losange compte le cumul, l’agrafe nomme le fait. Jamais sur la barrette.')}
    </div>`;
  }
  function vueCatalogue(z) {
    const f = S.filtres;
    const serie = SERIES.some(s => s.k === f.decoSerie) ? f.decoSerie : '';
    const reference = Object.fromEntries(PRESEANCE.map(n => [n, null]));
    z.innerHTML = `
      <section class="deco-regles" aria-label="Règles d’attribution">${REGLES.map(r => `<div class="deco-regle"><b>${esc(r.t)}</b><p>${esc(r.d)}</p></div>`).join('')}</section>
      <div class="outils deco-outils">
        <div class="onglets" role="group" aria-label="Format des pièces">${FORMATS.map(([k, l]) => `<button aria-pressed="${format === k}" data-deco-format="${k}">${l}</button>`).join('')}</div>
        <div class="onglets" role="group" aria-label="Série">${[['', 'Toutes'], ...SERIES.map(s => [s.k, s.l])].map(([k, l]) => `<button aria-pressed="${serie === k}" data-deco-serie="${k}">${esc(l)}</button>`).join('')}</div>
      </div>
      <p class="aide deco-note" data-note-barrettes hidden>${NOTE_SANS_BARRETTE}</p>
      <div class="deco-catalogue"></div>
      <section class="bloc deco-associees"><header><h2>Formes associées</h2></header><div data-formes></div></section>
      <section class="bloc deco-reference"><header><h2>Plastron de référence — les ${PRESEANCE.length} barrettes</h2></header>
        <div class="deco-reference-corps">
          <div class="deco-ecrin plastron-ecrin">${plastronHTML(reference, 92)}</div>
          <ol class="deco-port">${REGLES_PORT.map(r => `<li>${esc(r)}</li>`).join('')}</ol>
        </div>
        <p class="aide deco-preseance">Préséance : ${PRESEANCE.map(n => `${n} ${esc(deco(n).court)}`).join(' › ')}. DEC-12 Fourragère : hors plastron, épaule gauche.</p>
      </section>`;
    const dessiner = () => {
      // En vue Barrettes, la fourragère (sans barrette) est absente, avec la note.
      z.querySelector('.deco-catalogue').innerHTML = DECORATIONS.filter(d => (!S.filtres.decoSerie || d.serie === S.filtres.decoSerie)
        && !(format === 'barrettes' && d.forme === 'fourragere')).map(carteDeco).join('') || `<p class="aide">${NOTE_SANS_BARRETTE}</p>`;
      z.querySelector('[data-note-barrettes]').hidden = format !== 'barrettes';
      z.querySelector('[data-formes]').innerHTML = formesAssociees();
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
      <td><span class="deco-cellule">${d.forme === 'fourragere' ? fourragereSVG(a.annulee ? null : etatALaLigne(a), 24) : barretteSVG(d, a.annulee ? null : etatALaLigne(a), 54)}<span><span class="reg-num">${d.num}</span> ${esc(d.nom)}</span></span></td>
      <td class="reg-num">${esc(a.date_attribution)}</td>
      <td class="deco-fait">${esc(a.fait_justificatif)}${a.annulee ? `<br><small class="aide">Annulée${a.annulee_le ? ' le ' + esc(dateLongue(String(a.annulee_le).slice(0, 10))) : ''} : ${esc(a.motif_annulation || '')}</small>` : ''}</td>
      <td class="opt">${esc(libSphere(a.sphere))} · ${esc(a.annulee ? (a.echelon ? 'échelon ' + a.echelon : '—') : libRang(a, rang))}</td>
      <td class="opt">${esc([a.objet_reference, libVoie(a)].filter(Boolean).join(' · '))}</td>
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
        <tbody id="decoCorps"></tbody></table></div></section>
      <section class="bloc deco-insignes" data-insignes></section>`;
    dessinerInsignes(z.querySelector('[data-insignes]'));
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

  /* ---------- Insignes de fonction (aiguillettes), sous le registre ---------- */
  const etatInsigne = i => i.annulee ? 'annule' : i.date_fin ? 'termine' : 'actif';
  const libModele = i => i.modele === 'centre' ? 'Centre' : `Délégation · ${FILIERES[i.filiere] || '?'}`;
  // Mandats en cours d’abord, puis terminés, puis annulés; dans chaque groupe, du plus récent au plus ancien.
  const trierInsignes = l => l.slice().sort((a, b) => { const o = { actif: 0, termine: 1, annule: 2 };
    return o[etatInsigne(a)] - o[etatInsigne(b)] || String(b.date_debut).localeCompare(String(a.date_debut)); });
  function ligneInsigne(i) {
    const p = personne(i.personne_id), st = etatInsigne(i);
    return `<tr class="${st === 'actif' ? '' : 'reg-archive'}${st === 'annule' ? ' deco-annulee' : ''}">
      <td class="reg-num">${esc(i.numero_insigne)}${st === 'annule' ? '<br><span class="pastille st-Bloqué">Annulé</span>' : ''}</td>
      <td><button type="button" class="lien-pers" data-deco-pers="${i.personne_id}">${esc(libPers(p))}</button></td>
      <td><span class="deco-cellule">${aiguilletteSVG(i.modele, i.filiere, 22)}<span>${esc(libModele(i))}</span></span></td>
      <td>${esc(i.mandat_reference)}${st === 'annule' ? `<br><small class="aide">Annulé : ${esc(i.motif_annulation || '')}</small>` : ''}</td>
      <td class="opt">${esc(libSphere(i.sphere))}</td>
      <td class="reg-num">${esc(i.date_debut)}</td>
      <td class="reg-num">${i.date_fin ? esc(i.date_fin) : st === 'actif' ? '<span class="pastille">en cours</span>' : '—'}</td>
      <td class="deco-actions">${st === 'actif' ? `<button type="button" class="btn discret" data-ins-cloturer="${i.id}">Clôturer le mandat</button>` : ''}
        ${st !== 'annule' ? `<button type="button" class="btn discret" data-ins-annuler="${i.id}">Annuler</button>` : ''}</td></tr>`;
  }
  function brancherInsignes(z, apres) {
    z.querySelectorAll('[data-deco-pers]').forEach(b => b.onclick = e => { e.stopPropagation(); const p = personne(b.dataset.decoPers); if (p) ouvrirPersonne(p); });
    z.querySelectorAll('[data-ins-cloturer]').forEach(b => b.onclick = () => ouvrirCloture(parId(insignes(), b.dataset.insCloturer), apres));
    z.querySelectorAll('[data-ins-annuler]').forEach(b => b.onclick = () => ouvrirAnnulationInsigne(parId(insignes(), b.dataset.insAnnuler), apres));
  }
  function dessinerInsignes(z) {
    if (!insignesActifs()) { z.innerHTML = `<header><h2>Insignes de fonction</h2></header><div class="vide">${MSG_MIGRATION_V3}</div>`; return; }
    const l = trierInsignes(insignes());
    z.innerHTML = `<header><h2>Insignes de fonction <span class="nb">${l.filter(i => etatInsigne(i) === 'actif').length} en cours</span></h2>
        <button type="button" class="btn" data-ins-nouveau>Nouvel insigne</button></header>
      <p class="aide deco-note">Aiguillettes portées à l’épaule droite pendant le mandat seulement (règle 6). Clôturer le mandat le retire de l’affichage courant; l’insigne reste à l’historique.</p>
      <div class="deco-tableau-defile"><table class="tableau tableau-registre tableau-deco"><thead><tr><th>N° d’insigne</th><th>Titulaire</th><th>Modèle</th><th>Mandat</th><th class="opt">Sphère</th><th>Début</th><th>Fin</th><th><span class="sr">Actions</span></th></tr></thead>
      <tbody>${l.map(ligneInsigne).join('') || '<tr><td colspan="8" class="aide">Aucun insigne de fonction pour l’instant.</td></tr>'}</tbody></table></div>`;
    z.querySelector('[data-ins-nouveau]').onclick = () => ouvrirInsigne({});
    brancherInsignes(z);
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
        <div class="champ large" data-titulaire-simple><span>Titulaire * (personne du répertoire, avec son N° P-)</span>
          <span class="reg-lien-champ">${p0 ? '' : '<input type="search" data-cherche-pers placeholder="Chercher : nom ou P-0001" aria-label="Chercher le titulaire" autocomplete="off">'}
          <select name="personne_id" aria-label="Titulaire" ${p0 ? '' : 'autofocus'}>${optsPers('')}</select></span>
          ${sansFiche ? `<small class="aide">${sansFiche} personne${sansFiche > 1 ? 's' : ''} sans fiche (sans N° P-) n’apparai${sansFiche > 1 ? 'ssent' : 't'} pas : ouvre la personne et attribue-lui d’abord un grade.</small>` : ''}</div>
        <div class="champ large" data-titulaires-multi hidden><span>Membres de l’équipe * <i class="aide">(une attribution numérotée par membre)</i></span>
          <input type="search" data-cherche-membre placeholder="Filtrer : nom ou P-0001" aria-label="Filtrer les membres" autocomplete="off">
          <div class="deco-membres" role="group" aria-label="Membres de l’équipe">${gens.map(p => `<label class="case-vides" data-membre-lib="${esc(norm(libPers(p)))}"><input type="checkbox" name="membre" value="${p.id}" ${p.id === p0?.id ? 'checked' : ''}> ${esc(libPers(p))}</label>`).join('') || '<span class="aide">Aucune personne avec une fiche (N° P-).</span>'}</div></div>
        <label class="champ large"><span>Décoration *</span><select name="decoration_num">
          <option value="">— Choisir la décoration</option>${SERIES.map(s => `<optgroup label="${esc('Série ' + s.l)}">${DECORATIONS.filter(x => x.serie === s.k).map(x => `<option value="${x.num}">${x.num} · ${esc(x.nom)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label class="champ"><span>Date d’attribution *</span><input type="date" name="date_attribution" value="${aujourdhuiISO()}" required></label>
        <div class="champ"><span>Sphère *</span><div class="deco-spheres">${Object.entries(SPHERES_DECO).map(([k, l]) => `<label class="case-vides"><input type="radio" name="sphere" value="${k}"> ${l}</label>`).join('')}</div></div>
        <div class="champ large" data-si="voie" hidden><span>Voie *</span><div class="deco-spheres">
          <label class="case-vides"><input type="radio" name="voie" value="ponctuelle" checked> Fait ponctuel</label>
          <label class="case-vides"><input type="radio" name="voie" value="annuelle"> Année d’inspections</label></div></div>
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
            <label class="champ"><span>N° d’attribution</span><input class="reg-num reg-num-lecture" data-numero readonly tabindex="-1" value="Attribué par la base à l’enregistrement" aria-readonly="true"></label>
            <ul class="deco-numeros" data-numeros hidden></ul></div>
        </div>
        <div class="champ large deco-blocage" data-blocage role="alert" hidden></div>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire" data-valider>Attribuer</button></div>
    </form>`, async fd => {
      if (cree) return false; // déjà attribuée : la fenêtre se ferme d’elle-même
      const n = lire(), dd = deco(n.decoration_num);
      // DEC-12 : une insertion par membre, mêmes date, sphère, fait et accomplissement, en une seule requête (tout ou rien).
      const ids = dd?.collectif ? n.membres : [n.personne_id];
      if (dd?.collectif && !ids.length) { montrerBlocage('Coche au moins un membre de l’équipe.'); return false; }
      for (const pid of ids) {
        const v = verifierAttribution({ ...n, personne_id: pid }, toutes(), personne(pid));
        if (v) { const m = dd?.collectif && v.type === 'regle' ? `${libPers(personne(pid))} : ${v.msg}` : v.msg; montrerBlocage(m); toast(m); return false; }
      }
      const notes = (fd.get('notes') || '').toString().trim() || null;
      const lignes = ids.map(pid => ({ personne_id: pid, decoration_num: n.decoration_num, date_attribution: n.date_attribution, sphere: n.sphere,
        fait_justificatif: n.fait_justificatif.trim(), notes,
        periode_debut: dd.champPeriode ? n.periode_debut : null,
        objet_reference: dd.champObjet ? (n.objet_reference.trim() || null) : null,
        echelon: n.decoration_num === 'DEC-01' ? n.echelon : null }));
      const r = await sb.from('decorations_attributions').insert(lignes).select('*');
      if (r.error) { const m = messageErreur(r.error); montrerBlocage(m); toast(m); return false; }
      // Numéros attribués par la base : affichés en lecture seule, puis la fenêtre se ferme (comme le lot 17).
      cree = true;
      const crees = (r.data || []).slice().sort((a, b) => String(a.numero_attribution).localeCompare(String(b.numero_attribution), 'fr', { numeric: true }));
      f.querySelector('[data-numero]').value = crees.map(x => x.numero_attribution).join(', ');
      if (crees.length > 1) { const ul = f.querySelector('[data-numeros]'); ul.hidden = false;
        ul.innerHTML = crees.map(x => `<li><b class="reg-num">${esc(x.numero_attribution)}</b> · ${esc(libPers(personne(x.personne_id)))}</li>`).join(''); }
      setTimeout(() => { f.querySelector('[data-valider]').disabled = true; });
      toast(crees.length > 1 ? `${crees.length} attributions : ${crees.map(x => x.numero_attribution).join(', ')}` : `Attribuée : ${crees[0]?.numero_attribution}`);
      await recharger();
      setTimeout(() => { if (d.open) d.close(); rendre(); apres?.(); }, crees.length > 1 ? 3200 : 1400);
      return false;
    });
    let cree = false;
    d.classList.add('dialogue-registre');
    const f = d.querySelector('form'), el = f.elements;
    if (p0) el.personne_id.value = p0.id;
    const cherche = f.querySelector('[data-cherche-pers]');
    if (cherche) cherche.oninput = () => { const garde = el.personne_id.value; el.personne_id.innerHTML = optsPers(cherche.value); el.personne_id.value = garde;
      if (!el.personne_id.value && el.personne_id.options.length === 2) el.personne_id.selectedIndex = 1; maj(); };
    // Filtre des membres : masque les lignes sans toucher aux cases cochées.
    f.querySelector('[data-cherche-membre]').oninput = e => { const mots = norm(e.target.value).split(/\s+/).filter(Boolean);
      f.querySelectorAll('[data-membre-lib]').forEach(l => { l.hidden = mots.length && !mots.every(m => l.dataset.membreLib.includes(m)); }); };
    const lire = () => {
      const dd = deco(el.decoration_num.value), voie = f.querySelector('input[name=voie]:checked')?.value || 'ponctuelle';
      return {
        personne_id: el.personne_id.value, decoration_num: el.decoration_num.value, date_attribution: el.date_attribution.value,
        sphere: f.querySelector('input[name=sphere]:checked')?.value || '', fait_justificatif: el.fait_justificatif.value, voie,
        // DEC-09 : la voie ponctuelle n’a pas de période (nulle à l’envoi, même si le champ a été rempli puis masqué).
        periode_debut: dd?.deuxVoies && voie !== 'annuelle' ? null : el.periode_debut.value || null,
        objet_reference: el.objet_reference.value, echelon: el.echelon.value || null,
        membres: [...f.querySelectorAll('input[name=membre]:checked')].map(x => x.value),
      };
    };
    const montrerBlocage = (msg, html) => { const b = f.querySelector('[data-blocage]'); if (html) b.innerHTML = html; else b.textContent = msg || ''; b.hidden = !msg && !html; };
    // Attribution prévue pour une personne : pièce après, rang en mots, agrafes.
    const prevision = (p, dd, n) => {
      const mes = actives(toutes(), p.id, dd.num), avant = etatDecoration(dd.num, mes);
      const pseudo = { id: '__nouvelle', personne_id: p.id, decoration_num: dd.num, echelon: n.echelon, annulee: false,
        date_attribution: n.date_attribution || aujourdhuiISO(), cree_le: '9999', objet_reference: (n.objet_reference || '').trim() || (dd.agrafes ? '…' : null) };
      const apres = etatDecoration(dd.num, [...mes, pseudo]);
      return { mes, avant, apres, rang: libRangPrevu(dd.num, avant, apres), agrafes: agrafesDe(dd.num, [...mes, pseudo]) };
    };
    let dernierTitulaire = null;
    function maj() {
      const n = lire(), dd = deco(n.decoration_num), multi = !!dd?.collectif;
      f.querySelector('[data-titulaire-simple]').hidden = multi; f.querySelector('[data-titulaires-multi]').hidden = !multi;
      const p = multi ? personne(n.membres[0]) : personne(n.personne_id);
      // Sphère : celle de la fiche par défaut, si elle est d’un seul côté.
      if (p && p.id !== dernierTitulaire) {
        dernierTitulaire = p.id;
        if (!n.sphere && SPHERES_DECO[p.sphere]) { f.querySelector(`input[name=sphere][value=${p.sphere}]`).checked = true; n.sphere = p.sphere; }
      }
      const mes = p && dd ? actives(toutes(), p.id, dd.num) : [];
      // Champs propres à la décoration.
      const siV = !!dd?.deuxVoies, siP = !!dd?.champPeriode && (!siV || n.voie === 'annuelle'), siO = !!dd?.champObjet, siE = dd?.num === 'DEC-01';
      f.querySelector('[data-si=voie]').hidden = !siV;
      f.querySelector('[data-si=periode]').hidden = !siP; f.querySelector('[data-si=objet]').hidden = !siO; f.querySelector('[data-si=echelon]').hidden = !siE;
      if (siP) {
        f.querySelector('[data-lib-periode]').textContent = dd.champPeriode + ' *';
        // DEC-01 : pas de champ « date d’entrée » sur la fiche personne; on reprend celle d’une Présence déjà décernée.
        if (siE && !el.periode_debut.value && mes.length) { el.periode_debut.value = mes[mes.length - 1].periode_debut || ''; n.periode_debut = el.periode_debut.value || null; }
      }
      if (siO) { f.querySelector('[data-lib-objet]').textContent = dd.champObjet + (dd.objetFacultatif ? ' (facultatif)' : ' *'); el.objet_reference.placeholder = dd.exempleObjet || ''; }
      if (siE) {
        const actuel = etatDecoration('DEC-01', mes)?.metal || null, possibles = echelonsPossibles(n.periode_debut, n.date_attribution, actuel);
        const garde = possibles.includes(el.echelon.value) ? el.echelon.value : possibles[possibles.length - 1] || '';
        el.echelon.innerHTML = possibles.length ? possibles.map(e => `<option value="${e}">${e[0].toUpperCase() + e.slice(1)} (${dd.seuilsAns[e]} ans)</option>`).join('')
          : `<option value="">${n.periode_debut ? 'Aucun échelon atteint à cette date' : 'Indique la date d’entrée'}</option>`;
        el.echelon.value = garde; n.echelon = garde || null;
      }
      // Objets déjà décorés pour cette personne (domaines, initiatives, événements, accomplissements).
      const dom = f.querySelector('[data-domaines]');
      const deja = siO && !multi && mes.length && dd.num !== 'DEC-09' ? mes.map(a => `« ${a.objet_reference} » (${a.date_attribution})`) : [];
      dom.hidden = !deja.length;
      dom.textContent = !deja.length ? '' : dd.num === 'DEC-05' ? `Domaines déjà décorés pour cette personne : ${deja.join(', ')}. À toi de juger qu’il s’agit bien d’un autre domaine.`
        : `${dd.champObjet} déjà décoré${dd.unite?.[1] === 'f' ? 'e' : ''}s pour cette personne : ${deja.join(', ')}.`;
      const rap = f.querySelector('[data-rappel]'), txtRap = siV && n.voie === 'annuelle' ? dd.rappelAnnuel : dd?.rappel;
      rap.hidden = !txtRap; rap.textContent = txtRap || '';
      // Rang et aperçu : la pièce telle qu’elle sera après l’attribution.
      const prev = p && dd ? prevision(p, dd, n) : null;
      const rangEl = f.querySelector('[data-rang]');
      if (multi && dd) rangEl.innerHTML = n.membres.length ? `<ul class="deco-rangs">${n.membres.map(id => { const q = personne(id); return q ? `<li>${esc(libPers(q))} : ${esc(prevision(q, dd, n).rang)}</li>` : ''; }).join('')}</ul>` : 'Coche les membres de l’équipe.';
      else rangEl.textContent = prev ? prev.rang : 'Choisis le titulaire et la décoration.';
      const ap = f.querySelector('[data-apercu]');
      ap.className = `deco-ecrin ${format}`;
      ap.innerHTML = dd ? `${voitMedaille() || dd.forme === 'fourragere' ? pieceFormelleSVG(dd, prev?.apres || null, 80, prev?.agrafes || []) : ''}${barretteSVG(dd, prev?.apres || null, 112)}` : '<span class="aide">Aperçu de la pièce</span>';
      // Règle qui bloque déjà : affichée avant l’envoi, validation désactivée. DEC-12 : membre par membre, avec « Retirer ».
      if (multi && dd) {
        const bloques = n.membres.map(id => ({ id, v: verifierAttribution({ ...n, personne_id: id }, toutes(), personne(id)) })).filter(x => x.v?.type === 'regle');
        montrerBlocage('', bloques.length ? `<p>${bloques.length > 1 ? 'Ces membres ne peuvent pas' : 'Ce membre ne peut pas'} recevoir cette attribution; retire-${bloques.length > 1 ? 'les' : 'le'} de la sélection pour attribuer aux autres :</p>
          <ul>${bloques.map(x => `<li>${esc(libPers(personne(x.id)))} — ${esc(x.v.msg)} <button type="button" class="btn discret" data-retirer="${x.id}">Retirer</button></li>`).join('')}</ul>` : '');
        f.querySelectorAll('[data-retirer]').forEach(b => b.onclick = () => { const c = f.querySelector(`input[name=membre][value="${b.dataset.retirer}"]`); if (c) c.checked = false; maj(); });
        f.querySelector('[data-valider]').disabled = bloques.length > 0;
      } else {
        const v = p && dd ? verifierAttribution(n, toutes(), p) : null;
        montrerBlocage(v?.type === 'regle' ? v.msg : '');
        f.querySelector('[data-valider]').disabled = v?.type === 'regle';
      }
    }
    f.addEventListener('input', e => { if (!e.target.matches('[data-cherche-pers], [data-cherche-membre], [name=fait_justificatif], [name=notes]')) maj(); });
    f.addEventListener('change', e => { if (!e.target.matches('[data-cherche-membre]')) maj(); });
    // Le changement de décoration repart d’un formulaire propre pour ses champs propres.
    el.decoration_num.addEventListener('change', () => { el.periode_debut.value = ''; el.objet_reference.value = ''; el.echelon.innerHTML = '';
      f.querySelector('input[name=voie][value=ponctuelle]').checked = true; maj(); }, true);
    if (pre.decoration_num && deco(pre.decoration_num)) el.decoration_num.value = pre.decoration_num;
    if (p0) el.decoration_num.focus();
    maj();
    return d;
  }

  /* =====================================================================
     INSIGNES DE FONCTION : nouveau, clôture du mandat, annulation
     ===================================================================== */
  function ouvrirInsigne(pre = {}, apres) {
    if (!insignesActifs()) return toast('Les insignes de fonction demandent la migration 20261205_decorations_v3.sql.');
    const gens = titulaires(), p0 = pre.personne_id ? personne(pre.personne_id) : null;
    const d = dialogue(`<form class="fiche-deco" novalidate>
      <div class="tete-d"><h2>Nouvel insigne de fonction</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <label class="champ large"><span>Titulaire * (personne du répertoire, avec son N° P-)</span>
          <select name="personne_id">${'<option value="">— Choisir le titulaire</option>' + gens.map(p => `<option value="${p.id}" ${p.id === p0?.id ? 'selected' : ''}>${esc(libPers(p))}${p.est_titulaire ? ' (ma fiche)' : ''}</option>`).join('')}</select></label>
        <div class="champ"><span>Modèle *</span><div class="deco-spheres">${Object.entries(MODELES_INSIGNE).map(([k, l]) => `<label class="case-vides"><input type="radio" name="modele" value="${k}"> ${l}</label>`).join('')}</div></div>
        <div class="champ" data-si="filiere" hidden><span>Filière *</span><div class="deco-spheres">${Object.entries(FILIERES).map(([k, l]) => `<label class="case-vides"><input type="radio" name="filiere" value="${k}"> ${l[0].toUpperCase() + l.slice(1)}</label>`).join('')}</div></div>
        <label class="champ large"><span>Mandat * <i class="aide">(référence ou libellé court du mandat écrit)</i></span><input name="mandat_reference" maxlength="160" autocomplete="off" placeholder="Ex. Mandat de coordination du projet A"></label>
        <div class="champ"><span>Sphère *</span><div class="deco-spheres">${Object.entries(SPHERES_DECO).map(([k, l]) => `<label class="case-vides"><input type="radio" name="sphere" value="${k}"> ${l}</label>`).join('')}</div></div>
        <label class="champ"><span>Date de début *</span><input type="date" name="date_debut" value="${aujourdhuiISO()}"></label>
        <label class="champ large"><span>Notes</span><textarea name="notes" rows="2"></textarea></label>
        <div class="champ large deco-previsu">
          <div class="deco-ecrin" data-apercu aria-live="polite"></div>
          <div><p class="deco-rang" data-lib>—</p><p class="aide">Épaule droite, pendant le mandat seulement (règle 6).</p>
            <label class="champ"><span>N° d’insigne</span><input class="reg-num reg-num-lecture" data-numero readonly tabindex="-1" value="Attribué par la base à l’enregistrement" aria-readonly="true"></label></div>
        </div>
        <p class="champ large deco-blocage" data-blocage role="alert" hidden></p>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn primaire" data-valider>Attribuer l’insigne</button></div>
    </form>`, async () => {
      if (cree) return false;
      const n = lire(), msg = controle(n, true);
      if (msg) { bloquer(msg); toast(msg); return false; }
      const r = await sb.from('insignes_fonction').insert({ personne_id: n.personne_id, modele: n.modele, filiere: n.modele === 'delegation' ? n.filiere : null,
        mandat_reference: n.mandat_reference, sphere: n.sphere, date_debut: n.date_debut, notes: n.notes || null }).select('*').single();
      if (r.error) { const m = messageErreur(r.error); bloquer(m); toast(m); return false; }
      cree = true;
      f.querySelector('[data-numero]').value = r.data.numero_insigne;
      setTimeout(() => { f.querySelector('[data-valider]').disabled = true; });
      toast(`Insigne attribué : ${r.data.numero_insigne}`);
      await recharger();
      setTimeout(() => { if (d.open) d.close(); rendre(); apres?.(); }, 1400);
      return false;
    });
    let cree = false;
    d.classList.add('dialogue-registre');
    const f = d.querySelector('form'), el = f.elements;
    const lire = () => ({ personne_id: el.personne_id.value, modele: f.querySelector('input[name=modele]:checked')?.value || '',
      filiere: f.querySelector('input[name=filiere]:checked')?.value || '', mandat_reference: el.mandat_reference.value.trim(),
      sphere: f.querySelector('input[name=sphere]:checked')?.value || '', date_debut: el.date_debut.value, notes: el.notes.value.trim() });
    const bloquer = m => { const b = f.querySelector('[data-blocage]'); b.textContent = m || ''; b.hidden = !m; };
    // Règles (les mêmes que la base) : regles seulement → blocage avant l’envoi; tout → à l’envoi.
    function controle(n, tout) {
      const p = personne(n.personne_id);
      if (p && n.modele === 'centre' && !p.est_titulaire) return 'L’aiguillette du Centre est réservée à ta propre fiche (« C’est ma fiche »).';
      if (p && n.modele && insignes().some(i => i.personne_id === p.id && i.modele === n.modele && !i.date_fin && !i.annulee))
        return `Cette personne porte déjà une aiguillette ${n.modele === 'centre' ? 'du Centre' : 'de délégation'} active : clôture d’abord le mandat en cours.`;
      if (!tout) return '';
      if (!p) return 'Choisis le titulaire : une personne du répertoire.';
      if (!n.modele) return 'Choisis le modèle : Centre ou Délégation.';
      if (n.modele === 'delegation' && !n.filiere) return 'La filière (exécution ou direction) est obligatoire pour une aiguillette de délégation.';
      if (!n.mandat_reference) return 'Le mandat est obligatoire : la référence ou le libellé du mandat écrit.';
      if (!n.sphere) return 'Choisis la sphère du mandat : personnel ou professionnel.';
      if (!n.date_debut) return 'La date de début du mandat est obligatoire.';
      return '';
    }
    function maj() {
      const n = lire(), p = personne(n.personne_id);
      if (p && !n.sphere && SPHERES_DECO[p.sphere]) f.querySelector(`input[name=sphere][value=${p.sphere}]`).checked = true;
      f.querySelector('[data-si=filiere]').hidden = n.modele !== 'delegation';
      const pret = n.modele === 'centre' || (n.modele === 'delegation' && n.filiere);
      f.querySelector('[data-apercu]').innerHTML = pret ? aiguilletteSVG(n.modele, n.filiere || null, 110) : '<span class="aide">Aperçu de l’aiguillette</span>';
      f.querySelector('[data-lib]').textContent = pret ? libInsigne(n.modele, n.filiere) : 'Choisis le modèle.';
      const m = controle(n, false); bloquer(m); f.querySelector('[data-valider]').disabled = !!m;
    }
    f.addEventListener('change', maj); f.addEventListener('input', e => { if (e.target.name === 'personne_id') maj(); });
    maj();
    return d;
  }
  function ouvrirCloture(i, apres) {
    if (!i || i.annulee || i.date_fin) return;
    dialogue(`<form>
      <div class="tete-d"><h2>Clôturer le mandat ${esc(i.numero_insigne)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <p class="champ large">${esc(libInsigne(i.modele, i.filiere))} · ${esc(libPers(personne(i.personne_id)))} · ${esc(i.mandat_reference)} · depuis le ${esc(i.date_debut)}</p>
        <label class="champ"><span>Fin du mandat *</span><input type="date" name="date_fin" value="${aujourdhuiISO()}" min="${esc(i.date_debut)}" required></label>
        <label class="champ large case"><input type="checkbox" name="confirme" required><span>Je confirme : l’aiguillette se retire de l’affichage courant et passe à l’historique. Un mandat clôturé ne se rouvre pas; un nouveau mandat = un nouvel insigne.</span></label>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Retour</button><button type="submit" class="btn primaire">Clôturer le mandat</button></div>
    </form>`, async fd => {
      const fin = (fd.get('date_fin') || '').toString();
      if (!fin) { toast('La date de fin du mandat est obligatoire.'); return false; }
      if (fin < i.date_debut) { toast('La fin du mandat ne peut pas précéder son début.'); return false; }
      if (!fd.get('confirme')) { toast('Coche la confirmation.'); return false; }
      const { error } = await sb.from('insignes_fonction').update({ date_fin: fin }).eq('id', i.id);
      if (error) { toast(messageErreur(error)); return false; }
      toast(`Mandat ${i.numero_insigne} clôturé`); await recharger(); rendre(); apres?.();
    });
  }
  function ouvrirAnnulationInsigne(i, apres) {
    if (!i || i.annulee) return;
    dialogue(`<form>
      <div class="tete-d"><h2>Annuler ${esc(i.numero_insigne)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <p class="champ large">${esc(libInsigne(i.modele, i.filiere))} · ${esc(libPers(personne(i.personne_id)))} · ${esc(i.mandat_reference)}</p>
        <p class="aide champ large">L’annulation est réservée aux erreurs. Pour la fin normale d’un mandat, utilise « Clôturer le mandat ».</p>
        <label class="champ large"><span>Motif de l’annulation *</span><textarea name="motif" rows="3" required autofocus></textarea></label>
        <label class="champ large case"><input type="checkbox" name="confirme" required><span>Je confirme : l’annulation est irréversible. La ligne et son numéro restent, grisés; le numéro ne sera jamais réattribué.</span></label>
      </div>
      <div class="pied"><button type="button" class="btn" data-fermer>Retour</button><button type="submit" class="btn danger">Annuler l’insigne</button></div>
    </form>`, async fd => {
      const motif = (fd.get('motif') || '').toString().trim();
      if (!motif) { toast('Le motif de l’annulation est obligatoire.'); return false; }
      if (!fd.get('confirme')) { toast('Coche la confirmation : l’annulation est irréversible.'); return false; }
      const { error } = await sb.from('insignes_fonction').update({ annulee: true, motif_annulation: motif }).eq('id', i.id);
      if (error) { toast(messageErreur(error)); return false; }
      toast(`${i.numero_insigne} annulé`); await recharger(); rendre(); apres?.();
    });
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

  /* ---------- Détail d’une attribution (pièce formelle, fait et notes modifiables) ---------- */
  function ouvrirDetail(a, apres) {
    if (!a) return;
    const d = deco(a.decoration_num), p = personne(a.personne_id), e = a.annulee ? null : etatALaLigne(a), rang = rangDe(a, toutes());
    const ligne = (k, v) => v ? `<div class="champ"><span>${k}</span><b>${esc(v)}</b></div>` : '';
    const agr = a.annulee ? [] : agrafesALaLigne(a);
    const resume = !e ? '' : a.decoration_num === 'DEC-01' ? 'échelon ' + e.metal : d.forme === 'fourragere' ? `${e.torsades} torsade${e.torsades > 1 ? 's' : ''}` : losangesEnMots(e.losanges);
    const dlg = dialogue(`<form>
      <div class="tete-d"><h2><span class="reg-num">${esc(a.numero_attribution)}</span> · ${esc(d.nom)}</h2><button type="button" class="btn discret" data-fermer aria-label="Fermer">✕</button></div>
      <div class="corps">
        <div class="champ large deco-previsu"><div class="deco-ecrin deux">${pieceFormelleSVG(d, e, 92, agr)}${d.plaque ? plaqueSVG(96) : ''}${barretteSVG(d, e, 112)}</div>
          <div>${a.annulee ? `<p class="deco-blocage">Annulée${a.annulee_le ? ' le ' + esc(dateLongue(String(a.annulee_le).slice(0, 10))) : ''} : ${esc(a.motif_annulation || '')}</p>` : `<p class="deco-rang">${esc(libRang(a, rang))}</p><p class="aide">${esc(resume)}</p>`}
            ${d.forme === 'fourragere' ? '<p class="aide">Épaule gauche — hors plastron. Pas de barrette : port formel seulement.</p>' : ''}</div></div>
        <div class="champ"><span>Titulaire</span><button type="button" class="lien-pers" data-ouvrir-pers>${esc(libPers(p))}</button></div>
        ${ligne('Date d’attribution', dateLongue(a.date_attribution))}
        ${ligne('Sphère', libSphere(a.sphere))}
        ${ligne('Échelon', a.echelon)}
        ${ligne('Voie', libVoie(a))}
        ${ligne(d.champPeriode || '', a.periode_debut ? dateLongue(a.periode_debut) : '')}
        ${ligne(d.champObjet || '', a.objet_reference)}
        <label class="champ large"><span>Fait justificatif *</span><textarea name="fait_justificatif" rows="3" required>${esc(a.fait_justificatif)}</textarea></label>
        <label class="champ large"><span>Notes</span><textarea name="notes" rows="2">${esc(a.notes || '')}</textarea></label>
        <p class="aide champ large">Titulaire, décoration, date, sphère, échelon, début de période et objet sont figés : pour les corriger, annule l’attribution (motif obligatoire) et crée-en une nouvelle.</p>
      </div>
      <div class="pied">${a.annulee ? '' : '<button type="button" class="btn danger gauche" data-annuler>Annuler l’attribution…</button>'}
        ${!a.annulee && c.sceauActif?.() ? '<button type="button" class="btn" data-acte-scelle title="Acte d’attribution imprimable, avec le sceau du Centre (consigné)">🖨 Acte scellé</button>' : ''}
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
    // Lot 23 : acte d’attribution scellé (sceau du Centre daté de l’attribution, apposition consignée).
    const as = dlg.querySelector('[data-acte-scelle]');
    if (as) as.onclick = () => c.acteScelle(a, d, p, [['Sphère', libSphere(a.sphere)], ['Échelon', a.echelon || ''], ['Rang', a.annulee ? '' : libRang(a, rang)], [d.champObjet || 'Objet', a.objet_reference || '']]);
  }

  /* =====================================================================
     SECTION « DÉCORATIONS » DE LA FICHE PERSONNE
     ===================================================================== */
  function sectionDecorations(p) {
    if (!p?.id || (p.nature && p.nature !== 'Personne')) return '';
    return `<fieldset class="fiche-decos" data-decos><legend>Décorations</legend><div class="champ large" data-decos-corps></div></fieldset>`;
  }
  // vue : 'barrettes' (défaut : le plastron, port quotidien) ou 'formel' (pièces formelles, agrafes, plaque).
  function htmlSection(p, vue) {
    if (!actif()) return `<p class="aide">${MSG_MIGRATION}</p>`;
    const etats = etatsDe(p.id), liste = trierRecent(attributionsDe(p.id));
    const auPlastron = PRESEANCE.filter(n => etats[n]);
    const bouton = p.numero_enregistrement ? '<button type="button" class="btn" data-deco-attribuer>Attribuer une décoration</button>'
      : '<span class="aide">Une décoration demande une fiche (N° P-) : choisis d’abord un grade et enregistre.</span>';
    let h = '';
    if (!Object.keys(etats).length) h = `<div class="deco-fiche-vide"><span class="aide">Aucune décoration à ce jour</span>${bouton}</div>${liste.length ? listeFiche(liste) : ''}`;
    else {
      const bascule = auPlastron.length ? `<div class="onglets deco-bascule-fiche" role="group" aria-label="Format">${[['barrettes', 'Barrettes'], ['formel', 'Formel']].map(([k, l]) =>
        `<button type="button" aria-pressed="${vue === k}" data-deco-vue="${k}">${l}</button>`).join('')}</div>` : '';
      const corps = !auPlastron.length ? '' : vue === 'formel'
        ? montageHTML(auPlastron.map(n => ({ num: n, etat: etats[n], agrafes: agrafesPersonne(p.id, n) })), !!etats['DEC-08'])   // montage de cour
        : `<div class="deco-ecrin plastron-ecrin">${plastronHTML(etats, 96)}</div>`;
      // Fourragère : à côté du plastron, épaule gauche, avec ses accomplissements.
      const four = etats['DEC-12'] ? `<div class="deco-fourragere-fiche"><div class="deco-ecrin">${fourragereSVG(etats['DEC-12'], 96)}</div>
        <div><b>Fourragère d’équipe</b><p class="aide">Épaule gauche — hors plastron · ${etats['DEC-12'].torsades} torsade${etats['DEC-12'].torsades > 1 ? 's' : ''}</p>
          <ul>${actives(toutes(), p.id, 'DEC-12').map(a => `<li>${esc(a.objet_reference)} <span class="aide">(${esc(a.date_attribution)})</span></li>`).join('')}</ul></div></div>` : '';
      h = `${bascule}<div class="deco-fiche-pieces">${corps}${four}</div>${listeFiche(liste)}<div class="rangee">${bouton}</div>`;
    }
    return h + htmlInsignesFiche(p);
  }
  // Sous-bloc « Insignes de fonction » : aiguillette active en pleine forme, historique grisé, annulés avec motif.
  function htmlInsignesFiche(p) {
    if (!insignesActifs()) return '';
    const l = trierInsignes(insignes().filter(i => i.personne_id === p.id));
    const bouton = p.numero_enregistrement ? '<button type="button" class="btn" data-ins-attribuer>Attribuer un insigne</button>' : '';
    const actifs = l.filter(i => etatInsigne(i) === 'actif'), autres = l.filter(i => etatInsigne(i) !== 'actif');
    return `<div class="deco-insignes-fiche"><h4>Insignes de fonction</h4>
      ${!l.length ? `<div class="deco-fiche-vide"><span class="aide">Aucun insigne de fonction</span>${bouton}</div>` : `
      ${actifs.map(i => `<div class="deco-insigne-actif"><div class="deco-ecrin">${aiguilletteSVG(i.modele, i.filiere, 84)}</div>
        <div><b>${esc(libInsigne(i.modele, i.filiere))}</b> <span class="reg-num">${esc(i.numero_insigne)}</span>
          <p class="aide">Épaule droite · ${esc(i.mandat_reference)} · ${esc(libSphere(i.sphere))} · depuis le ${esc(dateLongue(i.date_debut))}</p>
          <button type="button" class="btn discret" data-ins-cloturer="${i.id}">Clôturer le mandat</button></div></div>`).join('')}
      ${autres.length ? `<ul class="deco-liste">${autres.map(i => `<li class="reg-archive"><b class="reg-num">${esc(i.numero_insigne)}</b> ${esc(libModele(i))} · ${esc(i.mandat_reference)}
        <span class="aide">${esc(i.date_debut)} → ${esc(i.date_fin || '—')}${i.annulee ? ` · Annulé : ${esc(i.motif_annulation || '')}` : ''}</span></li>`).join('')}</ul>` : ''}
      <div class="rangee">${bouton}</div>`}</div>`;
  }
  function listeFiche(liste) {
    return `<ul class="deco-liste">${liste.map(a => {
      const d = deco(a.decoration_num);
      return `<li class="${a.annulee ? 'reg-archive' : ''}"><button type="button" class="reg-aller" data-deco-detail="${a.id}">
        <b class="reg-num">${esc(a.numero_attribution)}</b> ${esc(d.nom)} <span class="aide">${esc([a.date_attribution, libSphere(a.sphere), a.annulee ? 'annulée' : libRang(a, rangDe(a, toutes())), a.objet_reference, libVoie(a)].filter(Boolean).join(' · '))}</span>
        <span class="deco-fait-court">${esc(a.fait_justificatif)}</span>${a.annulee ? ` <span class="aide">— Annulée : ${esc(a.motif_annulation || '')}</span>` : ''}</button></li>`;
    }).join('')}</ul>`;
  }
  function brancherDecorations(dlg, p) {
    const zone = dlg.querySelector('[data-decos-corps]'); if (!zone) return;
    let vue = 'barrettes';
    const dessiner = () => {
      const actuelle = personne(p.id) || p;
      zone.innerHTML = htmlSection(actuelle, vue);
      const b = zone.querySelector('[data-deco-attribuer]'); if (b) b.onclick = () => ouvrirAttribution({ personne_id: p.id }, dessiner);
      zone.querySelectorAll('[data-deco-detail]').forEach(x => x.onclick = () => ouvrirDetail(parId(toutes(), x.dataset.decoDetail), dessiner));
      zone.querySelectorAll('[data-deco-vue]').forEach(x => x.onclick = () => { vue = x.dataset.decoVue; dessiner(); });
      const bi = zone.querySelector('[data-ins-attribuer]'); if (bi) bi.onclick = () => ouvrirInsigne({ personne_id: p.id }, dessiner);
      brancherInsignes(zone, dessiner);
    };
    dessiner();
  }

  /* ---------- Export .txt et impression de la fiche (obtenues seulement, en préséance, annulées exclues) ---------- */
  function obtenues(pid) {
    const etats = etatsDe(pid);
    return ORDRE_COMPLET.filter(n => etats[n]).map(n => ({ d: deco(n), e: etats[n], l: actives(toutes(), pid, n) }));
  }
  const resumeEtat = (d, e) => d.num === 'DEC-01' ? `échelon ${e.metal}`
    : d.num === 'DEC-03' ? `échelon ${e.metal}, ${losangesEnMots(e.losanges)}`
    : d.forme === 'fourragere' ? `${e.torsades} torsade${e.torsades > 1 ? 's' : ''} — épaule gauche, hors plastron`
    : losangesEnMots(e.losanges);
  // Aiguillettes actives seulement (les mandats terminés restent à l’historique à l’écran).
  const insignesActifsDe = pid => insignes().filter(i => i.personne_id === pid && etatInsigne(i) === 'actif');
  function texteDecorations(pid) {
    if (!actif() || !pid) return '';
    const o = obtenues(pid), ins = insignesActifsDe(pid);
    const L = ['', 'DÉCORATIONS', '-----------'];
    if (!o.length) L.push('Aucune décoration à ce jour.');
    o.forEach(({ d, e, l }) => {
      L.push(`${d.num} · ${d.nom} — ${resumeEtat(d, e)}`);
      l.forEach(a => L.push(`  ${a.numero_attribution} · ${a.date_attribution} · ${libSphere(a.sphere)}${a.echelon ? ' · échelon ' + a.echelon : ''}${a.objet_reference ? ' · ' + libObjet(a) : ''}${libVoie(a) ? ' · ' + libVoie(a) : ''}`, `    Fait : ${a.fait_justificatif}`));
      const ag = agrafesPersonne(pid, d.num); if (ag.length) L.push(`  Agrafes : ${ag.map(x => x.texte).join(' · ')}`);
    });
    if (ins.length) {
      L.push('', 'INSIGNES DE FONCTION (mandats en cours)', '---------------------------------------');
      ins.forEach(i => L.push(`${i.numero_insigne} · ${libInsigne(i.modele, i.filiere)} — épaule droite`, `  Mandat : ${i.mandat_reference} · ${libSphere(i.sphere)} · depuis le ${i.date_debut}`));
    }
    return L.join('\n');
  }
  function htmlDecorations(pid) {
    if (!actif() || !pid) return '';
    const o = obtenues(pid), ins = insignesActifsDe(pid); if (!o.length && !ins.length) return '';
    const etats = etatsDe(pid);
    return `<section class="impression-decos"><h2>Décorations</h2>${plastronHTML(etats, 120)}${etats['DEC-12'] ? fourragereSVG(etats['DEC-12'], 70) : ''}
      <ol>${o.map(({ d, e, l }) => { const ag = agrafesPersonne(pid, d.num);
        return `<li><b>${d.num} · ${esc(d.nom)}</b> — ${esc(resumeEtat(d, e))}${ag.length ? `<br><small>Agrafes : ${esc(ag.map(x => x.texte).join(' · '))}</small>` : ''}<ul>${l.map(a => `<li>${esc(a.numero_attribution)} · ${esc(a.date_attribution)} · ${esc(libSphere(a.sphere))}${a.objet_reference ? ' · ' + esc(libObjet(a)) : ''}${libVoie(a) ? ' · ' + esc(libVoie(a)) : ''} — ${esc(a.fait_justificatif)}</li>`).join('')}</ul></li>`; }).join('')}</ol>
      ${ins.length ? `<h3>Insignes de fonction</h3><ul>${ins.map(i => `<li><b>${esc(i.numero_insigne)}</b> · ${esc(libInsigne(i.modele, i.filiere))} — ${esc(i.mandat_reference)} · ${esc(libSphere(i.sphere))} · depuis le ${esc(i.date_debut)}</li>`).join('')}</ul>` : ''}</section>`;
  }

  return { actif, vueDecorations, sectionDecorations, brancherDecorations, texteDecorations, htmlDecorations, ouvrirAttribution, ouvrirInsigne };
}
