# La CI

`ci.yml` (« Contrôles ») joue à chaque envoi sur une demande de fusion et sur `main`. Le compte GitHub n'a que **20 jobs simultanés**, partagés
avec `popote-api` et ses chantiers en parallèle : ce qui ralentit la CI, c'est le nombre de jobs multiplié par leur durée (la file d'attente),
pas la vitesse d'un job. D'où trois règles : peu de jobs, le parallélisme **dans** un job, et la CI lourde seulement quand elle sert.

## CI légère, CI complète

| Job | Brouillon | Prête, `main` | Contenu |
|---|---|---|---|
| `front` | oui | oui | lint, `tsc -b`, `tsc -p relais`, contrat (`contrat:verifie`, `sync-contrat --verifie`), jetons, `npm test`, build, arbre des routes, garde du build, `npm audit` ; **Lighthouse** sur la CI complète seulement |
| `secrets` | oui | oui | gitleaks |
| `banc, part N sur 4` | sauté | oui | le banc Playwright (`docs/banc.md`), en quatre parts (`--shard`) |
| `banc` | sauté | oui | réussit si les quatre parts ont réussi |
| `contrat-amont` | sauté | oui | rupture du contrat de `popote-api` (`docs/contrat.md`) ; avertissement sur une PR, rouge sur `main` |
| `resultat` | sauté | oui | réussit si `front`, `banc` et `secrets` ont réussi ; `deploie-essai` (sur `main`) part après lui |

Le passage en prêt (`ready_for_review`) rejoue toute la CI sur le même commit ; un envoi sur une PR prête la joue aussi. Un run dépassé
d'une même PR est annulé (`concurrency`), jamais un run de `main`. La prod ne se déploie jamais sur un envoi : `deploie-prod.yml`, lancé à la
main, n'accepte qu'un commit de `main` dont `resultat` est vert (`docs/exploitation-front.md`, « La mise en prod »).

CodeQL tourne dans `codeql.yml` (un seul job pour les trois langages), sur `main` et chaque lundi seulement, jamais sur une demande de fusion :
le réglage par défaut du dépôt le lançait à chaque envoi (3 jobs, 364 runs en 33 h). GitHub refuse les analyses d'un workflow tant que ce
réglage est actif : il se désactive par l'API REST (`PATCH /repos/{dépôt}/code-scanning/default-setup`, `state=not-configured`) une fois
`codeql.yml` sur `main`.

**Un brouillon ne doit jamais passer pour vérifié.** Un job sauté compte comme réussi pour la règle de branche : sur un brouillon, les jobs de la
CI complète sont donc sautés sous un **autre nom**. GitHub n'évalue pas le `name:` d'un job sauté : le contrôle porte le texte de
l'expression, `github.event.pull_request.draft && 'banc (au passage en prêt)' || 'banc'` (de même pour `resultat`), jamais `banc`. Un commit
n'a de `resultat` qu'une fois la CI complète jouée et verte : c'est le contrôle que la règle de branche doit exiger (elle n'exige au 12/12/2026
que `front` et `secrets`, verts sur un brouillon ; d'ici là, la garantie repose sur l'outil de fusion). L'outil de fusion applique la même
règle : tout contrôle marqué `X (au passage en prêt)` exige `X` réussi sur le commit, sinon il passe la PR en prêt et attend la CI complète.

## Mesures

Avant : 50 derniers runs au 12/12/2026 (37 de `ci.yml`, dont 25 annulés par un envoi plus récent), médianes. Après : runs de #284, un
brouillon puis le passage en prêt, au 12/12/2026. Les runs de CodeQL (réglage par défaut du dépôt, 3 jobs, 2 min 30 par PR) ne sont pas
dans `ci.yml`.

