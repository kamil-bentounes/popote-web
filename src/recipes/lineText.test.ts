import { describe, expect, it } from 'vitest'
import { rewrittenLine, rewrittenQuantity } from './lineText'

const COURGETTES = { text: '800 g de courgettes', quantity: 800, unit: 'g' }

describe('rewrittenLine : la ligne écrite suit sa quantité et son unité corrigées', () => {
  it.each([
    ['la quantité', COURGETTES, { quantity: 600, unit: 'g' }, '600 g de courgettes'],
    ['la quantité, en décimale française', COURGETTES, { quantity: 0.75, unit: 'g' }, '0,75 g de courgettes'],
    ['une grande quantité, sans espace de milliers', COURGETTES, { quantity: 1500, unit: 'g' }, '1500 g de courgettes'],
    ['une toute petite quantité, en toutes lettres', COURGETTES, { quantity: 0.0000001, unit: 'g' }, '0,0000001 g de courgettes'],
    ['la quantité et l’unité', COURGETTES, { quantity: 1, unit: 'kg' }, '1 kg de courgettes'],
    ['une unité collée au nombre', { ...COURGETTES, text: '800g de courgettes' }, { quantity: 1, unit: 'kg' }, '1kg de courgettes'],
    ['une quantité écrite à la virgule', { text: '1,5 l de lait', quantity: 1.5, unit: 'l' }, { quantity: 2, unit: 'l' }, '2 l de lait'],
    ['des pièces', { text: '3 œufs', quantity: 3, unit: null }, { quantity: 4, unit: null }, '4 œufs'],
  ])('réécrit %s', (_case, line, after, expected) => {
    expect(rewrittenLine(line, after)).toBe(expected)
  })

  it.each([
    ['la ligne n’écrit pas de quantité', { text: 'du fromage', quantity: null, unit: null }, { quantity: 100, unit: 'g' }],
    ['le nombre écrit n’est pas la quantité lue', { ...COURGETTES, text: '2 x 400 g de courgettes' }, { quantity: 600, unit: 'g' }],
    ['la quantité est vidée', COURGETTES, { quantity: null, unit: 'g' }],
    ['l’unité est vidée', COURGETTES, { quantity: 600, unit: null }],
    ['une unité vient s’ajouter à des pièces', { text: '3 œufs', quantity: 3, unit: null }, { quantity: 150, unit: 'g' }],
    ['l’unité écrite n’est pas celle lue', { text: '2 pots de crème', quantity: 2, unit: 'pot' }, { quantity: 40, unit: 'cl' }],
    ['l’unité n’est que le début d’un mot', { text: '2 gousses d’ail', quantity: 2, unit: 'g' }, { quantity: 3, unit: 'kg' }],
    ['elle dépasserait sa longueur', { ...COURGETTES, text: `8 g ${'x'.repeat(196)}`, quantity: 8 }, { quantity: 80, unit: 'g' }],
  ])('garde la ligne telle quelle quand %s', (_case, line, after) => {
    expect(rewrittenLine(line, after)).toBe(line.text)
  })
})

describe('rewrittenQuantity : la quantité suit la ligne dont seul le nombre a été réécrit', () => {
  it.each([
    ['des pièces', { text: '3 carottes', quantity: 3, unit: null }, '4 carottes', 4],
    ['une quantité suivie de son unité', COURGETTES, '600 g de courgettes', 600],
    ['une quantité écrite à la virgule', { text: '1,5 l de lait', quantity: 1.5, unit: 'l' }, '2,5 l de lait', 2.5],
  ])('lit %s', (_case, line, text, expected) => {
    expect(rewrittenQuantity(line, text)).toBe(expected)
  })

  it.each([
    ['l’ancienne ligne n’écrivait pas sa quantité', { text: 'du fromage', quantity: null, unit: null }, '100 g de fromage'],
    ['le nombre écrit n’était pas la quantité lue', { ...COURGETTES, text: '2 x 400 g de courgettes' }, '3 x 400 g de courgettes'],
    ['la suite de la ligne a changé', { text: '3 carottes', quantity: 3, unit: null }, '400 g de carottes'],
    ['la ligne ne commence plus par un nombre', { text: '3 carottes', quantity: 3, unit: null }, 'des carottes'],
  ])('ne lit rien quand %s', (_case, line, text) => {
    expect(rewrittenQuantity(line, text)).toBeNull()
  })
})
