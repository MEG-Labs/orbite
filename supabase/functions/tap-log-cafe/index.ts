// tap-log-cafe — Supabase Edge Function (Deno) · version revue le 2026-12-05
// Tap NFC sur la machine à café → ajoute un café au compteur ORBITE (table `cafes`, colonne `pris_le`).
// Chaque tap = un café. Garde anti-double-tap de 20 s : une relecture accidentelle du tag ne compte pas double,
// MÊME si les deux lectures arrivent en même temps (voir « Garde atomique » plus bas).
// Sécurité : même jeton TAP_TOKEN que tap-log-medication (secret déjà posé), Verify JWT désactivé.
// La clé service_role ne quitte jamais Supabase. Le jeton n’apparaît dans aucune réponse ni redirection.
//
// Changements par rapport à la première version :
//   1. Garde atomique : deux lectures simultanées du tag (cas typique du double-tap NFC, à quelques
//      millisecondes d’écart) passaient toutes deux le contrôle « dernier café il y a moins de 20 s »
//      avant que l’une ou l’autre n’écrive : deux cafés comptés. Maintenant : on insère, puis on relit les
//      cafés des 20 dernières secondes; si un café plus ancien que le nôtre s’y trouve, on retire le nôtre.
//      Des deux requêtes simultanées, une seule garde son café. Aucune migration nécessaire.
//   2. Fin de journée exacte : le jour suivant commence au vrai minuit de Toronto (et non 24 h plus tard).
//      Le jour du passage à l’heure normale (25 h), les cafés de 23 h à minuit étaient oubliés dans le total.
//   3. Comparaison du jeton à durée constante.
//   4. Le total envoyé à la page est toujours un nombre entier.

import { createClient } from "jsr:@supabase/supabase-js@2";

const TZ = "America/Toronto";
const ANTI_DOUBLE_TAP_MS = 20_000; // 20 s
const PAGE = "https://meg-labs.github.io/orbite/cafe.html";

// Instant UTC correspondant à minuit (00:00) à Toronto pour le jour de `now`.
function torontoDayStartUTC(now = new Date()): Date {
  const partsOf = (d: Date) =>
    Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
      }).formatToParts(d).map((x) => [x.type, x.value]),
    );
  const offsetAt = (d: Date) => {
    const p = partsOf(d);
    const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return asUTC - Math.floor(d.getTime() / 1000) * 1000; // arrondi à la seconde (doublon 💊 du 2026-12-03)
  };
  const p = partsOf(now);
  const midnightLocal = Date.UTC(+p.year, +p.month - 1, +p.day, 0, 0, 0);
  let start = new Date(midnightLocal - offsetAt(now)); // deux passes : l’offset de minuit peut différer (DST)
  start = new Date(midnightLocal - offsetAt(start));
  return start;
}
// Minuit du jour suivant : on se place 36 h après minuit (toujours le lendemain, DST compris), puis on recule à minuit.
const torontoNextDayStartUTC = (dayStart: Date) => torontoDayStartUTC(new Date(dayStart.getTime() + 36 * 3600_000));

function torontoTime(d = new Date()): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

// Comparaison à durée constante (ne révèle pas, par le temps de réponse, combien de caractères sont bons).
function memeJeton(a: string | null, b: string): boolean {
  if (a === null) return false;
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function texte(titre: string, message: string, status = 200): Response {
  return new Response(`☕ ${titre}\n\n${message}\n`, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
function redirection(etat: "ajoute" | "double", total: number, heure: string): Response {
  const q = new URLSearchParams({ etat, total: String(Math.max(0, Math.trunc(total))), heure });
  return new Response(null, { status: 302, headers: { Location: `${PAGE}?${q}` } });
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const enTexte = url.searchParams.get("fmt") === "text";
  const attendu = Deno.env.get("TAP_TOKEN");
  const recu = url.searchParams.get("k") ?? req.headers.get("x-tap-token");
  if (!attendu || !memeJeton(recu, attendu)) return new Response("Jeton invalide.", { status: 401 });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const now = new Date();
  const debutJour = torontoDayStartUTC(now), finJour = torontoNextDayStartUTC(debutJour);

  // Total du jour (avant ce tap) et dernier café, pour la garde.
  const { data: duJour, error: errLecture } = await supabase
    .from("cafes").select("id, pris_le")
    .gte("pris_le", debutJour.toISOString()).lt("pris_le", finJour.toISOString())
    .order("pris_le", { ascending: false });
  if (errLecture) return new Response(`Erreur de lecture : ${errLecture.message}`, { status: 500 });
  const totalAvant = duJour?.length ?? 0;
  const dernier = totalAvant ? new Date(duJour![0].pris_le).getTime() : null;

  // Garde simple : un café compté il y a moins de 20 s → pas de nouveau café.
  const double = (total: number) => enTexte
    ? texte("Déjà compté", `Ce tap suit le précédent de moins de 20 s : pas de doublon. Total aujourd’hui : ${total}.`)
    : redirection("double", total, torontoTime(now));
  if (dernier !== null && now.getTime() - dernier < ANTI_DOUBLE_TAP_MS) return double(totalAvant);

  // Écriture.
  const { data: ajout, error: errEcriture } = await supabase.from("cafes").insert({ pris_le: now.toISOString() }).select("id, pris_le").single();
  if (errEcriture || !ajout) return new Response(`Erreur d’écriture : ${errEcriture?.message ?? "aucune ligne"}`, { status: 500 });

  // Garde atomique : deux requêtes simultanées ont pu passer la garde simple. On relit les cafés des 20 dernières
  // secondes; le plus ancien (heure, puis identifiant en cas d’égalité) est le seul gardé. Si ce n’est pas le nôtre,
  // on retire le nôtre. Les deux requêtes font le même calcul et désignent le même gagnant.
  const { data: recents, error: errRelecture } = await supabase
    .from("cafes").select("id, pris_le")
    .gte("pris_le", new Date(now.getTime() - ANTI_DOUBLE_TAP_MS).toISOString())
    .order("pris_le", { ascending: true }).order("id", { ascending: true });
  if (!errRelecture && recents && recents.length > 1 && recents[0].id !== ajout.id) {
    await supabase.from("cafes").delete().eq("id", ajout.id);
    return double(totalAvant);
  }

  const total = totalAvant + 1;
  return enTexte
    ? texte("Café ajouté ✓", `Café n° ${total} aujourd’hui, enregistré à ${torontoTime(now)}.`)
    : redirection("ajoute", total, torontoTime(now));
});
