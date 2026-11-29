// ORBITE · Lot 15 : fiches personnes (« pièces ») dans Parties prenantes.
// Une fiche n’est pas un nouvel objet : c’est la personne du répertoire (table `personnes`), enrichie de six colonnes
// (migration supabase/migrations/20261129_fiches_personnes.sql) :
//   numero_personnel  P-0001… attribué par la base au premier grade enregistré, jamais modifié ensuite
//   domaine_id        domaine de vie (table `domaines`, la même que pour les tâches et projets); sa couleur = le bandeau
//   sphere            personnel | professionnel | les_deux
//   grade             1 à 20 (échelle fixe ci-dessous)
//   relation_role     texte libre (« Voisin, prête sa remorque »)
//   est_titulaire     ma propre fiche (une seule); seule fiche qui peut porter le niveau 20
// Le niveau de sécurité (NS-0 à NS-5) n’est jamais stocké : il est toujours déduit du grade par niveauSecurite().
// Seules les personnes de nature « Personne » ont une fiche (pas les équipes ni les compagnies).
// Où ça s’affiche : section « Fiche » dans la fiche d’une personne (aperçu en direct, imprimer, .txt),
// sous-onglet « Fiches » de Parties prenantes (filtres et tri par grade), pastille 24 px + code dans Personnes.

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
   3. INSTALLATION
   ===================================================================== */
