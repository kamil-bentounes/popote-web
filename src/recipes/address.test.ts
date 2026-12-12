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
    expect(readRecipesAddress({ q: '   ', filters: [] })).toStrictEqual({ q: undefined, filters: undefined })
    expect(readRecipesAddress({})).toStrictEqual({ q: undefined, filters: undefined })
  })

  it('ignore un filtre inconnu et un paramètre qui n’a pas la bonne forme', () => {
    // Les clés restent écrites, vides : le routeur garderait sinon la valeur brute de l'adresse.
    expect(readRecipesAddress({ q: 42, filters: ['liked', 'cheap', { quick: true }] })).toStrictEqual({ q: undefined, filters: ['liked'] })
    expect(readRecipesAddress({ filters: 'quick' })).toStrictEqual({ q: undefined, filters: undefined })
  })

  it('borne la recherche à 100 caractères, comme l’API', () => {
    expect(readRecipesAddress({ q: 'a'.repeat(150) }).q).toHaveLength(100)
  })
})
