import { describe, expect, it } from 'vitest'
import { showsTalkBar } from './talk-bar-paths'

describe('les routes de la barre « Parle-moi » (plan, H1)', () => {
  it.each(['/', '/foyer', '/compte', '/compte/partir', '/budget', '/budget/operations', '/reglages/notifications', '/semaine'])('la montre sur « %s »', (path) => {
    expect(showsTalkBar(path)).toBe(true)
  })

  it.each([
    '/entrer',
    '/entrer/code',
    '/entrer/cle',
    '/invitation',
    '/bienvenue',
    '/sans-foyer',
    '/adieu',
    '/compte/supprimer',
    '/foyer/retirer/00000000-0000-4000-8000-0000000000b2',
  ])('ne la montre pas sur « %s »', (path) => {
    expect(showsTalkBar(path)).toBe(false)
  })

  it('lit le chemin comme le routeur : sans la casse, avec ou sans barre finale', () => {
    expect(showsTalkBar('/Compte/Supprimer')).toBe(false)
    expect(showsTalkBar('/compte/supprimer/')).toBe(false)
    expect(showsTalkBar('/foyer/retirer/abc/')).toBe(false)
  })

  it('ne prend un paramètre que pour un seul segment, jamais vide', () => {
    expect(showsTalkBar('/foyer/retirer')).toBe(true)
    expect(showsTalkBar('/foyer/retirer/abc/plus')).toBe(true)
    expect(showsTalkBar('/compte/supprimer/plus')).toBe(true)
  })
})
