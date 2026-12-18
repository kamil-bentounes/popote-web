import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { today as texts } from '../textes/today'
import { verifieAxe } from '../test/axe'
import { API } from '../test/home'
import { stubWidth } from '../test/viewport'
import { MotionProvider } from '../ui/MotionProvider'
import { TalkBar } from './TalkBar'
import { PopoteConversation, usePopote } from './usePopote'

const AVAILABLE = { available: true, mode: 'normal', cause: null, back_at: null, remaining_day_pct: null, remaining_month_pct: null, day_back_at: null, month_back_at: null, warn_below_pct: null }

// La feuille de Popote ouverte lit le fil du jour et la limite : aucun fil, Popote disponible ; `resting()` la met au repos.
const server = setupServer(
  http.get(`${API}/threads`, () => HttpResponse.json({ items: [], next_cursor: null })),
  http.get(`${API}/assistant/limite`, () => HttpResponse.json(AVAILABLE)),
)
const resting = () => server.use(http.get(`${API}/assistant/limite`, () => HttpResponse.json({ ...AVAILABLE, available: false, mode: 'rest' })))
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  vi.unstubAllGlobals()
  onlineManager.setOnline(true)
})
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

/** La barre une fois la limite lue : avant, son micro attend, éteint. */
async function renderReadyBar() {
  renderBar()
  await waitFor(() => expect(microphone()).toBeEnabled())
}

const bar = () => screen.getByRole('button', { name: texts.talkBar.prompt })
const microphone = () => screen.getByRole('button', { name: texts.talkBar.microphone })
const column = () => screen.getByRole('region', { name: texts.popote.column.name })
const field = () => within(column()).getByRole('textbox', { name: texts.popote.request })
const content = () => screen.getByRole('button', { name: 'Dernier élément de l’écran' })

