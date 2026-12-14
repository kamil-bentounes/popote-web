# Popote Web — documentation

| Doc | Contenu |
|---|---|
| [`front.md`](front.md) | Où est quoi, et comment ajouter une route, une ressource, un composant, un état |
| [`conventions.md`](conventions.md) | Les règles de code du front |
| [`exploitation-front.md`](exploitation-front.md) | Le déploiement de l'essai, son retour arrière, la PWA et ses mises à jour, le suivi des erreurs (Sentry) |
| [`confidentialite.md`](confidentialite.md) | Les textes proposés pour la future page de confidentialité (le suivi des erreurs) |
| [`performance.md`](performance.md) | Les budgets Lighthouse, leurs mesures, comment les relever |
| [`banc.md`](banc.md) | Le banc des composants et ses contrôles Playwright (`npm run e2e`) |
| [`bout-en-bout.md`](bout-en-bout.md) | Le harnais de bout en bout : le front contre la vraie API locale et sa base (`npm run e2e:bout-en-bout`) |
| [`ci.md`](ci.md) | La CI : légère sur un brouillon, complète au passage en prêt ; ses mesures |
| [`../README.md`](../README.md) | Lancer en local, vérifier |
| [`contrat.md`](contrat.md) | La copie épinglée du contrat de `popote-api`, le client généré, la CI de dérive |
| [`superpowers/specs/2026-11-12-socle-design.md`](superpowers/specs/2026-11-12-socle-design.md) | La spec du socle (étape 0) : la référence des deux dépôts |
| [`superpowers/plans/2026-11-12-socle-0-2.md`](superpowers/plans/2026-11-12-socle-0-2.md) | Le plan de l'étape 0.2 ; ses amendements, en fin de fichier, priment |
| [`superpowers/plans/2026-11-13-fondation-du-front.md`](superpowers/plans/2026-11-13-fondation-du-front.md) | Le plan de la fondation du nouveau front (retrait de l'ancien, squelette, système « Jeu », états, PWA, banc, budgets) ; ses amendements, en fin de fichier, priment |

La base, l'API, l'ingestion, les prompts et le modèle de données sont documentés dans `popote-api`.

Les normes d'API ([`normes-api.md`](https://github.com/kamil-bentounes/popote-api/blob/main/docs/normes-api.md)), la sécurité
([`securite.md`](https://github.com/kamil-bentounes/popote-api/blob/main/docs/securite.md)) et l'exploitation ([`exploitation.md`](https://github.com/kamil-bentounes/popote-api/blob/main/docs/exploitation.md)) sont découpées
de la spec et vivent dans `popote-api`.
