import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { today as texts } from '../textes/today'
import { verifieAxe } from '../test/axe'
import { API } from '../test/home'
import { MotionProvider } from '../ui/MotionProvider'
import { TalkBar } from './TalkBar'
import { PopoteConversation, usePopote } from './usePopote'

// La feuille de Popote ouverte lit le fil du jour et la limite : aucun fil, Popote disponible.
const server = setupServer(
  http.get(`${API}/threads`, () => HttpResponse.json({ items: [], next_cursor: null })),
  http.get(`${API}/assistant/limite`, () =>
    HttpResponse.json({ available: true, mode: 'normal', cause: null, back_at: null, remaining_day_pct: null, remaining_month_pct: null, day_back_at: null, month_back_at: null, warn_below_pct: null }),
  ),
)
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

/** La conversation que la coque connectée tient au-dessus de la barre. */
function Shell() {
  return (
    <PopoteConversation value={usePopote({ pathname: '/' })}>
      <button type="button">Dernier élément de l’écran</button>
      <TalkBar />
    </PopoteConversation>
  )
}

function renderBar() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MotionProvider reduit>
        <Shell />
      </MotionProvider>
    </QueryClientProvider>,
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

  it('la barre ouvre au clavier la feuille de Popote, que sa croix referme', async () => {
    const user = userEvent.setup()
    renderBar()
    bar().focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('dialog', { name: texts.popote.title })
    await user.click(screen.getByRole('button', { name: texts.popote.close }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('le micro ouvre au clavier la feuille « Bientôt », que « Fermer » referme', async () => {
    const user = userEvent.setup()
    renderBar()
    microphone().focus()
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
    await screen.findByRole('dialog', { name: texts.popote.title })
    expect(await verifieAxe(document.body)).toEqual([])
  })
})
