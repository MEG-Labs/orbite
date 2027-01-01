// cuisine — Supabase Edge Function (Deno) · lot 54
// Données de la tablette de cuisine (cuisine.html) : agenda familial, transports, école, qui est où.
// Un seul fichier à coller dans Supabase. « Verify JWT » DÉSACTIVÉ : l'accès se fait par le jeton de la tablette
// (secrets_serveur, clé « cuisine »), envoyé dans l'en-tête x-cuisine-jeton, jamais dans l'adresse.
//
// Ce que la tablette peut faire, et rien d'autre :
//   GET  ?du=AAAA-MM-JJ&au=AAAA-MM-JJ   lire (45 jours au plus)
//   POST { geste: 'attribuer', id, qui } confier un trajet (Papa, Maman, Mamie) ou retirer le nom (qui: null)
//   POST { geste: 'fait', id, fait }     cocher ou décocher « Fait »
//
// Vie privée : aucun lieu, aucune note, aucun identifiant d'événement n'est envoyé.
//   - Titre affiché : calendriers du réglage cuisine_calendriers, et événements ORBITE du domaine « Famille… ».
//   - Titre remplacé par « Rendez-vous » : mot du réglage cuisine_mots, ou domaine « Santé… ».
//   - Tout le reste (travail, personnel) : seulement une plage « occupé », sans titre.
//   - Réglage absent ou illisible : on masque tout (prudence).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const FUSEAU = 'America/Toronto';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'x-cuisine-jeton, content-type, apikey, authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/* ---------- Dates (heure de Toronto) ---------- */
const fmtCle = new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHm = new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const cleJour = (d: string | Date) => fmtCle.format(new Date(d));
const hm = (d: string | Date) => fmtHm.format(new Date(d));
const plusJours = (cle: string, n: number) => { const d = new Date(cle + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ecart = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
const jourIso = (j: string) => new Date(j + 'T12:00:00Z').getUTCDay() || 7;
const dateValide = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T12:00:00Z'));

/* ---------- Jours fériés du Québec (mêmes règles que lot25.js) ---------- */
function ferie(j: string): boolean {
  const an = +j.slice(0, 4), iso = (d: Date) => d.toISOString().slice(0, 10), u = (m: number, d: number) => iso(new Date(Date.UTC(an, m - 1, d, 12)));
  const a = an % 19, b = Math.floor(an / 100), c = an % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const paques = u(Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
  const lundi = (x: string) => plusJours(x, (8 - jourIso(x)) % 7);
  return [u(1, 1), plusJours(paques, -2), plusJours(paques, 1), plusJours(u(5, 25), -((jourIso(u(5, 25)) - 1) || 7)), u(6, 24), u(7, 1),
    lundi(u(9, 1)), plusJours(lundi(u(10, 1)), 7), u(12, 25)].includes(j);
}

/* ---------- Titres masqués ---------- */
const plat = (s: string) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9*]+/g, ' ').trim();
// « psy* » : mot qui commence par psy. « tes » : ce mot exactement. « prise de sang » : ces mots à la suite.
function masqueur(mots: unknown): (titre: string) => boolean {
  if (!Array.isArray(mots)) return () => true;
  const res = mots.map(m => plat(String(m))).filter(m => m.replace(/[* ]/g, '')).map(m => new RegExp('(^| )' + m.replace(/\*/g, '[a-z0-9]*') + '( |$)'));
  return titre => { const t = plat(titre).replace(/\*/g, ' '); return res.some(r => r.test(t)); };
}

// Comparaison à durée constante (même principe que tap-log-cafe).
function memeJeton(a: string | null, b: string | undefined): boolean {
  if (!a || !b) return false;
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const RESPONSABLES = ['Papa', 'Maman', 'Mamie'];
const ABSENCE: Record<string, string> = { vacances: 'Vacances', conge: 'Congé', maladie: 'Congé' }; // la maladie n'est pas nommée

// deno-lint-ignore no-explicit-any
type L = Record<string, any>;
// Erreur de base de données : on l'écrit dans les journaux, la tablette reçoit un message neutre.
async function lire(q: PromiseLike<{ data: L[] | null; error: { message: string } | null }>): Promise<L[]> {
  const { data, error } = await q; if (error) throw new Error(error.message); return data || [];
}
const trajet = (t: L) => ({ id: t.id, j: cleJour(t.date_heure), h: hm(t.date_heure), t: String(t.titre || '').split(' • ').pop(), e: t.enfants || '', qui: t.responsable || null, fait: t.statut === 'Fait' });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  try {
    const { data: s, error: es } = await sb.from('secrets_serveur').select('valeur').eq('cle', 'cuisine').maybeSingle();
    if (es) throw new Error(es.message);
    if (!memeJeton(req.headers.get('x-cuisine-jeton'), s?.valeur)) return json({ erreur: 'jeton' }, 401);
    const auj = cleJour(new Date());

    /* ===== Gestes ===== */
    if (req.method === 'POST') {
      const b: L = await req.json().catch(() => ({}));
      if (typeof b.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(b.id)) return json({ erreur: 'Trajet inconnu' }, 400);
      const { data: t, error } = await sb.from('trajets').select('id,titre,date_heure,enfants,responsable,statut').eq('id', b.id).maybeSingle();
      if (error) throw new Error(error.message);
      const j = t?.date_heure ? cleJour(t.date_heure) : null;
      if (!t || !j || t.statut === 'Annulé' || ecart(auj, j) < 0 || ecart(auj, j) > 14) return json({ erreur: 'Ce trajet ne peut pas être changé ici' }, 409);
      let maj: L;
      if (b.geste === 'attribuer') {
        const qui = b.qui ?? null;
        if (qui !== null && !RESPONSABLES.includes(qui)) return json({ erreur: 'Personne inconnue' }, 400);
        maj = { responsable: qui, statut: t.statut === 'Fait' ? 'Fait' : qui ? 'Confirmé' : 'À attribuer' };
      } else if (b.geste === 'fait' && typeof b.fait === 'boolean') {
        maj = { statut: b.fait ? 'Fait' : t.responsable ? 'Confirmé' : 'À attribuer' };
      } else return json({ erreur: 'Geste inconnu' }, 400);
      const r = await sb.from('trajets').update(maj).eq('id', t.id).select('id,titre,date_heure,enfants,responsable,statut').single();
      if (r.error) throw new Error(r.error.message);
      return json({ trajet: trajet(r.data) });
    }
    if (req.method !== 'GET') return json({ erreur: 'Méthode refusée' }, 405);

    /* ===== Lecture ===== */
    const q = new URL(req.url).searchParams;
    const du = dateValide(q.get('du')) ? q.get('du')! : auj, au = dateValide(q.get('au')) ? q.get('au')! : plusJours(du, 7);
    const n = ecart(du, au);
    if (n < 0 || n > 45 || Math.abs(ecart(auj, du)) > 400) return json({ erreur: 'Période refusée' }, 400);
    const jours = Array.from({ length: n + 1 }, (_, i) => plusJours(du, i));
    // Bornes larges en UTC; le tri exact se fait ensuite sur le jour de Toronto.
    const avant = plusJours(du, -1) + 'T00:00:00Z', apres = plusJours(au, 2) + 'T00:00:00Z', court = n <= 10;
    const vide = Promise.resolve([] as L[]);
    const [regl, doms, trajets, evs, ecole, lignes, exceptions, cours, gens] = await Promise.all([
      lire(sb.from('reglages').select('cle,valeur').in('cle', ['cuisine_calendriers', 'cuisine_mots', 'cuisine_meteo', 'moi_transport', 'horaires_responsables'])),
      lire(sb.from('domaines').select('id,nom')),
      lire(sb.from('trajets').select('id,titre,date_heure,enfants,responsable,statut').neq('statut', 'Annulé').gte('date_heure', avant).lt('date_heure', apres).order('date_heure').limit(1000)),
      lire(sb.from('actions').select('titre,planifie_debut,planifie_fin,journee_entiere,domaine_id,source_externe,presence_requise').eq('type', 'Événement')
        .not('statut', 'in', '("Annulé","Abandonné")').gte('planifie_debut', plusJours(du, -21) + 'T00:00:00Z').lt('planifie_debut', apres).order('planifie_debut').limit(1000)),
      lire(sb.from('calendrier_scolaire').select('date,jour_cycle,statut,note').gte('date', du).lte('date', au)),
      court ? lire(sb.from('horaires_lignes').select('personne_id,jours,debut,fin,lieu,valide_du,valide_au,selon_calendrier_scolaire,compte_travail')) : vide,
      court ? lire(sb.from('horaires_exceptions').select('personne_ids,du,au,type,lieu,debut,fin,cree_le').lte('du', au).gte('au', du)) : vide,
      court ? lire(sb.from('horaires_cours').select('personne_id,jour_cycle,cours,debut')) : vide,
      court ? lire(sb.from('personnes').select('id,nom,est_titulaire')) : vide,
    ]);
    const reg = (k: string) => regl.find(r => r.cle === k)?.valeur ?? null;
    const moi = typeof reg('moi_transport') === 'string' && reg('moi_transport') ? reg('moi_transport') : 'Papa';
    const domaine = (id: string | null) => doms.find(d => d.id === id)?.nom || '';
    const cals: string[] = Array.isArray(reg('cuisine_calendriers')) ? reg('cuisine_calendriers') : [];
    const masque = masqueur(reg('cuisine_mots'));

    /* Agenda : événements titrés et plages « occupé » */
    const agenda: L[] = [], occupe: Record<string, [string, string][]> = {};
    for (const e of evs) {
      const dom = domaine(e.domaine_id), fin = e.planifie_fin && e.planifie_fin > e.planifie_debut ? e.planifie_fin : null;
      const j0 = cleJour(e.planifie_debut);
      let j1 = fin ? cleJour(fin) : j0;
      if (j1 > j0 && hm(fin) === '00:00') j1 = plusJours(j1, -1); // une fin à minuit appartient au jour d'avant
      const titre = e.source_externe ? cals.includes(e.source_externe) : /^famille/i.test(dom);
      for (let j = j0 < du ? du : j0; j <= j1 && j <= au; j = plusJours(j, 1)) {
        const entier = e.journee_entiere || (j > j0 && j < j1);
        const d = entier ? null : j === j0 ? hm(e.planifie_debut) : '00:00', f = entier || !fin ? null : j === cleJour(fin) ? hm(fin) : '24:00';
        if (titre) agenda.push({ j, d: j > j0 ? null : d, f: j > j0 ? null : f, t: /^sant/i.test(dom) || masque(e.titre || '') ? 'Rendez-vous' : String(e.titre || 'Événement') });
        else if (d && e.presence_requise !== false) (occupe[j] ||= []).push([d, f || hm(new Date(Date.parse(e.planifie_debut) + 30 * 6e4))]);
      }
    }
    // Plages qui se touchent ou se chevauchent : une seule.
    for (const [j, l] of Object.entries(occupe)) {
      const r: [string, string][] = [];
      for (const [d, f] of l.sort((a, b) => a[0].localeCompare(b[0]))) { const p = r[r.length - 1]; if (p && d <= p[1]) { if (f > p[1]) p[1] = f; } else r.push([d, f]); }
      r.forEach(([d, f]) => agenda.push({ j, d, f, t: `${moi} occupé`, o: 1 }));
    }
    agenda.sort((a, b) => a.j.localeCompare(b.j) || (a.d || '').localeCompare(b.d || ''));

    /* Qui est où : exception, sinon jour férié, sinon semaine type (même ordre que lot25.js) */
    const cal: Record<string, L> = Object.fromEntries(ecole.map(x => [x.date, x]));
    const resp: L = reg('horaires_responsables') || {};
    const nomDe = (p: L) => p.est_titulaire ? moi : Object.keys(resp).find(k => resp[k] === p.id) || String(p.nom).split(' ')[0];
    const suivis = gens.filter(p => lignes.some(l => l.personne_id === p.id)).sort((a, b) => (b.est_titulaire ? 1 : 0) - (a.est_titulaire ? 1 : 0) || a.nom.localeCompare(b.nom, 'fr'));
    const ou: Record<string, L[]> = {};
    if (court) for (const j of jours) {
      ou[j] = suivis.map(p => {
        const nom = nomDe(p), siennes = lignes.filter(l => l.personne_id === p.id);
        const ligneEcole = siennes.some(l => l.selon_calendrier_scolaire);
        let blocs: L[] = ferie(j) ? [] : siennes.filter(l => (l.jours || []).includes(jourIso(j)) && !(l.valide_du && j < l.valide_du) && !(l.valide_au && j > l.valide_au) && (!l.selon_calendrier_scolaire || cal[j]?.jour_cycle))
          .map(l => ({ d: l.debut.slice(0, 5), f: l.fin.slice(0, 5), lieu: l.lieu, travail: !!l.compte_travail, ecole: !!l.selon_calendrier_scolaire,
            cours: l.selon_calendrier_scolaire ? [...new Set(cours.filter(c => c.personne_id === p.id && c.jour_cycle === cal[j].jour_cycle).sort((a, b) => a.debut.localeCompare(b.debut)).map(c => c.cours))] : [] }))
          .sort((a, b) => a.d.localeCompare(b.d));
        const ex = exceptions.filter(x => (x.personne_ids || []).includes(p.id) && x.du <= j && x.au >= j).sort((a, b) => String(b.cree_le).localeCompare(String(a.cree_le)))[0];
        let absence: string | null = null;
        if (ex && ABSENCE[ex.type]) { blocs = []; absence = ABSENCE[ex.type]; }
        else if (ex) {
          const ref = blocs.find(b => b.travail) || blocs[0];
          const d = ex.debut?.slice(0, 5) || ref?.d, f = ex.fin?.slice(0, 5) || ref?.f;
          if (d && f) blocs = [{ ...(ref || { travail: false, ecole: false, cours: [] }), d, f, lieu: ex.lieu || ref?.lieu || '' }, ...blocs.filter(b => b !== ref)].sort((a, b) => a.d.localeCompare(b.d));
        }
        return { nom, ecole: ligneEcole, absence, blocs: blocs.map(({ d, f, lieu, cours, ecole }) => ({ d, f, lieu, cours, ecole })) };
      });
    }
    return json({
      du, au, lu_le: new Date().toISOString(), responsables: RESPONSABLES, meteo: reg('cuisine_meteo'),
      trajets: trajets.map(trajet).filter(t => t.j >= du && t.j <= au), agenda: agenda.filter(e => e.j >= du && e.j <= au),
      ecole: Object.fromEntries(ecole.map(x => [x.date, { c: x.jour_cycle, s: x.statut, n: x.statut === 'classe' ? x.note || null : null }])), ou,
    });
  } catch (e) {
    console.error('cuisine :', (e as Error).message);
    return json({ erreur: 'Erreur du serveur' }, 500);
  }
});
