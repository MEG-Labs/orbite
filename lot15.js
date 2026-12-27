// ORBITE · Lot 15 (+ lot 16) : fiches personnes (« pièces ») dans Parties prenantes.
// Une fiche n’est pas un nouvel objet : c’est la personne du répertoire (table `personnes`), enrichie
// (migrations supabase/migrations/20261129_fiches_personnes.sql puis 20261130_compagnies_domaines_multiples.sql) :
//   numero_enregistrement  P-0001… (code-barres) attribué par la base au premier grade enregistré, jamais modifié ensuite
//   numero_personnel       RM-AAAA-II-NNN (année d’enregistrement, initiales, rang global) attribué en même temps, figé
//   valide_du / valide_jusqu_au  période de validité de la carte, calculée par la base : durée selon la classe
//                          (DUREES_VALIDITE), redémarrée à chaque changement de grade et par « Renouveler la carte »
//   domaine_ids       un ou plusieurs domaines de vie (table `domaines`); une bande de couleur par domaine, à parts égales
//   sphere            personnel | professionnel | les_deux
//   grade             1 à 20 (échelle fixe ci-dessous)
//   relation_role     texte libre (« Voisin, prête sa remorque »)
//   est_titulaire     ma propre fiche (une seule); seule fiche qui peut porter le niveau 20
// Les compagnies (plusieurs, chacune avec son département) viennent du lot 16 (table `personnes_compagnies`).
// Le niveau de sécurité (NS-0 à NS-5) n’est jamais stocké : il est toujours déduit du grade par niveauSecurite().
// Seules les natures « Personne » et « IA » (lot 49) ont une fiche (pas les équipes ni les compagnies). « Ma fiche » : une personne.
// Où ça s’affiche : section « Fiche » dans la fiche d’une personne (carte format passeport en direct, imprimer, .txt),
// sous-onglets « Fiches » (cartes filtrables) et « Par grade » (organigramme du 20 au 1) de Parties prenantes,
// pastille 24 px + code dans Personnes.

/* =====================================================================
   1. ÉCHELLE (fixe, non modifiable dans l’interface)
   ===================================================================== */
export const CLASSES = [
  { r: 'I',   nom: 'Cercle ouvert', de: 1,  a: 4,  filiere: 'Filière d’exécution', losange: 'vide' },
  { r: 'II',  nom: 'Appui',         de: 5,  a: 8,  filiere: 'Filière d’exécution', losange: 'point' },
  { r: 'III', nom: 'Encadrement',   de: 9,  a: 12, filiere: 'Filière d’exécution', losange: 'moitié' },
  { r: 'IV',  nom: 'Coordination',  de: 13, a: 15, filiere: 'Filière de direction', losange: 'plein' },
  { r: 'V',   nom: 'Alignement',    de: 16, a: 18, filiere: 'Filière de direction', losange: 'double' },
  { r: 'VI',  nom: 'Direction',     de: 19, a: 20, filiere: 'Filière de direction', losange: 'médaillon' }
];

export const NIVEAUX = [
  null,
  { nom: 'Connaissance',  desc: 'On se connaît de nom ou de vue. Aucune attente, aucune tâche.' },
  { nom: 'Contact',       desc: 'On échange à l’occasion. Je peux lui demander un renseignement.' },
  { nom: 'Familier',      desc: 'Présence régulière dans un de mes milieux. Petits services ponctuels.' },
  { nom: 'Habitué',       desc: 'Présence régulière et cordiale. A déjà rendu service sans faillir.' },
  { nom: 'Ponctuel',      desc: 'Je lui confie une tâche précise, avec un suivi de ma part.' },
  { nom: 'Fiable',        desc: 'Tient ce qu’elle promet, sans rappel.' },
  { nom: 'Régulier',      desc: 'Je lui confie des tâches récurrentes. Fiabilité prouvée dans la durée.' },
  { nom: 'Pilier',        desc: 'Je compte sur elle sans vérifier. Présente quand ça compte.' },
  { nom: 'Relais',        desc: 'Transmet, fait suivre et coordonne une petite exécution.' },
  { nom: 'Responsable',   desc: 'Répond d’un ensemble complet de bout en bout : un projet, un événement.' },
  { nom: 'Référent',      desc: 'Les autres se tournent vers elle. Je lui confie des choses sensibles.' },
  { nom: 'Garant',        desc: 'Confiance quasi totale dans l’exécution. N’a pas de voix sur les orientations.' },
  { nom: 'Délégué',       desc: 'Je lui délègue une décision précise dans un domaine.' },
  { nom: 'Coordonnateur', desc: 'Coordonne un domaine et en ajuste les priorités avec moi.' },
  { nom: 'Mandataire',    desc: 'Décide seule dans un domaine, à l’intérieur du cadre convenu.' },
  { nom: 'Conseiller',    desc: 'Je la consulte avant toute décision qui touche plusieurs domaines.' },
  { nom: 'Allié',         desc: 'Co-construit les orientations. Son désaccord peut me faire changer de cap.' },
  { nom: 'Bras droit',    desc: 'Peut me remplacer dans les décisions courantes de tous les domaines.' },
  { nom: 'Codirection',   desc: 'Décide avec moi des orientations de l’ensemble. Droit de veto partagé.' },
  { nom: 'Centre',        desc: 'Moi. Niveau unique, jamais attribué à quelqu’un d’autre.' }
];

export const NIVEAUX_SECURITE = [
  { code: 'NS-0', nom: 'Aucun accès',      de: 1,  a: 4,  peut: 'Être connue. Aucune information réservée, aucune tâche confiée.' },
  { code: 'NS-1', nom: 'Accès limité',     de: 5,  a: 8,  peut: 'Recevoir les informations courantes et des tâches précises, avec suivi.' },
  { code: 'NS-2', nom: 'Accès courant',    de: 9,  a: 12, peut: 'Voir le fonctionnement d’ensemble, porter des choses sensibles, répondre d’un secteur de bout en bout.' },
  { code: 'NS-3', nom: 'Accès étendu',     de: 13, a: 15, peut: 'Décider dans son domaine, à l’intérieur du cadre convenu.' },
  { code: 'NS-4', nom: 'Accès privilégié', de: 16, a: 18, peut: 'Être consultée sur les orientations; me remplacer dans les décisions courantes.' },
  { code: 'NS-5', nom: 'Accès total',      de: 19, a: 20, peut: 'Tout savoir, tout décider — avec moi (19), ou en propre (20).' }
];

