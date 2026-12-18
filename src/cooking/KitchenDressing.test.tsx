import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DRESSING_POLL_MS } from '../api/ressources/cooking-dressing'
import { verifieAxe } from '../test/axe'
import { expectBackCloses } from '../test/back'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId } from '../test/cooking'
import { fakeDressing, recipe } from '../test/dressing'
import { foyerDe, LEA, LEA_ID, SAM, SAM_ID } from '../test/foyer'
import { bubbleText as said, plain } from '../test/home'
import { CURRY, LASAGNES } from '../test/kitchen'

// Dresser (§ 12.1), sur le VRAI arbre de routes : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(ME)))
})
afterEach(() => {
  vi.useRealTimers()
  server.resetHandlers()
})
afterAll(() => server.close())

const ID = sessionId(1)
/** La clé d'idempotence telle qu'elle part : un UUID v4 entre guillemets. */
const KEY = /^"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"$/
/** Le repas visé de Sam et de Léa : une barquette de Sam pèse 310 g quand celle de Léa en pèse 255. */
const APPETITE = { [SAM_ID]: 310, [LEA_ID]: 255 }
const LASAGNES_4 = recipe(LASAGNES)
const CURRY_6 = recipe(CURRY, { title: 'Curry', containers: 6, estimated_g: 1695 })

function open(recipes = [LASAGNES_4], { household = [SAM, LEA] } = {}) {
  fakeCooking(server, [session(1, { state: 'to_store' })])
  server.use(http.get(`${API}/household`, () => HttpResponse.json(foyerDe(...household))))
  const api = fakeDressing(server, ID, recipes, { appetite: APPETITE, household: household.map(({ id }) => id) })
  return { api, ...mount(`/cuisiner/session/${ID}/ranger`) }
}

/** Une phrase entière, gras compris (« **Pesé !** Les poids… »), espaces insécables ramenés à des espaces. */
const phrase = (text: string) => (_: string, element: Element | null) =>
  element instanceof HTMLParagraphElement && plain(element.textContent) === text
const card = (name: string) => screen.findByRole('region', { name })
// Le libellé se lit espaces resserrés : ses espaces insécables y sont des espaces.
const LASAGNES_FIELD = 'Le plat de « Lasagnes », cuit, sans son récipient'
const weigh = async (user: ReturnType<typeof open>['user'], recipeCard: HTMLElement, grams: string) => {
  await user.click(within(recipeCard).getByRole('button', { name: 'Peser le plat de «\u00a0Lasagnes\u00a0»' }))
  const field = within(recipeCard).getByLabelText(LASAGNES_FIELD)
  await user.clear(field)
  await user.type(field, grams)
  await user.click(within(recipeCard).getByRole('button', { name: 'C’est pesé' }))
}

