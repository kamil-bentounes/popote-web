# Les budgets de performance

Lighthouse CI (`@lhci/cli`) mesure le **build de prod** sous le **vrai relais** (`wrangler dev`, CSP en `enforce`, `scripts/serveur-lighthouse.mjs`), sur
`/entrer`, en **mobile** (le préréglage par défaut : écran de téléphone, processeur ralenti ×4, réseau « 4G lente » simulé), **trois fois** ; la médiane
fait foi. Le job `front` de `ci.yml` le joue sur la CI complète (PR prête, `main` ; `docs/ci.md`), donc avant `resultat` ; il échoue si Chrome manque (jamais vert par défaut).
Les rapports sont l'artefact `lighthouse` (7 jours).

## Les budgets (`lighthouserc.json`, tous en `error`)

| Contrôle | Seuil | Mesuré le 02/12/2026 (3 mesures) | Marge |
|---|---|---|---|
| Performance (score) | ≥ 0,9 | 0,99 ; 1 ; 1 | |
| Accessibilité | = 1 | 1 ; 1 ; 1 | |
| Bonnes pratiques | ≥ 0,95 | 1 ; 1 ; 1 | |
| Plus grand affichage (LCP) | ≤ 2 500 ms | 818 ; 798 ; 808 ms | |
| Décalage de mise en page (CLS) | ≤ 0,1 | 0 ; 0 ; 0 | |
| Temps de blocage (TBT) | ≤ 200 ms | 104 ; 35 ; 33 ms | le premier essai est le plus lent (le cache est froid) |
| JavaScript | ≤ 216 400 octets | 210 073 ; 210 066 ; 210 066 (le 15/12/2026) | mesure + 3 % ; relevé au parcours « Entrer » (E5), puis le 15/12, voir plus bas |
| CSS | ≤ 19 400 octets | 16 903 ; 16 903 ; 16 903 (le 14/12/2026, courses, M6) | mesure + 15 % (arrondi) ; relevé au parcours « Entrer » (E5), au monde Budget, au frigo (N6), aux réglages (Q1), puis aux courses (M6), voir plus bas |
| Polices | ≤ 81 000 octets | 70 180 | mesure + 15 % |
| Images | ≤ 0 octet | 0 | `/entrer` n'a aucune image : la première qui arrive relève ce budget, dans sa PR |
| Total | ≤ 328 500 octets | 318 914 ; 318 907 ; 318 907 (le 15/12/2026) | mesure + 3 % ; relevé à l'ajout d'une recette (M5a), puis le 15/12, voir plus bas |
| Requêtes tierces | = 0 | 0 | |

Les poids sont ceux que Lighthouse compte sous `wrangler dev` (sans compression : en ligne, le relais et Cloudflare compressent, les tailles de transfert
seront plus petites). Les budgets du plan (200, 30, 80, 150 et 450 ko) étaient **provisoires** : ils sont resserrés à la mesure plus 15 %.

Le démarrage tient en **un seul morceau** (`vite.config.ts`, groupe `demarrage` ; les entrées et le banc en restent dehors). Sans ce groupe, chaque module que le démarrage partage avec un écran
chargé à la demande devient un petit fichier à part, chaque nouvel écran en ajoute, et chaque requête porte ses en-têtes (CSP comprise) : le
11/12/2026, `main` mesurait 177 078 octets de JavaScript en 13 fichiers, l'écran Budget les poussait au-delà du budget ; regroupé, 174 291 en 10.
Ce qu'une route garde hors de son composant (`head`, `beforeLoad`, `validateSearch`) y entre aussi : le titre d'une page importé du catalogue de
son écran y emportait toutes les phrases du monde Budget (181 214 octets à la mesure locale, sous le relais) ; les titres à part
(`src/textes/navigation.ts`), 176 541.

La feuille de styles est **une seule** (Tailwind) : `/entrer` charge aussi les classes des écrans chargés à la demande. Le 11/12/2026, `main`
en était à 9 149 octets compressés (avant en-têtes) et le monde Budget en ajoutait 150 : 10 051 au compte de Lighthouse pour 10 000 permis. Le
budget CSS est relevé à cette mesure plus 15 % (11 600).
Le 12/12/2026, ce que `main` a reçu depuis (« Notre foyer », le suivi de l'invitation) et les composants de réglage (Q0, l'interrupteur et le
curseur) la portent à 11 653 octets : le budget est relevé à cette mesure plus 15 % (13 400).

## Relever un budget

Jamais en silence : **le plus petit budget qui échoue sans raison valable se relève dans la PR qui l'explique** (un écran qui apporte une image, une
bibliothèque que l'écran justifie), avec la nouvelle mesure ici. Un budget qui échoue au hasard (le TBT, bruité sur un petit runner) se constate
d'abord sur plusieurs relances, puis se discute : ne pas le désactiver.

