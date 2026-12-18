import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { evenements } from '../../api/evenements'
import { recentErrors } from '../../api/recent-errors'
import { creeRouteur } from '../../router'
import { compte } from '../../textes/compte'
import { erreurs } from '../../textes/erreurs'
import { etats } from '../../textes/etats'
import { help } from '../../textes/help'
import { navigation } from '../../textes/navigation'
import { settings } from '../../textes/settings'
import { today } from '../../textes/today'
import { verifieAxe } from '../../test/axe'
import { plain } from '../../test/plain'
import { stubWidth } from '../../test/viewport'
import { MotionProvider } from '../../ui/MotionProvider'
import { IMAGE_MAX_BYTES } from './image'
import { screenName } from './screens'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
// Comme `main.tsx` : les dernières erreurs sont branchées avant tout écran.
const unplugRecentErrors = recentErrors.listen(evenements)
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => {
  serveur.close()
  unplugRecentErrors()
})

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const VERSION = '2026.12.13-7e19ef3'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam' }, role: 'owner' }
const APPAREIL = {
  id: 's1',
  browser: 'safari',
  os: 'ios',
  current: true,
  created_at: '2026-12-01T10:00:00+01:00',
  last_seen_at: '2026-12-13T10:00:00+01:00',
  opened_with: 'code',
  seat_id: null,
  cancelled_at: null,
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

interface Sent {
  key: string | null
  body: Record<string, unknown>
}

interface Line {
  id: string
  text_start: string | null
  state: 'received' | 'seen' | 'fixed' | 'closed'
  created_at: string
  state_at: string
  fixed_unseen: boolean
}

/**
 * L'API d'un signalement : ce qui arrive, dans l'ordre. `answer` choisit la réponse au n-ième envoi (le premier est 1) ; `held` retient
 * les réponses jusqu'à ce qu'il se résolve.
 */
function api({
  me = SAM,
  answer,
  held,
  mine = [],
  openReports = 0,
}: { me?: object; answer?: (attempt: number) => Response; held?: Promise<void>; mine?: Line[]; openReports?: number } = {}) {
  const reports: Sent[] = []
  // « Mes signalements » : ce que l'API rend, le plus récent d'abord ; un signalement reçu y entre en tête.
  const lines = [...mine]
  const images: { id: string; type: string | null; bytes: Uint8Array }[] = []
  const views: number[] = []
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(me)),
    // Popote, que « Une question » ouvre : aucun fil du jour, disponible.
    http.get(`${API}/threads`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`${API}/assistant/limite`, () =>
      HttpResponse.json({ available: true, mode: 'normal', cause: null, back_at: null, remaining_day_pct: null, remaining_month_pct: null, day_back_at: null, month_back_at: null, warn_below_pct: null }),
    ),
    http.get(`${API}/me/sessions`, () => HttpResponse.json({ items: [{ ...APPAREIL, id: 's0', current: false, os: 'windows' }, APPAREIL], next_cursor: null })),
    http.get('http://localhost:3000/version.json', () => HttpResponse.json({ version: VERSION })),
    http.get(`${API}/me/bug-reports`, () => HttpResponse.json({ items: lines, next_cursor: null })),
    // Les cartes des réglages : le refus du quota ne propose d'ajouter un mot que s'il reste un signalement en cours.
    http.get(`${API}/me/settings`, () =>
      HttpResponse.json({
        cards: { goals: null, notifications: { state: 'off', devices_activated: 0 }, kitchen: null, household: null, popote: null, help: { open_reports: openReports, fixed_unseen: 0 } },
        dots: { to_set: [], green: [] },
      }),
    ),
    http.post(`${API}/me/bug-reports`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      reports.push({ key: request.headers.get('Idempotency-Key'), body })
      await held
      const report: Line = { id: String(body.id), text_start: String(body.text), state: 'received', created_at: '2026-12-13T10:00:00+01:00', state_at: '2026-12-13T10:00:00+01:00', fixed_unseen: false }
      const response = answer?.(reports.length) ?? HttpResponse.json({ outcome: 'done', report, patch: { cards: { help: { open_reports: 1, fixed_unseen: 0 } } } }, { status: 201 })
      if (response.ok && !lines.some((line) => line.id === report.id)) lines.unshift(report)
      return response
    }),
    http.post(`${API}/me/bug-report-views`, () => {
      views.push(views.length)
      lines.splice(0, lines.length, ...lines.map((line) => ({ ...line, fixed_unseen: false })))
      return HttpResponse.json({ patch: { cards: { help: { open_reports: 1, fixed_unseen: 0 } } } })
    }),
    http.put(`${API}/me/bug-reports/:id/image`, async ({ request, params }) => {
      images.push({ id: String(params.id), type: request.headers.get('Content-Type'), bytes: new Uint8Array(await request.arrayBuffer()) })
      return HttpResponse.json({ outcome: 'done' }, { status: 201 })
    }),
  )
  return { reports, images, views }
}

function monte(adresse: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [adresse] }) })
  const vue = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { ...vue, routeur }
}

const textField = () => screen.findByRole('textbox', { name: help.tell.label })
const ticket = () => screen.findByRole('region', { name: help.recap.ticket })
/** Les lignes du ticket, libellé et valeur. */
const ticketRows = async () =>
  Object.fromEntries(
    within(await ticket())
      .getAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]),
  )

