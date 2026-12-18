import { onlineManager } from '@tanstack/react-query'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { MotionGlobalConfig, processFrame } from 'motion/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { CookingSession } from '../api/ressources/cooking'
import { verifieAxe } from '../test/axe'
import { expectBackCloses } from '../test/back'
import { titreDeStatut } from '../textes/erreurs'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId, type Write } from '../test/cooking'
import { LEA, SAM } from '../test/foyer'
import { fakeKitchen, kitchen } from '../test/kitchen'
import { crew, fakePlan, planStep, timeline } from '../test/plan'
import { plain } from '../test/plain'
import { DESKTOP, PHONE, setViewport } from '../test/viewport'
import { unlockAlarmSound } from './alarmSound'
import { POLL_MS } from './usePlanRequests'

// Le plan d'une session (§ 10) sur le VRAI arbre de routes : seule l'API est simulée.
// Le son des alarmes est remplacé par des espions (`alarmSound.test.ts` le teste).
vi.mock('./alarmSound', () => ({ ringAlarm: vi.fn<() => void>(), unlockAlarmSound: vi.fn<() => void>() }))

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
const CURRY = '00000000-0000-4000-8000-0000000c0001'
const LASAGNES = '00000000-0000-4000-8000-0000000c0002'
const recipe = (recipe_id: string, title: string): CookingSession['recipes'][number] => ({ recipe_id, title, image_id: null, servings: 4, recipe_servings: 4 })
const ready = () => session(1, { state: 'ready', recipes: [recipe(CURRY, 'Curry'), recipe(LASAGNES, 'Lasagnes')] })

function open(script?: Parameters<typeof fakePlan>[1], options?: Parameters<typeof mount>[1]) {
  const cooking = fakeCooking(server, [ready()])
  // « C'est parti ! » mène à la cuisine ; le foyer du plan, posé après, passe devant le sien.
  fakeKitchen(server, { screens: { me: kitchen() } })
  const api = fakePlan(server, { onStart: () => cooking.change(ID, { state: 'cooking' }), ...script })
  return { api, cooking, ...mount(`/cuisiner/session/${ID}/plan`, options) }
}

const card = (name: string) => screen.findByRole('button', { name })
// La bulle de Popote, non l'annonce du changement d'écran (hors du contenu).
const said = () => within(screen.getByRole('main')).getByRole('status')
/**
 * Le temps passe jusqu'à ce que Popote dise `text` : le calcul se relit toutes les 1,5 s. L'attente se compte sur l'horloge simulée,
 * qui avance d'une relecture à chaque essai.
 */
const untilSaid = (text: string) =>
  waitFor(
    async () => {
      await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
      expect(said()).toHaveTextContent(text)
    },
    { timeout: 10 * POLL_MS },
  )
const prepare = () => screen.getByRole('button', { name: 'Préparer le plan' })
const planOf = (writes: Write[]) => writes.filter((write) => write.path === 'plans')

