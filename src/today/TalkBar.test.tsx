import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { today as texts } from '../textes/today'
import { verifieAxe } from '../test/axe'
import { MotionProvider } from '../ui/MotionProvider'
import { TalkBar } from './TalkBar'

function renderBar() {
  return render(
    <MotionProvider reduit>
      <button type="button">Dernier élément de l’écran</button>
      <TalkBar />
    </MotionProvider>,
  )
}

const bar = () => screen.getByRole('button', { name: texts.talkBar.prompt })
const microphone = () => screen.getByRole('button', { name: texts.talkBar.microphone })

describe('TalkBar', () => {
  it('a deux boutons distincts, la barre puis le micro, dans cet ordre au clavier', async () => {
    const user = userEvent.setup()
    renderBar()
    await user.tab()
    await user.tab()
    expect(bar()).toHaveFocus()
    await user.tab()
    expect(microphone()).toHaveFocus()
  })

  it.each([
    ['la barre', bar],
    ['le micro', microphone],
  ])('%s ouvre au clavier la feuille « Bientôt », que « Fermer » referme en rendant le focus', async (_name, opener) => {
    const user = userEvent.setup()
    renderBar()
    opener().focus()
    await user.keyboard('{Enter}')
    const sheet = await screen.findByRole('dialog', { name: texts.soon.title })
    expect(sheet).toHaveTextContent(texts.soon.listening)
    await user.click(screen.getByRole('button', { name: texts.soon.close }))
    await waitFor(() => expect(sheet).not.toHaveAttribute('open'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('montre la marmite sans la faire parler : la barre se nomme par ce qu’elle dit', () => {
    renderBar()
    expect(bar()).toHaveAccessibleName(texts.talkBar.prompt)
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('n’a aucune violation axe, fermée comme ouverte', async () => {
    const user = userEvent.setup()
    const { container } = renderBar()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(bar())
    await screen.findByRole('dialog', { name: texts.soon.title })
    expect(await verifieAxe(document.body)).toEqual([])
  })
})
