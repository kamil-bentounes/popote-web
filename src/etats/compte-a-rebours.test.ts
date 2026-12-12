import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCompteARebours } from './compte-a-rebours'

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') }))
afterEach(() => vi.useRealTimers())

const avance = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

describe('useCompteARebours', () => {
  it('part de la durée donnée, puis décompte seconde après seconde jusqu’à zéro, où il s’arrête', () => {
    const { result } = renderHook(() => useCompteARebours(30))
    expect(result.current).toBe(30)
    avance(1000)
    expect(result.current).toBe(29)
    avance(1000)
    expect(result.current).toBe(28)
    avance(28_000)
    expect(result.current).toBe(0)
    avance(5000)
    expect(result.current).toBe(0)
  })

  it('un saut de 20 s d’un coup (onglet en arrière-plan, minuteurs ralentis) affiche le reste exact', () => {
    const { result } = renderHook(() => useCompteARebours(30))
    act(() => {
      vi.setSystemTime(Date.now() + 20_000)
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current).toBe(10)
  })

  it('au retour de l’onglet, un temps déjà écoulé donne zéro, jamais un nombre négatif', () => {
    const { result } = renderHook(() => useCompteARebours(30))
    act(() => {
      vi.setSystemTime(Date.now() + 90_000)
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current).toBe(0)
  })

  it('compte par seconde entamée : à 0,4 s d’échéance il reste encore 1 s, pas 0', () => {
    const { result } = renderHook(() => useCompteARebours(2))
    avance(1600)
    expect(result.current).toBe(1)
  })

  it('remonté avec la même erreur, reprend son échéance au lieu de repartir de la durée pleine ; une erreur neuve repart', () => {
    const erreur = {}
    const premier = renderHook(() => useCompteARebours(30, erreur))
    avance(10_000)
    expect(premier.result.current).toBe(20)
    premier.unmount()
    avance(2000)
    const remonte = renderHook(() => useCompteARebours(30, erreur))
    expect(remonte.result.current).toBe(18)
    expect(renderHook(() => useCompteARebours(30, {})).result.current).toBe(30)
  })

  it('resté monté, une erreur neuve prend sa propre échéance ; sans erreur, plus rien à attendre', () => {
    const { result, rerender } = renderHook(({ secondes, cle }) => useCompteARebours(secondes, cle), {
      initialProps: { secondes: 30, cle: {} as object | undefined },
    })
    avance(25_000)
    expect(result.current).toBe(5)
    rerender({ secondes: 60, cle: {} })
    expect(result.current).toBe(60)
    avance(1000)
    expect(result.current).toBe(59)
    rerender({ secondes: 0, cle: undefined })
    expect(result.current).toBe(0)
  })

  it('n’écoute plus rien une fois démonté', () => {
    const retire = vi.spyOn(document, 'removeEventListener')
    const { unmount } = renderHook(() => useCompteARebours(30))
    unmount()
    expect(retire).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ne garde plus de minuteur une fois à zéro', () => {
    renderHook(() => useCompteARebours(3))
    avance(3000)
    expect(vi.getTimerCount()).toBe(0)
  })
})
