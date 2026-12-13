import { describe, expect, it } from 'vitest'
import { creeEmetteur } from './evenements'
import { createRecentErrors } from './recent-errors'

const echec = (reference: string | null) => ({ methode: 'GET', chemin: '/api/v1/me', statut: 500, reference })
const numero = (chiffre: string) => chiffre.repeat(32)

describe('les dernières erreurs (spec « Foyer et réglages », § 10.1)', () => {
  it('aucune tant qu’aucune réponse n’a échoué', () => {
    expect(createRecentErrors(creeEmetteur()).list()).toEqual([])
  })

  it('garde les trois derniers numéros, le plus récent d’abord', () => {
    const emetteur = creeEmetteur()
    const recentErrors = createRecentErrors(emetteur)
    for (const chiffre of ['1', '2', '3', '4']) emetteur.emet('reponse:echec', echec(numero(chiffre)))
    expect(recentErrors.list()).toEqual([numero('4'), numero('3'), numero('2')])
  })

  it('ne garde pas un numéro absent ou d’une autre forme que celle que le serveur valide', () => {
    const emetteur = creeEmetteur()
    const recentErrors = createRecentErrors(emetteur)
    emetteur.emet('reponse:echec', echec(numero('a')))
    for (const autre of [null, numero('A'), `${numero('b')}0`, numero('c').slice(1), 'req:1', `${numero('d').slice(0, 31)}\n`]) {
      emetteur.emet('reponse:echec', echec(autre))
    }
    expect(recentErrors.list()).toEqual([numero('a')])
  })
})
