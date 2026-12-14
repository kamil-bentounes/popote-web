import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { Switch, type SwitchProps } from './Switch'

const showSwitch = (props: Partial<SwitchProps> = {}) => {
  const onToggle = vi.fn<(checked: boolean) => void>()
  const onCancel = vi.fn<() => void>()
  const view = render(<Switch label="Frigo" description="Le curry a froid." checked={false} onToggle={onToggle} onCancel={onCancel} {...props} />)
  return { ...view, onToggle, onCancel, control: screen.getByRole('switch', { name: 'Frigo' }) }
}

describe('Switch', () => {
  it('dit son nom, son état et sa description', () => {
    const { control } = showSwitch({ checked: true })
    expect(control).toBeChecked()
    expect(control).toHaveAccessibleDescription('Le curry a froid.')
  })

  it.each([
    [false, true],
    [true, false],
  ])('éteint à %s, un appui demande %s sans changer d’état : il attend la réponse de l’API', async (checked, asked) => {
    const user = userEvent.setup()
    const { control, onToggle } = showSwitch({ checked })
    await user.click(control)
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(asked)
    expect(control).toHaveAttribute('aria-checked', String(checked))
  })

  it('se règle au clavier : Tab l’atteint, Espace et Entrée le basculent', async () => {
    const user = userEvent.setup()
    const { control, onToggle } = showSwitch()
    await user.tab()
    expect(control).toHaveFocus()
    await user.keyboard(' ')
    await user.keyboard('{Enter}')
    expect(onToggle).toHaveBeenCalledTimes(2)
  })

  it('le libellé touché bascule aussi l’interrupteur', async () => {
    const user = userEvent.setup()
    const { onToggle } = showSwitch()
    await user.click(screen.getByText('Frigo'))
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('un double appui ne demande qu’une fois : son second clic n’est pas une autre demande', async () => {
    const user = userEvent.setup()
    const { control, onToggle } = showSwitch()
    await user.dblClick(control)
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(true)
  })

  describe('en attente', () => {
    it('dit « En attente. » dans une région status et l’interrupteur le porte dans sa description', () => {
      const { control } = showSwitch({ pending: true })
      expect(screen.getByRole('status')).toHaveTextContent('En attente.')
      expect(control).toHaveAccessibleDescription('Le curry a froid. En attente.')
      expect(control).toHaveAttribute('aria-disabled', 'true')
    })

    it('deux appuis de suite ne font qu’une écriture : le second ne demande rien', async () => {
      const user = userEvent.setup()
      const { control, onToggle, rerender, onCancel } = showSwitch()
      await user.click(control)
      rerender(<Switch label="Frigo" description="Le curry a froid." checked={false} pending onToggle={onToggle} onCancel={onCancel} />)
      await user.click(control)
      await user.keyboard(' ')
      expect(onToggle).toHaveBeenCalledOnce()
    })

    it('garde le focus sur l’interrupteur (désactivé à l’œil, jamais retiré du clavier)', async () => {
      const user = userEvent.setup()
      const { control, onToggle, onCancel, rerender } = showSwitch()
      await user.click(control)
      rerender(<Switch label="Frigo" checked={false} pending onToggle={onToggle} onCancel={onCancel} />)
      expect(control).toHaveFocus()
      expect(control).toBeEnabled()
    })

    it('« Annuler » appelle l’annulation et rend le focus à l’interrupteur', async () => {
      const user = userEvent.setup()
      const { control, onCancel, onToggle, rerender } = showSwitch({ pending: true })
      await user.click(screen.getByRole('button', { name: 'Annuler' }))
      expect(onCancel).toHaveBeenCalledOnce()
      rerender(<Switch label="Frigo" checked={false} onToggle={onToggle} onCancel={onCancel} />)
      expect(control).toHaveFocus()
      expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
    })

    it('au repos, la région status est là et vide : « En attente. » s’y annonce en arrivant', () => {
      showSwitch()
      expect(screen.getByRole('status')).toBeEmptyDOMElement()
    })

    it('sans annulation possible, il attend sans offrir « Annuler »', () => {
      showSwitch({ pending: true, onCancel: undefined })
      expect(screen.getByRole('status')).toHaveTextContent('En attente.')
      expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
    })
  })

  it('désactivé, il sort du clavier, ne demande rien et n’offre pas « Annuler »', async () => {
    const user = userEvent.setup()
    const { control, onToggle } = showSwitch({ disabled: true, pending: true })
    expect(control).toBeDisabled()
    await user.click(control)
    await user.tab()
    expect(control).not.toHaveFocus()
    expect(onToggle).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('refuse un libellé vide : un interrupteur sans nom ne dit pas ce qu’il règle', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => render(<Switch label=" " checked={false} onToggle={() => undefined} onCancel={() => undefined} />)).toThrow(RangeError)
  })

  it.each([
    ['éteint', {}],
    ['allumé', { checked: true }],
    ['en attente', { pending: true }],
    ['désactivé', { disabled: true }],
  ])('%s, il passe axe', async (_etat, props) => {
    const { container } = showSwitch(props)
    expect(await verifieAxe(container)).toEqual([])
  })
})