describe('Dresser (§ 12.1)', () => {
  it('une carte par recette cuite, et les barquettes de chacun, sans jamais un objectif', async () => {
    const { container } = open([LASAGNES_4, CURRY_6])

    const lasagnes = await card('Lasagnes · 4 barquettes')
    expect(within(lasagnes).getByText(phrase('Sam : 2 × 310 g · Léa : 2 × 255 g · selon vos objectifs · estimé'))).toBeInTheDocument()
    expect(
      within(await card('Curry · 6 barquettes')).getByText(phrase('Sam : 3 × 310 g · Léa : 3 × 255 g · selon vos objectifs · estimé')),
    ).toBeInTheDocument()
    expect(said()).toBe('On dresse ! 10 barquettes.')
    expect(container.textContent).not.toMatch(/%|kcal|repas visé/)
  })

  it('un foyer d’une personne : tout est pour elle, et la carte en change le nombre', async () => {
    const { user } = open([recipe(LASAGNES, { estimated_g: 1200 })], { household: [SAM] })

    const lasagnes = await card('Lasagnes · 4 barquettes')
    expect(within(lasagnes).getByText(phrase('Sam : 4 × 300 g · selon vos objectifs · estimé'))).toBeInTheDocument()
    expect(within(lasagnes).queryByRole('button', { name: /^Changer le partage/ })).not.toBeInTheDocument()
    await user.click(within(lasagnes).getByRole('button', { name: 'Changer le nombre de «\u00a0Lasagnes\u00a0»' }))
    const sheet = await screen.findByRole('dialog', { name: 'Lasagnes\u202f: combien de barquettes\u202f?' })
    expect(within(sheet).queryByRole('button', { name: 'Parts égales' })).not.toBeInTheDocument()
  })

  it('une recette sans valeurs connues se dresse à poids égaux, et le dit', async () => {
    open([recipe(LASAGNES, { values_unknown: true, estimated_g: 1200 })])

    const lasagnes = await card('Lasagnes · 4 barquettes')
    expect(within(lasagnes).getByText(phrase('Sam : 2 × 300 g · Léa : 2 × 300 g · estimé'))).toBeInTheDocument()
    expect(within(lasagnes).getByText('Valeurs inconnues : parts égales.')).toBeInTheDocument()
    expect(lasagnes.textContent).not.toContain('selon vos objectifs')
  })

  it('sans valeurs connues, un partage posé à la main ne fait pas dire « parts égales » : « Valeurs inconnues. » seul', async () => {
    open([recipe(LASAGNES, { values_unknown: true, containers: 37, estimated_g: 1850, split: { [SAM_ID]: 37, [LEA_ID]: 0 } })])

    const lasagnes = await card('Lasagnes · 37 barquettes')
    expect(within(lasagnes).getByText('Valeurs inconnues.')).toBeInTheDocument()
    expect(lasagnes.textContent).not.toContain('parts égales')
  })

  it('personne n’a d’objectifs : la carte dit « parts égales », jamais « selon vos objectifs »', async () => {
    open([recipe(LASAGNES, { by_goals: false, estimated_g: 1200 })])

    const lasagnes = await card('Lasagnes · 4 barquettes')
    expect(within(lasagnes).getByText(phrase('Sam : 2 × 300 g · Léa : 2 × 300 g · parts égales · estimé'))).toBeInTheDocument()
    expect(lasagnes.textContent).not.toContain('selon vos objectifs')
  })

  it('un partage posé à la main ne dit pas « parts égales » : 39 pour Sam, 1 pour Léa', async () => {
    open([recipe(LASAGNES, { by_goals: false, containers: 40, estimated_g: 1410, split: { [SAM_ID]: 39, [LEA_ID]: 1 } })])

    const lasagnes = await card('Lasagnes · 40 barquettes')
    expect(within(lasagnes).getByText(phrase('Sam : 39 × 35 g · Léa : 45 g · estimé'))).toBeInTheDocument()
  })

  it('des barquettes d’un gramme d’écart se comptent par poids, pas une à une', async () => {
    open()
    const unequal = recipe(LASAGNES, {
      by_goals: false,
      containers: 40,
      estimated_g: 1410,
      split: { [SAM_ID]: 39, [LEA_ID]: 1 },
      shares: [
        { person_id: SAM_ID, grams: [...Array<number>(10).fill(36), ...Array<number>(29).fill(35)] },
        { person_id: LEA_ID, grams: [35] },
      ],
    })
    server.use(http.get(`${API}/cooking-sessions/${ID}/dressing`, () => HttpResponse.json({ recipes: [unequal], stored: null, version: 7 })))

    const lasagnes = await card('Lasagnes · 40 barquettes')
    expect(within(lasagnes).getByText(phrase('Sam : 10 × 36 g + 29 × 35 g · Léa : 35 g · estimé'))).toBeInTheDocument()
  })

  it('le complément de l’appelant : une information, rien n’est créé', async () => {
    const { api } = open([recipe(LASAGNES, { complement: { food: 'skyr', grams: 100 } })])

    const lasagnes = await card('Lasagnes · 4 barquettes')
    expect(within(lasagnes).getByText(phrase('Pour toi : + 100 g de skyr, il manque des protéines.'))).toBeInTheDocument()
    expect(api.writes).toEqual([])
  })
})

