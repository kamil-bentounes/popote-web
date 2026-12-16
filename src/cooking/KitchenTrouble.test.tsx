import { onlineManager } from '@tanstack/react-query'
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { KITCHEN_POLL_MS, type OtherCard, type OtherCook } from '../api/ressources/cooking-kitchen'
import { verifieAxe } from '../test/axe'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId } from '../test/cooking'
import { LEA } from '../test/foyer'
import { card, CURRY, fakeKitchen, kitchen, LASAGNES, LEA_COOK, MY_COOK, TOM } from '../test/kitchen'
import { crew } from '../test/plan'

// « Passer », « Un souci », un cuisinier qui s'en va et un appareil pris (§ 11.2, § 11.4), sur le VRAI arbre de routes : seule l'API
// est simulée.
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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const recipe = (recipe_id: string, title: string) => ({ recipe_id, title, image_id: null, servings: 4, recipe_servings: 4 })
/** La fin que le plan refait annonce : 12 h 30 à Paris. */
const LATER = '2026-11-14T11:30:00Z'

function open(script: Parameters<typeof fakeKitchen>[1]) {
  const cooking = fakeCooking(server, [session(1, { state: 'cooking', recipes: [recipe(CURRY, 'Curry'), recipe(LASAGNES, 'Lasagnes')] })])
  const api = fakeKitchen(server, script)
  return { api, cooking, ...mount(`/cuisiner/session/${ID}/cuisine`) }
}

const lea: OtherCook = { cook_id: LEA_COOK, person_id: LEA.id, display_name: null, current: null }
const tom: OtherCook = { cook_id: TOM, person_id: null, display_name: 'Tom', current: null }
/** Un cuisinier d'un autre compte, qui n'est plus du foyer : « Quelqu’un ». */
const someone: OtherCook = { cook_id: TOM, person_id: 'p9', display_name: null, current: null }
const next = card('c2', { text: 'Rince le riz.' })
const gesture = (name: string) => screen.findByRole('heading', { level: 2, name })
const button = (name: string) => screen.getByRole('button', { name })
const said = () => screen.getByRole('status', { name: 'Popote' }).textContent?.replace(/\s+/g, ' ').trim()
const more = () => button('Plus d’actions')