describe('TalkBar', () => {
  it('a deux boutons distincts, la barre puis le micro, dans cet ordre au clavier', async () => {
    const user = userEvent.setup()
    await renderReadyBar()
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

  it('le micro ouvre au clavier le mode vocal, que sa croix referme en rendant le focus au micro', async () => {
    const user = userEvent.setup()
    await renderReadyBar()
    microphone().focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('dialog', { name: texts.voice.name })
    await user.click(screen.getByRole('button', { name: texts.voice.close }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(microphone()).toHaveFocus()
  })

  it('Popote au repos dès l’arrivée : le micro de la barre est éteint sans qu’aucun écran n’ait lu la limite', async () => {
    resting()
    renderBar()
    await waitFor(() => expect(microphone()).toBeDisabled())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('le micro attend la limite sur un réseau lent : éteint tant qu’elle n’est pas lue, il s’allume quand Popote est disponible', async () => {
    let answer = () => {}
    const read = new Promise<void>((resolve) => (answer = resolve))
    server.use(
      http.get(`${API}/assistant/limite`, async () => {
        await read
        return HttpResponse.json(AVAILABLE)
      }),
    )
    renderBar()
    expect(microphone()).toBeDisabled()
    answer()
    await waitFor(() => expect(microphone()).toBeEnabled())
  })

  it('hors ligne, la limite qui attend le réseau n’éteint pas le micro', () => {
    onlineManager.setOnline(false)
    renderBar()
    expect(microphone()).toBeEnabled()
  })

  it('Popote qui se met au repos, vue par le mode vocal : le micro s’éteint, et le focus revient à la barre', async () => {
    let reads = 0
    server.use(
      http.get(`${API}/assistant/limite`, () => {
        reads += 1
        return HttpResponse.json(reads === 1 ? AVAILABLE : { ...AVAILABLE, available: false, mode: 'rest' })
      }),
    )
    const user = userEvent.setup()
    await renderReadyBar()
    await user.click(microphone())
    const voice = await screen.findByRole('dialog', { name: texts.voice.name })
    await within(voice).findByText(texts.popote.resting.title)
    await user.click(within(voice).getByRole('button', { name: texts.voice.close }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(microphone()).toBeDisabled()
    expect(bar()).toHaveFocus()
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

describe('sur PC (plan, H8 ; spec § 9)', () => {
  it.each([899, 390])('à %i px, c’est la barre, sans colonne', (width) => {
    stubWidth(width)
    renderBar()
    expect(bar()).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: texts.popote.column.name })).toBeNull()
  })

  it.each([900, 1440])('à %i px, Popote est ouverte : « Parle-moi », sa ligne, le fil, les raccourcis, le champ et le micro, sans barre', async (width) => {
    stubWidth(width)
    renderBar()
    expect(screen.queryByRole('button', { name: texts.talkBar.prompt })).toBeNull()
    const popote = column()
    expect(within(popote).getByRole('heading', { level: 2, name: texts.popote.column.title })).toBeInTheDocument()
    expect(popote).toHaveTextContent(texts.popote.line)
    expect(within(popote).getByRole('log')).toBeInTheDocument()
    expect(await within(popote).findByRole('button', { name: texts.popote.shortcuts[0] })).toBeInTheDocument()
    expect(field()).not.toHaveFocus()
    expect(within(popote).getByRole('button', { name: texts.talkBar.microphone })).toBeInTheDocument()
    expect(within(popote).queryByRole('button', { name: texts.popote.close })).toBeNull()
  })

  it('Popote au repos : le micro de la colonne est éteint, comme son champ', async () => {
    resting()
    stubWidth(1440)
    renderBar()
    await waitFor(() => expect(field()).toBeDisabled())
    expect(within(column()).getByRole('button', { name: texts.talkBar.microphone })).toBeDisabled()
  })

  it('le micro de la colonne ouvre le mode vocal ; sa croix le referme en rendant le focus à ce micro', async () => {
    stubWidth(1440)
    const user = userEvent.setup()
    await renderReadyBar()
    await user.click(microphone())
    await screen.findByRole('dialog', { name: texts.voice.name })
    await user.click(screen.getByRole('button', { name: texts.voice.close }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(within(column()).getByRole('button', { name: texts.talkBar.microphone })).toHaveFocus()
  })

  describe('le focus ne se perd pas quand la largeur change', () => {
    it('dans le contenu, il y reste', () => {
      const resize = stubWidth(1440)
      renderBar()
      content().focus()
      act(() => resize(899))
      expect(content()).toHaveFocus()
      act(() => resize(900))
      expect(content()).toHaveFocus()
    })

    it('du champ de la colonne, il passe à la barre ; de la barre, au champ', () => {
      const resize = stubWidth(1440)
      renderBar()
      field().focus()
      act(() => resize(899))
      expect(bar()).toHaveFocus()
      act(() => resize(900))
      expect(field()).toHaveFocus()
    })

    it('d’un micro, il passe à l’autre', async () => {
      const resize = stubWidth(390)
      await renderReadyBar()
      microphone().focus()
      act(() => resize(1440))
      expect(within(column()).getByRole('button', { name: texts.talkBar.microphone })).toHaveFocus()
      act(() => resize(390))
      expect(microphone()).toHaveFocus()
    })

    it('de la feuille ouverte, il passe au champ de la colonne ; la feuille ne revient pas avec le téléphone', async () => {
      const user = userEvent.setup()
      const resize = stubWidth(390)
      renderBar()
      await user.click(bar())
      await screen.findByRole('dialog', { name: texts.popote.title })
      act(() => resize(1440))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(field()).toHaveFocus()
      act(() => resize(390))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(bar()).toHaveFocus()
    })

    it('le mode vocal ouvert reste le même, et garde le focus', async () => {
      const user = userEvent.setup()
      const resize = stubWidth(390)
      await renderReadyBar()
      await user.click(microphone())
      const voice = await screen.findByRole('dialog', { name: texts.voice.name })
      const focused = document.activeElement
      expect(voice).toContainElement(focused as HTMLElement)
      act(() => resize(1440))
      expect(screen.getByRole('dialog', { name: texts.voice.name })).toBe(voice)
      expect(focused).toHaveFocus()
    })
  })

  it('n’a aucune violation axe', async () => {
    stubWidth(1440)
    const { container } = renderBar()
    await within(column()).findByRole('button', { name: texts.popote.shortcuts[0] })
    expect(await verifieAxe(container)).toEqual([])
  })
})