export const SPHERES = { personnel: 'Personnelle', professionnel: 'Professionnelle', les_deux: 'Personnelle et professionnelle' };

// Durée de validité de la carte selon la classe : plus courte en haut de l’échelle (plus on a de pouvoir, plus souvent on revoit).
// ⚠ La base calcule les vraies dates avec prive.duree_validite() (migration 20261130) : garder les deux identiques.
export const DUREES_VALIDITE = [
  { de: 1,  a: 4,  mois: 60, lib: '5 ans' },
  { de: 5,  a: 8,  mois: 36, lib: '3 ans' },
  { de: 9,  a: 12, mois: 24, lib: '2 ans' },
  { de: 13, a: 15, mois: 12, lib: '1 an' },
  { de: 16, a: 18, mois: 6,  lib: '6 mois' },
  { de: 19, a: 20, mois: 3,  lib: '3 mois' }
];
export const RENOUVELER_AVANT_JOURS = 30; // « À renouveler » = expirée, ou expire dans 30 jours ou moins
export const dureeValidite = g => DUREES_VALIDITE.find(d => g >= d.de && g <= d.a);
// Dates en AAAA-MM-JJ, à l’heure de l’Est (comme la base).
export const aujourdhuiISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// Dernier jour de validité (inclus) : début + durée − 1 jour. Ex. 2026-11-30 + 1 an → 2027-11-29.
export function finValidite(duISO, g) {
  const [y, m, d] = duISO.split('-').map(Number), dt = new Date(Date.UTC(y, m - 1 + dureeValidite(g).mois, d));
  if (dt.getUTCDate() !== d) dt.setUTCDate(0); // 31 → dernier jour du mois (comme l’arithmétique d’intervalles de Postgres)
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}
const joursEntre = (aISO, bISO) => Math.round((Date.parse(bISO) - Date.parse(aISO)) / 86400000);
// État de validité d’une période : { du, au, statut: 'valide' | 'bientot' | 'expiree', jours (restants, négatif si expirée) } ou null.
export function etatValidite(du, au) {
  if (!du || !au) return null;
  const jours = joursEntre(aujourdhuiISO(), au);
  return { du, au, jours, statut: jours < 0 ? 'expiree' : jours <= RENOUVELER_AVANT_JOURS ? 'bientot' : 'valide' };
}
// Date courte pour la carte (comme un passeport) : 30 nov. 2026.
export const dateCourte = iso => iso ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso + 'T00:00:00Z')) : '';
export const dateLongue = iso => iso ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso + 'T00:00:00Z')) : '';

// Nuancier des domaines (Réglages › Domaines de vie › Couleur de fiche). Un domaine sans couleur reçoit le gris.
export const COULEURS_DOMAINE = [
  ['Blanc cassé', '#e8e4d8'], ['Rouge brique', '#a63a2e'], ['Ocre', '#c9971f'], ['Vert sauge', '#5d7a63'],
  ['Bleu doux', '#5b7fa6'], ['Prune', '#7d4453'], ['Gris pierre', '#8a8578'], ['Lavande', '#7a6a9f'], ['Ardoise', '#33566e']
];
const GRIS_SANS_DOMAINE = '#5b6770';

const ENCRE = { claire: '#eceee9', or: '#d8b45e', charbon: '#191b1d' };

export const classeDe = g => CLASSES.find(c => g >= c.de && g <= c.a);
export const etapeDe = g => g - classeDe(g).de + 1;
export const niveauSecurite = g => NIVEAUX_SECURITE.find(n => g >= n.de && g <= n.a);
export const codeGrade = g => g === 20 ? 'VI' : classeDe(g).r + '.' + etapeDe(g);

/* =====================================================================
   2. PLAQUETTE (géométrie arrêtée : ne pas modifier)
   viewBox 80 × 104. Marque de classe en haut, barres dessous, écart de 8 entre les deux sur les 20 niveaux,
   bloc centré verticalement (centre = 52). Encre claire 1–12, or 13–20, cadre double or dès 16.
   19 : double anneau (r 21 et 17,4) + losange plein, 1 barre. 20 : disque plein or r 21 (= diamètre extérieur
   du 19), losange évidé charbon, 2 barres, sans anneau.
   ===================================================================== */
const LOSANGE = '40,19 56,35 40,51 24,35';
function marqueClasse(classe, m) {
  switch (classe.losange) {
    case 'vide':   return `<polygon points="${LOSANGE}" fill="none" stroke="${m}" stroke-width="2.4"/>`;
    case 'point':  return `<polygon points="${LOSANGE}" fill="none" stroke="${m}" stroke-width="2.4"/><circle cx="40" cy="35" r="3.4" fill="${m}"/>`;
    case 'moitié': return `<polygon points="40,19 40,51 24,35" fill="${m}"/><polygon points="${LOSANGE}" fill="none" stroke="${m}" stroke-width="2.4"/>`;
    case 'plein':  return `<polygon points="${LOSANGE}" fill="${m}"/>`;
    case 'double': return `<polygon points="${LOSANGE}" fill="none" stroke="${m}" stroke-width="2.4"/><polygon points="40,27 48,35 40,43 32,35" fill="${m}"/>`;
  }
  return '';
}

export function plaquetteSVG(grade, largeur = 148) {
  const classe = classeDe(grade), etape = etapeDe(grade);
  const special = grade >= 16;
  const m = grade >= 13 ? ENCRE.or : ENCRE.claire;
  let marque, haut, basMarque;
  if (grade === 19) {
    marque = `<circle cx="40" cy="35" r="21" fill="none" stroke="${m}" stroke-width="1.7"/>`
           + `<circle cx="40" cy="35" r="17.4" fill="none" stroke="${m}" stroke-width="1.1"/>`
           + `<polygon points="40,25.5 49.5,35 40,44.5 30.5,35" fill="${m}"/>`;
    haut = 14; basMarque = 56;
  } else if (grade === 20) {
    marque = `<circle cx="40" cy="35" r="21" fill="${m}"/>`
           + `<polygon points="40,25.5 49.5,35 40,44.5 30.5,35" fill="${ENCRE.charbon}"/>`;
    haut = 14; basMarque = 56;
  } else {
    marque = marqueClasse(classe, m);
    haut = 19; basMarque = 51;
  }
  const ECART = 8, PAS = 9.5, H_BARRE = 6;
  const y0 = basMarque + ECART;
  let barres = '';
  for (let k = 0; k < etape; k++) barres += `<rect x="23" y="${y0 + k * PAS}" width="34" height="${H_BARRE}" fill="${m}"/>`;
  const bas = y0 + (etape - 1) * PAS + H_BARRE;
  const dy = 52 - (haut + bas) / 2;
  const cadre = special ? ENCRE.or : 'rgba(236,238,233,.30)';
  let s = `<svg class="plaquette" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 104" width="${largeur}" height="${Math.round(largeur * 1.3)}" role="img" aria-label="${ariaPlaquette(grade)}">`;
  s += `<polygon points="8,5 72,5 72,99 8,99" fill="${ENCRE.charbon}" stroke="${cadre}" stroke-width="${special ? 1.8 : 1}"/>`;
  if (special) s += `<polygon points="11.5,8.5 68.5,8.5 68.5,95.5 11.5,95.5" fill="none" stroke="${ENCRE.or}" stroke-width="0.8"/>`;
  return s + `<g transform="translate(0,${dy})">${marque}${barres}</g></svg>`;
}

