// ORBITE · Lot 46 : étiquette PNG d’un objet du registre (bouton « ⬇ Étiquette PNG » de la fiche, lot17.js).
// Aucune migration, aucune écriture dans la base : l’étiquette n’est PAS consignée au registre des appositions
// (décision du 21 déc. 2026 : le sceau y sert de logo, pas d’acte).
//
//   Format        PNG à fond transparent, 1 po de haut, contenant DEUX étiquettes identiques de 0,5 po superposées
//                 (une impression = deux étiquettes, à couper au milieu). Largeur selon la longueur du numéro.
//   Résolution    313 ppp = résolution de l’étiqueteuse Brother ColAura VC-500W (rouleau de 25 mm ≈ 1 po) :
//                 1 pixel = 1 point imprimé, donc aucun redimensionnement et des bords de QR nets.
//                 La résolution est écrite dans le fichier (bloc pHYs) : P-touch Editor / Color Label Editor
//                 l’importent directement à 1 po de haut.
//   Disposition   chaque étiquette : QR · numéro · sceau du Centre, tout en noir.
//                 QR  = même adresse que le tag NFC (urlTag de lot21.js : equipement.html?n=NUMÉRO, aucun secret),
//                       correction d’erreur M ou L (celle qui donne les plus gros points), zone de silence de 2 modules.
//                 Numéro = Arial / Helvetica gras, centré verticalement sur son dessin réel.
//                 Sceau  = sceau réduit de sceau.js (sceauReduitSVG, disque et anneaux sans texte) en version une couleur
//                       (option encre). Le sceau complet reste possible (sceau: 'complet'), mais illisible à 0,5 po.
//   Marges        6 px (≈ 0,5 mm) autour de chaque étiquette, donc ≈ 1 mm vierge entre les deux pour la coupe.
import { sceauSVG, sceauReduitSVG } from './sceau.js';
import { urlTag } from './lot21.js';
import { aujourdhuiISO } from './lot15.js';

export const PPP = 313;               // points par pouce de la Brother ColAura VC-500W
const HAUTEUR = PPP;                  // 1 po : la bande imprimée (rouleau de 25 mm)
const BANDE = Math.floor(HAUTEUR / 2); // 0,5 po par étiquette (156 px), deux copies superposées
const MARGE = 6;                      // px, autour de chaque étiquette (≈ 0,5 mm) : 1 mm vierge entre les deux pour la coupe
const ENCRE = '#000000';
const TAILLE_POLICE = 75;             // px ≈ 0,24 po (lettres capitales ≈ 4,4 mm)
const police = () => `bold ${TAILLE_POLICE}px Arial, Helvetica, sans-serif`;
const ZONE_QR = 2;                    // modules de zone de silence (marge transparente comprise)

// Produit la planche : deux étiquettes identiques de 0,5 po, l’une au-dessus de l’autre, sur 1 po de haut.
// sceau : 'reduit' par défaut (disque et anneaux, sans texte : le seul lisible à 0,5 po, décision du 21 déc. 2026)
//         ou 'complet' (CENTRE, n° personnel, date : textes d’environ 0,8 mm à cette taille, illisibles).
// Retourne un Blob image/png (avec la résolution écrite dans le fichier).
export async function etiquettePNG({ numero, numeroCentre = '', date = aujourdhuiISO(), sceau = 'reduit' }) {
  if (!numero) throw new Error('objet sans numéro d’enregistrement');
  const une = await etiquette({ numero, numeroCentre, date, sceau, h: BANDE });
  const c = document.createElement('canvas'); c.width = une.width; c.height = HAUTEUR;
  const x = c.getContext('2d');
  x.drawImage(une, 0, 0);
  x.drawImage(une, 0, HAUTEUR - BANDE);
  const brut = await new Promise((ok, ko) => c.toBlob(b => b ? ok(b) : ko(new Error('PNG impossible à produire')), 'image/png'));
  return avecResolution(brut, PPP);
}

// Une étiquette de h px de haut : QR · numéro · sceau.
async function etiquette({ numero, numeroCentre, date, sceau, h }) {
  const { default: qrcode } = await import('./qrcode-lib.js');
  // Le niveau de correction qui donne les plus gros modules l’emporte (L laisse un QR plus simple, donc plus gros points).
  let qr, m = 0;
  for (const niveau of ['M', 'L']) {
    const q = qrcode(0, niveau); q.addData(urlTag(numero)); q.make();
    const t = Math.floor(h / (q.getModuleCount() + 2 * ZONE_QR));
    if (t > m) { qr = q; m = t; }
  }
  if (m < 3) throw new Error('adresse trop longue pour le QR');
  const n = qr.getModuleCount(), cote = m * n, utile = h - 2 * MARGE, ecart = Math.max(16, ZONE_QR * m);
  const svg = sceau === 'reduit' ? sceauReduitSVG({ taille: utile, encre: ENCRE }) : sceauSVG({ bas: numeroCentre, date, taille: utile, encre: ENCRE });
  const img = await imageSvg(svg);

  const c = document.createElement('canvas');
  let x = c.getContext('2d');
  x.font = police();
  const larg = Math.ceil(x.measureText(numero).width);
  const xQr = Math.round((h - cote) / 2), xTexte = xQr + cote + ecart, xSceau = xTexte + larg + ecart;
  c.width = xSceau + utile + MARGE; c.height = h;               // redimensionner remet le contexte à zéro
  x = c.getContext('2d');
  x.fillStyle = ENCRE;
  const yQr = Math.round((h - cote) / 2);
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) x.fillRect(xQr + k * m, yQr + r * m, m, m);
  x.font = police(); x.textBaseline = 'alphabetic';
  const mt = x.measureText(numero);
  x.fillText(numero, xTexte, Math.round((h + mt.actualBoundingBoxAscent - mt.actualBoundingBoxDescent) / 2));
  x.drawImage(img, xSceau, MARGE, utile, utile);
  return c;
}