describe('Peser le plat (§ 12.1)', () => {
  it('pesé : les poids changent, leur somme fait le poids pesé, et l’étiquette dit « pesé »', async () => {
    const { api, user } = open()
    const lasagnes = await card('Lasagnes · 4 barquettes')

    await weigh(user, lasagnes, '1180')

    const line = await within(lasagnes).findByText(phrase('Sam : 2 × 324 g · Léa : 2 × 266 g · selon vos objectifs · pesé'))
    const weights = [...plain(line.textContent).matchAll(/(\d+) × (\d+) g/g)].map(([, count, grams]) => Number(count) * Number(grams))
    expect(weights.reduce((sum, grams) => sum + grams, 0)).toBe(1180)
    expect(said()).toBe('Pesé ! Les poids sont justes maintenant.')
    expect(api.writes).toEqual([
      {
        method: 'POST',
        path: 'dressing/weighings',
        key: expect.stringMatching(KEY),
        body: { recipe_id: LASAGNES, grams: 1180, confirm: false },
      },
    ])
  })

  it('un poids hors de la moitié au double de l’estimation se confirme : « Oui » le pose', async () => {
    const { api, user } = open()
    const lasagnes = await card('Lasagnes · 4 barquettes')

    await weigh(user, lasagnes, '3000')
    await within(lasagnes).findByText(phrase('3 000 g, sans le récipient ?'))
    await user.click(within(lasagnes).getByRole('button', { name: 'Oui' }))

    await within(lasagnes).findByText(phrase('Sam : 2 × 823 g · Léa : 2 × 677 g · selon vos objectifs · pesé'))
    expect(api.writes.map(({ body }) => body)).toEqual([
      { recipe_id: LASAGNES, grams: 3000, confirm: false },
      { recipe_id: LASAGNES, grams: 3000, confirm: true },
    ])
  })

  it('« Je corrige » rend le champ, sans rien poser', async () => {
    const { api, user } = open()
    const lasagnes = await card('Lasagnes · 4 barquettes')

    await weigh(user, lasagnes, '300')
    await within(lasagnes).findByText(phrase('300 g, sans le récipient ?'))
    await user.click(within(lasagnes).getByRole('button', { name: 'Je corrige' }))

    expect(within(lasagnes).getByLabelText(LASAGNES_FIELD)).toHaveFocus()
    expect(within(lasagnes).getByText(phrase('Sam : 2 × 310 g · Léa : 2 × 255 g · selon vos objectifs · estimé'))).toBeInTheDocument()
    expect(api.writes).toHaveLength(1)
  })

  // Le refus écrit lui-même « 50 000 » : l'espace des milliers, simple, insécable ou fine, se lit.
  it.each(['1 180', '1\u00a0180', '1\u202f180'])('« %s » se lit 1 180 g', async (typed) => {
    const { api, user } = open()
    const lasagnes = await card('Lasagnes · 4 barquettes')

    await weigh(user, lasagnes, typed)

    await within(lasagnes).findByText(phrase('Sam : 2 × 324 g · Léa : 2 × 266 g · selon vos objectifs · pesé'))
    expect(api.writes.map(({ body }) => body)).toEqual([{ recipe_id: LASAGNES, grams: 1180, confirm: false }])
  })

  it.each(['0', '12,5', '50001', '50 001', '1 18', '11 80'])(
    '« %s » n’est pas un poids : le champ le dit et reprend le focus, à chaque refus ; rien ne part',
    async (typed) => {
      const { api, user } = open()
      const lasagnes = await card('Lasagnes · 4 barquettes')

      await weigh(user, lasagnes, typed)

      const field = within(lasagnes).getByLabelText(LASAGNES_FIELD)
      expect(within(lasagnes).getByRole('alert')).toHaveTextContent('Un nombre entier de grammes, de 1 à 50 000.')
      await waitFor(() => expect(field).toHaveFocus())
      await user.click(within(lasagnes).getByRole('button', { name: 'C’est pesé' }))
      await waitFor(() => expect(field).toHaveFocus())
      expect(api.writes).toEqual([])
    },
  )

  it('une pesée refusée : la bulle le dit ; la renvoyer garde sa clé, un autre poids en prend une autre', async () => {
    const { user } = open()
    const keys: (string | null)[] = []
    server.use(
      http.post(`${API}/cooking-sessions/${ID}/dressing/weighings`, ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'))
        return keys.length <= 2 ? problem(409, 'session_etat_incompatible') : undefined
      }),
    )
    const lasagnes = await card('Lasagnes · 4 barquettes')

    await weigh(user, lasagnes, '1180')
    await waitFor(() => expect(said()).toBe('Ce n’est pas parti. Réessaie.'))
    await user.click(within(lasagnes).getByRole('button', { name: 'C’est pesé' }))
    await waitFor(() => expect(keys).toHaveLength(2))
    await user.clear(within(lasagnes).getByLabelText(LASAGNES_FIELD))
    await user.type(within(lasagnes).getByLabelText(LASAGNES_FIELD), '1190')
    await user.click(within(lasagnes).getByRole('button', { name: 'C’est pesé' }))

    await waitFor(() => expect(said()).toBe('Pesé ! Les poids sont justes maintenant.'))
    expect(keys[0]).toMatch(KEY)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).toMatch(KEY)
    expect(keys[2]).not.toBe(keys[0])
  })

  it('un plat sans poids estimé attend la balance, puis se partage', async () => {
    const { user } = open([recipe(LASAGNES, { estimated_g: null })])
    const lasagnes = await card('Lasagnes · 4 barquettes')
    expect(within(lasagnes).getByText('Je ne sais pas ce que pèse ce plat : pèse-le, je partage ensuite.')).toBeInTheDocument()

    await weigh(user, lasagnes, '1130')

    await within(lasagnes).findByText(phrase('Sam : 2 × 310 g · Léa : 2 × 255 g · selon vos objectifs · pesé'))
  })
})

