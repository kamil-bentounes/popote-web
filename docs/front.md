# Le front, où est quoi

Pour qui arrive sur le dépôt. Les règles durables sont dans [`conventions.md`](conventions.md), le banc dans [`banc.md`](banc.md), le contrat de l'API dans
[`contrat.md`](contrat.md), l'exploitation dans [`exploitation-front.md`](exploitation-front.md), les budgets dans [`performance.md`](performance.md).

## La structure de `src/`

| Dossier | Ce qu'il contient |
|---|---|
| `main.tsx` | le point d'entrée : démarre le réveil et le réseau, crée le client de requêtes et le routeur, rend l'appli sous **le dernier filet** (`FiletDeDernierRecours`) |
| `routes/` | les routes (TanStack Router, par fichiers, chargement à la demande) ; `__root.tsx` est la coque (lien d'évitement, bandeau du réseau, `#contenu`, qui prend le focus à chaque changement de chemin, ou l'élément qu'un écran marque `data-focus-arrivee`) ; `_connecte.tsx` est la porte des écrans qui exigent une session, et pose la barre « Parle-moi » ; `_connecte.index.tsx` est l'accueil `/` (l'ancienne adresse `/accueil` y renvoie, pour les liens gardés) ; `routeTree.gen.ts` est **généré** |
| `api/` | **le seul endroit qui parle au réseau** : `client.ts` (le client généré du contrat), `erreurs.ts` (les erreurs typées), `evenements.ts` (le point de contact avec les états transverses), `reprises.ts` et `query-client.ts` (les reprises), `ressources/` (une ressource = un fichier : clés, options, hooks), `schema.d.ts` et `routes-protegees.ts` (**générés**) ; `push-schema.d.ts` (et `depart-schema.d.ts`, le départ du foyer), les types des routes pris au contrat de la PR de l'API, en attendant qu'elles arrivent au contrat épinglé (à supprimer au `contrat:sync` qui les apporte) ; `today-schema.d.ts`, de même pour l'état de l'accueil (`GET /me/today`); `recipes-schema.d.ts`, de même pour les routes des recettes |
| `entrer/` | les écrans du parcours « Entrer » : la porte, le code, l'empreinte (`/entrer/cle`, `useEntreeParEmpreinte`), l'invitation (`/invitation`, le jeton du lien en mémoire seulement : `jeton-d-invitation.ts`) et la bienvenue (`/bienvenue`), leur mise en page (`DecorEntree`) ; les constats de chaque tâche sont dans `docs/superpowers/plans/entrer-constats/` |
| `compte/` | « Mon compte » (`/compte`) : qui est connecté, ses appareils (le nom et la date lisibles d'une session : `appareil.ts`), ses empreintes (`MesEmpreintes.tsx`), la déconnexion ; la preuve récente que d'autres gestes demandent (`PreuveRecente.tsx`) ; partir (`/compte/partir`, « Tu pars ? ») : quitter le foyer (`/compte/quitter`) ou supprimer son compte (`/compte/supprimer`), deux gestes sans retour sur le même écran (`GesteSensible.tsx` : ce qui change, la preuve, le bouton à maintenir) ; l'adieu (`/adieu`, ouvert seulement après une suppression : `adieu.ts`) ; « sans foyer » (`/sans-foyer`, où la garde mène qui n'a plus de foyer : le décompte avant l'effacement, ses données, une nouvelle invitation) |
| `foyer/` | « Notre foyer » (`/foyer`) : les places (`places.ts`, fonction pure : moi, les autres, les places libres, la première portant l'invitation suivie), la page et la feuille d'invitation (`PageFoyer.tsx`) ; la fête de l'envoi part après la fermeture de la feuille (`Sheet` `afterClose`) |
| `budget/` | l'écran Budget et la tuile Budget de l'accueil, `operations/` (l'écran « À ranger »), `point/` (le point du mois) et `advances/` (la dépense en liquide et l'avance : le bloc de Popote, les cartes, la confirmation, l'annulation) ; les montants et les jours s'y écrivent (`amount.ts`, `calendar.ts`), jamais ne s'y calculent : l'API rend chaque chiffre. `setup/` : « Poser le budget » (les étapes, les revenus, puis les sept thèmes de charges : `Charges`, `ThemeCard` (une carte de pastilles, qui sert aussi aux réglages), `ChargeLine`, `ThemeRail`, la carte des oublis et le récapitulatif en ticket, tamponné à la validation : `Summary` ; le partage et la pose du budget : `Share`, dont le choix et ses parts, rendues par l'API, sont tenus par `useShareChoice`, et dont la règle, les curseurs et les parts (`ShareParts`) servent aussi aux réglages ; `Choices`, le choix en boutons radio ; `pills.ts` range les pastilles d'un thème, dont celles d'une charge déjà dite ailleurs, en pointillés, comptée une fois) ; ses écritures passent l'une après l'autre par `useDraftWrites`, chacune sur la version lue au moment de partir (`If-Match` : celle du brouillon, ou celle de la charge corrigée ou retirée) ; les compteurs viennent de `Setup.totals`, relu après chaque charge. `bank/` branche le compte joint (`/budget/banque`, puis le retour de la banque `/budget/banque/retour`). `settings/` : les réglages d'un budget posé (`/budget/reglages`, la roue de l'en-tête de l'écran Budget) : la proposition en cours ou la dernière réponse (`ProposalNote`, avec « Retirer ma proposition »), et la liste (`ShareSetting` : la règle de partage et ses parts en pour cent, à changer ; `IncomeSetting` : changer son revenu ; l'un et l'autre ouvrent une proposition à l'autre, et `useEditing` rend le focus au bouton qui a ouvert la ligne ; `LearnedSetting` : les libellés que le classement a retenus, à retirer ; `SharedChargesSetting` et `PersonalChargesSetting` : les charges à deux par thème, celles de chacun par personne, sur les cartes et les écritures de « Poser le budget », `useDraftWrites` relisant la proposition et l'état après une charge d'un budget posé) ; chaque écriture passe par `useSettingsWrite` : rien ne change avant la réponse de l'API, puis tout `['budget']` est relu ; sans réponse, une relecture dit si elle est passée |
<<<<<<< HEAD
| `recipes/` | le monde Cuisiner, côté recettes : la liste (`/recettes`, `RecipesScreen`), dont la recherche et les filtres vivent dans l'adresse (`address.ts`) et que l'API pagine par dix ; la vignette (`RecipeTile`, avec la photo ou, à défaut, le carré de couleur à l'initiale) ; les durées et l'énergie s'y écrivent (`format.ts`), jamais ne s'y calculent |
| `today/` | le parcours « Aujourd'hui » : la barre « Parle-moi » (`TalkBar`), ses routes sans barre en un seul tableau (`talk-bar-paths.ts`, à tenir à jour pour une nouvelle route plein écran) et `useHidesTalkBar`, par lequel un écran d'erreur la cache |
=======
| `today/` | le parcours « Aujourd'hui » : l'accueil (`HomeScreen`, sa salutation `greeting.ts` et la ligne du repas `MealRow`, tous lus de `GET /me/today`, relu toutes les minutes et au retour sur la fenêtre : jamais l'horloge de l'appareil), la barre « Parle-moi » (`TalkBar`), ses routes sans barre en un seul tableau (`talk-bar-paths.ts`, à tenir à jour pour une nouvelle route plein écran) et `useHidesTalkBar`, par lequel un écran d'erreur la cache |
>>>>>>> origin/main
| `etats/` | les états transverses : réveil de l'API, chargement, erreur, page introuvable, « trop de demandes », perte de réseau, session expirée, et le dernier filet |
| `ui/` | les composants du système « Jeu » (`Button`, `Block`, `Pot`, `Sheet`, `HoldButton`, `Confetti`…) ; chacun a son test et sa section du banc |
| `pwa/` | la mise à jour de l'appli (`MiseAJour`) et `useSaisieEnCours` |
| `sw/` | le service worker (`sw.ts`, workbox ; `vite-plugin-pwa` n'y injecte que la liste du précache), compilé à part (`tsconfig.sw.json`, types `WebWorker`) ; gardé en CI par `scripts/verifie-pwa.mjs`, qui l'exécute. `push.ts` : les notifications (le message déclaratif de l'API ou le repli entier, jamais un push muet ; le clic n'ouvre qu'une page de l'appli ; l'abonnement renouvelé par le navigateur) ; `push-api.ts` : son seul appel réseau, l'exception écrite à « aucun `fetch` hors de `api/` » |
| `push/` | les notifications côté page : `platform.ts` (iOS, installée, prise en charge, `readPermission`), `state.ts` (l'état montré, fonction pure), `subscription.ts` (les gestes : `activate`, à appeler directement dans le clic car la permission doit suivre le geste ; `unsubscribeThisDevice`, pour la déconnexion ; `browserSubscriptionOptions`, l'abonnement du navigateur lu comme une ressource), `subscription-body.ts` (le corps d'enregistrement, partagé avec le service worker), `reconcile.ts` (à chaque chargement, la coque connectée réenregistre l'abonnement du navigateur) |
| `notifications/` | l'écran « Notifications » des réglages (`/reglages/notifications`, adresse provisoire) : `NotificationsPanel` (le bloc de l'appareil et les interrupteurs par monde, contenus purs que le banc rend) et `NotificationsScreen` (branché : les gestes, les clés d'idempotence, le focus et les annonces) |
| `textes/` | **tous les textes de l'écran**, un catalogue par domaine |
| `styles/` | les jetons du système, les polices, `composants.css` (le CSS du système, porté tel quel) et `ajouts.css` (les composants que le système n'a pas encore, dans la même couche, avec ses seuls jetons : l'interrupteur, le curseur à poignée) |
| `banc/` | le banc : une page de développement qui montre chaque composant dans chacun de ses états (jamais livrée) |
| `test/` | les aides de test (axe, mise en place) ; hors de la garde d'architecture |

`relais/` est le relais Cloudflare (les fichiers et `/api/*`), `scripts/` les gardes du build et de la CI, `e2e/` les essais Playwright, `contrat/` la copie épinglée du contrat.

## Ajouter une route
1. Un fichier `src/routes/<chemin>.tsx` : `createFileRoute('/…')({ component, head, errorComponent: ErreurRoute })`. **`errorComponent` et un `head` avec le titre** sont
   exigés (`routes.test.tsx` lit le source) ; le titre d'une page vient de `src/textes/navigation.ts`, seuls textes qu'une route importe : sa
   configuration est dans le paquet d'entrée, chargé par toutes les pages.
2. Une page qui exige une session va **sous `_connecte`** (`_connecte.<nom>.tsx`) : la garde lit `moi` et renvoie à « Entrer » sans session. Une page qui doit d'abord s'ouvrir sans session (le retour de la banque, qui échange son jeton avant tout) reste hors de `_connecte` et appelle
   la même garde (`etats/garde-session.ts`) dans son `beforeLoad`.
   Une page dont l'adresse prolonge celle d'une autre sans s'y poser (la parente n'a pas d'`Outlet`) prend un `_` après le segment parent :
   `_connecte.compte_.supprimer.tsx`.
3. `npm run dev` régénère `routeTree.gen.ts` (la CI refuse un fichier généré périmé : `git diff --exit-code`). Un fichier `*.test.tsx` voisin d'une route n'en est pas une
   (seul `routes.test.tsx` est ignoré par son nom exact) : mettre les tests hors de `src/routes/`.

## Ajouter une ressource de l'API
Un fichier `src/api/ressources/<nom>.ts` : la clé **précise** (`['moi']`, `['recettes', id]`), les `queryOptions`, le hook. On lit par `lit(client.GET(…))`, jamais par un `fetch`. Une
écriture passe par `optionsEcriture` et porte une **clé d'idempotence** (`nouvelleCle()`), gardée par l'appelant, renouvelée après un succès. Après un changement de route côté
`popote-api` : `npm run contrat:sync` puis `npm run contrat:genere` (voir `contrat.md`). Une route attendue mais absente du contrat se simule **dans la ressource**, derrière le
client, avec un commentaire « Route absente du contrat » (exemple : `budget-transfer.ts`) ; l'écran n'en sait rien, et la PR le note en question ouverte. Un écran qui pose ses formes vides avant la réponse lit sans suspendre
(`useQuery` avec `throwOnError`, pour la seule première lecture : une relecture ratée garde l'écran déjà lu) et sa route amorce la lecture dans son `loader` (`prefetchQuery`, sans l'attendre) : « Réessayer » relance ainsi la lecture (exemple :
`routes/_connecte.budget.index.tsx`).

## Ajouter un composant du système
1. `src/ui/<Nom>.tsx` et `<Nom>.test.tsx` (requêtes par rôle et nom, chemin clavier avec `user.tab()`, `verifieAxe`) ; les classes sont celles du système (`.bouton`, `.bloc`…), les
   couleurs des jetons, jamais une valeur en dur. Un composant que le système n'a pas encore pose ses règles dans `styles/ajouts.css`, jamais dans `composants.css` (son test le
   compare au système règle à règle). Les textes qu'il dit lui-même vont dans `src/textes/`.
2. Sa section du banc : `src/banc/sections/<nom>.tsx` avec **chaque état** de la référence (`reference` : le début de la légende de `reference.html`). Le banc la charge seul.
3. Rien d'autre à éditer : pas de barrel `index.ts`, pas de liste centrale. `npm run build:banc && npx playwright test` joue axe, les cibles de 44 px, le clavier et la comparaison.

## Ajouter un état transverse
Un fichier `src/etats/<Nom>.tsx` : **un contenu pur** (`Contenu<Nom>`, que le banc rend) et le composant branché (sur un événement de `api/evenements.ts`, une machine, ou l'erreur
d'une route). Une **seule région annoncée** par écran (`role="status"` ou `alert`, montée vide puis remplie : `useAnnonce`) ; la marmite (`Pot`) n'a pas d'`annonce`. Ses phrases vont
dans `src/textes/<domaine>.ts` et sont **la seule source** de cet état : un parcours qui le rencontre rend le composant et ne redit rien. Il se pose dans `Transverses.tsx` (hors de
`#coque`, que le réveil rend inerte) ou dans la coque (`__root.tsx`) s'il doit rester dans le flux.

## Les gardes qui font échouer la CI
Lint (oxlint, `jsx-a11y`), `tsc -b` et `tsc -p relais`, `npm test` (`architecture.test.ts` : aucun `fetch` hors de `api/` sauf `sw/push-api.ts`, pas de `VITE_`, de `innerHTML`, de stockage du navigateur…),
`jetons:verifie`, `contrat:verifie`, la garde du build (`garde-du-build.sh` : CSP, service worker, PWA), le banc (CSP en `enforce`, axe, cibles, clavier, comparaison stricte avec
`reference.html`), Lighthouse (les budgets), gitleaks, `npm audit`.