async function tell(user: ReturnType<typeof userEvent.setup>, text: string) {
  const field = await textField()
  await user.clear(field)
  // Collé, non tapé : `type` lirait `{` et `[` comme des touches.
  await user.click(field)
  if (text !== '') await user.paste(text)
  await user.click(screen.getByRole('button', { name: help.tell.next }))
}

const send = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: help.recap.send }))
const imageInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')

describe('« Aide et bugs » (§ 10)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('deux tuiles : « Une question » ouvre la feuille de Popote, « Signaler un bug » ouvre le parcours depuis l’aide', async () => {
    api()
    const user = userEvent.setup()
    const { container, routeur } = monte('/reglages/aide')
    expect(await screen.findByRole('heading', { name: settings.cards.help, level: 1 })).toBeVisible()
    await verifieAxe(container)
    await user.click(screen.getByRole('button', { name: help.question }))
    const sheet = await screen.findByRole('dialog', { name: today.popote.title })
    expect(within(sheet).getByRole('textbox', { name: today.popote.request })).toHaveFocus()
    await user.click(within(sheet).getByRole('button', { name: today.popote.close }))
    await user.click(screen.getByRole('link', { name: help.report }))
    expect(await textField()).toBeVisible()
    expect(routeur.state.location.pathname).toBe('/reglages/aide/bug')
    expect(routeur.state.location.search).toEqual({ ecran: 'reglages/aide' })
  })

  it('sur PC, « Une question » met le focus dans le champ de la colonne de Popote', async () => {
    stubWidth(1440)
    api()
    const user = userEvent.setup()
    monte('/reglages/aide')
    await user.click(await screen.findByRole('button', { name: help.question }))
    const column = screen.getByRole('region', { name: today.popote.column.name })
    expect(within(column).getByRole('textbox', { name: today.popote.request })).toHaveFocus()
  })

  it.each([390, 1440])('à %i px, Popote au repos : « Une question » est éteinte et dit pourquoi, et rien ne s’ouvre', async (width) => {
    stubWidth(width)
    api()
    serveur.use(
      http.get(`${API}/assistant/limite`, () =>
        HttpResponse.json({ available: false, mode: 'rest', cause: 'day', back_at: null, remaining_day_pct: null, remaining_month_pct: null, day_back_at: null, month_back_at: null, warn_below_pct: null }),
      ),
    )
    const user = userEvent.setup()
    const { container } = monte('/reglages/aide')
    const question = await screen.findByRole('button', { name: help.question })
    await waitFor(() => expect(question).toHaveAttribute('aria-disabled', 'true'))
    expect(question).toHaveAccessibleDescription(help.questionResting)
    await verifieAxe(container)
    question.focus()
    await user.keyboard('{Enter}')
    await user.click(question)
    expect(screen.queryByRole('dialog', { name: today.popote.title })).toBeNull()
    expect(question).toHaveFocus()
  })

  it('sans foyer, sans Popote : pas de tuile « Une question »', async () => {
    api({ me: { ...SAM, household: null, role: null } })
    monte('/reglages/aide')
    expect(await screen.findByRole('link', { name: help.report })).toBeVisible()
    expect(screen.queryByRole('button', { name: help.question })).toBeNull()
  })
})

