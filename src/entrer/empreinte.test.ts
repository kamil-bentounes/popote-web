import { afterEach, describe, expect, it, vi } from 'vitest'

// Un rechargement de la page : le module repart de zéro, seul le navigateur garde ce qu'on y a écrit.
const recharge = async () => {
  vi.resetModules()
  return import('./empreinte')
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('la clé connue ici', () => {
  it('survit à un rechargement : la porte « Content de te revoir » revient après la réouverture', async () => {
    ;(await recharge()).retiensLaCle()
    const apres = await recharge()
    expect(apres.cleConnueIci()).toBe(true)
    expect(apres.empreinteProposee('bouton')).toBe(true)
  })

  it('oubliée (compte supprimé, clé refusée par l’API), elle l’est aussi après un rechargement', async () => {
    const avant = await recharge()
    avant.retiensLaCle()
    avant.oublieLaCle()
    expect(avant.cleConnueIci()).toBe(false)
    expect((await recharge()).cleConnueIci()).toBe(false)
  })

  it('n’écrit qu’un drapeau dans le navigateur : rien de la personne, ni adresse ni clé', async () => {
    ;(await recharge()).retiensLaCle()
    const cles = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    expect(cles).toEqual(['popote:cle-connue'])
    expect(localStorage.getItem('popote:cle-connue')).toBe('1')
  })

  it('un stockage refusé (navigation privée, quota) ne lève pas : la page s’en souvient tant qu’elle reste ouverte', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('', 'QuotaExceededError')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('', 'SecurityError')
    })
    const empreinte = await recharge()
    expect(empreinte.cleConnueIci()).toBe(false)
    empreinte.retiensLaCle()
    expect(empreinte.cleConnueIci()).toBe(true)
    empreinte.oublieLaCle()
    expect(empreinte.cleConnueIci()).toBe(false)
  })
})