describe('Léger, copieux (§ 12.1)', () => {
  it.each([
    [
      { kind: 'light' as const, proposed_count: 3 },
      'C’est léger. J’en fais 3 au lieu de 4 ?',
      'Lasagnes · 3 barquettes',
      'On dresse ! 3 barquettes.',
    ],
    [{ kind: 'heavy' as const, proposed_count: 5 }, 'C’est copieux. J’en fais 5 ?', 'Lasagnes · 5 barquettes', 'On dresse ! 5 barquettes.'],
  ])('« Oui » change le nombre de barquettes et refait le partage (%#)', async (diagnosis, question, changed, bubble) => {
    const { api, user } = open([recipe(LASAGNES, { diagnosis, split: { [SAM_ID]: 3, [LEA_ID]: 1 } })])
    const lasagnes = await card('Lasagnes · 4 barquettes')

    expect(within(lasagnes).getByText(phrase(question))).toBeInTheDocument()
    await user.click(within(lasagnes).getByRole('button', { name: 'Oui' }))

    expect(await card(changed)).toBeInTheDocument()
    expect(said()).toBe(bubble)
    expect(api.writes).toEqual([
      {
        method: 'PUT',
        path: 'dressing',
        key: expect.stringMatching(KEY),
        ifMatch: '"v7"',
        body: { recipes: [{ recipe_id: LASAGNES, containers: diagnosis.proposed_count, split: null }] },
      },
    ])
  })
})

