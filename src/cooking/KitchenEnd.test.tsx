import { onlineManager } from '@tanstack/react-query'
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionOptions, type CookingBubble } from '../api/ressources/cooking'
import { DRESSING_POLL_MS } from '../api/ressources/cooking-dressing'
import type { PantryCard } from '../api/ressources/cooking-end'
import type { Kitchen, KitchenTimer } from '../api/ressources/cooking-kitchen'
import { verifieAxe } from '../test/axe'
import { expectBackCloses } from '../test/back'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId } from '../test/cooking'
import { bubble, bubbleText, plain } from '../test/home'
import { fakeDressing, recipe } from '../test/dressing'
import { card, CURRY, fakeKitchen, kitchen, LASAGNES, MY_COOK, SYNC_TOKEN } from '../test/kitchen'
import { fakeStoring } from '../test/storing'

// La pause, l'arrêt et la fin (§ 11.6), la carte du placard (§ 12.4), sur le VRAI arbre de routes : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(ME)))
})
afterEach(() => {
  vi.useRealTimers()
  server.resetHandlers()
})
afterAll(() => server.close())

const ID = sessionId(1)
const ONIONS = '00000000-0000-4000-8000-0000000f0001'
const FLOUR = '00000000-0000-4000-8000-0000000f0002'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const PAUSED = 'En pause. Les minuteurs continuent. On reprend quand tu veux.'
const RECIPES = [
  { recipe_id: LASAGNES, title: 'Lasagnes', image_id: null, servings: 4, recipe_servings: 4 },
  { recipe_id: CURRY, title: 'Curry', image_id: null, servings: 4, recipe_servings: 4 },
]
const NO_PANTRY: PantryCard = { items: [], uncountable: 0 }
const PANTRY: PantryCard = {
  items: [
    { food_id: ONIONS, label: 'Oignons', measure: 'count', before: 5, after: 2, unit: null, volume: false },
    { food_id: FLOUR, label: 'Farine', measure: 'mass', before: 500, after: 200, unit: null, volume: false },
  ],
  uncountable: 2,
}
const ENDED: NonNullable<Kitchen['finished']> = { real_min: 112, planned_min: 110, delta_min: 2, proposals: [] }

function open(script: Parameters<typeof fakeKitchen>[1], bubble?: CookingBubble) {
  const cooking = fakeCooking(server, [session(1, { state: 'cooking', recipes: RECIPES })], { bubble })
  const api = fakeKitchen(server, script)
  // Finie, la cuisine mène au dressage.
  fakeDressing(server, ID, [recipe(LASAGNES)])
  return { api, cooking, ...mount(`/cuisiner/session/${ID}/cuisine`) }
}

/** Une phrase entière, gras compris (« **En pause.** Les minuteurs… »), espaces insécables ramenés à des espaces. */
const phrase = (text: string) => (_: string, element: Element | null) =>
  element instanceof HTMLParagraphElement && plain(element.textContent) === text
const gesture = (name: string) => screen.findByRole('heading', { level: 2, name })
const said = () => screen.getByRole('status', { name: 'Popote' }).textContent?.replace(/\s+/g, ' ').trim()
const more = () => screen.getByRole('button', { name: 'Plus d’actions' })
/** Ce que montre l'écran en pause, à la place des cartes. */
const paused = () => screen.findByRole('region', { name: 'La pause' })
const running = (id: string): KitchenTimer => ({
  id,
  step_id: null,
  label_code: null,
  appliance: null,
  recipe_ids: [],
  ends_at: '2026-11-14T10:08:00Z',
  state: 'running',
})

async function fromMore(user: ReturnType<typeof open>['user'], name: string) {
  await user.click(more())
  await user.click(await screen.findByRole('button', { name }))
}

/** Répondre « Oui » ou « Non » à chaque question de la feuille, dans l'ordre. */
async function answer(user: ReturnType<typeof open>['user'], sheet: HTMLElement, answers: [string, 'Oui' | 'Non'][]) {
  for (const [question, said] of answers) {
    await user.click(within(await within(sheet).findByRole('group', { name: (name) => plain(name) === question })).getByRole('button', { name: said }))
  }
}

