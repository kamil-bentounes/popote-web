import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionOptions } from '../api/ressources/cooking'
import { DRESSING_POLL_MS } from '../api/ressources/cooking-dressing'
import { verifieAxe } from '../test/axe'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId } from '../test/cooking'
import { fakeDressing, recipe } from '../test/dressing'
import { foyerDe, LEA, LEA_ID, SAM, SAM_ID } from '../test/foyer'
import { bubbleText as said, plain } from '../test/home'
import { CURRY, LASAGNES } from '../test/kitchen'
import { proposal } from '../test/placement'
import { fakeStoring, TODAY } from '../test/storing'
import { week } from '../test/week'
import { shiftDay } from '../week/days'

// Où ranger, « Tout ranger », la fin (§ 12.2 à § 12.5), sur le VRAI arbre de routes : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(ME)))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  server.resetHandlers()
})
afterAll(() => server.close())

const ID = sessionId(1)
/** La clé d'idempotence telle qu'elle part : un UUID v4 entre guillemets ; celle du rangement, sans guillemets. */
const KEY = /^"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const LASAGNES_4 = recipe(LASAGNES)
const CURRY_6 = recipe(CURRY, { title: 'Curry', containers: 6, estimated_g: 1695 })

function open(recipes = [LASAGNES_4, CURRY_6], options: Omit<Parameters<typeof fakeStoring>[2], 'dressing' | 'cooking'> = {}) {
  const cooking = fakeCooking(server, [session(1, { state: 'to_store' })])
  server.use(http.get(`${API}/household`, () => HttpResponse.json(foyerDe(SAM, LEA))))
  const dressing = fakeDressing(server, ID, recipes)
  const storing = fakeStoring(server, ID, { dressing, cooking, ...options })
  return { cooking, dressing, storing, ...mount(`/cuisiner/session/${ID}/ranger`) }
}

/** Une phrase entière, gras compris, espaces insécables ramenés à des espaces. */
const phrase = (text: string) => (_: string, element: Element | null) =>
  element instanceof HTMLParagraphElement && plain(element.textContent) === text
const places = () => screen.findByRole('region', { name: 'Où je les range\u202f?' })
const column = (name: 'Frigo (4 jours)' | 'Congélateur (3 mois)') =>
  within(screen.getByRole('region', { name: 'Où je les range\u202f?' })).getByRole('list', { name })
const tokens = (name: Parameters<typeof column>[0]) =>
  within(column(name))
    .queryAllByRole('button')
    .map((token) => plain(token.getAttribute('aria-label')))
const storeButton = () => screen.getByRole('button', { name: 'Tout ranger' })
const storages = (storing: ReturnType<typeof open>['storing']) => storing.writes.filter((write) => write.path === 'storages')
/** Les jetons déplacés sont écrits et relus : « Tout ranger » ne les attend plus. */
const settled = () => waitFor(() => expect(storeButton()).not.toHaveAttribute('aria-busy'))

