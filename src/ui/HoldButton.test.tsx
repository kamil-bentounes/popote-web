import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { DUREE_MAINTIEN_MS, HoldButton, type HoldButtonProps } from './HoldButton'
import { MotionProvider } from './MotionProvider'
import * as mouvement from './mouvement'

const LIBELLE = 'Maintiens pour supprimer'
const REUSSITE = 'Supprimé'
const INDICATION = 'Maintiens appuyé 2 secondes pour confirmer'

// Testing Library ne reconnaît les faux minuteurs que par un objet `jest` : sans lui, l'attente de ses fonctions asynchrones (`user.pointer`) ne finit jamais.
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const avance = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
const configure = () => userEvent.setup({ delay: null })

function monte(props: Partial<HoldButtonProps> = {}, reduit = false) {
  const onHold = vi.fn<() => void>()
  const arbre = (surcharge: Partial<HoldButtonProps> = {}) => (
    <MotionProvider reduit={reduit}>
      <HoldButton onHold={onHold} label={LIBELLE} doneLabel={REUSSITE} preuveFaite {...props} {...surcharge} />
    </MotionProvider>
  )
  const rendu = render(arbre())
  return { onHold, ...rendu, remonte: (surcharge: Partial<HoldButtonProps>) => rendu.rerender(arbre(surcharge)) }
}

const bouton = () => screen.getByRole('button')
const annonce = () => screen.getByRole('status')