// Lot 53 : étiquettes des points électriques. Une étiquette = numéro (gros) · circuit (une ou deux lignes), en noir.
// Chaque image fait 1 po de haut : deux étiquettes DIFFÉRENTES de 0,5 po superposées, cinq paires côte à côte,
// séparées par un trait de coupe pointillé. points : [{ numero, lignes: [texte, …] }]. Retourne des Blob image/png.
export async function etiquettesPoints(points, paires = 5) {
  const gros = 'bold 88px Arial, Helvetica, sans-serif', petit = n => `bold ${n > 1 ? 46 : 58}px Arial, Helvetica, sans-serif`, ecart = 34, bord = 22;
  const essai = document.createElement('canvas').getContext('2d'), largeur = (t, f) => { essai.font = f; return Math.ceil(essai.measureText(t).width); };
  const M = points.map(p => { const f = petit(p.lignes.length), g = largeur(p.numero, gros), d = Math.max(0, ...p.lignes.map(t => largeur(t, f))); return { p, f, g, d, l: bord * 2 + g + ecart + d }; });
  const images = [];
  for (let i = 0; i < M.length; i += paires * 2) {
    const lot = M.slice(i, i + paires * 2), col = []; for (let k = 0; k < lot.length; k += 2) col.push(lot.slice(k, k + 2));
    const W = col.map(c => Math.max(...c.map(m => m.l))), c = document.createElement('canvas'); c.width = W.reduce((a, b) => a + b, 0); c.height = HAUTEUR;
    const x = c.getContext('2d'); x.fillStyle = ENCRE; let x0 = 0;
    col.forEach((paire, n) => {
      paire.forEach((m, r) => {
        const y = r ? HAUTEUR - BANDE : 0, milieu = (t, f, cy) => { x.font = f; const k = x.measureText(t); return cy + (k.actualBoundingBoxAscent - k.actualBoundingBoxDescent) / 2; };
        x.textBaseline = 'alphabetic'; x.textAlign = 'left'; const yg = milieu('0', gros, y + BANDE / 2); x.fillText(m.p.numero, x0 + bord, yg);
        x.textAlign = 'right'; m.p.lignes.forEach((t, j) => { const cy = y + BANDE / 2 + (j - (m.p.lignes.length - 1) / 2) * 60, yp = milieu('0', m.f, cy); x.fillText(t, x0 + W[n] - bord, yp); });
      });
      x0 += W[n]; if (n < col.length - 1) for (let y = 4; y < HAUTEUR; y += 14) x.fillRect(x0 - 1, y, 2, 6);
    });
    const brut = await new Promise((ok, ko) => c.toBlob(b => b ? ok(b) : ko(new Error('PNG impossible à produire')), 'image/png'));
    images.push(await avecResolution(brut, PPP));
  }
  return images;
}

export function telechargerBlob(blob, nomFichier) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = nomFichier;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function imageSvg(svg) {
  return new Promise((ok, ko) => {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('image du sceau illisible')); };
    img.src = url;
  });
}

/* ---------- Résolution dans le PNG (bloc pHYs, en pixels par mètre) ---------- */
// Le PNG est relu bloc par bloc; un éventuel pHYs du navigateur est retiré et le nôtre est placé juste après IHDR.
async function avecResolution(blob, ppp) {
  const src = new Uint8Array(await blob.arrayBuffer()), dv = new DataView(src.buffer);
  const morceaux = [src.subarray(0, 8)];                          // signature PNG
  for (let i = 8; i < src.length;) {
    const lg = dv.getUint32(i), type = String.fromCharCode(...src.subarray(i + 4, i + 8)), fin = i + 12 + lg;
    if (type !== 'pHYs') morceaux.push(src.subarray(i, fin));
    if (type === 'IHDR') {
      const d = new Uint8Array(9), v = new DataView(d.buffer), ppm = Math.round(ppp / 0.0254);
      v.setUint32(0, ppm); v.setUint32(4, ppm); d[8] = 1;         // 1 = unité : le mètre
      morceaux.push(bloc('pHYs', d));
    }
    i = fin;
  }
  return new Blob(morceaux, { type: 'image/png' });
}
function bloc(type, donnees) {
  const out = new Uint8Array(12 + donnees.length), v = new DataView(out.buffer);
  v.setUint32(0, donnees.length);
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  out.set(donnees, 8);
  v.setUint32(8 + donnees.length, crc32(out.subarray(4, 8 + donnees.length)));
  return out;
}
let TABLE;
function crc32(octets) {
  if (!TABLE) TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let c = 0xFFFFFFFF;
  for (const o of octets) c = TABLE[(c ^ o) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
