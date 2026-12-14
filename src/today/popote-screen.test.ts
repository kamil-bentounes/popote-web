import { describe, expect, it } from 'vitest'
import { screenOf } from './popote-screen'

describe('screenOf', () => {
  it.each([
    ['/', '/'],
    ['/semaine', '/semaine'],
    ['/semaine/', '/semaine'],
    ['/Frigo', '/frigo'],
    ['/budget/banque/perso', '/budget/banque/perso'],
    ['/foyer/retirer/3f0c', '/foyer/retirer/$id'],
    ['/reglages/foyer', '/reglages/foyer'],
  ])('%s est l’écran %s', (pathname, screen) => {
    expect(screenOf(pathname)).toBe(screen)
  })

  it.each([
    ['/frigo/plat/42', '/frigo'],
    ['/cuisiner/session/7/plan', '/cuisiner'],
    ['/budget/banque/inconnu', '/budget/banque'],
    ['/reglages/cuisine/retenu', '/reglages/cuisine'],
    ['/reglages/aide', '/'],
    ['/recettes/12', '/'],
  ])('%s, inconnu de l’API, se ramène à l’écran qui le contient : %s', (pathname, screen) => {
    expect(screenOf(pathname)).toBe(screen)
  })

  it('n’accepte pas un segment vide pour `$id`', () => {
    expect(screenOf('/foyer/retirer//')).toBe('/foyer')
  })
})
