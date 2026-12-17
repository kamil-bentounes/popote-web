import { readFileSync, globSync } from 'node:fs'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { DUREE_MAINTIEN_MS, HoldButton, type HoldButtonProps } from './HoldButton'
import { MotionProvider } from './MotionProvider'
import * as mouvement from './mouvement'

const LIBELLE = 'Maintiens pour supprimer'
const REUSSITE = 'Supprimé'
const ARME = 'Appuie encore pour confirmer'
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
    expect(annonce()).toHaveTextContent('C’est fait')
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

  it('relâché à 1 500 ms : rien n’est appelé, même longtemps après ; le bouton est armé, puis se désarme', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(1500)
    await user.pointer({ keys: '[/MouseLeft]' })
    expect(onHold).not.toHaveBeenCalled()
    expect(bouton()).toHaveAccessibleName(ARME)
    expect(bouton()).not.toHaveAttribute('data-tenu')
    avance(10_000)
    expect(onHold).not.toHaveBeenCalled()
    expect(bouton()).toHaveAccessibleName(LIBELLE)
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
    expect(annonce()).toHaveTextContent('Relâché : rien n’a été fait')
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

  it('un clic sans maintien ne confirme pas d’emblée', async () => {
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
    expect(annonce()).toHaveTextContent('C’est fait')
  })
})

