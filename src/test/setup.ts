import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { MotionGlobalConfig } from 'motion/react'
import { afterEach } from 'vitest'
import { PHONE, setViewport } from './viewport'

// happy-dom ouvre une fenêtre de 1024 px, déjà celle du PC (`min-width: 900px`) : les tests jouent le téléphone, cible première des
// specs, et un test du PC élargit la fenêtre le temps d'un test. Les fichiers en environnement `node` n'ont pas de fenêtre.
const hasWindow = typeof window !== 'undefined'
if (hasWindow) setViewport(PHONE)

// Vitest n'expose pas `afterEach` globalement : Testing Library ne nettoie donc pas seul le document.
afterEach(() => {
  cleanup()
  if (hasWindow) setViewport(PHONE)
})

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