describe('le plan (/cuisiner/session/:id/plan)', () => {
  it('sur PC (900 px et plus), le menu de la session et ses parts se lisent à côté du plan ; au téléphone, il est à l’étape d’avant', async () => {
    setViewport(DESKTOP)
    open()
    const menu = await screen.findByRole('list', { name: 'Au menu' })
    expect(within(menu).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Curry4 parts', 'Lasagnes4 parts'])

    cleanup()
    setViewport(PHONE)
    open()
    await screen.findByRole('button', { name: 'Préparer le plan' })
    expect(screen.queryByRole('list', { name: 'Au menu' })).not.toBeInTheDocument()
  })

  it('s’ouvre sur les choix de la dernière session : les cuisiniers, les appareils et leurs places', async () => {
    open()
    expect(await screen.findByRole('button', { name: 'Sam', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Léa', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Four · 2 plats', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Plaques · 4 feux', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Autocuiseur', pressed: false })).toBeInTheDocument()
    expect(said()).toHaveTextContent('Qui cuisine ?')
  })

  // « Préparer » pose l'équipage avant de demander le plan : sans équipage posé, aucun plan n'existe, et sa lecture serait une 404.
  it.each([
    ['l’équipage de la dernière session', ['crew'], crew()],
    ['l’équipage posé sur la session', ['crew', 'plan'], crew({ source: 'session' })],
  ])('à l’ouverture, avec %s, l’écran lit %j', async (_case, reads, start) => {
    const { api } = open({ crew: start })
    await card('Sam')
    expect(api.reads).toEqual(reads)
  })

  it('« Préparer le plan » pose l’équipage, dit « Je prépare le plan… » pendant le calcul, puis le plan', async () => {
    const { api, user } = open()
    await card('Sam')
    await user.click(prepare())

    expect(await screen.findByText('Je prépare le plan…')).toBeInTheDocument()
    await untilSaid('1 h 50 à deux, au lieu de 3 h 05 l’une après l’autre.')
    expect(screen.getByText(/Si on commence maintenant : fini à/)).toHaveTextContent('Si on commence maintenant : fini à 12 h 20.')
    const [put, post] = api.writes
    expect(put).toMatchObject({
      method: 'PUT',
      ifMatch: '"v3"',
      key: expect.stringMatching(/^".+"$/) as unknown as string,
      body: {
        cooks: [{ person_id: SAM.id }, { person_id: LEA.id }],
        appliances: [
          { code: 'four', places: 2, available: true },
          { code: 'plaques', places: 4, available: true },
          { code: 'autocuiseur', places: 1, available: false },
        ],
      },
    })
    expect(post).toMatchObject({ method: 'POST', path: 'plans', body: { job_id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown as string } })
    expect(post!.key).not.toBe(put!.key)
  })

  it('un équipage déjà posé et inchangé ne se repose pas', async () => {
    const { api, user } = open({ crew: crew({ source: 'session' }) })
    await card('Sam')
    await user.click(prepare())
    await untilSaid('1 h 50 à deux')
    expect(api.writes.map((write) => write.method)).toEqual(['POST'])
  })

  it('un cuisinier, deux, quatre : « + Quelqu’un d’autre » s’arrête à quatre', async () => {
    const { api, user } = open()
    await user.click(await card('Léa'))
    expect(screen.getByRole('button', { name: 'Léa', pressed: false })).toBeInTheDocument()
    await user.click(prepare())
    await untilSaid('Seul : 2 h 35, au lieu de 3 h 05 l’une après l’autre.')

    await user.click(screen.getByRole('button', { name: 'Léa', pressed: false }))
    await untilSaid('1 h 50 à deux')
    for (const [name, headline] of [
      ['Tom', '1 h 35 à 3'],
      ['Zoé', '1 h 30 à 4'],
    ] as const) {
      await user.click(screen.getByRole('button', { name: 'Quelqu’un d’autre' }))
      const sheet = await screen.findByRole('dialog', { name: 'Quelqu’un d’autre' })
      await user.type(within(sheet).getByRole('textbox', { name: 'Son prénom' }), `  ${name} `)
      await user.click(within(sheet).getByRole('button', { name: 'Ajouter' }))
      await untilSaid(headline)
    }
    // « + Quelqu'un d'autre » parti, le focus va à celle qu'il a ajoutée.
    expect(screen.getByRole('button', { name: 'Retirer Zoé' })).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Quelqu’un d’autre' })).not.toBeInTheDocument()
    expect(screen.getByText('Quatre cuisiniers au plus.')).toBeInTheDocument()
    expect(api.writes.filter((write) => write.method === 'PUT').at(-1)!.body).toMatchObject({
      cooks: [{ person_id: SAM.id }, { person_id: LEA.id }, { name: 'Tom' }, { name: 'Zoé' }],
    })
  })

  it('un prénom vide ne s’ajoute pas, et le focus revient au champ à chaque refus ; il tient en 40 caractères', async () => {
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Quelqu’un d’autre' }))
    const sheet = await screen.findByRole('dialog', { name: 'Quelqu’un d’autre' })
    const field = within(sheet).getByRole('textbox', { name: 'Son prénom' })
    expect(field).toHaveAttribute('maxlength', '40')
    await user.type(field, '   ')
    await user.click(within(sheet).getByRole('button', { name: 'Ajouter' }))
    expect(within(sheet).getByRole('alert')).toHaveTextContent('Écris son prénom.')
    await waitFor(() => expect(field).toHaveFocus())
    await user.click(within(sheet).getByRole('button', { name: 'Ajouter' }))
    await waitFor(() => expect(field).toHaveFocus())
    expect(screen.getAllByRole('button', { pressed: true }).map((button) => button.textContent)).toEqual(['Sam', 'Léa', 'Four · 2 plats', 'Plaques · 4 feux'])
  })

  it('un prénom déjà là ne s’ajoute pas, celui d’un membre qui ne cuisine pas si', async () => {
    const { api, user } = open()
    const addGuest = async (name: string) => {
      await user.click(screen.getByRole('button', { name: 'Quelqu’un d’autre' }))
      const sheet = await screen.findByRole('dialog', { name: 'Quelqu’un d’autre' })
      await user.type(within(sheet).getByRole('textbox', { name: 'Son prénom' }), name)
      await user.click(within(sheet).getByRole('button', { name: 'Ajouter' }))
      return sheet
    }
    const refused = async (name: string) => {
      const sheet = await addGuest(name)
      expect(within(sheet).getByRole('alert')).toHaveTextContent('Ce prénom est déjà là.')
      await waitFor(() => expect(within(sheet).getByRole('textbox', { name: 'Son prénom' })).toHaveFocus())
      fireEvent(sheet, new Event('cancel', { cancelable: true }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    await card('Sam')

    await refused(' sam ')
    await refused('LEA')
    await addGuest('Tom')
    await refused('tom')
    await user.click(screen.getByRole('button', { name: 'Léa', pressed: true }))
    await addGuest('Léa')
    await user.click(prepare())
    await untilSaid('1 h 35 à 3')
    expect(api.writes.filter((write) => write.method === 'PUT').at(-1)!.body).toMatchObject({
      cooks: [{ person_id: SAM.id }, { name: 'Tom' }, { name: 'Léa' }],
    })
  })

  it('le membre allumé après un invité de son prénom en prend la place, même à quatre', async () => {
    const { api, user } = open()
    await card('Sam')
    await user.click(screen.getByRole('button', { name: 'Léa', pressed: true }))
    for (const name of ['Tom', 'Zoé', 'lea']) {
      await user.click(screen.getByRole('button', { name: 'Quelqu’un d’autre' }))
      const sheet = await screen.findByRole('dialog', { name: 'Quelqu’un d’autre' })
      await user.type(within(sheet).getByRole('textbox', { name: 'Son prénom' }), name)
      await user.click(within(sheet).getByRole('button', { name: 'Ajouter' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }

    await user.click(screen.getByRole('button', { name: 'Léa', pressed: false }))
    expect(screen.getByRole('button', { name: 'Léa', pressed: true })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retirer lea' })).not.toBeInTheDocument()
    await user.click(prepare())
    await untilSaid('1 h 30 à 4')
    expect(api.writes.filter((write) => write.method === 'PUT').at(-1)!.body).toMatchObject({
      cooks: [{ person_id: SAM.id }, { person_id: LEA.id }, { name: 'Tom' }, { name: 'Zoé' }],
    })
  })

  it('la pastille d’un invité dit qu’elle le retire, et le focus va ensuite à « Quelqu’un d’autre »', async () => {
    const { api, user } = open()
    await card('Sam')
    for (const name of ['Tom', 'Zoé']) {
      await user.click(screen.getByRole('button', { name: 'Quelqu’un d’autre' }))
      const sheet = await screen.findByRole('dialog', { name: 'Quelqu’un d’autre' })
      await user.type(within(sheet).getByRole('textbox', { name: 'Son prénom' }), name)
      await user.click(within(sheet).getByRole('button', { name: 'Ajouter' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    expect(screen.queryByRole('button', { name: 'Quelqu’un d’autre' })).not.toBeInTheDocument()
    const tom = screen.getByRole('button', { name: 'Retirer Tom' })
    expect(tom).not.toHaveAttribute('aria-pressed')

    await user.click(tom)
    expect(screen.queryByRole('button', { name: 'Retirer Tom' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Quelqu’un d’autre' })).toHaveFocus()
    await user.click(prepare())
    await untilSaid('1 h 35 à 3')
    expect(api.writes.filter((write) => write.method === 'PUT').at(-1)!.body).toMatchObject({
      cooks: [{ person_id: SAM.id }, { person_id: LEA.id }, { name: 'Zoé' }],
    })
  })

  it('un prénom que l’API dit déjà là se dit comme un équipage refusé', async () => {
    const { api, user } = open()
    await card('Sam')
    api.refuse(() => problem(422, 'prenom_deja_la'), 'crew')
    await user.click(screen.getByRole('button', { name: 'Léa', pressed: true }))
    await user.click(prepare())
    await untilSaid('Ces cuisiniers ne vont pas : un prénom manque, ou quelqu’un est là deux fois.')
    expect(planOf(api.writes)).toEqual([])
  })

  it('le « … » d’un appareil change ses places, de 1 à 8 ; à chaque borne, le bouton garde le focus et n’agit plus', async () => {
    const { api, user } = open()
    await user.click(await screen.findByRole('button', { name: 'Les places\u202f: four' }))
    const sheet = await screen.findByRole('dialog', { name: 'Four' })
    const more = within(sheet).getByRole('button', { name: 'Une de plus' })
    more.focus()
    for (let count = 2; count <= 8; count += 1) await user.keyboard('{Enter}')
    expect(within(sheet).getByText('8 plats')).toBeInTheDocument()
    expect(more).toHaveAttribute('aria-disabled', 'true')
    expect(more).toHaveFocus()
    const fewer = within(sheet).getByRole('button', { name: 'Une de moins' })
    fewer.focus()
    for (let count = 8; count >= 1; count -= 1) await user.keyboard('{Enter}')
    expect(within(sheet).getByText('1 plat')).toBeInTheDocument()
    expect(fewer).toHaveAttribute('aria-disabled', 'true')
    expect(fewer).toHaveFocus()
    await user.click(within(sheet).getByRole('button', { name: 'C’est noté' }))
    expect(await screen.findByRole('button', { name: 'Four · 1 plat', pressed: true })).toBeInTheDocument()
    expect(api.writes).toEqual([])
  })

  it('un changement d’équipage relance le plan ; éteindre puis rallumer redonne le même plan', async () => {
    const { api, user } = open()
    await card('Sam')
    await user.click(prepare())
    await untilSaid('1 h 50 à deux')

    await user.click(screen.getByRole('button', { name: 'Autocuiseur', pressed: false }))
    expect(await screen.findByText('Je prépare le plan…')).toBeInTheDocument()
    await untilSaid('1 h 50 à deux')
    await user.click(screen.getByRole('button', { name: 'Autocuiseur', pressed: true }))
    await waitFor(() => expect(planOf(api.writes)).toHaveLength(3))
    await untilSaid('1 h 50 à deux')

    expect(api.versions()).toHaveLength(2)
    expect(api.writes.filter((write) => write.method === 'PUT').map((write) => write.ifMatch)).toEqual(['"v3"', '"v4"', '"v5"'])
  })

  it('un appareil éteint dont une recette a besoin : « Je rallume le four » le rallume, garde le focus sur sa pastille et relance', async () => {
    const { api, user } = open({ crew: crew({ source: 'session' }) })
    api.refuse(() => problem(409, 'appareil_manquant', { appliance: 'four', recipe_ids: [LASAGNES] }))
    await card('Sam')
    await user.click(screen.getByRole('button', { name: 'Four · 2 plats', pressed: true }))
    await user.click(prepare())

    await untilSaid('Sans four, pas de « Lasagnes ». Je rallume le four, ou je l’enlève ?')
    await user.click(screen.getByRole('button', { name: 'Je rallume le four' }))
    // Le bouton disparaît avec le refus : le focus va à la pastille qu'il vient d'allumer, non au corps de la page.
    expect(screen.getByRole('button', { name: 'Four · 2 plats', pressed: true })).toHaveFocus()
    await untilSaid('1 h 50 à deux')
    const puts = api.writes.filter((write) => write.method === 'PUT')
    expect(puts.at(-1)!.body).toMatchObject({ appliances: [{ code: 'four', available: true }, {}, {}] })
  })

  it('« Je l’enlève » retire la recette du menu, à la version lue, et le dit ; le plan attend « Préparer le plan »', async () => {
    const { api, cooking, user } = open({ crew: crew({ source: 'session' }) })
    api.refuse(() => problem(409, 'appareil_manquant', { appliance: 'four', recipe_ids: [LASAGNES] }))
    await card('Sam')
    await user.click(screen.getByRole('button', { name: 'Four · 2 plats', pressed: true }))
    await user.click(prepare())
    await untilSaid('Sans four, pas de « Lasagnes ». Je rallume le four, ou je l’enlève ?')

    await user.click(screen.getByRole('button', { name: 'Je l’enlève' }))

    await untilSaid('« Lasagnes » n’est plus au menu.')
    expect(cooking.writes.filter((write) => write.method === 'DELETE')).toEqual([expect.objectContaining({ path: `recipes/${LASAGNES}`, ifMatch: '"v3"' })])
    expect(screen.queryByRole('button', { name: 'Je rallume le four' })).not.toBeInTheDocument()
    // Le bouton part avec le refus : le focus va à ce qui suit, « Préparer le plan ».
    expect(prepare()).toHaveFocus()
    expect(planOf(api.writes)).toHaveLength(1)
  })

  it('deux recettes sans l’appareil, tout le menu : « je les enlève » mène au menu ; rallumé par sa pastille, le refus quitte la bulle', async () => {
    const { api, user } = open({ crew: crew({ source: 'session' }) })
    api.refuse(() => problem(409, 'appareil_manquant', { appliance: 'four', recipe_ids: [CURRY, LASAGNES] }))
    await card('Sam')
    await user.click(screen.getByRole('button', { name: 'Four · 2 plats', pressed: true }))
    await user.click(prepare())
    await untilSaid('Sans four, pas de « Curry » et « Lasagnes ». Je rallume le four, ou je les enlève ?')
    // Retirer tout le menu laisserait une session sans rien à cuisiner : on va le changer.
    expect(screen.getByRole('link', { name: 'Voir le menu' })).toHaveAttribute('href', `/cuisiner/session/${ID}/menu`)
    expect(screen.queryByRole('button', { name: 'Je les enlève' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Four · 2 plats', pressed: false }))

    expect(said()).toHaveTextContent('Qui cuisine ?')
    expect(screen.queryByRole('button', { name: 'Je rallume le four' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Voir le menu' })).not.toBeInTheDocument()
    expect(planOf(api.writes)).toHaveLength(1)
  })

  it.each([
    [
      'un appareil trop petit',
      () => problem(422, 'appareil_trop_petit', { appliance: 'four', needed: 10, places: 8 }),
      'Le four n’a que 8 places, il en faut 10. Réduis les parts, ou ajoute un appareil.',
      { name: 'Réduire les parts', href: `/cuisiner/session/${ID}/menu` },
    ],
    [
      'un plan trop gros',
      () => problem(422, 'plan_trop_gros', { max_steps: 120 }),
      'Il y a trop de recettes pour un seul plan. Retires-en une.',
      { name: 'Voir le menu', href: `/cuisiner/session/${ID}/menu` },
    ],
    [
      'une boucle dans une recette',
      () => problem(422, 'dependance_en_boucle', { recipe_id: CURRY, steps: [`${CURRY}:6`, `${CURRY}:4`] }),
      'Les étapes 4 et 6 de « Curry » s’attendent en boucle. Corrige la recette.',
      { name: 'Corriger «\u00a0Curry\u00a0»', href: `/recettes/${CURRY}` },
    ],
    [
      'une recette disparue',
      () => problem(409, 'recette_introuvable', { recipe_ids: [CURRY] }),
      'Une recette du menu n’existe plus. Retire-la du menu.',
      { name: 'Voir le menu', href: `/cuisiner/session/${ID}/menu` },
    ],
  ])('%s se dit avec son texte et son lien', async (_case, refusal, text, link) => {
    const { api, user } = open()
    api.refuse(refusal)
    await card('Sam')
    await user.click(prepare())
    await untilSaid(text)
    expect(screen.getByRole('link', { name: link.name })).toHaveAttribute('href', link.href)
    expect(prepare()).toBeInTheDocument()
  })

  it.each([
    ['en douceur', false, 'smooth'],
    ['d’un coup en mouvement réduit', true, 'instant'],
  ] as const)('un refus remonte sous les yeux, %s : la phrase et son lien, en haut, quand « Préparer » est en bas', async (_case, reducedMotion, behavior) => {
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    onTestFinished(() => scrolled.mockRestore())
    const { api, user } = open({}, { reducedMotion })
    api.refuse(() => problem(422, 'dependance_en_boucle', { recipe_id: CURRY, steps: [`${CURRY}:6`, `${CURRY}:4`] }))
    await card('Sam')
    await user.click(prepare())
    await untilSaid('Les étapes 4 et 6 de « Curry » s’attendent en boucle. Corrige la recette.')

    await waitFor(() => expect(scrolled).toHaveBeenCalledWith({ behavior, block: 'nearest' }))
    const brought = scrolled.mock.contexts.at(-1) as Element
    expect(brought).toContainElement(said())
    expect(brought).toContainElement(screen.getByRole('link', { name: 'Corriger «\u00a0Curry\u00a0»' }))
  })

  it('les durées manquantes se disent une à une, avec la recette où les écrire', async () => {
    const { api, user } = open()
    api.refuse(() =>
      problem(422, 'durees_manquantes', {
        steps: [
          { recipe_id: CURRY, rank: 3 },
          { recipe_id: LASAGNES, rank: 1 },
        ],
      }),
    )
    await card('Sam')
    await user.click(prepare())
    await untilSaid('2 étapes sans durée.')
    const missing = within(screen.getByRole('list', { name: '2 étapes sans durée.' })).getAllByRole('link')
    expect(missing.map((link) => [plain(link.textContent), link.getAttribute('href')])).toEqual([
      ['« Curry », étape 3', `/recettes/${CURRY}`],
      ['« Lasagnes », étape 1', `/recettes/${LASAGNES}`],
    ])
  })

  it('un refus dont le corps n’a pas sa forme se dit comme une erreur', async () => {
    const { api, user } = open()
    api.refuse(() => problem(409, 'appareil_manquant', { appliance: 'four' }))
    await card('Sam')
    await user.click(prepare())
    await untilSaid(titreDeStatut(409))
    expect(screen.queryByRole('button', { name: /Je rallume/ })).not.toBeInTheDocument()
  })

  it('un calcul qui n’aboutit pas se dit, et se redemande', async () => {
    const { api, user } = open()
    api.end({ state: 'failed', error_code: 'calcul_trop_long' })
    await card('Sam')
    await user.click(prepare())
    await untilSaid('Je n’ai pas réussi à préparer le plan. Réessaie.')
    await user.click(prepare())
    await untilSaid('1 h 50 à deux')
    const [failed, again] = planOf(api.writes).map((write) => (write.body as { job_id: string }).job_id)
    expect(again).not.toBe(failed)
  })

  it('un calcul refusé comme trop gros se dit comme le refus d’avant le calcul', async () => {
    const { api, user } = open()
    api.end({ state: 'failed', error_code: 'trop_gros' })
    await card('Sam')
    await user.click(prepare())
    await untilSaid('Il y a trop de recettes pour un seul plan. Retires-en une.')
    expect(screen.getByRole('link', { name: 'Voir le menu' })).toHaveAttribute('href', `/cuisiner/session/${ID}/menu`)
  })

  it('l’équipage changé sur l’autre téléphone : l’écran montre ce qui est posé', async () => {
    const { api, user } = open()
    await user.click(await card('Léa'))
    api.pose({ cooks: [{ person_id: SAM.id }, { name: 'Tom' }], appliances: crew().appliances })
    await user.click(prepare())
    await untilSaid('Le menu ou les cuisiniers viennent de changer : voici ce qui est posé.')
    expect(await screen.findByRole('button', { name: 'Retirer Tom' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Léa', pressed: false })).toBeInTheDocument()
    expect(planOf(api.writes)).toEqual([])
  })

  it('une personne cochée partie du foyer entre-temps : l’écran le dit et ne la propose plus', async () => {
    const { api, user } = open()
    await card('Sam')
    api.leave(LEA.id)
    api.refuse(() => problem(409, 'cuisinier_hors_du_foyer'), 'crew')
    await user.click(prepare())
    await untilSaid('Une personne cochée n’est plus du foyer : voici qui reste.')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Léa' })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Sam', pressed: true })).toBeInTheDocument()
    expect(planOf(api.writes)).toEqual([])
  })

  it('un équipage refusé se dit, et les choix de l’écran restent', async () => {
    const { api, user } = open()
    await user.click(await card('Léa'))
    api.refuse(() => problem(422, 'equipage_invalide'), 'crew')
    await user.click(prepare())
    await untilSaid('Ces cuisiniers ne vont pas : un prénom manque, ou quelqu’un est là deux fois.')
    expect(screen.getByRole('button', { name: 'Léa', pressed: false })).toBeInTheDocument()
    expect(planOf(api.writes)).toEqual([])
  })

  it('une personne partie du foyer depuis la dernière session n’est pas proposée ni posée', async () => {
    const { api, user } = open({ members: [SAM] })
    await card('Sam')
    expect(screen.queryByRole('button', { name: 'Léa' })).not.toBeInTheDocument()
    await user.click(prepare())
    await untilSaid('Seul : 2 h 35')
    expect(api.writes[0]!.body).toMatchObject({ cooks: [{ person_id: SAM.id }] })
  })

  it('sans cuisinier, le plan ne se demande pas', async () => {
    const { user } = open()
    await user.click(await card('Sam'))
    await user.click(await card('Léa'))
    expect(prepare()).toBeDisabled()
  })

  it.each([
    ['« Quelqu’un d’autre »', 'Quelqu’un d’autre', 'Quelqu’un d’autre'],
    ['le « … » d’un appareil', 'Les places\u202f: four', 'Four'],
  ])('le retour arrière du navigateur ferme %s et laisse sur le plan', async (_sheet, opener, title) => {
    const { user, routeur } = open()
    await expectBackCloses(routeur, async () => {
      await user.click(await screen.findByRole('button', { name: opener }))
      return screen.findByRole('dialog', { name: title })
    })
    expect(screen.getByRole('button', { name: opener })).toBeInTheDocument()
  })

  it('passe axe', async () => {
    const { container, user } = open()
    await card('Sam')
    expect(await verifieAxe(container)).toEqual([])
    await user.click(prepare())
    await untilSaid('1 h 50 à deux')
    expect(await verifieAxe(container)).toEqual([])
  })
})

// Le plan de Sam et Léa : Sam émince pour les deux recettes puis surveille le curry, Léa monte les lasagnes et les sort du four.
const SHOWN = timeline(2, {
  cooks: [
    { ref: 0, person_id: SAM.id, name: null },
    { ref: 1, person_id: LEA.id, name: null },
  ],
  steps: [
    planStep('emincer', { recipe_ids: [CURRY, LASAGNES], cook_ref: 0, start_min: 0, duration_min: 10 }),
    planStep('monter', { recipe_ids: [LASAGNES], cook_ref: 1, start_min: 0, duration_min: 25 }),
    planStep('mijoter', { recipe_ids: [CURRY], cook_ref: null, nature: 'alone', appliance: 'plaques', start_min: 10, duration_min: 40 }),
    planStep('cuire', {
      recipe_ids: [LASAGNES],
      cook_ref: null,
      nature: 'alone',
      appliance: 'four',
      temperature: 180,
      start_min: 25,
      duration_min: 45,
      text: 'Enfourner jusqu’à ce que le dessus dore.',
    }),
    planStep('surveiller', { recipe_ids: [CURRY], cook_ref: 0, nature: 'watch', appliance: 'plaques', start_min: 50, duration_min: 10 }),
    planStep('sortir', { recipe_ids: [LASAGNES], cook_ref: 1, label_code: 'exit_take_out', appliance: 'four', start_min: 70, duration_min: 1 }),
  ],
  phrases: [
    { code: 'merged', recipe_ids: [CURRY, LASAGNES], gesture: 'émincer', food: '00000000-0000-4000-8000-0000000f0001' },
    { code: 'shared_work', cook_refs: [0, 1], minutes: [52, 49] },
    { code: 'longest_first', recipe_id: CURRY },
  ],
})

const start = () => screen.getByRole('button', { name: 'C’est parti\u202f!' })
const startsOf = (writes: Write[]) => writes.filter((write) => write.path === 'starts')
/**
 * Le plan de Sam et Léa préparé, en mouvement réduit sauf demande. Le temps avance par petits pas, pour trouver la frise au début
 * de son mouvement.
 */
async function shown(script: Parameters<typeof fakePlan>[1] = {}, options?: Parameters<typeof mount>[1]) {
  const opened = open({ timelineOf: () => SHOWN, ...script }, options)
  await card('Sam')
  await opened.user.click(prepare())
  await waitFor(
    async () => {
      await act(() => vi.advanceTimersByTimeAsync(50))
      expect(screen.getByRole('region', { name: 'La frise' })).toBeInTheDocument()
    },
    { timeout: 10 * POLL_MS },
  )
  return opened
}
// Le texte lu, ses espaces insécables (« 10 min ») comptés comme des espaces.
const textOf = (element: HTMLElement) => element.textContent.replace(/\s+/g, ' ')
/** `text` à la lettre, ses espaces lus comme n'importe quel blanc : les durées ont des espaces insécables. */
const loosely = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(' ', '\\s')}$`)
// Le mouvement du plan dure un peu plus de 3 s (le grand chiffre) ; l'attente se compte sur l'horloge simulée.
const MOVING = { timeout: 5000 }
const brick = (name: RegExp) => within(screen.getByRole('list', { name: 'Les étapes, dans l’ordre' })).getByRole('button', { name })

describe('le plan préparé (§ 10.2) et « C’est parti ! » (§ 10.4)', () => {
  it('la frise : une ligne par cuisinier, une par appareil occupé ; ses étapes se lisent dans l’ordre, en liste', async () => {
    await shown()
    const frise = screen.getByRole('region', { name: 'La frise' })
    for (const line of ['Sam', 'Léa', 'Plaques', 'Four']) expect(within(frise).getByText(line)).toBeInTheDocument()
    const steps = within(screen.getByRole('list', { name: 'Les étapes, dans l’ordre' })).getAllByRole('button')
    const spoken = [
      '1. Curry + Lasagnes, Sam, tes gestes, dès le début, pendant 10 min',
      '2. Lasagnes, Léa, tes gestes, dès le début, pendant 25 min',
      '3. Curry, sans toi, avec les plaques, à 10 min, pendant 40 min',
      '4. Lasagnes, enfourner jusqu’à ce que le dessus dore, sans toi, avec le four, 180 °C, à 25 min, pendant 45 min',
      '5. Curry, Sam, à surveiller, avec les plaques, à 50 min, pendant 10 min',
      '6. Sortir : Lasagnes, Léa, tes gestes, avec le four, à 1 h 10, pendant 1 min',
    ]
    expect(steps).toHaveLength(spoken.length)
    steps.forEach((step, rank) => expect(step).toHaveAccessibleName(loosely(spoken[rank]!)))
  })

  it('chaque brique se distingue à l’œil : son numéro dans l’ordre du plan, puis ce qu’elle fait, le début de son nom lu', async () => {
    await shown()
    const steps = within(screen.getByRole('list', { name: 'Les étapes, dans l’ordre' })).getAllByRole('button')
    expect(steps.map(textOf)).toEqual(['1. Curry + Lasagnes', '2. Lasagnes', '3. Curry', '4. Lasagnes', '5. Curry', '6. Sortir : Lasagnes'])
  })

  it('des briques à une minute d’écart sur une ligne : la frise s’élargit pour que chacune garde son numéro entier, quitte à défiler', async () => {
    const dense = timeline(1, {
      cooks: [{ ref: 0, person_id: SAM.id, name: null }],
      steps: [
        planStep('emincer', { recipe_ids: [CURRY], cook_ref: 0, start_min: 0, duration_min: 1 }),
        planStep('surveiller', { recipe_ids: [CURRY], cook_ref: 0, appliance: 'plaques', start_min: 1, duration_min: 1 }),
        planStep('monter', { recipe_ids: [LASAGNES], cook_ref: 0, start_min: 2, duration_min: 15 }),
      ],
    })
    await shown({ timelineOf: () => dense })
    const bricks = screen.getByRole('list', { name: 'Les étapes, dans l’ordre' }).parentElement!
    // 17 min de plan, une minute entre deux débuts : 2,25 rem, la place d'un numéro à deux chiffres, pour chaque minute.
    expect(bricks.style.minWidth).toBe(`${17 * 2.25}rem`)
  })

  it('deux briques qui partent à la même minute sur une ligne s’empilent : chacune garde son numéro et son nom visibles', async () => {
    const together = timeline(1, {
      cooks: [{ ref: 0, person_id: SAM.id, name: null }],
      steps: [
        planStep('emincer', { recipe_ids: [CURRY], cook_ref: 0, start_min: 0, duration_min: 12 }),
        planStep('mijoter', { recipe_ids: [CURRY], cook_ref: null, nature: 'alone', start_min: 12, duration_min: 20 }),
        planStep('gratiner', { recipe_ids: [LASAGNES], cook_ref: null, nature: 'alone', start_min: 12, duration_min: 35 }),
      ],
    })
    await shown({ timelineOf: () => together })
    const top = (name: RegExp) => brick(name).closest('li')!.style.top
    expect([top(/^1\. /), top(/^2\. /), top(/^3\. /)]).toEqual(['0rem', '3rem', '6rem'])
    // La ligne « Seul » prend les deux rangées, et la frise avec elle.
    expect(within(screen.getByRole('region', { name: 'La frise' })).getByText('Seul').closest('li')!.style.height).toBe('6rem')
    expect(screen.getByRole('list', { name: 'Les étapes, dans l’ordre' }).parentElement!.parentElement!.style.height).toBe('9rem')
  })

  it('toucher une brique montre l’étape, sa recette et sa durée ; « Fermer » la referme', async () => {
    const { user } = await shown()
    await user.click(brick(/^4\. Lasagnes, enfourner/))
    const sheet = await screen.findByRole('dialog', { name: '4. Lasagnes' })
    // Le geste d'abord : trois briques d'une même recette sur les plaques ne se distinguent que par lui.
    expect(sheet).toHaveTextContent('Enfourner jusqu’à ce que le dessus dore.')
    expect(sheet).toHaveTextContent('Sans toi, avec le four, 180 °C')
    expect(sheet).toHaveTextContent('À 25 min, pendant 45 min')
    await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '4. Lasagnes' })).not.toBeInTheDocument())
  })

  it('les étapes s’envolent de leur recette vers la frise ; en mouvement réduit, la frise s’affiche d’un coup', async () => {
    const row = (name: RegExp) => brick(name).closest('li')!.style.top
    await shown({}, { reducedMotion: true })
    expect(row(/^4\. Lasagnes, enfourner/)).toBe('9rem')
    cleanup()

    // Motion saute d'ordinaire à l'état final (`setup.ts`). Ici il anime, tout en JS (happy-dom n'a pas l'animation du navigateur),
    // une image à chaque pas de l'horloge simulée.
    Object.assign(MotionGlobalConfig, { skipAnimations: false, useManualTiming: true })
    onTestFinished(() => {
      Object.assign(MotionGlobalConfig, { skipAnimations: true, useManualTiming: false })
    })
    await shown({}, { reducedMotion: false })
    // Les lasagnes sont la deuxième recette du menu : leur cuisson part de la deuxième ligne, puis rejoint celle du four.
    expect(row(/^4\. Lasagnes, enfourner/)).toBe('3rem')
    await waitFor(async () => {
      await act(() => vi.advanceTimersByTimeAsync(100))
      act(() => processFrame(performance.now()))
      expect(row(/^4\. Lasagnes, enfourner/)).toBe('9rem')
    }, MOVING)
  })

  it('le grand chiffre descend du temps « l’une après l’autre » au temps du plan ; en mouvement réduit, il est là d’un coup', async () => {
    await shown({}, { reducedMotion: true })
    expect(screen.getByText('1 h 50')).toBeInTheDocument()
    cleanup()

    await shown({}, { reducedMotion: false })
    expect(screen.getByText('3 h 05')).toBeInTheDocument()
    await waitFor(async () => {
      await act(() => vi.advanceTimersByTimeAsync(100))
      expect(screen.getByText('1 h 50')).toBeInTheDocument()
    }, MOVING)
  })

  it('ce que le plan a gagné : trois phrases au plus, de la liste fermée', async () => {
    const unknown = { code: 'four_a_bois', recipe_id: CURRY } as unknown as (typeof SHOWN.phrases)[number]
    await shown({ timelineOf: () => ({ ...SHOWN, phrases: [unknown, ...SHOWN.phrases] }) })
    const gained = within(screen.getByRole('list', { name: 'Ce que le plan a gagné' })).getAllByRole('listitem')
    expect(gained.map(textOf)).toEqual([
      '« Émincer », une seule fois pour « Curry » et « Lasagnes ».',
      '52 min de gestes pour toi, 49 pour Léa.',
      'On commence par « Curry » : c’est le plus long.',
    ])
  })

  it.each([
    [{ code: 'oven_chain', recipe_ids: [LASAGNES, CURRY] }, 'Le four enchaîne : « Lasagnes », puis « Curry ».'],
    [{ code: 'during_cooking', cooking_recipe_id: CURRY, working_recipe_id: LASAGNES }, 'Pendant que « Curry » cuit, on prépare « Lasagnes ».'],
    [{ code: 'shared_work', cook_refs: [1, 0], minutes: [75, 40] }, '1 h 15 de gestes pour Léa, 40 pour toi.'],
  ] as const)('la phrase %o', async (phrase, text) => {
    await shown({ timelineOf: () => ({ ...SHOWN, phrases: [phrase] as unknown as typeof SHOWN.phrases }) })
    expect(within(screen.getByRole('list', { name: 'Ce que le plan a gagné' })).getByRole('listitem')).toHaveTextContent(text)
  })

  it('un plan qui gagne moins de 10 minutes ne dit pas « au lieu de »', async () => {
    await shown({ timelineOf: () => ({ ...SHOWN, sequential_min: 118 }) })
    expect(said()).toHaveTextContent(/^1 h 50 à deux\.$/)
  })

  it('le goulot se dit, et ouvre le réglage de son appareil', async () => {
    const bottleneck = { appliance: 'four', places: 2, places_plus_one: 3, gain_minutes: 12 }
    const { api, user } = await shown({ timelineOf: (posed) => (posed.appliances[0]!.places === 2 ? { ...SHOWN, bottleneck } : SHOWN) })
    await user.click(screen.getByRole('button', { name: loosely('Le four te ralentit. Avec 3 plats à la fois\u202f: 12 min de moins.') }))
    const sheet = await screen.findByRole('dialog', { name: 'Four' })
    await user.click(within(sheet).getByRole('button', { name: 'Une de plus' }))
    await user.click(within(sheet).getByRole('button', { name: 'C’est noté' }))
    await untilSaid('1 h 50 à deux')
    expect(api.writes.filter((write) => write.method === 'PUT').at(-1)!.body).toMatchObject({ appliances: [{ code: 'four', places: 3 }, {}, {}] })
    expect(screen.queryByRole('button', { name: /te ralentit/ })).not.toBeInTheDocument()
  })

  it('aucun plan possible : Popote le dit, et « Ajouter quelqu’un » relance avec un cuisinier de plus', async () => {
    const { api, user } = open({
      crew: crew({ cooks: [{ person_id: SAM.id, name: null }] }),
      timelineOf: (posed) => (posed.cooks.length === 1 ? null : SHOWN),
    })
    await card('Sam')
    await user.click(prepare())
    await untilSaid('Je n’y arrive pas seul : deux étapes enchaînées tombent en même temps.')
    expect(screen.queryByRole('button', { name: 'C’est parti\u202f!' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Ajouter quelqu’un' }))
    const sheet = await screen.findByRole('dialog', { name: 'Quelqu’un d’autre' })
    await user.type(within(sheet).getByRole('textbox', { name: 'Son prénom' }), 'Tom')
    await user.click(within(sheet).getByRole('button', { name: 'Ajouter' }))
    await untilSaid('1 h 50 à deux')
    expect(api.writes.filter((write) => write.method === 'PUT').at(-1)!.body).toMatchObject({ cooks: [{ person_id: SAM.id }, { name: 'Tom' }] })
  })

  it('« C’est parti ! » : un décompte 3, 2, 1, un seul lancement, puis la cuisine', async () => {
    const { api, routeur, user } = await shown()
    await user.click(start())
    expect(said()).toHaveTextContent('3')
    await user.click(start())
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(said()).toHaveTextContent('2')
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(said()).toHaveTextContent('1')
    expect(startsOf(api.writes)).toEqual([])
    await act(() => vi.advanceTimersByTimeAsync(1000))

    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/cuisine`))
    expect(await screen.findByRole('heading', { name: 'Pendant ce temps' })).toBeVisible()
    expect(startsOf(api.writes)).toEqual([
      { method: 'POST', path: 'starts', key: expect.stringMatching(/^".+"$/) as unknown as string, body: { plan_version: api.versions()[0] } },
    ])
  })

  it('« C’est parti ! » débloque le son des alarmes : un navigateur ne joue un son qu’après un geste', async () => {
    const { user } = await shown()
    vi.mocked(unlockAlarmSound).mockClear()
    await user.click(start())
    expect(unlockAlarmSound).toHaveBeenCalledOnce()
  })

  it('« C’est parti ! » sur deux téléphones ne lance qu’une fois', async () => {
    const phone = await shown()
    const other = mount(`/cuisiner/session/${ID}/plan`)
    await other.user.click(await within(other.container).findByRole('button', { name: 'C’est parti\u202f!' }))
    await phone.user.click(within(phone.container).getByRole('button', { name: 'C’est parti\u202f!' }))
    // Les trois chiffres du décompte, chacun à son rendu.
    for (let digit = 0; digit < 3; digit += 1) await act(() => vi.advanceTimersByTimeAsync(1000))

    for (const { routeur } of [phone, other]) {
      await waitFor(() => expect(routeur.state.location.pathname).toBe(`/cuisiner/session/${ID}/cuisine`))
    }
    const { api } = phone
    expect(startsOf(api.writes)).toHaveLength(2)
    expect(api.launches()).toBe(1)
  })

  it('une autre session déjà en cuisine : Popote le dit, avec le chemin vers elle', async () => {
    const { api, user } = await shown()
    api.refuse(() => problem(409, 'autre_session_en_cuisine', { id: sessionId(2) }), 'starts')
    await user.click(start())
    await untilSaid('Une autre session est déjà en cuisine.')
    expect(screen.getByRole('link', { name: 'Y aller' })).toHaveAttribute('href', `/cuisiner/session/${sessionId(2)}`)
  })

  it.each(['plan_perime', 'aucun_plan'])('%s : le plan se relit, et se redemande avant de lancer', async (code) => {
    const { api, user } = await shown()
    api.refuse(() => problem(409, code), 'starts')
    await user.click(start())
    await untilSaid('Le menu ou les cuisiniers viennent de changer : voici ce qui est posé.')
    expect(screen.queryByRole('button', { name: 'C’est parti\u202f!' })).not.toBeInTheDocument()
    expect(prepare()).toBeEnabled()
  })

  it('une recette disparue au lancement se dit, avec le menu', async () => {
    const { api, user } = await shown()
    api.refuse(() => problem(409, 'recette_introuvable', { recipe_ids: [CURRY] }), 'starts')
    await user.click(start())
    await untilSaid('Une recette du menu n’existe plus. Retire-la du menu.')
    expect(screen.getByRole('link', { name: 'Voir le menu' })).toHaveAttribute('href', `/cuisiner/session/${ID}/menu`)
  })

  it('le retour arrière du navigateur ferme l’étape d’une brique et laisse sur le plan préparé', async () => {
    const { user, routeur } = await shown()
    await expectBackCloses(routeur, async () => {
      await user.click(brick(/^4\. Lasagnes, enfourner/))
      return screen.findByRole('dialog', { name: '4. Lasagnes' })
    })
    expect(brick(/^4\. Lasagnes, enfourner/)).toBeInTheDocument()
  })

  it('passe axe, le plan préparé', async () => {
    const bottleneck = { appliance: 'four', places: 2, places_plus_one: 3, gain_minutes: 12 }
    const { container } = await shown({ timelineOf: () => ({ ...SHOWN, bottleneck }) })
    expect(await verifieAxe(container)).toEqual([])
  })
})
