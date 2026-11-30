import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Confetti } from './Confetti'
import { MotionProvider } from './MotionProvider'

// Une particule que Motion ne termine jamais : `onAnimationComplete` ne vient pas (onglet masqué, animation sautée), c'est le filet qui doit rendre la main.
vi.mock('motion/react-m', () => ({
  i: ({ className, style }: { className?: string; style?: object }) => <i className={className} style={style} />,
}))

const ORIGINE = { x: 160, y: 240 }
const jet = (declencheur: number) => (
  <MotionProvider><Confetti declencheur={declencheur} origine={ORIGINE} graine={1} nombre={4} /></MotionProvider>
)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('Confetti, quand Motion ne rend jamais la main', () => {
  it('le filet retire le calque au bout de 3 s, et un nouveau déclencheur relance un jet', () => {
    const { container, rerender } = render(jet(0))
    rerender(jet(1))
    expect(container.querySelectorAll('.confetti')).toHaveLength(4)
    act(() => void vi.advanceTimersByTime(2900))
    expect(container.querySelectorAll('.confetti')).toHaveLength(4)
    act(() => void vi.advanceTimersByTime(200))
    expect(container).toBeEmptyDOMElement()
    rerender(jet(2))
    expect(container.querySelectorAll('.confetti')).toHaveLength(4)
  })

  it('au démontage, le filet est retiré : aucun minuteur ne reste', () => {
    const { rerender, unmount } = render(jet(0))
    rerender(jet(1))
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
