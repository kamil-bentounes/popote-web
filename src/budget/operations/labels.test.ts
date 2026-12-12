import { describe, expect, it } from 'vitest'
import { labelText } from './labels'

describe('labelText', () => {
  it('dit « Pas prévu » pour une opération perso sans charge correspondante (spec du monde Budget, § 8)', () => {
    expect(labelText({ kind: 'unplanned', charge_id: null, charge_label: null, seat_id: null, seat_name: null })).toBe('Pas prévu')
  })
})
