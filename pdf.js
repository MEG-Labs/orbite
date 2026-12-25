// ORBITE · Lot 39 : export PDF d’une fiche (bouton « PDF ▾ » de chaque fiche).
//   « PDF » (par défaut) : en-tête du Centre, sceau du Centre à la dernière page, apposition consignée dans
//                          sceaux_apposes (type_acte 'document', numero_acte = numéro de la fiche, document = nom du fichier).
//   « PDF sans en-tête » : aucun nom (ni Centre ni ORBITE), aucun sceau, rien de consigné.
// Vrai fichier .pdf produit dans le navigateur par jsPDF (jspdf.umd.min.js, licence MIT, intégré au dépôt et chargé au
// premier export seulement; fonctionne hors ligne). Format Lettre (8,5 × 11 po) portrait, marges 0,75 po, noir sur blanc
// (seul le sceau est en couleur). Polices standard du PDF (Helvetica, Times, Courier) : le texte reste sélectionnable.
// Le PDF reprend la fiche ENREGISTRÉE (pas les modifications en cours dans la fenêtre) et se télécharge (PC et Android).
//
// Ce fichier : le moteur de mise en page (spec → PDF), le bouton et son menu, la consignation.
// Ce que contient chaque type de fiche : pdf-fiches.js (constructeurs), installé par app.js.
//
// Spec d’un document :
//   { genre: 'Tâche', numero: 'TCH-0386', titre, sous, champs: [[libellé, valeur, { large }]...],
//     blocs: [ { t: 'texte'|'md'|'table'|'champs'|'section'|'liste', titre, ... } ], sommaire: bool, acte_id }
//   texte : v (texte brut, retours de ligne gardés) · md : v (Markdown des notes ORBITE) · liste : items (puces)
//   table : colonnes [{ l, w (fraction), mono }], lignes [[...]], vide (texte si aucune ligne; sinon le bloc est omis)
//   champs : champs (grille comme celle du haut) · section : grand titre numéroté (dossier de projet, avec sommaire)
// Les valeurs vides (null, '', []) sont omises; « — » s’écrit explicitement quand un champ vide doit paraître.
import { sceauSVG, sceauReduitSVG } from './sceau.js';

/* =====================================================================
   1. CHARGEMENT DE jsPDF
   ===================================================================== */
let chargement = null;
function chargerJsPdf() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  return chargement || (chargement = new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = 'jspdf.umd.min.js';
    s.onload = () => window.jspdf?.jsPDF ? ok(window.jspdf.jsPDF) : ko(new Error('jsPDF introuvable après chargement'));
    s.onerror = () => { chargement = null; s.remove(); ko(new Error('Impossible de charger jspdf.umd.min.js (hors ligne avant le premier export?)')); };
    document.head.appendChild(s);
  }));
}

/* =====================================================================
   2. TEXTE : jeu de caractères des polices standard (WinAnsi)
   ===================================================================== */
// Les polices standard du PDF ne connaissent que le Latin-1 et quelques signes (€ — … « » ’ œ •). Le reste est remplacé
// (cases, flèches) ou retiré (émojis), sinon il sortirait en caractères illisibles.
const WINANSI_EN_PLUS = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const REMPLACEMENTS = { '\u202f': ' ', '\u2009': ' ', '\u2007': ' ', '\u200b': '', '\u2060': '', '☑': '[x]', '☐': '[ ]', '✓': '', '✔': '', '✗': 'x', '✘': 'x',
  '→': '->', '←': '<-', '↔': '<->', '⇄': '<->', '↗': '', '↻': '', '⤢': '', '▸': '>', '▾': 'v', '‐': '-', '‑': '-', '−': '-', '≥': '>=', '≤': '<=', '≠': '<>',
  '⚠': '!', '●': '', '▲': '', '■': '', '◆': '', '★': '*', '☆': '*', '′': "'", '″': '"', '\t': '  ' };
export function nettoyer(t) {
  let s = String(t ?? '').normalize('NFC');
  s = s.replace(/[\u202f\u2009\u2007\u200b\u2060☑☐✓✔✗✘→←↔⇄↗↻⤢▸▾‐‑−≥≤≠⚠●▲■◆★☆′″\t]/g, c => REMPLACEMENTS[c] ?? '');
  s = s.replace(/\p{Extended_Pictographic}\ufe0f?/gu, '').replace(/[\ufe0f\u200d]/g, '');
  return [...s].filter(c => { const n = c.codePointAt(0); return c === '\n' || (n >= 0x20 && n <= 0x7e) || (n >= 0xa0 && n <= 0xff) || WINANSI_EN_PLUS.includes(c); }).join('');
}

