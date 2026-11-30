import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { code } from '../textes/code'
import { CodeCells, type CodeCellsProps } from './CodeCells'
import { MotionProvider } from './MotionProvider'
import * as mouvement from './mouvement'

const LIBELLE = 'Ton code'

const rend = (props: Partial<CodeCellsProps> = {}, reduit = false) =>
  render(<MotionProvider reduit={reduit}><CodeCells label={LIBELLE} {...props} /></MotionProvider>)
const champ = () => screen.getByLabelText(LIBELLE)
/** Les chiffres que les cases montrent, dans l'ordre (une case vide vaut ''). */
const cases = (conteneur: HTMLElement) => [...conteneur.querySelectorAll('.cases > i')].map((c) => c.textContent)

describe('CodeCells', () => {
  it('est UN champ réel : numérique, libellé, `one-time-code`, sans `maxLength`', () => {
    rend()
    const saisie = screen.getByRole('textbox', { name: LIBELLE })
    expect(saisie).toBe(champ())
    expect(saisie).toHaveAttribute('inputmode', 'numeric')
    expect(saisie).toHaveAttribute('autocomplete', 'one-time-code')
    expect(saisie).not.toHaveAttribute('maxlength')
    expect(document.querySelectorAll('input')).toHaveLength(1)
  })

  it('pose le champ dans `.cases-champ`, frère des cases : il n’en devient pas un septième élément', () => {
    const { container } = rend()
    const cadre = container.querySelector('.cases-champ')!
    expect(cadre).toContainElement(champ())
    expect(container.querySelector('.cases')!.parentElement).toBe(cadre)
    expect(container.querySelector('.cases')).not.toContainElement(champ())
    expect(container.querySelectorAll('.cases > *')).toHaveLength(6)
  })

  it('cache les six cases aux lecteurs d’écran : elles ne font que montrer ce que le champ contient', () => {
    const { container } = rend()
    expect(container.querySelector('.cases')).toHaveAttribute('aria-hidden', 'true')
  })

  it('saisie de 3 chiffres : trois cases pleines, trois vides', async () => {
    const user = userEvent.setup()
    const { container } = rend()
    await user.type(champ(), '482')
    expect(cases(container)).toEqual(['4', '8', '2', '', '', ''])
    expect(champ()).toHaveValue('482')
  })

  it('le retour arrière vide la dernière case', async () => {
    const user = userEvent.setup()
    const { container } = rend()
    await user.type(champ(), '482{Backspace}')
    expect(cases(container)).toEqual(['4', '8', '', '', '', ''])
  })

  it('ignore le 7e chiffre', async () => {
    const user = userEvent.setup()
    const { container } = rend()
    await user.type(champ(), '4829137')
    expect(cases(container)).toEqual(['4', '8', '2', '9', '1', '3'])
    expect(champ()).toHaveValue('482913')
  })

  it('ignore les lettres', async () => {
    const user = userEvent.setup()
    const { container } = rend()
    await user.type(champ(), '4a8b2')
    expect(cases(container)).toEqual(['4', '8', '2', '', '', ''])
    expect(champ()).toHaveValue('482')
  })

  it.each(['482 913', '482-913'])('colle « %s » dans le champ du composant : les six chiffres, non « 48291 » (pas de `maxLength`)', async (collage) => {
    const user = userEvent.setup()
    const { container } = rend()
    await user.click(champ())
    await user.paste(collage)
    expect(cases(container)).toEqual(['4', '8', '2', '9', '1', '3'])
    expect(champ()).toHaveValue('482913')
  })

  it('un collage sans chiffre laisse le champ vide', async () => {
    const user = userEvent.setup()
    const { container } = rend()
    await user.click(champ())
    await user.paste('abc')
    expect(champ()).toHaveValue('')
    expect(cases(container)).toEqual(['', '', '', '', '', ''])
  })

  it('accepte un code de départ, nettoyé, sans prévenir personne', () => {
    const onComplete = vi.fn<(code: string) => void>()
    const onChange = vi.fn<(code: string) => void>()
    const { container } = rend({ defaultValue: '482 913', onComplete, onChange })
    expect(cases(container)).toEqual(['4', '8', '2', '9', '1', '3'])
    expect(onComplete).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('suit la longueur demandée', async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn<(code: string) => void>()
    const { container } = rend({ longueur: 4, onComplete })
    expect(cases(container)).toHaveLength(4)
    await user.type(champ(), '12345')
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('1234')
  })

  describe('onComplete', () => {
    it('part une seule fois, à la 6e saisie, avec le code', async () => {
      const user = userEvent.setup()
      const onComplete = vi.fn<(code: string) => void>()
      rend({ onComplete })
      await user.type(champ(), '48291')
      expect(onComplete).not.toHaveBeenCalled()
      await user.type(champ(), '3')
      expect(onComplete).toHaveBeenCalledExactlyOnceWith('482913')
    })

    it('ne repart pas quand on retape : un 7e chiffre ou un collage identique ne change pas le code', async () => {
      const user = userEvent.setup()
      const onComplete = vi.fn<(code: string) => void>()
      rend({ onComplete })
      await user.type(champ(), '482913')
      await user.type(champ(), '7')
      await user.paste('482913')
      expect(onComplete).toHaveBeenCalledTimes(1)
    })

    it('repart pour un autre code complet : on efface un chiffre et on en tape un autre', async () => {
      const user = userEvent.setup()
      const onComplete = vi.fn<(code: string) => void>()
      rend({ onComplete })
      await user.type(champ(), '482913{Backspace}7')
      expect(onComplete.mock.calls).toEqual([['482913'], ['482917']])
    })

    it('un collage remplace le code, même complet : le bon code collé après un faux est pris', async () => {
      const user = userEvent.setup()
      const onComplete = vi.fn<(code: string) => void>()
      const { container } = rend({ onComplete, defaultValue: '135790' })
      await user.click(champ())
      await user.paste('482 913')
      expect(cases(container)).toEqual(['4', '8', '2', '9', '1', '3'])
      expect(onComplete).toHaveBeenCalledExactlyOnceWith('482913')
    })

    it('un collage sans chiffre ne vide pas le code', async () => {
      const user = userEvent.setup()
      const { container } = rend({ defaultValue: '482' })
      await user.click(champ())
      await user.paste('abc')
      expect(cases(container)).toEqual(['4', '8', '2', '', '', ''])
    })

    it('part pour un collage de six chiffres, une seule fois', async () => {
      const user = userEvent.setup()
      const onComplete = vi.fn<(code: string) => void>()
      rend({ onComplete })
      await user.click(champ())
      await user.paste('482 913')
      expect(onComplete).toHaveBeenCalledExactlyOnceWith('482913')
    })

    it('ne part pas pour des lettres, ni pour un code court', async () => {
      const user = userEvent.setup()
      const onComplete = vi.fn<(code: string) => void>()
      rend({ onComplete })
      await user.type(champ(), 'abcdef')
      await user.type(champ(), '12345')
      expect(onComplete).not.toHaveBeenCalled()
    })

    it('part une seule fois en mode strict de React', async () => {
      const user = userEvent.setup()
      const onComplete = vi.fn<(code: string) => void>()
      render(<StrictMode><MotionProvider><CodeCells label={LIBELLE} onComplete={onComplete} /></MotionProvider></StrictMode>)
      await user.type(champ(), '482913')
      expect(onComplete).toHaveBeenCalledTimes(1)
    })
  })

  it('`onChange` reçoit le code nettoyé, à chaque changement, et rien quand rien ne change', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn<(code: string) => void>()
    rend({ onChange })
    await user.type(champ(), '4a8')
    expect(onChange.mock.calls).toEqual([['4'], ['48']])
  })

  describe('états', () => {
    it('`saisie` : pas de message, pas d’erreur', () => {
      const { container } = rend()
      expect(container.querySelector('.cases')).toHaveAttribute('data-etat', 'saisie')
      expect(champ()).not.toHaveAttribute('aria-invalid')
      expect(champ()).not.toHaveAccessibleDescription()
      expect(screen.getByRole('status')).toBeEmptyDOMElement()
    })

    it('`juste` : une coche et « Code bon », jamais la couleur seule', () => {
      const { container } = rend({ etat: 'juste', defaultValue: '482913' })
      expect(container.querySelector('.cases')).toHaveAttribute('data-etat', 'juste')
      const message = screen.getByRole('status')
      expect(message).toHaveTextContent(code.juste)
      expect(message.querySelector('svg')).not.toBeNull()
      expect(message.querySelector('svg path')).toHaveAttribute('d', 'M5 12.5l4.5 4.5L19 7.5')
      expect(champ()).not.toHaveAttribute('aria-invalid')
      expect(champ()).toHaveAccessibleDescription(code.juste)
    })

    it('`faux` : `aria-invalid`, une croix et le message, relié au champ et annoncé', () => {
      const { container } = rend({ etat: 'faux', defaultValue: '135790' })
      expect(container.querySelector('.cases')).toHaveAttribute('data-etat', 'faux')
      expect(champ()).toHaveAttribute('aria-invalid', 'true')
      const message = screen.getByRole('status')
      expect(message).toHaveTextContent(code.faux)
      expect(message.querySelector('svg path')).toHaveAttribute('d', 'M6 6l12 12M18 6L6 18')
      expect(champ()).toHaveAccessibleDescription(code.faux)
    })

    it('le message d’un code faux arrive dans la région `status` qui existait déjà, vide : c’est ce qui la fait annoncer', () => {
      const { rerender } = render(<MotionProvider><CodeCells label={LIBELLE} /></MotionProvider>)
      const region = screen.getByRole('status')
      rerender(<MotionProvider><CodeCells label={LIBELLE} etat="faux" /></MotionProvider>)
      expect(screen.getByRole('status')).toBe(region)
      expect(region).toHaveTextContent(code.faux)
    })

    it('un état qui revient à `saisie` retire l’erreur et le message', () => {
      const { rerender } = render(<MotionProvider><CodeCells label={LIBELLE} etat="faux" /></MotionProvider>)
      rerender(<MotionProvider><CodeCells label={LIBELLE} etat="saisie" /></MotionProvider>)
      expect(champ()).not.toHaveAttribute('aria-invalid')
      expect(screen.getByRole('status')).toBeEmptyDOMElement()
    })

    it('un état inconnu (appelant en JavaScript) vaut `saisie`', () => {
      const { container } = rend({ etat: 'inconnu' as never })
      expect(container.querySelector('.cases')).toHaveAttribute('data-etat', 'saisie')
    })

    it('un faux remplacé par un autre faux remonte les cases : le tremblement repart (le même `animate` ne le relancerait pas)', async () => {
      const user = userEvent.setup()
      const { container } = rend({ etat: 'faux', defaultValue: '135790' })
      const avant = container.querySelector('.cases')
      await user.type(champ(), '{Backspace}1')
      expect(container.querySelector('.cases')).not.toBe(avant)
    })

    it('demande à la politique de mouvement si le code est faux, et la préférence du fournisseur', () => {
      const variantes = vi.spyOn(mouvement, 'variantesTremblement')
      rend({ etat: 'faux' }, true)
      expect(variantes).toHaveBeenCalledWith(true, true)
      variantes.mockClear()
      rend({ etat: 'saisie' }, false)
      expect(variantes).toHaveBeenCalledWith(false, false)
      variantes.mockRestore()
    })
  })

  it('un parent qui juge le code passe de `saisie` à `faux` puis revient à `saisie` dès que la personne corrige', async () => {
    const user = userEvent.setup()
    function Parent() {
      const [etat, setEtat] = useState<'saisie' | 'faux'>('saisie')
      return <CodeCells label={LIBELLE} etat={etat} onChange={() => setEtat('saisie')} onComplete={() => setEtat('faux')} />
    }
    render(<MotionProvider><Parent /></MotionProvider>)
    await user.type(champ(), '135790')
    expect(champ()).toHaveAttribute('aria-invalid', 'true')
    await user.type(champ(), '{Backspace}')
    expect(champ()).not.toHaveAttribute('aria-invalid')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('laisse passer `className` au conteneur, `autoFocus`, `disabled` et `name` au champ', () => {
    const { container } = rend({ className: 'mt-4', autoFocus: true, disabled: true, name: 'code' })
    expect(container.firstElementChild).toHaveClass('cases-code', 'mt-4')
    expect(champ()).toHaveAttribute('name', 'code')
    expect(champ()).toBeDisabled()
  })

  it('garde ce qui fait le composant : le type de champ, `maxLength` et l’autocomplétion ne se changent pas', () => {
    // @ts-expect-error un appelant ne change ni le mode de saisie, ni le type, ni la longueur du champ
    rend({ inputMode: 'text', type: 'password', maxLength: 3, autoComplete: 'off', pattern: 'x' })
    expect(champ()).toHaveAttribute('inputmode', 'numeric')
    expect(champ()).toHaveAttribute('autocomplete', 'one-time-code')
    expect(champ()).not.toHaveAttribute('maxlength')
    expect(champ()).not.toHaveAttribute('type', 'password')
    expect(champ()).not.toHaveAttribute('pattern')
  })

  it('retire à l’exécution les `aria-*` et le `style` d’un appelant en JavaScript : le nom vient du libellé', () => {
    const intrus = { 'aria-label': 'Autre nom', 'aria-describedby': 'ailleurs', style: { color: 'red' } } as object
    rend(intrus)
    expect(champ()).toHaveAccessibleName(LIBELLE)
    expect(champ()).not.toHaveAttribute('aria-describedby', 'ailleurs')
    expect(champ()).not.toHaveAttribute('style')
  })

  it('refuse une longueur invalide et un libellé vide', () => {
    const erreur = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => rend({ longueur: 0 })).toThrow(RangeError)
    expect(() => rend({ label: ' ' })).toThrow(RangeError)
    erreur.mockRestore()
  })

  it('le nom accessible vient du libellé, relié par `for`', () => {
    rend()
    expect(screen.getByText(LIBELLE).tagName).toBe('LABEL')
    expect(within(document.body).getByRole('textbox')).toHaveAccessibleName(LIBELLE)
  })

  it('le focus se prend au clavier : une tabulation y arrive, une saisie sans clic marche', async () => {
    const user = userEvent.setup()
    const { container } = rend()
    await user.tab()
    expect(champ()).toHaveFocus()
    await user.keyboard('482')
    expect(cases(container)).toEqual(['4', '8', '2', '', '', ''])
  })

  it('un changement d’événement brut est nettoyé lui aussi (pilote vocal, autoremplissage)', () => {
    const { container } = rend()
    fireEvent.change(champ(), { target: { value: '48 29-13' } })
    expect(cases(container)).toEqual(['4', '8', '2', '9', '1', '3'])
  })

  it.each([
    ['saisie', 'saisie'],
    ['juste', 'juste'],
    ['faux', 'faux'],
  ] as const)('n’a aucune violation axe (%s)', async (_nom, etat) => {
    const { container } = rend({ etat, defaultValue: etat === 'saisie' ? '482' : '482913' })
    expect(await verifieAxe(container)).toEqual([])
  })
})