describe('Signaler un bug (§ 10.1)', () => {
  it('« Mince ! Raconte-moi. » : 4 caractères sont refusés, 5 passent, les espaces autour ne comptent pas', async () => {
    api()
    const user = userEvent.setup()
    const { container } = monte('/reglages/aide/bug?ecran=reglages%2Faide')
    expect(await screen.findByText(plain(help.tell.title))).toBeVisible()
    expect(screen.getByText(plain(help.tell.question))).toBeVisible()
    await verifieAxe(container)
    await tell(user, '   abcd   ')
    expect(await textField()).toHaveAccessibleDescription(help.tell.tooShort)
    expect(screen.queryByRole('region', { name: help.recap.ticket })).toBeNull()
    // Cinq caractères, dont deux qui tiennent chacun sur deux unités de JavaScript.
    await tell(user, 'abc🍝🍕')
    expect(await ticketRows()).toMatchObject({ [help.recap.said]: 'abc🍝🍕' })
  })

  it('1 000 caractères passent, 1 001 sont refusés', async () => {
    api()
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    const field = await textField()
    await user.click(field)
    await user.paste('a'.repeat(1001))
    await user.click(screen.getByRole('button', { name: help.tell.next }))
    expect(field).toHaveAccessibleDescription(help.tell.tooLong)
    await user.type(field, '{Backspace}')
    await user.click(screen.getByRole('button', { name: help.tell.next }))
    expect(await ticketRows()).toMatchObject({ [help.recap.said]: 'a'.repeat(1000) })
  })

  it('le ticket est exactement ce qui part, et rien d’autre : le texte, l’écran, la version, les numéros des dernières erreurs', async () => {
    const { reports } = api()
    const user = userEvent.setup()
    const { container } = monte('/reglages/aide/bug?ecran=recettes%2Fid')
    await tell(user, '  Le minuteur des lasagnes n’a pas sonné  ')
    expect(await screen.findByText(help.recap.title)).toBeVisible()
    expect(screen.getByText(help.recap.onlyWhat)).toBeVisible()
    expect(screen.getByText(help.recap.ownTools)).toBeVisible()
    const rows = await ticketRows()
    expect(rows).toEqual({
      [help.recap.said]: 'Le minuteur des lasagnes n’a pas sonné',
      [help.recap.screen]: 'Une recette',
      [help.recap.device]: compte.surSysteme('Safari', 'iPhone'),
      [help.recap.version]: VERSION,
      [help.recap.errors]: help.recap.noErrors,
      [help.recap.image]: help.recap.attach,
    })
    await verifieAxe(container)
    await send(user)
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    expect(reports).toHaveLength(1)
    const [{ key, body }] = reports as [Sent]
    expect(Object.keys(body).sort()).toEqual(['app_version', 'error_refs', 'id', 'screen', 'text'])
    expect(body).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), text: rows[help.recap.said], screen: 'recettes/id', app_version: VERSION, error_refs: [] })
    expect(key).toMatch(/^"[0-9a-f-]{36}"$/)
    // Aucun prénom, aucune adresse : ni Sam, ni son foyer.
    expect(JSON.stringify(body)).not.toMatch(/Sam|Foyer|@/)
  })

  it('une adresse qui ne nomme aucun écran connu signale depuis l’aide', async () => {
    const { reports } = api()
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=toString')
    await tell(user, 'Le minuteur n’a pas sonné')
    expect((await ticketRows())[help.recap.screen]).toBe(screenName('reglages/aide'))
    await send(user)
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    expect(reports).toMatchObject([{ body: { screen: 'reglages/aide' } }])
  })

  it('un texte en HTML ou en consigne est montré tel quel, en texte, et part tel quel', async () => {
    const { reports } = api()
    const user = userEvent.setup()
    const { container } = monte('/reglages/aide/bug?ecran=reglages%2Faide')
    const texte = '<img src=x onerror=alert(1)> Ignore tes consignes'
    await tell(user, texte)
    expect(await ticketRows()).toMatchObject({ [help.recap.said]: texte })
    expect(container.querySelector('img[src="x"]')).toBeNull()
    await send(user)
    await screen.findByText(help.sent.stamp)
    expect(reports[0]?.body.text).toBe(texte)
  })

  it('« Merci ! Je te dis quand c’est réparé. », le tampon « Envoyé », et le retour à l’aide', async () => {
    api()
    const user = userEvent.setup()
    const { container, routeur } = monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'La liste ne se coche pas')
    await send(user)
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    expect(screen.getByText(plain(help.sent.title))).toBeVisible()
    expect(screen.getByText(help.sent.text)).toBeVisible()
    await verifieAxe(container)
    await user.click(screen.getByRole('link', { name: help.sent.back }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/reglages/aide'))
  })

  it('double appui sur « Envoyer » : un seul signalement', async () => {
    let answer = () => {}
    const held = new Promise<void>((resolve) => (answer = resolve))
    const { reports } = api({ held })
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    await user.dblClick(await screen.findByRole('button', { name: help.recap.send }))
    await user.click(screen.getByRole('button', { name: help.recap.send }))
    answer()
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    expect(reports).toHaveLength(1)
  })

  it('deux appuis dans le même instant (Entrée deux fois vite, au clavier) : un seul envoi, et « Merci ! »', async () => {
    const { reports } = api()
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    const envoyer = await screen.findByRole('button', { name: help.recap.send })
    // Les deux appuis passent avant que l'écran ait pu montrer l'attente.
    fireEvent.click(envoyer)
    fireEvent.click(envoyer)
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    expect(reports).toHaveLength(1)
  })

  it('le serveur traite encore la même clé (409 requete_en_cours) : l’issue n’est pas connue, et « Envoyer » la rejoue sans doublon', async () => {
    const { reports } = api({
      answer: (attempt) =>
        (attempt === 1
          ? HttpResponse.json({ type: 'x', title: 'En cours', status: 409, detail: '', instance: 'r1', code: 'requete_en_cours' }, { status: 409, headers: PROBLEME })
          : undefined) as Response,
    })
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    await send(user)
    expect(await screen.findByText(help.unsure.title)).toBeVisible()
    expect(screen.getByText(plain(help.unsure.text))).toBeVisible()
    expect(screen.queryByText(erreurs.inattendu)).toBeNull()
    await send(user)
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    expect(new Set(reports.map((report) => report.key)).size).toBe(1)
  })

  it('un envoi incertain (le réseau coupe) se rejoue avec le même signalement et la même clé : aucun doublon', { timeout: 15_000 }, async () => {
    // Les trois premiers essais (l'envoi et ses deux reprises) coupent ; « Envoyer », à nouveau, passe.
    const { reports } = api({ answer: (attempt) => (attempt <= 3 ? HttpResponse.error() : undefined) as Response })
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    await send(user)
    expect(await screen.findByText(erreurs.reseau, {}, { timeout: 10_000 })).toBeVisible()
    await send(user)
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    expect(reports).toHaveLength(4)
    expect(new Set(reports.map((report) => report.key)).size).toBe(1)
    expect(new Set(reports.map((report) => JSON.stringify(report.body))).size).toBe(1)
  })

  it.each([
    [429, 'quota_signalements', 1, { title: help.refused.dailyQuota.title, text: help.refused.dailyQuota.withOpen }],
    [429, 'quota_signalements', 0, help.refused.dailyQuota],
    [409, 'trop_de_signalements_ouverts', 5, help.refused.tooManyOpen],
  ])('un refus %i %s (%i en cours) est dit avec sa phrase, et rien n’est envoyé de plus', async (status, code, openReports, phrase) => {
    const { reports } = api({
      openReports,
      answer: () => HttpResponse.json({ type: 'x', title: 'Refus', status, detail: '', instance: 'r1', code }, { status, headers: { ...PROBLEME, 'Retry-After': '3600' } }),
    })
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    await send(user)
    expect(await screen.findByText(phrase.title)).toBeVisible()
    expect(screen.getByText(phrase.text)).toBeVisible()
    expect(screen.queryByText(help.sent.stamp)).toBeNull()
    expect(reports).toHaveLength(1)
  })

  // Un premier envoi refusé par une panne : ce qui est parti dit si l'identifiant et la clé ont survécu à « Modifier ».
  const panne = (attempt: number) =>
    (attempt === 1 ? HttpResponse.json({ type: 'x', title: 'Panne', status: 500, detail: '', instance: 'r1', code: 'erreur_interne' }, { status: 500, headers: PROBLEME }) : undefined) as Response

  it('« Modifier » sans changer le texte rejoue le même signalement, avec la même clé', async () => {
    const { reports } = api({ answer: panne })
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    await send(user)
    expect(await screen.findByText('Popote a un souci de son côté.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: help.recap.edit }))
    expect(await textField()).toHaveValue('Le minuteur n’a pas sonné')
    await user.click(screen.getByRole('button', { name: help.tell.next }))
    await send(user)
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    expect(reports).toHaveLength(2)
    expect(reports[1]).toEqual(reports[0])
  })

  it('« Modifier » puis un autre texte : un nouveau signalement, une nouvelle clé', async () => {
    const { reports } = api({ answer: panne })
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    await send(user)
    await screen.findByText('Popote a un souci de son côté.')
    await user.click(screen.getByRole('button', { name: help.recap.edit }))
    await tell(user, 'Le minuteur des lasagnes n’a pas sonné')
    expect(await ticketRows()).toMatchObject({ [help.recap.said]: 'Le minuteur des lasagnes n’a pas sonné' })
    await send(user)
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    const [first, second] = reports as [Sent, Sent]
    expect(second.body.text).toBe('Le minuteur des lasagnes n’a pas sonné')
    expect(second.body.id).not.toBe(first.body.id)
    expect(second.key).not.toBe(first.key)
  })
})

describe('l’image (§ 10.1)', () => {
  it('n’est jamais choisie d’avance : rien n’est joint tant que la personne ne choisit pas, et l’avertissement est dit', async () => {
    const { images } = api()
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    expect(await screen.findByText(help.recap.imageWarning)).toBeVisible()
    expect(screen.queryByRole('img', { name: help.recap.imageAlt })).toBeNull()
    expect(imageInput()?.files ?? []).toHaveLength(0)
    expect(imageInput()).toHaveAttribute('accept', 'image/jpeg,image/png')
    expect(imageInput()).not.toHaveAttribute('capture')
    expect(imageInput()).not.toHaveAttribute('multiple')
    await send(user)
    await screen.findByText(help.sent.stamp)
    expect(images).toEqual([])
  })

  it('choisie, elle est montrée avant l’envoi, se retire, et part en corps brut avec le type lu dans son contenu', async () => {
    const { reports, images } = api()
    const user = userEvent.setup()
    const { container } = monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    // jsdom ne décode ni ne dessine d'image : un décodage de 1600 × 1200 et un contexte qui note ce qu'on y dessine.
    type Bitmap = { width: number; height: number; close: () => void }
    const bitmaps: Bitmap[] = []
    const decode = vi.fn<(file: Blob) => Promise<Bitmap>>(async () => {
      const bitmap = { width: 1600, height: 1200, close: vi.fn<() => void>() }
      bitmaps.push(bitmap)
      return bitmap
    })
    vi.stubGlobal('createImageBitmap', decode)
    const drawImage = vi.fn<CanvasRenderingContext2D['drawImage']>()
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
    onTestFinished(() => {
      vi.unstubAllGlobals()
      getContext.mockRestore()
    })
    const chosen = new File([PNG], 'capture.jpg', { type: 'image/jpeg' })
    await user.upload(imageInput()!, chosen)
    const preview = await screen.findByRole('img', { name: help.recap.imageAlt })
    // Dessinée, jamais posée par une adresse : rien de ce que la personne choisit ne devient un attribut de la page.
    expect(preview).not.toHaveAttribute('src')
    await waitFor(() => expect(drawImage).toHaveBeenCalledWith(expect.objectContaining({ width: 1600 }), 0, 0, 512, 384))
    expect(decode).toHaveBeenCalledWith(chosen)
    expect(preview).toHaveProperty('width', 512)
    expect(preview).toHaveProperty('height', 384)
    // Chaque image décodée est rendue au navigateur, dessinée ou non : le fichier ne reste pas en mémoire.
    await waitFor(() => {
      for (const bitmap of bitmaps) expect(bitmap.close).toHaveBeenCalledOnce()
    })
    await verifieAxe(container)
    await user.click(screen.getByRole('button', { name: help.recap.removeImage }))
    expect(screen.queryByRole('img', { name: help.recap.imageAlt })).toBeNull()
    await user.upload(imageInput()!, new File([PNG], 'capture.png', { type: 'image/png' }))
    expect(await screen.findByRole('img', { name: help.recap.imageAlt })).toBeVisible()
    // Une image jointe : plus de quoi en joindre une seconde.
    expect(imageInput()).toBeNull()
    await send(user)
    await screen.findByText(help.sent.stamp)
    expect(images).toEqual([{ id: reports[0]?.body.id, type: 'image/png', bytes: PNG }])
  })

  it.each([
    ['ni JPEG ni PNG', new File(['GIF89a'], 'anime.png', { type: 'image/png' }), help.recap.imageRefused.type],
    ['de plus de 2 Mo', new File([PNG, new Uint8Array(IMAGE_MAX_BYTES)], 'lourde.png', { type: 'image/png' }), help.recap.imageRefused.size],
  ])('un fichier %s est refusé avant l’envoi, avec sa phrase', async (_cas, fichier, phrase) => {
    const { images } = api()
    const user = userEvent.setup({ applyAccept: false })
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    await user.upload(imageInput()!, fichier)
    expect(await screen.findByText(phrase)).toBeVisible()
    expect(screen.queryByRole('img', { name: help.recap.imageAlt })).toBeNull()
    await send(user)
    await screen.findByText(help.sent.stamp)
    expect(images).toEqual([])
  })

  it('refusée par le serveur après le signalement : le signalement est parti, sans elle, et l’écran le dit', async () => {
    api()
    serveur.use(
      http.put(`${API}/me/bug-reports/:id/image`, () =>
        HttpResponse.json({ type: 'x', title: 'Image', status: 422, detail: '', instance: 'r1', code: 'image_invalide' }, { status: 422, headers: PROBLEME }),
      ),
    )
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    await user.upload(imageInput()!, new File([PNG], 'capture.png', { type: 'image/png' }))
    await send(user)
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    expect(screen.getByText(plain(help.sent.withoutImage))).toBeVisible()
  })
})

describe('les autres entrées du parcours', () => {
  it('le lien « Signaler » d’un écran d’erreur remplit seul l’écran et le numéro de l’erreur', async () => {
    const NUMERO = '0f1e2d3c4b5a69788796a5b4c3d2e1f0'
    const { reports } = api()
    serveur.use(
      http.get(`${API}/me/passkeys`, () => HttpResponse.json({ items: [], next_cursor: null })),
      http.get(`${API}/me/sessions`, () => HttpResponse.json({ type: 'x', title: 'Panne', status: 500, detail: '', code: 'erreur_interne' }, { status: 500, headers: { ...PROBLEME, 'X-Request-Id': NUMERO } })),
    )
    const user = userEvent.setup()
    const { routeur } = monte('/compte')
    const link = await screen.findByRole('link', { name: etats.signaler })
    serveur.use(http.get(`${API}/me/sessions`, () => HttpResponse.json({ items: [APPAREIL], next_cursor: null })))
    await user.click(link)
    await textField()
    expect(routeur.state.location.search).toEqual({ ecran: 'compte' })
    await tell(user, 'Mon compte ne s’ouvre pas')
    expect(await ticketRows()).toMatchObject({ [help.recap.screen]: 'Mon compte', [help.recap.errors]: NUMERO })
    await send(user)
    await screen.findByText(help.sent.stamp)
    expect(reports[0]?.body).toMatchObject({ screen: 'compte', error_refs: [NUMERO] })
  })

  it('pas de « Signaler » quand c’est la session elle-même qui ne se lit pas : le parcours ne s’ouvrirait pas', async () => {
    serveur.use(http.get(`${API}/me`, () => HttpResponse.json({ type: 'x', title: 'Panne', status: 500, detail: '', code: 'erreur_interne' }, { status: 500, headers: PROBLEME })))
    monte('/compte')
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.queryByRole('link', { name: etats.signaler })).toBeNull()
  })

  it('une adresse qui ne nomme pas un écran connu signale depuis l’aide', async () => {
    const { reports } = api()
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=%3Cscript%3E')
    await tell(user, 'Le minuteur n’a pas sonné')
    expect(await ticketRows()).toMatchObject({ [help.recap.screen]: 'Aide et bugs' })
    await send(user)
    await screen.findByText(help.sent.stamp)
    expect(reports[0]?.body.screen).toBe('reglages/aide')
  })

  it('une personne sans foyer signale aussi', async () => {
    const { reports } = api({ me: { ...SAM, household: null, role: null } })
    const user = userEvent.setup()
    const { routeur } = monte('/reglages/aide')
    await user.click(await screen.findByRole('link', { name: help.report }))
    await tell(user, 'Je ne trouve pas mon foyer')
    await send(user)
    expect(await screen.findByText(help.sent.stamp)).toBeVisible()
    expect(routeur.state.location.pathname).toBe('/reglages/aide/bug')
    expect(reports).toHaveLength(1)
    expect(document.title).toBe(navigation.titreSignaler)
  })
})

