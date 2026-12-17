import { describe, expect, it } from 'vitest'
import type { KitchenTimer } from '../api/ressources/cooking-kitchen'
import { alarmAnswer, alarmPhrase } from './kitchenPhrases'

const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ')
const titleOf = (recipeId: string) => ({ soupe: 'Soupe de carottes', quiche: 'Quiche lorraine' })[recipeId] ?? recipeId
const ringing = (appliance: string, recipe_ids: string[]): KitchenTimer => ({
  id: 't1',
  step_id: 's1',
  label_code: null,
  appliance,
  recipe_ids,
  state: 'ringing',
  ends_at: '2026-11-14T11:00:00Z',
})

// Un plat se sort du four, de la friteuse à air ou du micro-ondes (`exit_take_out` du plan) ; ailleurs, le geste est autre : on le
// retire du feu, on ouvre l'autocuiseur, on éteint l'appareil.
describe('l’alarme d’une étape sur un appareil (§ 11.3)', () => {
  it.each<[appliance: string, recipes: string[], phrase: string, answer: string]>([
    ['four', ['quiche'], 'Sors « Quiche lorraine » du four.', 'Sorti'],
    ['air_fryer', ['soupe'], 'Sors « Soupe de carottes » de la friteuse à air.', 'Sorti'],
    ['micro_ondes', ['soupe'], 'Sors « Soupe de carottes » du micro-ondes.', 'Sorti'],
    ['plaques', ['soupe'], 'Retire « Soupe de carottes » du feu.', 'Retiré'],
    ['plaques', ['soupe', 'quiche'], 'Retire « Soupe de carottes » et « Quiche lorraine » du feu.', 'Retiré'],
    ['autocuiseur', ['soupe'], 'Ouvre l’autocuiseur de « Soupe de carottes ».', 'Ouvert'],
    ['robot_cuiseur', ['soupe'], 'Éteins le robot cuiseur de « Soupe de carottes ».', 'Éteint'],
    ['blender', ['soupe'], 'Éteins le blender de « Soupe de carottes ».', 'Éteint'],
    ['inconnu', ['soupe'], 'Éteins l’appareil de « Soupe de carottes ».', 'Éteint'],
  ])('%s, pour %j : « %s », et « %s »', (appliance, recipes, phrase, answer) => {
    const timer = ringing(appliance, recipes)
    expect(plain(alarmPhrase(timer, titleOf))).toBe(phrase)
    expect(alarmAnswer(timer)).toBe(answer)
  })
})