describe('Le partage (§ 12.1)', () => {
  it('le retour arrière du navigateur ferme la feuille du partage et laisse au rangement', async () => {
    const { user, routeur } = open()
    const lasagnes = await card('Lasagnes · 4 barquettes')
    await expectBackCloses(routeur, async () => {
      await user.click(within(lasagnes).getByRole('button', { name: 'Changer le partage de «\u00a0Lasagnes\u00a0»' }))
      return screen.findByRole('dialog', { name: 'Lasagnes\u202f: combien pour chacun\u202f?' })
    })
    expect(lasagnes).toBeInTheDocument()
  })

  it('« 3 pour moi, 1 pour Léa » : la feuille pose le partage de la recette', async () => {
    const { api, user } = open()
    await user.click(within(await card('Lasagnes · 4 barquettes')).getByRole('button', { name: 'Changer le partage de «\u00a0Lasagnes\u00a0»' }))
    const sheet = await screen.findByRole('dialog', { name: 'Lasagnes\u202f: combien pour chacun\u202f?' })

    await user.click(within(sheet).getByRole('button', { name: 'Une de plus pour Sam' }))
    await user.click(within(sheet).getByRole('button', { name: 'Une de moins pour Léa' }))
    expect(within(sheet).getByRole('status')).toHaveTextContent('4 barquettes en tout.')
    await user.click(within(sheet).getByRole('button', { name: 'C’est noté' }))

    const lasagnes = await card('Lasagnes · 4 barquettes')
    await within(lasagnes).findByText(phrase('Sam : 3 × 296 g · Léa : 242 g · selon vos objectifs · estimé'))
    expect(api.writes.map(({ body }) => body)).toEqual([
      { recipes: [{ recipe_id: LASAGNES, containers: 4, split: { [SAM_ID]: 3, [LEA_ID]: 1 } }] },
    ])
  })

  it('deux recettes : chaque bouton et chaque feuille nomment leur plat', async () => {
    const { user } = open([LASAGNES_4, CURRY_6])
    await card('Lasagnes · 4 barquettes')
    const curry = await card('Curry · 6 barquettes')

    await user.click(within(curry).getByRole('button', { name: 'Peser le plat de «\u00a0Curry\u00a0»' }))
    expect(within(curry).getByLabelText('Le plat de « Curry », cuit, sans son récipient')).toHaveFocus()

    await user.click(within(await card('Curry · 6 barquettes')).getByRole('button', { name: 'Changer le partage de «\u00a0Curry\u00a0»' }))

    const sheet = await screen.findByRole('dialog', { name: 'Curry\u202f: combien pour chacun\u202f?' })
    expect(within(sheet).getByRole('status')).toHaveTextContent('6 barquettes en tout.')
  })

  it('le total suit les barquettes de chacun ; « Parts égales » les partage à égalité', async () => {
    const { api, user } = open([recipe(LASAGNES, { split: { [SAM_ID]: 3, [LEA_ID]: 1 } })])
    await user.click(within(await card('Lasagnes · 4 barquettes')).getByRole('button', { name: 'Changer le partage de «\u00a0Lasagnes\u00a0»' }))
    const sheet = await screen.findByRole('dialog', { name: 'Lasagnes\u202f: combien pour chacun\u202f?' })

    await user.click(within(sheet).getByRole('button', { name: 'Une de plus pour Léa' }))
    expect(within(sheet).getByRole('status')).toHaveTextContent('5 barquettes en tout.')
    await user.click(within(sheet).getByRole('button', { name: 'Parts égales' }))

    await card('Lasagnes · 5 barquettes')
    expect(api.writes.map(({ body }) => body)).toEqual([{ recipes: [{ recipe_id: LASAGNES, containers: 5, split: null }] }])
  })

  it('jamais moins d’une barquette, ni plus de 40, ni moins de zéro pour quelqu’un', async () => {
    const { user } = open([recipe(LASAGNES, { containers: 1 })])
    await user.click(within(await card('Lasagnes · 1 barquette')).getByRole('button', { name: 'Changer le partage de «\u00a0Lasagnes\u00a0»' }))
    const sheet = await screen.findByRole('dialog', { name: 'Lasagnes\u202f: combien pour chacun\u202f?' })

    await user.click(within(sheet).getByRole('button', { name: 'Une de moins pour Sam' }))
    await user.click(within(sheet).getByRole('button', { name: 'Une de moins pour Léa' }))
    expect(within(sheet).getByRole('status')).toHaveTextContent('1 barquette en tout.')
    expect(within(sheet).getByRole('button', { name: 'Une de moins pour Sam' })).toHaveAttribute('aria-disabled', 'true')
    expect(within(sheet).getByRole('button', { name: 'Une de moins pour Léa' })).toHaveAttribute('aria-disabled', 'true')
    for (let added = 0; added < 40; added += 1) await user.click(within(sheet).getByRole('button', { name: 'Une de plus pour Léa' }))
    expect(within(sheet).getByRole('status')).toHaveTextContent('40 barquettes en tout.')
    expect(within(sheet).getByRole('button', { name: 'Une de plus pour Sam' })).toHaveAttribute('aria-disabled', 'true')
    expect(within(sheet).getByRole('button', { name: 'Une de plus pour Léa' })).toHaveFocus()
  })
})