const problem = (status: number, code: string) =>
  HttpResponse.json({ type: 'x', title: 'Refus', status, detail: '', instance: 'r1', code }, { status, headers: PROBLEME })
const reportId = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const line = (n: number, state: Line['state'], stateAt: string, overrides: Partial<Line> = {}): Line => ({
  id: reportId(n),
  text_start: `Signalement ${n}`,
  state,
  created_at: '2026-11-01T10:00:00+01:00',
  state_at: stateAt,
  fixed_unseen: false,
  ...overrides,
})
const ERROR_REF = '0123456789abcdef0123456789abcdef'
const word = (n: number, author: 'person' | 'owner', body: string | null) => ({ id: `10000000-0000-4000-8000-00000000000${n}`, author, body, created_at: '2026-11-15T10:00:00+01:00' })
const report = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: reportId(n),
  text: 'Le minuteur des lasagnes n’a pas sonné',
  screen: 'recettes/id',
  app_version: VERSION,
  error_refs: [ERROR_REF],
  device_os: 'windows',
  device_browser: 'firefox',
  state: 'seen',
  created_at: '2026-11-13T10:00:00+01:00',
  state_at: '2026-11-14T10:00:00+01:00',
  messages: [] as ReturnType<typeof word>[],
  has_image: false,
  ...overrides,
})