describe('Où je les range ? (§ 12.2)', () => {
  it('deux colonnes, un jeton par barquette : la recette et l’initiale de la personne, et ce que Popote propose', async () => {
    open()

    const card = await places()
    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    expect(tokens('Frigo (4 jours)')).toEqual([
      'Lasagnes pour Sam : mettre au congélateur',
      'Lasagnes pour Léa : mettre au congélateur',
      'Curry pour Sam : mettre au congélateur',
      'Curry pour Léa : mettre au congélateur',
    ])
    expect(tokens('Congélateur (3 mois)')).toEqual([
      'Lasagnes pour Sam : mettre au frigo',
      'Lasagnes pour Léa : mettre au frigo',
      'Curry pour Sam, 1 sur 2 : mettre au frigo',
      'Curry pour Sam, 2 sur 2 : mettre au frigo',
      'Curry pour Léa, 1 sur 2 : mettre au frigo',
      'Curry pour Léa, 2 sur 2 : mettre au frigo',
    ])
    expect(within(column('Frigo (4 jours)')).getAllByRole('button')[1]).toHaveTextContent('L')
    expect(card.textContent).not.toMatch(/%|kcal|objectif/)
  })

  it('toucher un jeton le change de colonne, et le focus le suit : chaque jeton garde un nom à lui', async () => {
    const { storing, user } = open()
    const card = await places()
    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))

    await user.click(within(column('Congélateur (3 mois)')).getByRole('button', { name: 'Curry pour Léa, 1 sur 2\u202f: mettre au frigo' }))

    expect(within(card).getByText(phrase('5 au frigo, 5 au congélateur. À manger avant jeudi pour le frigo.'))).toBeInTheDocument()
    expect(tokens('Frigo (4 jours)').slice(-2)).toEqual([
      'Curry pour Léa, 1 sur 2 : mettre au congélateur',
      'Curry pour Léa, 2 sur 2 : mettre au congélateur',
    ])
    expect(tokens('Congélateur (3 mois)')).toContain('Curry pour Léa : mettre au frigo')
    expect(document.activeElement).toHaveAccessibleName('Curry pour Léa, 2 sur 2\u202f: mettre au congélateur')
    await settled()
    await user.click(storeButton())
    await waitFor(() => expect(storages(storing)).toHaveLength(1))
    expect(storages(storing)[0]?.body).toMatchObject({
      placements: [
        { recipe_id: LASAGNES, person_id: SAM_ID, fridge: 1, freezer: 1 },
        { recipe_id: LASAGNES, person_id: LEA_ID, fridge: 1, freezer: 1 },
        { recipe_id: CURRY, person_id: SAM_ID, fridge: 1, freezer: 2 },
        { recipe_id: CURRY, person_id: LEA_ID, fridge: 2, freezer: 1 },
      ],
    })
  })

  it('glisser un jeton sur l’autre colonne l’y range ; lâché ailleurs, il reste', async () => {
    open()
    const card = await places()
    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    const drag = (over: Element | null) => {
      const token = within(column('Frigo (4 jours)')).getAllByRole('button')[0]!
      const mouse = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 }
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(over)
      fireEvent.pointerDown(token, { ...mouse, clientX: 10, clientY: 10 })
      fireEvent.pointerMove(window, { ...mouse, clientX: 10, clientY: 80 })
      fireEvent.pointerUp(window, { ...mouse, clientX: 10, clientY: 80 })
      return token
    }

    // Le navigateur fait suivre le lâcher d'un clic : celui-ci ne doit pas, lui, changer le jeton de colonne.
    fireEvent.click(drag(document.body))
    expect(within(card).getByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))).toBeInTheDocument()

    drag(column('Congélateur (3 mois)'))
    fireEvent.click(column('Congélateur (3 mois)'))
    expect(within(card).getByText(phrase('3 au frigo, 7 au congélateur. À manger avant jeudi pour le frigo.'))).toBeInTheDocument()
    expect(tokens('Congélateur (3 mois)')).toContain('Lasagnes pour Sam, 2 sur 2 : mettre au frigo')
    await settled()
  })

  it('ce qui ne se congèle pas reste au frigo, et Popote dit jusqu’à quand', async () => {
    open([LASAGNES_4, CURRY_6], { notFreezable: [LASAGNES] })

    const card = await places()
    expect(await within(card).findByText(phrase('« Lasagnes » ne se congèle pas : 4 à manger d’ici mercredi.'))).toBeInTheDocument()
    expect(within(card).getByText(phrase('6 au frigo, 4 au congélateur. À manger avant jeudi pour le frigo.'))).toBeInTheDocument()
  })

  it('une recette dont on ne sait pas si elle se congèle : Popote le dit sans affirmer qu’elle ne se congèle pas', async () => {
    open([LASAGNES_4, CURRY_6], { unknownFreezable: [LASAGNES] })

    const card = await places()
    expect(await within(card).findByText(phrase('Je ne sais pas si « Lasagnes » se congèle : 4 à manger d’ici mercredi.'))).toBeInTheDocument()
    expect(within(card).queryByText(/ne se congèle pas/)).not.toBeInTheDocument()
  })

  it('un plat qui attend la balance : rien ne se range avant', async () => {
    open([recipe(LASAGNES, { estimated_g: null }), CURRY_6])

    const card = await places()
    expect(await within(card).findByText('Pèse d’abord le plat qui attend la balance : je te dis ensuite où ranger.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Tout ranger' })).not.toBeInTheDocument()
  })

  it('« Cuit le » : hier, et le frigo se mange un jour plus tôt', async () => {
    const { storing, user } = open()
    const card = await places()
    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    const cookedOn = within(card).getByRole('group', { name: 'Cuit le' })
    expect(
      within(cookedOn)
        .getAllByRole('radio')
        .map((choice) => choice.getAttribute('value')),
    ).toEqual([TODAY, shiftDay(TODAY, -1), shiftDay(TODAY, -2), shiftDay(TODAY, -3)])
    expect(within(cookedOn).getByRole('radio', { name: 'Aujourd’hui' })).toBeChecked()

    await user.click(within(cookedOn).getByRole('radio', { name: 'Hier' }))

    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant mercredi pour le frigo.'))
    expect(within(cookedOn).getByRole('radio', { name: 'Jeudi' })).toBeInTheDocument()
    await user.click(storeButton())
    await waitFor(() => expect(storages(storing)[0]?.body).toMatchObject({ cooked_on: shiftDay(TODAY, -1) }))
    expect(storing.previews).toEqual([null, shiftDay(TODAY, -1)])
  })

  it('« Cuit le » il y a trois jours : trop tard pour congeler, tout va au frigo, et aucun jeton ne s’y met', async () => {
    const { storing, user } = open([LASAGNES_4, CURRY_6], { notFreezable: [LASAGNES] })
    const card = await places()
    await within(card).findByText(phrase('« Lasagnes » ne se congèle pas : 4 à manger d’ici mercredi.'))

    await user.click(within(card).getByRole('radio', { name: 'Jeudi' }))

    await within(card).findByText(phrase('Trop tard pour congeler. 10 au frigo, à manger avant lundi.'))
    expect(within(card).queryByRole('list', { name: 'Congélateur (3 mois)' })).not.toBeInTheDocument()
    expect(within(card).queryAllByRole('button', { name: /mettre au congélateur/ })).toEqual([])
    expect(within(column('Frigo (4 jours)')).getAllByRole('listitem')).toHaveLength(10)
    expect(within(card).queryByText(/ne se congèle pas/)).not.toBeInTheDocument()
    await user.click(storeButton())
    await waitFor(() => expect(storages(storing)[0]?.body).toMatchObject({ cooked_on: shiftDay(TODAY, -3) }))
    const { placements } = storages(storing)[0]!.body as { placements: { freezer: number }[] }
    expect(placements.map(({ freezer }) => freezer)).toEqual(placements.map(() => 0))
  })

  it('« Tout ranger » refusé parce qu’il est devenu trop tard pour congeler (minuit passé) : Popote le dit et relit où ranger', async () => {
    const { storing, user } = open()
    const card = await places()
    await user.click(within(card).getByRole('radio', { name: 'Avant-\u2060hier' }))
    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant mardi pour le frigo.'))
    server.use(http.post(`${API}/cooking-sessions/${ID}/storages`, () => problem(422, 'congeler_trop_tard')))
    const before = storing.previews.length

    await user.click(storeButton())

    await waitFor(() => expect(said()).toBe('Trop tard pour congeler. Tout va au frigo : regarde, et range.'))
    await waitFor(() => expect(storing.previews.length).toBeGreaterThan(before))
  })

  it('« Cuit le » sorti des bornes (minuit passé) : Popote le dit et reprend aujourd’hui', async () => {
    const { storing, user } = open()
    const card = await places()
    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    server.use(
      http.get(`${API}/cooking-sessions/${ID}/storage-preview`, ({ request }) =>
        new URL(request.url).searchParams.has('cooked_on') ? problem(422, 'cuit_le_invalide') : undefined,
      ),
    )

    await user.click(within(card).getByRole('radio', { name: 'Jeudi' }))

    await waitFor(() => expect(said()).toBe('Ce jour est trop loin. Je reprends aujourd’hui.'))
    expect(within(card).getByRole('radio', { name: 'Aujourd’hui' })).toBeChecked()
    expect(storages(storing)).toEqual([])
  })
})

