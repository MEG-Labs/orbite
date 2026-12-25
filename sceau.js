// ORBITE · Lot 23 : sceau du Centre (SVG), apposé seulement sur un acte enregistré (décision, rapport émis, attribution,
// clôture de dossier). Chaque apposition est consignée dans sceaux_apposes (voir lot23.js › apposer()).
// Géométrie (viewBox 200 × 200, centre 100,100), approuvée sur maquette :
//   anneau extérieur r 97 et r 91 · bande de texte entre r 91 et r 66 · anneau intérieur r 66 + pointillé r 62,5.
//   Haut : « CENTRE » (arc horaire, ligne de base r 73). Bas : n° personnel du Centre (arc antihoraire, ligne de base r 84,
//   se lit à l’endroit). Textes centrés (startOffset 50 %, text-anchor middle). Aucun ornement à 9 h et 3 h.
//   Disque plein or r 28 à losange évidé (plaquette du niveau 20), centré à (100, 88); date de l’acte à y 136 (police 12),
//   qui tient dans l’anneau intérieur. Sans date : disque centré.
// Lot 46 : option encre (ex. '#000000') = version d’une seule couleur sur fond transparent (étiquette PNG du registre) :
//   tout le dessin prend l’encre, le fond du disque reste vide et le losange est évidé (rien n’y est peint).
// Ce fichier n’importe rien.
export const OR = '#d8b45e', CHARBON = '#191b1d';
let compteur = 0;
const echapper = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function sceauSVG({ haut = 'CENTRE', bas = '', date = '', taille = 200, encre = '' } = {}) {
  const id = 'sceau' + (++compteur), rH = 73, rB = 84;
  const or = encre || OR, fond = encre ? 'none' : CHARBON;
  const police = `font-family="Georgia, 'Times New Roman', serif" font-weight="700" fill="${or}"`;
  return `<svg class="sceau" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="${taille}" height="${taille}" role="img" aria-label="Sceau du Centre${bas ? ', ' + echapper(bas) : ''}${date ? ', ' + echapper(date) : ''}">`
    + `<defs><path id="${id}h" d="M${100 - rH},100 A${rH},${rH} 0 0,1 ${100 + rH},100"/><path id="${id}b" d="M${100 - rB},100 A${rB},${rB} 0 0,0 ${100 + rB},100"/></defs>`
    + `<circle cx="100" cy="100" r="97" fill="${fond}" stroke="${or}" stroke-width="2.6"/>`
    + `<circle cx="100" cy="100" r="91" fill="none" stroke="${or}" stroke-width="0.9"/>`
    + `<circle cx="100" cy="100" r="66" fill="none" stroke="${or}" stroke-width="0.9"/>`
    + `<circle cx="100" cy="100" r="62.5" fill="none" stroke="${or}" stroke-width="0.5" stroke-dasharray="1.2 2.2"/>`
    + `<text ${police} font-size="17" letter-spacing="4"><textPath href="#${id}h" startOffset="50%" text-anchor="middle">${echapper(haut)}</textPath></text>`
    + (bas ? `<text ${police} font-size="13.5" letter-spacing="1.2"><textPath href="#${id}b" startOffset="50%" text-anchor="middle">${echapper(bas)}</textPath></text>` : '')
    + `<g transform="translate(100,${date ? 88 : 100})">${encre ? `<path fill-rule="evenodd" fill="${or}" d="M28,0A28,28 0 1,0 -28,0A28,28 0 1,0 28,0ZM0,-12.5L12.5,0L0,12.5L-12.5,0Z"/>` : `<circle r="28" fill="${OR}"/><polygon points="0,-12.5 12.5,0 0,12.5 -12.5,0" fill="${CHARBON}"/>`}</g>`
    + (date ? `<text x="100" y="136" text-anchor="middle" font-family="'Courier New', monospace" font-size="12" font-weight="700" fill="${or}" letter-spacing="1">${echapper(date)}</text>` : '')
    + `</svg>`;
}
// Sceau réduit (pied de page, fiches, listes) : disque et anneaux, sans texte.
export function sceauReduitSVG({ taille = 40, titre = 'Sceau du Centre', encre = '' } = {}) {
  const or = encre || OR, fond = encre ? 'none' : CHARBON; // lot 46 : encre = une couleur, fond transparent, losange évidé
  return `<svg class="sceau-reduit" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${taille}" height="${taille}" role="img" aria-label="${echapper(titre)}">`
    + `<circle cx="50" cy="50" r="48" fill="${fond}" stroke="${or}" stroke-width="3"/><circle cx="50" cy="50" r="41" fill="none" stroke="${or}" stroke-width="1.2"/>`
    + (encre ? `<path fill-rule="evenodd" fill="${or}" d="M77,50A27,27 0 1,0 23,50A27,27 0 1,0 77,50ZM50,38L62,50L50,62L38,50Z"/>`
      : `<circle cx="50" cy="50" r="27" fill="${OR}"/><polygon points="50,38 62,50 50,62 38,50" fill="${CHARBON}"/>`) + `</svg>`;
}
// PNG (pour Word / PDF) : le SVG est dessiné sur un canevas à la taille demandée, puis téléchargé.
export function telechargerPNG(svg, nomFichier, taille = 1200) {
  return new Promise((ok, ko) => {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg.replace(/width="\d+" height="\d+"/, `width="${taille}" height="${taille}"`)], { type: 'image/svg+xml' }));
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = taille;
      c.getContext('2d').drawImage(img, 0, 0, taille, taille); URL.revokeObjectURL(url);
      c.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = nomFichier; document.body.appendChild(a); a.click(); a.remove(); ok(); }, 'image/png');
    };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Image du sceau illisible')); };
    img.src = url;
  });
}