describe('la pause (§ 11.6)', () => {
  it('« Pause » dans « … » : le geste part, la cuisine se met en pause, les cartes s’effacent, les minuteurs restent', async () => {
    const { api, user } = open({ screens: { me: kitchen({ current: card('c1'), timers: [running('t1')] }) } })
    await gesture('Émince 3 oignons.')

    await fromMore(user, 'Pause')

    // Les cartes s'en vont sous le doigt : le focus va à ce que dit la pause.
    expect(within(await paused()).getByText(phrase(PAUSED))).toHaveFocus()
    expect(api.pauses).toEqual([{ key: expect.stringMatching(UUID), kind: 'pause' }])
    expect(screen.queryByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Fait' })).not.toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Pendant ce temps' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reprendre' })).toBeInTheDocument()
    await user.click(more())
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument()
  })

  it('se voit de l’autre téléphone : la relecture dit la pause, sans aucun geste d’ici', async () => {
    const { api } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')

    api.change('me', { session_state: 'paused' })
    await act(() => vi.advanceTimersByTimeAsync(3_000))

    const panel = await paused()
    expect(within(panel).getByText(phrase(PAUSED))).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Reprendre' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Fait' })).not.toBeInTheDocument()
    expect(api.pauses).toEqual([])
  })

  it('sans réseau, la pause se garde en file : l’écran est en pause tout de suite, le geste part au retour avec son jeton', async () => {
    const { api, user } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    act(() => onlineManager.setOnline(false))

    await fromMore(user, 'Pause')

    expect(within(await paused()).getByText(phrase(PAUSED))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Fait' })).not.toBeInTheDocument()
    // Sans réseau, ni « Reprendre » ni « Arrêter la session » : ils ne partiraient pas.
    expect(screen.queryByRole('button', { name: 'Reprendre' })).not.toBeInTheDocument()
    expect(api.pauses).toEqual([])

    act(() => onlineManager.setOnline(true))

    await waitFor(() =>
      expect(api.pauses).toEqual([
        { key: expect.stringMatching(UUID), kind: 'pause', sync_token: SYNC_TOKEN, elapsed_ms: expect.any(Number) },
      ]),
    )
    await screen.findByRole('button', { name: 'Reprendre' })
  })

  it('une pause refusée le dit dans la bulle, et les cartes reviennent', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onPause: () => problem(409, 'session_etat_incompatible'),
    })
    await gesture('Émince 3 oignons.')

    await fromMore(user, 'Pause')

    await waitFor(() => expect(said()).toBe('La pause n’est pas partie. Réessaie.'))
    await gesture('Émince 3 oignons.')
    expect(screen.queryByRole('region', { name: 'La pause' })).not.toBeInTheDocument()
  })

  it('« Reprendre » repart pour tout le monde : l’API le reçoit avec sa clé, et la carte revient', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ session_state: 'paused', current: card('c1') }) },
      onResume: (_, change) => change('me', { session_state: 'cooking' }),
    })

    await user.click(await screen.findByRole('button', { name: 'Reprendre' }))

    await gesture('Émince 3 oignons.')
    expect(api.resumptions).toEqual([expect.any(String)])
    expect(screen.queryByRole('region', { name: 'La pause' })).not.toBeInTheDocument()
  })

  // « Reprendre », qui avait le focus, part avec la pause : la carte donnée le prend, pas `body` (comme après « Fait »).
  it.each([
    ['en cuisine', kitchen({ session_state: 'paused', current: card('c1') })],
    ['parti, la reprise me remet en cuisine', kitchen({ session_state: 'paused', my_cook_id: null, current: null })],
  ])('« Reprendre » (%s) : la carte donnée a le focus', async (_situation, paused) => {
    const { user } = open({
      screens: { me: paused },
      onResume: (_, change) => change('me', { session_state: 'cooking', my_cook_id: MY_COOK, current: card('c1') }),
    })

    await user.click(await screen.findByRole('button', { name: 'Reprendre' }))

    const given = await gesture('Émince 3 oignons.')
    await waitFor(() => expect(given).toHaveFocus())
  })

  it('« Reprendre » qui ne part pas le dit dans la bulle, et la pause reste', async () => {
    const { user } = open({
      screens: { me: kitchen({ session_state: 'paused', current: card('c1') }) },
      onResume: () => problem(409, 'session_etat_incompatible'),
    })

    await user.click(await screen.findByRole('button', { name: 'Reprendre' }))

    await waitFor(() => expect(said()).toBe('« Reprendre » n’est pas parti. Réessaie.'))
    expect(within(await paused()).getByText(phrase(PAUSED))).toBeInTheDocument()
  })

  it('« Reprendre » sans personne en cuisine, par qui n’en est pas : la bulle dit qu’un cuisinier revient d’abord, la pause reste', async () => {
    const { user } = open({
      screens: { me: kitchen({ session_state: 'paused', my_cook_id: null, current: null }) },
      onResume: () => problem(409, 'personne_en_cuisine'),
    })

    await user.click(await screen.findByRole('button', { name: 'Reprendre' }))

    await waitFor(() => expect(said()).toBe('Personne n’est en cuisine : un cuisinier dit d’abord « Je suis là ! ».'))
    expect(within(await paused()).getByText(phrase(PAUSED))).toBeInTheDocument()
  })

  it.each([
    ['plus de 24 heures', '2026-11-13T11:59:00Z', 'On reprend, ou on arrête ?'],
    ['moins de 24 heures', '2026-11-13T12:01:00Z', PAUSED],
  ])('en pause depuis %s (%s), la bulle dit « %s »', async (_, since, text) => {
    vi.setSystemTime(new Date('2026-11-14T12:00:00Z'))
    const { cooking } = open({ screens: { me: kitchen({ session_state: 'paused' }) } }, { situation: 'paused', session_id: ID, since })

    const panel = await paused()
    await waitFor(() => expect(cooking.reads).toContain('state'))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(within(panel).getByText(phrase(text))).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Reprendre' })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Arrêter la session' })).toBeInTheDocument()
  })

  it('la pause d’une autre session dans la bulle du monde ne pose pas la question', async () => {
    vi.setSystemTime(new Date('2026-11-14T12:00:00Z'))
    const { cooking } = open(
      { screens: { me: kitchen({ session_state: 'paused' }) } },
      { situation: 'paused', session_id: sessionId(2), since: '2026-11-12T10:00:00Z' },
    )

    const panel = await paused()
    await waitFor(() => expect(cooking.reads).toContain('state'))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(within(panel).getByText(phrase(PAUSED))).toBeInTheDocument()
  })

  it('n’a aucune violation axe', async () => {
    const { container } = open({ screens: { me: kitchen({ session_state: 'paused', timers: [running('t1')] }) } })
    await screen.findByRole('button', { name: 'Reprendre' })
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('« Arrêter la session » (§ 11.6, § 12.4)', () => {
  const questions = {
    recipes: [
      { recipe_id: LASAGNES, started: true },
      { recipe_id: CURRY, started: false },
    ],
    pantry: NO_PANTRY,
  }

  it('le retour arrière du navigateur ferme « … », puis la feuille qu’il ouvre, et laisse en cuisine', async () => {
    const { user, routeur } = open({ screens: { me: kitchen({ current: card('c1') }) }, stopPreview: () => questions })
    await gesture('Émince 3 oignons.')
    await expectBackCloses(routeur, async () => {
      await user.click(more())
      return screen.findByRole('dialog', { name: 'En cuisine' })
    })
    await expectBackCloses(routeur, async () => {
      await fromMore(user, 'Arrêter la session')
      return screen.findByRole('dialog', { name: 'Arrêter la session' })
    })
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
  })

  it('demande chaque recette pas finie, puis arrête : les cuites vont au rangement, les autres non', async () => {
    const { api, cooking, routeur, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      stopPreview: () => questions,
      // L'API rend le bilan d'une session arrêtée avec une recette cuite ; ses étapes pas faites le restent.
      onStop: (_, change) => {
        change('me', { session_state: 'to_store', current: null, finished: ENDED })
        cooking.change(ID, { state: 'to_store' })
      },
    })
    await gesture('Émince 3 oignons.')
    // Sans offre de l'API (`forced_finish`), pas de « Terminer quand même ».
    expect(screen.queryByRole('button', { name: 'Terminer quand même' })).not.toBeInTheDocument()

    await fromMore(user, 'Arrêter la session')
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    await answer(user, sheet, [
      ['« Lasagnes » : c’est cuit ?', 'Oui'],
      ['« Curry » : c’est cuit ?', 'Non'],
    ])
    await user.click(within(sheet).getByRole('button', { name: 'Arrêter la session' }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/ranger`))
    expect(api.stops).toEqual([
      {
        body: { cooked: { [LASAGNES]: true, [CURRY]: false }, pantry_corrections: [], touch_pantry: true },
        idempotencyKey: expect.any(String),
      },
    ])
    // Le curry pas commencé laisse ses ingrédients au placard : la lecture ne le nomme pas.
    expect(api.stopPreviews).toEqual([[]])
    // Un arrêt ne fête rien : « C'est cuit ! » est la dernière étape faite. On dresse.
    await waitFor(() => expect(bubbleText()).toBe('On dresse ! 4 barquettes.'))
    expect(screen.queryByRole('heading', { name: 'C’est cuit\u202f!' })).not.toBeInTheDocument()
  })

  // Vérification finale du 18/12 : un double toucher sur « Non » répondait aussi à la question suivante, sans retour possible.
  it('un double toucher ne répond qu’à la question lue, et chaque réponse se change jusqu’à l’arrêt', async () => {
    const { api, user } = open({ screens: { me: kitchen({ current: card('c1') }) }, stopPreview: () => questions })
    await gesture('Émince 3 oignons.')

    await fromMore(user, 'Arrêter la session')
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    const lasagnes = await within(sheet).findByRole('group', { name: (name) => plain(name) === '« Lasagnes » : c’est cuit ?' })
    await user.dblClick(within(lasagnes).getByRole('button', { name: 'Non' }))

    const curry = await within(sheet).findByRole('group', { name: (name) => plain(name) === '« Curry » : c’est cuit ?' })
    const pressed = (group: HTMLElement) => within(group).getAllByRole('button').map((button) => button.getAttribute('aria-pressed'))
    expect(pressed(lasagnes)).toEqual(['false', 'true'])
    expect(pressed(curry)).toEqual(['false', 'false'])
    expect(within(sheet).queryByRole('button', { name: 'Arrêter la session' })).not.toBeInTheDocument()

    await answer(user, sheet, [
      ['« Curry » : c’est cuit ?', 'Non'],
      ['« Lasagnes » : c’est cuit ?', 'Oui'],
    ])
    expect(pressed(lasagnes)).toEqual(['true', 'false'])
    await user.click(within(sheet).getByRole('button', { name: 'Arrêter la session' }))
    await waitFor(() => expect(api.stops.map(({ body }) => body.cooked)).toEqual([{ [LASAGNES]: true, [CURRY]: false }]))
  })

  // Vérification finale du 18/12 : « Oui » et « Non » restaient blancs tous les deux, la réponse donnée ne se relisait pas.
  it('chaque réponse donnée se voit : son bouton est plein, l’autre reste blanc, et rien n’est plein avant de répondre', async () => {
    const { user } = open({ screens: { me: kitchen({ current: card('c1') }) }, stopPreview: () => questions })
    await gesture('Émince 3 oignons.')

    await fromMore(user, 'Arrêter la session')
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    const lasagnes = await within(sheet).findByRole('group', { name: (name) => plain(name) === '« Lasagnes » : c’est cuit ?' })
    const filled = (group: HTMLElement) => within(group).getAllByRole('button').map((button) => button.classList.contains('bouton--jaune'))
    expect(filled(lasagnes)).toEqual([false, false])

    await answer(user, sheet, [['« Lasagnes » : c’est cuit ?', 'Non']])
    const curry = await within(sheet).findByRole('group', { name: (name) => plain(name) === '« Curry » : c’est cuit ?' })
    await answer(user, sheet, [['« Curry » : c’est cuit ?', 'Oui']])
    expect(filled(lasagnes)).toEqual([false, true])
    expect(filled(curry)).toEqual([true, false])
  })

  it('sans aucune recette cuite, la session est arrêtée : retour à l’entrée de Cuisiner', async () => {
    const { api, cooking, routeur, user } = open({
      screens: { me: kitchen({ session_state: 'paused' }) },
      stopPreview: () => ({ recipes: [{ recipe_id: CURRY, started: false }], pantry: NO_PANTRY }),
      onStop: (_, change) => {
        change('me', { session_state: 'stopped' })
        cooking.change(ID, { state: 'stopped' })
      },
    })

    await user.click(await screen.findByRole('button', { name: 'Arrêter la session' }))
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    await answer(user, sheet, [['« Curry » : c’est cuit ?', 'Non']])
    await user.click(within(sheet).getByRole('button', { name: 'Arrêter la session' }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/cuisiner'))
    expect(api.stops.map(({ body }) => body.cooked)).toEqual([{ [CURRY]: false }])
  })

  it('une recette commencée et pas cuite montre la carte du placard : on corrige ce qui reste, et l’arrêt l’envoie', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      stopPreview: (notCooked) => ({ ...questions, pantry: notCooked.length === 0 ? NO_PANTRY : PANTRY }),
    })
    await gesture('Émince 3 oignons.')

    await fromMore(user, 'Arrêter la session')
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    await answer(user, sheet, [
      ['« Lasagnes » : c’est cuit ?', 'Non'],
      ['« Curry » : c’est cuit ?', 'Non'],
    ])

    expect(await within(sheet).findByText('Je retire du placard ce que la session a pris.')).toBeInTheDocument()
    expect(api.stopPreviews).toEqual([[], [LASAGNES]])
    const see = within(sheet).getByRole('button', { name: 'Voir' })
    expect(see).toHaveAttribute('aria-expanded', 'false')
    expect(within(sheet).queryByRole('button', { name: 'Oignons\u202f: 5, il en reste 2' })).not.toBeInTheDocument()
    await user.click(see)
    expect(see).toHaveAttribute('aria-expanded', 'true')
    expect(within(sheet).getByRole('button', { name: 'Farine\u202f: 500\u00a0g, il en reste 200\u00a0g' })).toBeInTheDocument()
    expect(within(sheet).getByText('2 ingrédients que je ne sais pas compter')).toBeInTheDocument()

    await user.click(within(sheet).getByRole('button', { name: 'Oignons\u202f: 5, il en reste 2' }))
    const field = within(sheet).getByRole('textbox', { name: 'Oignons\u202f: il en reste combien, en pièces\u202f?' })
    await user.clear(field)
    await user.type(field, '2,5')
    await user.click(within(sheet).getByRole('button', { name: 'Garder' }))
    expect(within(sheet).getByText('Un nombre entier, de 0 à 5.')).toBeInTheDocument()
    expect(field).toHaveFocus()
    await user.clear(field)
    // Retirer du placard n'y ajoute rien : il ne peut pas rester plus d'oignons qu'il n'y en avait.
    await user.type(field, '6')
    await user.click(within(sheet).getByRole('button', { name: 'Garder' }))
    expect(within(sheet).getByText('Au plus 5, ce que le placard avait.')).toBeInTheDocument()
    expect(field).toHaveFocus()
    await user.clear(field)
    await user.type(field, '3')
    await user.click(within(sheet).getByRole('button', { name: 'Garder' }))
    expect(within(sheet).getByRole('button', { name: 'Oignons\u202f: 5, il en reste 3' })).toBeInTheDocument()

    await user.click(within(sheet).getByRole('button', { name: 'Arrêter la session' }))

    await waitFor(() =>
      expect(api.stops.map(({ body }) => body)).toEqual([
        { cooked: { [LASAGNES]: false, [CURRY]: false }, pantry_corrections: [{ food_id: ONIONS, remaining: 3 }], touch_pantry: true },
      ]),
    )
  })

  it('« Ne touche pas au placard » laisse tout tel quel, corrections comprises', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      stopPreview: (notCooked) => ({ ...questions, pantry: notCooked.length === 0 ? NO_PANTRY : PANTRY }),
    })
    await gesture('Émince 3 oignons.')
    await fromMore(user, 'Arrêter la session')
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    await answer(user, sheet, [
      ['« Lasagnes » : c’est cuit ?', 'Non'],
      ['« Curry » : c’est cuit ?', 'Oui'],
    ])
    await user.click(await within(sheet).findByRole('button', { name: 'Voir' }))
    await user.click(within(sheet).getByRole('button', { name: 'Farine\u202f: 500\u00a0g, il en reste 200\u00a0g' }))
    const field = within(sheet).getByRole('textbox', { name: 'Farine\u202f: il en reste combien, en grammes\u202f?' })
    await user.clear(field)
    await user.type(field, '350')
    await user.click(within(sheet).getByRole('button', { name: 'Garder' }))

    await user.click(within(sheet).getByRole('switch', { name: 'Ne touche pas au placard' }))
    expect(within(sheet).queryByRole('button', { name: 'Farine\u202f: 500\u00a0g, il en reste 350\u00a0g' })).not.toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Arrêter la session' }))

    await waitFor(() =>
      expect(api.stops.map(({ body }) => body)).toEqual([
        { cooked: { [LASAGNES]: false, [CURRY]: true }, pantry_corrections: [], touch_pantry: false },
      ]),
    )
  })

  it('la cuisine a bougé entre-temps (`recettes_a_revoir`) : rien n’est arrêté, Popote le dit et redemande', async () => {
    let stops = 0
    let preview = 0
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      stopPreview: () => {
        preview += 1
        return preview === 1 ? { recipes: [{ recipe_id: CURRY, started: false }], pantry: NO_PANTRY } : questions
      },
      onStop: () => {
        stops += 1
        if (stops === 1) return problem(409, 'recettes_a_revoir')
      },
    })
    await gesture('Émince 3 oignons.')
    await fromMore(user, 'Arrêter la session')
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    await answer(user, sheet, [['« Curry » : c’est cuit ?', 'Oui']])
    await user.click(within(sheet).getByRole('button', { name: 'Arrêter la session' }))

    expect(await within(sheet).findByText(phrase('Ça a bougé en cuisine : je redemande.'))).toBeInTheDocument()
    await answer(user, sheet, [
      ['« Lasagnes » : c’est cuit ?', 'Oui'],
      ['« Curry » : c’est cuit ?', 'Oui'],
    ])
    await user.click(within(sheet).getByRole('button', { name: 'Arrêter la session' }))

    await waitFor(() => expect(api.stops).toHaveLength(2))
    expect(api.stops.map(({ body }) => body.cooked)).toEqual([{ [CURRY]: true }, { [LASAGNES]: true, [CURRY]: true }])
    expect(api.stops[0]?.idempotencyKey).not.toBe(api.stops[1]?.idempotencyKey)
  })

  it('une farine qu’on ne peut pas garder dit sa borne en grammes', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      stopPreview: (notCooked) => ({ ...questions, pantry: notCooked.length === 0 ? NO_PANTRY : PANTRY }),
    })
    await gesture('Émince 3 oignons.')
    await fromMore(user, 'Arrêter la session')
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    await answer(user, sheet, [
      ['« Lasagnes » : c’est cuit ?', 'Non'],
      ['« Curry » : c’est cuit ?', 'Non'],
    ])
    await user.click(await within(sheet).findByRole('button', { name: 'Voir' }))
    await user.click(within(sheet).getByRole('button', { name: 'Farine\u202f: 500\u00a0g, il en reste 200\u00a0g' }))
    const field = within(sheet).getByRole('textbox', { name: 'Farine\u202f: il en reste combien, en grammes\u202f?' })
    await user.clear(field)
    await user.type(field, '1200')
    await user.click(within(sheet).getByRole('button', { name: 'Garder' }))

    expect(within(sheet).getByText('Au plus 500 g, ce que le placard avait.')).toBeInTheDocument()
    expect(field).toHaveFocus()
  })

  it('le placard a baissé entre-temps (`correction_au_dela_du_placard`) : rien n’est arrêté, Popote le dit et redemande', async () => {
    let stops = 0
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      stopPreview: (notCooked) => ({ ...questions, pantry: notCooked.length === 0 ? NO_PANTRY : PANTRY }),
      onStop: () => {
        stops += 1
        if (stops === 1) return problem(422, 'correction_au_dela_du_placard')
      },
    })
    await gesture('Émince 3 oignons.')
    await fromMore(user, 'Arrêter la session')
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    const both: [string, 'Oui' | 'Non'][] = [
      ['« Lasagnes » : c’est cuit ?', 'Non'],
      ['« Curry » : c’est cuit ?', 'Non'],
    ]
    await answer(user, sheet, both)
    await user.click(await within(sheet).findByRole('button', { name: 'Voir' }))
    await user.click(within(sheet).getByRole('button', { name: 'Oignons\u202f: 5, il en reste 2' }))
    const field = within(sheet).getByRole('textbox', { name: 'Oignons\u202f: il en reste combien, en pièces\u202f?' })
    await user.clear(field)
    await user.type(field, '4')
    await user.click(within(sheet).getByRole('button', { name: 'Garder' }))
    await user.click(within(sheet).getByRole('button', { name: 'Arrêter la session' }))

    expect(await within(sheet).findByText(phrase('Ça a bougé en cuisine : je redemande.'))).toBeInTheDocument()
    await answer(user, sheet, both)
    await user.click(await within(sheet).findByRole('button', { name: 'Arrêter la session' }))

    await waitFor(() => expect(api.stops).toHaveLength(2))
    expect(api.stops.map(({ body }) => body.pantry_corrections)).toEqual([[{ food_id: ONIONS, remaining: 4 }], []])
  })

  it('un arrêt qui ne part pas le dit, et garde les réponses pour réessayer avec la même clé', async () => {
    let stops = 0
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      stopPreview: () => ({ recipes: [{ recipe_id: CURRY, started: false }], pantry: NO_PANTRY }),
      onStop: () => {
        stops += 1
        if (stops === 1) return problem(400, 'requete_invalide')
      },
    })
    await gesture('Émince 3 oignons.')
    await fromMore(user, 'Arrêter la session')
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    await answer(user, sheet, [['« Curry » : c’est cuit ?', 'Non']])
    await user.click(within(sheet).getByRole('button', { name: 'Arrêter la session' }))

    expect(await within(sheet).findByText(phrase('Ce n’est pas parti. Réessaie.'))).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Arrêter la session' }))

    await waitFor(() => expect(api.stops).toHaveLength(2))
    expect(api.stops[1]?.idempotencyKey).toBe(api.stops[0]?.idempotencyKey)
  })

  it('n’a aucune violation axe, carte du placard dépliée', async () => {
    const { container, user } = open({
      screens: { me: kitchen({ session_state: 'paused' }) },
      stopPreview: () => ({ recipes: [{ recipe_id: LASAGNES, started: true }], pantry: PANTRY }),
    })
    await user.click(await screen.findByRole('button', { name: 'Arrêter la session' }))
    const sheet = await screen.findByRole('dialog', { name: 'Arrêter la session' })
    await answer(user, sheet, [['« Lasagnes » : c’est cuit ?', 'Non']])
    await user.click(await within(sheet).findByRole('button', { name: 'Voir' }))
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('« Terminer quand même » (§ 11.6)', () => {
  const offer = {
    steps: [{ step_id: 's9', label_code: null, text: 'Gratine 5 minutes.', recipe_ids: [LASAGNES], cook_id: null }],
    recipe_ids: [LASAGNES],
  }

  it('n’apparaît que quand l’API l’offre : nomme les étapes qui restent, demande chaque recette, puis termine', async () => {
    const { api, cooking, routeur, user } = open({
      screens: { me: kitchen({ forced_finish: offer }) },
      onForcedFinish: (_, change) => {
        change('me', { session_state: 'to_store', forced_finish: null })
        cooking.change(ID, { state: 'to_store' })
      },
    })

    await user.click(await screen.findByRole('button', { name: 'Terminer quand même' }))
    const sheet = await screen.findByRole('dialog', { name: 'Terminer quand même' })
    expect(within(sheet).getByText('Gratine 5 minutes.')).toBeInTheDocument()
    await answer(user, sheet, [['« Lasagnes » : c’est cuit ?', 'Oui']])
    await user.click(within(sheet).getByRole('button', { name: 'Terminer quand même' }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/ranger`))
    expect(api.forcedFinishes).toEqual([{ body: { cooked: { [LASAGNES]: true } }, idempotencyKey: expect.any(String) }])
  })

  it('plus offert entre-temps (`terminer_impossible`) : la feuille se ferme avec l’offre', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ forced_finish: offer }) },
      onForcedFinish: (_, change) => {
        change('me', { forced_finish: null, current: card('c1') })
        return problem(409, 'terminer_impossible')
      },
    })

    await user.click(await screen.findByRole('button', { name: 'Terminer quand même' }))
    const sheet = await screen.findByRole('dialog', { name: 'Terminer quand même' })
    await answer(user, sheet, [['« Lasagnes » : c’est cuit ?', 'Non']])
    await user.click(within(sheet).getByRole('button', { name: 'Terminer quand même' }))

    await gesture('Émince 3 oignons.')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Terminer quand même' })).not.toBeInTheDocument())
    expect(api.forcedFinishes).toHaveLength(1)
  })
})