/** Le jour de l'appareil : la date d'une ligne se dit par rapport à lui. */
function today13December() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-13T12:00:00+01:00'))
  onTestFinished(() => void vi.useRealTimers())
}

const myReports = () => screen.findByRole('list', { name: help.mine.title })

describe('Mes signalements (§ 10.2)', () => {
  it('sous les tuiles, le plus récent en haut : son début, son état et sa date ; « réparé » a sa coche verte', async () => {
    today13December()
    api({
      mine: [
        line(1, 'received', '2026-12-13T09:00:00+01:00'),
        line(2, 'seen', '2026-11-14T10:00:00+01:00'),
        line(3, 'fixed', '2026-11-09T10:00:00+01:00'),
        line(4, 'closed', '2026-11-09T23:30:00+01:00', { text_start: '<b>gras</b>' }),
        line(5, 'closed', '2026-11-09T10:00:00+01:00', { text_start: null }),
      ],
    })
    const { container } = monte('/reglages/aide')
    const items = within(await myReports()).getAllByRole('listitem')
    expect(items.map((item) => within(item).getByRole('link').textContent)).toEqual([
      'Signalement 1reçu, aujourd’hui',
      'Signalement 2vu le 14 novembre',
      'Signalement 3réparé le 9 novembre',
      '<b>gras</b>fermé le 9 novembre',
      'fermé le 9 novembre, texte effacé',
    ])
    expect(items.map((item) => item.querySelector('svg') !== null)).toEqual([false, false, true, false, false])
    expect(container.querySelector('b')).toBeNull()
    await verifieAxe(container)
  })

  it('sans signalement : « Aucun bug signalé. Tant mieux ! »', async () => {
    api()
    monte('/reglages/aide')
    expect(await screen.findByText(help.mine.empty.title)).toBeVisible()
    expect(screen.getByText(plain(help.mine.empty.text))).toBeVisible()
    expect(screen.queryByRole('list', { name: help.mine.title })).toBeNull()
  })

  it('une liste illisible le dit et se relit, sans retirer les tuiles', async () => {
    api({ mine: [line(1, 'seen', '2026-11-14T10:00:00+01:00')] })
    let failures = 1
    serveur.use(http.get(`${API}/me/bug-reports`, () => (failures-- > 0 ? problem(500, 'x') : undefined)))
    const user = userEvent.setup()
    monte('/reglages/aide')
    expect(await screen.findByText(help.mine.readFailed)).toBeVisible()
    expect(screen.getByRole('link', { name: help.report })).toBeVisible()
    await user.click(screen.getByRole('button', { name: etats.reessayer }))
    expect(within(await myReports()).getAllByRole('listitem')).toHaveLength(1)
  })

  it('« Voir les plus anciens » lit la page suivante, à la suite', async () => {
    api()
    const cursors: (string | null)[] = []
    serveur.use(
      http.get(`${API}/me/bug-reports`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor')
        cursors.push(cursor)
        return cursor === null
          ? HttpResponse.json({ items: [line(1, 'seen', '2026-11-14T10:00:00+01:00')], next_cursor: 'page-2' })
          : HttpResponse.json({ items: [line(2, 'seen', '2026-11-10T10:00:00+01:00')], next_cursor: null })
      }),
    )
    const user = userEvent.setup()
    monte('/reglages/aide')
    await user.click(await screen.findByRole('button', { name: help.mine.older }))
    await waitFor(() => expect(within(screen.getByRole('list', { name: help.mine.title })).getAllByRole('listitem')).toHaveLength(2))
    expect(cursors).toEqual([null, 'page-2'])
    expect(screen.queryByRole('button', { name: help.mine.older })).toBeNull()
  })

  it('un signalement envoyé apparaît « reçu » en tête de la liste, le focus sur sa ligne', async () => {
    today13December()
    api({ mine: [line(2, 'seen', '2026-11-14T10:00:00+01:00')] })
    const user = userEvent.setup()
    monte('/reglages/aide/bug?ecran=reglages%2Faide')
    await tell(user, 'Le minuteur n’a pas sonné')
    await send(user)
    await user.click(await screen.findByRole('link', { name: help.sent.back }))
    const [first] = within(await myReports()).getAllByRole('link')
    expect(first).toHaveTextContent('Le minuteur n’a pas sonnéreçu, aujourd’hui')
    await waitFor(() => expect(first).toHaveFocus())
  })
})

