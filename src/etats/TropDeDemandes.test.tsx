import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { limite } from '../textes/limite'
import { ContenuLimite, TropDeDemandes } from './TropDeDemandes'

// Testing Library ne reconnaît les faux minuteurs que par un objet `jest` : sans lui, l'attente de `user.*` ne finit jamais.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') })
  vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const avance = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
const retour = <a href="/">Retour</a>

function monte(secondes = 30, reessayer: () => void = () => undefined) {
  const utilisateur = userEvent.setup({ delay: null })
  const rendu = render(
    <StrictMode>
      <TropDeDemandes secondes={secondes} reessayer={reessayer} retour={retour} />
    </StrictMode>,
  )
  return { utilisateur, ...rendu }
}

const bouton = () => screen.getByRole('button', { name: limite.reessayer })

describe('TropDeDemandes', () => {
  it('dit le titre, l’attente en mots, et pose la marmite qui dort, décorative', () => {
    const { container } = monte(30)
    expect(screen.getByRole('heading', { level: 1, name: limite.titre })).toBeInTheDocument()
    expect(screen.getByText(limite.reessaieDans('30 secondes'))).toBeInTheDocument()
    expect(container.querySelector('.marmite')).toHaveAttribute('data-etat', 'sommeil')
    expect(container.querySelector('.marmite')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('link', { name: 'Retour' })).toBeInTheDocument()
  })

  it('décompte : 30, 29, 28… jusqu’à « Tu peux réessayer »', () => {
    monte(30)
    avance(1000)
    expect(screen.getByText(limite.reessaieDans('29 secondes'))).toBeInTheDocument()
    avance(1000)
    expect(screen.getByText(limite.reessaieDans('28 secondes'))).toBeInTheDocument()
    avance(27_000)
    expect(screen.getByText(limite.reessaieDans('1 seconde'))).toBeInTheDocument()
    avance(1000)
    expect(screen.queryByText(/Réessaie dans/)).toBeNull()
    expect(screen.getByText(limite.prete, { selector: 'p' })).toBeInTheDocument()
  })

  it('un saut de 20 s d’un coup affiche le reste exact, non 29', () => {
    monte(30)
    act(() => {
      vi.setSystemTime(Date.now() + 20_000)
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(screen.getByText(limite.reessaieDans('10 secondes'))).toBeInTheDocument()
  })

  it('lit la durée qu’on lui donne, jusqu’aux unités lisibles (une minute, un jour)', () => {
    const { unmount } = monte(90)
    expect(screen.getByText(limite.reessaieDans('1 minute et 30 secondes'))).toBeInTheDocument()
    unmount()
    monte(86_400)
    expect(screen.getByText(limite.reessaieDans('24 heures'))).toBeInTheDocument()
  })

  it('« Réessayer » ne fait rien avant zéro : ni au clic, ni au clavier, et il reste focalisable', async () => {
    const reessayer = vi.fn<() => void>()
    const { utilisateur } = monte(30, reessayer)
    expect(bouton()).toHaveAttribute('aria-disabled', 'true')
    await utilisateur.tab()
    expect(bouton()).toHaveFocus()
    await utilisateur.keyboard('{Enter}')
    await utilisateur.keyboard(' ')
    await utilisateur.click(bouton())
    expect(reessayer).not.toHaveBeenCalled()
  })

  it('à 1 s de l’échéance le bouton attend encore ; à zéro il agit une fois, sans que le focus bouge', async () => {
    const reessayer = vi.fn<() => void>()
    const { utilisateur } = monte(30, reessayer)
    await utilisateur.tab()
    avance(29_000)
    expect(bouton()).toHaveAttribute('aria-disabled', 'true')
    await utilisateur.click(bouton())
    expect(reessayer).not.toHaveBeenCalled()
    avance(1000)
    expect(bouton()).not.toHaveAttribute('aria-disabled')
    expect(bouton()).toHaveFocus()
    await utilisateur.keyboard('{Enter}')
    expect(reessayer).toHaveBeenCalledTimes(1)
  })

  it('n’a qu’UNE région annoncée, présente dès le départ, qui ne dit que deux choses : le début, puis la fin', () => {
    monte(30)
    const regions = screen.getAllByRole('status')
    expect(regions).toHaveLength(1)
    expect(screen.queryAllByRole('alert')).toHaveLength(0)
    const dites: string[] = []
    const note = () => {
      const texte = regions[0]!.textContent ?? ''
      if (texte !== '' && dites.at(-1) !== texte) dites.push(texte)
    }
    note()
    for (let seconde = 0; seconde < 32; seconde++) {
      avance(1000)
      note()
    }
    expect(dites).toEqual([limite.annonceDebut('30 secondes'), limite.prete])
  })

  it('le nombre qui décompte est hors de la région annoncée', () => {
    monte(30)
    avance(5000)
    expect(screen.getByRole('status')).not.toHaveTextContent('25')
  })

  it.each([['au départ', 0, 'true'], ['à l’échéance', 3000, null]])('passe axe %s', async (_moment, ecoule, retenu) => {
    const { container } = monte(3)
    avance(ecoule)
    // Le décompte est bien à l'état attendu avant qu'axe (qui veut les vrais minuteurs) ne regarde.
    expect(bouton().getAttribute('aria-disabled')).toBe(retenu)
    vi.useRealTimers()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('« Réessayer » est décrit par l’attente : le lecteur d’écran la lit au focus du bouton en pause', () => {
    monte(30)
    expect(bouton()).toHaveAccessibleDescription(limite.reessaieDans('30 secondes'))
  })
})

describe('ContenuLimite', () => {
  it('une seconde au singulier, plusieurs au pluriel', () => {
    const { rerender } = render(<ContenuLimite restant={1} reessayer={() => undefined} retour={retour} />)
    expect(screen.getByText(limite.reessaieDans('1 seconde'))).toBeInTheDocument()
    rerender(<ContenuLimite restant={2} reessayer={() => undefined} retour={retour} />)
    expect(screen.getByText(limite.reessaieDans('2 secondes'))).toBeInTheDocument()
  })

  it('à zéro dès le premier rendu, il n’annonce que la fin', () => {
    render(<ContenuLimite restant={0} reessayer={() => undefined} retour={retour} />)
    expect(screen.getByRole('status')).toHaveTextContent(limite.prete)
    expect(bouton()).not.toHaveAttribute('aria-disabled')
  })
})