/* =====================================================================
   3. MISE EN PAGE
   ===================================================================== */
const P = { l: 612, h: 792, m: 54 };          // Lettre en points (1 po = 72 pt), marges 0,75 po
const LARGEUR = P.l - 2 * P.m;                // 504 pt utiles
const BAS = P.h - P.m - 8;                    // limite du contenu (pied de page sous cette ligne)
const BAS_SCEAU = P.h - 112;                  // dernière page avec sceau : le bloc de signature et le sceau prennent le bas
const HAUT_SUITE = 66;                        // début du contenu des pages 2 et suivantes (sous l’en-tête courant)
const ENCRE = [22, 24, 26], GRIS = [92, 96, 102], FILET = [200, 202, 206], FILET_FONCE = [150, 152, 156];

function police(doc, st, taille) {
  const [nom, style] = {
    n: ['helvetica', 'normal'], b: ['helvetica', 'bold'], i: ['helvetica', 'italic'], bi: ['helvetica', 'bolditalic'],
    code: ['courier', 'normal'], mono: ['courier', 'bold'], titre: ['times', 'bold'],
  }[st] || ['helvetica', 'normal'];
  doc.setFont(nom, style); doc.setFontSize(taille);
}
const styleDe = r => r.code ? 'code' : r.mono ? 'mono' : r.titre ? 'titre' : r.b && r.i ? 'bi' : r.b ? 'b' : r.i ? 'i' : 'n';

// Largeur SANS crénage : jsPDF dessine le texte sans crénage, alors que getTextWidth() en tient compte (« y, » mesuré
// 1 pt trop court : l’espace suivante disparaissait).
const mesurer = (doc, t) => doc.getStringUnitWidth(t, { doKerning: false }) * doc.getFontSize();
// Coupe une suite de « runs » ({ t, b, i, s, code, mono, titre, lien }) en lignes de largeur max.
function couper(doc, runs, largeur, taille) {
  const lignes = []; let cur = [], w = 0;
  const fin = () => { while (cur.length && cur[cur.length - 1].esp) w -= cur.pop().w; lignes.push({ segs: cur, w }); cur = []; w = 0; };
  for (const r of runs) {
    const st = styleDe(r);
    police(doc, st, taille);
    for (const p of nettoyer(r.t).split(/(\n| +)/)) {
      if (!p) continue;
      if (p === '\n') { fin(); continue; }
      const esp = /^ +$/.test(p);
      if (esp) { if (!cur.length) continue; police(doc, st, taille); const e = mesurer(doc, ' '); cur.push({ t: ' ', st, r, w: e, esp: true }); w += e; continue; }
      police(doc, st, taille);
      let pw = mesurer(doc, p);
      if (w + pw > largeur && cur.length) fin();
      if (pw <= largeur) { cur.push({ t: p, st, r, w: pw }); w += pw; continue; }
      // Mot plus long que la ligne (adresse, code) : coupé au caractère.
      let morceau = '';
      for (const ch of p) {
        const ww = mesurer(doc, morceau + ch);
        if (ww > largeur - w && (morceau || cur.length)) { if (morceau) { const mw = mesurer(doc, morceau); cur.push({ t: morceau, st, r, w: mw }); w += mw; } fin(); morceau = ch; }
        else morceau += ch;
      }
      if (morceau) { pw = mesurer(doc, morceau); cur.push({ t: morceau, st, r, w: pw }); w += pw; }
    }
  }
  if (cur.length || !lignes.length) fin();
  return lignes;
}
function dessinerLigne(doc, ligne, x, y, taille, couleur = ENCRE) {
  let xx = x;
  for (const s of ligne.segs) {
    if (!s.esp) {
      police(doc, s.st, taille); doc.setTextColor(...(s.r.gris ? GRIS : couleur));
      doc.text(s.t, xx, y);
      if (s.r.s) { doc.setDrawColor(...couleur); doc.setLineWidth(0.5); doc.line(xx, y - taille * 0.3, xx + s.w, y - taille * 0.3); }
      if (s.r.lien) { try { doc.link(xx, y - taille, s.w, taille * 1.2, { url: s.r.lien }); } catch { } doc.setDrawColor(...GRIS); doc.setLineWidth(0.3); doc.line(xx, y + 1.2, xx + s.w, y + 1.2); }
    }
    xx += s.w;
  }
}

