import { existsSync } from 'node:fs'
import type { Samples } from './dictee-et-photos.ts'

/** Ce que la passe sur l'essai lit de son environnement (docs/exploitation-front.md, « Les scénarios de Popote sur l'essai »). */
export interface EssaiSettings {
  /** L'adresse du front de l'essai, en https. */
  url: string
  /** L'adresse de Sam sur l'essai : son code y arrive, et le propriétaire le tape dans le navigateur. */
  email: string
  /** Les fichiers des jeux que lisent les scénarios 5, 6 et 8, gardés hors du dépôt. */
  samples: Samples
}

/** Refuse de démarrer sans `POPOTE_E2E_IA=1` : la passe appelle les vrais maillons de l'essai, et ils coûtent. */
export function essaiSettings(environment: Record<string, string | undefined>): EssaiSettings {
  if (environment.POPOTE_E2E_IA !== '1') throw new Error('La passe sur l’essai appelle de vrais modèles : elle ne part qu’avec POPOTE_E2E_IA=1.')
  const url = environment.POPOTE_E2E_IA_URL
  if (url === undefined || !URL.canParse(url) || new URL(url).protocol !== 'https:') throw new Error('POPOTE_E2E_IA_URL : l’adresse https du front de l’essai.')
  const email = environment.POPOTE_E2E_IA_EMAIL
  if (email === undefined || !/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error('POPOTE_E2E_IA_EMAIL : l’adresse de Sam sur l’essai.')
  const samples = {
    dictation: sampleFile(environment, 'POPOTE_E2E_IA_DICTEE', /\.wav$/i, 'un clip WAV du jeu dictee'),
    expense: sampleFile(environment, 'POPOTE_E2E_IA_DICTEE_DEPENSE', /\.wav$/i, 'un clip WAV qui dit la dépense du scénario 8'),
    label: sampleFile(environment, 'POPOTE_E2E_IA_ETIQUETTE', /\.(jpe?g|png|webp)$/i, 'une photo du jeu etiquette'),
    receipt: sampleFile(environment, 'POPOTE_E2E_IA_TICKET', /\.(jpe?g|png|webp)$/i, 'une photo du jeu ticket'),
  }
  return { url, email, samples }
}

function sampleFile(environment: Record<string, string | undefined>, name: string, extension: RegExp, expected: string) {
  const path = environment[name]
  if (path === undefined || !extension.test(path) || !existsSync(path)) throw new Error(`${name} : le chemin d’${expected}.`)
  return path
}
