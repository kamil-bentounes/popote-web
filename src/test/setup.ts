import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import type { Window as HappyDomWindow } from 'happy-dom'
import { MotionGlobalConfig } from 'motion/react'
import { afterEach, vi } from 'vitest'
import type { components } from '../api/schema'
import { PHONE, setViewport } from './viewport'

// happy-dom ouvre une fenêtre de 1024 px, déjà celle du PC (`min-width: 900px`) : les tests jouent le téléphone, cible première des
// specs, et un test du PC élargit la fenêtre le temps d'un test. Les fichiers en environnement `node` n'ont pas de fenêtre.
const hasWindow = typeof window !== 'undefined'
if (hasWindow) setViewport(PHONE)

// La barre de la coque lit la limite de Popote sous chaque écran (`usePopoteResting`) : chaque serveur de test la sert « disponible »
// après ses propres réponses, qui l'emportent. Un test de Popote au repos sert la sienne.
vi.mock('msw/node', async (importOriginal) => {
  const msw = await importOriginal<typeof import('msw/node')>()
  const { http, HttpResponse } = await import('msw')
  const available: components['schemas']['AssistantLimit'] = {
    available: true,
    mode: 'normal',
    cause: null,
    back_at: null,
    remaining_day_pct: null,
    remaining_month_pct: null,
    day_back_at: null,
    month_back_at: null,
    warn_below_pct: null,
  }
  const popoteAvailable = http.get('*/api/v1/assistant/limite', () => HttpResponse.json(available))
  return { ...msw, setupServer: (...handlers: Parameters<typeof msw.setupServer>) => msw.setupServer(...handlers, popoteAvailable) }
})

// Vitest n'expose pas `afterEach` globalement : Testing Library ne nettoie donc pas seul le document.
afterEach(() => {
  cleanup()
  if (hasWindow) setViewport(PHONE)
})

// L'appli se lit d'abord sur un téléphone : la fenêtre de happy-dom (1024 px) aurait la mise en page du PC (`useWideScreen`).
// Un test du PC pose sa largeur (`test/viewport.ts`). Un test en environnement `node` n'a pas de fenêtre.
if (typeof window !== 'undefined') (window as unknown as HappyDomWindow).happyDOM.setViewport({ width: 390, height: 844 })

// Motion saute à l'état final : happy-dom n'a pas de vraie animation (`Animation.cancel` y rejette), et un test ne doit
// jamais dépendre d'une durée. Le mouvement lui-même (retard, ordre) se prouve dans Chromium sur le banc.
MotionGlobalConfig.skipAnimations = true

// Le client demande `cache: 'no-store'`, que happy-dom ignore : il garde les réponses, et une `304` à une relecture
// conditionnelle y lève « Cached response not found » au lieu de parvenir au code, comme dans un navigateur.
// Seul l'en-tête `Cache-Control: no-cache` de la requête le fait passer outre son cache.
const fetchOfHappyDom = globalThis.fetch
globalThis.fetch = (input, init) => {
  const request = new Request(input, init)
  request.headers.set('Cache-Control', 'no-cache')
  return fetchOfHappyDom(request)
}