describe('« Passer » (§ 11.2)', () => {
  it('remet l’étape à plus tard : la carte suivante arrive et prend le focus, puis la bulle le dit avec la nouvelle fin', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onGesture: (_, change) => change('me', { current: next, finish_at: LATER }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(button('Passer'))

    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Rince le riz.' })).toHaveFocus())
    expect(api.gestures).toEqual([{ key: expect.stringMatching(UUID), kind: 'skip', target_id: 'c1', cook_id: null }])
    await waitFor(() => expect(said()).toBe('Remise à plus tard. Fin vers 12 h 30.'))
  })

  it('une étape qu’une autre attend ne se passe pas : la bulle dit quelles recettes en ont besoin, et la carte reste', async () => {
    const waiting = (step_id: string, recipe_ids: string[]) => ({ step_id, label_code: null, text: 'Monte le plat.', recipe_ids })
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1', { passable: false }) }) },
      onGesture: () => problem(409, 'etape_non_passable', { needed_by: [waiting('l4', [LASAGNES]), waiting('c5', [CURRY, LASAGNES])] }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(button('Passer'))

    await waitFor(() => expect(said()).toBe('On ne peut pas la passer : « Lasagnes » et « Curry » en ont besoin.'))
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
    expect(api.gestures).toHaveLength(1)
  })

  it('le « Passer » d’un cuisinier sans compte ajouté ici porte son cook_id et se nomme par lui', async () => {
    const { api, user } = open({
      screens: {
        me: kitchen({ current: card('c1'), others: [tom] }),
        [TOM]: kitchen({ current: card('t1', { text: 'Lave la salade.' }) }),
      },
    })
    await gesture('Lave la salade.')
    await user.click(button('Passer, pour Tom'))

    await waitFor(() => expect(api.gestures).toEqual([expect.objectContaining({ kind: 'skip', target_id: 't1', cook_id: TOM })]))
  })
})

describe('« Un souci » : c’est raté (§ 11.2)', () => {
  async function failed(user: ReturnType<typeof open>['user'], choice: string) {
    await gesture('Émince 3 oignons.')
    await user.click(button('Un souci'))
    const sheet = screen.getByRole('dialog', { name: 'Un souci' })
    await user.click(within(sheet).getByRole('button', { name: 'C’est raté' }))
    expect(within(sheet).getByText('Raté ?').closest('p')).toHaveTextContent('Raté ? Je la refais, ou on laisse tomber cette recette ?')
    await user.click(within(sheet).getByRole('button', { name: choice }))
  }

  it('je la refais : l’étape et celles qui en dépendent sont dites une à une, puis la nouvelle fin', async () => {
    const redo = [
      { step_id: 'c1', label_code: null, text: 'Émince 3 oignons.', recipe_ids: [CURRY] },
      { step_id: 'c4', label_code: 'preheat' as const, text: null, recipe_ids: [CURRY] },
    ]
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onProblem: (sent, change) => {
        change('me', { current: next, finish_at: LATER })
        return HttpResponse.json({ step_id: sent.step_id, choice: 'redo', redo, dropped_recipe_ids: [], state: 'cooking', finished: null })
      },
    })
    await failed(user, 'Je la refais')

    await waitFor(() => expect(said()).toBe('À refaire : Émince 3 oignons. Préchauffer Fin vers 12 h 30.'))
    expect(api.problems).toEqual([{ key: expect.stringMatching(UUID), kind: 'failed', step_id: 'c1', choice: 'redo' }])
    expect(screen.getByRole('heading', { level: 2, name: 'Rince le riz.' })).toHaveFocus()
  })

  it('la fin que dit la bulle reste celle de l’écran : le recalcul qui la décale ensuite la décale aussi dans la bulle', async () => {
    const redo = [{ step_id: 'c1', label_code: null, text: 'Émince 3 oignons.', recipe_ids: [CURRY] }]
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onProblem: (sent, change) => {
        change('me', { current: next, finish_at: LATER })
        return HttpResponse.json({ step_id: sent.step_id, choice: 'redo', redo, dropped_recipe_ids: [], state: 'cooking', finished: null })
      },
    })
    await failed(user, 'Je la refais')
    await waitFor(() => expect(said()).toBe('À refaire : Émince 3 oignons. Fin vers 12 h 30.'))

    api.change('me', { finish_at: '2026-11-14T11:32:00Z' })
    await act(() => vi.advanceTimersByTimeAsync(KITCHEN_POLL_MS))

    expect(await screen.findByText('Fin vers 12 h 32', { selector: 'p' })).toBeInTheDocument()
    expect(said()).toBe('À refaire : Émince 3 oignons. Fin vers 12 h 32.')
  })

  it('on laisse tomber : la bulle nomme la recette qui ne sera pas dressée', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onProblem: (sent, change) => {
        change('me', { current: next, finish_at: LATER })
        const answer = { step_id: sent.step_id, choice: 'drop', redo: [], dropped_recipe_ids: [CURRY], state: 'cooking', finished: null }
        return HttpResponse.json(answer)
      },
    })
    await failed(user, 'On laisse tomber')

    await waitFor(() => expect(said()).toBe('On laisse tomber « Curry » : la recette ne sera pas dressée. Fin vers 12 h 30.'))
    expect(api.problems).toEqual([expect.objectContaining({ step_id: 'c1', choice: 'drop' })])
  })

  it('sur une étape qui n’est plus la mienne, rien n’est écrit : la nouvelle carte, et « Le plan a changé. »', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onProblem: (_, change) => {
        change('me', { current: next })
        return problem(409, 'plan_perime')
      },
    })
    await failed(user, 'Je la refais')

    expect(await gesture('Rince le riz.')).toBeInTheDocument()
    await waitFor(() => expect(said()).toBe('Le plan a changé. Regarde ta nouvelle carte.'))
  })

  it('un « C’est raté » qui ne part pas le dit, et la carte reste', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onProblem: () => problem(409, 'session_etat_incompatible', { state: 'paused' }),
    })
    await failed(user, 'Je la refais')

    await waitFor(() => expect(said()).toBe('« C’est raté » n’est pas parti. Réessaie.'))
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
  })

  it('un « C’est raté » auquel l’API répond comme à « Il me manque un ingrédient » ne passe pas pour fait', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onProblem: (sent) => HttpResponse.json({ step_id: sent.step_id, outcome: 'noted', state: 'cooking', finished: null }),
    })
    await failed(user, 'Je la refais')

    await waitFor(() => expect(said()).toBe('« C’est raté » n’est pas parti. Réessaie.'))
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
  })
})

