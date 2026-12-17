# Conventions de popote-web

Reprises du § 8 de la [spec du socle](superpowers/specs/2026-11-12-socle-design.md).

### 8.1 Communes
- Identifiants du code et de l'API en anglais ; textes de l'écran, documentation et messages de commit en
  français.
- Commits Conventional Commits (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`), description en français,
  sans ligne de co-auteur. Branches `type/sujet`. Demandes de fusion courtes (400 lignes visées), gabarit à
  quatre parties (quoi, pourquoi, comment vérifié, risques).
- `main` protégée : fusion seulement avec l'intégration continue verte et la revue faite.
- Chaque étape se ferme par une revue adverse (agent à l'œil frais), les tests par mutation sur la logique
  d'argent et de cycle, et un essai au navigateur avec captures regardées.


### 8.3 `popote-web`
- TypeScript strict ; routes typées (TanStack Router) avec chargement à la demande par route ; une frontière
  d'erreur par route ; données seulement par le client généré et des hooks TanStack Query par ressource, avec
  des clés précises (plus d'invalidation globale) ; aucun `fetch` hors de la couche API.
- Le relais Cloudflare (fichiers + `/api/*`) vit dans ce dépôt, avec l'adresse de l'API de chaque
  environnement en configuration.
- Suivi des erreurs du navigateur (D4) et budgets de performance (Lighthouse) dans l'intégration continue. Le suivi des erreurs
  (Sentry, `src/error-tracking/`) est la seule sortie du navigateur hors de `/api` : son SDK n'est chargé qu'à la première erreur, envoie
  vers le seul hôte d'ingestion que la CSP admet, et ne garde qu'une liste blanche ; voir `docs/exploitation-front.md`.

#### Règles durables de la fondation du front
Tirées des règles d'exécution du [plan de la fondation](superpowers/plans/2026-11-13-fondation-du-front.md) ; elles valent
pour toute la vie du dépôt. Chaque règle dit **où est sa garde** : une garde « à venir » n'existe pas encore, la règle
tient alors à la relecture.
- **Aucun `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon` ni import d'`openapi-fetch` hors de `src/api/`** : garde en place
  (`src/architecture.test.ts`). Le même test refuse, **partout dans `src/`** (`src/api/` compris) : `VITE_*`, le nom de l'ancien fournisseur
  d'authentification (aussi dans `package.json`), `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, `popLayout` ; il lit le
  texte, commentaires compris, hors tests et schéma généré. **Une nouvelle règle** se pose dans `REGLES` avec son leurre dans `LEURRES`
  (un test refuse une règle sans leurre). `dangerouslySetInnerHTML` est aussi gardé par oxlint (`react/no-danger`).
  **Pas de `<div onClick>`**, d'`<img>` sans `alt`, de `<label>` orphelin : garde en place (oxlint `jsx-a11y`).
- **Un formulaire modifié appelle `useSaisieEnCours(modifie)`** (`src/pwa/saisie-en-cours.ts`) : tant que l'un l'est, la mise à jour de l'appli
  ne recharge pas la page (recharger perdrait la saisie). Le compteur est **en mémoire seulement** : aucune donnée n'est écrite dans le navigateur,
  et `src/architecture.test.ts` refuse `localStorage`, `sessionStorage`, `indexedDB` et les cookies partout dans `src/`, sauf `ancien-front.ts`, qui
  efface les jetons de l'ancien front, et `cooking/kitchen-store.ts`, la cuisine sans réseau (monde Cuisiner, § 19 ; K-C14) : une liste blanche
  de l'écran de cuisine, sous le foyer et la personne qui la gardent, oubliée à la déconnexion, à un `401`, à un autre compte, quand la
  session quitte la cuisine et après 24 heures (`cooking/kept-kitchen.ts`) ; et `error-tracking/report.ts`, qui compte le temps de l'onglet
  (`sessionStorage`) les erreurs déjà envoyées à Sentry : un nombre, rien de l'erreur ni de la personne ; et `etats/reload-after-deployment.ts`,
  l'heure du dernier rechargement seul après un déploiement (`sessionStorage`, partagée avec `public/startup-failure.js`), contre une boucle ; et `etats/hold-router-reload.ts`, hors ligne, la clé qui retient le rechargement du routeur sur un morceau de code manquant (`sessionStorage`, le message de l'échec et son adresse, rien de la personne). Garde de la mise à jour : `src/pwa/MiseAJour.test.tsx` ; de la PWA livrée : `scripts/verifie-pwa.mjs`.
- **Aucun texte en dur dans le JSX** : un catalogue par domaine, `src/textes/<domaine>.ts` (fonctions typées, pluriels par
  `Intl.PluralRules('fr')`). Les mots de la marque et les légendes du banc font exception. Pas de garde automatique prévue :
  relecture.
- **Une frontière d'erreur par route** (`errorComponent: ErreurRoute`), et un `document.title` par route : garde en place (`src/routes/routes.test.tsx`
  lit le source de chaque fichier de route). Au-dessus, **le dernier filet** (`FiletDeDernierRecours`, `main.tsx`) rend une page quand la racine, le
  routeur ou un fournisseur plante : jamais d'écran blanc.
- **Pas de `style=` en ligne dans un fichier HTML, ni de `<script>` en ligne** : la CSP est en `enforce` (`script-src 'self'; style-src 'self'`,
  `wrangler.jsonc`) ; garde en place (`scripts/verifie-build.mjs`, joué par `garde-du-build.sh` avant tout déploiement).
- **Tests par rôle et nom** (`getByRole` d'abord, puis `getByLabelText` ; `getByTestId` en dernier recours), interactions par
  `userEvent.setup()`, chemin clavier avec `user.tab()`, horloge et hasard injectés : relecture. **`verifieAxe`
  (`src/test/axe.ts`) sur chaque composant** : relecture, puis le banc le parcourt (`e2e/banc.axe.spec.ts`). `verifieAxe` est une garde partielle :
  il ne mesure ni le contraste, ni la taille des cibles, ni les zones défilantes (happy-dom n'a pas de mise en page), qui se
  vérifient dans Chromium sur le banc.
- **Les tests se jouent sur un téléphone** (390 px, `src/test/setup.ts`) : la fenêtre de 1024 px de happy-dom serait déjà celle du PC.
  Un écran qui change de structure sur PC (`useWideScreen`) se teste en appelant `setViewport(DESKTOP)` (`src/test/viewport.ts`)
  avant de le monter ; une simple mise en page `min-[900px]:` se mesure dans Chromium, au projet `pc` du banc.
- **Chaque serveur de test (`setupServer`) sert Popote disponible** (`GET /assistant/limite`, `src/test/setup.ts`), après ses propres
  réponses : la barre de la coque lit la limite sous chaque écran. Un test de Popote au repos sert la sienne.
- **Aucune donnée personnelle** dans les fixtures, le banc, les captures : prénom d'exemple « Léa », adresses `@exemple.fr`.
- **Pas de barrel `index.ts`** : on importe par chemin (relecture).
- **TypeScript strict** (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`) : garde en place, les tests sont compilés par
  `npx tsc -b`.
- **Dépendances** : les outils de test et de construction ajoutés par la fondation sont en versions exactes (`--save-exact`) ; une
  mise à jour est le travail de Dependabot, pas un effet de bord. Seules les licences MIT, Apache-2.0 et OFL-1.1 (polices)
  entrent dans le build livré : relecture et `npm view`. **MPL-2.0 admise le 13/11/2026 pour les outils de test non livrés,
  non modifiés (`axe-core`, `@axe-core/playwright`) ; jamais dans `dist/`** : garde en place, l'étape « Garde du build » de la CI
  refuse `axe-core` dans `dist/`.

---


## L'API

Le front ne parle qu'à `/api` (voir `popote-api/docs/normes-api.md`).

Tout appel passe par la couche `src/api/` (F5a) : `lit(client.GET(...))` rend les données ou lève `ErreurApi`,
`TropDeDemandes` ou `ErreurReseau` ; `litVide` sert les routes sans corps. Une écriture qui crée ou déclenche un effet
porte `nouvelleCle()` (le contrat la rend obligatoire au type) et, à la reprise, **la même** clé. Les états
transverses (réveil, limite, réseau, session) s'abonnent à `evenements` de `src/api/evenements.ts`.

**Une ressource = un fichier** de `src/api/ressources/` : ses clés (précises : `['moi']`, plus tard `['budget', mois]`), ses
`queryOptions` et ses hooks. Aucune invalidation globale : on invalide la clé de la ressource touchée. Les réglages de reprise
vivent dans `src/api/reprises.ts` : une lecture est rejouée deux fois au plus sur une coupure du réseau, un 502, un 503 ou un
504 (jamais sur un 4xx) ; une écriture n'est rejouée que par `optionsEcriture`, qui exige `cle` (la clé d'idempotence, de
`nouvelleCle()`) **dans les variables** de la mutation, jamais fabriquée dans `mutationFn` : TanStack Query rejoue avec les mêmes
variables, donc la même clé.

La clé se fabrique **une fois par intention** (état ou ref du composant), non à chaque clic ni dans la fonction de la mutation :
deux clics avec deux clés sont deux envois. Après un succès, on en fabrique une neuve, sinon le serveur rejoue l'ancienne réponse.
Elle est typée `CleIdempotence` (sortie de `nouvelleCle()` seule) et vérifiée à l'exécution. Le client de requêtes ne reprend les
écritures en pause au retour du réseau que monté : `QueryClientProvider` le fait, un test appelle `queryClient.mount()`.

**Un `retour` ou toute adresse venue de l'adresse du navigateur passe par `cheminSur`** (`src/api/chemin-sur.ts`) avant d'être
suivie : il n'accepte qu'un chemin de l'appli. Le routeur recopie les paramètres inconnus : on lit `retour` par `Route.useSearch()`,
jamais par `location.search`. Les routes qui exigent une session sont les enfants de `src/routes/_connecte.tsx`.
