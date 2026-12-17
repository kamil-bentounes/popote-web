import { describe, expect, it } from 'vitest'
import type { SettingsCards } from '../api/ressources/settings-state'
import { cardLines } from './card-lines'

const ALL_SET: SettingsCards = {
  goals: { state: 'set', energy_kcal: 2400, protein_g: 160, pending: null },
  notifications: { state: 'this_device', devices_activated: 1 },
  kitchen: { state: 'set', appliances: ['four', 'plaques'], supplement: { name: 'skyr' } },
  household: { state: 'two' },
  popote: null,
  help: { open_reports: 0, fixed_unseen: 0 },
}

describe('la ligne d’état de chaque carte (§ 4)', () => {
  it('dit ce que rend l’API, au mot de la spec ; la carte « Popote et moi » sans compteur n’a pas de ligne', () => {
    expect(cardLines(ALL_SET)).toEqual({
      goals: '2\u202f400\u00a0kcal · 160\u00a0g',
      notifications: 'Sur cet appareil',
      kitchen: 'Four, plaques · skyr',
      household: 'Vous êtes deux',
      help: 'Tout va bien',
    })
  })

  it('sans foyer, seules « Notifications » et « Aide et bugs » ont une ligne', () => {
    expect(cardLines({ ...ALL_SET, goals: null, kitchen: null, household: null })).toEqual({ notifications: 'Sur cet appareil', help: 'Tout va bien' })
  })

  it('« Mes objectifs » : « À régler », ou les valeurs en attente « dès demain », jamais les seules valeurs d’aujourd’hui', () => {
    expect(cardLines({ ...ALL_SET, goals: { state: 'to_set', energy_kcal: null, protein_g: null, pending: null } }).goals).toBe('À régler')
    const pending = { state: 'set', energy_kcal: 2200, protein_g: 160, pending: { effective_from: '2026-11-21' } } as const
    expect(cardLines({ ...ALL_SET, goals: pending }).goals).toBe('2\u202f200\u00a0kcal · 160\u00a0g dès demain')
  })

  it.each([
    ['this_device', 'Sur cet appareil'],
    ['other_device', 'À réactiver'],
    ['off', 'Coupées'],
  ] as const)('« Notifications » %s : « %s »', (state, line) => {
    expect(cardLines({ ...ALL_SET, notifications: { state, devices_activated: 0 } }).notifications).toBe(line)
  })

  it('« La cuisine » : les appareils dans l’ordre de « Mes appareils », un code inconnu tel quel après eux, puis le complément tel qu’écrit', () => {
    const kitchen: SettingsCards['kitchen'] = { state: 'set', appliances: ['air_fryer', 'four', 'grille_pain'], supplement: { name: 'Whey <b>' } }
    expect(cardLines({ ...ALL_SET, kitchen }).kitchen).toBe('Four, friteuse à air, grille_pain · Whey <b>')
    expect(cardLines({ ...ALL_SET, kitchen: { ...kitchen, supplement: null } }).kitchen).toBe('Four, friteuse à air, grille_pain')
  })

  it('« La cuisine » : au-delà de trois appareils, les deux premiers et le compte des autres, pour une ligne d’état courte', () => {
    const everything = ['robot_cuiseur', 'air_fryer', 'batteur', 'four', 'blender', 'micro_ondes', 'autocuiseur', 'plaques']
    expect(cardLines({ ...ALL_SET, kitchen: { state: 'set', appliances: everything, supplement: { name: 'skyr' } } }).kitchen).toBe('Four, plaques et 6 autres · skyr')
    expect(cardLines({ ...ALL_SET, kitchen: { state: 'set', appliances: ['micro_ondes', 'four', 'grille_pain', 'blender'], supplement: null } }).kitchen).toBe(
      'Four, micro-ondes et 2 autres',
    )
  })

  it('« La cuisine » : « À régler » tant qu’elle n’a jamais été réglée, « Sans appareil » si le foyer n’en a aucun', () => {
    expect(cardLines({ ...ALL_SET, kitchen: { state: 'to_set', appliances: [], supplement: null } }).kitchen).toBe('À régler')
    expect(cardLines({ ...ALL_SET, kitchen: { state: 'set', appliances: [], supplement: null } }).kitchen).toBe('Sans appareil')
    expect(cardLines({ ...ALL_SET, kitchen: { state: 'set', appliances: [], supplement: { name: 'skyr' } } }).kitchen).toBe('Sans appareil · skyr')
  })

  it('« Notre foyer » : « Vous êtes deux », ou « Une place libre »', () => {
    expect(cardLines({ ...ALL_SET, household: { state: 'alone' } }).household).toBe('Une place libre')
  })

  it.each([
    [{ state: 'ok', remaining_pct: 80, blocking: null }, 'Il reste 80\u202f%'],
    [{ state: 'warn', remaining_pct: 12, blocking: null }, 'Il reste 12\u202f%'],
    [{ state: 'full', remaining_pct: 0, blocking: 'day' }, 'Limite du jour atteinte'],
    [{ state: 'full', remaining_pct: 0, blocking: 'month' }, 'Limite du mois atteinte'],
    [{ state: 'full', remaining_pct: 0, blocking: 'global' }, 'Limite atteinte'],
    // Coupée, ou sans cause nommée (aucun modèle admis, une panne) : aucune limite n'est atteinte.
    [{ state: 'full', remaining_pct: 0, blocking: 'off' }, 'Au repos'],
    [{ state: 'full', remaining_pct: 100, blocking: null }, 'Au repos'],
  ] as const)('« Popote et moi » %j : « %s »', (popote, line) => {
    expect(cardLines({ ...ALL_SET, popote }).popote).toBe(line)
  })

  it.each([
    [1, 0, '1 signalement en cours'],
    [2, 0, '2 signalements en cours'],
    [0, 1, '1 bug réparé'],
    [0, 3, '3 bugs réparés'],
    [1, 1, '1 signalement en cours\u202f; 1 bug réparé'],
  ])('« Aide et bugs » : %i en cours, %i réparé(s) pas vu(s) : « %s »', (open, fixed, line) => {
    expect(cardLines({ ...ALL_SET, help: { open_reports: open, fixed_unseen: fixed } }).help).toBe(line)
  })
})
