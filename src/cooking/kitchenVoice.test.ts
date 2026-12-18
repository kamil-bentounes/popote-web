import { describe, expect, it } from 'vitest'
import type { RecipeSheet } from '../api/ressources/recipes'
import { addressesPopote, lineFor, linesNamedIn, understood } from './kitchenVoice'

describe('les phrases de la cuisine (§ 11.5), une liste fixe', () => {
  it.each([
    ['Popote, c’est fait.', { kind: 'done' }],
    ["C'est fait", { kind: 'done' }],
    ['fait', { kind: 'done' }],
    ['Popote répète', { kind: 'repeat' }],
    ['tu peux répéter s’il te plaît', { kind: 'repeat' }],
    ['Pause', { kind: 'pause' }],
    ['popote mets en pause', { kind: 'pause' }],
    ['Popote, annule', { kind: 'undo' }],
    ['Popote, combien de lait de coco ?', { kind: 'quantity', food: 'lait de coco' }],
    ['combien d’oignons', { kind: 'quantity', food: 'oignons' }],
    ['il faut combien de BŒUF haché', { kind: 'quantity', food: 'boeuf hache' }],
    ['Popote, un minuteur de 8 minutes', { kind: 'timer', minutes: 8 }],
    ['lance un minuteur de huit minutes', { kind: 'timer', minutes: 8 }],
    ['minuteur une minute', { kind: 'timer', minutes: 1 }],
    ['un minuteur de 1h30', { kind: 'timer', minutes: 90 }],
    ['un minuteur d’une heure et demie', { kind: 'timer', minutes: 90 }],
    ['un minuteur de 2 heures', { kind: 'timer', minutes: 120 }],
    ['un minuteur de 0 minute', { kind: 'timer', minutes: 0 }],
    ['Popote, il reste combien au four ?', { kind: 'time_left', appliance: 'four' }],
    ['combien de temps reste-t-il sur les plaques', { kind: 'time_left', appliance: 'plaques' }],
    ['il reste combien à la friteuse à air', { kind: 'time_left', appliance: 'air_fryer' }],
    ['il reste combien à l’air fryer', { kind: 'time_left', appliance: 'air_fryer' }],
    ['il reste combien ?', { kind: 'time_left', appliance: null }],
    ['combien de temps', { kind: 'time_left', appliance: null }],
  ])('« %s »', (heard, request) => {
    expect(understood(heard)).toEqual(request)
  })

  it.each([
    'Popote, arrête la session',
    'arrête tout',
    'supprime la recette',
    'retire les lasagnes',
    'termine quand même',
    'combien ça coûte',
    'un minuteur',
    'un minuteur de beaucoup',
    'fait chaud',
    '',
    'popote',
  ])('« %s » : rien, aucune phrase n’arrête, ne retire, ni ne parle d’argent', (heard) => {
    expect(understood(heard)).toBeNull()
  })

  it.each(['Popote, c’est fait', 'popote répète', 'POPOTE ! pause', 'Popote'])('« %s » s’adresse à Popote', (heard) => {
    expect(addressesPopote(heard)).toBe(true)
  })

  it.each(['c’est fait', 'Je lui ai dit : Popote, c’est fait', 'Popotes, pause', 'pas Popote', ''])('« %s » ne s’adresse pas à elle', (heard) => {
    expect(addressesPopote(heard)).toBe(false)
  })
})

describe('la ligne d’ingrédient demandée', () => {
  const line = (rank: number, text: string, name: string, food: { name: string; everyday_name: string } | null): RecipeSheet['ingredients'][number] => ({
    rank,
    text,
    name,
    quantity: null,
    unit: null,
    state: food === null ? 'seasoning' : 'recognized',
    food: food === null ? null : { id: `a${rank}`, ...food },
  })
  const lines = [
    line(1, '3 oignons', 'oignons', { name: 'Oignon, cru', everyday_name: 'oignon' }),
    line(2, '40 cl de lait de coco', 'lait de coco', { name: 'Lait de coco ou crème de coco', everyday_name: 'lait de coco' }),
    line(3, 'sel', 'sel', null),
    line(4, '1 bœuf', 'bœuf', { name: 'Bœuf, steak haché 15% MG, cru', everyday_name: 'bœuf haché' }),
    { ...line(5, '100 g de Laguiole AOP', 'Laguiole AOP', null), unit: 'g' },
    // La mesure abrégée que l'API ôte du nom, et que l'unité normalisée (« c. à café ») ne dit pas.
    { ...line(6, '1 cuil. à café Piment doux', 'Piment doux', null), unit: 'c. à café' },
  ]

  it.each([
    ['lait de coco', 2],
    ['oignons', 1],
    ['sel', 3],
    ['boeuf', 4],
    ['boeuf hache', 4],
    ['laguiole', 5],
    ['piment doux', 6],
  ])('« %s »', (food, rank) => {
    expect(lineFor(food, lines)?.rank).toBe(rank)
  })

  it('un ingrédient absent, ou un mot d’un autre ingrédient, ne trouve rien', () => {
    expect(lineFor('lait', [line(1, 'lait de coco', 'lait de coco', { name: 'Lait de coco ou crème de coco', everyday_name: 'lait de coco' })])?.rank).toBe(1)
    expect(lineFor('coco', lines)).toBeUndefined()
    expect(lineFor('farine', lines)).toBeUndefined()
  })
})