export function installerLot15(c) {
  const { S, esc, toast, parId } = c;
  const rendre = () => c.rendre();
  const norm = t => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  // La migration est-elle appliquée? (sinon on n’affiche rien de neuf et on n’envoie aucune colonne inconnue)
  const migre = () => S.personnes.some(p => 'grade' in p);
  const couleursMigrees = () => S.domaines.some(d => 'couleur' in d);

  /* ---------- Domaines : couleur et texte lisible ---------- */
  const domaine = id => id ? parId(S.domaines, id) : null;
  const couleurDomaine = dm => dm?.couleur || (dm ? '#8a8578' : GRIS_SANS_DOMAINE);
  function texteSur(hex) {
    const n = parseInt(String(hex).replace('#', ''), 16);
    if (Number.isNaN(n)) return '#ffffff';
    const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const L = 0.2126 * lin(n >> 16 & 255) + 0.7152 * lin(n >> 8 & 255) + 0.0722 * lin(n & 255);
    return L > 0.35 ? '#26241f' : '#ffffff';
  }

  /* ---------- Données d’une fiche (une personne, ou les valeurs du formulaire) ---------- */
  function donnees(p) {
    const g = p.grade ? +p.grade : null, dm = domaine(p.domaine_id);
    return {
      nom: p.nom || 'Sans nom', numero: p.numero_personnel || null, grade: g,
      domaine: dm, couleur: couleurDomaine(dm), sphere: p.sphere || null, relation: p.relation_role || '',
      notes: p.notes || '', titulaire: !!p.est_titulaire
    };
  }

  function libGrade(g) {
    const cl = classeDe(g), e = etapeDe(g);
    return `Niveau ${g} — ${NIVEAUX[g].nom} · Classe ${cl.r}, ${cl.nom} · étape ${e} sur ${cl.a - cl.de + 1} · code ${codeGrade(g)}`;
  }

  // La pièce elle-même (aperçu, impression). Toujours sur « papier » clair, peu importe le thème.
  function carte(x) {
    const ns = x.grade ? niveauSecurite(x.grade) : null;
    const bandeau = x.domaine ? esc(x.domaine.nom) : 'Domaine non attribué';
    return `<article class="carte-fiche">
      <div class="cf-bandeau" style="background:${esc(x.couleur)};color:${texteSur(x.couleur)}">${bandeau}<span>Fiche personne</span></div>
      <div class="cf-corps">
        <div class="cf-identite">
          <h3>${esc(x.nom)}</h3>
          <div class="cf-numero">N° personnel ${x.numero ? esc(x.numero) : '<i>attribué à l’enregistrement</i>'}</div>
          ${x.sphere ? `<div class="cf-ligne"><b>Sphère</b> ${esc(SPHERES[x.sphere])}</div>` : ''}
          ${x.relation ? `<div class="cf-ligne"><b>Relation / rôle</b> ${esc(x.relation)}</div>` : ''}
        </div>
        ${x.grade ? `<div class="cf-insigne">${plaquetteSVG(x.grade, 112)}<div class="cf-code">${codeGrade(x.grade)}</div></div>` : ''}
      </div>
      ${x.grade ? `<div class="cf-grade">
          <div><b>Grade</b> ${esc(libGrade(x.grade))}</div>
          <div class="cf-aide">${esc(classeDe(x.grade).filiere)} · ${esc(NIVEAUX[x.grade].desc)}</div>
        </div>
        <div class="cf-ns"><span class="cf-ns-code">${ns.code}</span><div><b>${esc(ns.nom)}</b><div class="cf-aide">${esc(ns.peut)}</div></div></div>`
      : '<div class="cf-grade cf-aide">Aucun grade : choisis un niveau de 1 à 20 pour compléter la fiche.</div>'}
      ${x.notes ? `<div class="cf-notes"><b>Notes</b><p>${esc(x.notes).replace(/\n/g, '<br>')}</p></div>` : ''}
    </article>`;
  }

  // Pastille de liste : plaquette 24 px + code (le code lève le doute à cette taille).
  function pastille(p) {
    if (!p || !p.grade) return '';
    const ns = niveauSecurite(p.grade);
    return `<span class="pastille-grade" title="${esc(`Niveau ${p.grade} — ${NIVEAUX[p.grade].nom} · ${ns.code} ${ns.nom}`)}">${plaquetteSVG(p.grade, 18)}<b>${codeGrade(p.grade)}</b></span>`;
  }

  /* ---------- Export .txt et impression ---------- */
  function texte(x) {
    const L = ['FICHE PERSONNE', '==============', '',
      `Domaine : ${x.domaine ? x.domaine.nom : 'Domaine non attribué'}`,
      `Nom : ${x.nom}`, `N° personnel : ${x.numero || '(attribué à l’enregistrement)'}`];
    if (x.sphere) L.push(`Sphère : ${SPHERES[x.sphere]}`);
    if (x.relation) L.push(`Relation / rôle : ${x.relation}`);
    L.push('');
    if (x.grade) {
      const ns = niveauSecurite(x.grade);
      L.push(`Grade : ${libGrade(x.grade)}`, `Filière : ${classeDe(x.grade).filiere}`, `Description : ${NIVEAUX[x.grade].desc}`,
        `Plaquette : ${plaquetteEnMots(x.grade)}`, '', `Niveau de sécurité : ${ns.code} — ${ns.nom}`, `Ce que la personne peut : ${ns.peut}`);
    } else L.push('Grade : aucun');
    if (x.notes) L.push('', 'Notes :', x.notes);
    return L.join('\n') + '\n';
  }
  function telecharger(x) {
    const nomFichier = ['fiche', x.numero, norm(x.nom).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')].filter(Boolean).join('-') + '.txt';
    const url = URL.createObjectURL(new Blob([texte(x)], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = nomFichier;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function imprimer(x) {
    document.getElementById('impressionFiche')?.remove();
    const z = document.createElement('div'); z.id = 'impressionFiche'; z.innerHTML = carte(x);
    document.body.appendChild(z); document.body.classList.add('imprime-fiche');
    const fin = () => { document.body.classList.remove('imprime-fiche'); z.remove(); window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin);
    setTimeout(() => window.print(), 50);
  }

  /* =====================================================================
     4. SECTION « FICHE » DANS LA FICHE D’UNE PERSONNE
     ===================================================================== */
  const titulaireAutre = p => S.personnes.find(x => x.est_titulaire && x.id !== p.id);

  function optionsGrade(val, titulaire) {
    return `<option value="">— Aucun grade</option>` + CLASSES.map(cl => `<optgroup label="Classe ${cl.r} · ${esc(cl.nom)}">${
      Array.from({ length: cl.a - cl.de + 1 }, (_, i) => cl.de + i).map(g =>
        `<option value="${g}" ${g === val ? 'selected' : ''} ${g === 20 && !titulaire ? 'disabled' : ''}>${g} — ${esc(NIVEAUX[g].nom)}${g === 20 ? ' (ma fiche seulement)' : ''}</option>`).join('')
    }</optgroup>`).join('');
  }

  function sectionFiche(p) {
    if (!migre()) return '';
    const autre = titulaireAutre(p);
    const doms = S.domaines.filter(d => d.actif !== false || d.id === p.domaine_id);
    return `<fieldset class="fiche-perso" data-fiche ${p.nature && p.nature !== 'Personne' ? 'hidden' : ''}>
      <legend>Fiche ${p.numero_personnel ? '· ' + esc(p.numero_personnel) : ''}</legend>
      <label class="champ"><span>Grade</span><select name="grade">${optionsGrade(p.grade ? +p.grade : null, !!p.est_titulaire)}</select></label>
      <label class="champ"><span>Domaine</span><select name="domaine_id"><option value="">—</option>${doms.map(d => `<option value="${d.id}" ${d.id === p.domaine_id ? 'selected' : ''}>${esc(d.nom)}</option>`).join('')}</select></label>
      <label class="champ"><span>Sphère</span><select name="sphere"><option value="">—</option>${Object.entries(SPHERES).map(([k, l]) => `<option value="${k}" ${k === p.sphere ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="champ"><span>Relation / rôle</span><input name="relation_role" value="${esc(p.relation_role)}" placeholder="Ex. voisin, prête sa remorque" autocomplete="off"></label>
      ${autre ? '' : `<label class="champ large case-titulaire"><span><input type="checkbox" name="est_titulaire" ${p.est_titulaire ? 'checked' : ''}> C’est ma fiche (seule fiche qui peut porter le niveau 20 — Centre)</span></label>`}
      <div class="champ large apercu-fiche" aria-live="polite"></div>
      <div class="champ large boutons-fiche"><div class="rangee">
        <button type="button" class="btn" data-imprimer-fiche>🖨 Imprimer / PDF</button>
        <button type="button" class="btn" data-txt-fiche>⬇ Fiche .txt</button>
      </div><span class="aide">L’aperçu suit le formulaire en direct; le n° personnel est attribué au premier enregistrement avec un grade.</span></div>
    </fieldset>`;
  }

  // Valeurs du formulaire → données de fiche (pour l’aperçu, l’impression et le .txt).
  function depuisFormulaire(d, p) {
    const f = d.querySelector('form'), v = k => f.elements[k]?.value?.trim() || '';
    return donnees({
      ...p, nom: v('nom') || p.nom, grade: v('grade') || null, domaine_id: v('domaine_id') || null, sphere: v('sphere') || null,
      relation_role: v('relation_role'), notes: f.elements.notes ? f.elements.notes.value.trim() : p.notes,
      est_titulaire: f.elements.est_titulaire ? f.elements.est_titulaire.checked : p.est_titulaire
    });
  }

  function brancherFiche(d, p) {
    const fs = d.querySelector('[data-fiche]'); if (!fs) return;
    const f = d.querySelector('form'), ap = fs.querySelector('.apercu-fiche');
    const maj = () => { ap.innerHTML = carte(depuisFormulaire(d, p)); };
    // Nature : la fiche ne s’applique qu’aux personnes.
    const nat = f.elements.nature;
    // Une personne qui a déjà un grade garde la section visible (pour pouvoir retirer le grade avant de changer de nature).
    if (nat) nat.addEventListener('change', () => { fs.hidden = nat.value !== 'Personne' && !f.elements.grade.value; });
    // Ma fiche : le niveau 20 n’est offert qu’ici.
    const tit = f.elements.est_titulaire, sel = f.elements.grade;
    if (tit) tit.addEventListener('change', () => {
      const g = sel.value; sel.innerHTML = optionsGrade(g ? +g : null, tit.checked);
      if (!tit.checked && g === '20') { sel.value = ''; toast('Le niveau 20 est réservé à ta propre fiche'); }
      maj();
    });
    ['grade', 'domaine_id', 'sphere', 'relation_role', 'nom', 'notes'].forEach(k => {
      const el = f.elements[k]; if (el) { el.addEventListener('input', maj); el.addEventListener('change', maj); }
    });
    fs.querySelector('[data-imprimer-fiche]').onclick = () => imprimer(depuisFormulaire(d, p));
    fs.querySelector('[data-txt-fiche]').onclick = () => telecharger(depuisFormulaire(d, p));
    maj();
  }

  // Colonnes à enregistrer (fusionnées dans la ligne `personnes` par ouvrirPersonne).
  function ligneFiche(fd, p) {
    if (!migre()) return { ligne: {} };
    const nature = fd.get('nature') || p.nature || 'Personne';
    if (nature !== 'Personne') {
      if (fd.get('grade')) return { erreur: 'Une fiche (grade) ne s’applique qu’à une personne : choisis « — Aucun grade » avant de changer la nature.' };
      // Grade retiré en même temps que la nature change : on efface le grade (le n° personnel reste attribué).
      return { ligne: p.grade || p.est_titulaire ? { grade: null, est_titulaire: false } : {} };
    }
    const g = fd.get('grade') ? +fd.get('grade') : null;
    const titulaire = fd.has('est_titulaire');
    if (g === 20 && !titulaire) return { erreur: 'Le niveau 20 — Centre est réservé à ta propre fiche (case « C’est ma fiche »).' };
    const ligne = {
      grade: g, domaine_id: fd.get('domaine_id') || null, sphere: fd.get('sphere') || null,
      relation_role: (fd.get('relation_role') || '').trim() || null
    };
    // La case n’existe que si aucune autre fiche n’est titulaire : on n’écrit est_titulaire que dans ce cas.
    if (!titulaireAutre(p)) ligne.est_titulaire = titulaire;
    return { ligne };
  }

  // Messages lisibles pour les contraintes de la base.
  function messageErreur(e) {
    const m = e?.message || '';
    if (/grade_20_reserve/.test(m)) return 'Le niveau 20 — Centre est réservé à ta propre fiche.';
    if (/un_seul_titulaire/.test(m)) return 'Une autre fiche est déjà marquée « C’est ma fiche ».';
    if (/fiche_personne_seulement|titulaire_personne/.test(m)) return 'Seule une personne (pas une équipe ni une compagnie) peut avoir une fiche.';
    return 'Échec : ' + m;
  }

  /* =====================================================================
     5. SOUS-ONGLET « FICHES » DE PARTIES PRENANTES
     ===================================================================== */
  function vueFiches(v) {
    if (!migre()) {
      v.innerHTML = `<section class="bloc"><div class="vide">Les fiches demandent la migration <code>supabase/migrations/20261129_fiches_personnes.sql</code>. Exécute-la dans Supabase › SQL Editor, puis recharge ORBITE.</div></section>`;
      return;
    }
    const f = S.filtres, q = norm(f.qf);
    const gens = S.personnes.filter(p => p.nature === 'Personne');
    const avecGrade = gens.filter(p => p.grade);
    const liste = avecGrade
      .filter(p => !q || norm([p.nom, p.numero_personnel, p.relation_role].join(' ')).includes(q))
      .filter(p => !f.fDom || (f.fDom === 'aucun' ? !p.domaine_id : p.domaine_id === f.fDom))
      // « Personnelle » ou « Professionnelle » inclut aussi les fiches « Personnelle et professionnelle ».
      .filter(p => !f.fSphere || p.sphere === f.fSphere || (f.fSphere !== 'les_deux' && p.sphere === 'les_deux'))
      .filter(p => !f.fNs || niveauSecurite(p.grade).code === f.fNs)
      .sort((a, b) => b.grade - a.grade || a.nom.localeCompare(b.nom, 'fr'));
    const sans = gens.length - avecGrade.length;
    const parNs = NIVEAUX_SECURITE.map(n => [n, avecGrade.filter(p => niveauSecurite(p.grade).code === n.code).length]);
    v.innerHTML = `<div class="outils">
        <input type="search" id="qf" placeholder="Chercher une fiche" value="${esc(f.qf || '')}" aria-label="Chercher une fiche">
        <select id="fDom" aria-label="Domaine"><option value="">Tous les domaines</option><option value="aucun" ${f.fDom === 'aucun' ? 'selected' : ''}>Sans domaine</option>${S.domaines.map(d => `<option value="${d.id}" ${d.id === f.fDom ? 'selected' : ''}>${esc(d.nom)}</option>`).join('')}</select>
        <select id="fSphere" aria-label="Sphère"><option value="">Toutes les sphères</option>${Object.entries(SPHERES).map(([k, l]) => `<option value="${k}" ${k === f.fSphere ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select id="fNs" aria-label="Niveau de sécurité"><option value="">Tous les niveaux de sécurité</option>${NIVEAUX_SECURITE.map(n => `<option value="${n.code}" ${n.code === f.fNs ? 'selected' : ''}>${n.code} — ${n.nom}</option>`).join('')}</select>
      </div>
      <div class="ns-resume">${parNs.map(([n, k]) => `<span class="pastille" title="${esc(n.peut)}">${n.code} · ${k}</span>`).join('')}${sans ? `<span class="aide">${sans} personne${sans > 1 ? 's' : ''} sans grade : ouvre une personne pour lui en attribuer un.</span>` : ''}</div>
      ${liste.length ? `<div class="grille-fiches">${liste.map(p => {
        const x = donnees(p), ns = niveauSecurite(p.grade);
        return `<button class="fiche-mini" data-fiche-pers="${p.id}" style="--dom:${esc(x.couleur)}">
          ${plaquetteSVG(p.grade, 44)}
          <span class="fm-texte"><b>${esc(p.nom)}</b>
            <small>${esc(p.numero_personnel || '')} · ${codeGrade(p.grade)} ${esc(NIVEAUX[p.grade].nom)}</small>
            <small>${ns.code} ${esc(ns.nom)}${x.domaine ? ' · ' + esc(x.domaine.nom) : ''}${p.sphere ? ' · ' + esc(SPHERES[p.sphere]) : ''}</small>
            ${p.relation_role ? `<small class="fm-rel">${esc(p.relation_role)}</small>` : ''}</span>
        </button>`; }).join('')}</div>`
      : `<section class="bloc"><div class="vide">${avecGrade.length ? 'Aucune fiche pour ces filtres.' : 'Aucune fiche pour l’instant. Ouvre une personne (sous-onglet Personnes) et choisis son grade dans la section « Fiche ».'}</div></section>`}`;
    const qf = v.querySelector('#qf');
    qf.oninput = () => { clearTimeout(vueFiches.t); vueFiches.t = setTimeout(() => { S.filtres.qf = qf.value; const pos = qf.selectionStart; rendre(); const n = document.querySelector('#qf'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 200); };
    ['fDom', 'fSphere', 'fNs'].forEach(k => v.querySelector('#' + k).onchange = e => { S.filtres[k] = e.target.value; rendre(); });
    v.querySelectorAll('[data-fiche-pers]').forEach(b => b.onclick = () => c.ouvrirPersonne(parId(S.personnes, b.dataset.fichePers)));
  }

  /* =====================================================================
     6. COULEUR D’UN DOMAINE (Réglages › Domaines de vie)
     ===================================================================== */
  function champCouleurDomaine(dm) {
    if (!couleursMigrees()) return '';
    const actuelle = dm.couleur || '';
    return `<label class="champ large"><span>Couleur de fiche (bandeau des fiches personnes)</span><select name="couleur">
      <option value="">— Aucune (gris)</option>${COULEURS_DOMAINE.map(([n, h]) => `<option value="${h}" ${h === actuelle ? 'selected' : ''}>${n}</option>`).join('')}
      ${actuelle && !COULEURS_DOMAINE.some(([, h]) => h === actuelle) ? `<option value="${esc(actuelle)}" selected>${esc(actuelle)}</option>` : ''}</select></label>`;
  }
  const ligneCouleurDomaine = fd => couleursMigrees() ? { couleur: fd.get('couleur') || null } : {};

  return { sectionFiche, brancherFiche, ligneFiche, messageErreur, vueFiches, pastille, champCouleurDomaine, ligneCouleurDomaine,
    carte, imprimer, telecharger, plaquetteSVG, niveauSecurite, codeGrade };
}
