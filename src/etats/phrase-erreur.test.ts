import { describe, expect, it } from 'vitest'
import { ErreurApi, ErreurReseau, TropDeDemandes } from '../api/erreurs'
import { erreurs } from '../textes/erreurs'
import { etats, problemes } from '../textes/etats'
import { phraseDErreur } from './phrase-erreur'

const BASE = 'https://notre-popote.fr/problemes/'
const api = (donnees: Partial<ConstructorParameters<typeof ErreurApi>[0]> = {}) =>
  new ErreurApi({ status: 500, title: 'Erreur interne', ...donnees })

describe('phraseDErreur, pour une erreur de l’API', () => {
  it('choisit la phrase d’après `type` et rend la référence (`instance`), jamais le `detail`', () => {
    const piege = 'NullPointerException at com.exemple.Service.execute(Service.java:42)'
    const { phrase, reference } = phraseDErreur(api({ type: `${BASE}erreur_interne`, detail: piege, title: 'Internal Server Error', instance: 'req_a1b2c3' }))
    expect(phrase).toBe(problemes.get('erreur_interne'))
    expect(reference).toBe('req_a1b2c3')
    expect(phrase).not.toContain('NullPointer')
    expect(phrase).not.toContain('Internal')
  })

  it('chaque phrase du catalogue est en français, une phrase entière, sans détail technique', () => {
    expect(problemes.size).toBeGreaterThanOrEqual(8)
    for (const [code, phrase] of problemes) {
      expect(`${code} : ${/^[a-z0-9_]{1,100}$/.test(code)}`).toBe(`${code} : true`)
      expect(`${code} : ${/^[A-ZÉ].*[.!?]$/.test(phrase)}`).toBe(`${code} : true`)
      expect(`${code} : ${/exception|stack|sql|http|null|undefined|error/i.test(phrase)}`).toBe(`${code} : false`)
    }
  })

  it('un `type` inconnu retombe sur la phrase de sa classe de statut', () => {
    expect(phraseDErreur(api({ status: 500, type: `${BASE}code_jamais_vu` })).phrase).toBe(erreurs.serveur)
    expect(phraseDErreur(api({ status: 503, type: `${BASE}code_jamais_vu` })).phrase).toBe(erreurs.serveur)
    expect(phraseDErreur(api({ status: 504, type: `${BASE}code_jamais_vu` })).phrase).toBe(erreurs.delai)
    expect(phraseDErreur(api({ status: 408 })).phrase).toBe(erreurs.delai)
    expect(phraseDErreur(api({ status: 418 })).phrase).toBe(erreurs.inattendu)
  })

  it('un `type` qui n’est pas de notre domaine n’est pas lu (une autre adresse ne choisit pas la phrase)', () => {
    const { phrase } = phraseDErreur(api({ status: 500, type: 'https://exemple.test/problemes/erreur_interne' }))
    expect(phrase).toBe(erreurs.serveur)
  })

  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])('le code « %s » n’est pas une entrée du catalogue (une table, non un objet : rien d’hérité)', (code) => {
    const { phrase } = phraseDErreur(api({ status: 500, type: `${BASE}${code}` }))
    expect(phrase).toBe(erreurs.serveur)
  })

  it('sans `type`, prend le `code` de l’API quand il est là', () => {
    expect(phraseDErreur(api({ status: 503, code: 'base_indisponible' })).phrase).toBe(problemes.get('base_indisponible'))
  })

  it('sans référence, n’en invente pas', () => {
    expect(phraseDErreur(api({ type: `${BASE}erreur_interne` })).reference).toBeUndefined()
  })

  it('une `429` sans écran dédié retombe sur la phrase générique, jamais sur le `detail`', () => {
    const erreur = new TropDeDemandes({ status: 429, title: 'Trop de requêtes', detail: 'Rate limit exceeded for key abc', retryApresS: 10 })
    const { phrase } = phraseDErreur(erreur)
    expect(phrase).toBe(erreurs.inattendu)
  })
})

describe('phraseDErreur, pour les autres erreurs', () => {
  it('une coupure de réseau et un délai ont leur phrase du catalogue', () => {
    expect(phraseDErreur(new ErreurReseau('coupure', { cause: new TypeError('Failed to fetch') })).phrase).toBe(erreurs.reseau)
    expect(phraseDErreur(new ErreurReseau('delai', { cause: new DOMException('x', 'TimeoutError') })).phrase).toBe(erreurs.delai)
    expect(phraseDErreur(new ErreurReseau('coupure', { cause: null })).reference).toBeUndefined()
  })

  it('un morceau de code qui n’a pas pu être chargé a sa phrase', () => {
    const erreur = new TypeError('Failed to fetch dynamically imported module: https://exemple.test/assets/entrer-abc.js')
    const { phrase } = phraseDErreur(erreur)
    expect(phrase).toBe(etats.moduleIndisponible)
    expect(phrase).not.toContain('exemple.test')
  })

  it.each([
    ['une TypeError', new TypeError('x is undefined')],
    ['une Error', new Error('Cannot read properties of undefined (reading \'map\')')],
    ['une chaîne', 'secret-chaine'],
    ['null', null],
    ['undefined', undefined],
    ['un objet', { message: 'secret-objet' }],
  ])('%s : la phrase générique, rien du message d’origine', (_nom, erreur) => {
    const { phrase, reference } = phraseDErreur(erreur)
    expect(phrase).toBe(erreurs.inattendu)
    expect(reference).toBeUndefined()
    expect(phrase).not.toMatch(/undefined|secret|map|properties/)
  })
})
