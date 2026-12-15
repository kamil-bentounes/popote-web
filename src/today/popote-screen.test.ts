import { describe, expect, it } from 'vitest'
import { destinationOf, screenOf } from './popote-screen'

describe('screenOf', () => {
  it.each([
    ['/', '/'],
    ['/semaine', '/semaine'],
    ['/semaine/', '/semaine'],
    ['/Frigo', '/frigo'],
    ['/budget/banque/perso', '/budget/banque/perso'],
    ['/foyer/retirer/3f0c', '/foyer/retirer/$id'],
    ['/reglages/foyer', '/reglages/foyer'],
    ['/courses', '/courses'],
    ['/recettes', '/recettes'],
  ])('%s est l’écran %s', (pathname, screen) => {
    expect(screenOf(pathname)).toBe(screen)
  })

  it.each([
    ['/frigo/plat/42', '/frigo'],
    ['/cuisiner/session/7/plan', '/cuisiner'],
    ['/budget/banque/inconnu', '/budget/banque'],
    ['/reglages/cuisine/retenu', '/reglages/cuisine'],
    ['/reglages/aide', '/'],
    ['/courses/ticket', '/courses'],
    ['/recettes/12', '/recettes'],
    ['/recettes/brouillon/12', '/recettes'],
  ])('%s, inconnu de l’API, se ramène à l’écran qui le contient : %s', (pathname, screen) => {
    expect(screenOf(pathname)).toBe(screen)
  })

  it('n’accepte pas un segment vide pour `$id`', () => {
    expect(screenOf('/foyer/retirer//')).toBe('/foyer')
  })
})

describe('destinationOf', () => {
  const go = (screen: string, params: Record<string, string | number> = {}) => ({ type: 'go' as const, screen, title: 'M’y emmener', params })

  it('ouvre un écran de la liste, ses `$nom` remplis et échappés', () => {
    expect(destinationOf(go('/budget/point'), 'accueil')).toBe('/budget/point')
    expect(destinationOf(go('/courses'), 'accueil')).toBe('/courses')
    expect(destinationOf(go('/recettes'), 'accueil')).toBe('/recettes')
    expect(destinationOf(go('/foyer/retirer/$id', { id: 'm2' }), 'accueil')).toBe('/foyer/retirer/m2')
    expect(destinationOf(go('/foyer/retirer/$id', { id: '../../compte/supprimer' }), 'accueil')).toBe('/foyer/retirer/..%2F..%2Fcompte%2Fsupprimer')
    expect(destinationOf(go('/foyer/retirer/$id', { id: 7 }), 'accueil')).toBe('/foyer/retirer/7')
  })

  it('emmène « Signaler un bug » avec le code de l’écran d’où l’on parle', () => {
    expect(destinationOf(go('/reglages/aide/bug'), 'frigo/plat/dishid')).toBe('/reglages/aide/bug?ecran=frigo%2Fplat%2Fdishid')
    expect(destinationOf(go('/reglages/aide/bug'), 'accueil')).toBe('/reglages/aide/bug?ecran=accueil')
  })

  it('ouvre « Nouvelle session » au jour et aux parts dits à Popote, l’un sans l’autre au besoin', () => {
    expect(destinationOf(go('/cuisiner/nouvelle', { jour: '2026-11-15', parts: 16 }), 'accueil')).toBe('/cuisiner/nouvelle?jour=2026-11-15&parts=16')
    expect(destinationOf(go('/cuisiner/nouvelle', { parts: 8 }), 'accueil')).toBe('/cuisiner/nouvelle?parts=8')
    expect(destinationOf(go('/cuisiner/nouvelle', { jour: '2026-11-15' }), 'accueil')).toBe('/cuisiner/nouvelle?jour=2026-11-15')
  })

  it.each([
    ['un écran hors de la liste', go('/adieu')],
    ['un chemin complet', go('https://ailleurs.example/frigo')],
    ['un paramètre manquant', go('/foyer/retirer/$id')],
    ['un paramètre vide', go('/foyer/retirer/$id', { id: '' })],
    ['un paramètre qui remonte d’un écran', go('/foyer/retirer/$id', { id: '..' })],
    ['un paramètre en trop', go('/frigo', { id: 'm2' })],
    ['le jour d’une session sur un autre écran', go('/frigo', { jour: '2026-11-15' })],
    ['un jour en mots', go('/cuisiner/nouvelle', { jour: 'dimanche' })],
    ['un jour qui n’existe pas', go('/cuisiner/nouvelle', { jour: '2026-02-30' })],
    ['des parts hors des bornes', go('/cuisiner/nouvelle', { parts: 41 })],
    ['des parts en texte', go('/cuisiner/nouvelle', { parts: '16' })],
  ])('n’ouvre rien pour %s', (_case, action) => {
    expect(destinationOf(action, 'accueil')).toBeNull()
  })
})