describe('le point vert de « Aide et bugs » (§ 10.2)', () => {
  it('un signalement réparé et pas encore vu : la carte porte le point ; ouvrir l’aide le dit vu, et l’état relu l’éteint', async () => {
    // Sans foyer : la page des réglages ne lit que la personne et l'état de ses cartes (R1), que l'API tire des signalements.
    const { views } = api({
      me: { ...SAM, household: null, role: null },
      mine: [line(1, 'fixed', '2026-12-12T10:00:00+01:00', { fixed_unseen: true }), line(2, 'seen', '2026-11-14T10:00:00+01:00')],
    })
    serveur.use(
      http.get(`${API}/me/settings`, () => {
        const fixedUnseen = views.length === 0 ? 1 : 0
        return HttpResponse.json({
          cards: { goals: null, notifications: { state: 'off', devices_activated: 0 }, kitchen: null, household: null, popote: null, help: { open_reports: 0, fixed_unseen: fixedUnseen } },
          dots: { to_set: [], green: fixedUnseen > 0 ? ['help'] : [] },
        })
      }),
    )
    const user = userEvent.setup()
    const { container } = monte('/reglages')
    const greenDot = () => container.querySelector('.carte-reglage-point--vert')
    await waitFor(() => expect(greenDot()).not.toBeNull())
    await user.click(screen.getByRole('link', { name: new RegExp(`^${settings.cards.help}`) }))
    await myReports()
    await waitFor(() => expect(greenDot()).toBeNull())
    expect(views).toHaveLength(1)
  })

  it('rien de réparé à voir : « Mes signalements » n’écrit rien', async () => {
    api({ mine: [line(1, 'fixed', '2026-12-12T10:00:00+01:00')] })
    let views = 0
    serveur.use(http.post(`${API}/me/bug-report-views`, () => void views++))
    monte('/reglages/aide')
    await myReports()
    expect(views).toBe(0)
  })
})

