# popote-web

Le front de Popote (React 19, Vite). L'API et la base sont dans `popote-api`.

L'ancien front est retiré (étiquette `ancien-front-2026-11-13`). La fondation du nouveau est faite
(`docs/superpowers/plans/2026-11-13-fondation-du-front.md`) : squelette, système « Jeu », états transverses, PWA, banc, budgets. Les parcours
viennent ensuite ; en attendant, `/entrer` est un écran provisoire. Où est quoi : `docs/front.md`.

## Lancer en local
`npm ci && npm run dev`

## Vérifier
`npm run lint && npx tsc -b && npx tsc -p relais && npm test && npm run build`
