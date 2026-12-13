import { describe, expect, it } from 'vitest'
import { roundHalfUp, suggestGoals } from './suggestion'

// Les bornes de la spec (R2) ; l'écran passe celles que rend l'API.
const BOUNDS = { energy_kcal: { min: 1200, max: 4000, step: 50 }, protein_g: { min: 40, max: 250, step: 5 } }

describe('« Aide-moi à choisir » : le calcul (spec § 5.1)', () => {
  it('82 kg, « Un peu », « Perdre un peu » : 2 542 moins 15 %, soit 2 200 kcal ; 148 g, soit 150 g ; aucune borne', () => {
    expect(suggestGoals({ aim: 'lose', activity: 'some', weight: 82 }, BOUNDS)).toEqual({ energy: 2200, protein: 150, limits: [] })
  })

  it('40 kg, « Peu », « Tenir mon poids » : 1 120, arrondi à 1 100, relevé à 1 200 kcal, avec le minimum dit', () => {
    expect(suggestGoals({ aim: 'keep', activity: 'low', weight: 40 }, BOUNDS)).toEqual({ energy: 1200, protein: 65, limits: ['minimum'] })
  })

  it('40 kg, « Peu », « Perdre un peu » : le plancher de 1 500 kcal ne dépasse pas « Tenir », soit 1 200 kcal, minimum dit', () => {
    expect(suggestGoals({ aim: 'lose', activity: 'low', weight: 40 }, BOUNDS)).toMatchObject({ energy: 1200, limits: ['minimum'] })
  })

  it('« Perdre un peu » relevé à 1 500 kcal dit le minimum, même dans les bornes', () => {
    // 60 × 28 = 1 680 pour tenir ; moins 15 % : 1 428, relevé à 1 500.
    expect(suggestGoals({ aim: 'lose', activity: 'low', weight: 60 }, BOUNDS)).toEqual({ energy: 1500, protein: 110, limits: ['minimum'] })
  })

  it('150 kg, « Beaucoup », « Prendre du muscle » : 5 775 arrondi à 5 800, ramené à 4 000 kcal ; 300 g ramenés à 250 g ; le maximum dit', () => {
    expect(suggestGoals({ aim: 'muscle', activity: 'high', weight: 150 }, BOUNDS)).toEqual({ energy: 4000, protein: 250, limits: ['maximum'] })
  })

  it('« Prendre du muscle » : 10 % de plus et 2 g par kilo', () => {
    // 70 × 31 = 2 170, plus 10 % : 2 387, soit 2 400 ; 140 g.
    expect(suggestGoals({ aim: 'muscle', activity: 'some', weight: 70 }, BOUNDS)).toEqual({ energy: 2400, protein: 140, limits: [] })
  })

  it('les bornes sont celles qu’on lui passe : d’autres bornes, d’autres planchers', () => {
    const tighter = { energy_kcal: { min: 1800, max: 2000, step: 50 }, protein_g: { min: 100, max: 130, step: 5 } }
    expect(suggestGoals({ aim: 'keep', activity: 'some', weight: 70 }, tighter)).toEqual({ energy: 2000, protein: 110, limits: ['maximum'] })
  })

  it('une borne basse et une borne haute à la fois : les deux sont dites', () => {
    const odd = { energy_kcal: { min: 1200, max: 2000, step: 50 }, protein_g: { min: 150, max: 250, step: 5 } }
    expect(suggestGoals({ aim: 'keep', activity: 'some', weight: 70 }, odd)).toEqual({ energy: 2000, protein: 150, limits: ['minimum', 'maximum'] })
  })

  it('arrondit à la valeur la plus proche, la moitié vers le haut : 2 150 donne 2 200, 2 149 donne 2 100, 147,5 donne 150', () => {
    expect(roundHalfUp(2150, 100)).toBe(2200)
    expect(roundHalfUp(2149, 100)).toBe(2100)
    expect(roundHalfUp(147.5, 5)).toBe(150)
    expect(roundHalfUp(147.4, 5)).toBe(145)
  })
})