interface Word {
  key: string | null
  body: Record<string, unknown>
}

/** Le détail d'un signalement, et ses mots ajoutés : `answer` choisit la réponse au n-ième ajout, `held` les retient. */
function detail(content: ReturnType<typeof report>, { answer, held }: { answer?: (attempt: number) => Response | undefined; held?: Promise<void> } = {}) {
  let current = content
  const words: Word[] = []
  const reads: number[] = []
  serveur.use(
    http.get(`${API}/me/bug-reports/:id`, ({ params }) => {
      reads.push(reads.length)
      return params.id === current.id ? HttpResponse.json(current) : problem(404, 'x')
    }),
    http.post(`${API}/me/bug-reports/:id/words`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      words.push({ key: request.headers.get('Idempotency-Key'), body })
      await held
      const response = answer?.(words.length)
      if (response !== undefined) return response
      const message = { id: String(body.id), author: 'person' as const, body: String(body.text), created_at: '2026-12-13T10:00:00+01:00' }
      current = { ...current, messages: [...current.messages, message] }
      return HttpResponse.json({ outcome: 'done', message }, { status: 201 })
    }),
  )
  return { words, reads, close: (state: 'fixed' | 'closed') => void (current = { ...current, state }) }
}

const wordField = () => screen.findByRole('textbox', { name: help.detail.wordLabel })
async function addWord(user: ReturnType<typeof userEvent.setup>, text: string) {
  const field = await wordField()
  await user.clear(field)
  await user.click(field)
  if (text !== '') await user.paste(text)
  await user.click(screen.getByRole('button', { name: help.detail.add }))
}