describe('« C’est cuit ! » (§ 11.6)', () => {
  /** La dernière étape : son « Fait » finit la cuisine, toutes les étapes sont faites, et la session passe au rangement. */
  function lastStep(finished: typeof ENDED) {
    const opened = open({
      screens: { me: kitchen({ current: card('c1'), progress: { done: 30, total: 31 } }) },
      onGesture: (sent, change) => {
        if (sent.kind !== 'done') return
        change('me', { session_state: 'to_store', current: null, progress: { done: 31, total: 31 }, finished })
        opened.cooking.change(ID, { state: 'to_store' })
      },
    })
    return opened
  }

  it.each([
    [ENDED, '1 h 52, presque pile.'],
    [{ ...ENDED, real_min: 102, delta_min: -8 }, '1 h 42, 8 min de moins que prévu.'],
    [{ ...ENDED, real_min: 122, delta_min: 12 }, '2 h 02, 12 min de plus.'],
    [{ ...ENDED, real_min: 190, delta_min: 80 }, '3 h 10, 1 h 20 de plus.'],
  ])('la dernière étape faite : plein écran, la durée réelle et l’écart au plan (%#)', async (finished, line) => {
    const { routeur, user } = lastStep(finished)
    await user.click(await screen.findByRole('button', { name: 'Fait' }))

    const heading = await screen.findByRole('heading', { level: 2, name: 'C’est cuit\u202f!' })
    expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/ranger`)
    expect(screen.getByText(phrase(line))).toBeInTheDocument()
    expect(heading).toHaveFocus()
  })

  it('ne se montre qu’une fois : « On range », puis revenir au rangement ne le remontre pas', async () => {
    const { routeur, user } = lastStep(ENDED)
    await user.click(await screen.findByRole('button', { name: 'Fait' }))
    await user.click(await screen.findByRole('button', { name: 'On range' }))

    expect(screen.queryByRole('heading', { name: 'C’est cuit\u202f!' })).not.toBeInTheDocument()
    await waitFor(() => expect(bubbleText()).toBe('On dresse ! 4 barquettes.'))
    expect(bubble()).toHaveFocus()
    await act(() => routeur.navigate({ to: '/cuisiner' }))
    await act(() => routeur.navigate({ to: '/cuisiner/session/$id/ranger', params: { id: ID } }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/ranger`))
    expect(screen.queryByRole('heading', { name: 'C’est cuit\u202f!' })).not.toBeInTheDocument()
  })

  /** L'autre téléphone range pendant que celui-ci fête. Posé après « C'est cuit ! » : ce faux rend aussi la cuisine, rangée. */
  function storeElsewhere(opened: ReturnType<typeof lastStep>) {
    fakeStoring(server, ID, { dressing: fakeDressing(server, ID, [recipe(LASAGNES)]), cooking: opened.cooking }).storeElsewhere()
  }
  const storedElsewhere = (_: string, element: Element | null) =>
    element instanceof HTMLParagraphElement && plain(element.textContent).startsWith('Léa a déjà tout rangé : 4 parts, cuites')

  it('l’autre range pendant « C’est cuit ! » : l’écran passe seul à ce qu’il a rangé', async () => {
    const opened = lastStep(ENDED)
    await opened.user.click(await screen.findByRole('button', { name: 'Fait' }))
    await screen.findByRole('heading', { level: 2, name: 'C’est cuit\u202f!' })

    storeElsewhere(opened)
    await act(() => vi.advanceTimersByTimeAsync(DRESSING_POLL_MS))

    await screen.findByText(storedElsewhere)
    expect(screen.queryByRole('heading', { name: 'C’est cuit\u202f!' })).not.toBeInTheDocument()
    expect(opened.routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/ranger`)
  })

  it('la session relue rangée avant le dressage, pendant « C’est cuit ! » : l’écran dit ce que l’autre a rangé, sans partir', async () => {
    const opened = lastStep(ENDED)
    await opened.user.click(await screen.findByRole('button', { name: 'Fait' }))
    await screen.findByRole('heading', { level: 2, name: 'C’est cuit\u202f!' })

    storeElsewhere(opened)
    await act(() => opened.queryClient.refetchQueries({ queryKey: sessionOptions(ID).queryKey }))

    await screen.findByText(storedElsewhere)
    expect(opened.routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/ranger`)
  })

  it('n’a aucune violation axe', async () => {
    const { container, user } = lastStep(ENDED)
    await user.click(await screen.findByRole('button', { name: 'Fait' }))
    await screen.findByRole('heading', { name: 'C’est cuit\u202f!' })
    expect(await verifieAxe(container)).toEqual([])
  })
})
