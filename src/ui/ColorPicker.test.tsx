import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { ColorPicker, type ColorPickerProps } from './ColorPicker'
import type { MemberTone } from './memberTone'

const showPicker = (props: Partial<ColorPickerProps> = {}) => {
  const onChoose = vi.fn<(tone: MemberTone) => void>()
  const view = render(<ColorPicker legend="La couleur de Sam" chosen="jaune" takenBy={{ menthe: 'Léa' }} onChoose={onChoose} {...props} />)
  const group = screen.getByRole('group', { name: 'La couleur de Sam' })
  return { ...view, onChoose, group, swatch: (name: string) => within(group).getByRole('button', { name }) }
}

describe('ColorPicker', () => {
  it('montre les six couleurs dans l’ordre des places, la choisie pressée et cochée, chacune dans son jeton', () => {
    const { group, swatch } = showPicker()

    const swatches = within(group).getAllByRole('button')
    expect(swatches.map((button) => button.getAttribute('aria-label'))).toEqual(['Jaune', 'Menthe, celle de Léa', 'Ciel', 'Rose', 'Orange', 'Lilas'])
    expect(swatches.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false', 'false'])
    expect(swatches.map((button) => [...button.classList].find((name) => name.startsWith('bg-')))).toEqual(['bg-jaune', 'bg-menthe', 'bg-ciel', 'bg-rose', 'bg-orange', 'bg-lilas'])
    expect(swatch('Jaune').querySelector('svg')).not.toBeNull()
    expect(swatch('Ciel').querySelector('svg')).toBeNull()
  })

  it('sans couleur choisie (une place hors du contrat), aucune n’est pressée', () => {
    const { group } = showPicker({ chosen: undefined })
    expect(within(group).getAllByRole('button').filter((button) => button.getAttribute('aria-pressed') === 'true')).toEqual([])
  })

  it('une couleur prise par un autre est grisée, dit à qui elle est, et ne se choisit pas ; la sienne non plus', async () => {
    const user = userEvent.setup()
    const { swatch, onChoose } = showPicker()

    expect(swatch('Menthe, celle de Léa')).toHaveAttribute('aria-disabled', 'true')
    await user.click(swatch('Menthe, celle de Léa'))
    await user.click(swatch('Jaune'))
    expect(onChoose).not.toHaveBeenCalled()
  })

  it('se choisit au clavier : Tab parcourt les six pastilles, prise comprise, Entrée et Espace choisissent une couleur libre', async () => {
    const user = userEvent.setup()
    const { swatch, onChoose } = showPicker()

    await user.tab()
    expect(swatch('Jaune')).toHaveFocus()
    await user.tab()
    // Grisée mais au clavier : son nom dit à qui elle est, un lecteur d'écran doit pouvoir l'atteindre.
    expect(swatch('Menthe, celle de Léa')).toHaveFocus()
    await user.tab()
    await user.keyboard('{Enter}')
    await user.tab()
    await user.keyboard(' ')
    expect(onChoose.mock.calls).toEqual([['ciel'], ['rose']])
  })

  it('la couleur demandée sans réponse encore est occupée, les autres non', () => {
    const { group, swatch } = showPicker({ pending: 'orange' })
    expect(swatch('Orange')).toHaveAttribute('aria-busy', 'true')
    expect(within(group).getAllByRole('button').filter((button) => button.hasAttribute('aria-busy'))).toHaveLength(1)
  })

  it('ouvert par un toucher, il porte le focus sur la couleur choisie ; sinon il ne le prend pas', () => {
    const { swatch, unmount } = showPicker({ focusChosen: true })
    expect(swatch('Jaune')).toHaveFocus()
    unmount()

    showPicker()
    expect(document.body).toHaveFocus()
  })

  it('dit sous les pastilles ce que l’écran lui donne, dans son groupe', () => {
    const { group } = showPicker({ children: <p role="alert">Pas de réseau.</p> })
    expect(within(group).getByRole('alert')).toHaveTextContent('Pas de réseau.')
  })

  it('passe axe', async () => {
    const { container } = showPicker({ pending: 'ciel' })
    expect(await verifieAxe(container)).toEqual([])
  })
})
