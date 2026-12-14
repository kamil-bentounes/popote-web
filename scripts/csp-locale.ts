import { readFileSync } from 'node:fs'

/*
 * La CSP de `wrangler.jsonc`, sans `upgrade-insecure-requests`, pour les essais servis en `http` sur la machine (le banc, le harnais de
 * bout en bout). Avec elle, WebKit réécrit en `https://127.0.0.1` les sous-ressources de la page (« TLS handshake » sur chaque fichier,
 * constaté en CI sur le projet `iphone` du banc), et le service worker ne s'installe pas sous `http://localhost` (constaté dans le
 * harnais : son précache échoue). Sur l'essai (en https) la directive n'a pas d'effet. Le reste de la CSP est celle qui part en ligne.
 */
export const CSP_SANS_AMELIORATION = (/"CSP":\s*"([^"]+)"/.exec(readFileSync('wrangler.jsonc', 'utf8'))?.[1] ?? '')
  .split(';')
  .map((directive) => directive.trim())
  .filter((directive) => directive !== '' && directive !== 'upgrade-insecure-requests')
  .join('; ')
if (!CSP_SANS_AMELIORATION.includes("script-src 'self'")) throw new Error('CSP introuvable dans wrangler.jsonc')
