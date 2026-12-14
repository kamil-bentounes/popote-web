import { describe, expect, it } from 'vitest'
import { essaiSettings } from './essai.ts'

const READY = { POPOTE_E2E_IA: '1', POPOTE_E2E_IA_URL: 'https://essai.popote.example', POPOTE_E2E_IA_EMAIL: 'sam@exemple.fr' }

describe('le réglage de la passe sur l’essai', () => {
  it('rend l’adresse et l’e-mail de la passe', () => {
    expect(essaiSettings(READY)).toEqual({ url: 'https://essai.popote.example', email: 'sam@exemple.fr' })
  })

  it.each([undefined, '', '0', 'oui'])('refuse de démarrer sans POPOTE_E2E_IA=1 (%s) : la passe appelle de vrais modèles', (flag) => {
    expect(() => essaiSettings({ ...READY, POPOTE_E2E_IA: flag })).toThrow('POPOTE_E2E_IA=1')
  })

  it.each([
    ['POPOTE_E2E_IA_URL', undefined],
    ['POPOTE_E2E_IA_URL', 'http://essai.popote.example'],
    ['POPOTE_E2E_IA_URL', 'pas une adresse'],
    ['POPOTE_E2E_IA_EMAIL', undefined],
    ['POPOTE_E2E_IA_EMAIL', 'sam'],
  ])('refuse %s = %s', (name, value) => {
    expect(() => essaiSettings({ ...READY, [name]: value })).toThrow(name)
  })
})
