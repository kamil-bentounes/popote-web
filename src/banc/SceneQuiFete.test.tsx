import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MotionProvider } from '../ui/MotionProvider'
import { SceneQuiFete } from './SceneQuiFete'

// `shouldAdvanceTime` : le `setTimeout(0)` de Testing Library, après un geste de user-event, ne se résoudrait jamais sur une horloge figée.
beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => vi.useRealTimers())

const rendu = (reduit = false) => render(<MotionProvider reduit={reduit}><SceneQuiFete /></MotionProvider>)

it('au repos, la marmite se repose et aucun confetti ne vole', () => {
  const { container } = rendu()
  expect(container.querySelector('.marmite')).toHaveAttribute('data-etat', 'repos')
  expect(container.querySelector('[data-confettis]')).toBeNull()
  expect(container.querySelectorAll('.confetti')).toHaveLength(0)
})

// `fireEvent` : un clic de `user-event` laisse passer des tâches, et Motion (qui saute à l'état final en test) a déjà retiré les particules.
it('le bouton fête : la marmite est en joie et les confettis partent, une seule fois par appui', () => {
  const { container } = rendu()
  fireEvent.click(screen.getByRole('button', { name: 'Je l’ai mangé' }))
  expect(container.querySelector('.marmite')).toHaveAttribute('data-etat', 'joie')
  expect(container.querySelectorAll('.confetti')).toHaveLength(30)
  fireEvent.click(screen.getByRole('button', { name: 'Je l’ai mangé' }))
  expect(container.querySelectorAll('.confetti')).toHaveLength(30)
})

it('la joie retombe au repos d’elle-même', async () => {
  const user = userEvent.setup()
  const { container } = rendu()
  await user.click(screen.getByRole('button', { name: 'Je l’ai mangé' }))
  act(() => void vi.advanceTimersByTime(1400))
  expect(container.querySelector('.marmite')).toHaveAttribute('data-etat', 'repos')
})

it('en mouvement réduit, la marmite est en joie mais aucun confetti ne part', async () => {
  const user = userEvent.setup()
  const { container } = rendu(true)
  await user.click(screen.getByRole('button', { name: 'Je l’ai mangé' }))
  expect(container.querySelector('.marmite')).toHaveAttribute('data-etat', 'joie')
  expect(container.querySelectorAll('.confetti')).toHaveLength(0)
})

it('« Rejouer l’entrée » remonte les éléments de l’écran sans fêter', async () => {
  const user = userEvent.setup()
  const { container } = rendu()
  const bouton = screen.getByRole('button', { name: 'Je l’ai mangé' })
  await user.click(screen.getByRole('button', { name: 'Rejouer l’entrée' }))
  expect(screen.getByRole('button', { name: 'Je l’ai mangé' })).not.toBe(bouton)
  expect(container.querySelector('.marmite')).toHaveAttribute('data-etat', 'repos')
  expect(container.querySelectorAll('.confetti')).toHaveLength(0)
})
