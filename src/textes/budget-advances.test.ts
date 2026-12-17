import { describe, expect, it } from 'vitest'

import { advances } from './budget-advances'

describe('la charge nommée dans une avance', () => {
  it('s’élide devant une voyelle ou un « h », pas devant un « y » suivi d’une voyelle', () => {
    expect(advances.outcome.alreadyAdvanced('Électricité', 'électricité').strong).toBe('L’électricité a déjà son avance')
    expect(advances.outcome.alreadyAdvanced('Hébergement', 'hébergement').strong).toBe('L’hébergement a déjà son avance')
    expect(advances.outcome.alreadyAdvanced('Yoga', 'yoga').strong).toBe('La charge Yoga a déjà son avance')
    expect(advances.outcome.alreadyAdvanced('Loyer', 'loyer').strong).toBe('La charge Loyer a déjà son avance')
  })
})