describe('HoldButton : rendu', () => {
  it('est un bouton du système nommé par son libellé, avec une description et une région d’annonce présente avant toute interaction', () => {
    monte()
    expect(bouton()).toHaveAccessibleName(LIBELLE)
    expect(bouton()).toHaveClass('bouton', 'bouton--danger', 'maintenir')
    expect(bouton()).toHaveAttribute('type', 'button')
    expect(bouton()).toHaveAccessibleDescription(INDICATION)
    expect(annonce()).toBeEmptyDOMElement()
    expect(bouton()).not.toHaveAttribute('data-tenu')
    expect(bouton()).not.toHaveAttribute('data-abouti')
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('la durée du système est de 2 s, et l’indication la dit (pluriel du français)', () => {
    expect(DUREE_MAINTIEN_MS).toBe(2000)
    monte({ durationMs: 1000 })
    expect(bouton()).toHaveAccessibleDescription('Maintiens appuyé 1 seconde pour confirmer')
  })

  it('l’indication de l’appelant remplace celle du catalogue', () => {
    monte({ hint: 'Cela retire Léa du foyer' })
    expect(bouton()).toHaveAccessibleDescription('Cela retire Léa du foyer')
  })

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31])('refuse une durée de %s : un maintien qui n’en est pas un', (duree) => {
    const erreur = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => monte({ durationMs: duree })).toThrow(RangeError)
    erreur.mockRestore()
  })

  it('n’a aucune violation axe, au repos, tenu, abouti et en pause', async () => {
    vi.useRealTimers()
    const { container, remonte } = monte()
    expect(await verifieAxe(container)).toEqual([])
    remonte({ preuveFaite: false })
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('HoldButton : au pointeur', () => {
  it('n’appelle rien à 1 999 ms, une seule fois à 2 000 ms', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(1999)
    expect(onHold).not.toHaveBeenCalled()
    avance(1)
    expect(onHold).toHaveBeenCalledTimes(1)
    avance(10_000)
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it('n’appelle rien à l’appui, seulement au bout du maintien', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    expect(onHold).not.toHaveBeenCalled()
    expect(bouton()).toHaveAttribute('data-tenu')
  })

  it('dit « Continue de maintenir » une seule fois, sans annonce par seconde', async () => {
    const user = configure()
    monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    expect(annonce()).toHaveTextContent('Continue de maintenir')
    for (let i = 0; i < 19; i++) {
      avance(100)
      expect(annonce()).toHaveTextContent(/^Continue de maintenir$/)
    }
  })

  it('à la fin : `data-abouti`, le libellé de réussite, « C’est fait », et le voile reste plein', async () => {
    const user = configure()
    monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    expect(bouton()).toHaveAttribute('data-abouti')
    expect(bouton()).not.toHaveAttribute('data-tenu')
    expect(bouton()).toHaveAccessibleName(REUSSITE)
    expect(annonce()).toHaveTextContent("C'est fait")
  })

  it('le voile demande à la politique de mouvement : tenu pendant `durationMs`, vide au relâchement, plein quand c’est fait', async () => {
    const user = configure()
    const politique = vi.spyOn(mouvement, 'variantesMaintien')
    monte()
    const derniere = () => politique.mock.lastCall
    expect(derniere()).toEqual(['repos', 2000, false])
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    expect(derniere()).toEqual(['tenu', 2000, false])
    avance(1000)
    await user.pointer({ keys: '[/MouseLeft]' })
    expect(derniere()).toEqual(['repos', 2000, false])
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    expect(derniere()).toEqual(['abouti', 2000, false])
    politique.mockRestore()
  })

  it('un nouveau maintien repart d’un voile vide (le précédent est resté plein)', async () => {
    const user = configure()
    monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    await user.pointer({ keys: '[/MouseLeft]' })
    const ancien = bouton().querySelector('.voile')
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    expect(bouton().querySelector('.voile')).not.toBe(ancien)
  })

  it('relâché à 1 500 ms : rien n’est appelé, même longtemps après', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(1500)
    await user.pointer({ keys: '[/MouseLeft]' })
    avance(10_000)
    expect(onHold).not.toHaveBeenCalled()
    expect(annonce()).toHaveTextContent("Relâché : rien n'a été fait")
    expect(bouton()).toHaveAccessibleName(LIBELLE)
    expect(bouton()).not.toHaveAttribute('data-tenu')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('sortir du bouton en tenant annule', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(1000)
    await user.pointer({ target: document.body })
    avance(5000)
    expect(onHold).not.toHaveBeenCalled()
    expect(annonce()).toHaveTextContent("Relâché : rien n'a été fait")
  })

  it('une interruption du système (pointercancel : appel entrant, geste du navigateur) annule', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    fireEvent.pointerCancel(bouton(), { isPrimary: true })
    avance(5000)
    expect(onHold).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('un second doigt, ou un autre bouton de la souris, qui se lève ou s’en va n’annule pas le maintien du premier', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(500)
    fireEvent.pointerUp(bouton(), { isPrimary: false, button: 0 })
    fireEvent.pointerLeave(bouton(), { isPrimary: false })
    fireEvent.pointerCancel(bouton(), { isPrimary: false })
    fireEvent.pointerUp(bouton(), { isPrimary: true, button: 2 })
    avance(1500)
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it('le bouton droit ne maintient pas', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseRight>]', target: bouton() })
    avance(5000)
    expect(onHold).not.toHaveBeenCalled()
    expect(bouton()).not.toHaveAttribute('data-tenu')
  })

  it('refuse le menu contextuel (l’appui long du téléphone)', () => {
    monte()
    expect(fireEvent.contextMenu(bouton())).toBe(false)
  })

  it('un clic sans maintien n’appelle rien', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.click(bouton())
    fireEvent.click(bouton())
    avance(10_000)
    expect(onHold).not.toHaveBeenCalled()
  })

  it('deux maintiens complets font deux appels, pas un de plus, et le second repart du libellé d’origine', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    await user.pointer({ keys: '[/MouseLeft]' })
    expect(onHold).toHaveBeenCalledTimes(1)
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    expect(bouton()).toHaveAccessibleName(LIBELLE)
    expect(bouton()).not.toHaveAttribute('data-abouti')
    avance(2000)
    await user.pointer({ keys: '[/MouseLeft]' })
    avance(10_000)
    expect(onHold).toHaveBeenCalledTimes(2)
  })

  it('relâcher après la réussite ne dit pas « Relâché »', async () => {
    const user = configure()
    monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    await user.pointer({ keys: '[/MouseLeft]' })
    expect(annonce()).toHaveTextContent("C'est fait")
  })
})

describe('HoldButton : au clavier', () => {
  it.each([[' ', '{ >}', '{/ }'], ['Entrée', '{Enter>}', '{/Enter}']])('%s tenue 2 s appelle une fois', async (_nom, appui, relache) => {
    const user = configure()
    const { onHold } = monte()
    await user.tab()
    expect(bouton()).toHaveFocus()
    await user.keyboard(appui)
    avance(1999)
    expect(onHold).not.toHaveBeenCalled()
    avance(1)
    expect(onHold).toHaveBeenCalledTimes(1)
    await user.keyboard(relache)
    expect(onHold).toHaveBeenCalledTimes(1)
    expect(annonce()).toHaveTextContent("C'est fait")
  })

  it('une touche relâchée à 1 500 ms annule', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.tab()
    await user.keyboard('{ >}')
    avance(1500)
    await user.keyboard('{/ }')
    avance(10_000)
    expect(onHold).not.toHaveBeenCalled()
    expect(annonce()).toHaveTextContent("Relâché : rien n'a été fait")
  })

  it('les `keydown` répétés par le système ne relancent rien : tenir 4,5 s ne confirme qu’une fois', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.tab()
    await user.keyboard('{ >}')
    for (let i = 0; i < 9; i++) {
      avance(500)
      fireEvent.keyDown(bouton(), { key: ' ', repeat: true })
    }
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it('Échap annule', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.tab()
    await user.keyboard('{ >}')
    avance(1000)
    await user.keyboard('{Escape}')
    avance(10_000)
    expect(onHold).not.toHaveBeenCalled()
    expect(annonce()).toHaveTextContent("Relâché : rien n'a été fait")
  })

  it('perdre le focus annule', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.tab()
    await user.keyboard('{ >}')
    avance(1000)
    act(() => bouton().blur())
    avance(10_000)
    expect(onHold).not.toHaveBeenCalled()
  })

  it('une autre touche ne maintient pas', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.tab()
    await user.keyboard('{a>}')
    avance(5000)
    expect(onHold).not.toHaveBeenCalled()
    expect(bouton()).not.toHaveAttribute('data-tenu')
  })

  it('Espace ou Entrée ne déclenchent pas de clic : rien ne part avant la fin du maintien, et un formulaire ne s’envoie pas', async () => {
    const user = configure()
    const envoi = vi.fn<(e: React.FormEvent) => void>((e) => e.preventDefault())
    const onHold = vi.fn<() => void>()
    render(
      <MotionProvider>
        <form onSubmit={envoi}>
          <HoldButton onHold={onHold} label={LIBELLE} doneLabel={REUSSITE} preuveFaite />
        </form>
      </MotionProvider>,
    )
    await user.tab()
    await user.keyboard('{Enter}{ }')
    expect(envoi).not.toHaveBeenCalled()
    expect(onHold).not.toHaveBeenCalled()
  })

  it('un `pointerleave` ne coupe pas un maintien au clavier, ni un `keyup` un maintien au pointeur', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.tab()
    await user.keyboard('{ >}')
    avance(500)
    fireEvent.pointerLeave(bouton())
    fireEvent.pointerUp(bouton())
    avance(1500)
    expect(onHold).toHaveBeenCalledTimes(1)
    await user.keyboard('{/ }')
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(500)
    fireEvent.keyUp(bouton(), { key: ' ' })
    avance(1500)
    expect(onHold).toHaveBeenCalledTimes(2)
  })

  it.each([['Ctrl', { ctrlKey: true }], ['Alt', { altKey: true }], ['Meta', { metaKey: true }], ['Maj', { shiftKey: true }]])(
    '%s + Espace ne maintient pas et laisse passer le raccourci',
    async (_nom, modificateur) => {
      const user = configure()
      const { onHold } = monte()
      await user.tab()
      expect(fireEvent.keyDown(bouton(), { key: ' ', ...modificateur })).toBe(true)
      avance(5000)
      expect(onHold).not.toHaveBeenCalled()
      expect(bouton()).not.toHaveAttribute('data-tenu')
    },
  )

  it.each([['{Enter>}', '{/Enter}'], ['{ >}', '{/ }']])('%s : aucun clic n’atteint un parent (Entrée en fait un au `keydown`, Espace au `keyup`)', async (appui, relache) => {
    const user = configure()
    const clic = vi.fn<() => void>()
    render(
      // oxlint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- ce parent n'est qu'un espion de clics qui remontent
      <div onClick={clic}>
        <MotionProvider>
          <HoldButton onHold={vi.fn<() => void>()} label={LIBELLE} doneLabel={REUSSITE} preuveFaite />
        </MotionProvider>
      </div>,
    )
    await user.tab()
    await user.keyboard(appui)
    avance(500)
    await user.keyboard(relache)
    expect(clic).not.toHaveBeenCalled()
  })
})

