#!/usr/bin/env bash
# La garde de ce qui part en ligne : jouée dans le job `front` et à nouveau dans `deploie-essai` et `deploie-prod`, qui reconstruisent
# `dist/` (un dist contrôlé n'est pas forcément celui qu'on déploie).
#   - une page, et une PWA conforme : un `sw.js` qui attend le clic de « Recharger », rien de l'API en cache ou en précache, un
#     manifeste et des icônes aux couleurs du système (scripts/verifie-pwa.mjs) ;
#   - rien qui sorte de la CSP : ni script ni style en ligne, ni police en data:, ni chargement vers un autre hôte
#     (scripts/verifie-build.mjs) ;
#   - aucune trace de l'ancien front (l'adresse de sa base, son client, sa clé ; le nom « Supabase » seul est permis : la page
#     de confidentialité le donne), ni d'axe-core (outil de test sous MPL-2.0, admise pour les outils non livrés).
# Usage : bash scripts/garde-du-build.sh [dist]   (rend 1 au moindre problème)
set -euo pipefail
dist="${1:-dist}"
ici="$(cd "$(dirname "$0")" && pwd)"

test -f "$dist/index.html" || { echo "$dist/index.html manque" >&2; exit 1; }
test -f "$dist/sw.js" || { echo "$dist/sw.js manque" >&2; exit 1; }
node "$ici/verifie-build.mjs" "$dist"
# PWA_RETOUR_ARRIERE=1 : on redéploie un `sw.js` qui se désinscrit (docs/exploitation-front.md) ; il n'a ni précache ni écouteur de mise à jour.
# `--passerelle` : le service worker prend la main seul pour remplacer celui de l'ancienne appli (src/sw/sw.ts). F23+1 : retirer.
node "$ici/verifie-pwa.mjs" "$dist" --jetons "$ici/../src/styles/jetons.css" --passerelle ${PWA_RETOUR_ARRIERE:+--retour-arriere}
if grep -rqiE 'supabase\.(co|in)|supabase-js|@supabase/|sb_publishable' "$dist"; then
  echo "$dist contient une trace de l'ancien front (supabase.co, supabase-js ou sb_publishable)" >&2
  exit 1
fi
if grep -rqiE 'axe-core' "$dist"; then
  echo "$dist contient axe-core (outil de test, licence MPL-2.0)" >&2
  exit 1
fi
