# Les budgets de performance

Lighthouse CI (`@lhci/cli`) mesure le **build de prod** sous le **vrai relais** (`wrangler dev`, CSP en `enforce`, `scripts/serveur-lighthouse.mjs`), sur
`/entrer`, en **mobile** (le préréglage par défaut : écran de téléphone, processeur ralenti ×4, réseau « 4G lente » simulé), **trois fois** ; la médiane
fait foi. Le job `lighthouse` de `ci.yml` le joue à chaque demande de fusion et fait partie de `resultat` ; il échoue si Chrome manque (jamais vert par défaut).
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
| JavaScript | ≤ 181 000 octets | 157 209 ; 157 187 ; 157 195 | mesure + 15 % |
| CSS | ≤ 11 600 octets | 7 917 ; 10 051 le 11/12/2026 | mesure + 15 % (arrondi), relevé le 11/12/2026 (voir plus bas) |
| Polices | ≤ 81 000 octets | 70 180 | mesure + 15 % |
| Images | ≤ 0 octet | 0 | `/entrer` n'a aucune image : la première qui arrive relève ce budget, dans sa PR |
| Total | ≤ 300 000 octets | 255 681 ; 255 659 ; 255 667 | mesure + 15 % (arrondi) |
| Requêtes tierces | = 0 | 0 | |

Les poids sont ceux que Lighthouse compte sous `wrangler dev` (sans compression : en ligne, le relais et Cloudflare compressent, les tailles de transfert
seront plus petites). Les budgets du plan (200, 30, 80, 150 et 450 ko) étaient **provisoires** : ils sont resserrés à la mesure plus 15 %.

Le démarrage tient en **un seul morceau** (`vite.config.ts`, groupe `demarrage` ; les entrées et le banc en restent dehors). Sans ce groupe, chaque module que le démarrage partage avec un écran
chargé à la demande devient un petit fichier à part, chaque nouvel écran en ajoute, et chaque requête porte ses en-têtes (CSP comprise) : le
11/12/2026, `main` mesurait 177 078 octets de JavaScript en 13 fichiers, l'écran Budget les poussait au-delà du budget ; regroupé, 174 291 en 10.
Ce qu'une route garde hors de son composant (`head`, `beforeLoad`, `validateSearch`) y entre aussi : le titre d'une page importé du catalogue de
son écran y emportait toutes les phrases du monde Budget (181 214 octets à la mesure locale, sous le relais) ; les titres à part
(`src/textes/budget-titles.ts`), 176 541.

La feuille de styles est **une seule** (Tailwind) : `/entrer` charge aussi les classes des écrans chargés à la demande. Le 11/12/2026, `main`
en était à 9 149 octets compressés (avant en-têtes) et le monde Budget en ajoutait 150 : 10 051 au compte de Lighthouse pour 10 000 permis. Le
budget CSS est relevé à cette mesure plus 15 % (11 600).

## Relever un budget

Jamais en silence : **le plus petit budget qui échoue sans raison valable se relève dans la PR qui l'explique** (un écran qui apporte une image, une
bibliothèque que l'écran justifie), avec la nouvelle mesure ici. Un budget qui échoue au hasard (le TBT, bruité sur un petit runner) se constate
d'abord sur plusieurs relances, puis se discute : ne pas le désactiver.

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
