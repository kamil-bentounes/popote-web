// Le serveur que Lighthouse CI mesure : le VRAI relais (`wrangler dev`) sur le build de prod (`dist/`), CSP en `enforce`, comme `playwright.config.ts`.
// Chromium épargne l'adresse locale d'`upgrade-insecure-requests`, mais le précache du service worker, lui, échoue alors en http : la CSP part donc sans
// cette directive (sur l'essai, en https, elle n'a pas d'effet). `API_ORIGIN` pointe un port fermé : `/entrer` d'un appareil neuf n'appelle pas l'API.
//
// Usage : node scripts/serveur-lighthouse.mjs [port]   (lancé par `lighthouserc.json`, ne rend la main qu'à l'arrêt du serveur)
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const port = process.argv[2] ?? '4173'
if (!existsSync('dist/index.html')) {
  console.error('dist/index.html manque : `npm run build` d\'abord (Lighthouse mesure le build de prod)')
  process.exit(1)
}
const csp = (/"CSP":\s*"([^"]+)"/.exec(readFileSync('wrangler.jsonc', 'utf8'))?.[1] ?? '')
  .split(';')
  .map((directive) => directive.trim())
  .filter((directive) => directive !== '' && directive !== 'upgrade-insecure-requests')
  .join('; ')
if (!csp.includes("script-src 'self'")) {
  console.error('CSP introuvable dans wrangler.jsonc')
  process.exit(1)
}
const enfant = spawn(
  'npx',
  ['wrangler', 'dev', '--port', port, '--var', 'CSP_MODE:enforce', '--var', `CSP:${csp}`, '--var', 'RELAY_SECRET:lighthouse', '--var', 'API_ORIGIN:http://127.0.0.1:9'],
  { stdio: 'inherit' },
)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => enfant.kill(signal))
enfant.on('exit', (code) => process.exit(code ?? 1))