describe('Deux téléphones (§ 12.1)', () => {
  it('l’autre a changé le dressage entre-temps : rien n’est écrit, l’écran se met à jour et le dit', async () => {
    const { api, user } = open([recipe(LASAGNES, { diagnosis: { kind: 'light', proposed_count: 3 } })])
    const lasagnes = await card('Lasagnes · 4 barquettes')

    api.change(LASAGNES, { containers: 6, diagnosis: null })
    await user.click(within(lasagnes).getByRole('button', { name: 'Oui' }))

    expect(await card('Lasagnes · 6 barquettes')).toBeInTheDocument()
    await waitFor(() => expect(said()).toBe('Le dressage vient de changer. Regarde, et recommence.'))
    expect(api.writes).toHaveLength(1)
  })

  it('la feuille ouverte quand l’autre change le partage : son « C’est noté » part sur la version de l’ouverture, et n’écrit rien', async () => {
    const { api, user } = open()
    await user.click(within(await card('Lasagnes · 4 barquettes')).getByRole('button', { name: 'Changer le partage de «\u00a0Lasagnes\u00a0»' }))
    const sheet = await screen.findByRole('dialog', { name: 'Lasagnes\u202f: combien pour chacun\u202f?' })

    api.change(LASAGNES, { split: { [SAM_ID]: 3, [LEA_ID]: 1 } })
    await act(() => vi.advanceTimersByTimeAsync(DRESSING_POLL_MS))
    // Relu sous la feuille : la carte dit déjà le partage de l'autre, la feuille garde ses comptes.
    await screen.findByText(/^Sam : 3 × /)
    await user.click(within(sheet).getByRole('button', { name: 'Une de moins pour Léa' }))
    await user.click(within(sheet).getByRole('button', { name: 'C’est noté' }))

    await waitFor(() => expect(said()).toBe('Le dressage vient de changer. Regarde, et recommence.'))
    expect(api.writes.map(({ ifMatch }) => ifMatch)).toEqual(['"v7"'])
    expect(api.current().recipes[0]?.split).toEqual({ [SAM_ID]: 3, [LEA_ID]: 1 })
  })

  it('ce que fait l’autre se voit : le dressage se relit', async () => {
    const { api } = open()
    await card('Lasagnes · 4 barquettes')
    const before = api.reads()

    api.change(LASAGNES, { weighed_g: 1180 })
    await act(() => vi.advanceTimersByTimeAsync(DRESSING_POLL_MS))

    await within(await card('Lasagnes · 4 barquettes')).findByText(phrase('Sam : 2 × 324 g · Léa : 2 × 266 g · selon vos objectifs · pesé'))
    expect(api.reads()).toBeGreaterThan(before)
  })
})

describe('Les pannes (§ 12.1)', () => {
  it('un changement refusé : la bulle le dit, la carte ne bouge pas', async () => {
    const { user } = open([recipe(LASAGNES, { diagnosis: { kind: 'heavy', proposed_count: 5 } })])
    server.use(http.put(`${API}/cooking-sessions/${ID}/dressing`, () => problem(409, 'partage_hors_du_foyer')))
    const lasagnes = await card('Lasagnes · 4 barquettes')

    await user.click(within(lasagnes).getByRole('button', { name: 'Oui' }))

    await waitFor(() => expect(said()).toBe('Ce n’est pas parti. Réessaie.'))
    expect(screen.getByRole('region', { name: 'Lasagnes · 4 barquettes' })).toBeInTheDocument()
  })

  it('le dressage ne se lit pas : l’écran le dit', async () => {
    open()
    server.use(http.get(`${API}/cooking-sessions/${ID}/dressing`, () => problem(409, 'session_etat_incompatible')))

    expect(await screen.findByText('Le dressage ne se lit pas pour l’instant.')).toBeInTheDocument()
  })

  it('l’ordre des titres ne saute aucun niveau : sous la session, une carte par recette, puis le rangement', async () => {
    open()
    await card('Lasagnes · 4 barquettes')
    const levels = screen.getAllByRole('heading').map((heading) => Number(heading.tagName.slice(1)))
    expect(levels[0]).toBe(1)
    expect(levels.slice(1).every((level, rank) => level <= levels[rank]! + 1)).toBe(true)
    expect(screen.getByRole('heading', { level: 2, name: 'Lasagnes · 4 barquettes' })).toBeInTheDocument()
  })

  it('n’a aucune violation axe', async () => {
    const { container } = open([
      recipe(LASAGNES, { diagnosis: { kind: 'light', proposed_count: 3 }, complement: { food: 'skyr', grams: 100 } }),
    ])
    await card('Lasagnes · 4 barquettes')
    expect(await verifieAxe(container)).toEqual([])
  })
})