describe('le plan qui se refait sans un cuisinier (§ 11.4)', () => {
  it('« Léa s’en va » : le plan se refait sans elle, la bulle le dit avec la nouvelle fin, et elle n’est plus proposée', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1'), others: [lea, someone] }) },
      onDeparture: (_, change) => change('me', { others: [someone], finish_at: LATER }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(more())
    await user.click(await screen.findByRole('button', { name: 'Léa s’en va' }))

    await waitFor(() => expect(said()).toBe('Léa s’en va ? Je refais le plan. Fin vers 12 h 30.'))
    expect(api.departures).toEqual([LEA_COOK])
    await user.click(more())
    expect(screen.queryByRole('button', { name: 'Léa s’en va' })).not.toBeInTheDocument()
  })

  it('le dernier autre cuisinier parti, le plan se refait pour moi seul', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1'), others: [lea] }) },
      onDeparture: (_, change) => change('me', { others: [], finish_at: LATER }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(more())
    await user.click(await screen.findByRole('button', { name: 'Léa s’en va' }))

    await waitFor(() => expect(said()).toBe('Léa s’en va ? Je refais le plan pour toi seul. Fin vers 12 h 30.'))
  })

  // L'autre le dit de son téléphone : celui-ci l'apprend à la relecture, et la bulle le dit comme s'il l'avait dit d'ici (§ 11.4).
  it('Léa s’en va de son téléphone : le mien le dit à la relecture, avec la nouvelle fin', async () => {
    const { api } = open({ screens: { me: kitchen({ current: card('c1'), others: [lea] }) } })
    await gesture('Émince 3 oignons.')

    api.change('me', { others: [], finish_at: LATER })
    await act(() => vi.advanceTimersByTimeAsync(KITCHEN_POLL_MS))

    await waitFor(() => expect(said()).toBe('Léa s’en va ? Je refais le plan pour toi seul. Fin vers 12 h 30.'))
    expect(api.departures).toEqual([])
  })

  it.each<[OtherCard, string]>([
    [{ step_id: 'l1', label_code: null, text: 'Prépare la sauce.' }, 'Prépare la sauce.'],
    [{ step_id: 'l1', label_code: 'preheat', text: null }, 'Préchauffer.'],
  ])('Léa revient de son téléphone : le mien dit ce qu’il lui donne, avec la nouvelle fin', async (current, given) => {
    const { api } = open({ screens: { me: kitchen({ current: card('c1'), others: [someone] }) } })
    await gesture('Émince 3 oignons.')

    api.change('me', { others: [someone, { ...lea, current }], finish_at: LATER })
    await act(() => vi.advanceTimersByTimeAsync(KITCHEN_POLL_MS))

    await waitFor(() => expect(said()).toBe(`Léa est là ! Je lui donne : ${given} Fin vers 12 h 30.`))
    expect(api.arrivals).toEqual([])
  })

  it('Léa revient sans carte prête pour elle : le mien dit le plan refait', async () => {
    const { api } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')

    api.change('me', { others: [lea], finish_at: LATER })
    await act(() => vi.advanceTimersByTimeAsync(KITCHEN_POLL_MS))

    await waitFor(() => expect(said()).toBe('Léa est là ! Je refais le plan. Fin vers 12 h 30.'))
  })

  it('Léa, la dernière en cuisine, s’en va de son téléphone : la pause le dit, la bulle ne promet aucun plan', async () => {
    const { api } = open({ screens: { me: kitchen({ my_cook_id: null, my_absent_cook_id: MY_COOK, others: [lea] }) } })
    expect(await screen.findByText('Tu n’es pas en cuisine.', { selector: 'strong' })).toBeInTheDocument()

    api.change('me', { others: [], session_state: 'paused' })
    await act(() => vi.advanceTimersByTimeAsync(KITCHEN_POLL_MS))

    expect(await screen.findByRole('region', { name: 'La pause' })).toBeInTheDocument()
    expect(said()).toBe('')
  })

  it('plus personne en cuisine : l’API met la session en pause, et la bulle le dit', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: null, others: [lea] }) },
      onDeparture: (cookId, change) => {
        change('me', { others: [], session_state: 'paused' })
        return HttpResponse.json({ cook_id: cookId, present: false, outcome: 'applied', state: 'paused' })
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Plus d’actions' }))
    await user.click(await screen.findByRole('button', { name: 'Léa s’en va' }))

    await waitFor(() => expect(said()).toBe('Plus personne en cuisine : je mets en pause.'))
  })

  it('« Je m’en vais » sur mon téléphone : je pars, la bulle le dit avec la fin, et la cuisine se fait sans moi', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1'), others: [lea] }) },
      onDeparture: (_, change) => change('me', { my_cook_id: null, current: null, finish_at: LATER }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(more())
    await user.click(await screen.findByRole('button', { name: 'Je m’en vais' }))

    await waitFor(() => expect(said()).toBe('C’est noté : je refais le plan sans toi. Fin vers 12 h 30.'))
    expect(api.departures).toEqual([MY_COOK])
    expect(screen.getByText('Tu n’es pas en cuisine.', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Fait' })).not.toBeInTheDocument()
    await user.click(more())
    expect(screen.getByRole('button', { name: 'Léa s’en va' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Je m’en vais' })).not.toBeInTheDocument()
  })

  it('le dernier à partir, c’est moi : l’API met la session en pause, et la bulle le dit', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onDeparture: (cookId, change) => {
        change('me', { my_cook_id: null, current: null, session_state: 'paused' })
        return HttpResponse.json({ cook_id: cookId, present: false, outcome: 'applied', state: 'paused' })
      },
    })
    await gesture('Émince 3 oignons.')
    await user.click(more())
    await user.click(await screen.findByRole('button', { name: 'Je m’en vais' }))

    await waitFor(() => expect(said()).toBe('Plus personne en cuisine : je mets en pause.'))
  })

  it('hors de l’équipage, « Je m’en vais » n’est pas offert, et l’écran le dit au lieu d’une carte', async () => {
    const { user } = open({ screens: { me: kitchen({ my_cook_id: null, others: [lea] }) } })

    expect(await screen.findByText('Tu n’es pas en cuisine.', { selector: 'strong' })).toBeInTheDocument()
    await user.click(more())
    expect(await screen.findByRole('button', { name: 'Léa s’en va' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Je m’en vais' })).not.toBeInTheDocument()
  })

  it('un départ refusé ne change rien : la bulle le dit, et « Je m’en vais » reste offert', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      onDeparture: () => problem(409, 'session_etat_incompatible', { state: 'to_store' }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(more())
    await user.click(await screen.findByRole('button', { name: 'Je m’en vais' }))

    await waitFor(() => expect(said()).toBe('Ce départ n’est pas noté. Réessaie.'))
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toBeInTheDocument()
    await user.click(more())
    expect(screen.getByRole('button', { name: 'Je m’en vais' })).toBeInTheDocument()
  })

  /** Parti (« Je m'en vais ») : l'API nomme encore mon cuisinier, à remettre en cuisine. */
  const away = { my_cook_id: null, my_absent_cook_id: MY_COOK }

  it('parti, « Je suis là ! » me remet en cuisine : une seule arrivée, avec sa clé, puis ma carte, et la bulle le dit avec la fin', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ ...away, others: [lea] }) },
      onArrival: (_, change) => change('me', { my_cook_id: MY_COOK, my_absent_cook_id: null, current: card('c1'), finish_at: LATER }),
    })
    expect(await screen.findByText('Tu n’es pas en cuisine.', { selector: 'strong' })).toBeInTheDocument()
    await user.dblClick(button('Je suis là\u202f!'))

    expect(await gesture('Émince 3 oignons.')).toBeInTheDocument()
    await waitFor(() => expect(said()).toBe('Te revoilà ! Je refais le plan avec toi. Fin vers 12 h 30.'))
    // « Je suis là ! », qui avait le focus, a disparu : il va à la carte qui arrive, pas à `body`.
    expect(screen.getByRole('heading', { level: 2, name: 'Émince 3 oignons.' })).toHaveFocus()
    expect(api.arrivals).toEqual([{ cookId: MY_COOK, idempotencyKey: expect.any(String) }])
    expect(screen.queryByRole('button', { name: 'Je suis là\u202f!' })).not.toBeInTheDocument()
    await user.click(more())
    expect(await screen.findByRole('button', { name: 'Je m’en vais' })).toBeInTheDocument()
  })

  it('en pause, parti, « Je suis là ! » : l’arrivée ne reprend pas la pause, qui dit le retour et prend le focus', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ ...away, session_state: 'paused' }) },
      onArrival: (cookId, change) => {
        change('me', { my_cook_id: MY_COOK, my_absent_cook_id: null })
        return HttpResponse.json({ cook_id: cookId, present: true, outcome: 'applied', state: 'paused' })
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Je suis là\u202f!' }))

    await waitFor(() => expect(api.arrivals).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Je suis là\u202f!' })).not.toBeInTheDocument())
    const pause = within(screen.getByRole('region', { name: 'La pause' }))
    const back = pause.getByText('Te revoilà !', { selector: 'strong' }).closest('[tabindex]')
    expect(back).toHaveTextContent('Te revoilà ! On reprend quand tu veux.')
    expect(back).toHaveFocus()
    expect(pause.getByRole('button', { name: 'Reprendre' })).toBeInTheDocument()
    // Le plan ne se refait qu'à la reprise : la bulle du bas, hors de vue, ne promet rien.
    expect(said()).toBe('')
    expect(api.resumptions).toEqual([])
  })

  it('en cuisine, ou hors de l’équipage, « Je suis là ! » n’est pas offert', async () => {
    const { unmount } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    expect(screen.queryByRole('button', { name: 'Je suis là\u202f!' })).not.toBeInTheDocument()
    unmount()

    open({ screens: { me: kitchen({ my_cook_id: null }) } })
    expect(await screen.findByText('Tu n’es pas en cuisine.', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Je suis là\u202f!' })).not.toBeInTheDocument()
  })

  it('une arrivée refusée ne change rien : la bulle le dit, et « Je suis là ! » reste offert', async () => {
    const { user } = open({
      screens: { me: kitchen(away) },
      onArrival: () => problem(409, 'cuisinier_hors_du_foyer'),
    })
    await user.click(await screen.findByRole('button', { name: 'Je suis là\u202f!' }))

    await waitFor(() => expect(said()).toBe('Ton retour n’est pas noté. Réessaie.'))
    expect(button('Je suis là\u202f!')).toBeInTheDocument()
    expect(screen.getByText('Tu n’es pas en cuisine.', { selector: 'strong' })).toBeInTheDocument()
  })
})

