#!/usr/bin/env bash
# Fumée après le déploiement du relais, de l'essai ou de la prod (ENVIRONNEMENT=prod) : le front et l'API répondent, avec les bons en-têtes.
# Échoue (code 1) si, après ESSAIS tentatives espacées de PAUSE secondes, un contrôle reste rouge ; code 2 si ENVIRONNEMENT est inconnu.
# Ne lit aucun secret : seulement des GET publics.
set -u

BASE="${BASE_URL:-https://essai.notre-popote.fr}"
ENVIRONNEMENT="${ENVIRONNEMENT:-essai}"
case "$ENVIRONNEMENT" in
  essai | prod) ;;
  *) echo "ENVIRONNEMENT vaut essai ou prod (lu : '$ENVIRONNEMENT')" >&2; exit 2 ;;
esac
ESSAIS="${ESSAIS:-6}"
PAUSE="${PAUSE:-10}"
DELAI_REQUETE="${DELAI_REQUETE:-10}"
PERMISSIONS_ATTENDUES='camera=(self), microphone=(self), geolocation=(), payment=()'

dossier="$(mktemp -d)"
trap 'rm -rf "$dossier"' EXIT

# Récupère statut, en-têtes et corps de $1 ; en cas d'échec réseau le statut vaut 000.
recupere() {
  curl -sS --max-time "$DELAI_REQUETE" -o "$dossier/corps" -D "$dossier/entetes" -w "%{http_code}" "$1" 2>"$dossier/erreur" || true
}

# Valeur de l'en-tête $1 (insensible à la casse), vide s'il manque.
entete() {
  tr -d '\r' <"$dossier/entetes" | awk -F': ' -v n="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')" \
    'tolower($1) == n { sub(/^[^:]*: */, ""); v = $0 } END { print v }'
}

# Affiche les écarts ; code 0 s'il n'y en a aucun.
verifie_front() {
  local statut ecarts=0 v
  statut="$(recupere "$BASE/")"
  [ "$statut" = 200 ] || { echo "  / : statut $statut au lieu de 200"; return 1; }
  v="$(entete Strict-Transport-Security)"
  case "$v" in
    max-age=*) ;;
    *) echo "  / : Strict-Transport-Security absent"; ecarts=1 ;;
  esac
  # `preload` vaut pour le domaine racine et tous ses sous-domaines : la prod seule le porte, et doit le porter.
  case "$ENVIRONNEMENT:$v" in
    essai:*preload*) echo "  / : preload sur l'essai (il ne vaut que pour la prod)"; ecarts=1 ;;
    prod:*preload*) ;;
    prod:*) echo "  / : Strict-Transport-Security sans preload (la prod le porte)"; ecarts=1 ;;
  esac
  [ "$(entete X-Content-Type-Options)" = nosniff ] || { echo "  / : X-Content-Type-Options != nosniff"; ecarts=1; }
  [ -n "$(entete Referrer-Policy)" ] || { echo "  / : Referrer-Policy absent"; ecarts=1; }
  # Valeur exacte : le micro et l'appareil photo pour l'appli seule, tout le reste fermé.
  v="$(entete Permissions-Policy)"
  [ "$v" = "$PERMISSIONS_ATTENDUES" ] || { echo "  / : Permissions-Policy '$v' au lieu de '$PERMISSIONS_ATTENDUES'"; ecarts=1; }
  [ "$(entete Cross-Origin-Opener-Policy)" = same-origin ] || { echo "  / : Cross-Origin-Opener-Policy != same-origin"; ecarts=1; }
  # La CSP s'applique (`enforce`) : un rapport seul (`Content-Security-Policy-Report-Only`) ne protège de rien.
  local csp
  csp="$(entete Content-Security-Policy)"
  if [ -z "$csp" ]; then echo "  / : Content-Security-Policy absente (un rapport seul ne suffit pas)"; ecarts=1
  else
    # Une politique vidée serait verte sans ces deux lignes.
    case "$csp" in *"script-src 'self'"*) ;; *) echo "  / : la Content-Security-Policy n'a pas script-src 'self'"; ecarts=1 ;; esac
    case "$csp" in *"object-src 'none'"*) ;; *) echo "  / : la Content-Security-Policy n'a pas object-src 'none'"; ecarts=1 ;; esac
  fi
  # La page se revalide à chaque visite : un HTML immuable ne se mettrait plus jamais à jour.
  case "$(entete Cache-Control)" in
    *no-cache*) ;;
    *) echo "  / : Cache-Control '$(entete Cache-Control)' sans no-cache"; ecarts=1 ;;
  esac
  return "$ecarts"
}

