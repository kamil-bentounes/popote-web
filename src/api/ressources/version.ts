import { queryOptions } from '@tanstack/react-query'

// La forme que l'API admet pour la version d'un signalement, et celle que le build écrit (`scripts/version-du-front.ts`).
const VERSION = /^[0-9A-Za-z._+-]{1,30}$/

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * La version du front, lue dans le `version.json` du build, que le service worker précache avec les scripts : c'est celle qui tourne,
 * même hors ligne ou derrière une mise à jour en attente. Elle ne change pas sans recharger la page. `null` : illisible (jamais le texte reçu).
 * Le suivi des erreurs la lit aussi, hors de React (`src/error-tracking/report.ts`).
 */
export async function readFrontVersion(signal?: AbortSignal): Promise<string | null> {
  const response = await fetch('/version.json', { signal })
  if (!response.ok) return null
  const body: unknown = await response.json().catch(() => null)
  return isObject(body) && typeof body.version === 'string' && VERSION.test(body.version) ? body.version : null
}

export const frontVersionOptions = queryOptions({
  queryKey: ['version-du-front'],
  queryFn: ({ signal }) => readFrontVersion(signal),
  staleTime: Infinity,
})
