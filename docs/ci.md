# La CI

`ci.yml` (« Contrôles ») joue à chaque envoi sur une demande de fusion et sur `main`. Le compte GitHub n'a que **20 jobs simultanés**, partagés
avec `popote-api` et ses chantiers en parallèle : ce qui ralentit la CI, c'est le nombre de jobs multiplié par leur durée (la file d'attente),
pas la vitesse d'un job. D'où trois règles : peu de jobs, le parallélisme **dans** un job, et la CI lourde seulement quand elle sert.

## CI légère, CI complète

| Job | Brouillon | Prête, `main` | Contenu |
|---|---|---|---|
| `front` | oui | oui | lint, `tsc -b`, `tsc -p relais`, contrat (`contrat:verifie`, `sync-contrat --verifie`), jetons, `npm test` (sur une PR ordinaire, les tests liés aux fichiers changés), build, arbre des routes, garde du build, `npm audit` ; **Lighthouse** sur la CI complète seulement |
| `secrets` | oui | oui | gitleaks |
| `banc, part N sur 4` | sauté | oui | le banc Playwright (`docs/banc.md`), en quatre parts : téléphone, PC, deux moitiés de l'iPhone ; arrêtée dès sa première étape sur une PR qui ne change que la documentation, et, pour le PC et l'iPhone, sur toute PR ordinaire |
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

**Délai de `front`** (18/12/2026) : sur la suite complète, `front` durait 9 min 33 sur `main` (c48c178, dont `npm test` 7 min 02) pour un
délai de 10 min ; le train #1285, avec onze PR de plus, l'a dépassé deux fois de suite, coupé dans Lighthouse après 7 min 51 de
`npm test`. Le délai passe à 15 min : la suite complète grandit à chaque PR, et un `front` coupé fait rougir `resultat` sans rien dire
d'un test.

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

**Moins de minutes-jobs** (16/12/2026). Mesure (`mesure-ci.py`, durée de chaque job) : avant, les 20 derniers runs de `main` (15 et
16/12), médianes, sans `deploie-essai` (1,9 min, sur `main` seulement) ; après, le run complet de #953.

| Minutes-jobs | Avant (médiane de 20) | Après (1 run) |
|---|---|---|
| parts du banc, dans l'ordre | 9,5 ; 9,9 ; 12,3 ; 13,5 | 10,2 ; 12,2 ; 9,0 ; 11,9 |
| les quatre parts | 45,2 | 43,3 |
| `front` | 7,5 | 7,4 |
| les autres | 1,1 | 0,9 |
| run complet, mêmes jobs | 55,9 | 51,5 |

Ce qui a changé :
- **Parts par projet** : téléphone, PC, et deux moitiés de l'iPhone (WebKit, deux fois plus lent), au lieu de quatre quarts égaux en nombre
  d'essais : la part la plus lente passe de 13,5 à 12,2 min (somme estimée des durées d'essai par part : 27, 32, 22 et 31 min, au lieu de
  21, 23, 26 et 42).
- **Navigateurs en cache** (`~/.cache/ms-playwright`, clé : la version de Playwright) et Chromium sans interface seulement
  (`--only-shell`) ; les paquets du système s'installent à chaque fois, ils font l'essentiel des 40 s.
- **Build du banc sans `tsc -b`** : `front` vérifie les types du même commit.
- **Banc choisi dans chaque part** : sur une PR qui ne change que la documentation (`docs/`, les `.md` de la racine), chaque part
  s'arrête après sa première étape, réussie ; sur `main` et sur une PR `chore(train)`, tout joue. Sur les 100 dernières PR fusionnées,
  2 l'auraient sauté.

Les durées d'une même part varient de 30 % d'un runner à l'autre : sur un seul run, ces gains se distinguent mal du bruit. La division par
deux n'est pas à portée sans jouer moins d'essais sur une PR : les essais font 39 des 43 minutes du banc.

### Ne jouer que les essais liés (17/12/2026)

