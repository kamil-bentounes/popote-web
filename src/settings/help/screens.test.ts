import { QueryClient } from '@tanstack/react-query'
import { createMemoryHistory } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'
import { creeRouteur } from '../../router'
import { screenCode } from './screen-code'
import { isScreen, SCREEN_CODES, screenName } from './screens'

const routes = Object.values(creeRouteur({ queryClient: new QueryClient(), history: createMemoryHistory() }).routesById)
// Celles qu'une personne connectée ouvre : c'est d'elles qu'un signalement peut partir.
const connected = routes.filter((route) => route.id.startsWith('/_connecte/'))

describe('les écrans d’où part un signalement (spec « Foyer et réglages », § 10.1)', () => {
  it('le code d’un écran est son adresse sans ses paramètres, à la forme que l’API admet', () => {
    expect(screenCode('/')).toBe('accueil')
    expect(screenCode('/recettes/$id')).toBe('recettes/id')
    expect(screenCode('/reglages/')).toBe('reglages')
    expect(screenCode('/reglages/aide/signaler')).toBe('reglages/aide/signaler')
    expect(screenCode('/reglages/objectifs/$memberId')).toBe('reglages/objectifs/memberid')
    for (const route of connected) expect(screenCode(route.fullPath)).toMatch(/^[a-z0-9_/-]{1,60}$/)
  })

  it('chaque écran connecté a un nom, celui de son titre sans « · Popote »', async () => {
    expect(connected.length).toBeGreaterThan(30)
    const codes = connected.map((route) => screenCode(route.fullPath))
    expect(codes.filter((code) => !isScreen(code))).toEqual([])
    // Les `head` de l'appli sont des fonctions sans argument qui rendent le titre de la page (`routes.test.tsx`).
    const titles = await Promise.all(connected.map(async (route) => (await (route.options.head as () => Promise<{ meta: { title: string }[] }>)()).meta[0]?.title))
    const names = codes.map((code) => (isScreen(code) ? `${screenName(code)} · Popote` : undefined))
    expect(codes.map((code, index) => [code, names[index]])).toEqual(codes.map((code, index) => [code, titles[index]]))
  })

  it('chaque code nommé est celui d’un écran qui existe', () => {
    expect(new Set(connected.map((route) => screenCode(route.fullPath)))).toEqual(new Set(SCREEN_CODES))
  })

  it('une adresse inconnue n’est pas un écran', () => {
    expect(isScreen('entrer')).toBe(false)
    expect(isScreen('recettes/abc')).toBe(false)
    expect(isScreen('toString')).toBe(false)
  })
})
