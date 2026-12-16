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
    expect(phrase).toBe(problemes.get('erreur_interne')!.phrase)
    expect(reference).toBe('req_a1b2c3')
    expect(phrase).not.toContain('NullPointer')
    expect(phrase).not.toContain('Internal')
  })

  it('chaque phrase du catalogue est en français, une phrase entière, sans détail technique', () => {
    expect(problemes.size).toBeGreaterThanOrEqual(8)
    for (const [code, { phrase, aide }] of problemes) {
      expect(`${code} : ${/^[a-z0-9_]{1,100}$/.test(code)}`).toBe(`${code} : true`)
      expect(`${code} : ${/^[A-ZÉ].*[.!?]$/.test(phrase)}`).toBe(`${code} : true`)
      expect(`${code} : ${/exception|stack|sql|http|null|undefined|error/i.test(`${phrase} ${aide ?? ''}`)}`).toBe(`${code} : false`)
    }
  })

  it('une tâche que Popote ne sait pas encore faire se dit, sans proposer de réessayer : réessayer n’y change rien', () => {
    expect(phraseDErreur(api({ status: 503, type: `${BASE}pas_encore_possible` }))).toEqual({
      phrase: 'Popote ne sait pas encore faire ça.',
      aide: null,
      rejouable: false,
      reference: undefined,
    })
  })

  it('un budget en pause se dit, sans proposer de réessayer : il reprend quand le foyer est de nouveau à deux', () => {
    expect(phraseDErreur(api({ status: 409, type: `${BASE}plan_en_pause` }))).toMatchObject({
      phrase: 'Le budget est en pause\u202f: il reprend quand vous serez deux.',
      rejouable: false,
    })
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
    expect(phraseDErreur(api({ status: 503, code: 'base_indisponible' })).phrase).toBe(problemes.get('base_indisponible')!.phrase)
  })

  it('une référence qui n’a pas la forme d’un identifiant (un objet forgé) n’est pas reprise : seul un identifiant se communique', () => {
    expect(phraseDErreur(api({ instance: 'Internal Server Error: NullPointerException at Service.java:42' })).reference).toBeUndefined()
    expect(phraseDErreur(api({ instance: 'x'.repeat(101) })).reference).toBeUndefined()
    expect(phraseDErreur(api({ instance: 'req_a1b2c3' })).reference).toBe('req_a1b2c3')
  })

  it('sans référence, n’en invente pas', () => {
    expect(phraseDErreur(api({ type: `${BASE}erreur_interne` })).reference).toBeUndefined()
  })

  it('une `429` sans écran dédié dit l’attente que l’API a donnée (la phrase de l’état « trop de demandes »), jamais le `detail`', () => {
    const erreur = new TropDeDemandes({ status: 429, title: 'Trop de requêtes', detail: 'Rate limit exceeded for key abc', code: 'trop_de_requetes', retryApresS: 10 })
    expect(phraseDErreur(erreur)).toEqual({ phrase: 'Trop de demandes. Réessaie dans 10 secondes.', aide: null, rejouable: true, reference: undefined })
  })

  it('chaque limite de l’API a son attente, en mots, et garde sa référence', () => {
    const erreur = new TropDeDemandes({ status: 429, title: 'x', type: `${BASE}limite_assistant`, instance: 'req_a1b2c3', retryApresS: 3 * 3600 + 60 })
    expect(phraseDErreur(erreur)).toMatchObject({ phrase: 'Trop de demandes. Réessaie dans 3 heures et 1 minute.', reference: 'req_a1b2c3' })
  })
})

describe('phraseDErreur, ce qu’on propose à la personne', () => {
  it.each(['erreur_interne', 'service_indisponible', 'delai_depasse'])('%s : on peut réessayer, et l’aide le dit', (code) => {
    const { rejouable, aide } = phraseDErreur(api({ type: `${BASE}${code}` }))
    expect(rejouable).toBe(true)
    expect(aide).toBe(etats.aide)
  })

  it.each(['introuvable', 'interdit', 'donnees_invalides', 'requete_mal_formee'])('%s : réessayer ne servirait à rien, ni le bouton ni l’aide', (code) => {
    const { rejouable, aide } = phraseDErreur(api({ status: 404, type: `${BASE}${code}` }))
    expect(rejouable).toBe(false)
    expect(aide).toBeNull()
  })

  it.each([502, 503, 504])('une %i sans code (le relais, ou une API qui se refuse) se réessaie', (status) => {
    expect(phraseDErreur(api({ status }))).toMatchObject({ rejouable: true, aide: etats.aide })
  })

  it('un conflit se répare en relisant : réessayer, avec une aide qui le dit', () => {
    const { rejouable, aide } = phraseDErreur(api({ status: 409, type: `${BASE}conflit` }))
    expect(rejouable).toBe(true)
    expect(aide).toBe(problemes.get('conflit')!.aide)
    expect(aide).not.toBe(etats.aide)
  })

  it.each([
    [404, 'signalement_introuvable', 'introuvable'],
    [410, 'lien_perime', 'introuvable'],
    [403, 'pas_dans_ton_foyer', 'interdit'],
    [400, 'corps_refuse', 'requete_mal_formee'],
    [422, 'champ_refuse', 'donnees_invalides'],
  ])('un %i au code hors du catalogue (« %s ») garde le sens de son statut : la phrase de « %s », sans réessayer', (status, code, connu) => {
    expect(phraseDErreur(api({ status, type: `${BASE}${code}` }))).toEqual(problemes.get(connu))
  })

  it('ce qu’on ne connaît pas se réessaie, avec l’aide commune', () => {
    for (const erreur of [new Error('x'), new ErreurReseau('coupure', { cause: null }), api({ status: 418 }), undefined]) {
      expect(phraseDErreur(erreur)).toMatchObject({ rejouable: true, aide: etats.aide })
    }
  })
})

describe('phraseDErreur, pour les autres erreurs', () => {
  it('une `Error` dont le `message` n’est pas une chaîne ne fait pas planter la frontière', () => {
    const bizarre = Object.assign(new Error('x'), { message: undefined })
    expect(phraseDErreur(bizarre).phrase).toBe(erreurs.inattendu)
    const piege = new Error('x')
    Object.defineProperty(piege, 'message', { get: () => { throw new Error('getter') } })
    expect(phraseDErreur(piege).phrase).toBe(erreurs.inattendu)
  })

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
