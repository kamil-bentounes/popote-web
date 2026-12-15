# État du front (15/12/2026)

Court par choix : le détail est dans les documents cités. Lu sur `main` (1dc5fe75) et sur l'essai, qui servait alors
3b7738b (huit commits derrière `main`).

## La fondation

Faite (plan [`2026-11-13-fondation-du-front.md`](superpowers/plans/2026-11-13-fondation-du-front.md), constats de chaque
tâche dans [`fondation-constats/`](superpowers/plans/fondation-constats/)) : routes, ressources de l'API, système de
dessin et ses jetons, banc et Playwright ([`banc.md`](banc.md)), contrat ([`contrat.md`](contrat.md)), gardes du build
et budgets de performance ([`performance.md`](performance.md)). Les preuves manuelles de F25 restent « non prouvé » :
zoom à 200 %, 320 px et CSP appliquée sur l'essai sont à faire au navigateur, le reste revient à Kamil (plus bas).

## Les mondes

Chaque monde a sa spec dans [`superpowers/specs/`](superpowers/specs/) et ses scénarios au clic dans `e2e/parcours.*` ;
l'en-tête de chaque fichier dit quels critères il joue et lesquels l'API tient.

- **Entrer** : revue « œil frais » faite (E8, #523) et ses deux décisions livrées. Reste l'écran de `401
  compte_supprime` (« Ce compte a été supprimé. ») et le rejeu sur l'essai, qui attend la boîte mail de Kamil.
- **Aujourd'hui** : critères 1 à 14, 16 et 17 au clic (`e2e/parcours.aujourdhui.spec.ts`) ; le 15 (captures) revient à
  la session de design.
- **Semaine et Frigo** : `e2e/parcours.semaine.spec.ts` et `e2e/parcours.frigo.spec.ts`. La tuile « Une étiquette » de
  l'ajout au frigo dit encore « Bientôt » (N8).
- **Cuisiner** : tous les écrans sont là, du menu au rangement ; il manque les scénarios de quinze critères (M14), et le
  bouton « Ajouter » de la fiche recette est encore « Bientôt ».
- **Budget** : mise en place, mois, point, réglages, banque et comptes perso au clic ; il manque le scénario 11 (G12).
  La banque réelle est en cours dans popote-api (#1224).
- **Foyer et réglages** : critères 1 à 7, 10 à 19, 21 à 28, 30 à 41 et 45 à 50 au clic
  (`e2e/parcours.reglages.spec.ts`), 8, 9, 29 et 42 à 44 tenus par l'API ; le 20 (captures) revient à la session de
  design.

## Les revues « œil frais » des mondes (15/12)

Aujourd'hui (H9), Semaine et Frigo (N10), Cuisiner (M14), Budget (G12) et Foyer et réglages (Q10) ont été relus contre
leur spec, critère par critère, par quelqu'un qui ne les a pas codés : dans le code, puis sur l'essai à 390 px (iPhone,
WebKit), 320 px et 1440 px, captures regardées et axe lancé. Aucun constat bloquant, aucun débordement de la page,
aucune violation axe sérieuse. Les 19 constats sont dans la liste des défauts du test total (signés `plan-revues`) ;
les plus gênants :

- à 320 px, la tuile « Semaine » d'Aujourd'hui perd son titre sous l'icône, et l'en-tête de la Semaine coupe « Plus de
  choix » ;
- sur téléphone, les feuilles de Popote n'ont pas le micro à côté du champ, que la colonne du PC a ;
- la fiche d'une recette du catalogue peut dire « 0 min pour toi » quand la liste dit « 4 min », toutes ses étapes
  étant marquées « sans toi » (API) ;
- au branchement de la banque, la liste commence par Airwallex et Allianz Banque, dans l'ordre alphabétique, et pas par
  les banques les plus courantes (spec Budget § 11.1) ;
- partout, une espace normale avant « ? », « ! » et « : » laisse le signe seul en début de ligne.

Le Budget de l'essai était avant son premier mois : les écrans du mois, du point et de « Mon compte » n'y étaient pas
visibles, et ne sont prouvés que par les scénarios au clic.

## Ce qui attend Kamil

1. Le lecteur d'écran (VoiceOver sur l'iPhone, NVDA sur le PC), sur les parcours de chaque monde.
2. Un vrai iPhone : la coupure des mots longs (« Lasag-nes ») et l'écran de 320 px.
3. La session de design : les captures de référence d'Aujourd'hui (critère 15), des réglages (critère 20) et les
   18 écarts au système relevés par F25.
4. Trancher les écarts à la spec relevés par les revues, d'abord le « + » du frigo, en haut à droite (la spec dit en
   bas, là où est la barre de Popote).
5. La boîte mail de l'essai, pour rejouer « Entrer » de bout en bout.