**JavaScript, relevé le 11/12/2026 (E5, « Rejoindre » et la bienvenue)** : 181 000 → 210 000 octets. La fondation mesurait 157 200 ; les écrans
d'« Entrer » ont porté `/entrer` à 177 555 (la marge presque mangée), puis la bienvenue à 183 357 (182 736 une fois les titres déplacés). Ce dernier pas
est la lecture suspendue (`useSuspenseQuery`, l'observateur de requêtes de TanStack Query) : `moi.ts`, que la garde des routes lit, est dans le paquet
d'entrée, et son `useMoi` sert pour la première fois. Toute page connectée lira ainsi (chargeur puis `useSuspenseQuery`) : la bibliothèque est celle
de l'appli, pas un détour à défaire. Ce qui était évitable l'a été : les titres des pages sont dans `navigation.ts` (un test du source le garde), pour
qu'aucun objet de textes n'entre dans le paquet d'entrée avec un titre.

**CSS, relevé le 11/12/2026 (E5, une fois `main` fusionnée)** : 10 000 → 11 500 octets. La feuille est une seule pour toutes les pages : les
utilitaires des écrans Budget, des notifications et d'« Entrer » s'y ajoutent, et `/entrer` la lisait à 10 033 octets (7 917 à la fondation).
Rien n'y est à retirer : chaque classe sert un écran livré.

**CSS, relevé le 12/12/2026 (Q0, les composants de réglage)** : 11 600 → 13 400 octets. L'interrupteur et le curseur (leurs états, la poignée, la piste
rayée) s'ajoutent aux écrans du foyer arrivés sur `main` : 11 653 octets, 53 de trop. Chaque règle sert un composant du système : rien n'y est à retirer.

**CSS, relevé le 12/12/2026 (N6, le frigo en lecture)** : 13 400 → 14 600 octets. La semaine (N1) porte la feuille de 10 226 à 10 602 octets
compressés, le frigo à 11 826 : `/entrer` la lit alors à 12 656. Le frigo ajoute 92 règles, presque toutes celles de sa porte dessinée (§ 7 de la
maquette : dégradés, perspective de l'ouverture, tiroirs et étiquettes aux ombres propres). Ses ombres arbitraires (4 px, 2 px, le reflet de 5 px)
ne sont pas celles des jetons (`--shadow-dur-petit` fait 5 px) : les y ramener changerait le dessin pour une centaine d'octets. Rien n'est à retirer.

**CSS, relevé le 12/12/2026 (Q1, la page des réglages)** : 14 600 → 16 900 octets. Les cartes des sujets (six couleurs, l'état enfoncé, le signe dans
son carré, la variante en colonne des grands écrans) et les liens sous elles s'ajoutent aux écrans arrivés sur `main` (le Budget sur deux colonnes,
la bulle du frigo) : `/entrer` lit la feuille à 14 699 octets, 99 de trop. Chaque règle sert un écran livré : rien n'y est à retirer.

**CSS, relevé le 14/12/2026 (M6, « Pas trouvé » et « J'ai fini » sur la liste des courses)** : 16 900 → 19 400 octets. Le frigo en photo (N8b)
porte `/entrer` à 16 893 octets ; la feuille « Pas trouvé » (`mb-5`) et le mot qui paraît sous une ligne glissée à gauche (`right-0`) y ajoutent
deux règles : 16 903, 3 de trop. Une troisième, `.ring`, ne servait à rien : Tailwind la tirait du nom d'une aide du banc (`e2e/`), que
`index.css` ne lit plus.

**Total, relevé le 14/12/2026 (M5a, « Ajouter une recette »)** : 310 000 → 319 400 octets. Les écrans arrivés sur `main` depuis le 13/12 (le
frigo, la cuisine, le Budget) portent `/entrer` à 309 679 octets ; l'ajout d'une recette y ajoute ses deux routes (leur définition, le chargeur du
récapitulatif, leurs titres et leurs pages d'aide) : 310 038, 38 de trop. Ce qui était évitable l'a été : les écritures du brouillon et leur client
à 95 s sont dans un module que seul l'écran d'ajout tire (`recipe-readings.ts`), et le schéma provisoire est retiré : le contrat épinglé porte ces routes.

**JavaScript et total, relevés le 15/12/2026 (`main` après #709, #681 et #723)** : 210 000 → 216 400 et 319 400 → 328 500 octets. Aucun écran
neuf : ce sont les correctifs du démarrage qui portent `/entrer` à 210 066 octets de JavaScript, 66 de trop. Du 14 au 15/12, le morceau
`demarrage` compressé est passé de 184 528 à 184 838 octets : les règles de Sentry (#709, un 503 tu, un 502 ou un 504 dit une fois par route : +154)
et « Ce compte a été supprimé. » (#723 : +113). Les deux servent au démarrage. Le total suit, à 493 octets de son seuil. Les deux budgets
sont relevés à la mesure plus 3 %, comme le total au 14/12 : une marge de 15 % laisserait passer 30 ko sans que personne ne le voie.
Ce qui reste à gagner est un chantier à part, pas une retouche de seuil. Ce sont les ressources de l'API que les chargeurs des routes tirent dans le
démarrage (`src/api/ressources/*`, la file de la cuisine comprise), et les en-têtes du relais qui accompagnent chacun des dix petits morceaux
de `/entrer` (de 75 à 625 octets chacun, plus de 700 octets d’en-têtes par requête).

## Le lancer en local

```bash
npm run build                      # Lighthouse mesure `dist/`
CHROME_PATH=/chemin/vers/chrome npx lhci autorun   # ou `npm run lighthouse`
```
`CHROME_PATH` n'est utile que si Chrome n'est pas à sa place habituelle (Chromium de Playwright : `~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome`).
Les rapports tombent dans `lhci-resultats/` (ignoré par git).

## Éprouvé à la main (le 02/12/2026)

Un `dist/` où l'on a ajouté une image aléatoire de 2 Mo et un script qui occupe le processeur 900 ms fait échouer `lhci` (code 1) sur : le score de
performance (0,7), `image:size`, `total:size` et `total-blocking-time` (3 600 ms). Les budgets mordent. (Un script tiers réel est de toute façon refusé
par la CSP : `script-src 'self'` ; le budget `third-party:count = 0` garde le reste.)