Une PR ordinaire (ni `chore(train)`, ni changement de configuration) ne joue que les essais liés à ses fichiers changés ; la suite
complète joue avant main : sur chaque train, sur chaque envoi sur `main` et chaque nuit (`schedule`, 1 h 47 UTC). Décision du 16/12/2026
(Kamil), le pendant de celle de `popote-api` : vers `main`, seulement par trains. L'étape « Choisir » de `front` et de chaque part du banc
lance `scripts/selection-du-banc.mjs` sur `git diff HEAD^1 HEAD` (la PR fusionnée avec main, moins main) :

- **Vitest** : `vitest run --changed HEAD^1`, les tests qui importent un fichier changé, même de loin (le graphe des modules de Vite),
  et les tests changés eux-mêmes ; s'il n'y en a aucun, l'étape réussit (`--passWithNoTests`).
- **Banc** : le téléphone (Chromium) joue en entier ; les parts du PC (Chromium) et de l'iPhone (WebKit) réussissent sans rien jouer
  (17/12/2026 : le PC rejoint l'iPhone, décision de Kamil du 16/12/2026). Les trois projets jouent les mêmes fichiers d'essais, à
  des tailles d'écran et des moteurs différents : une PR ordinaire voit ce qu'elle casse sous la taille d'un téléphone, le PC et
  l'iPhone se jouent avant `main`, sur le train.
- **Suite complète**, dans le doute : un changement sous `.github/`, `contrat/`, de `package.json`, du fichier de verrouillage, de
  `vite.config.ts` (la configuration de Vitest), de `playwright.config.ts`, d'un `tsconfig*.json`, de `src/test/setup.ts` ou du script
  de choix lui-même.

Aucun test n'est retiré, aucun seuil baissé : les contrôles `front`, `banc` et `resultat` gardent leur nom et réussissent. Le risque : une
PR fusionnée seule, hors train, n'a joué que sa sélection ; le run de `main` qui suit joue tout.

**Mesure** (`mesure-ci.py` et durées des jobs, 16/12/2026) : avant, la médiane des 6 runs de `main` du 16/12 ; après, la PR d'essai
#962 (un commentaire dans `src/shopping/details.ts`, importé par beaucoup d'écrans : un cas plutôt défavorable), prête. Vitest y a joué
91 des 241 fichiers de tests ; les deux parts de l'iPhone se sont arrêtées après « Choisir ».

| Minutes-jobs | Avant | Après, PR ordinaire prête |
|---|---|---|
| `front` | 8,5 | 6,6 |
| parts du banc (téléphone, PC, iPhone 1/2, iPhone 2/2) | 13,3 ; 10,7 ; 11,9 ; 13,1 | 12,3 ; 12,8 ; 0,1 ; 0,1 |
| les autres (sans `deploie-essai`, sur `main` seulement) | 0,8 | 1,0 |
| run (avant : somme des médianes) | **58,3** | **32,9** |

Un train, `main` et la nuit jouent toujours tout : 58,6 minutes-jobs par run en médiane, `deploie-essai` compris.

**Le téléphone seul** (17/12/2026). Même mesure, même fichier changé (PR d'essai #999, empilée sur #998, un commentaire dans
`src/shopping/details.ts`) : seule la part du téléphone joue ; celles du PC et de l'iPhone réussissent après « Choisir ».

| Minutes-jobs, PR ordinaire prête | Avant (#962, PC et téléphone) | Après (#999, téléphone seul) |
|---|---|---|
| `front` | 6,6 | 6,5 |
| parts du banc (téléphone, PC, iPhone 1/2, iPhone 2/2) | 12,3 ; 12,8 ; 0,1 ; 0,1 | 14,6 ; 0,3 ; 0,2 ; 0,1 |
| les autres | 1,0 | 0,7 |
| run | **32,9** | **22,4** |

Par rapport à l'origine (58,3 avant le choix des essais liés) : de 58,3 à 22,4 minutes-jobs, ÷2,6. La durée de la part du téléphone
varie d'un runner à l'autre (12,3 min en médiane, 14,6 min ici) : sur un seul run, l'écart se mêle au bruit. Ce qui reste d'une PR
ordinaire est le banc sous Chromium au format téléphone (14 minutes-jobs), que la décision garde.

## Le dépôt en privé

Tant que le dépôt est public, rien de ce qui suit ne joue. En privé, le compte gratuit n'a plus que 2 000 minutes par mois pour les deux
dépôts ensemble, chaque job arrondi à la minute. Chaque workflow se décide donc à l'exécution par `github.event.repository.private`, présent
dans la charge de chaque événement, `schedule` et `workflow_dispatch` compris (`scripts/private-mode.test.mjs` évalue les conditions pour
chaque événement, dans les deux visibilités, et joue les scripts des étapes).

| En privé | Ce qui joue | Coût estimé |
|---|---|---|
| Brouillon | `secrets` ; `front` est sauté sous le nom `front (au passage en prêt)` | 1 minute-job |
| Demande prête | `front`, `secrets`, `contrat-amont`, `resultat` : le banc est sauté, `resultat` n'admet que son saut | 10 minutes-jobs |
| `main` | tout, puis `deploie-essai`, comme en public | 65 minutes-jobs |
| La nuit, CodeQL | rien | 0 |
| Crons | `contrat-quotidien.yml` (inchangé), `bout-en-bout.yml` le lundi seulement (et plus sur `main`) | 50 minutes par mois |

- **Le banc ne joue plus que sur `main`** : c'est le job le plus cher (quatre parts, WebKit compris). Un rouge s'y corrige en avant.
- **`popote-api` privée ne se lit plus sans jeton** : le secret de dépôt `POPOTE_API_READ_TOKEN` (un jeton à grain fin, lecture seule du contenu
  de `popote-api`, rien d'autre) sert à `sync-contrat --verifie`, à `contrat-amont.sh` et au checkout de `bout-en-bout.yml`. Avec lui, tout
  passe par l'API de GitHub ; en public, il reste vide et rien ne change. En local, `POPOTE_API_READ_TOKEN=… npm run contrat:sync -- main`.
- **La relecture avant la prod** : l'environnement `prod` et son relecteur obligatoire n'existent pas dans un dépôt privé gratuit. En privé,
  `deploie-prod.yml` demande à la place les 7 premiers caractères du commit de `main` à déployer, et refuse tout lanceur qui n'est pas le
  propriétaire du dépôt (`docs/exploitation-front.md`, « La mise en prod »).
- **Les environnements n'ont plus ni secrets ni variables** : chaque valeur vient du dépôt. `CLOUDFLARE_ACCOUNT_ID` se recopie tel quel ;
  le jeton Cloudflare prend un préfixe, `ESSAI_CLOUDFLARE_API_TOKEN` et `PROD_CLOUDFLARE_API_TOKEN`, et l'adresse de la prod devient la
  variable `PROD_API_ORIGIN`. Ne jamais créer au niveau du dépôt `CLOUDFLARE_API_TOKEN` ni `API_ORIGIN` sans préfixe : un oubli de préfixe
  enverrait la prod avec la valeur de l'essai.
- **Les artefacts se gardent un jour** au lieu de sept : le quota d'un dépôt privé gratuit est de 500 Mo.
- **Risque accepté en privé** : le jeton de prod devient lisible par tout workflow de toute branche du dépôt, et la protection de `main`
  disparaît (`fusionne-prive.py`, hors dépôt, porte la liste des contrôles requis : `front`, `secrets`, `resultat`).

## Ce qui n'a pas été retenu, mesures à l'appui

- **Cache de `node_modules`** : 825 Mo à restaurer contre 12 s de `npm ci` sur le cache npm de `setup-node` : rien à gagner.
- **Filtre de chemins sur le workflow** (`paths-ignore`) : un workflow filtré ne rapporte pas `front` ni `secrets`, et la PR ne se
  fusionne plus. La sélection se fait dans chaque part du banc (ci-dessus).
