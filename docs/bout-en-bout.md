# Le harnais de bout en bout

Le banc joue le front contre une fausse API. Ce harnais le joue **contre la vraie** : le build de prod, servi par le vrai relais
(`wrangler dev`, la CSP de `wrangler.jsonc`), relaie `/api` vers l'API de `popote-api` lancée à côté. L'API lit et écrit dans une pile
Supabase à elle, qui a sa base et sa boîte Mailpit. Il dit si le front et l'API s'entendent encore : un écart de contrat, de cookie,
d'origine ou de CSP s'y voit, quand le banc ne peut pas le voir.

## Le lancer

```bash
npm run e2e:bout-en-bout                        # tous les essais
npm run e2e:bout-en-bout -- entree.spec.ts      # un fichier (les arguments vont à Playwright)
POPOTE_API_DIR=~/chemin/vers/popote-api npm run e2e:bout-en-bout
```

- `POPOTE_API_DIR` : le dépôt `popote-api`, `../popote-api` par défaut. Ses dépendances doivent être installées : `uv sync` pour l'API,
  `npm ci` pour la CLI de Supabase. Il faut aussi Docker et Chromium (`npx playwright install chromium`).
- `BOUT_EN_BOUT_CONSTRUIT=1` : `dist/` est déjà le build de prod (c'est le cas en CI). Sans lui, le script refait `npm run build`.
- Le harnais construit `dist/` en build de prod : contrairement au banc, rien n'est à refaire avant un déploiement à la main.
- Arrêter la pile une fois fini : `cd "$POPOTE_API_DIR" && SUPABASE_PROJECT_ID=popote-bout-en-bout npx supabase stop`.

## Ce que fait `scripts/bout-en-bout.sh`

1. Il démarre, si elle ne tourne pas déjà, la pile Supabase `popote-bout-en-bout` du dossier `supabase/` de l'API. Les ports sont à part
   (56321 pour l'API Supabase, 56322 pour la base, 56324 pour Mailpit, 56325 pour son SMTP), loin de ceux des piles de l'API (543xx
   et 553xx). Les services inutiles sont retirés, et le démarrage se tente trois fois.
2. Il donne aux rôles `popote_api` et `popote_internal` le mot de passe local des tests d'intégration de l'API. Une base neuve n'en a
   pas.
3. Il lit la clé secrète de la pile : c'est une clé de démonstration locale, pas un secret.
4. Il passe la main à Playwright (`playwright.bout-en-bout.config.ts`). Playwright lance :
   - l'API sur `127.0.0.1:56380` (`POPOTE_ENV=local`, mails par `mailpit`, front admis par `POPOTE_ORIGINE_DU_FRONT_LOCAL`) ;
   - le relais sur `localhost:56373`, avec un secret tiré à chaque lancement.

Le front est servi sur `localhost`, pas sur `127.0.0.1` : une adresse IP n'est pas un RP ID de clé d'accès. `wrangler dev` est lancé avec
`--local-upstream` : sans cette option, il réécrit `Origin` sur l'hôte de la route d'essai, et la garde d'origine de l'API refuse alors
toute écriture.

Toutes les personnes du harnais arrivent de `127.0.0.1`. Les limites par IP de l'API sont donc relevées. Les limites par adresse et par
compte restent celles de l'API.

## Écrire un essai

Les essais sont dans `e2e/bout-en-bout/`. Le banc (`playwright.config.ts`) les ignore. Chaque essai :
- importe `test` de `e2e/garde.ts` : une violation de CSP, une erreur de console ou une exception le fait échouer ;
- crée **sa** personne et **son** foyer (`creeUnFoyer` de `aides/pile.ts`, une adresse par essai). Les essais tournent à deux en
  parallèle dans la même base et ne se gênent pas ;
- entre par le vrai parcours (`entreParLeCode`) : le code est lu dans la boîte Mailpit de la pile, puis retiré.

`sql()` n'écrit dans la base qu'en administrateur, pour ce que l'appli ne sait pas faire (créer un foyer sans passer par une invitation).
Tout le reste passe par l'écran ou par `/api`, comme une personne.

## Ce que les essais prouvent

- `entree.spec.ts` : l'entrée par le code lu dans la boîte. La session est un cookie `__Host-` (httpOnly, secure, Lax), et `/me` la
  reconnaît.
- `sans-mot-de-passe.spec.ts` (plan 0.4bis, S16, part web) : la clé d'accès, de bout en bout, avec l'authentificateur virtuel de Chromium.
  Les clés de l'authentificateur sont synchronisées (BE, BS). L'essai couvre :
  - l'enregistrement après le code ;
  - l'entrée par le bouton sans adresse, qui ouvre une nouvelle session (`opened_with = cle`) ;
  - le cookie de la session fermée, refusé ;
  - l'entrée par le remplissage du champ e-mail (médiation conditionnelle : prouvée dans Chromium sans écran) ;
  - le compteur qui recule, refusé et noté `cle_suspecte` ;
  - la garde d'origine à travers le relais.

  Ce que le harnais ne peut pas prouver : une requête qui arrive à l'API sans l'en-tête secret du relais. L'API locale ne l'exige pas ;
  ce refus est prouvé par les tests de `popote-api`.

## En CI

Le workflow `bout-en-bout.yml` est à part de `ci.yml` et n'est pas exigé par la règle de branche. Il tourne :
- sur une demande de fusion qui touche le harnais ;
- à chaque envoi sur `main` ;
- chaque matin, ce qui attrape aussi un écart venu de l'API ;
- à la main.

Il récupère `popote-api` à la référence `POPOTE_API_REF`. Le rapport et les traces sont déposés en artefact `bout-en-bout`.
