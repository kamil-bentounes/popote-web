import { describe, expect, it } from 'vitest'
import type { Appareil } from '../api/ressources/appareils'
import { detailDeLAppareil, nomDeLAppareil, rangeLesAppareils } from './appareil'

// L'heure locale de l'appareil : les dates sont construites en local, la ligne aussi.
const MAINTENANT = new Date(2026, 11, 11, 10, 0)

const appareil = (champs: Partial<Appareil>): Appareil => ({
  id: 'a1',
  browser: 'chrome',
  os: 'windows',
  created_at: new Date(2026, 10, 1).toISOString(),
  last_seen_at: MAINTENANT.toISOString(),
  opened_with: 'code',
  current: false,
  ...champs,
})

describe('le nom d’un appareil', () => {
  it.each([
    ['android', 'Ce téléphone'],
    ['ios', 'Ce téléphone'],
    ['windows', 'Cet ordinateur'],
    ['macos', 'Cet ordinateur'],
    ['linux', 'Cet ordinateur'],
    ['autre', 'Cet appareil'],
  ] as const)('celui-ci, sous %s : « %s »', (os, nom) => {
    expect(nomDeLAppareil(appareil({ current: true, os }))).toBe(nom)
  })

  it.each([
    ['chrome', 'windows', 'Chrome sur Windows'],
    ['safari', 'ios', 'Safari sur iPhone'],
    ['firefox', 'linux', 'Firefox sur Linux'],
    ['edge', 'macos', 'Edge sur Mac'],
    ['chrome', 'android', 'Chrome sur Android'],
    ['autre', 'autre', 'Un navigateur sur un appareil inconnu'],
  ] as const)('un autre : %s sous %s, « %s »', (browser, os, nom) => {
    expect(nomDeLAppareil(appareil({ browser, os }))).toBe(nom)
  })
})

describe('la ligne sous le nom', () => {
  it('celui-ci dit son système, et l’empreinte s’il a été ouvert par elle', () => {
    expect(detailDeLAppareil(appareil({ current: true, os: 'android', opened_with: 'cle' }), MAINTENANT)).toBe('Android, empreinte activée')
    expect(detailDeLAppareil(appareil({ current: true, os: 'android' }), MAINTENANT)).toBe('Android')
    expect(detailDeLAppareil(appareil({ current: true, os: 'autre', opened_with: 'cle' }), MAINTENANT)).toBe('empreinte activée')
    expect(detailDeLAppareil(appareil({ current: true, os: 'autre' }), MAINTENANT)).toBe('')
  })

  it.each([
    [new Date(2026, 11, 11, 9, 5), 'aujourd’hui à 9\u00a0h\u00a005'],
    [new Date(2026, 11, 10, 19, 40), 'hier à 19\u00a0h\u00a040'],
    [new Date(2026, 11, 10, 0, 0), 'hier à 0\u00a0h\u00a000'],
    [new Date(2026, 11, 9, 23, 59), 'il y a 2 jours'],
    [new Date(2026, 10, 29, 12, 0), 'il y a 12 jours'],
  ])('un autre dit sa dernière activité, en jours du calendrier : %s → « %s »', (vu, ligne) => {
    expect(detailDeLAppareil(appareil({ last_seen_at: vu.toISOString() }), MAINTENANT)).toBe(ligne)
  })

  it('une activité « dans le futur » (horloges décalées) se lit aujourd’hui', () => {
    expect(detailDeLAppareil(appareil({ last_seen_at: new Date(2026, 11, 12, 8, 30).toISOString() }), MAINTENANT)).toBe('aujourd’hui à 8\u00a0h\u00a030')
  })

  it('un autre ouvert par l’empreinte le dit après son activité', () => {
    expect(detailDeLAppareil(appareil({ opened_with: 'cle', last_seen_at: new Date(2026, 11, 10, 19, 40).toISOString() }), MAINTENANT)).toBe('hier à 19\u00a0h\u00a040, empreinte activée')
  })
})

describe('l’ordre des appareils', () => {
  it('celui-ci d’abord, puis le plus récemment actif ; la liste reçue n’est pas touchée', () => {
    const recu = [
      appareil({ id: 'vieux', last_seen_at: new Date(2026, 10, 29).toISOString() }),
      appareil({ id: 'ici', current: true, last_seen_at: new Date(2026, 10, 1).toISOString() }),
      appareil({ id: 'hier', last_seen_at: new Date(2026, 11, 10).toISOString() }),
    ]
    expect(rangeLesAppareils(recu).map(({ id }) => id)).toEqual(['ici', 'hier', 'vieux'])
    expect(recu.map(({ id }) => id)).toEqual(['vieux', 'ici', 'hier'])
  })
})