| | Avant | Après (brouillon) | Après (CI complète) |
|---|---|---|---|
| Jobs par run | 7 | 2 | 5 |
| Minutes-jobs par run | 15 min 30 | **2 min 28** | 14 min 41 |
| `front` | 2 min 15 (dont `npm test` 1 min 26, `npm ci` 12 s, `tsc -b` 10 s, build 12 s) | 2 min 17 | 3 min 41 (dont Lighthouse 48 s, `npm test` 1 min 53) |
| `banc` | 10 min 39 (dont essais 9 min 14, navigateurs 46 s) | sauté | 10 min 04 (dont essais 8 min 21, navigateurs 56 s) |
| `lighthouse` | 1 min 27 (dont `lhci` 48 s) | dans `front`, sauté | dans `front` |
| `contrat` | 27 s (dont 3 s de contrôle) | dans `front` | dans `front` |
| `contrat-amont` | 28 s | sauté | 34 s |
| `secrets` | 11 s | 11 s | 17 s |
| `resultat` | 4 s | sauté | 5 s |

L'attente d'une place (11 min 22 par job avant, en médiane) dépend de la file du compte, pas de ce dépôt : les runs ci-dessus ont attendu
de 20 à 47 min derrière plus de 100 runs de `popote-api`. C'est elle que la CI légère réduit : 13 minutes-jobs de moins par envoi sur un
brouillon, soit l'essentiel des envois. Revers mesuré : `resultat` (5 s de travail) attend sa place après le banc, 26 min dans ce run.

**Workers du banc** (#284 et #287, runs complets du 12/12/2026) : le runner a 4 cœurs, le défaut de Playwright en prend 2. Le banc est
limité par le processeur (navigateurs et relais sur la même machine) : plus de workers allongent chaque essai, et d'un runner à l'autre la
somme des durées d'essai varie de 20 % à réglage égal. Le gain de 3 workers est donc modeste (une demi-minute) ; 4 ne fait pas mieux.

| Workers | Essais (mur) | Somme des durées d'essai | Job `banc` |
|---|---|---|---|
| 2 (défaut) | 8 min 21 | 15 min 17 | 10 min 04 |
| **3 (retenu)** | **7 min 12 ; 8 min 33** | 19 min 27 ; 23 min 34 | **8 min 47 ; 9 min 45** |
| 4 | 7 min 39 | 26 min 01 | 9 min 14 |

**Délai du banc** : à 498 essais, les essais ont duré 13 min 40 (run du 12/12/2026) et le job 15 min 12 : le délai de 15 min coupait le banc
au dernier essai, sur plusieurs PR de suite. À plus de 800 essais (13/12/2026), le banc d'un seul tenant durait de 18 à 25 min et dépassait
même 25 min : il bloquait les fusions.

**Le banc en trois parts** (14/12/2026) : `--shard` de Playwright partage les essais en trois tiers (`fullyParallel`), un job par tiers,
`fail-fast: false` pour voir d'un coup tout ce qui casse. Chaque part repaie environ 2 min d'installation (`npm ci`, navigateurs, build du
banc) et attend sa place, mais aucune ne dépasse 15 min : au premier run (831 essais), 5 min 46, 7 min 04 et 12 min 52. Les tiers sont
égaux en nombre d'essais, pas en durée : la part la plus lente fixe le délai du banc. Le contrôle `banc` attend toutes les parts : la règle
de branche et l'outil de fusion n'ont rien changé. Délai : 20 min par part ; quand une part s'en approche, on ajoute une part, jamais en
jouant moins d'essais.

**Une quatrième part** (14/12/2026) : la troisième, faite surtout des essais sous WebKit (iPhone), durait 19 min et fut coupée deux fois
au délai sur la même PR (#625), quand les deux autres finissaient en 9 à 15 min. Le banc joue donc en quatre parts. Chaque part dépose
ses artefacts sous son numéro (`playwright-report-N`, `comparaison-N`, `captures-entrer-N`).

## Ce qui n'a pas été retenu, mesures à l'appui

- **Cache des navigateurs Playwright** : sur les 46 s d'installation, 40 s sont des paquets système (`--with-deps`, surtout pour WebKit),
  10 s le téléchargement des navigateurs ; le cache en ferait gagner 5 au mieux.
- **Cache de `node_modules`** : 825 Mo à restaurer contre 12 s de `npm ci` sur le cache npm de `setup-node` : rien à gagner.
- **Filtre de chemins** (docs seules : pas d'essais) : aucune des 80 dernières PR ne touchait que des docs.