function ariaPlaquette(g) {
  const c = classeDe(g), e = etapeDe(g);
  if (g === 20) return 'Plaquette du niveau 20, Centre : disque plein or à losange évidé, 2 barres, cadre double or, pièce unique';
  if (g === 19) return 'Plaquette du niveau 19, Codirection : médaillon à double anneau, 1 barre, cadre double or';
  return `Plaquette du niveau ${g} : losange ${c.losange} (classe ${c.r}, ${c.nom}), ${e} barre${e > 1 ? 's' : ''}, `
    + `${g >= 13 ? 'encre or' : 'encre claire'}${g >= 16 ? ', cadre double or' : ''}`;
}

// Description en mots de la plaquette (export .txt).
function plaquetteEnMots(g) {
  if (g === 20) return 'disque plein or à losange évidé, 2 barres, cadre double or';
  if (g === 19) return 'médaillon à double anneau, 1 barre, cadre double or';
  const e = etapeDe(g);
  return `losange ${classeDe(g).losange}, ${e} barre${e > 1 ? 's' : ''}, ${g >= 13 ? 'encre or' : 'encre claire'}${g >= 16 ? ', cadre double or' : ''}`;
}

/* =====================================================================
   2 bis. CODE-BARRES CODE 128 (jeu B) du n° personnel (RM-AAAA-II-NNN), pour la carte
   Norme ISO/IEC 15417 : départ B (104), un symbole par caractère (valeur = code ASCII − 32), clé de contrôle
   = (104 + Σ valeur × position) modulo 103, arrêt. Chaque symbole = 6 largeurs (barre, espace, barre…) qui font
   11 modules; l’arrêt en fait 13. Zone de silence de 10 modules de chaque côté (obligatoire pour la lecture).
   ===================================================================== */
const C128 = ['212222','222122','222221','121223','121322','131222','122213','122312','132212','221213','221312','231212','112232','122132',
  '122231','113222','123122','123221','223211','221132','221231','213212','223112','312131','311222','321122','321221','312212','322112',
  '322211','212123','212321','232121','111323','131123','131321','112313','132113','132311','211313','231113','231311','112133','112331',
  '132131','113123','113321','133121','313121','211331','231131','213113','213311','213131','311123','311321','331121','312113','312311',
  '332111','314111','221411','431111','111224','111422','121124','121421','141122','141221','112214','112412','122114','122411','142112',
  '142211','241211','221114','413111','241112','134111','111242','121142','121241','114212','124112','124211','411212','421112','421211',
  '212141','214121','412121','111143','111341','131141','114113','114311','411113','411311','113141','114131','311141','411131','211412',
  '211214','211232','2331112'];
// Largeurs successives (barre, espace, barre…) en modules, zone de silence non comprise. null si un caractère est hors du jeu B.
export function code128B(texte) {
  const vals = [...String(texte)].map(ch => ch.charCodeAt(0) - 32);
  if (!vals.length || vals.some(v => v < 0 || v > 94)) return null;
  const cle = (104 + vals.reduce((t, v, i) => t + v * (i + 1), 0)) % 103;
  return [104, ...vals, cle, 106].map(v => C128[v]).join('').split('').map(Number);
}
// SVG du code-barres : barres noires, fond transparent (aucun rectangle de fond), hauteur libre (preserveAspectRatio none).
export function codeBarresSVG(texte) {
  const l = code128B(texte); if (!l) return '';
  const SILENCE = 10, total = l.reduce((t, w) => t + w, 0) + 2 * SILENCE;
  let x = SILENCE, barres = '';
  l.forEach((w, i) => { if (i % 2 === 0) barres += `<rect x="${x}" y="0" width="${w}" height="40"/>`; x += w; });
  return `<svg class="code-barres" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} 40" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Code-barres Code 128 : ${texte}"><g fill="#000">${barres}</g></svg>`;
}

/* =====================================================================
   3. INSTALLATION
   ===================================================================== */
