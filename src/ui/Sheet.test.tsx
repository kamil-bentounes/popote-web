import { act, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { MotionProvider } from './MotionProvider'
import { Sheet, type SheetProps } from './Sheet'
import * as mouvement from './mouvement'

const TITRE = 'Ajouter un repas'

const feuille = (props: Partial<SheetProps> = {}, reduit = false) => (
  <MotionProvider reduit={reduit}>
    <Sheet open onClose={() => undefined} title={TITRE} {...props}>
      <button type="button">Dedans</button>
    </Sheet>
  </MotionProvider>
)
const dialogue = () => document.querySelector('dialog')!
/** Ce qu'Échap fait au navigateur : un `cancel` qu'on peut annuler. */
const echap = () => {
  const evenement = new Event('cancel', { cancelable: true })
  act(() => void dialogue().dispatchEvent(evenement))
  return evenement
}
const avance = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('Sheet', () => {
  it('ouverte, c’est un dialogue nommé par son titre', () => {
    render(feuille())
    expect(screen.getByRole('dialog', { name: TITRE })).toBe(dialogue())
    expect(screen.getByRole('heading', { name: TITRE, level: 2 })).toBeInTheDocument()
    expect(dialogue()).toHaveAttribute('aria-labelledby', screen.getByRole('heading').id)
  })

  it('`header` pose un en-tête autour du titre, qui nomme toujours le dialogue', () => {
    render(
      feuille({
        header: (title) => (
          <header data-testid="en-tete">
            {title}
            <p>Une ligne</p>
          </header>
        ),
      }),
    )
    const heading = screen.getByRole('heading', { name: TITRE, level: 2 })
    expect(screen.getByTestId('en-tete')).toContainElement(heading)
    expect(screen.getByTestId('en-tete')).toHaveTextContent('Une ligne')
    expect(screen.getByRole('dialog', { name: TITRE })).toHaveAttribute('aria-labelledby', heading.id)
  })

  it('s’ouvre par `showModal()` (piège de focus, Échap, retour du focus : c’est le navigateur), non par `show()`', () => {
    const modale = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
    const simple = vi.spyOn(HTMLDialogElement.prototype, 'show')
    render(feuille())
    expect(modale).toHaveBeenCalledTimes(1)
    expect(simple).not.toHaveBeenCalled()
    expect(dialogue().open).toBe(true)
    modale.mockRestore()
    simple.mockRestore()
  })

  it('`initialFocus` prend le focus une fois le dialogue affiché, à la place du premier focalisable que choisit `showModal()`', () => {
    const affiche = HTMLDialogElement.prototype.showModal
    // Comme le navigateur : le dialogue affiché donne le focus à son premier focalisable.
    const modale = vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (this: HTMLDialogElement) {
      affiche.call(this)
      this.querySelector<HTMLElement>('button, input')?.focus()
    })
    const champ = createRef<HTMLInputElement>()
    render(
      <MotionProvider>
        <Sheet open onClose={() => undefined} title={TITRE} initialFocus={champ}>
          <button type="button">Dedans</button>
          <input ref={champ} aria-label="Champ" />
        </Sheet>
      </MotionProvider>,
    )
    expect(screen.getByRole('textbox', { name: 'Champ' })).toHaveFocus()
    modale.mockRestore()
  })

  it('fermée, rien n’est dans l’arbre d’accessibilité ni dans le DOM de son contenu', () => {
    render(feuille({ open: false }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Dedans' })).toBeNull()
    expect(screen.queryByText(TITRE)).toBeNull()
    expect(dialogue().open).toBe(false)
  })

  it('un contenu à état repart à neuf à la réouverture : une saisie ne survit pas à la fermeture', () => {
    const avecChamp = (open: boolean) => (
      <MotionProvider>
        <Sheet open={open} onClose={() => undefined} title={TITRE}>
          <input aria-label="Repas" />
        </Sheet>
      </MotionProvider>
    )
    const { rerender } = render(avecChamp(true))
    fireEvent.change(screen.getByLabelText('Repas'), { target: { value: 'Lasagnes' } })
    expect(screen.getByLabelText('Repas')).toHaveValue('Lasagnes')
    rerender(avecChamp(false))
    avance(500)
    expect(screen.queryByLabelText('Repas')).toBeNull()
    rerender(avecChamp(true))
    expect(screen.getByLabelText('Repas')).toHaveValue('')
  })

  it('laisse passer `className` à la feuille', () => {
    render(feuille({ className: 'mon-ajout' }))
    expect(dialogue()).toHaveClass('feuille', 'mon-ajout')
  })

  it('refuse un titre vide : sans lui la feuille n’aurait pas de nom', () => {
    const erreur = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => render(feuille({ title: ' ' }))).toThrow(RangeError)
    erreur.mockRestore()
  })

  describe('Échap (`cancel`)', () => {
    it('est annulé : par défaut le navigateur fermerait aussitôt et la sortie ne se jouerait jamais', () => {
      render(feuille())
      expect(echap().defaultPrevented).toBe(true)
    })

    it('le dialogue reste OUVERT pendant la sortie, puis se ferme à la fin du glissement ; `onClose` et `afterClose` partent une seule fois', () => {
      const onClose = vi.fn<() => void>()
      const afterClose = vi.fn<() => void>()
      render(feuille({ onClose, afterClose }))
      echap()
      expect(dialogue().open).toBe(true)
      avance(499)
      expect(dialogue().open).toBe(true)
      expect(onClose).not.toHaveBeenCalled()
      expect(afterClose).not.toHaveBeenCalled()
      avance(1)
      expect(dialogue().open).toBe(false)
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(afterClose).toHaveBeenCalledTimes(1)
    })

    it('un second Échap pendant la sortie ne la rejoue pas et n’appelle pas `onClose` deux fois', () => {
      const onClose = vi.fn<() => void>()
      render(feuille({ onClose }))
      echap()
      avance(200)
      expect(echap().defaultPrevented).toBe(true)
      avance(1000)
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('en mouvement réduit elle se ferme sans attendre', () => {
      const onClose = vi.fn<() => void>()
      render(feuille({ onClose }, true))
      echap()
      avance(0)
      expect(dialogue().open).toBe(false)
      expect(onClose).toHaveBeenCalledTimes(1)
    })
  })

  describe('le fond', () => {
    it('un clic sur le fond (le `<dialog>` lui-même) suit le même chemin : sortie, puis fermeture, `onClose` une fois', () => {
      const onClose = vi.fn<() => void>()
      render(feuille({ onClose }))
      fireEvent.click(dialogue())
      expect(dialogue().open).toBe(true)
      avance(500)
      expect(dialogue().open).toBe(false)
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('un glisser parti du contenu (une sélection de texte) et relâché sur le fond ne la ferme pas', () => {
      const onClose = vi.fn<() => void>()
      render(feuille({ onClose }))
      fireEvent.pointerDown(screen.getByRole('heading'))
      fireEvent.click(dialogue())
      avance(1000)
      expect(dialogue().open).toBe(true)
      expect(onClose).not.toHaveBeenCalled()
    })

    it('un appui sur le fond, relâché sur le fond, la ferme', () => {
      const onClose = vi.fn<() => void>()
      render(feuille({ onClose }))
      fireEvent.pointerDown(dialogue())
      fireEvent.click(dialogue())
      avance(500)
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('un clic dedans ne la ferme pas : ni sur un contrôle, ni sur sa marge intérieure', () => {
      const onClose = vi.fn<() => void>()
      render(feuille({ onClose }))
      fireEvent.click(screen.getByRole('button', { name: 'Dedans' }))
      fireEvent.click(screen.getByRole('heading'))
      fireEvent.click(dialogue().firstElementChild!)
      avance(1000)
      expect(dialogue().open).toBe(true)
      expect(onClose).not.toHaveBeenCalled()
    })
  })

  describe('quand le parent la ferme (`open` passe à faux)', () => {
    it('elle redescend d’abord, se ferme ensuite, et n’appelle pas `onClose` : c’est lui qui l’a demandé', () => {
      const onClose = vi.fn<() => void>()
      const { rerender } = render(feuille({ onClose }))
      rerender(feuille({ onClose, open: false }))
      expect(dialogue().open).toBe(true)
      avance(500)
      expect(dialogue().open).toBe(false)
      expect(onClose).not.toHaveBeenCalled()
    })

    it('`afterClose` part une fois, le dialogue fermé : le parent peut alors poser le focus hors de la feuille', () => {
      const afterClose = vi.fn<() => void>(() => expect(dialogue().open).toBe(false))
      const { rerender } = render(feuille({ afterClose }))
      rerender(feuille({ afterClose, open: false }))
      avance(499)
      expect(afterClose).not.toHaveBeenCalled()
      avance(1)
      expect(afterClose).toHaveBeenCalledTimes(1)
      avance(1000)
      expect(afterClose).toHaveBeenCalledTimes(1)
    })

    it('un `open` qui revient en pleine sortie la garde ouverte', () => {
      const { rerender } = render(feuille())
      rerender(feuille({ open: false }))
      avance(200)
      rerender(feuille({ open: true }))
      avance(1000)
      expect(dialogue().open).toBe(true)
    })
  })

  describe('le navigateur la ferme lui-même (Échap sans geste récent : le `cancel` n’est alors pas annulable)', () => {
    it('`onClose` part une fois, sans sortie à jouer, et `afterClose` aussi', () => {
      const onClose = vi.fn<() => void>()
      const afterClose = vi.fn<() => void>()
      render(feuille({ onClose, afterClose }))
      act(() => void dialogue().close())
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(afterClose).toHaveBeenCalledTimes(1)
      avance(1000)
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('fermée par le navigateur en pleine sortie (le second Échap n’est plus annulable), `onClose` part une fois', () => {
      const onClose = vi.fn<() => void>()
      render(feuille({ onClose }))
      echap()
      avance(200)
      act(() => void dialogue().close())
      expect(onClose).toHaveBeenCalledTimes(1)
      avance(1000)
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('la fermeture que la feuille fait elle-même ne compte pas deux fois', () => {
      const onClose = vi.fn<() => void>()
      render(feuille({ onClose }))
      echap()
      avance(500)
      avance(100)
      expect(onClose).toHaveBeenCalledTimes(1)
    })
  })

  describe('une feuille dans une autre (la ligne dans le panneau du jour)', () => {
    // React fait remonter `close` et `cancel` d'un dialogue à ceux qui l'englobent, alors que le navigateur ne les fait pas buller.
    const emboitees = (interieure: boolean, props: { onClose?: () => void; onCloseInterieure?: () => void } = {}) => (
      <MotionProvider reduit={false}>
        <Sheet open onClose={props.onClose ?? (() => undefined)} title="Le jour">
          <Sheet open={interieure} onClose={props.onCloseInterieure ?? (() => undefined)} title="La ligne">
            <button type="button">Dedans</button>
          </Sheet>
        </Sheet>
      </MotionProvider>
    )
    const dialogues = () => [...document.querySelectorAll('dialog')]

    it('l’intérieure fermée par son parent laisse l’autre ouverte, sans `onClose`', () => {
      const onClose = vi.fn<() => void>()
      const { rerender } = render(emboitees(true, { onClose }))
      rerender(emboitees(false, { onClose }))
      avance(1000)
      expect(dialogues().map((element) => element.open)).toEqual([true, false])
      expect(onClose).not.toHaveBeenCalled()
    })

    it('Échap sur l’intérieure ne ferme qu’elle', () => {
      const onClose = vi.fn<() => void>()
      const onCloseInterieure = vi.fn<() => void>()
      render(emboitees(true, { onClose, onCloseInterieure }))
      act(() => void dialogues()[1]!.dispatchEvent(new Event('cancel', { cancelable: true })))
      avance(1000)
      expect(onCloseInterieure).toHaveBeenCalledTimes(1)
      expect(dialogues()[0]!.open).toBe(true)
      expect(onClose).not.toHaveBeenCalled()
    })

    it('l’intérieure fermée par le navigateur laisse l’autre ouverte', () => {
      const onClose = vi.fn<() => void>()
      render(emboitees(true, { onClose }))
      act(() => void dialogues()[1]!.close())
      avance(1000)
      expect(dialogues()[0]!.open).toBe(true)
      expect(onClose).not.toHaveBeenCalled()
    })
  })

  it('pendant la sortie son contenu est inerte : pas de seconde soumission pendant qu’elle redescend', () => {
    render(feuille())
    expect(document.querySelector('.feuille-corps')).not.toHaveAttribute('inert')
    echap()
    expect(document.querySelector('.feuille-corps')).toHaveAttribute('inert')
  })

  it('démontée pendant la sortie, elle ne lève pas et n’appelle pas `onClose`', () => {
    const onClose = vi.fn<() => void>()
    const { unmount } = render(feuille({ onClose }))
    echap()
    unmount()
    expect(() => avance(1000)).not.toThrow()
    expect(onClose).not.toHaveBeenCalled()
  })

  it.each([false, true])('demande à la politique de mouvement si elle est visible et la préférence du fournisseur (mouvement réduit : %s)', (reduit) => {
    const variantes = vi.spyOn(mouvement, 'variantesFeuille')
    render(feuille({}, reduit))
    expect(variantes).toHaveBeenCalledWith(true, reduit, false)
    variantes.mockRestore()
  })

  it('`side` en fait un panneau collé à droite, qui glisse de côté', () => {
    const variantes = vi.spyOn(mouvement, 'variantesFeuille')
    render(feuille({ side: true }))
    expect(dialogue()).toHaveClass('feuille', 'feuille--cote')
    expect(variantes).toHaveBeenCalledWith(true, false, true)
    variantes.mockRestore()
  })

  // Sans contraste ni mise en page (happy-dom) : le contraste de la feuille ouverte est mesuré par `e2e/feuille.spec.ts`.
  it('n’a aucune violation axe sémantique, ouverte', async () => {
    vi.useRealTimers()
    render(feuille())
    expect(await verifieAxe(dialogue())).toEqual([])
  })
})