# Le service worker et le manifeste se revalident ; un fichier haché est immuable et du bon type.
verifie_fichiers() {
  local statut ecarts=0 police
  statut="$(recupere "$BASE/sw.js")"
  if [ "$statut" != 200 ]; then echo "  /sw.js : statut $statut au lieu de 200"; ecarts=1
  else
    case "$(entete Cache-Control)" in
      *no-cache*) ;;
      *) echo "  /sw.js : Cache-Control '$(entete Cache-Control)' sans no-cache (un service worker immuable ne se met plus à jour)"; ecarts=1 ;;
    esac
  fi
  statut="$(recupere "$BASE/manifest.webmanifest")"
  [ "$statut" = 200 ] || { echo "  /manifest.webmanifest : statut $statut au lieu de 200"; ecarts=1; }
  recupere "$BASE/" >/dev/null # l'accueil porte le préchargement d'une police : le témoin des fichiers hachés
  police="$(grep -o 'href="/assets/[^"]*\.woff2"' "$dossier/corps" | head -n 1 | sed 's/^href="//; s/"$//')"
  if [ -z "$police" ]; then
    echo "  / : aucun préchargement de police (le témoin des fichiers hachés manque)"; ecarts=1
  else
    statut="$(recupere "$BASE$police")"
    if [ "$statut" != 200 ]; then echo "  $police : statut $statut au lieu de 200"; ecarts=1
    else
      case "$(entete Content-Type)" in
        font/woff2*) ;;
        *) echo "  $police : Content-Type '$(entete Content-Type)' au lieu de font/woff2"; ecarts=1 ;;
      esac
      case "$(entete Cache-Control)" in
        *immutable*) ;;
        *) echo "  $police : Cache-Control '$(entete Cache-Control)' sans immutable"; ecarts=1 ;;
      esac
    fi
  fi
  # Un fichier absent de /assets/ (retiré par un déploiement) est un 404 : la page de l'appli à sa place, Safari la lirait comme un module.
  statut="$(recupere "$BASE/assets/inexistant-fumee-00000000.js")"
  [ "$statut" = 404 ] || { echo "  /assets/inexistant-... : statut $statut au lieu de 404"; ecarts=1; }
  return "$ecarts"
}

verifie_api() {
  local statut ecarts=0
  statut="$(recupere "$BASE/api/healthz")"
  [ "$statut" = 200 ] || { echo "  /api/healthz : statut $statut au lieu de 200"; return 1; }
  case "$(entete Content-Type)" in
    application/json*) ;;
    *) echo "  /api/healthz : Content-Type '$(entete Content-Type)' au lieu de application/json"; ecarts=1 ;;
  esac
  [ "$(entete X-Content-Type-Options)" = nosniff ] || { echo "  /api/healthz : X-Content-Type-Options != nosniff"; ecarts=1; }
  [ -n "$(entete Cache-Control)" ] || { echo "  /api/healthz : Cache-Control absent"; ecarts=1; }
  return "$ecarts"
}

for essai in $(seq 1 "$ESSAIS"); do
  echo "Essai $essai/$ESSAIS sur $BASE"
  sortie="$(verifie_front 2>&1)"; rc_front=$?
  sortie_fichiers="$(verifie_fichiers 2>&1)"; rc_fichiers=$?
  sortie_api="$(verifie_api 2>&1)"; rc_api=$?
  if [ "$rc_front" -eq 0 ] && [ "$rc_fichiers" -eq 0 ] && [ "$rc_api" -eq 0 ]; then
    echo "Fumée verte."
    exit 0
  fi
  [ -z "$sortie" ] || echo "$sortie"
  [ -z "$sortie_fichiers" ] || echo "$sortie_fichiers"
  [ -z "$sortie_api" ] || echo "$sortie_api"
  [ "$essai" -lt "$ESSAIS" ] && sleep "$PAUSE"
done
echo "Fumée rouge : $ESSAIS essais sans succès." >&2
exit 1
