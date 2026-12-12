import { describe, expect, it } from 'vitest'
import { readRecipesAddress } from './address'

describe('readRecipesAddress', () => {
  it('garde la recherche sans ses espaces autour, et les filtres dans l’ordre de l’écran, sans doublon', () => {
    expect(readRecipesAddress({ q: '  curry coco ', filters: ['mine', 'quick', 'mine'] })).toEqual({
      q: 'curry coco',
      filters: ['quick', 'mine'],
    })
  })

  it('n’écrit ni une recherche vide ni une liste de filtres vide : la liste entière reste `/recettes`', () => {
    expect(readRecipesAddress({ q: '   ', filters: [] })).toEqual({})
    expect(readRecipesAddress({})).toEqual({})
  })

  it('ignore un filtre inconnu et un paramètre qui n’a pas la bonne forme', () => {
    expect(readRecipesAddress({ q: 42, filters: ['liked', 'cheap', { quick: true }] })).toEqual({ filters: ['liked'] })
    expect(readRecipesAddress({ filters: 'quick' })).toEqual({})
  })

  it('borne la recherche à 100 caractères, comme l’API', () => {
    expect(readRecipesAddress({ q: 'a'.repeat(150) }).q).toHaveLength(100)
  })
})
