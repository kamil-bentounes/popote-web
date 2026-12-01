import { act, render, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useSaisieEnCours, useUneSaisieEstEnCours } from './saisie-en-cours'

function Formulaire({ modifie }: { modifie: boolean }) {
  useSaisieEnCours(modifie)
  return null
}

describe('la saisie en cours', () => {
  it('aucune saisie : rien n’est en cours', () => {
    expect(renderHook(() => useUneSaisieEstEnCours()).result.current).toBe(false)
  })

  it('un formulaire modifié le dit ; une fois rangé ou terminé, plus', () => {
    const lecture = renderHook(() => useUneSaisieEstEnCours())
    const formulaire = render(<Formulaire modifie />)
    expect(lecture.result.current).toBe(true)
    formulaire.rerender(<Formulaire modifie={false} />)
    expect(lecture.result.current).toBe(false)
    formulaire.rerender(<Formulaire modifie />)
    expect(lecture.result.current).toBe(true)
    formulaire.unmount()
    expect(lecture.result.current).toBe(false)
  })

  it('deux formulaires modifiés comptent chacun : la saisie dure tant que l’un l’est', () => {
    const lecture = renderHook(() => useUneSaisieEstEnCours())
    const premier = render(<Formulaire modifie />)
    const second = render(<Formulaire modifie />)
    premier.unmount()
    expect(lecture.result.current).toBe(true)
    act(() => second.unmount())
    expect(lecture.result.current).toBe(false)
  })

  it('n’écrit rien dans le navigateur : aucune donnée personnelle ne reste après la page', () => {
    const avant = JSON.stringify([localStorage, sessionStorage])
    render(<Formulaire modifie />)
    expect(JSON.stringify([localStorage, sessionStorage])).toBe(avant)
    expect(localStorage.length + sessionStorage.length).toBe(0)
  })
})