// Markdown des notes ORBITE (même format que l’éditeur, lot 9) : # ## ### titres, - * puces, 1. numéros, - [ ] [x] [→] cases,
// > citation, --- séparateur, **gras**, *italique*, ~~barré~~, `code`, [texte](https://lien). 2 espaces par niveau.
export function enLigne(t, base = {}) {
  const runs = [];
  const re = /`([^`]+)`|\*\*(?=\S)([\s\S]*?\S)\*\*|~~(?=\S)([\s\S]*?\S)~~|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?!\*)/g;
  let i = 0, m;
  while ((m = re.exec(t))) {
    const debut = m.index + (m[6] != null ? m[6].length : 0);
    if (m.index > i || m[6]) runs.push({ ...base, t: t.slice(i, debut) });
    if (m[1] != null) runs.push({ ...base, t: m[1], code: true });
    else if (m[2] != null) runs.push(...enLigne(m[2], { ...base, b: true }));
    else if (m[3] != null) runs.push(...enLigne(m[3], { ...base, s: true }));
    else if (m[4] != null) runs.push({ ...base, t: m[4], lien: m[5] });
    else runs.push(...enLigne(m[7], { ...base, i: true }));
    i = re.lastIndex;
  }
  if (i < t.length) runs.push({ ...base, t: t.slice(i) });
  return runs.filter(r => r.t);
}
function blocsMarkdown(md) {
  const L = String(md || '').replace(/\r/g, '').split('\n'), B = [];
  const LI = /^(\s*)([-*•+]|\d+[.)])\s+(.*)$/, HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
  for (const l of L) {
    if (HR.test(l)) { B.push({ k: 'hr' }); continue; }
    const t = l.match(/^(#{1,3})\s+(.*)$/); if (t) { B.push({ k: 'h', n: t[1].length, runs: enLigne(t[2]) }); continue; }
    if (/^\s*>\s?/.test(l)) { B.push({ k: 'q', runs: enLigne(l.replace(/^\s*>\s?/, '')) }); continue; }
    const li = l.match(LI);
    if (li) {
      const cas = li[3].match(/^\[( |x|X|→)\]\s?(.*)$/);
      B.push({ k: 'li', niv: Math.min(4, Math.floor(li[1].replace(/\t/g, '  ').length / 2)), puce: /\d/.test(li[2]) ? li[2].replace(')', '.') : null,
        cas: cas ? (cas[1] === '→' ? '→' : cas[1].trim() ? 'x' : ' ') : null, runs: enLigne(cas ? cas[2] : li[3]) });
      continue;
    }
    B.push(l.trim() ? { k: 'p', runs: enLigne(l) } : { k: 'vide' });
  }
  return B;
}

class Mise {
  constructor(doc, o) { Object.assign(this, { doc, o, y: 0, sections: [] }); }
  get bas() { return BAS; }
  nouvellePage() { this.doc.addPage('letter', 'portrait'); this.y = HAUT_SUITE; }
  place(h) { if (this.y + h > this.bas) this.nouvellePage(); }

  /* ---------- Paragraphes ---------- */
  paragraphe(runs, { taille = 9.5, retrait = 0, interligne = 1.38, couleur, avant = 0, apres = 3 } = {}) {
    const lignes = couper(this.doc, runs, LARGEUR - retrait, taille), h = taille * interligne;
    this.y += avant;
    lignes.forEach(l => { this.place(h); this.y += h; dessinerLigne(this.doc, l, P.m + retrait, this.y - taille * 0.3, taille, couleur); });
    this.y += apres;
    return lignes.length;
  }
  texte(v, o = {}) { String(v ?? '').split('\n').forEach(l => l.trim() ? this.paragraphe([{ t: l }], { apres: 1, ...o }) : (this.y += 5)); this.y += 3; }

  /* ---------- Titres ---------- */
  titre(t, sous) {
    const lignes = couper(this.doc, [{ t, titre: true }], LARGEUR, 19);
    lignes.forEach(l => { this.place(24); this.y += 23; dessinerLigne(this.doc, l, P.m, this.y - 5, 19); });
    if (sous) this.paragraphe([{ t: sous, gris: true }], { taille: 9, avant: 2, apres: 0 });
    this.y += 10;
  }
  intertitre(t) {
    this.place(44); this.y += 9;
    police(this.doc, 'b', 10); this.doc.setTextColor(...ENCRE);
    couper(this.doc, [{ t, b: true }], LARGEUR, 10).forEach(l => { this.y += 12; dessinerLigne(this.doc, l, P.m, this.y - 2, 10); });
    this.doc.setDrawColor(...FILET_FONCE); this.doc.setLineWidth(0.5); this.doc.line(P.m, this.y + 2, P.m + LARGEUR, this.y + 2);
    this.y += 8;
  }
  section(t, numero) {
    this.place(90); this.y += 14;
    this.sections.push({ t, numero, page: this.doc.getNumberOfPages() });
    const lignes = couper(this.doc, [{ t: numero != null ? `${numero} · ${t}` : t, titre: true }], LARGEUR, 15);
    lignes.forEach(l => { this.y += 18; dessinerLigne(this.doc, l, P.m, this.y - 4, 15); });
    this.doc.setDrawColor(...ENCRE); this.doc.setLineWidth(1); this.doc.line(P.m, this.y + 1, P.m + LARGEUR, this.y + 1);
    this.y += 6;
  }

  /* ---------- Grille des champs (3 colonnes; « large » = toute la rangée) ---------- */
  grille(champs) {
    const doc = this.doc, cols = 3, cw = LARGEUR / cols, pad = 5;
    const rangs = []; let r = [];
    champs.forEach(c => { if (c[2]?.large) { if (r.length) rangs.push(r); rangs.push([c]); r = []; } else { r.push(c); if (r.length === cols) { rangs.push(r); r = []; } } });
    if (r.length) rangs.push(r);
    this.y += 2;
    for (const rg of rangs) {
      const large = rg.length === 1 && rg[0][2]?.large;
      const cellules = rg.map(([l, v]) => ({ l, lignes: couper(doc, [{ t: String(v), b: true }], (large ? LARGEUR : cw) - 2 * pad, 9) }));
      const h = Math.max(...cellules.map(c => 8 + 9 + c.lignes.length * 11.5)) + 2;
      this.place(h);
      const y0 = this.y;
      doc.setDrawColor(...FILET); doc.setLineWidth(0.6);
      const nb = large ? 1 : cols;
      for (let i = 0; i < nb; i++) {
        const x = P.m + i * (large ? LARGEUR : cw), w = large ? LARGEUR : cw, c = cellules[i];
        doc.rect(x, y0, w, h);
        if (!c) continue;
        police(doc, 'n', 7); doc.setTextColor(...GRIS); doc.text(nettoyer(c.l), x + pad, y0 + 10, { maxWidth: w - 2 * pad });
        c.lignes.forEach((l, k) => dessinerLigne(doc, l, x + pad, y0 + 22 + k * 11.5, 9));
      }
      this.y = y0 + h;
    }
    this.y += 6;
  }

  /* ---------- Tableau (en-tête répété à chaque page) ---------- */
  table(colonnes, lignes) {
    const doc = this.doc, pad = 3.5, xs = []; let x = P.m;
    const total = colonnes.reduce((t, c) => t + (c.w || 1), 0);
    const largeurs = colonnes.map(c => LARGEUR * (c.w || 1) / total);
    largeurs.forEach(w => { xs.push(x); x += w; });
    const entete = () => {
      const cell = colonnes.map((c, i) => couper(doc, [{ t: c.l, b: true }], largeurs[i] - 2 * pad, 7.2));
      const h = Math.max(...cell.map(l => l.length)) * 9 + 6;
      this.place(h + 16);
      cell.forEach((ls, i) => ls.forEach((l, k) => dessinerLigne(doc, l, xs[i] + pad, this.y + 9 + k * 9, 7.2, GRIS)));
      this.y += h;
      doc.setDrawColor(...ENCRE); doc.setLineWidth(0.75); doc.line(P.m, this.y, P.m + LARGEUR, this.y);
    };
    entete();
    for (const ligne of lignes) {
      const cell = colonnes.map((c, i) => {
        const v = ligne[i];
        const runs = Array.isArray(v) ? v : [{ t: v == null || v === '' ? '' : String(v), mono: c.mono }];
        return couper(doc, runs, largeurs[i] - 2 * pad, c.mono ? 8 : 8.6);
      });
      const h = Math.max(...cell.map(l => l.length)) * 11 + 6;
      if (this.y + h > this.bas) { this.nouvellePage(); entete(); }
      cell.forEach((ls, i) => ls.forEach((l, k) => dessinerLigne(doc, l, xs[i] + pad, this.y + 11 + k * 11, colonnes[i].mono ? 8 : 8.6)));
      this.y += h;
      doc.setDrawColor(...FILET); doc.setLineWidth(0.5); doc.line(P.m, this.y, P.m + LARGEUR, this.y);
    }
    this.y += 6;
  }

  /* ---------- Markdown ---------- */
  markdown(md) {
    const doc = this.doc;
    let num = {};
    for (const b of blocsMarkdown(md)) {
      if (b.k !== 'li') num = {};
      if (b.k === 'vide') { this.y += 5; continue; }
      if (b.k === 'hr') { this.place(10); this.y += 5; doc.setDrawColor(...FILET); doc.setLineWidth(0.5); doc.line(P.m, this.y, P.m + LARGEUR, this.y); this.y += 5; continue; }
      if (b.k === 'h') { const t = [13, 11, 9.8][b.n - 1]; this.place(t * 3); this.paragraphe(b.runs.map(r => ({ ...r, b: true, i: b.n === 3 || r.i })), { taille: t, avant: b.n === 1 ? 6 : 4, apres: 2 }); continue; }
      if (b.k === 'q') {
        const y0 = this.y, p0 = doc.getNumberOfPages();
        this.paragraphe(b.runs, { retrait: 12, couleur: GRIS, apres: 1 });
        if (doc.getNumberOfPages() === p0) { doc.setDrawColor(...FILET_FONCE); doc.setLineWidth(1.5); doc.line(P.m + 3, y0 + 2, P.m + 3, this.y); }
        continue;
      }
      if (b.k === 'li') {
        const retrait = 14 + b.niv * 14, taille = 9.5;
        let marque;
        if (b.puce) { num[b.niv] = (num[b.niv] || 0) + 1; Object.keys(num).forEach(k => { if (+k > b.niv) delete num[k]; }); marque = `${num[b.niv]}.`; }
        else marque = b.niv ? '–' : '•';
        this.place(taille * 1.4);
        const yMarque = this.y + taille * 1.38 - taille * 0.3;
        if (b.cas) {
          const x = P.m + retrait - 11, s = 7, yb = yMarque - s + 0.5;
          doc.setDrawColor(...ENCRE); doc.setLineWidth(0.6); doc.rect(x, yb, s, s);
          if (b.cas === 'x') { doc.line(x + 1.5, yb + 3.6, x + 3, yb + 5.4); doc.line(x + 3, yb + 5.4, x + 5.8, yb + 1.4); }
          if (b.cas === '→') { police(doc, 'b', 6.5); doc.setTextColor(...ENCRE); doc.text('»', x + 1.6, yb + 5.6); }
        } else { police(doc, 'n', taille); doc.setTextColor(...ENCRE); doc.text(marque, P.m + retrait - (b.puce ? 13 : 9), yMarque); }
        this.paragraphe(b.runs.map(r => b.cas === 'x' ? { ...r, gris: true } : r), { retrait, apres: 1.5 });
        continue;
      }
      this.paragraphe(b.runs, { apres: 2.5 });
    }
    this.y += 4;
  }
}

/* =====================================================================
   4. DOCUMENT COMPLET : en-tête, contenu, sommaire, pieds, sceau
   ===================================================================== */
const vide = v => v == null || v === '' || (Array.isArray(v) && !v.length);
const nomFichier = spec => {
  const brut = [spec.numero, spec.titre].filter(Boolean).join(' ') || spec.genre || 'fiche';
  return nettoyer(brut).normalize('NFC').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) + '.pdf';
};

async function imagePng(svg, taille) {
  const url = URL.createObjectURL(new Blob([svg.replace(/width="\d+" height="\d+"/, `width="${taille}" height="${taille}"`)], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Sceau illisible')); i.src = url; });
    const cv = document.createElement('canvas'); cv.width = cv.height = taille;
    cv.getContext('2d').drawImage(img, 0, 0, taille, taille);
    return cv.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}

function composer(jsPDF, spec, o, pagesSections) {
  const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait', compress: true });
  doc.setProperties({ title: nettoyer([spec.numero, spec.titre].filter(Boolean).join(' · ')), subject: nettoyer(spec.genre || ''), creator: o.centre ? 'Centre' : '', author: o.centre ? nettoyer(o.signataire?.nom || '') : '' });
  const M = new Mise(doc, o);

  // En-tête de la première page.
  const y0 = P.m;
  if (o.centre) {
    if (o.sceauReduit) doc.addImage(o.sceauReduit, 'PNG', P.m, y0 - 4, 30, 30);
    police(doc, 'titre', 14); doc.setTextColor(...ENCRE); doc.setCharSpace(1); doc.text('CENTRE', P.m + 38, y0 + 10); doc.setCharSpace(0);
    police(doc, 'n', 8); doc.setTextColor(...GRIS); doc.text(nettoyer(`Extrait de fiche · ${spec.genre || ''}`), P.m + 38, y0 + 22);
  } else { police(doc, 'n', 8); doc.setTextColor(...GRIS); doc.text(nettoyer(spec.genre || ''), P.m, y0 + 22); }
  if (spec.numero) { police(doc, 'mono', 15); doc.setTextColor(...ENCRE); doc.text(nettoyer(spec.numero), P.m + LARGEUR, y0 + 10, { align: 'right' }); }
  police(doc, 'n', 8); doc.setTextColor(...GRIS); doc.text(nettoyer(`Extrait le ${o.quand}`), P.m + LARGEUR, y0 + 22, { align: 'right' });
  doc.setDrawColor(...ENCRE); doc.setLineWidth(o.centre ? 1.5 : 0.75); doc.line(P.m, y0 + 30, P.m + LARGEUR, y0 + 30);
  M.y = y0 + 40;

  M.titre(spec.titre || spec.numero || spec.genre, spec.sous);
  const champs = (spec.champs || []).filter(c => c && !vide(c[1]));
  if (champs.length) M.grille(champs);

  // Sommaire (dossier de projet) : numéros de page connus au 2e passage.
  const sections = (spec.blocs || []).filter(b => b?.t === 'section');
  if (spec.sommaire && sections.length) {
    M.intertitre('Sommaire');
    sections.forEach((s, i) => {
      M.place(14); M.y += 13;
      const page = pagesSections?.[i] ?? '';
      police(doc, 'n', 9.5); doc.setTextColor(...ENCRE);
      const g = nettoyer(`${i + 1}   ${s.titre}`), d = String(page);
      doc.text(g, P.m, M.y); doc.text(d, P.m + LARGEUR, M.y, { align: 'right' });
      const x1 = P.m + doc.getTextWidth(g) + 6, x2 = P.m + LARGEUR - doc.getTextWidth(d) - 6;
      doc.setDrawColor(...FILET_FONCE); doc.setLineWidth(0.5); doc.setLineDashPattern([0.6, 2.4], 0); if (x2 > x1) doc.line(x1, M.y, x2, M.y); doc.setLineDashPattern([], 0);
    });
    M.y += 8;
  }

  let ns = 0;
  for (const b of spec.blocs || []) {
    if (!b) continue;
    if (b.t === 'section') { ns++; if (b.saut && M.y > HAUT_SUITE + 40) M.nouvellePage(); M.section(b.titre, spec.sommaire ? ns : null); if (b.intro) M.paragraphe([{ t: b.intro, gris: true }], { taille: 8.5, apres: 2 }); continue; }
    if (b.t === 'texte') { if (vide(b.v) || !String(b.v).trim()) continue; if (b.titre) M.intertitre(b.titre); M.texte(b.v); continue; }
    if (b.t === 'md') { if (vide(b.v) || !String(b.v).trim()) continue; if (b.titre) M.intertitre(b.titre); M.markdown(b.v); continue; }
    if (b.t === 'liste') { const it = (b.items || []).filter(x => !vide(x)); if (!it.length) { if (b.vide) { if (b.titre) M.intertitre(b.titre); M.paragraphe([{ t: b.vide, gris: true, i: true }], { taille: 9 }); } continue; } if (b.titre) M.intertitre(b.titre); M.markdown(it.map(x => '- ' + String(x).replace(/\n/g, ' ')).join('\n')); continue; }
    if (b.t === 'champs') { const c = (b.champs || []).filter(x => x && !vide(x[1])); if (!c.length) continue; if (b.titre) M.intertitre(b.titre); M.grille(c); continue; }
    if (b.t === 'table') {
      const lignes = b.lignes || [];
      if (!lignes.length && !b.vide) continue;
      if (b.titre) M.intertitre(b.titre + (b.compte !== false && lignes.length ? ` (${lignes.length})` : ''));
      if (!lignes.length) { M.paragraphe([{ t: b.vide, gris: true, i: true }], { taille: 9 }); continue; }
      M.table(b.colonnes, lignes);
      if (b.note) M.paragraphe([{ t: b.note, gris: true, i: true }], { taille: 8 });
      continue;
    }
  }

  // Dernière page : place pour la signature et le sceau.
  if (o.centre && M.y > BAS_SCEAU - 6) M.nouvellePage();

  // En-têtes courants (pages 2+) et pieds de page.
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    if (p > 1) {
      police(doc, o.centre ? 'titre' : 'n', o.centre ? 9 : 8); doc.setTextColor(...(o.centre ? ENCRE : GRIS));
      doc.text(nettoyer(o.centre ? `CENTRE · ${spec.genre || ''}` : spec.genre || ''), P.m, 44);
      if (spec.numero) { police(doc, 'mono', 9); doc.setTextColor(...ENCRE); doc.text(nettoyer(spec.numero), P.m + LARGEUR, 44, { align: 'right' }); }
      doc.setDrawColor(...FILET_FONCE); doc.setLineWidth(0.5); doc.line(P.m, 50, P.m + LARGEUR, 50);
    }
    const derniere = p === n;
    police(doc, 'n', 7.5); doc.setTextColor(...GRIS);
    if (derniere && o.centre) {
      const xS = P.m + LARGEUR - 74, yS = P.h - 30 - 74;
      if (o.sceau) doc.addImage(o.sceau, 'PNG', xS, yS, 74, 74);
      doc.setDrawColor(...FILET_FONCE); doc.setLineWidth(0.5); doc.line(P.m, BAS_SCEAU + 2, xS - 12, BAS_SCEAU + 2);
      const s = o.signataire;
      const lignes = [
        o.consigne ? `Consigné au registre des appositions le ${o.quand} · acte : document ${spec.numero || ''}`.trim() : 'Sceau apposé, mais l’apposition n’a pas pu être consignée au registre.',
        s ? `Signé par le Centre · ${s.nom}${s.numero_enregistrement ? ' · ' + s.numero_enregistrement : ''}${s.numero_personnel ? ' · ' + s.numero_personnel : ''}` : 'Signé par le Centre',
        `Extrait fidèle de la fiche à la date indiquée · Page ${p} de ${n}`,
      ];
      lignes.forEach((l, k) => doc.text(nettoyer(l), P.m, BAS_SCEAU + 16 + k * 11, { maxWidth: xS - 12 - P.m }));
    } else {
      doc.setDrawColor(...FILET); doc.setLineWidth(0.5); doc.line(P.m, P.h - P.m + 2, P.m + LARGEUR, P.h - P.m + 2);
      const gauche = [spec.numero, spec.titre].filter(Boolean).join(' · ');
      doc.text(nettoyer(gauche.length > 90 ? gauche.slice(0, 88) + '…' : gauche), P.m, P.h - P.m + 14);
      doc.text(`Page ${p} de ${n}`, P.m + LARGEUR, P.h - P.m + 14, { align: 'right' });
    }
  }
  return { doc, pages: M.sections.map(s => s.page) };
}

// Produit et télécharge le PDF. o : { centre, quand (texte de la date d’extraction), dateSceau (AAAA-MM-JJ), signataire, sb, S }
export async function produirePdf(spec, o) {
  const jsPDF = await chargerJsPdf();
  const fichier = nomFichier(spec);
  const opt = { ...o, consigne: false };
  if (o.centre) {
    const bas = o.signataire?.numero_personnel || '';
    try { [opt.sceau, opt.sceauReduit] = await Promise.all([imagePng(sceauSVG({ bas, date: o.dateSceau, taille: 200 }), 600), imagePng(sceauReduitSVG({ taille: 40 }), 160)]); }
    catch { opt.sceau = opt.sceauReduit = null; }
    // Consignation d’abord : le PDF dit si elle a réussi.
    if (o.sb) {
      const r = await o.sb.from('sceaux_apposes').insert({ type_acte: 'document', acte_id: spec.acte_id || null, numero_acte: spec.numero || spec.titre || 'Fiche', document: `PDF · ${fichier}` }).select('*').single();
      if (!r.error) { opt.consigne = true; if (o.S) (o.S.sceaux || (o.S.sceaux = [])).unshift(r.data); }
      else opt.erreurConsignation = r.error.message;
    }
  }
  let { doc, pages } = composer(jsPDF, spec, opt);
  if (spec.sommaire && pages.length) ({ doc } = composer(jsPDF, spec, opt, pages)); // 2e passage : numéros de page du sommaire
  doc.save(fichier);
  return { fichier, consigne: opt.consigne, erreur: opt.erreurConsignation, pages: doc.getNumberOfPages(), doc };
}

/* =====================================================================
   5. BOUTON « PDF ▾ » ET MENU
   ===================================================================== */
// À placer dans le pied (ou l’en-tête) d’une fiche enregistrée. kind = type de fiche (voir pdf-fiches.js), id = identifiant.
export function boutonPdf(kind, id, { classe = '' } = {}) {
  if (!id) return '';
  const a = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<span class="pdf-groupe ${a(classe)}" data-pdf-kind="${a(kind)}" data-pdf-id="${a(id)}"><button type="button" class="btn" data-pdf-go title="PDF de la fiche enregistrée, avec l’en-tête et le sceau du Centre (consigné au registre des appositions)">PDF</button><button type="button" class="btn pdf-fleche" data-pdf-menu aria-haspopup="menu" aria-expanded="false" aria-label="Choix du PDF" title="Choix du PDF">▾</button></span>`;
}

