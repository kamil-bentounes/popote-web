import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { essaiSettings } from './essai.ts'

const folder = mkdtempSync(join(tmpdir(), 'jeux-'))
afterAll(() => rmSync(folder, { recursive: true }))
const sample = (name: string) => {
  const path = join(folder, name)
  writeFileSync(path, '')
  return path
}
const SAMPLES = { dictation: sample('dic-p21.wav'), expense: sample('depense-marche.wav'), label: sample('eti-001.jpg'), receipt: sample('tic-001.png') }

const READY = {
  POPOTE_E2E_IA: '1',
  POPOTE_E2E_IA_URL: 'https://essai.popote.example',
  POPOTE_E2E_IA_EMAIL: 'sam@exemple.fr',
  POPOTE_E2E_IA_DICTEE: SAMPLES.dictation,
  POPOTE_E2E_IA_DICTEE_DEPENSE: SAMPLES.expense,
  POPOTE_E2E_IA_ETIQUETTE: SAMPLES.label,
  POPOTE_E2E_IA_TICKET: SAMPLES.receipt,
}

describe('le réglage de la passe sur l’essai', () => {
  it('rend l’adresse, l’e-mail et les fichiers des jeux de la passe', () => {
    expect(essaiSettings(READY)).toEqual({ url: 'https://essai.popote.example', email: 'sam@exemple.fr', samples: SAMPLES })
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
    ['POPOTE_E2E_IA_DICTEE', undefined],
    ['POPOTE_E2E_IA_DICTEE', join(folder, 'absent.wav')],
    ['POPOTE_E2E_IA_DICTEE', SAMPLES.label],
    ['POPOTE_E2E_IA_DICTEE_DEPENSE', undefined],
    ['POPOTE_E2E_IA_DICTEE_DEPENSE', SAMPLES.receipt],
    ['POPOTE_E2E_IA_ETIQUETTE', undefined],
    ['POPOTE_E2E_IA_ETIQUETTE', SAMPLES.dictation],
    ['POPOTE_E2E_IA_TICKET', join(folder, 'absent.png')],
  ])('refuse %s = %s', (name, value) => {
    expect(() => essaiSettings({ ...READY, [name]: value })).toThrow(name)
  })
})
