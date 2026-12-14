import { defineConfig, devices } from '@playwright/test'
import { essaiSettings } from './e2e/ia/essai.ts'
import type { Samples } from './e2e/ia/dictee-et-photos.ts'
import type { Target } from './e2e/ia/scenarios.ts'

const { url, email, samples } = essaiSettings(process.env)

/*
 * La passe de Popote sur l'essai (plan IA, évaluations, § 5.1) : les scénarios de `e2e/ia/popote.spec.ts` contre les vrais maillons,
 * lancés à la main par le propriétaire (docs/exploitation-front.md). Navigateur visible : il tape le code de connexion reçu par mail.
 * Les traces et captures, à regarder, restent hors du dépôt.
 */
export default defineConfig<{ target: Target; email: string; samples: Samples | null }>({
  testDir: 'e2e/ia',
  testMatch: 'popote.spec.ts',
  outputDir: 'evals/ia/e2e/traces',
  workers: 1,
  retries: 0,
  timeout: 10 * 60_000,
  reporter: 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: url,
    target: 'essai',
    email,
    samples,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    headless: false,
    trace: 'on',
  },
})