// Fiches génériques (modules.js, gestion.js) : leurs définitions de champs servent à composer le PDF.
const CHAMPS = new Map();
export function memoriserChamps(table, ligne, titre, champs, source) {
  if (table && ligne?.id) CHAMPS.set(`${table}:${ligne.id}`, { titre, champs, ligne, source });
}
export const champsMemorises = (table, id) => CHAMPS.get(`${table}:${id}`) || null;

// Branché une fois par app.js. exporter(kind, id, centre) fait le travail.
export function brancherBoutonsPdf(exporter) {
  let menu = null;
  const fermer = () => { if (!menu) return; menu.groupe.querySelector('[data-pdf-menu]')?.setAttribute('aria-expanded', 'false'); menu.el.remove(); menu = null; };
  const lancer = async (groupe, centre) => {
    fermer();
    const btns = groupe.querySelectorAll('button'); btns.forEach(b => { b.disabled = true; });
    const go = groupe.querySelector('[data-pdf-go]'), lib = go.textContent; go.textContent = 'PDF…';
    try { await exporter(groupe.dataset.pdfKind, groupe.dataset.pdfId, centre); }
    finally { btns.forEach(b => { b.disabled = false; }); go.textContent = lib; }
  };
  const ouvrir = groupe => {
    fermer();
    const r = groupe.getBoundingClientRect(), haut = r.top > window.innerHeight / 2;
    const el = document.createElement('div');
    el.className = 'pdf-menu'; el.setAttribute('role', 'menu');
    el.innerHTML = `<button type="button" role="menuitem" data-pdf-choix="centre"><b>PDF</b><small>En-tête du Centre et sceau, consigné au registre des appositions</small></button>
      <button type="button" role="menuitem" data-pdf-choix="neutre"><b>PDF sans en-tête</b><small>Neutre : aucun nom, aucun sceau, rien de consigné</small></button>`;
    el.style.position = 'fixed'; el.style.visibility = 'hidden'; el.style.left = '0'; el.style.top = '0';
    (groupe.closest('dialog') || document.body).appendChild(el);
    // Aligné sur le bord droit du bouton, mais toujours entier à l’écran (téléphone : bouton à gauche, menu plus large).
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.round(Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8)) + 'px';
    el.style.top = Math.round(haut ? Math.max(8, r.top - h - 6) : Math.min(r.bottom + 6, window.innerHeight - h - 8)) + 'px';
    el.style.visibility = '';
    groupe.querySelector('[data-pdf-menu]').setAttribute('aria-expanded', 'true');
    menu = { el, groupe };
    el.querySelector('button').focus();
  };
  document.addEventListener('click', e => {
    const choix = e.target.closest('[data-pdf-choix]');
    if (choix && menu) { e.preventDefault(); e.stopPropagation(); lancer(menu.groupe, choix.dataset.pdfChoix === 'centre'); return; }
    const groupe = e.target.closest('.pdf-groupe');
    if (!groupe) { if (menu && !e.target.closest('.pdf-menu')) fermer(); return; }
    e.preventDefault(); e.stopPropagation();
    if (e.target.closest('[data-pdf-menu]')) { if (menu?.groupe === groupe) fermer(); else ouvrir(groupe); return; }
    if (e.target.closest('[data-pdf-go]')) lancer(groupe, true);
  }, true);
  document.addEventListener('keydown', e => {
    if (!menu) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const b = menu.groupe.querySelector('[data-pdf-menu]'); fermer(); b?.focus(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const l = [...menu.el.querySelectorAll('button')]; const i = l.indexOf(document.activeElement); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length].focus(); }
  }, true);
  window.addEventListener('resize', fermer);
  document.addEventListener('scroll', fermer, true);
}