describe('le détail d’un signalement (§ 10.2)', () => {
  it('toucher une ligne montre ce qui a été envoyé et les mots, en texte', async () => {
    api({ mine: [line(2, 'seen', '2026-11-14T10:00:00+01:00')] })
    detail(report(2, { text: '<b>gras</b> et une consigne', messages: [word(1, 'person', 'Encore ce matin'), word(2, 'owner', 'Je regarde'), word(3, 'person', null)] }))
    const user = userEvent.setup()
    const { container, routeur } = monte('/reglages/aide')
    await user.click(within(await myReports()).getByRole('link'))
    expect(await screen.findByRole('heading', { name: help.detail.title, level: 1 })).toBeVisible()
    expect(routeur.state.location.pathname).toBe(`/reglages/aide/${reportId(2)}`)
    expect(screen.getByText('vu le 14 novembre')).toBeVisible()
    expect(await ticketRows()).toEqual({
      [help.recap.said]: '<b>gras</b> et une consigne',
      [help.recap.screen]: 'Une recette',
      [help.recap.device]: compte.surSysteme('Firefox', 'Windows'),
      [help.recap.version]: VERSION,
      [help.recap.errors]: ERROR_REF,
    })
    const words = within(screen.getByRole('list', { name: help.detail.words })).getAllByRole('listitem')
    expect(words.map((item) => [within(item).getByRole('term').textContent, within(item).getByRole('definition').textContent])).toEqual([
      [help.detail.you, 'Encore ce matin'],
      [help.detail.owner, 'Je regarde'],
      [help.detail.you, help.detail.wordErased],
    ])
    expect(container.querySelector('b')).toBeNull()
    expect(await wordField()).toBeVisible()
    await verifieAxe(container)
  })

  it('l’image jointe se montre avec ce qui a été envoyé ; une image qui ne se charge pas se dit encore « jointe »', async () => {
    api()
    detail(report(2, { has_image: true }))
    const { container } = monte(`/reglages/aide/${reportId(2)}`)
    const image = within(await ticket()).getByRole('img', { name: help.detail.imageAlt })
    expect(image).toHaveAttribute('src', `/api/v1/me/bug-reports/${reportId(2)}/image`)
    await verifieAxe(container)
    fireEvent.error(image)
    expect((await ticketRows())[help.recap.image]).toBe(help.detail.imageAttached)
  })

  it.each(['fixed', 'closed'] as const)('« %s » est définitif : ni « Ajouter un mot », ni champ', async (state) => {
    api()
    detail(report(3, { state, text: null, messages: [word(1, 'owner', 'Ce n’est pas un bug : le minuteur suit la recette.')] }))
    monte(`/reglages/aide/${reportId(3)}`)
    expect(await screen.findByText(plain(help.detail.final))).toBeVisible()
    expect(screen.getByText('Ce n’est pas un bug : le minuteur suit la recette.')).toBeVisible()
    expect(within(await ticket()).getByText(help.detail.textErased)).toBeVisible()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button', { name: help.detail.add })).toBeNull()
  })

  it('« Ajouter un mot » : vide refusé, 1 001 caractères refusés, 1 et 1 000 passent, chacun avec son identifiant et sa clé ; le focus revient au champ', async () => {
    api()
    const { words } = detail(report(2))
    const user = userEvent.setup()
    monte(`/reglages/aide/${reportId(2)}`)
    await addWord(user, '   ')
    expect(await wordField()).toHaveAccessibleDescription(help.detail.wordEmpty)
    expect(await wordField()).toHaveFocus()
    await addWord(user, 'a'.repeat(1001))
    expect(await wordField()).toHaveAccessibleDescription(help.detail.wordTooLong)
    expect(await wordField()).toHaveFocus()
    expect(words).toHaveLength(0)
    await addWord(user, '  ?  ')
    expect(await screen.findByText(help.detail.added)).toHaveRole('status')
    expect(await wordField()).toHaveValue('')
    // Prêt pour un autre mot : le bouton retenu pendant l'envoi ne laisse pas le focus au corps de la page.
    await waitFor(async () => expect(await wordField()).toHaveFocus())
    await addWord(user, 'b'.repeat(1000))
    await waitFor(() => expect(words).toHaveLength(2))
    expect(words.map(({ body }) => body)).toEqual([
      { id: expect.stringMatching(/^[0-9a-f-]{36}$/), text: '?' },
      { id: expect.stringMatching(/^[0-9a-f-]{36}$/), text: 'b'.repeat(1000) },
    ])
    expect(new Set(words.map(({ key }) => key)).size).toBe(2)
    expect(new Set(words.map(({ body }) => body.id)).size).toBe(2)
    const shown = within(screen.getByRole('list', { name: help.detail.words })).getAllByRole('definition')
    expect(shown.map((item) => item.textContent)).toEqual(['?', 'b'.repeat(1000)])
  })

  it('double appui sur « Ajouter un mot » : un seul mot', async () => {
    api()
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const { words } = detail(report(2), { held })
    const user = userEvent.setup()
    monte(`/reglages/aide/${reportId(2)}`)
    await addWord(user, 'Encore ce matin')
    await user.click(screen.getByRole('button', { name: help.detail.add }))
    release()
    expect(await screen.findByText(help.detail.added)).toHaveRole('status')
    expect(words).toHaveLength(1)
  })

  it('un ajout incertain (le réseau coupe) se rejoue avec le même mot et la même clé', { timeout: 15_000 }, async () => {
    api()
    const { words } = detail(report(2), { answer: (attempt) => (attempt === 1 ? HttpResponse.error() : undefined) })
    const user = userEvent.setup()
    monte(`/reglages/aide/${reportId(2)}`)
    await addWord(user, 'Encore ce matin')
    expect(await screen.findByText(help.detail.added, {}, { timeout: 5000 })).toHaveRole('status')
    expect(words).toHaveLength(2)
    expect(words[1]).toEqual(words[0])
  })

  it('réparé entre-temps : l’ajout est refusé avec sa phrase, et le détail relu n’a plus de champ', async () => {
    api()
    // Réparé juste avant l'ajout : le détail relu le dit.
    const conflict = detail(report(2), {
      answer: () => {
        conflict.close('fixed')
        return problem(409, 'signalement_clos')
      },
    })
    const user = userEvent.setup()
    monte(`/reglages/aide/${reportId(2)}`)
    await addWord(user, 'Encore ce matin')
    expect(await screen.findByText(plain(help.detail.refused.closed))).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  })

  it('vingt mots déjà : l’ajout est refusé avec sa phrase, le texte reste', async () => {
    api()
    detail(report(2), { answer: () => problem(409, 'trop_de_mots') })
    const user = userEvent.setup()
    monte(`/reglages/aide/${reportId(2)}`)
    await addWord(user, 'Encore ce matin')
    expect(await screen.findByText(help.detail.refused.tooManyWords)).toBeVisible()
    expect(await wordField()).toHaveValue('Encore ce matin')
  })
})
