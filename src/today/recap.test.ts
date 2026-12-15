import { describe, expect, it } from 'vitest'
import { readRecap } from './recap'

// La charge d'un récapitulatif (`MealRecap`) : l'OpenAPI la type, l'écran la relit quand même champ par champ.

const LINE = {
  id: '00000000-0000-4000-8000-0000000000c1',
  mark: 'estime',
  label: 'Chips',
  quantity: { value: 30, unit: 'g' },
  kcal: 160,
  protein_g: 2,
  source: 'modele',
  food_id: null,
  question: null,
  already_noted: false,
  packaged: true,
}
const CONTENT = {
  target: { day: '2026-11-13', meal: 'dinner', portion_id: null },
  lines: [LINE, { ...LINE, id: '00000000-0000-4000-8000-0000000000c2', mark: 'a_preciser', label: 'Fromage blanc', quantity: null, kcal: null, protein_g: null, question: { text: 'Combien de calories, à peu près ?', answers: [] } }],
  total: { kcal: 160, protein_g: 2, estimated: true },
  missing: 1,
  can_validate: false,
  question: null,
}

describe('readRecap', () => {
  it('rend ce que l’écran montre du récapitulatif', () => {
    expect(readRecap(CONTENT)).toEqual({
      meal: 'dinner',
      lines: [
        { id: LINE.id, mark: 'estime', label: 'Chips', quantity: { value: 30, unit: 'g' }, kcal: 160, protein_g: 2, question: null, already_noted: false, packaged: true },
        {
          id: CONTENT.lines[1]!.id,
          mark: 'a_preciser',
          label: 'Fromage blanc',
          quantity: null,
          kcal: null,
          protein_g: null,
          question: { text: 'Combien de calories, à peu près ?', answers: [] },
          already_noted: false,
          packaged: true,
        },
      ],
      total: { kcal: 160, protein_g: 2 },
      missing: 1,
      question: null,
    })
  })

  it('rend le repas à préciser quand rien ne le dit', () => {
    const answers = [
      { label: 'Déjeuner', meal: 'lunch', quantity: null },
      { label: 'Dîner', meal: 'dinner', quantity: null },
    ]
    expect(readRecap({ ...CONTENT, target: null, question: { text: 'C’était à quel repas ?', answers } })).toMatchObject({
      meal: null,
      question: { text: 'C’était à quel repas ?', answers },
    })
  })

  it('rend la quantité que pose chaque réponse', () => {
    const answers = [
      { label: 'Une poignée, 30 g', meal: null, quantity: { value: 30, unit: 'g' } },
      { label: 'Autre', meal: null, quantity: null },
    ]
    expect(readRecap({ ...CONTENT, lines: [{ ...LINE, question: { text: 'Combien ?', answers } }] })?.lines[0]?.question).toEqual({ text: 'Combien ?', answers })
  })

  it('dit d’une ligne si son produit a une étiquette ; un bloc composé avant ce champ en a une, comme le défaut de l’API', () => {
    expect(readRecap({ ...CONTENT, lines: [{ ...LINE, label: 'Pomme', packaged: false }] })?.lines[0]?.packaged).toBe(false)
    const { packaged: _packaged, ...older } = LINE
    expect(readRecap({ ...CONTENT, lines: [older] })?.lines[0]?.packaged).toBe(true)
  })

  // Montrer une partie du récapitulatif, ce serait valider des lignes que la personne n'a pas vues : tout ou rien.
  it.each([
    ['pas un objet', 'récap'],
    ['sans ligne', { ...CONTENT, lines: [] }],
    ['une marque inconnue', { ...CONTENT, lines: [{ ...LINE, mark: 'devine' }] }],
    ['un libellé vide', { ...CONTENT, lines: [{ ...LINE, label: '' }] }],
    ['des calories en texte', { ...CONTENT, lines: [{ ...LINE, kcal: '160' }] }],
    ['une quantité nulle', { ...CONTENT, lines: [{ ...LINE, quantity: { value: 0, unit: 'g' } }] }],
    ['une étiquette en texte', { ...CONTENT, lines: [{ ...LINE, packaged: 'non' }] }],
    ['une unité inconnue', { ...CONTENT, lines: [{ ...LINE, quantity: { value: 30, unit: 'kg' } }] }],
    ['une réponse sans libellé', { ...CONTENT, lines: [{ ...LINE, question: { text: 'Combien ?', answers: ['30 g'] } }] }],
    ['une réponse au repas inconnu', { ...CONTENT, question: { text: 'Quel repas ?', answers: [{ label: 'Brunch', meal: 'brunch', quantity: null }] } }],
    ['une réponse à la quantité nulle', { ...CONTENT, lines: [{ ...LINE, question: { text: 'Combien ?', answers: [{ label: 'Rien', meal: null, quantity: { value: 0, unit: 'g' } }] } }] }],
    ['un repas inconnu', { ...CONTENT, target: { day: '2026-11-13', meal: 'brunch', portion_id: null } }],
    ['sans total', { ...CONTENT, total: undefined }],
  ])('ne rend rien pour une charge mal formée : %s', (_case, content) => {
    expect(readRecap(content)).toBeNull()
  })
})