describe('linesNamedIn', () => {
  const line = (rank: number, text: string, everyday_name: string | null, unit: string | null = null, name = text) => ({
    rank,
    text,
    name,
    unit,
    food: everyday_name === null ? null : { everyday_name },
  })
  const lines = [
    line(1, '200 g de riz', 'riz'),
    line(2, '40 cl de lait de coco', 'lait de coco'),
    line(3, '1 oignon', 'oignon'),
    line(4, 'sel', null),
    line(5, '2 œufs', 'œuf'),
    // « Fromage de chèvre lactique affiné » dans la table des aliments : l'étape le nomme comme la liste de courses.
    line(6, '100 g de chèvre', 'chèvre'),
  ]
  const ranks = (text: string) => linesNamedIn(text, lines).map(({ rank }) => rank)

  it.each([
    ['Émincer l’oignon.', [3]],
    ['Émince les oignons, puis sale.', [3]],
    ['Rincer le riz, puis le cuire dans le lait de coco.', [1, 2]],
    ['Ajouter le sel et les œufs battus.', [4, 5]],
    ['Émietter le chèvre.', [6]],
    ['Mélanger.', []],
  ])('« %s »', (text, expected) => {
    expect(ranks(text)).toEqual(expected)
  })

  it('un bout de mot ne nomme pas une ligne', () => {
    expect(ranks('Saler et poivrer, puis servir en riant.')).toEqual([])
  })

  it('un produit tiré d’un aliment ne nomme pas l’aliment par son premier mot : l’huile d’olive n’est pas l’olive', () => {
    const vinaigrette = [line(1, '60 g d’olives noires', 'olive noire', 'g'), line(2, '2 c. à café de moutarde', 'moutarde'), line(3, '20 g de cidre brut', 'cidre brut', 'g')]
    const named = (text: string) => linesNamedIn(text, vinaigrette).map(({ rank }) => rank)

    expect(named('Dans un bol, mélangez : la moutarde, le vinaigre de cidre et une cuillère à soupe d’huile d’olive par personne.')).toEqual([2])
    expect(named('Ajoutez les olives, puis un filet d’huile d’olive.')).toEqual([1])
  })

  it('une ligne sans aliment reconnu se nomme par son nom, sans sa quantité ni son unité', () => {
    const cheese = [
      line(1, '800 g de pommes de terre', 'pomme de terre, crue', 'g'),
      line(2, '100 g Laguiole AOP', null, 'g', 'Laguiole AOP'),
      line(3, '2 c. à soupe d’huile de noix', null, 'c. à soupe', 'huile de noix'),
      line(4, '3 gousses d’ail', 'ail, cru'),
    ]
    const named = (text: string) => linesNamedIn(text, cheese).map(({ rank }) => rank)

    expect(named('Coupez le laguiole AOP en fines lamelles.')).toEqual([2])
    expect(named('Arrosez d’huile de noix.')).toEqual([3])
  })

  // Vérification finale (banc, tour 4) : le dos de la carte taisait les lignes à confirmer que l'étape nomme, leur nom gardant la mesure.
  it('une ligne à confirmer se nomme sans la mesure que la recette abrège', () => {
    const broth = [
      line(1, '1 L Bouillon de légumes', 'bouillon de légumes', 'l'),
      line(2, '1 cuil. à café Piment doux', null, 'c. à café', 'Piment doux'),
      line(3, '2 Cuil. à soupe Velouté de tomates aux herbes U', null, 'c. à soupe', 'Velouté de tomates aux herbes'),
    ]

    expect(
      linesNamedIn(
        'Dans une grande casserole, portez le bouillon à ébullition avec la sauce soja, le piment doux et le velouté de tomates aux herbes U.',
        broth,
      ).map(({ rank }) => rank),
    ).toEqual([1, 2, 3])
  })
})
