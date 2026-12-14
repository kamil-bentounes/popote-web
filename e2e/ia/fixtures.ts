import { expect, test as guarded } from '../garde.ts'
import { routeFakeReadings, type Samples } from './dictee-et-photos.ts'
import { FAKE_SCRIPT, routeFakeApi, type FakeScript } from './routeur-factice.ts'
import { recordTurns, Server, type Target } from './scenarios.ts'

/**
 * Les scénarios de Popote (I14b, § 5.1) : contre le routeur factice par défaut, contre l'essai avec `playwright.ia.config.ts`. La garde
 * de nos e2e s'y applique (CSP, console, exceptions), et un scénario qui ne relit pas la base échoue : l'écran seul ne prouve rien.
 * Le service worker ferait passer les appels de l'API hors de `context.route` : ces scénarios ne le jouent pas (`pwa.spec.ts` le fait).
 */
export const test = guarded.extend<{ target: Target; email: string; samples: Samples | null; fakeApi: FakeScript; server: Server }>({
  target: ['factice', { option: true }],
  email: ['sam@exemple.fr', { option: true }],
  samples: [null, { option: true }],
  fakeApi: [FAKE_SCRIPT, { option: true }],
  serviceWorkers: 'block',
  server: [
    async ({ page, context, target, fakeApi }, provide) => {
      if (target === 'factice') {
        await routeFakeApi(context, fakeApi)
        await routeFakeReadings(context)
      }
      await recordTurns(context)
      const server = new Server(page)
      await provide(server)
      expect(server.reads, 'le scénario relit la base, pas seulement l’écran').toBeGreaterThan(0)
    },
    { auto: true },
  ],
})

export { expect }