describe('Où ranger est un état du dressage (§ 12.3, critère 38)', () => {
  const placed = (storing: ReturnType<typeof open>['storing']) => storing.writes.filter((write) => write.path === 'storage-placements')

  it('un jeton déplacé s’écrit sur la version lue, et « Tout ranger » part sur la suivante', async () => {
    const { storing, user } = open()
    const card = await places()
    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))

    await user.click(within(column('Congélateur (3 mois)')).getByRole('button', { name: 'Curry pour Léa, 1 sur 2\u202f: mettre au frigo' }))

    const moved = [
      { recipe_id: LASAGNES, person_id: SAM_ID, fridge: 1, freezer: 1 },
      { recipe_id: LASAGNES, person_id: LEA_ID, fridge: 1, freezer: 1 },
      { recipe_id: CURRY, person_id: SAM_ID, fridge: 1, freezer: 2 },
      { recipe_id: CURRY, person_id: LEA_ID, fridge: 2, freezer: 1 },
    ]
    await waitFor(() => expect(placed(storing)).toEqual([{ method: 'PUT', path: 'storage-placements', key: expect.stringMatching(KEY), ifMatch: '"v7"', body: { placements: moved } }]))
    await settled()
    expect(within(card).getByText(phrase('5 au frigo, 5 au congélateur. À manger avant jeudi pour le frigo.'))).toBeInTheDocument()
    await user.click(storeButton())
    await waitFor(() => expect(storages(storing)[0]?.body).toMatchObject({ dressing_version: 8, placements: moved }))
  })

  it('deux jetons touchés d’affilée : chaque écriture part sur la version que la précédente a laissée', async () => {
    const { storing, user } = open()
    const card = await places()
    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))

    await user.click(within(column('Frigo (4 jours)')).getByRole('button', { name: 'Lasagnes pour Sam\u202f: mettre au congélateur' }))
    await user.click(within(column('Frigo (4 jours)')).getByRole('button', { name: 'Lasagnes pour Léa\u202f: mettre au congélateur' }))

    await settled()
    expect(placed(storing).map(({ ifMatch }) => ifMatch)).toEqual(['"v7"', '"v8"'])
    expect(within(card).getByText(phrase('2 au frigo, 8 au congélateur. À manger avant jeudi pour le frigo.'))).toBeInTheDocument()
    expect(said()).not.toBe('Le dressage vient de changer. Regarde, et range.')
    await user.click(storeButton())
    await waitFor(() => expect(storages(storing)[0]?.body).toMatchObject({ dressing_version: 9 }))
  })

  it('l’autre a changé le dressage avant le jeton : rien n’est écrit, la bulle le dit et l’écran se relit', async () => {
    const { dressing, storing, user } = open()
    const card = await places()
    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    dressing.change(CURRY, { containers: 8 })

    await user.click(within(column('Frigo (4 jours)')).getByRole('button', { name: 'Lasagnes pour Sam\u202f: mettre au congélateur' }))

    await waitFor(() => expect(said()).toBe('Le dressage vient de changer. Regarde, et range.'))
    await within(await places()).findByText(phrase('4 au frigo, 8 au congélateur. À manger avant jeudi pour le frigo.'))
    expect(placed(storing).map(({ ifMatch }) => ifMatch)).toEqual(['"v7"'])
  })

  it('un jeton que l’API refuse revient à sa place, et la bulle le dit', async () => {
    const { user } = open()
    const card = await places()
    await within(card).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    server.use(http.put(`${API}/cooking-sessions/${ID}/storage-placements`, () => problem(422, 'rangement_invalide')))

    await user.click(within(column('Frigo (4 jours)')).getByRole('button', { name: 'Lasagnes pour Sam\u202f: mettre au congélateur' }))

    await waitFor(() => expect(said()).toBe('Ce n’est pas parti. Réessaie.'))
    await settled()
    expect(within(card).getByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))).toBeInTheDocument()
  })

  it('ce qui ne se congèle pas, mis au congélateur : l’avertissement compte ce qui reste au frigo', async () => {
    const { user } = open([LASAGNES_4, CURRY_6], { notFreezable: [LASAGNES] })
    const card = await places()
    await within(card).findByText(phrase('« Lasagnes » ne se congèle pas : 4 à manger d’ici mercredi.'))

    await user.click(within(column('Frigo (4 jours)')).getByRole('button', { name: 'Lasagnes pour Sam, 1 sur 2\u202f: mettre au congélateur' }))

    await within(card).findByText(phrase('« Lasagnes » ne se congèle pas : 3 à manger d’ici mercredi.'))
    expect(within(card).getByText(phrase('5 au frigo, 5 au congélateur. À manger avant jeudi pour le frigo.'))).toBeInTheDocument()
  })
})

