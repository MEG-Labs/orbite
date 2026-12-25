# Restaurer ORBITE

Il faut : un fichier `orbite-AAAA-MM-JJ.json` du lot 47 ou plus récent (Réglages › Données › Sauvegardes) et Node.js.
Les fichiers de sauvegarde et les scripts produits contiennent toutes les données : jamais dans le dépôt.

## Cas 1 : des lignes effacées dans une table

1. `node outils/restaurer.mjs orbite-AAAA-MM-JJ.json --table notes`
2. Lire le fichier `…-notes-restauration.sql`, puis l'exécuter dans Supabase › SQL Editor.

Seules les lignes disparues reviennent; les lignes présentes ne sont pas modifiées. Si un élément lié a aussi été effacé, restaurer sa table avant.

## Cas 2 : le projet Supabase est perdu

1. Créer un projet Supabase vide et activer les extensions `pg_cron` et `pg_net`.
2. `node outils/restaurer.mjs orbite-AAAA-MM-JJ.json`
3. Exécuter le script avec `psql` (trop gros pour le SQL Editor) : `psql "<chaîne de connexion>" -v ON_ERROR_STOP=1 -f …-restauration.sql`. Tout passe ou rien ne passe.
4. Mettre la nouvelle adresse et la nouvelle clé publique dans `config.js`, et la nouvelle adresse dans les deux fonctions `prive.appeler`.
5. Recréer les clés dans `secrets_serveur` : `cron`, `calendrier`, `vapid_public`, `vapid_prive`. Reporter `vapid_public` dans les réglages.
6. Déployer les fonctions de `supabase/functions/`, avec le secret `TAP_TOKEN`.
7. Ouvrir ORBITE et créer le compte : le premier compte devient propriétaire. Fermer ensuite les inscriptions dans Supabase.
8. Activer les tâches planifiées, en commentaire à la fin du schéma, puis réactiver les notifications sur chaque appareil.

Non inclus dans la sauvegarde : les fichiers du stockage `factures`, les clés du serveur et le compte.

À essayer une fois par an sur un projet vide : une sauvegarde jamais restaurée n'est pas une garantie.