describe('HoldButton : le doigt encore posé quand l’écran change', () => {
  const SUIVANT = 'Télécharger mes données'

  /** Le geste mène ailleurs : ce qui prend la place du bouton est sous le doigt qui le tient encore. */
  function EcranQuiChange({ auClicSuivant }: { auClicSuivant: () => void }) {
    const [parti, setParti] = useState(false)
    if (parti) return <button onClick={auClicSuivant}>{SUIVANT}</button>
    return <HoldButton onHold={() => setParti(true)} label={LIBELLE} doneLabel={REUSSITE} preuveFaite />
  }

  function maintientJusquauBout() {
    const auClicSuivant = vi.fn<() => void>()
    render(
      <MotionProvider reduit={false}>
        <EcranQuiChange auClicSuivant={auClicSuivant} />
      </MotionProvider>,
    )
    fireEvent.pointerDown(bouton(), { button: 0, isPrimary: true })
    avance(DUREE_MAINTIEN_MS)
    const suivant = screen.getByRole('button', { name: SUIVANT })
    // Comme au navigateur : le doigt levé, `pointerup` puis `click` vont à ce qui est sous lui.
    fireEvent.pointerUp(suivant, { button: 0, isPrimary: true })
    fireEvent.click(suivant)
    return { auClicSuivant, suivant }
  }

  it('le relâchement n’active pas ce qui a pris la place du bouton', () => {
    const { auClicSuivant } = maintientJusquauBout()
    expect(auClicSuivant).not.toHaveBeenCalled()
  })

  it('un nouvel appui, aussitôt après, compte', async () => {
    const { auClicSuivant, suivant } = maintientJusquauBout()
    await configure().click(suivant)
    expect(auClicSuivant).toHaveBeenCalledTimes(1)
  })

  it('un clic seul (lecteur d’écran) compte, le doigt encore posé comme 0,5 s après l’avoir levé', () => {
    const auClicSuivant = vi.fn<() => void>()
    render(
      <MotionProvider reduit={false}>
        <EcranQuiChange auClicSuivant={auClicSuivant} />
      </MotionProvider>,
    )
    fireEvent.pointerDown(bouton(), { button: 0, isPrimary: true })
    avance(DUREE_MAINTIEN_MS)
    const suivant = screen.getByRole('button', { name: SUIVANT })
    fireEvent.click(suivant)
    expect(auClicSuivant).toHaveBeenCalledTimes(1)
    fireEvent.pointerUp(suivant, { button: 0, isPrimary: true })
    avance(500)
    fireEvent.click(suivant)
    expect(auClicSuivant).toHaveBeenCalledTimes(2)
  })

  it('un appui bref, ou un maintien relâché avant la fin, ne retient aucun clic', () => {
    const auClic = vi.fn<() => void>()
    render(
      <MotionProvider reduit={false}>
        <HoldButton onHold={vi.fn<() => void>()} label={LIBELLE} doneLabel={REUSSITE} preuveFaite />
        <button onClick={auClic}>{SUIVANT}</button>
      </MotionProvider>,
    )
    const maintien = screen.getByRole('button', { name: LIBELLE })
    fireEvent.pointerDown(maintien, { button: 0, isPrimary: true })
    avance(1500)
    fireEvent.pointerUp(maintien, { button: 0, isPrimary: true })
    fireEvent.click(screen.getByRole('button', { name: SUIVANT }))
    expect(auClic).toHaveBeenCalledTimes(1)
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
    expect(annonce()).toHaveTextContent('C’est fait')
  })

  it('une touche relâchée à 1 500 ms n’appelle rien : elle arme le bouton', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.tab()
    await user.keyboard('{ >}')
    avance(1500)
    await user.keyboard('{/ }')
    avance(10_000)
    expect(onHold).not.toHaveBeenCalled()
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
    expect(annonce()).toHaveTextContent('Relâché : rien n’a été fait')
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
    expect(bouton()).toHaveAccessibleName('Confirme ton identité d’abord')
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
    expect(annonce()).toHaveTextContent('Confirme ton identité d’abord')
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
    expect(annonce()).toHaveTextContent('Relâché : rien n’a été fait')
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

describe('HoldButton : le geste en cours (`occupe`)', () => {
  it('occupé après le maintien : la réussite reste dite, le bouton est en pause et ne repart pas', async () => {
    const user = configure()
    const { onHold, remonte } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    await user.pointer({ keys: '[/MouseLeft]' })
    remonte({ occupe: true })
    expect(bouton()).toHaveAccessibleName(REUSSITE)
    expect(bouton()).toHaveAttribute('data-abouti')
    expect(bouton()).toHaveAttribute('aria-disabled', 'true')
    expect(annonce()).toHaveTextContent('C’est fait')
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(5000)
    await user.pointer({ keys: '[/MouseLeft]' })
    fireEvent.click(bouton())
    avance(700)
    fireEvent.click(bouton())
    expect(onHold).toHaveBeenCalledTimes(1)
    expect(bouton()).toHaveAccessibleName(REUSSITE)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('le geste échoué (plus occupé) : le bouton revient au repos et se maintient de nouveau', async () => {
    const user = configure()
    const { onHold, remonte } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    await user.pointer({ keys: '[/MouseLeft]' })
    remonte({ occupe: true })
    remonte({ occupe: false })
    expect(bouton()).toHaveAccessibleName(LIBELLE)
    expect(bouton()).not.toHaveAttribute('data-abouti')
    expect(bouton()).not.toHaveAttribute('aria-disabled')
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    expect(onHold).toHaveBeenCalledTimes(2)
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

describe('HoldButton : l’alternative sans maintien (deux appuis brefs)', () => {
  const appuiBref = (user: ReturnType<typeof configure>) => user.pointer({ keys: '[MouseLeft]', target: bouton() })

  it('un appui bref arme : le libellé et la région disent la même phrase, rien n’est appelé', async () => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    expect(onHold).not.toHaveBeenCalled()
    expect(bouton()).toHaveAccessibleName(ARME)
    expect(annonce()).toHaveTextContent(ARME)
    expect(bouton()).toHaveAttribute('data-arme')
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('un second appui bref à 700 ms confirme, une seule fois, et le bouton revient au repos', async () => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    avance(700)
    await appuiBref(user)
    expect(onHold).toHaveBeenCalledTimes(1)
    expect(bouton()).toHaveAccessibleName(REUSSITE)
    expect(bouton()).toHaveAttribute('data-abouti')
    expect(bouton()).not.toHaveAttribute('data-arme')
    expect(annonce()).toHaveTextContent('C’est fait')
    avance(10_000)
    expect(onHold).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('un second appui à 300 ms est un double clic accidentel : rien n’est appelé et le bouton reste armé', async () => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    avance(300)
    await appuiBref(user)
    expect(onHold).not.toHaveBeenCalled()
    expect(bouton()).toHaveAccessibleName(ARME)
    avance(400)
    await appuiBref(user)
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it.each([
    [599, 0],
    [600, 1],
    [4999, 1],
    [5000, 0],
  ])('le second appui à %i ms appelle %i fois (de 0,6 s inclus à 5 s exclu)', async (delai, appels) => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    avance(delai)
    await appuiBref(user)
    expect(onHold).toHaveBeenCalledTimes(appels)
  })

  it('sans second appui en 5 s, le bouton se désarme : le libellé d’origine revient et la région se vide', async () => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    avance(4999)
    expect(bouton()).toHaveAccessibleName(ARME)
    avance(1)
    expect(bouton()).toHaveAccessibleName(LIBELLE)
    expect(bouton()).not.toHaveAttribute('data-arme')
    expect(annonce()).toBeEmptyDOMElement()
    avance(1000)
    await appuiBref(user)
    expect(onHold).not.toHaveBeenCalled()
    expect(annonce()).toHaveTextContent(ARME)
  })

  it('un clic seul (lecteur d’écran, commande vocale) arme, puis un second clic à 700 ms confirme', () => {
    const { onHold } = monte()
    fireEvent.click(bouton())
    expect(bouton()).toHaveAccessibleName(ARME)
    avance(300)
    fireEvent.click(bouton())
    expect(onHold).not.toHaveBeenCalled()
    avance(400)
    fireEvent.click(bouton())
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it('le clic qui suit un appui du pointeur n’est pas compté deux fois', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.click(bouton())
    avance(700)
    await user.click(bouton())
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it('un appui annulé (le pointeur sort) ne fait pas ignorer le clic seul qui suit', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    await user.pointer({ target: document.body })
    fireEvent.click(bouton())
    expect(bouton()).toHaveAccessibleName(ARME)
    avance(700)
    fireEvent.click(bouton())
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['Espace', '{ }'],
    ['Entrée', '{Enter}'],
  ])('%s, appui bref : arme, puis un second appui à 700 ms confirme', async (_nom, touche) => {
    const user = configure()
    const { onHold } = monte()
    await user.tab()
    await user.keyboard(touche)
    expect(bouton()).toHaveAccessibleName(ARME)
    expect(annonce()).toHaveTextContent(ARME)
    avance(700)
    await user.keyboard(touche)
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it('le maintien de 2 s confirme toujours d’un coup, armé ou non, et laisse le bouton désarmé', async () => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    avance(100)
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(2000)
    await user.pointer({ keys: '[/MouseLeft]' })
    expect(onHold).toHaveBeenCalledTimes(1)
    expect(bouton()).not.toHaveAttribute('data-arme')
    avance(1000)
    await appuiBref(user)
    expect(onHold).toHaveBeenCalledTimes(1)
    expect(bouton()).toHaveAccessibleName(ARME)
  })

  it('armé, un maintien relâché à 1 500 ms après 0,6 s confirme (c’est le second appui, un peu long)', async () => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    avance(700)
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(1500)
    await user.pointer({ keys: '[/MouseLeft]' })
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['Échap', () => fireEvent.keyDown(bouton(), { key: 'Escape' })],
    ['perdre le focus', () => act(() => bouton().blur())],
  ])('%s désarme le bouton armé', async (_nom, geste) => {
    const user = configure()
    const { onHold } = monte()
    await user.tab()
    await user.keyboard('{ }')
    expect(bouton()).toHaveAccessibleName(ARME)
    geste()
    expect(bouton()).toHaveAccessibleName(LIBELLE)
    avance(1000)
    await user.keyboard('{ }')
    expect(onHold).not.toHaveBeenCalled()
  })

  it('sans preuve d’identité, ni un appui bref ni un clic n’arment ni ne confirment', async () => {
    const user = configure()
    const { onHold } = monte({ preuveFaite: false })
    await appuiBref(user)
    avance(700)
    await appuiBref(user)
    fireEvent.click(bouton())
    avance(700)
    fireEvent.click(bouton())
    expect(onHold).not.toHaveBeenCalled()
    expect(bouton()).not.toHaveAttribute('data-arme')
    expect(annonce()).toHaveTextContent('Confirme ton identité d’abord')
  })

  it('une preuve qui tombe pendant que le bouton est armé le désarme', async () => {
    const user = configure()
    const { onHold, remonte } = monte()
    await appuiBref(user)
    remonte({ preuveFaite: false })
    remonte({ preuveFaite: true })
    expect(bouton()).toHaveAccessibleName(LIBELLE)
    avance(700)
    await appuiBref(user)
    expect(onHold).not.toHaveBeenCalled()
  })

  it('le démontage pendant que le bouton est armé ne laisse aucun minuteur et n’appelle rien', async () => {
    const user = configure()
    const { onHold, unmount } = monte()
    await appuiBref(user)
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
    avance(10_000)
    expect(onHold).not.toHaveBeenCalled()
  })

  it('un second appui trop rapide (double clic) laisse la région sur la phrase d’armement, non sur « Continue de maintenir »', async () => {
    const user = configure()
    monte()
    await appuiBref(user)
    avance(200)
    await appuiBref(user)
    expect(bouton()).toHaveAccessibleName(ARME)
    expect(annonce()).toHaveTextContent(ARME)
  })

  it('l’armement se compte depuis le relâchement : un maintien de 1,5 s puis un appui aussitôt ne confirme pas', async () => {
    const user = configure()
    const { onHold } = monte()
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(1500)
    await user.pointer({ keys: '[/MouseLeft]' })
    avance(100)
    await appuiBref(user)
    expect(onHold).not.toHaveBeenCalled()
  })

  it('un second appui COMMENCÉ avant 0,6 s ne confirme pas, même relâché après : c’est le début de l’appui qui compte', async () => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    avance(200)
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(800)
    await user.pointer({ keys: '[/MouseLeft]' })
    expect(onHold).not.toHaveBeenCalled()
  })

  it('un clic seul qui arrive longtemps après une confirmation au pointeur arme de nouveau, sans contredire le libellé', async () => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    avance(700)
    await appuiBref(user)
    expect(bouton()).toHaveAccessibleName(REUSSITE)
    avance(600)
    fireEvent.click(bouton())
    expect(bouton()).toHaveAccessibleName(ARME)
    expect(bouton()).not.toHaveAttribute('data-abouti')
    expect(annonce()).toHaveTextContent(ARME)
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it('le délai de 0,6 s suit les minuteurs, pas l’horloge du système : un saut d’horloge ne le fausse pas', async () => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    vi.setSystemTime(Date.now() + 3_600_000)
    avance(50)
    await appuiBref(user)
    expect(onHold).not.toHaveBeenCalled()
  })

  it('l’armement qui expire en plein maintien ne vide pas la région', async () => {
    const user = configure()
    const { onHold } = monte()
    await appuiBref(user)
    avance(4500)
    await user.pointer({ keys: '[MouseLeft>]', target: bouton() })
    avance(500)
    expect(annonce()).toHaveTextContent('Continue de maintenir')
    avance(1500)
    expect(onHold).toHaveBeenCalledTimes(1)
  })

  it('une preuve qui tombe puis revient désarme et vide la région : le prochain armement est annoncé', async () => {
    const user = configure()
    const { remonte } = monte()
    await appuiBref(user)
    remonte({ preuveFaite: false })
    remonte({ preuveFaite: true })
    expect(annonce()).toBeEmptyDOMElement()
    await appuiBref(user)
    expect(annonce()).toHaveTextContent(ARME)
  })

  it('n’a aucune violation axe une fois armé', async () => {
    const user = configure()
    const { container } = monte()
    await appuiBref(user)
    vi.useRealTimers()
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('HoldButton : l’état figé du banc', () => {
  it.each([
    ['tenu', 'data-tenu', LIBELLE],
    ['arme', 'data-arme', ARME],
    ['abouti', 'data-abouti', REUSSITE],
  ] as const)('`forceEtat="%s"` montre cet état sans interaction ni minuteur', (etat, attribut, nom) => {
    const { onHold } = monte({ forceEtat: etat })
    expect(bouton()).toHaveAttribute(attribut)
    expect(bouton()).toHaveAccessibleName(nom)
    expect(vi.getTimerCount()).toBe(0)
    avance(10_000)
    expect(onHold).not.toHaveBeenCalled()
    expect(bouton()).toHaveAttribute(attribut)
  })

  it('l’état figé « tenu » est à mi-course : le voile est à 50 %', () => {
    monte({ forceEtat: 'tenu' })
    expect(bouton().querySelector('.voile')).toHaveStyle({ width: '50%' })
  })

  it('aucun fichier hors du banc et des tests ne fige un état', () => {
    const fichiers = globSync('src/**/*.{ts,tsx}').filter((f) => !f.startsWith('src/banc/') && !/\.test\.tsx?$/.test(f) && !f.endsWith('HoldButton.tsx'))
    const fautifs = fichiers.filter((f) => readFileSync(f, 'utf8').includes('forceEtat'))
    expect(fautifs).toEqual([])
  })
})
