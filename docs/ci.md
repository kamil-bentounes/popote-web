# La CI

`ci.yml` (« Contrôles ») joue à chaque envoi sur une demande de fusion et sur `main`. Le compte GitHub n'a que **20 jobs simultanés**, partagés
avec `popote-api` et ses chantiers en parallèle : ce qui ralentit la CI, c'est le nombre de jobs multiplié par leur durée (la file d'attente),
pas la vitesse d'un job. D'où trois règles : peu de jobs, le parallélisme **dans** un job, et la CI lourde seulement quand elle sert.

## CI légère, CI complète

| Job | Brouillon | Prête, `main` | Contenu |
|---|---|---|---|
| `front` | oui | oui | lint, `tsc -b`, `tsc -p relais`, contrat (`contrat:verifie`, `sync-contrat --verifie`), jetons, `npm test`, build, arbre des routes, garde du build, `npm audit` ; **Lighthouse** sur la CI complète seulement |
| `secrets` | oui | oui | gitleaks |
| `banc` | sauté | oui | le banc Playwright (`docs/banc.md`) |
| `contrat-amont` | sauté | oui | rupture du contrat de `popote-api` (`docs/contrat.md`) ; avertissement sur une PR, rouge sur `main` |
| `resultat` | sauté | oui | réussit si `front`, `banc` et `secrets` ont réussi ; `deploie-essai` (sur `main`) part après lui |

Le passage en prêt (`ready_for_review`) rejoue toute la CI sur le même commit ; un envoi sur une PR prête la joue aussi. Un run dépassé
d'une même PR est annulé (`concurrency`), jamais un run de `main`.

**Un brouillon ne doit jamais passer pour vérifié.** Un job sauté compte comme réussi pour la règle de branche : sur un brouillon, les jobs de la
CI complète sont donc sautés sous un **autre nom**. GitHub n'évalue pas le `name:` d'un job sauté : le contrôle porte le texte de
l'expression, `github.event.pull_request.draft && 'banc (au passage en prêt)' || 'banc'` (de même pour `resultat`), jamais `banc`. Un commit
n'a de `resultat` qu'une fois la CI complète jouée et verte : c'est le contrôle que la règle de branche doit exiger (elle n'exige au 12/12/2026
que `front` et `secrets`, verts sur un brouillon ; d'ici là, la garantie repose sur l'outil de fusion). L'outil de fusion applique la même
règle : tout contrôle marqué `X (au passage en prêt)` exige `X` réussi sur le commit, sinon il passe la PR en prêt et attend la CI complète.

## Mesures

50 derniers runs au 12/12/2026 (37 de `ci.yml`, dont 25 annulés par un envoi plus récent), médianes. Les runs de CodeQL (réglage par
défaut du dépôt, 3 jobs, 2 min 30 par PR) ne sont pas dans `ci.yml`.

| | Avant | Après (brouillon) | Après (CI complète) |
|---|---|---|---|
| Jobs par run | 7 | 2 | 5 |
| Minutes-jobs par run | 15 min 30 | | |
| `front` | 2 min 15 (dont `npm test` 1 min 26, `npm ci` 12 s, `tsc -b` 10 s, build 12 s) | | |
| `banc` | 10 min 39 (dont essais 9 min 14, navigateurs 46 s) | sauté | |
| `lighthouse` | 1 min 27 (dont `lhci` 48 s) | dans `front`, sauté | |
| `contrat` | 27 s (dont 3 s de contrôle) | dans `front` | |
| `contrat-amont` | 28 s | sauté | |
| `secrets` | 11 s | | |
| Attente d'une place, par job | 11 min 22 | | |

## Ce qui n'a pas été retenu, mesures à l'appui

- **Cache des navigateurs Playwright** : sur les 46 s d'installation, 40 s sont des paquets système (`--with-deps`, surtout pour WebKit),
  10 s le téléchargement des navigateurs ; le cache en ferait gagner 5 au mieux.
- **Cache de `node_modules`** : 825 Mo à restaurer contre 12 s de `npm ci` sur le cache npm de `setup-node` : rien à gagner.
- **Filtre de chemins** (docs seules : pas d'essais) : aucune des 80 dernières PR ne touchait que des docs.
- **Éclater le banc en plusieurs jobs** : chaque morceau repaie 1 min d'installation et attend sa place ; le parallélisme se règle dans
  le job (workers Playwright).
