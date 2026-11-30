import { afterEach, describe, expect, it, vi } from 'vitest'
import { COULEURS_CONFETTI, NOMBRE_MAX, graineAleatoire, trajectoires } from './confetti'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('trajectoires', () => {
  it('est déterministe : la même graine rend les mêmes trajectoires, une autre graine d’autres', () => {
    expect(trajectoires(1234, 30)).toEqual(trajectoires(1234, 30))
    expect(trajectoires(1235, 30)).not.toEqual(trajectoires(1234, 30))
  })

  it('ne lit jamais le hasard global : seule la graine décide', () => {
    const hasard = vi.spyOn(Math, 'random')
    trajectoires(7, 30)
    expect(hasard).not.toHaveBeenCalled()
  })

  it('rend n trajectoires, au plus 60, et aucune pour zéro', () => {
    expect(trajectoires(1, 30)).toHaveLength(30)
    expect(trajectoires(1, NOMBRE_MAX)).toHaveLength(60)
    expect(trajectoires(1, 61)).toHaveLength(60)
    expect(trajectoires(1, 100_000)).toHaveLength(60)
    expect(trajectoires(1, 0)).toEqual([])
  })

  it.each([-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY])('refuse un nombre de particules invalide (%s)', (n) => {
    expect(() => trajectoires(1, n)).toThrow(RangeError)
  })

  it('distribue les cinq couleurs à tour de rôle', () => {
    expect(COULEURS_CONFETTI).toBe(5)
    expect(trajectoires(9, 12).map((t) => t.couleur)).toEqual([0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1])
  })

  it.each([1, 42, 1234, 99_999, 4_294_967_295])('reste dans les bornes de la référence (graine %s) : éventail vers le haut, 1,4 à 2 s', (graine) => {
    for (const t of trajectoires(graine, NOMBRE_MAX)) {
      // distance 90 à 240 px, angle de -π/2 ± 1,1 rad ; la retombée ajoute 220 px.
      expect(Math.hypot(t.dx, t.dy - 220)).toBeGreaterThanOrEqual(90 - 1e-9)
      expect(Math.hypot(t.dx, t.dy - 220)).toBeLessThanOrEqual(240 + 1e-9)
      expect(t.dy - 220).toBeLessThan(0)
      expect(Math.abs(t.rotation)).toBeLessThanOrEqual(450)
      expect(t.duree).toBeGreaterThanOrEqual(1.4)
      expect(t.duree).toBeLessThan(2)
    }
  })

  it('les particules ne partent pas toutes pareil', () => {
    const fin = new Set(trajectoires(5, 30).map((t) => `${t.dx.toFixed(2)}/${t.dy.toFixed(2)}`))
    expect(fin.size).toBe(30)
  })
})

describe('graineAleatoire', () => {
  it('vient de `crypto.getRandomValues`, un entier de 32 bits sans signe', () => {
    const lecture = vi.spyOn(crypto, 'getRandomValues').mockImplementation(((tableau: Uint32Array) => {
      tableau[0] = 3_000_000_000
      return tableau
    }) as typeof crypto.getRandomValues)
    expect(graineAleatoire()).toBe(3_000_000_000)
    expect(lecture).toHaveBeenCalledOnce()
  })

  it('ne lit pas `Math.random`', () => {
    const hasard = vi.spyOn(Math, 'random')
    graineAleatoire()
    expect(hasard).not.toHaveBeenCalled()
  })
})
