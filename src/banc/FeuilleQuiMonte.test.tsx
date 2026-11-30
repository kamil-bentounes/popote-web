import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { MotionProvider } from '../ui/MotionProvider'
import { FeuilleQuiMonte } from './FeuilleQuiMonte'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('un bouton ouvre la feuille ; « Ajouter » la referme après sa sortie', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime })
  const user = userEvent.setup({ delay: null })
  render(<MotionProvider><FeuilleQuiMonte /></MotionProvider>)
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Ouvrir la feuille' }))
  const feuille = screen.getByRole('dialog', { name: 'Ajouter un repas' })
  await user.click(screen.getByRole('button', { name: 'Ajouter' }))
  expect(feuille).toHaveAttribute('open')
  act(() => void vi.advanceTimersByTime(500))
  expect(screen.queryByRole('dialog')).toBeNull()
})
