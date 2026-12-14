#!/usr/bin/env bash
# Le harnais de bout en bout (docs/bout-en-bout.md) : le build de prod, servi par le vrai relais, contre la vraie API de
# `popote-api` et une pile Supabase à elle (projet, ports et boîte Mailpit à part : ni le banc, ni les piles de l'API, ni
# Vite ne s'en ressentent). Ce script démarre la pile et pose les variables ; Playwright lance l'API et le relais.
#   npm run e2e:bout-en-bout [-- <arguments de playwright>]
#   POPOTE_API_DIR             le dépôt popote-api (défaut : ../popote-api), ses dépendances installées (`uv sync`, `npm ci`)
#   BOUT_EN_BOUT_CONSTRUIT=1   `dist/` est déjà le build de prod (la CI) : il n'est pas refait
set -euo pipefail
cd "$(dirname "$0")/.."

POPOTE_API_DIR=$(cd "${POPOTE_API_DIR:-../popote-api}" && pwd)
export POPOTE_API_DIR
# La CLI de Supabase lit SUPABASE_<CLÉ> à la place de la clé de `supabase/config.toml` (comme `ops/pile-vitest.sh` de l'API).
export SUPABASE_PROJECT_ID=popote-bout-en-bout
export SUPABASE_API_PORT=56321 SUPABASE_DB_PORT=56322
export SUPABASE_LOCAL_SMTP_PORT=56324 SUPABASE_LOCAL_SMTP_SMTP_PORT=56325
export BOUT_EN_BOUT_API_PORT=56380 BOUT_EN_BOUT_FRONT_PORT=56373 BOUT_EN_BOUT_PUSH_PORT=56381

supabase() { (cd "$POPOTE_API_DIR" && npx supabase "$@"); }
if ! supabase status >/dev/null 2>&1; then
  # Trois essais, comme la CI de l'API : un conteneur lent à démarrer fait parfois échouer le premier.
  for essai in 1 2 3; do
    supabase start -x studio,imgproxy,logflare,vector,supavisor,realtime,edge-runtime && break
    [ "$essai" = 3 ] && exit 1
    echo "démarrage de la pile : essai $essai échoué, nouvel essai dans 20 s" >&2
    supabase stop --no-backup || true
    sleep 20
  done
fi
# Une base neuve laisse les rôles de l'API sans mot de passe : celui des tests d'intégration de l'API.
# La table des abonnements n'admet que `https://`, alors que l'API admet le faux service de push en `http` par son réglage local
# (`POPOTE_PUSH_HOTES_DE_TEST`) : sur cette base jetable seulement, la contrainte admet en plus ce faux service-là, à son port exact.
docker exec -i "supabase_db_$SUPABASE_PROJECT_ID" psql -X -q -U postgres -v ON_ERROR_STOP=1 -v port="$BOUT_EN_BOUT_PUSH_PORT" <<'SQL'
alter role popote_api password 'essai-local';
alter role popote_internal password 'essai-local';
alter table public.push_subscription drop constraint push_subscription_endpoint_check;
alter table public.push_subscription add constraint push_subscription_endpoint_check check (
  length(endpoint) between 20 and 2048
  and (endpoint ~ '^https://[^/@[:space:]]+/' or starts_with(endpoint, 'http://127.0.0.1:' || :'port' || '/'))
);
SQL
# La clé secrète de la pile locale : une clé de démonstration, pas un secret.
BOUT_EN_BOUT_SUPABASE_SECRET_KEY=$(supabase status -o env 2>/dev/null | sed -n 's/^SECRET_KEY="\(.*\)"$/\1/p')
[ -n "$BOUT_EN_BOUT_SUPABASE_SECRET_KEY" ] || { echo "clé secrète de la pile introuvable" >&2; exit 1; }
export BOUT_EN_BOUT_SUPABASE_SECRET_KEY

if [ -z "${BOUT_EN_BOUT_CONSTRUIT:-}" ]; then npm run build; fi
exec npx playwright test -c playwright.bout-en-bout.config.ts "$@"