describe('HoldButton : minuteur unique et démontage', () => {
  it('un maintien en cours n’a qu’un minuteur ; le démontage au milieu n’en laisse aucun et n’appelle rien', async () => {
    const user = configure()
    const { onHold, unmount } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    expect(vi.getTimerCount()).toBe(1)
    avance(1000)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
    avance(10_000)
    expect(onHold).not.toHaveBeenCalled()
  })

  it('en mode strict (montage, démontage, remontage), un maintien appelle une fois', async () => {
    const user = configure()
    const onHold = vi.fn<() => void>()
    render(
      <StrictMode>
        <MotionProvider>
          <HoldButton onHold={onHold} label={LIBELLE} doneLabel={REUSSITE} preuveFaite />
        </MotionProvider>
      </StrictMode>,
    )
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    avance(5000)
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it('le rappel est celui du dernier rendu, non celui du début du maintien', async () => {
    const user = configure()
    const ancien = vi.fn<() => void>()
    const recent = vi.fn<() => void>()
    const { remonte } = monte({ onHold: ancien })
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(1000)
    remonte({ onHold: recent })
    avance(1000)
    expect(ancien).not.toHaveBeenCalled()
    expect(recent).toHaveBeenCalledTimes(1)
  })

  it('une durée de 500 ms se tient 500 ms', async () => {
    const user = configure()
    const { onHold } = monte({ durationMs: 500 })
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(499)
    expect(onHold).not.toHaveBeenCalled()
    avance(1)
    expect(onHold).toHaveBeenCalledTimes(1)
  })
})

describe('HoldButton : la preuve d’identité', () => {
  it('sans preuve : le bouton est en pause (focalisable, `aria-disabled`), nommé par la consigne, et rien ne compte', async () => {
    const user = configure()
    const { onHold } = monte({ preuveFaite: false })
    expect(bouton()).toHaveAccessibleName("Confirme ton identité d'abord")
    expect(bouton()).toHaveAttribute('aria-disabled', 'true')
    expect(bouton()).not.toBeDisabled()
    await user.tab()
    expect(bouton()).toHaveFocus()
    await user.keyboard('{ >}')
    avance(5000)
    await user.keyboard('{/ }')
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(5000)
    await user.pointer({ keys: '[/MouseLeft]' })
    expect(onHold).not.toHaveBeenCalled()
    expect(bouton()).not.toHaveAttribute('data-tenu')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('sans preuve, un essai annonce pourquoi', async () => {
    const user = configure()
    monte({ preuveFaite: false })
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    expect(annonce()).toHaveTextContent("Confirme ton identité d'abord")
  })

  it('la preuve faite, le bouton reprend son libellé et se maintient', async () => {
    const user = configure()
    const { onHold, remonte } = monte({ preuveFaite: false })
    remonte({ preuveFaite: true })
    expect(bouton()).toHaveAccessibleName(LIBELLE)
    expect(bouton()).not.toHaveAttribute('aria-disabled')
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it('une preuve qui tombe en cours de maintien le dit : « Relâché », plus de maintien affiché', async () => {
    const user = configure()
    const { remonte } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    remonte({ preuveFaite: false })
    expect(annonce()).toHaveTextContent("Relâché : rien n'a été fait")
    expect(bouton()).not.toHaveAttribute('data-tenu')
  })

  it('une preuve qui tombe en cours de maintien : rien n’est appelé', async () => {
    const user = configure()
    const { onHold, remonte } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(1000)
    remonte({ preuveFaite: false })
    avance(5000)
    expect(onHold).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('HoldButton : le mouvement', () => {
  it('en mouvement réduit le maintien marche de même, au même moment', async () => {
    const user = configure()
    const { onHold } = monte({}, true)
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(1999)
    expect(onHold).not.toHaveBeenCalled()
    avance(1)
    expect(onHold).toHaveBeenCalledTimes(1)
  })
})
