import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { defineConfig, devices } from '@playwright/test'
import { CSP_SANS_AMELIORATION } from './scripts/csp-locale.ts'

/*
 * Le harnais de bout en bout (docs/bout-en-bout.md) : le build de prod sous le vrai relais (`wrangler dev`, la CSP de
 * `wrangler.jsonc` moins `upgrade-insecure-requests`), contre la vraie API locale et sa base. `scripts/bout-en-bout.sh` démarre la pile
 * Supabase et pose les variables lues ici : lancer `npm run e2e:bout-en-bout`, jamais cette configuration seule.
 */
function requise(nom: string): string {
  const valeur = process.env[nom]
  if (!valeur) throw new Error(`${nom} absente : lancer npm run e2e:bout-en-bout`)
  return valeur
}

const API = `http://127.0.0.1:${requise('BOUT_EN_BOUT_API_PORT')}`
// `localhost`, pas `127.0.0.1` : une adresse IP n'est pas un RP ID de clé d'accès (W3C WebAuthn § 5.1.3).
const FRONT = `http://localhost:${requise('BOUT_EN_BOUT_FRONT_PORT')}`
// L'API locale n'exige pas l'en-tête du relais ; le relais, lui, refuse de relayer sans secret.
const SECRET_DU_RELAIS = randomBytes(32).toString('hex')
// Le faux service de push (N13) : l'API ne l'admet que par ce réglage, qu'elle refuse hors de l'environnement local. Avec
// `PUSH_REEL=1`, le service de Google où s'abonne le Chromium libre (N14) est admis aussi, ici seulement : la liste de l'API n'en sait rien.
const FAUX_SERVICE_PUSH = `127.0.0.1:${requise('BOUT_EN_BOUT_PUSH_PORT')}`
const HOTES_DE_PUSH = process.env.PUSH_REEL === '1' ? `${FAUX_SERVICE_PUSH},jmt17.google.com` : FAUX_SERVICE_PUSH
// Une paire VAPID jetable par lancement, jamais écrite : l'API signe avec, le test lit la publique par `/push-config`.
const { d: VAPID_PRIVEE, x, y } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' })
const VAPID_PUBLIQUE = Buffer.concat([Buffer.of(4), Buffer.from(x!, 'base64url'), Buffer.from(y!, 'base64url')]).toString('base64url')

export default defineConfig({
  testDir: 'e2e/bout-en-bout',
  testMatch: '**/*.spec.ts',
  forbidOnly: !!process.env.CI,
  retries: 0, // un test instable se corrige, il ne se rejoue pas
  // Chaque test a son foyer et son adresse : ils ne se gênent pas, mais chacun écrit dans la même base.
  workers: 2,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-bout-en-bout' }]] : 'list',
  outputDir: 'test-results-bout-en-bout',
  use: {
    baseURL: FRONT,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `node e2e/bout-en-bout/aides/faux-service-push.ts ${requise('BOUT_EN_BOUT_PUSH_PORT')}`,
      url: `http://${FAUX_SERVICE_PUSH}/_recus/pret`,
      reuseExistingServer: false,
    },
    {
      command: `uv run --frozen uvicorn --factory popote_api.main:create_app --host 127.0.0.1 --port ${requise('BOUT_EN_BOUT_API_PORT')}`,
      cwd: requise('POPOTE_API_DIR'),
      url: `${API}/api/healthz`,
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: 'pipe',
      env: {
        POPOTE_ENV: 'local',
        POPOTE_JSON_LOGS: 'false',
        POPOTE_DATABASE_URL: `postgresql://popote_api:essai-local@127.0.0.1:${requise('SUPABASE_DB_PORT')}/postgres`,
        POPOTE_DATABASE_URL_INTERNAL: `postgresql://popote_internal:essai-local@127.0.0.1:${requise('SUPABASE_DB_PORT')}/postgres`,
        POPOTE_SUPABASE_URL: `http://127.0.0.1:${requise('SUPABASE_API_PORT')}`,
        POPOTE_SUPABASE_SECRET_KEY: requise('BOUT_EN_BOUT_SUPABASE_SECRET_KEY'),
        POPOTE_MAIL_PROVIDER: 'mailpit',
        POPOTE_MAILPIT_SMTP_PORT: requise('SUPABASE_LOCAL_SMTP_SMTP_PORT'),
        POPOTE_ORIGINE_DU_FRONT_LOCAL: FRONT,
        POPOTE_PUBLIC_BASE_URL: FRONT,
        POPOTE_WEBAUTHN_ORIGINS: FRONT,
        // Toutes les personnes du harnais viennent de 127.0.0.1 : les limites par IP compteraient chaque test contre les
        // autres. Les limites par adresse et par compte restent celles de l'API.
        POPOTE_CODE_DEMANDES_PAR_IP: '10000',
        POPOTE_CONNEXION_ESSAIS_PAR_IP: '10000',
        POPOTE_CLE_ESSAIS_PAR_IP: '10000',
        POPOTE_CLE_DEFIS_PAR_IP: '10000',
        POPOTE_MAIL_GLOBAL_PAR_FENETRE: '10000',
        POPOTE_VAPID_PRIVATE_KEY: VAPID_PRIVEE!,
        POPOTE_VAPID_PUBLIC_KEY: VAPID_PUBLIQUE,
        POPOTE_VAPID_SUBJECT: 'mailto:bout-en-bout@exemple.fr',
        POPOTE_PUSH_HOTES_DE_TEST: HOTES_DE_PUSH,
        // Aucune clé de modèle, même posée sur la machine : le harnais n'appelle jamais un service payant (vide vaut absente pour l'API).
        POPOTE_GEMINI_API_KEY: '',
        POPOTE_GEMINI_API_KEY_PAYANT: '',
        POPOTE_GROQ_API_KEY: '',
        POPOTE_CLOUDFLARE_ACCOUNT_ID: '',
        POPOTE_CLOUDFLARE_AI_TOKEN: '',
        POPOTE_ANTHROPIC_API_KEY: '',
      },
    },
    {
      // Sans `--local-upstream`, `wrangler dev` réécrit `Origin` sur l'hôte de la route d'essai : la garde d'origine de l'API
      // refuserait toute écriture. La CSP est celle du banc (`scripts/csp-locale.ts`) : sans elle, pas de service worker en `http`.
      command:
        `npx wrangler dev --port ${requise('BOUT_EN_BOUT_FRONT_PORT')} --local-upstream localhost:${requise('BOUT_EN_BOUT_FRONT_PORT')}` +
        ` --var "CSP:${CSP_SANS_AMELIORATION}" --var RELAY_SECRET:${SECRET_DU_RELAIS} --var API_ORIGIN:${API}`,
      url: `${FRONT}/`,
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
  // Chromium seul : l'authentificateur virtuel et la livraison d'un push au service worker passent par CDP.
  projects: [{ name: 'telephone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 } }],
})
