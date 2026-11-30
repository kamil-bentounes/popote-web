import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { MotionProvider } from '../ui/MotionProvider'
import { CODE_JUSTE, CodeQuiJuge } from './CodeQuiJuge'

const rend = () => render(<MotionProvider><CodeQuiJuge /></MotionProvider>)

it('le bon code est juste, tout autre code est faux, et une correction rend la main', async () => {
  const user = userEvent.setup()
  rend()
  const champ = screen.getByLabelText('Ton code')
  await user.type(champ, '135790')
  expect(champ).toHaveAttribute('aria-invalid', 'true')
  await user.type(champ, '{Backspace}')
  expect(champ).not.toHaveAttribute('aria-invalid')
  await user.clear(champ)
  await user.type(champ, CODE_JUSTE)
  expect(screen.getByRole('status')).toHaveTextContent('Code bon')
})
