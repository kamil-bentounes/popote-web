import { onlineManager } from '@tanstack/react-query'
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CookingSession } from '../api/ressources/cooking'
import { verifieAxe } from '../test/axe'
import { titreDeStatut } from '../textes/erreurs'
import { API, fakeCooking, mount, problem, SAM as ME, session, sessionId, type Write } from '../test/cooking'
import { LEA, SAM } from '../test/foyer'
import { crew, fakePlan } from '../test/plan'
import { POLL_MS } from './usePlanPreparation'

// Le plan d'une session (§ 10) sur le VRAI arbre de routes : seule l'API est simulée.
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

function open(script?: Parameters<typeof fakePlan>[1]) {
  fakeCooking(server, [ready()])
  const api = fakePlan(server, script)
  return { api, ...mount(`/cuisiner/session/${ID}/plan`) }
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
  it('s’ouvre sur les choix de la dernière session : les cuisiniers, les appareils et leurs places', async () => {
    open()
    expect(await screen.findByRole('button', { name: 'Sam', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Léa', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Four · 2 plats', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Plaques · 4 feux', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Autocuiseur', pressed: false })).toBeInTheDocument()
    expect(said()).toHaveTextContent('Qui cuisine ?')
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
    expect(screen.getByRole('button', { name: 'Zoé', pressed: true })).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Quelqu’un d’autre' })).not.toBeInTheDocument()
    expect(screen.getByText('Quatre cuisiniers au plus.')).toBeInTheDocument()
    expect(api.writes.filter((write) => write.method === 'PUT').at(-1)!.body).toMatchObject({
      cooks: [{ person_id: SAM.id }, { person_id: LEA.id }, { name: 'Tom' }, { name: 'Zoé' }],
    })
  })

  it('un prénom vide ne s’ajoute pas ; il tient en 40 caractères', async () => {
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Quelqu’un d’autre' }))
    const sheet = await screen.findByRole('dialog', { name: 'Quelqu’un d’autre' })
    const field = within(sheet).getByRole('textbox', { name: 'Son prénom' })
    expect(field).toHaveAttribute('maxlength', '40')
    await user.type(field, '   ')
    await user.click(within(sheet).getByRole('button', { name: 'Ajouter' }))
    expect(within(sheet).getByRole('alert')).toHaveTextContent('Écris son prénom.')
    expect(screen.getAllByRole('button', { pressed: true }).map((button) => button.textContent)).toEqual(['Sam', 'Léa', 'Four · 2 plats', 'Plaques · 4 feux'])
  })

  it('le « … » d’un appareil change ses places, de 1 à 8', async () => {
    const { api, user } = open()
    await user.click(await screen.findByRole('button', { name: 'Les places : four' }))
    const sheet = await screen.findByRole('dialog', { name: 'Four' })
    const more = within(sheet).getByRole('button', { name: 'Une de plus' })
    for (let count = 2; count < 8; count += 1) await user.click(more)
    expect(within(sheet).getByText('8 plats')).toBeInTheDocument()
    expect(more).toBeDisabled()
    const fewer = within(sheet).getByRole('button', { name: 'Une de moins' })
    for (let count = 8; count > 1; count -= 1) await user.click(fewer)
    expect(within(sheet).getByText('1 plat')).toBeInTheDocument()
    expect(fewer).toBeDisabled()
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

  it('un appareil éteint dont une recette a besoin : « Je rallume le four » le rallume et relance ; « Je les enlève » mène au menu', async () => {
    const { api, user } = open({ crew: crew({ source: 'session' }) })
    api.refuse(() => problem(409, 'appareil_manquant', { appliance: 'four', recipe_ids: [LASAGNES] }))
    await card('Sam')
    await user.click(screen.getByRole('button', { name: 'Four · 2 plats', pressed: true }))
    await user.click(prepare())

    await untilSaid('Sans four, pas de « Lasagnes ». Je rallume le four, ou je les enlève ?')
    expect(screen.getByRole('link', { name: 'Je les enlève' })).toHaveAttribute('href', `/cuisiner/session/${ID}/menu`)
    await user.click(screen.getByRole('button', { name: 'Je rallume le four' }))
    await untilSaid('1 h 50 à deux')
    const puts = api.writes.filter((write) => write.method === 'PUT')
    expect(puts.at(-1)!.body).toMatchObject({ appliances: [{ code: 'four', available: true }, {}, {}] })
  })

  it.each([
    [
      'un appareil trop petit',
      () => problem(422, 'appareil_trop_petit', { appliance: 'four', needed: 10, places: 8 }),
      'Le four n’a que 8 plats, il en faut 10. Réduis les parts, ou ajoute un appareil.',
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
      { name: 'Corriger « Curry »', href: `/recettes/${CURRY}` },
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
    expect(missing.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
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
    expect(await screen.findByRole('button', { name: 'Tom', pressed: true })).toBeInTheDocument()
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

  it('passe axe', async () => {
    const { container, user } = open()
    await card('Sam')
    expect(await verifieAxe(container)).toEqual([])
    await user.click(prepare())
    await untilSaid('1 h 50 à deux')
    expect(await verifieAxe(container)).toEqual([])
  })
})