// Export .txt et impression d’un bloc HTML seul : partagés avec le registre des objets (lot17.js).
export function telechargerTxt(nomFichier, texte) {
  const url = URL.createObjectURL(new Blob([texte], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = nomFichier;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function imprimerHtml(html) {
  document.getElementById('impressionFiche')?.remove();
  const z = document.createElement('div'); z.id = 'impressionFiche'; z.innerHTML = html;
  document.body.appendChild(z); document.body.classList.add('imprime-fiche');
  const fin = () => { document.body.classList.remove('imprime-fiche'); z.remove(); window.removeEventListener('afterprint', fin); };
  window.addEventListener('afterprint', fin);
  setTimeout(() => window.print(), 50);
}

const aFiche = nature => nature === 'Personne' || nature === 'IA';
export function installerLot15(c) {
  const { S, esc, toast, parId } = c;
  const rendre = () => c.rendre();
  const norm = t => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  // Les deux migrations sont-elles appliquées? (sinon on n’affiche rien de neuf et on n’envoie aucune colonne inconnue)
  const migre = () => S.personnes.some(p => 'grade' in p && 'domaine_ids' in p && 'valide_jusqu_au' in p);
  const couleursMigrees = () => S.domaines.some(d => 'couleur' in d);
  const MSG_MIGRATION = 'Les fiches demandent les migrations <code>20261129_fiches_personnes.sql</code> et <code>20261130_lot16_compagnies_domaines_numeros_validite.sql</code> (dossier supabase/migrations). Exécute-les dans Supabase › SQL Editor, puis recharge ORBITE.';

  /* ---------- Domaines : liste ordonnée, couleurs ---------- */
  // Domaines d’une liste d’identifiants, dans l’ordre de Réglages › Domaines de vie (ordre stable sur toutes les cartes).
  const domainesDe = idsDom => S.domaines.filter(d => (idsDom || []).includes(d.id));
  const couleurDomaine = dm => dm?.couleur || '#8a8578';
  const bandes = doms => doms.length ? doms.map(couleurDomaine) : [GRIS_SANS_DOMAINE];

  /* ---------- Compagnies : libellé « A (Dép.) · B » ---------- */
  const libLiens = liens => liens.map(x => {
    const cie = parId(S.unites, x.compagnie_id)?.nom || 'Compagnie retirée', dep = x.departement_id ? parId(S.unites, x.departement_id)?.nom : null;
    return dep ? `${cie} (${dep})` : cie;
  }).join(' · ');

  /* ---------- Données d’une fiche (une personne, ou les valeurs du formulaire) ---------- */
  function donnees(p, liens) {
    const g = p.grade ? +p.grade : null, doms = domainesDe(p.domaine_ids);
    return {
      id: p.id || null, // lot 19 : décorations ajoutées au .txt et à l’impression
      nom: p.nom || 'Sans nom', numero: p.numero_enregistrement || null, personnel: p.numero_personnel || null, grade: g,
      validite: g ? etatValidite(p.valide_du, p.valide_jusqu_au) : null,
      domaines: doms, couleurs: bandes(doms), sphere: p.sphere || null, relation: p.relation_role || '',
      compagnies: libLiens(liens ?? c.compagniesDe(p)), notes: p.notes || '', titulaire: !!p.est_titulaire
    };
  }

  function libGrade(g) {
    const cl = classeDe(g), e = etapeDe(g);
    return `Niveau ${g} — ${NIVEAUX[g].nom} · Classe ${cl.r}, ${cl.nom} · étape ${e} sur ${cl.a - cl.de + 1} · code ${codeGrade(g)}`;
  }

  /* ---------- Zone de lecture automatique (2 lignes de 36 caractères, à la manière d’un passeport) ---------- */
  function mrz(x) {
    const t = v => norm(v).toUpperCase().replace(/[^A-Z0-9]+/g, '<').replace(/^<+|<+$/g, '');
    // 36 caractères par ligne (au lieu de 44 sur un vrai passeport) pour laisser la place au code-barres du n° personnel.
    const plein = v => (v + '<'.repeat(36)).slice(0, 36);
    const l1 = plein('ID<ORB<' + t(x.nom)); // ID = identification, ORB = ORBITE
    const l2 = plein([(x.personnel || 'RM').replace(/-/g, ''), (x.numero || 'P0000').replace('-', ''),
      x.grade ? codeGrade(x.grade).replace('.', '') : '', x.grade ? niveauSecurite(x.grade).code.replace('-', '') : '',
      x.validite ? 'EXP' + x.validite.au.slice(2).replace(/-/g, '') : ''].join('<'));
    return [l1, l2];
  }

  /* ---------- La carte, format passeport (page d’identité ISO ID-3 : 125 × 88 mm, à l’horizontale) ----------
     Toutes les mesures internes sont en cqw (1 cqw = 1/100 de la largeur de la carte) : la carte garde exactement
     ses proportions à l’écran, et s’imprime à 125 × 88 mm. Les notes ne sont pas sur la carte (elles sont dans le .txt). */
  function carte(x) {
    const g = x.grade, cl = g && classeDe(g), ns = g && niveauSecurite(g);
    const champ = (lib, val, cls = '') => `<div class="pp-champ ${cls}"><dt>${lib}</dt><dd>${val || '—'}</dd></div>`;
    const [l1, l2] = mrz(x);
    return `<article class="passeport" aria-label="Carte d’identification de ${esc(x.nom)}">
      <div class="pp-bandes" title="${esc(x.domaines.map(d => d.nom).join(' · ') || 'Domaine non attribué')}">${x.couleurs.map(col => `<i style="background:${esc(col)}"></i>`).join('')}</div>
      <header class="pp-tete"><span>Identification</span><span>N° d’enregistrement ${x.numero ? esc(x.numero) : '<i>à l’enregistrement</i>'}</span></header>
      ${x.validite?.statut === 'expiree' ? '<div class="pp-tampon" aria-label="Carte expirée">Expirée</div>' : ''}
      <div class="pp-corps">
        <div class="pp-photo">${g ? plaquetteSVG(g, 160) + `<b>${codeGrade(g)}</b>` : '<span class="pp-sans">Aucun grade</span>'}</div>
        <dl class="pp-champs">
          ${champ('Nom', esc(x.nom), 'large pp-nom')}
          ${champ('N° personnel', x.personnel ? `<b class="pp-numero">${esc(x.personnel)}</b>` : '<i>à l’enregistrement</i>')}
          ${champ('Délivrée le', x.validite ? esc(dateCourte(x.validite.du)) : '')}
          ${champ('Valide jusqu’au', x.validite ? `<span class="pp-${x.validite.statut}">${esc(dateCourte(x.validite.au))}</span>` : '')}
          ${champ('Grade', g ? `${g} — ${esc(NIVEAUX[g].nom)} · classe ${cl.r}, ${esc(cl.nom)} · étape ${etapeDe(g)} sur ${cl.a - cl.de + 1}` : '', 'large')}
          ${champ('Niveau de sécurité', g ? `<b>${ns.code} · ${esc(ns.nom)}</b> — ${esc(ns.peut)}` : '', 'large pp-ns')}
          ${champ('Filière', g ? (g >= 13 ? 'Direction' : 'Exécution') : '')}
          ${champ('Sphère', x.sphere ? esc(SPHERES[x.sphere]) : '', 'pp-sphere')}
          ${champ('Domaines', x.domaines.map(d => `<span class="pp-dom"><i style="background:${esc(couleurDomaine(d))}"></i>${esc(d.nom)}</span>`).join(''), 'large pp-doms')}
          ${champ('Compagnies', esc(x.compagnies), 'large')}
          ${champ('Relation / rôle', esc(x.relation), 'large')}
        </dl>
      </div>
      <footer class="pp-pied">
        <div class="pp-mrz" aria-hidden="true"><div>${esc(l1)}</div><div>${esc(l2)}</div></div>
        <div class="pp-cb">${x.personnel ? codeBarresSVG(x.personnel) + `<span>${esc(x.personnel)}</span>` : '<span class="pp-cb-vide">Code-barres (n° personnel) au 1<sup>er</sup> enregistrement avec un grade</span>'}</div>
      </footer>
    </article>`;
  }

  // Pastille de liste : plaquette 24 px + code (le code lève le doute à cette taille).
  function pastille(p) {
    if (!p || !p.grade) return '';
    const ns = niveauSecurite(p.grade);
    const st = etatValidite(p.valide_du, p.valide_jusqu_au)?.statut;
    return `<span class="pastille-grade ${st === 'expiree' ? 'expiree' : ''}" title="${esc(`Niveau ${p.grade} — ${NIVEAUX[p.grade].nom} · ${ns.code} ${ns.nom}${st === 'expiree' ? ' · carte expirée' : ''}`)}">${plaquetteSVG(p.grade, 18)}<b>${codeGrade(p.grade)}${st === 'expiree' ? ' ⚠' : ''}</b></span>`;
  }
  // Petite barre verticale de bandes (une par domaine) pour les listes.
  const barreDomaines = p => `<span class="barre-doms" aria-hidden="true">${bandes(domainesDe(p.domaine_ids)).map(col => `<i style="background:${esc(col)}"></i>`).join('')}</span>`;

  /* ---------- Export .txt et impression ---------- */
  function texte(x) {
    const L = ['IDENTIFICATION', '==============', '',
      `Nom : ${x.nom}`, `N° personnel : ${x.personnel || '(attribué à l’enregistrement)'}`, `N° d’enregistrement : ${x.numero || '(attribué à l’enregistrement)'}`,
      `Validité : ${x.validite ? `du ${dateLongue(x.validite.du)} au ${dateLongue(x.validite.au)} (${x.validite.statut === 'expiree' ? 'EXPIRÉE' : x.validite.statut === 'bientot' ? `expire dans ${x.validite.jours} j` : 'valide'}; durée de la classe : ${dureeValidite(x.grade).lib})` : '—'}`,
      `Domaines : ${x.domaines.map(d => d.nom).join(', ') || 'aucun'}`,
      `Compagnies : ${x.compagnies || 'aucune'}`];
    if (x.sphere) L.push(`Sphère : ${SPHERES[x.sphere]}`);
    if (x.relation) L.push(`Relation / rôle : ${x.relation}`);
    L.push('');
    if (x.grade) {
      const ns = niveauSecurite(x.grade);
      L.push(`Grade : ${libGrade(x.grade)}`, `Filière : ${classeDe(x.grade).filiere}`, `Description : ${NIVEAUX[x.grade].desc}`,
        `Plaquette : ${plaquetteEnMots(x.grade)}`, '', `Niveau de sécurité : ${ns.code} — ${ns.nom}`, `Ce que la personne peut : ${ns.peut}`);
    } else L.push('Grade : aucun');
    if (x.notes) L.push('', 'Notes :', x.notes);
    const decos = x.id && c.texteDecorations ? c.texteDecorations(x.id) : ''; // lot 19
    if (decos) L.push(decos);
    return L.join('\n') + '\n';
  }
  function telecharger(x) {
    telechargerTxt(['fiche', x.personnel, norm(x.nom).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')].filter(Boolean).join('-') + '.txt', texte(x));
  }
  function imprimer(x) { imprimerHtml(carte(x) + (x.id && c.htmlDecorations ? c.htmlDecorations(x.id) : '')); } // lot 19 : décorations sous la carte

  /* =====================================================================
     4. SECTION « FICHE » DANS LA FICHE D’UNE PERSONNE
     ===================================================================== */
  const titulaireAutre = p => S.personnes.find(x => x.est_titulaire && x.id !== p.id);

  // Le 20 n’est grisé que si une AUTRE fiche est déjà « ma fiche ». Sinon, le choisir coche « C’est ma fiche ».
  function optionsGrade(val, autre) {
    return `<option value="">— Aucun grade</option>` + CLASSES.map(cl => `<optgroup label="Classe ${cl.r} · ${esc(cl.nom)}">${
      Array.from({ length: cl.a - cl.de + 1 }, (_, i) => cl.de + i).map(g =>
        `<option value="${g}" ${g === val ? 'selected' : ''} ${g === 20 && autre ? 'disabled' : ''}>${g} — ${esc(NIVEAUX[g].nom)}${g === 20 ? (autre ? ` (réservé à ${esc(autre.nom)})` : ' (ma fiche)') : ''}</option>`).join('')
    }</optgroup>`).join('');
  }

  function sectionFiche(p) {
    if (!migre()) return '';
    const autre = titulaireAutre(p), choisis = p.domaine_ids || [];
    const doms = S.domaines.filter(d => d.actif !== false || choisis.includes(d.id));
    return `<fieldset class="fiche-perso" data-fiche ${p.nature && !aFiche(p.nature) ? 'hidden' : ''}>
      <legend>Fiche ${p.numero_personnel ? '· ' + esc(p.numero_personnel) + ' · ' + esc(p.numero_enregistrement || '') : ''}</legend>
      <input type="hidden" name="renouveler" value="">
      <label class="champ"><span>Grade</span><select name="grade">${optionsGrade(p.grade ? +p.grade : null, autre)}</select></label>
      ${autre ? '' : `<label class="champ case case-titulaire"><input type="checkbox" name="est_titulaire" ${p.est_titulaire ? 'checked' : ''}><span>C’est ma fiche (seule fiche qui peut porter le niveau 20 — Centre)</span></label>`}
      <div class="champ large"><span>Domaines (un ou plusieurs : une bande de couleur chacun sur la carte)</span>
        <div class="choix-domaines">${doms.map(d => `<label class="puce-dom" style="--dom:${esc(couleurDomaine(d))}"><input type="checkbox" name="domaine_ids" value="${d.id}" ${choisis.includes(d.id) ? 'checked' : ''}><i></i>${esc(d.nom)}</label>`).join('') || '<span class="aide">Aucun domaine : ajoute-les dans Réglages › Domaines de vie.</span>'}</div></div>
      <label class="champ"><span>Sphère</span><select name="sphere"><option value="">—</option>${Object.entries(SPHERES).map(([k, l]) => `<option value="${k}" ${k === p.sphere ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="champ"><span>Relation / rôle</span><input name="relation_role" value="${esc(p.relation_role)}" placeholder="Ex. voisin, prête sa remorque" autocomplete="off"></label>
      <div class="champ large apercu-fiche" aria-live="polite"></div>
      <div class="champ large boutons-fiche"><div class="rangee">
        <button type="button" class="btn" data-imprimer-fiche>🖨 Imprimer / PDF (125 × 88 mm)</button>
        <button type="button" class="btn" data-txt-fiche>⬇ Fiche .txt</button>
        ${p.grade ? '<button type="button" class="btn" data-renouveler>↻ Renouveler la carte</button>' : ''}
      </div><span class="aide">La carte suit le formulaire en direct (compagnies comprises). Les deux numéros sont attribués au premier enregistrement avec un grade. Validité selon la classe (I : 5 ans · II : 3 ans · III : 2 ans · IV : 1 an · V : 6 mois · VI : 3 mois), redémarrée à chaque changement de grade ou par « Renouveler la carte ». Les notes ne sont pas sur la carte : elles sont dans le .txt.</span></div>
    </fieldset>`;
  }

  // Valeurs du formulaire → données de fiche (pour l’aperçu, l’impression et le .txt).
  function depuisFormulaire(d, p) {
    const f = d.querySelector('form'), v = k => f.elements[k]?.value?.trim() || '';
    const domIds = [...f.querySelectorAll('input[name=domaine_ids]:checked')].map(i => i.value);
    // Validité prévue : nouvelle période (aujourd’hui + durée de la classe) si le grade change ou si la carte est renouvelée.
    const g = v('grade') ? +v('grade') : null;
    let du = p.valide_du, au = p.valide_jusqu_au;
    if (g && (g !== (p.grade ? +p.grade : null) || f.elements.renouveler?.value === '1' || !du)) { du = aujourdhuiISO(); au = finValidite(du, g); }
    return donnees({
      ...p, valide_du: du, valide_jusqu_au: au, nom: v('nom') || p.nom, grade: v('grade') || null, domaine_ids: domIds, sphere: v('sphere') || null,
      relation_role: v('relation_role'), notes: f.elements.notes ? f.elements.notes.value.trim() : p.notes,
      est_titulaire: f.elements.est_titulaire ? f.elements.est_titulaire.checked : p.est_titulaire
    }, c.lireCompagnies ? c.lireCompagnies(d) : undefined);
  }

  function brancherFiche(d, p) {
    const fs = d.querySelector('[data-fiche]'); if (!fs) return;
    const f = d.querySelector('form'), ap = fs.querySelector('.apercu-fiche');
    const maj = () => { ap.innerHTML = carte(depuisFormulaire(d, p)); };
    // Nature : la fiche ne s’applique qu’aux personnes.
    const nat = f.elements.nature;
    // Une personne qui a déjà un grade garde la section visible (pour pouvoir retirer le grade avant de changer de nature).
    if (nat) nat.addEventListener('change', () => { fs.hidden = !aFiche(nat.value) && !f.elements.grade.value; });
    // Ma fiche : choisir le 20 coche la case; décocher la case retire le 20.
    const tit = f.elements.est_titulaire, sel = f.elements.grade;
    sel.addEventListener('change', () => {
      if (sel.value === '20' && tit && !tit.checked) { tit.checked = true; toast('Niveau 20 : cette fiche devient « ma fiche »'); }
    });
    if (tit) tit.addEventListener('change', () => {
      if (!tit.checked && sel.value === '20') { sel.value = ''; toast('Le niveau 20 est réservé à ta propre fiche : grade retiré'); }
    });
    // Tout changement dans le formulaire (y compris compagnie, département, autres compagnies) met la carte à jour.
    // (après les écouteurs ci-dessus, pour que la carte voie la case cochée ou le grade retiré)
    f.addEventListener('change', () => setTimeout(maj));
    f.addEventListener('input', () => setTimeout(maj));
    fs.querySelector('[data-imprimer-fiche]').onclick = () => imprimer(depuisFormulaire(d, p));
    fs.querySelector('[data-txt-fiche]').onclick = () => telecharger(depuisFormulaire(d, p));
    const ren = fs.querySelector('[data-renouveler]');
    if (ren) ren.onclick = () => {
      const h = f.elements.renouveler, oui = h.value !== '1';
      h.value = oui ? '1' : '';
      ren.textContent = oui ? '↻ Renouvelée à l’enregistrement (annuler)' : '↻ Renouveler la carte';
      ren.classList.toggle('primaire', oui); maj();
    };
    maj();
  }

  // Colonnes à enregistrer (fusionnées dans la ligne `personnes` par ouvrirPersonne).
  function ligneFiche(fd, p) {
    if (!migre()) return { ligne: {} };
    const nature = fd.get('nature') || p.nature || 'Personne';
    if (!aFiche(nature)) {
      if (fd.get('grade')) return { erreur: 'Une fiche (grade) ne s’applique qu’à une personne ou à une IA : choisis « — Aucun grade » avant de changer la nature.' };
      // Grade retiré en même temps que la nature change : on efface le grade (le n° personnel reste attribué).
      return { ligne: p.grade || p.est_titulaire ? { grade: null, est_titulaire: false } : {} };
    }
    const g = fd.get('grade') ? +fd.get('grade') : null;
    const titulaire = fd.has('est_titulaire');
    if (nature === 'IA' && (titulaire || g === 20)) return { erreur: 'Le niveau 20 — Centre et « C’est ma fiche » sont réservés à une personne.' };
    if (g === 20 && !titulaire) {
      const autre = titulaireAutre(p);
      return { erreur: autre ? `Le niveau 20 — Centre est réservé à ta fiche, qui est déjà ${autre.nom}.` : 'Le niveau 20 — Centre demande la case « C’est ma fiche ».' };
    }
    const choisis = fd.getAll('domaine_ids');
    const ligne = {
      grade: g, domaine_ids: S.domaines.filter(d => choisis.includes(d.id)).map(d => d.id), sphere: fd.get('sphere') || null,
      relation_role: (fd.get('relation_role') || '').trim() || null
    };
    // Renouveler : la base redémarre la période au jour même (valide_du changée) et recalcule la fin.
    if (g && fd.get('renouveler') === '1') ligne.valide_du = aujourdhuiISO();
    // La case n’existe que si aucune autre fiche n’est titulaire : on n’écrit est_titulaire que dans ce cas.
    if (!titulaireAutre(p)) ligne.est_titulaire = titulaire;
    return { ligne };
  }

  // Messages lisibles pour les contraintes de la base.
  function messageErreur(e) {
    const m = e?.message || '';
    if (/grade_20_reserve/.test(m)) return 'Le niveau 20 — Centre est réservé à ta propre fiche.';
    if (/un_seul_titulaire/.test(m)) return 'Une autre fiche est déjà marquée « C’est ma fiche ».';
    if (/fiche_personne_seulement|titulaire_personne/.test(m)) return 'Seule une personne ou une IA (pas une équipe ni une compagnie) peut avoir une fiche.';
    return 'Échec : ' + m;
  }

  /* =====================================================================
     5. FILTRES COMMUNS (sous-onglets Fiches et Par grade)
     ===================================================================== */
  // « Personnelle » ou « Professionnelle » inclut aussi les fiches « Personnelle et professionnelle ».
  function filtrer(gens, f) {
    const q = norm(f.qf);
    return gens
      .filter(p => !q || norm([p.nom, p.numero_personnel, p.numero_enregistrement, p.relation_role].join(' ')).includes(q))
      .filter(p => { if (!f.fValid) return true; const st = etatValidite(p.valide_du, p.valide_jusqu_au)?.statut;
        return f.fValid === 'a_renouveler' ? st === 'expiree' || st === 'bientot' : st === f.fValid; })
      .filter(p => !f.fDom || (f.fDom === 'aucun' ? !(p.domaine_ids || []).length : (p.domaine_ids || []).includes(f.fDom)))
      .filter(p => !f.fCie || (f.fCie === 'aucune' ? !c.compagniesDe(p).length : c.compagniesDe(p).some(x => x.compagnie_id === f.fCie)))
      .filter(p => !f.fSphere || p.sphere === f.fSphere || (f.fSphere !== 'les_deux' && p.sphere === 'les_deux'))
      .filter(p => !f.fNs || niveauSecurite(p.grade).code === f.fNs);
  }
  function barreFiltres(f, { ns = true, vides = false } = {}) {
    return `<div class="outils">
        <input type="search" id="qf" placeholder="Chercher une fiche" value="${esc(f.qf || '')}" aria-label="Chercher une fiche">
        <select id="fDom" aria-label="Domaine"><option value="">Tous les domaines</option><option value="aucun" ${f.fDom === 'aucun' ? 'selected' : ''}>Sans domaine</option>${S.domaines.map(d => `<option value="${d.id}" ${d.id === f.fDom ? 'selected' : ''}>${esc(d.nom)}</option>`).join('')}</select>
        <select id="fCie" aria-label="Compagnie"><option value="">Toutes les compagnies</option><option value="aucune" ${f.fCie === 'aucune' ? 'selected' : ''}>Sans compagnie</option>${c.compagnies().map(u => `<option value="${u.id}" ${u.id === f.fCie ? 'selected' : ''}>${esc(u.nom)}</option>`).join('')}</select>
        <select id="fSphere" aria-label="Sphère"><option value="">Toutes les sphères</option>${Object.entries(SPHERES).map(([k, l]) => `<option value="${k}" ${k === f.fSphere ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${ns ? `<select id="fNs" aria-label="Niveau de sécurité"><option value="">Tous les niveaux de sécurité</option>${NIVEAUX_SECURITE.map(n => `<option value="${n.code}" ${n.code === f.fNs ? 'selected' : ''}>${n.code} — ${n.nom}</option>`).join('')}</select>` : ''}
        <select id="fValid" aria-label="Validité"><option value="">Toutes les validités</option>${[['a_renouveler', `À renouveler (expirées ou ≤ ${RENOUVELER_AVANT_JOURS} j)`], ['expiree', 'Expirées'], ['bientot', `Expirent dans ${RENOUVELER_AVANT_JOURS} j ou moins`], ['valide', 'Valides']].map(([k, l]) => `<option value="${k}" ${k === f.fValid ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${vides ? `<label class="case-vides"><input type="checkbox" id="fVides" ${f.fVides ? 'checked' : ''}> Masquer les niveaux sans titulaire</label>` : ''}
      </div>`;
  }
  function brancherFiltres(v, ici) {
    const qf = v.querySelector('#qf');
    qf.oninput = () => { clearTimeout(ici.t); ici.t = setTimeout(() => { if (!qf.isConnected) return; S.filtres.qf = qf.value; const pos = qf.selectionStart; rendre(); const n = document.querySelector('#qf'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 200); };
    ['fDom', 'fCie', 'fSphere', 'fNs', 'fValid'].forEach(k => { const el = v.querySelector('#' + k); if (el) el.onchange = e => { S.filtres[k] = e.target.value; rendre(); }; });
    const fv = v.querySelector('#fVides'); if (fv) fv.onchange = e => { S.filtres.fVides = e.target.checked; rendre(); };
    v.querySelectorAll('[data-fiche-pers]').forEach(b => b.onclick = () => c.ouvrirPersonne(parId(S.personnes, b.dataset.fichePers)));
  }

  // Ligne de validité pour les listes.
  function libValidite(p) {
    const v = etatValidite(p.valide_du, p.valide_jusqu_au); if (!v) return '';
    const t = v.statut === 'expiree' ? `⚠ Expirée depuis le ${dateLongue(v.au)}` : v.statut === 'bientot' ? `⚠ Expire le ${dateLongue(v.au)} (dans ${v.jours} j)` : `Valide jusqu’au ${dateLongue(v.au)}`;
    return `<small class="val-${v.statut}">${esc(t)}</small>`;
  }

  /* =====================================================================
     6. SOUS-ONGLET « FICHES »
     ===================================================================== */
  function vueFiches(v) {
    if (!migre()) { v.innerHTML = `<section class="bloc"><div class="vide">${MSG_MIGRATION}</div></section>`; return; }
    const f = S.filtres;
    const gens = S.personnes.filter(p => aFiche(p.nature));
    const avecGrade = gens.filter(p => p.grade);
    const liste = filtrer(avecGrade, f).sort((a, b) => b.grade - a.grade || a.nom.localeCompare(b.nom, 'fr'));
    const sans = gens.length - avecGrade.length;
    const parNs = NIVEAUX_SECURITE.map(n => [n, avecGrade.filter(p => niveauSecurite(p.grade).code === n.code).length]);
    v.innerHTML = barreFiltres(f) + `
      <div class="ns-resume">${parNs.map(([n, k]) => `<span class="pastille" title="${esc(n.peut)}">${n.code} · ${k}</span>`).join('')}${sans ? `<span class="aide">${sans} personne${sans > 1 ? 's' : ''} sans grade : ouvre une personne pour lui en attribuer un.</span>` : ''}</div>
      ${liste.length ? `<div class="grille-fiches">${liste.map(p => {
        const ns = niveauSecurite(p.grade), doms = domainesDe(p.domaine_ids), cies = libLiens(c.compagniesDe(p));
        return `<button class="fiche-mini" data-fiche-pers="${p.id}">
          ${barreDomaines(p)}${plaquetteSVG(p.grade, 44)}
          <span class="fm-texte"><b>${esc(p.nom)}</b>
            <small>${esc(p.numero_personnel || '')} · ${codeGrade(p.grade)} ${esc(NIVEAUX[p.grade].nom)} · ${ns.code} ${esc(ns.nom)}</small>
            ${libValidite(p)}
            <small>${esc(doms.map(d => d.nom).join(' · ') || 'Sans domaine')}${p.sphere ? ' · ' + esc(SPHERES[p.sphere]) : ''}</small>
            ${cies ? `<small>${esc(cies)}</small>` : ''}
            ${p.relation_role ? `<small class="fm-rel">${esc(p.relation_role)}</small>` : ''}</span>
        </button>`; }).join('')}</div>`
      : `<section class="bloc"><div class="vide">${avecGrade.length ? 'Aucune fiche pour ces filtres.' : 'Aucune fiche pour l’instant. Ouvre une personne (sous-onglet Personnes) et choisis son grade dans la section « Fiche ».'}</div></section>`}`;
    brancherFiltres(v, vueFiches);
  }

  /* =====================================================================
     7. SOUS-ONGLET « PAR GRADE » : organigramme du 20 (en haut) au 1 (en bas)
     Une rangée par niveau : plaquette, nom, code et NS, puis les titulaires. Regroupé par classe; la ligne entre
     12 et 13 sépare l’exécution (en dessous) de la direction (au-dessus). Les niveaux vides restent affichés,
     estompés, sauf si « Masquer les niveaux sans titulaire » est coché.
     ===================================================================== */
  function vueGrades(v) {
    if (!migre()) { v.innerHTML = `<section class="bloc"><div class="vide">${MSG_MIGRATION}</div></section>`; return; }
    const f = S.filtres;
    const gens = filtrer(S.personnes.filter(p => aFiche(p.nature) && p.grade), f);
    const parNiveau = g => gens.filter(p => +p.grade === g).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const carteT = p => {
      const cie = c.compagniesDe(p)[0], nomCie = cie ? parId(S.unites, cie.compagnie_id)?.nom : '';
      const st = etatValidite(p.valide_du, p.valide_jusqu_au)?.statut;
      return `<button class="og-titulaire ${st === 'expiree' ? 'expiree' : st === 'bientot' ? 'bientot' : ''}" data-fiche-pers="${p.id}" title="${esc([p.numero_personnel, p.relation_role, st === 'expiree' ? 'Carte expirée' : st === 'bientot' ? 'Carte à renouveler bientôt' : ''].filter(Boolean).join(' · '))}">
        ${barreDomaines(p)}<span><b>${esc(p.nom)}</b>${nomCie || p.relation_role ? `<small>${esc(nomCie || p.relation_role)}</small>` : ''}</span></button>`;
    };
    const classes = CLASSES.slice().reverse();
    let html = barreFiltres(f, { ns: false, vides: true }) + '<div class="org-grades">';
    classes.forEach(cl => {
      const ns = niveauSecurite(cl.de);
      const niveaux = Array.from({ length: cl.a - cl.de + 1 }, (_, i) => cl.a - i);
      const rangs = niveaux.map(g => {
        const t = parNiveau(g);
        if (!t.length && f.fVides) return '';
        return `<div class="og-rang ${t.length ? '' : 'vide'}">
          <div class="og-insigne">${plaquetteSVG(g, 46)}<div><b>${g} · ${esc(NIVEAUX[g].nom)}</b><small>${codeGrade(g)} · ${t.length} titulaire${t.length > 1 ? 's' : ''}</small></div></div>
          <div class="og-titulaires">${t.map(carteT).join('') || '<span class="aide">Aucun titulaire</span>'}</div>
        </div>`;
      }).join('');
      if (rangs) html += `<section class="og-classe ${cl.de >= 13 ? 'direction' : ''}">
        <header><b>Classe ${cl.r} · ${esc(cl.nom)}</b><span>${esc(cl.filiere)} · ${ns.code} ${esc(ns.nom)}</span></header>${rangs}</section>`;
      if (cl.r === 'IV') html += `<div class="og-ligne" role="separator"><span>Ligne de direction — au-dessus : coordination et décisions · en dessous : exécution</span></div>`;
    });
    html += '</div>';
    if (!gens.length) html += `<section class="bloc"><div class="vide">Aucune fiche pour ces filtres.</div></section>`;
    v.innerHTML = html;
    brancherFiltres(v, vueGrades);
  }

  /* =====================================================================
     8. COULEUR D’UN DOMAINE (Réglages › Domaines de vie)
     ===================================================================== */
  function champCouleurDomaine(dm) {
    if (!couleursMigrees()) return '';
    const actuelle = dm.couleur || '';
    return `<label class="champ large"><span>Couleur de fiche (bande de ce domaine sur les cartes)</span><select name="couleur">
      <option value="">— Aucune (gris)</option>${COULEURS_DOMAINE.map(([n, h]) => `<option value="${h}" ${h === actuelle ? 'selected' : ''}>${n}</option>`).join('')}
      ${actuelle && !COULEURS_DOMAINE.some(([, h]) => h === actuelle) ? `<option value="${esc(actuelle)}" selected>${esc(actuelle)}</option>` : ''}</select></label>`;
  }
  const ligneCouleurDomaine = fd => couleursMigrees() ? { couleur: fd.get('couleur') || null } : {};

  return { sectionFiche, brancherFiche, ligneFiche, messageErreur, vueFiches, vueGrades, pastille, champCouleurDomaine, ligneCouleurDomaine,
    carte, imprimer, telecharger, plaquetteSVG, niveauSecurite, codeGrade };
}
