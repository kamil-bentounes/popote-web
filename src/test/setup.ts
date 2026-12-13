import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { MotionGlobalConfig } from 'motion/react'
import { afterEach, beforeEach } from 'vitest'
import { PHONE, resizeWindow } from './viewport'

// Vitest n'expose pas `afterEach` globalement : Testing Library ne nettoie donc pas seul le document.
afterEach(() => {
  cleanup()
})

// L'appli se pense au téléphone d'abord ; happy-dom ouvre une fenêtre de 1024 px, au-delà du seuil du PC (900 px, `useWideScreen`).
// Un fichier en `@vitest-environment node` n'a pas de fenêtre à régler.
beforeEach(() => {
  if (typeof window !== 'undefined') resizeWindow(PHONE)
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