describe('« Le four est pris » (§ 11.4)', () => {
  const out = (...waiting_recipes: { recipe_id: string; removable: boolean }[]) => [
    { appliance: 'four', out_since: '2026-11-14T10:40:00Z', waiting_recipes },
  ]
  const ovenOut = () => screen.getByRole('region', { name: 'Le four est pris' })
  const textOf = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim()

  it('l’équipage n’est lu que « … » ouvert ; le plan se refait sans le four, et la cuisine dit ce qui l’attend, avec les choix du § 10.1', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1') }) },
      crew: crew(),
      onOutage: (appliance, change) => {
        change('me', { current: next, finish_at: LATER, appliances_out: out({ recipe_id: LASAGNES, removable: true }) })
        return HttpResponse.json({ appliance, outcome: 'applied' })
      },
    })
    await gesture('Émince 3 oignons.')
    expect(api.crewReads()).toBe(0)
    await user.click(more())
    await user.click(await screen.findByRole('button', { name: 'Le four est pris' }))

    await waitFor(() => expect(said()).toBe('C’est noté : je refais le plan sans le four. Fin vers 12 h 30.'))
    expect(api.outages).toEqual(['four'])
    expect(textOf(within(ovenOut()).getByText(/attend/))).toBe('Sans le four, « Lasagnes » attend.')
    expect(within(ovenOut()).getByText('Sans le four', { selector: 'strong' })).toBeInTheDocument()
    expect(within(ovenOut()).getByRole('button', { name: 'Je rallume le four' })).toBeInTheDocument()
    expect(within(ovenOut()).getByRole('button', { name: 'Je l’enlève' })).toBeInTheDocument()
    await user.click(more())
    expect(await screen.findByRole('button', { name: 'Les plaques sont prises' })).toBeInTheDocument()
    expect(button('Le four est libre')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Le four est pris' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'L’autocuiseur est pris' })).not.toBeInTheDocument()
  })

  it('l’autre téléphone le voit à sa prochaine lecture, sans rien avoir dit', async () => {
    const { api } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    expect(screen.queryByRole('region', { name: 'Le four est pris' })).not.toBeInTheDocument()

    api.change('me', { appliances_out: out({ recipe_id: CURRY, removable: false }, { recipe_id: LASAGNES, removable: false }) })
    await act(() => vi.advanceTimersByTimeAsync(KITCHEN_POLL_MS))

    await waitFor(() => expect(textOf(within(ovenOut()).getByText(/attendent/))).toBe('Sans le four, « Curry » et « Lasagnes » attendent.'))
    expect(api.outages).toEqual([])
    // Commencées, elles ne quittent plus le menu : seul le retour du four les débloque.
    expect(within(ovenOut()).getAllByRole('button').map((each) => each.textContent)).toEqual(['Je rallume le four'])
  })

  it('« Je rallume le four » le rend à la cuisine : le plan se refait avec lui, et la bulle le dit avec la nouvelle fin', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1'), appliances_out: out({ recipe_id: LASAGNES, removable: true }) }) },
      onReturn: (appliance, change) => {
        change('me', { appliances_out: [], finish_at: LATER })
        return HttpResponse.json({ appliance, outcome: 'applied' })
      },
    })
    await gesture('Émince 3 oignons.')
    await user.click(within(ovenOut()).getByRole('button', { name: 'Je rallume le four' }))

    await waitFor(() => expect(said()).toBe('Le four est de retour : je refais le plan. Fin vers 12 h 30.'))
    expect(api.returns).toEqual([{ appliance: 'four', idempotencyKey: expect.any(String) }])
    expect(screen.queryByRole('region', { name: 'Le four est pris' })).not.toBeInTheDocument()
  })

  it('« Le four est libre », dans « … », le rend aussi quand rien ne l’attend', async () => {
    const { api, user } = open({
      screens: { me: kitchen({ current: card('c1'), appliances_out: out() }) },
      crew: crew(),
      onReturn: (appliance, change) => {
        change('me', { appliances_out: [] })
        return HttpResponse.json({ appliance, outcome: 'applied' })
      },
    })
    await gesture('Émince 3 oignons.')
    expect(screen.queryByRole('region', { name: 'Le four est pris' })).not.toBeInTheDocument()
    await user.click(more())
    await user.click(await screen.findByRole('button', { name: 'Le four est libre' }))

    await waitFor(() => expect(said()).toBe('Le four est de retour : je refais le plan. Fin vers 12 h 20.'))
    expect(api.returns.map(({ appliance }) => appliance)).toEqual(['four'])
  })

  it('« Je les enlève » retire du menu chaque recette qui attend, à la version que rend la précédente', async () => {
    const { cooking, user } = open({
      screens: { me: kitchen({ current: card('c1'), appliances_out: out({ recipe_id: CURRY, removable: true }, { recipe_id: LASAGNES, removable: true }) }) },
    })
    await gesture('Émince 3 oignons.')
    await user.click(within(ovenOut()).getByRole('button', { name: 'Je les enlève' }))

    await waitFor(() => expect(said()).toBe('On laisse tomber « Curry » et « Lasagnes » : les recettes ne seront pas dressées. Fin vers 12 h 20.'))
    expect(cooking.writes.filter(({ method }) => method === 'DELETE')).toEqual([
      { method: 'DELETE', path: `recipes/${CURRY}`, key: null, ifMatch: '"v3"' },
      { method: 'DELETE', path: `recipes/${LASAGNES}`, key: null, ifMatch: '"v4"' },
    ])
  })

  it('une recette commencée reste : seules les autres s’enlèvent, et le bouton les nomme', async () => {
    const { cooking, user } = open({
      screens: { me: kitchen({ current: card('c1'), appliances_out: out({ recipe_id: CURRY, removable: false }, { recipe_id: LASAGNES, removable: true }) }) },
    })
    await gesture('Émince 3 oignons.')
    await user.click(within(ovenOut()).getByRole('button', { name: 'J’enlève «\u00a0Lasagnes\u00a0»' }))

    await waitFor(() => expect(said()).toBe('On laisse tomber « Lasagnes » : la recette ne sera pas dressée. Fin vers 12 h 20.'))
    expect(cooking.writes.filter(({ method }) => method === 'DELETE').map(({ path }) => path)).toEqual([`recipes/${LASAGNES}`])
  })

  it('une recette déjà retirée ailleurs ne fait pas échouer « Je l’enlève »', async () => {
    const { user } = open({ screens: { me: kitchen({ current: card('c1'), appliances_out: out({ recipe_id: LASAGNES, removable: true }) }) } })
    server.use(http.delete(`${API}/cooking-sessions/:id/recipes/:recipe`, () => problem(404, 'recette_introuvable')))
    await gesture('Émince 3 oignons.')
    await user.click(within(ovenOut()).getByRole('button', { name: 'Je l’enlève' }))

    await waitFor(() => expect(said()).toBe('On laisse tomber « Lasagnes » : la recette ne sera pas dressée. Fin vers 12 h 20.'))
  })

  it('une recette commencée entre-temps reste au menu : la bulle le dit', async () => {
    const { user } = open({ screens: { me: kitchen({ current: card('c1'), appliances_out: out({ recipe_id: LASAGNES, removable: true }) }) } })
    server.use(http.delete(`${API}/cooking-sessions/:id/recipes/:recipe`, () => problem(409, 'recette_commencee')))
    await gesture('Émince 3 oignons.')
    await user.click(within(ovenOut()).getByRole('button', { name: 'Je l’enlève' }))

    await waitFor(() => expect(said()).toBe('Une recette est déjà commencée : elle reste au menu.'))
  })

  it('un retour refusé ne change rien : la bulle le dit, et le choix reste', async () => {
    const { user } = open({
      screens: { me: kitchen({ current: card('c1'), appliances_out: out({ recipe_id: LASAGNES, removable: true }) }) },
      onReturn: () => problem(409, 'session_etat_incompatible', { state: 'to_store' }),
    })
    await gesture('Émince 3 oignons.')
    await user.click(within(ovenOut()).getByRole('button', { name: 'Je rallume le four' }))

    await waitFor(() => expect(said()).toBe('Le retour de l’appareil n’est pas noté. Réessaie.'))
    expect(within(ovenOut()).getByRole('button', { name: 'Je rallume le four' })).toBeInTheDocument()
  })
})

describe('accessibilité', () => {
  it('« Passer », « Un souci » et sa question passent axe', async () => {
    const { user, container } = open({ screens: { me: kitchen({ current: card('c1') }) } })
    await gesture('Émince 3 oignons.')
    await user.click(button('Un souci'))
    await user.click(within(screen.getByRole('dialog', { name: 'Un souci' })).getByRole('button', { name: 'C’est raté' }))
    expect(await verifieAxe(container)).toEqual([])
  })

  it('ce qui attend le four et ses choix passent axe', async () => {
    const waiting = [{ recipe_id: LASAGNES, removable: true }]
    const { container } = open({
      screens: { me: kitchen({ current: card('c1'), appliances_out: [{ appliance: 'four', out_since: '2026-11-14T10:40:00Z', waiting_recipes: waiting }] }) },
    })
    await screen.findByRole('region', { name: 'Le four est pris' })
    expect(await verifieAxe(container)).toEqual([])
  })
})
