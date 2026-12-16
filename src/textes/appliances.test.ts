import { describe, expect, it } from 'vitest'
import { kitchen } from './kitchen'
import { applianceName } from './plan'
import { settings } from './settings'

describe('le nom d’un appareil du foyer', () => {
  it('est le même sur le plan, dans Réglages et dans ce que Popote retient', () => {
    const names = settings.kitchen.appliances.names
    expect(Object.keys(names).filter((code) => applianceName(code).name !== names[code])).toEqual([])
    expect(settings.remembered.aboutYou.values.friteuse_sans_huile).toBe(names.air_fryer)
  })

  it('s’accorde avec son genre et son nombre', () => {
    expect(['four', 'plaques', 'air_fryer'].map((code) => kitchen.alarm.hot(code))).toEqual([
      'Le four est chaud.',
      'Les plaques sont chaudes.',
      'La friteuse à air est chaude.',
    ])
    expect(['four', 'plaques', 'air_fryer'].map((code) => kitchen.taken(code))).toEqual([
      'Le four est pris',
      'Les plaques sont prises',
      'La friteuse à air est prise',
    ])
  })
})