describe('Tout ranger (§ 12.3, § 12.4)', () => {
  it('une seule écriture : chaque barquette, la version lue, le jour, et une clé tirée pour cet appui', async () => {
    const { storing, user } = open()
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    expect(screen.getByText('Laisse tiédir avant de fermer les barquettes.')).toBeInTheDocument()

    await user.click(storeButton())

    const end = await screen.findByText(phrase('10 parts rangées ! Je les place dans votre semaine ?'))
    expect(end).toHaveFocus()
    expect(screen.getByText('Rangé')).toBeInTheDocument()
    expect(storages(storing)).toEqual([
      {
        method: 'POST',
        path: 'storages',
        key: expect.stringMatching(KEY),
        body: {
          key: expect.stringMatching(UUID),
          dressing_version: 7,
          cooked_on: TODAY,
          placements: [
            { recipe_id: LASAGNES, person_id: SAM_ID, fridge: 1, freezer: 1 },
            { recipe_id: LASAGNES, person_id: LEA_ID, fridge: 1, freezer: 1 },
            { recipe_id: CURRY, person_id: SAM_ID, fridge: 1, freezer: 2 },
            { recipe_id: CURRY, person_id: LEA_ID, fridge: 1, freezer: 2 },
          ],
          pantry_corrections: [],
          touch_pantry: true,
        },
      },
    ])
    expect(storing.stored()).toHaveLength(10)
  })

  it('« Tout ranger » deux fois : une seule écriture, dix barquettes', async () => {
    const { storing } = open()
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))

    fireEvent.click(storeButton())
    fireEvent.click(storeButton())

    await screen.findByText(phrase('10 parts rangées ! Je les place dans votre semaine ?'))
    expect(storages(storing)).toHaveLength(1)
    expect(storing.stored()).toHaveLength(10)
  })

  it('la réponse perdue : le renvoi porte les mêmes clés, rien n’est rangé deux fois', async () => {
    const { storing, user } = open()
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    storing.loseNextAnswer()

    await user.click(storeButton())

    await screen.findByText(phrase('10 parts rangées ! Je les place dans votre semaine ?'), {}, { timeout: 4000 })
    const [first, again] = storages(storing)
    expect(again?.key).toBe(first?.key)
    expect(again?.body).toEqual(first?.body)
    expect(storing.stored()).toHaveLength(10)
  })

  it('la session se relit rangée pendant « Tout ranger » : l’écran attend sa réponse et montre la fin', async () => {
    const { cooking, queryClient, routeur, user } = open()
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    let answer: () => void = () => undefined
    const answered = new Promise<void>((resolve) => (answer = resolve))
    server.use(http.post(`${API}/cooking-sessions/${ID}/storages`, () => answered.then(() => undefined), { once: true }))

    await user.click(storeButton())
    cooking.change(ID, { state: 'stored' })
    await queryClient.invalidateQueries({ queryKey: sessionOptions(ID).queryKey })
    await waitFor(() => expect(screen.getByRole('navigation', { name: 'Les étapes de la session' })).toHaveTextContent('Rangement (faite)'))
    answer()

    await screen.findByText(phrase('10 parts rangées ! Je les place dans votre semaine ?'))
    expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/ranger`)
  })

  it('sur deux téléphones : l’autre a déjà tout rangé, ce « Tout ranger » ne range rien et l’écran dit ce qui est rangé', async () => {
    const { storing, user } = open()
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    storing.storeElsewhere()
    const before = storing.stored()

    await user.click(storeButton())

    await screen.findByText(phrase('Léa a déjà tout rangé : 10 parts, cuites aujourd’hui. Je les place dans votre semaine ?'))
    expect(screen.queryByText(/pas été pris/)).not.toBeInTheDocument()
    expect(storing.stored()).toBe(before)
  })

  it('l’autre range pendant que celui-ci choisit « Cuit le » et corrige le placard : l’écran passe à « rangé » et dit ce qui est perdu', async () => {
    const pantry = { items: [{ food_id: 'f-oignon', label: 'Oignons', measure: 'count' as const, before: 5, after: 2, unit: null, volume: false }], uncountable: 0 }
    const { storing, user } = open([LASAGNES_4], { pantry })
    const card = await places()
    await within(card).findByText(phrase('2 au frigo, 2 au congélateur. À manger avant jeudi pour le frigo.'))
    await user.click(within(card).getByRole('radio', { name: 'Hier' }))
    await within(card).findByText(phrase('2 au frigo, 2 au congélateur. À manger avant mercredi pour le frigo.'))
    const pantryCard = screen.getByRole('region', { name: 'Je retire du placard ce que la session a pris.' })
    await user.click(within(pantryCard).getByRole('button', { name: 'Voir' }))
    await user.click(within(pantryCard).getByRole('button', { name: 'Oignons\u202f: 5, il en reste 2' }))
    await user.clear(within(pantryCard).getByLabelText('Oignons : il en reste combien, en pièces ?'))
    await user.type(within(pantryCard).getByLabelText('Oignons : il en reste combien, en pièces ?'), '3')
    await user.click(within(pantryCard).getByRole('button', { name: 'Garder' }))

    storing.storeElsewhere()
    await act(() => vi.advanceTimersByTimeAsync(DRESSING_POLL_MS))

    await screen.findByText(phrase('Léa a déjà tout rangé : 4 parts, cuites aujourd’hui. Je les place dans votre semaine ?'))
    expect(screen.getByText(phrase('Ce que tu avais choisi ici (« Cuit le », placard) n’a pas été pris.'))).toBeInTheDocument()
    expect(storages(storing)).toEqual([])
  })

  it('rangé d’un autre appareil, rien choisi ici : l’écran passe à « rangé » et dit le jour de cuisson rangé', async () => {
    const { storing } = open()
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))

    storing.storeElsewhere({ by: null, cookedOn: shiftDay(TODAY, -1) })
    await act(() => vi.advanceTimersByTimeAsync(DRESSING_POLL_MS))

    await screen.findByText(phrase('Déjà tout rangé : 10 parts, cuites hier. Je les place dans votre semaine ?'))
    expect(screen.queryByText(/pas été pris/)).not.toBeInTheDocument()
    expect(storages(storing)).toEqual([])
  })

  it('l’autre change le dressage pendant « Tout ranger » : la bulle le nomme', async () => {
    const { dressing, storing, user } = open()
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    dressing.change(CURRY, { containers: 8 }, 'Léa')

    await user.click(storeButton())

    await waitFor(() => expect(said()).toBe('Léa vient de changer le dressage. Regarde, et range.'))
    expect(storing.stored()).toBeNull()
  })

  it('l’autre change le dressage pendant « Tout ranger » : rien n’est rangé, l’écran se met à jour', async () => {
    const { dressing, storing, user } = open()
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    dressing.change(CURRY, { containers: 8 })

    await user.click(storeButton())

    await waitFor(() => expect(said()).toBe('Le dressage vient de changer. Regarde, et range.'))
    expect(storing.stored()).toBeNull()
    await screen.findByRole('region', { name: 'Curry · 8 barquettes' })
    await within(await places()).findByText(phrase('4 au frigo, 8 au congélateur. À manger avant jeudi pour le frigo.'))
    await user.click(storeButton())
    await screen.findByText(phrase('12 parts rangées ! Je les place dans votre semaine ?'))
    expect(storages(storing).map(({ body }) => (body as { dressing_version: number }).dressing_version)).toEqual([7, 8])
  })

  it('« Tout ranger » refusé : la bulle le dit, et le renvoi garde la clé du rangement', async () => {
    const { storing, user } = open()
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    let refused = 0
    server.use(
      http.post(`${API}/cooking-sessions/${ID}/storages`, async ({ request }) => {
        if (refused > 0) return undefined
        refused += 1
        storing.writes.push({ method: 'POST', path: 'storages', key: request.headers.get('Idempotency-Key'), body: await request.json() })
        return problem(422, 'barquette_invraisemblable')
      }),
    )

    await user.click(storeButton())
    await waitFor(() => expect(said()).toBe('Ce n’est pas parti. Réessaie.'))
    await user.click(storeButton())

    await screen.findByText(phrase('10 parts rangées ! Je les place dans votre semaine ?'))
    const [first, again] = storages(storing).map(({ key, body }) => ({ key, storageKey: (body as { key: string }).key }))
    expect(again?.key).not.toBe(first?.key)
    expect(again?.storageKey).toBe(first?.storageKey)
  })

  it('« Ne touche pas au placard » : rien n’est retiré, aucune correction ne part', async () => {
    const onions = { food_id: 'f-oignon', label: 'Oignons', measure: 'count' as const, before: 5, after: 2, unit: null, volume: false }
    const pantry = { items: [onions], uncountable: 0 }
    const { storing, user } = open([LASAGNES_4], { pantry })
    await within(await places()).findByText(phrase('2 au frigo, 2 au congélateur. À manger avant jeudi pour le frigo.'))
    const card = screen.getByRole('region', { name: 'Je retire du placard ce que la session a pris.' })
    await user.click(within(card).getByRole('button', { name: 'Voir' }))
    await user.click(within(card).getByRole('button', { name: 'Oignons\u202f: 5, il en reste 2' }))
    await user.clear(within(card).getByLabelText('Oignons : il en reste combien, en pièces ?'))
    await user.type(within(card).getByLabelText('Oignons : il en reste combien, en pièces ?'), '3')
    await user.click(within(card).getByRole('button', { name: 'Garder' }))

    await user.click(within(card).getByRole('switch', { name: 'Ne touche pas au placard' }))
    await user.click(storeButton())

    await waitFor(() => expect(storages(storing)[0]?.body).toMatchObject({ pantry_corrections: [], touch_pantry: false }))
  })

  it('« Ne touche pas au placard » : la carte dit qu’elle laisse tout, et le lecteur d’écran l’entend', async () => {
    const onions = { food_id: 'f-oignon', label: 'Oignons', measure: 'count' as const, before: 5, after: 2, unit: null, volume: false }
    const { user } = open([LASAGNES_4], { pantry: { items: [onions], uncountable: 0 } })
    await within(await places()).findByText(phrase('2 au frigo, 2 au congélateur. À manger avant jeudi pour le frigo.'))
    const card = screen.getByRole('region', { name: 'Je retire du placard ce que la session a pris.' })
    expect(within(card).getAllByRole('status').map((status) => status.textContent)).toContain('Je retire du placard ce que la session a pris.')

    await user.click(within(card).getByRole('switch', { name: 'Ne touche pas au placard' }))

    expect(card).toHaveAccessibleName('Je laisse le placard tel quel.')
    expect(within(card).getAllByRole('status').map((status) => status.textContent)).toContain('Je laisse le placard tel quel.')
    expect(within(card).queryByText('Je retire du placard ce que la session a pris.')).not.toBeInTheDocument()

    await user.click(within(card).getByRole('switch', { name: 'Ne touche pas au placard' }))

    expect(card).toHaveAccessibleName('Je retire du placard ce que la session a pris.')
  })

  it('une ligne du placard dit en quoi elle compte : « 2 boîtes », et se corrige en boîtes', async () => {
    // Banc du 18/12 (692) : « Voir » écrivait « Pois chiche : 2, il en reste 0 », sans dire deux quoi.
    const chickpeas = { food_id: 'f-pois-chiche', label: 'Pois chiche', measure: 'count' as const, before: 2, after: 0, unit: 'boîte', volume: false }
    const { user } = open([LASAGNES_4], { pantry: { items: [chickpeas], uncountable: 0 } })
    await within(await places()).findByText(phrase('2 au frigo, 2 au congélateur. À manger avant jeudi pour le frigo.'))
    const card = screen.getByRole('region', { name: 'Je retire du placard ce que la session a pris.' })
    await user.click(within(card).getByRole('button', { name: 'Voir' }))
    await user.click(within(card).getByRole('button', { name: 'Pois chiche\u202f: 2\u00a0boîtes, il en reste 0\u00a0boîte' }))

    expect(within(card).getByLabelText('Pois chiche : il en reste combien, en boîtes ?')).toHaveValue('0')
    await user.clear(within(card).getByLabelText('Pois chiche : il en reste combien, en boîtes ?'))
    await user.type(within(card).getByLabelText('Pois chiche : il en reste combien, en boîtes ?'), '3')
    await user.click(within(card).getByRole('button', { name: 'Garder' }))
    expect(within(card).getByRole('alert')).toHaveTextContent('Au plus 2 boîtes, ce que le placard avait.')
  })

  it('une ligne du placard corrigée part avec les barquettes', async () => {
    const onions = { food_id: 'f-oignon', label: 'Oignons', measure: 'count' as const, before: 5, after: 2, unit: null, volume: false }
    const pantry = { items: [onions], uncountable: 1 }
    const { storing, user } = open([LASAGNES_4], { pantry })
    await within(await places()).findByText(phrase('2 au frigo, 2 au congélateur. À manger avant jeudi pour le frigo.'))
    const card = screen.getByRole('region', { name: 'Je retire du placard ce que la session a pris.' })
    await user.click(within(card).getByRole('button', { name: 'Voir' }))
    expect(within(card).getByText('Un ingrédient que je ne sais pas compter')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Oignons\u202f: 5, il en reste 2' }))
    await user.clear(within(card).getByLabelText('Oignons : il en reste combien, en pièces ?'))
    await user.type(within(card).getByLabelText('Oignons : il en reste combien, en pièces ?'), '3')
    await user.click(within(card).getByRole('button', { name: 'Garder' }))

    await user.click(storeButton())

    await waitFor(() =>
      expect(storages(storing)[0]?.body).toMatchObject({ pantry_corrections: [{ food_id: 'f-oignon', remaining: 3 }], touch_pantry: true }),
    )
  })

  it('le placard a baissé entre-temps (`correction_au_dela_du_placard`) : rien n’est rangé, la carte se relit sans la correction', async () => {
    const pantry = { items: [{ food_id: 'f-oignon', label: 'Oignons', measure: 'count' as const, before: 5, after: 2, unit: null, volume: false }], uncountable: 0 }
    const { storing, user } = open([LASAGNES_4], { pantry })
    await within(await places()).findByText(phrase('2 au frigo, 2 au congélateur. À manger avant jeudi pour le frigo.'))
    let refused = 0
    server.use(
      http.post(`${API}/cooking-sessions/${ID}/storages`, async ({ request }) => {
        if (refused > 0) return undefined
        refused += 1
        storing.writes.push({ method: 'POST', path: 'storages', key: request.headers.get('Idempotency-Key'), body: await request.json() })
        return problem(422, 'correction_au_dela_du_placard')
      }),
    )
    const card = screen.getByRole('region', { name: 'Je retire du placard ce que la session a pris.' })
    await user.click(within(card).getByRole('button', { name: 'Voir' }))
    await user.click(within(card).getByRole('button', { name: 'Oignons\u202f: 5, il en reste 2' }))
    await user.clear(within(card).getByLabelText('Oignons : il en reste combien, en pièces ?'))
    await user.type(within(card).getByLabelText('Oignons : il en reste combien, en pièces ?'), '4')
    await user.click(within(card).getByRole('button', { name: 'Garder' }))
    const read = storing.previews.length

    await user.click(storeButton())

    await waitFor(() => expect(said()).toBe('Le placard vient de changer. Relis-le, et range.'))
    expect(storing.stored()).toBeNull()
    await waitFor(() => expect(storing.previews.length).toBeGreaterThan(read))
    expect(within(card).getByRole('button', { name: 'Oignons\u202f: 5, il en reste 2' })).toBeInTheDocument()
    await user.click(storeButton())
    await screen.findByText(phrase('4 parts rangées ! Je les place dans votre semaine ?'))
    expect(storages(storing).map(({ body }) => (body as { pantry_corrections: unknown }).pantry_corrections)).toEqual([
      [{ food_id: 'f-oignon', remaining: 4 }],
      [],
    ])
  })

  it('un liquide du placard se lit et se corrige en centilitres, et part en millilitres', async () => {
    const coconutMilk = { food_id: 'f-coco', label: 'Lait de coco', measure: 'mass' as const, before: 800, after: 400, unit: null, volume: true }
    const pantry = { items: [coconutMilk], uncountable: 0 }
    const { storing, user } = open([LASAGNES_4], { pantry })
    await within(await places()).findByText(phrase('2 au frigo, 2 au congélateur. À manger avant jeudi pour le frigo.'))
    const card = screen.getByRole('region', { name: 'Je retire du placard ce que la session a pris.' })
    await user.click(within(card).getByRole('button', { name: 'Voir' }))
    await user.click(within(card).getByRole('button', { name: 'Lait de coco\u202f: 80\u00a0cl, il en reste 40\u00a0cl' }))
    const field = within(card).getByLabelText('Lait de coco : il en reste combien, en centilitres ?')
    expect(field).toHaveValue('40')
    await user.clear(field)
    await user.type(field, '12,55')
    await user.click(within(card).getByRole('button', { name: 'Garder' }))
    expect(field).toHaveAccessibleDescription('En centilitres, de 0 à 80, au dixième près.')
    await user.clear(field)
    await user.type(field, '80,5')
    await user.click(within(card).getByRole('button', { name: 'Garder' }))
    expect(field).toHaveAccessibleDescription('Au plus 80\u00a0cl, ce que le placard avait.')
    await user.clear(field)
    await user.type(field, '12,5')
    await user.click(within(card).getByRole('button', { name: 'Garder' }))
    expect(within(card).getByRole('button', { name: 'Lait de coco\u202f: 80\u00a0cl, il en reste 12,5\u00a0cl' })).toHaveFocus()

    await user.click(storeButton())

    await waitFor(() =>
      expect(storages(storing)[0]?.body).toMatchObject({ pantry_corrections: [{ food_id: 'f-coco', remaining: 125 }], touch_pantry: true }),
    )
  })

  it('accessible (axe), avant et après « Tout ranger »', async () => {
    const { container, user } = open()
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    expect(await verifieAxe(container)).toEqual([])

    await user.click(storeButton())
    await screen.findByText(phrase('10 parts rangées ! Je les place dans votre semaine ?'))
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('La fin (§ 12.3, § 12.5)', () => {
  const stored = async (options: Parameters<typeof open>[1] = {}) => {
    const opened = open(undefined, options)
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))
    await opened.user.click(storeButton())
    await screen.findByText(phrase('10 parts rangées ! Je les place dans votre semaine ?'))
    return opened
  }

  it('« Oui, place-les » mène à la semaine, qui place les parts sans reposer la question', async () => {
    const { routeur, user } = await stored()
    let proposals = 0
    server.use(
      http.get(`${API}/me/week`, () => HttpResponse.json(week({ bubble: { kind: 'fresh_portions', count: 10 }, fresh: { count: 10, cursor: 'c' } }))),
      http.get(`${API}/me/placement-proposal`, () => {
        proposals += 1
        return HttpResponse.json(proposal())
      }),
    )

    await user.click(screen.getByRole('button', { name: 'Oui, place-les' }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/semaine'))
    await waitFor(() => expect(proposals).toBe(1))
  })

  it('les parts rangées changent la semaine : celle qu’on avait lue avant se relit', async () => {
    const { queryClient, user } = open()
    queryClient.setQueryData(['week'], week())
    await within(await places()).findByText(phrase('4 au frigo, 6 au congélateur. À manger avant jeudi pour le frigo.'))

    await user.click(storeButton())

    await screen.findByText(phrase('10 parts rangées ! Je les place dans votre semaine ?'))
    expect(queryClient.getQueryState(['week'])?.isInvalidated).toBe(true)
  })

  it('« Plus tard » ramène au monde Cuisiner', async () => {
    const { routeur, user } = await stored()

    await user.click(screen.getByRole('button', { name: 'Plus tard' }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/cuisiner'))
  })

  it('la session rangée reste à l’écran quand elle se relit, rien ne l’emmène ailleurs', async () => {
    const { routeur, queryClient } = await stored()

    await act(() => queryClient.invalidateQueries())

    expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/ranger`)
    expect(screen.getByText(phrase('10 parts rangées ! Je les place dans votre semaine ?'))).toBeInTheDocument()
  })

  it('la carte « La session » : le temps passé en cuisine, et « On refait ? » pour chaque recette', async () => {
    await stored()

    const card = await screen.findByRole('region', { name: 'La session' })
    expect(await within(card).findByText('1 h 52 en cuisine', { normalizer: plain })).toBeInTheDocument()
    expect(within(card).getAllByText('On refait ?')).toHaveLength(2)
    expect(within(card).getByRole('button', { name: 'Lasagnes\u202f: on aime' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(card).getByRole('button', { name: 'Curry\u202f: pas pour nous' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(card).queryByRole('group', { name: /la prochaine fois/ })).not.toBeInTheDocument()
  })

  describe('une cuisson rallongée à trois sessions de suite (§ 4.5, critère 30)', () => {
    const LONGER = { recipe_id: LASAGNES, step_rank: 4, new_minutes: 40 }
    const named = (text: string) => (name: string) => plain(name) === text
    const asking = /la prochaine fois/
    const question = (card: HTMLElement) =>
      within(card).findByRole('group', { name: named('Lasagnes : 40 min de cuisson la prochaine fois ?') })
    const answers = (storing: ReturnType<typeof open>['storing']) => storing.writes.filter((write) => write.path === 'duration-proposals')

    it('la carte le propose, et rien ne s’écrit sans réponse', async () => {
      const { storing } = await stored({ proposals: [LONGER] })
      const card = await screen.findByRole('region', { name: 'La session' })

      const asked = await question(card)

      expect(within(asked).getByRole('button', { name: 'Oui' })).toBeEnabled()
      expect(within(asked).getByRole('button', { name: 'Non' })).toBeEnabled()
      expect(answers(storing)).toEqual([])
      await verifieAxe(card)
    })

    it('« Oui » : la réponse part avec sa clé, et la carte dit la durée gardée, au nom de la recette', async () => {
      const { storing, user } = await stored({ proposals: [LONGER] })
      const card = await screen.findByRole('region', { name: 'La session' })

      await user.click(within(await question(card)).getByRole('button', { name: 'Oui' }))

      expect(await within(card).findByText(phrase('Lasagnes : 40 min la prochaine fois, c’est noté.'))).toHaveFocus()
      expect(within(card).queryByRole('group', { name: asking })).not.toBeInTheDocument()
      expect(answers(storing)).toEqual([
        {
          method: 'POST',
          path: 'duration-proposals',
          key: expect.stringMatching(KEY),
          body: { recipe_id: LASAGNES, step_rank: 4, accept: true },
        },
      ])
    })

    it('« Non » : rien ne change, et la question ne se repose pas', async () => {
      const { storing, user } = await stored({ proposals: [LONGER] })
      const card = await screen.findByRole('region', { name: 'La session' })

      await user.click(within(await question(card)).getByRole('button', { name: 'Non' }))

      expect(await within(card).findByText(phrase('Lasagnes : d’accord, rien ne change.'))).toBeInTheDocument()
      expect(within(card).queryByRole('group', { name: asking })).not.toBeInTheDocument()
      expect(answers(storing).map(({ body }) => body)).toEqual([{ recipe_id: LASAGNES, step_rank: 4, accept: false }])
    })

    it.each([
      { elsewhere: true, here: 'Non', kept: 'Lasagnes : déjà répondu, 40 min la prochaine fois.' },
      { elsewhere: false, here: 'Oui', kept: 'Lasagnes : déjà répondu, rien ne change.' },
    ])('l’autre téléphone a répondu le premier : « $kept », pas le « $here » d’ici', async ({ elsewhere, here, kept }) => {
      const { storing, user } = await stored({ proposals: [LONGER] })
      storing.answerElsewhere(LONGER, elsewhere)
      const card = await screen.findByRole('region', { name: 'La session' })

      await user.click(within(await question(card)).getByRole('button', { name: here }))

      expect(await within(card).findByText(phrase(kept))).toBeInTheDocument()
    })

    it('deux cuissons, deux réponses : chacune dit sa recette', async () => {
      const { user } = await stored({ proposals: [LONGER, { recipe_id: CURRY, step_rank: 2, new_minutes: 25 }] })
      const card = await screen.findByRole('region', { name: 'La session' })

      await user.click(within(await question(card)).getByRole('button', { name: 'Non' }))
      const curry = await within(card).findByRole('group', { name: named('Curry : 25 min de cuisson la prochaine fois ?') })
      await user.click(within(curry).getByRole('button', { name: 'Oui' }))

      expect(await within(card).findByText(phrase('Curry : 25 min la prochaine fois, c’est noté.'))).toHaveFocus()
      expect(within(card).getByText(phrase('Lasagnes : d’accord, rien ne change.'))).toBeInTheDocument()
    })

    it('une réponse refusée : la carte le dit, et la question reste posée', async () => {
      const { user } = await stored({ proposals: [LONGER] })
      server.use(http.post(`${API}/cooking-sessions/${ID}/duration-proposals`, () => problem(404, 'proposition_introuvable')))
      const card = await screen.findByRole('region', { name: 'La session' })
      const asked = await question(card)

      await user.click(within(asked).getByRole('button', { name: 'Oui' }))

      expect(await within(asked).findByText('Ce n’est pas parti. Réessaie.')).toBeInTheDocument()
      expect(within(asked).getByRole('button', { name: 'Oui' })).toBeEnabled()
    })

    it('une proposition par cuisson, dans l’ordre du bilan ; celle d’une recette que la carte ne nomme pas ne se pose pas', async () => {
      const elsewhere = { recipe_id: '00000000-0000-4000-8000-0000000000ff', step_rank: 1, new_minutes: 20 }
      await stored({ proposals: [{ recipe_id: CURRY, step_rank: 2, new_minutes: 30 }, elsewhere, LONGER] })
      const card = await screen.findByRole('region', { name: 'La session' })

      await question(card)

      const asked = within(card).getAllByRole('group', { name: asking })
      expect(asked).toHaveLength(2)
      expect(asked[0]).toBe(within(card).getByRole('group', { name: named('Curry : 30 min de cuisson la prochaine fois ?') }))
      expect(asked[1]).toBe(within(card).getByRole('group', { name: named('Lasagnes : 40 min de cuisson la prochaine fois ?') }))
    })
  })

  it('le coût connu par la banque : « 6,60 € de courses par part »', async () => {
    await stored({ cost: { cents_per_part: 660, approximate: false } })

    const card = await screen.findByRole('region', { name: 'La session' })
    expect(await within(card).findByText('6,60 € de courses par part', { normalizer: plain })).toBeInTheDocument()
  })

  it('une sortie qui portait autre chose que la session : « environ »', async () => {
    await stored({ cost: { cents_per_part: 660, approximate: true } })

    const card = await screen.findByRole('region', { name: 'La session' })
    expect(await within(card).findByText('Environ 6,60 € de courses par part', { normalizer: plain })).toBeInTheDocument()
  })

  it('sans coût réel, la carte ne montre pas de prix', async () => {
    const { storing } = await stored()

    const card = await screen.findByRole('region', { name: 'La session' })
    await within(card).findByText('1 h 52 en cuisine', { normalizer: plain })
    await waitFor(() => expect(storing.costReads()).toBe(1))
    expect(within(card).queryByText(/€/)).toBeNull()
  })

  it('un pouce levé : « On aime », une écriture avec sa clé', async () => {
    const { storing, user } = await stored()
    const card = await screen.findByRole('region', { name: 'La session' })

    await user.click(within(card).getByRole('button', { name: 'Lasagnes\u202f: on aime' }))

    await waitFor(() => expect(within(card).getByRole('button', { name: 'Lasagnes\u202f: on aime' })).toHaveAttribute('aria-pressed', 'true'))
    expect(storing.writes.filter((write) => write.path === 'thumbs')).toEqual([
      { method: 'POST', path: 'thumbs', key: expect.stringMatching(KEY), body: { recipe_id: LASAGNES, kind: 'up', reason: null } },
    ])
  })

  it('un pouce baissé demande : plus jamais, ou juste pas tout de suite ?', async () => {
    const { storing, user } = await stored()
    const card = await screen.findByRole('region', { name: 'La session' })

    await user.click(within(card).getByRole('button', { name: 'Curry\u202f: pas pour nous' }))
    expect(within(card).getByText('Plus jamais, ou juste pas tout de suite ?')).toBeInTheDocument()
    expect(storing.writes.filter((write) => write.path === 'thumbs')).toEqual([])
    await user.click(within(card).getByRole('button', { name: 'Plus jamais' }))

    await waitFor(() => expect(within(card).queryByText('Plus jamais, ou juste pas tout de suite ?')).not.toBeInTheDocument())
    expect(within(card).getByRole('button', { name: 'Curry\u202f: pas pour nous' })).toHaveAttribute('aria-pressed', 'true')
    expect(storing.writes.filter((write) => write.path === 'thumbs').map(({ body }) => body)).toEqual([
      { recipe_id: CURRY, kind: 'down', reason: 'never' },
    ])
  })

  it('« Pas tout de suite » : rien n’est écrit, la question se ferme', async () => {
    const { storing, user } = await stored()
    const card = await screen.findByRole('region', { name: 'La session' })

    await user.click(within(card).getByRole('button', { name: 'Curry\u202f: pas pour nous' }))
    await user.click(within(card).getByRole('button', { name: 'Pas tout de suite' }))

    expect(within(card).queryByText('Plus jamais, ou juste pas tout de suite ?')).not.toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Curry\u202f: pas pour nous' })).toHaveFocus()
    expect(storing.writes.filter((write) => write.path === 'thumbs')).toEqual([])
  })

  it('un pouce refusé : la carte le dit, et rien n’est montré comme posé', async () => {
    const { user } = await stored()
    server.use(http.post(`${API}/cooking-sessions/${ID}/thumbs`, () => problem(404, 'recette_introuvable')))
    const card = await screen.findByRole('region', { name: 'La session' })

    await user.click(within(card).getByRole('button', { name: 'Lasagnes\u202f: on aime' }))

    expect(await within(card).findByText('Ce n’est pas parti. Réessaie.')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Lasagnes\u202f: on aime' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('rien n’est obligatoire : la carte se ferme, le focus revient à ce que dit Popote', async () => {
    const { user } = await stored()
    const card = await screen.findByRole('region', { name: 'La session' })

    await user.click(within(card).getByRole('button', { name: 'Fermer' }))

    expect(screen.queryByRole('region', { name: 'La session' })).not.toBeInTheDocument()
    expect(screen.getByText(phrase('10 parts rangées ! Je les place dans votre semaine ?'))).toHaveFocus()
  })

  it('en mouvement réduit, l’état final s’affiche d’un coup : aucun jeton ne s’envole', async () => {
    await stored()

    expect(document.querySelector('[data-envol]')).toBeNull()
    expect(screen.getByText('Rangé')).toBeInTheDocument()
  })
})
