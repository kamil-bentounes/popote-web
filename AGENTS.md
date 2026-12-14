# AGENTS.md

Règles pour toute session d'agent sur `popote-web` (le front de Popote ; l'API et la base sont dans `popote-api`).

## Commandes

- Installer : `npm ci` · Lancer : `npm run dev` · Lint : `npm run lint` · Types : `npx tsc -b`
- Tests : `npm test` · Construire : `npm run build` · Banc et e2e : `npm run build:banc` puis `npx playwright test` (ou `npm run e2e` ; voir `docs/banc.md`) · Contre la vraie API locale : `npm run e2e:bout-en-bout` (voir `docs/bout-en-bout.md`)
- Types du relais : `npx tsc -p relais` · Contrat de l'API : `npm run contrat:sync`, `npm run contrat:genere`, `npm run contrat:verifie` (voir `docs/contrat.md`)
- Gardes du build : `bash scripts/garde-du-build.sh dist` · Jetons du système : `npm run jetons:verifie` · Budgets de performance : `npm run lighthouse` (voir `docs/performance.md`)
- Avant de proposer un commit, lint, types (`npx tsc -b` ET `npx tsc -p relais`), tests et construction doivent passer. Après `npm run e2e`, refaire `npm run build` avant tout déploiement à la main (le banc se construit dans `dist/`).
- Où est quoi, comment ajouter une route, une ressource, un composant ou un état : `docs/front.md`.

## Règles

- Le front ne parle qu'à `/api`.
- Conventions de code : `docs/conventions.md`. Textes de l'écran et commits en français, identifiants en anglais.
- Aucun secret dans le code ni dans un fichier versionné ; le front n'a aucune configuration propre à un environnement.
- Commits Conventional Commits en français, sans ligne de co-auteur. Remote : alias SSH `github-perso` uniquement.
- Ne rien écrire dans l'ancien dépôt `smart-receipe-scheduler` (il sert la prod jusqu'à la bascule).
- Ancien front : retiré de ce dépôt (F1), lisible à l'étiquette `ancien-front-2026-11-13`. La fondation du nouveau front est faite (plan : `docs/superpowers/plans/2026-11-13-fondation-du-front.md`, constats de chaque tâche dans `docs/superpowers/plans/fondation-constats/`) ; les parcours (« Entrer », le hub, Budget…) viennent ensuite, chacun avec sa spec.
