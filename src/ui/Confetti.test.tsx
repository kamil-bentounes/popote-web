import { act, render, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { Confetti } from './Confetti'
import { trajectoires } from './confetti'
import { MotionProvider } from './MotionProvider'
import * as mouvement from './mouvement'

const ORIGINE = { x: 160, y: 240 }

const dansLeFournisseur = (arbre: React.ReactNode, reduit = false) => <MotionProvider reduit={reduit}>{arbre}</MotionProvider>
const calque = (conteneur: HTMLElement) => conteneur.querySelector('.confetti-calque') as HTMLElement
const particules = (conteneur: HTMLElement) => [...conteneur.querySelectorAll<HTMLElement>('.confetti')]

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('Confetti', () => {
  it('au repos, ne rend rien : un calque vide par-dessus l’écran fausserait la mesure du contraste de tout le texte dessous', () => {
    const { container } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} />))
    expect(container).toBeEmptyDOMElement()
  })

  it('en vol, le calque est caché, hors du clavier, et il ne prend aucun toucher', () => {
    const { container, rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1} />))
    rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1} />))
    const couche = calque(container)
    expect(couche).toHaveAttribute('aria-hidden', 'true')
    expect(couche).not.toHaveAttribute('tabindex')
    expect(couche).not.toHaveAttribute('role')
    expect(couche).toHaveAttribute('data-confettis', 'en-vol')
  })

  it('ne lance rien tant que le déclencheur ne change pas, même au montage en mode strict (qui rejoue les effets)', () => {
    const { container } = render(<StrictMode>{dansLeFournisseur(<Confetti declencheur={3} origine={ORIGINE} graine={1234} />)}</StrictMode>)
    expect(particules(container)).toHaveLength(0)
  })

  it('un nouveau déclencheur lance `nombre` particules, aux couleurs et à l’origine de la graine injectée', () => {
    const { container, rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1234} nombre={12} />))
    rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1234} nombre={12} />))
    const vol = particules(container)
    expect(vol).toHaveLength(12)
    expect(vol.map((p) => [...p.classList].find((c) => /^confetti--\d$/.test(c)))).toEqual(trajectoires(1234, 12).map((t) => `confetti--${t.couleur}`))
    expect(vol[0]).toHaveStyle({ left: '160px', top: '240px' })
  })

  it('la graine décide du vol : chaque particule reçoit la trajectoire de `trajectoires(graine, n)`, et le navigateur n’est pas consulté', () => {
    const vole = vi.spyOn(mouvement, 'variantesConfetti')
    const lecture = vi.spyOn(crypto, 'getRandomValues')
    const { rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1234} nombre={12} />))
    rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1234} nombre={12} />))
    expect(lecture).not.toHaveBeenCalled()
    for (const trajectoire of trajectoires(1234, 12)) expect(vole).toHaveBeenCalledWith(expect.objectContaining(trajectoire))
    expect(vole).not.toHaveBeenCalledWith(expect.objectContaining(trajectoires(1235, 12)[0]!))
  })

  it('lance 30 particules par défaut, 60 au plus', () => {
    const { container, rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1} />))
    rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1} />))
    expect(particules(container)).toHaveLength(30)
    const autre = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1} nombre={500} />))
    autre.rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1} nombre={500} />))
    expect(particules(autre.container)).toHaveLength(60)
  })

  it('un second déclencheur pendant le jet n’ajoute aucune particule', () => {
    const { container, rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1} nombre={10} />))
    rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1} nombre={10} />))
    // Un second jet, plus gros et d'une autre graine : s'il partait, il remplacerait ou compléterait les dix premières.
    rerender(dansLeFournisseur(<Confetti declencheur={2} origine={ORIGINE} graine={2} nombre={20} />))
    expect(particules(container)).toHaveLength(10)
  })

  it('un déclencheur qui baisse (un compteur remis à zéro) ne lance rien', () => {
    const { container, rerender } = render(dansLeFournisseur(<Confetti declencheur={5} origine={ORIGINE} graine={1} nombre={10} />))
    rerender(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1} nombre={10} />))
    expect(container).toBeEmptyDOMElement()
  })

  it.each([2.5, Number.NaN, -3, Number.POSITIVE_INFINITY])('un `nombre` invalide (%s) ne fait pas tomber l’écran : arrondi, ou ramené au défaut', (nombre) => {
    const { container, rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1} nombre={nombre} />))
    expect(() => rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1} nombre={nombre} />))).not.toThrow()
    expect(particules(container)).toHaveLength(Number.isFinite(nombre) ? Math.max(0, Math.floor(nombre)) : 30)
  })

  it('les particules s’en vont à la fin du vol, et un nouveau déclencheur relance alors un jet', async () => {
    const { container, rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1} nombre={10} />))
    rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1} nombre={10} />))
    await waitFor(() => expect(particules(container)).toHaveLength(0))
    expect(container).toBeEmptyDOMElement()
    rerender(dansLeFournisseur(<Confetti declencheur={2} origine={ORIGINE} graine={1} nombre={10} />))
    expect(particules(container)).toHaveLength(10)
  })

  it('en mouvement réduit, ne lance rien du tout', () => {
    const { container, rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1} />, true))
    rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1} />, true))
    expect(container).toBeEmptyDOMElement()
  })

  it('sans graine, en tire une du navigateur, à chaque jet', async () => {
    const lecture = vi.spyOn(crypto, 'getRandomValues')
    const { rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} nombre={5} />))
    expect(lecture).not.toHaveBeenCalled()
    rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} nombre={5} />))
    expect(lecture).toHaveBeenCalledTimes(1)
    lecture.mockRestore()
  })

  it('le passage en mouvement réduit en plein vol arrête le jet, et le suivant part quand le mouvement revient', () => {
    const { container, rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1} nombre={6} />))
    rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1} nombre={6} />))
    expect(particules(container)).toHaveLength(6)
    rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1} nombre={6} />, true))
    expect(container).toBeEmptyDOMElement()
    rerender(dansLeFournisseur(<Confetti declencheur={2} origine={ORIGINE} graine={1} nombre={6} />))
    expect(particules(container)).toHaveLength(6)
  })

  it('refuse au type ce qui le rendrait touchable, et l’ôte à l’exécution', () => {
    const dangereux = { tabIndex: 0, role: 'button', style: { pointerEvents: 'auto' } } as object
    // @ts-expect-error un calque de confettis ne se touche pas
    const arbre = (declencheur: number) => dansLeFournisseur(<Confetti declencheur={declencheur} origine={ORIGINE} graine={1} onClick={() => undefined} {...dangereux} />)
    const { container, rerender } = render(arbre(0))
    rerender(arbre(1))
    const couche = calque(container)
    expect(couche).not.toHaveAttribute('tabindex')
    expect(couche).not.toHaveAttribute('role')
    expect(couche.style.pointerEvents).toBe('')
  })

  it('n’a aucune violation d’accessibilité, en vol comme au repos', async () => {
    const { container, rerender } = render(dansLeFournisseur(<Confetti declencheur={0} origine={ORIGINE} graine={1} />))
    expect(await verifieAxe(container)).toEqual([])
    await act(async () => rerender(dansLeFournisseur(<Confetti declencheur={1} origine={ORIGINE} graine={1} />)))
    expect(await verifieAxe(container)).toEqual([])
  })
})
