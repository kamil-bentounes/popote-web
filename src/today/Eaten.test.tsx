import { onlineManager } from '@tanstack/react-query'
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MealPatch, NewMealEntry, Today } from '../api/ressources/today'
import { verifieAxe } from '../test/axe'
import { API, bubbleText, mountHome, plain, potState, row, rowText } from '../test/home'
import { todayState } from '../test/today'

// « Mangé », de l'appui à la réponse (spec, § 5 et § 5.1 ; plan, H4) : sur le vrai arbre de routes, contre une fausse API qui
// tient l'état du serveur. Les trois cas d'échec (en attente, incertain, refusé) ne se confondent jamais.

configure({ asyncUtilTimeout: 3000 })

const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const PORTION = '00000000-0000-4000-8000-0000000000d1'
// Deux reprises (1 s puis 2 s) avant de conclure qu'une requête partie est restée sans réponse.
const AFTER_RETRIES = { timeout: 6000 }
const SLOW = 12_000

/** Sam au soir du 13 : rien de noté aujourd'hui, la série attend son repas, des lasagnes prévues. */
const before = (overrides: Partial<Today> = {}) =>
  todayState({ streak: { days: 6, counts_today: false }, ...overrides })

/** Ce que P1 dit après les lasagnes : la saisie notée, les jauges montées, une part de moins, la série d'un jour de plus. */
function eaten(state: Today, entryId: string, journey: Today['journey'] = { goals_set: true, energy: { value: 1790, goal: 2000 }, protein: { value: 99, goal: 120 } }): Today {
  const { fridge } = state.worlds
  return {
    ...state,
    streak: { days: state.streak.counts_today ? state.streak.days : state.streak.days + 1, counts_today: true },
    meal_row: { ...state.meal_row, state: 'eaten', last_entry: { id: entryId, version: 1, kind: 'meal', estimated: false } },
    journey,
    worlds: { ...state.worlds, fridge: { ...fridge, portions: fridge.portions - 1, single_dish: fridge.single_dish && { ...fridge.single_dish, portions: fridge.single_dish.portions - 1 } } },
  }
}

const patchOf = (state: Today): MealPatch => ({
  meal_row: state.meal_row,
  journey: state.journey,
  streak: state.streak,
  chore: state.chore,
  worlds: { week: state.worlds.week, fridge: state.worlds.fridge },
  server_now: '2026-11-13T19:30:00Z',
})

const problem = (status: number, code: string, today?: MealPatch) =>
  HttpResponse.json(
    { type: `https://notre-popote.fr/problemes/${code}`, title: 'Refusé', status, detail: '…', instance: 'req-1', code, ...(today && { today }) },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )

type Answer = 'note' | 'lose' | 'note-and-lose' | ((entry: NewMealEntry) => Response | Promise<Response>)

/**
 * La fausse API : P1 lit l'état du serveur ; la note le change une seule fois par saisie (l'`id` est créé par le client) et rend le
 * morceau de P1 qui a bougé. `lose` : la requête n'a jamais de réponse ; `note-and-lose` : le serveur note, la réponse se perd.
 */
function kitchen(start: Today, { journeyAfter }: { journeyAfter?: Today['journey'] } = {}) {
  const api = {
    state: start,
    reads: 0,
    readsFail: false,
    holdReads: undefined as Promise<void> | undefined,
    gate: undefined as Promise<void> | undefined,
    answer: 'note' as Answer,
    posts: [] as { key: string | null; body: NewMealEntry }[],
    noted: new Set<string>(),
  }
  const note = (entry: NewMealEntry) => {
    const already = api.noted.has(entry.id)
    if (!already) {
      api.noted.add(entry.id)
      api.state = eaten(api.state, entry.id, journeyAfter)
    }
    return already
  }
  server.use(
    http.get(`${API}/me/today`, async () => {
      api.reads += 1
      await api.holdReads
      return api.readsFail ? HttpResponse.error() : HttpResponse.json(api.state)
    }),
    http.post(`${API}/me/meal-entries`, async ({ request }) => {
      const body = (await request.json()) as NewMealEntry
      api.posts.push({ key: request.headers.get('Idempotency-Key'), body })
      await api.gate
      const { answer } = api
      if (typeof answer === 'function') return answer(body)
      if (answer === 'lose') return HttpResponse.error()
      const already = note(body)
      if (answer === 'note-and-lose') return HttpResponse.error()
      return HttpResponse.json(
        {
          entry: already ? null : { id: body.id, version: 1, kind: 'meal', day: body.day, meal: body.meal },
          lines: [{ index: 0, result: already ? 'already_noted' : 'noted', kcal: 550, protein_g: 31 }],
          patch: { ...patchOf(api.state), outcome: already ? 'already_done' : 'done' },
        },
        { status: already ? 200 : 201 },
      )
    }),
  )
  return api
}

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM))))
afterEach(() => {
  server.resetHandlers()
  onlineManager.setOnline(true)
  localStorage.clear()
  sessionStorage.clear()
})
afterAll(() => server.close())

async function opens(state: Today, options: { reduced?: boolean; journeyAfter?: Today['journey'] } = {}) {
  const api = kitchen(state, options)
  const rendu = mountHome({ reduced: options.reduced })
  await waitFor(() => expect(rendu.queryAllByRole('button', { name: 'Mangé' })).toHaveLength(1))
  return { api, user: userEvent.setup(), ...rendu }
}

const eat = () => screen.getByRole('button', { name: 'Mangé' })
const rowButton = (name: string) => within(row()).getByRole('button', { name })
const gaugeNames = () => screen.getAllByRole('progressbar').map((gauge) => plain(gauge.getAttribute('aria-label')))
const fridgeTile = () => plain(screen.getByRole('link', { name: /^Frigo : / }).textContent)
const streak = () => plain(document.querySelector('header p')?.textContent ?? null)
const stamp = () => within(row()).queryByText('Mangé !')
const noted = async () => waitFor(() => expect(rowText()).toContain('Mangé.'))

describe('« Mangé »', () => {
  it('note le plat prévu une seule fois, même tapé deux fois, et garde le focus sur le bouton qui devient « + Dessert »', async () => {
    const { api, user } = await opens(before())
    let release: () => void = () => undefined
    api.gate = new Promise<void>((resolve) => (release = resolve))
    const button = eat()
    await user.dblClick(button)
    await waitFor(() => expect(api.posts).toHaveLength(1))
    expect(button).toHaveTextContent('…')
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(document.activeElement).toBe(button)
    // Le tampon, les jauges et la tuile ne bougent qu'à la réponse.
    expect(stamp()).toBeNull()
    expect(gaugeNames()).toEqual(['Énergie : 1 240 sur 2 000 kcal', 'Protéines : 68 sur 120 g'])

    release()
    await noted()
    expect(api.posts).toHaveLength(1)
    const [sent] = api.posts
    expect(sent!.body).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), day: '2026-11-13', meal: 'dinner', items: [{ type: 'planned_dish', portion_id: PORTION }] })
    expect(sent!.key).toMatch(/^".{1,255}"$/)
    expect(rowButton('+ Dessert')).toBe(button)
    expect(document.activeElement).toBe(button)
  })

  it('pose le tampon, fête, monte les jauges, retire une part au Frigo et allonge la série (captures 10 et 11)', async () => {
    const { api, user } = await opens(before())
    expect(streak()).toBe('Série : 6 jours')
    expect(fridgeTile()).toBe('Frigo : 18 parts, 2 à sortir')
    let flew = false
    const watch = new MutationObserver(() => (flew ||= document.querySelector('[data-confettis]') !== null))
    watch.observe(document.body, { childList: true, subtree: true })
    const journey = document.querySelector<HTMLElement>('[data-journey]')!
    let rolled = false
    const numbers = new MutationObserver(() => (rolled ||= !/^Énergie(1 240|1 790) \/ 2 000Protéines(68|99) \/ 120 g$/.test(plain(journey.textContent))))
    numbers.observe(journey, { characterData: true, childList: true, subtree: true })
    await user.click(eat())
    await noted()
    expect(rowText()).toBe('LMangé !Mangé.Lasagnes aux légumes+ Dessert')
    await waitFor(() => expect(stamp()).toHaveAttribute('data-tampon', 'arrive'))
    await waitFor(() => expect(flew).toBe(true))
    watch.disconnect()
    expect(potState()).toBe('joie')
    expect(bubbleText()).toBe('Bien joué ! Encore 21 g de protéines et l’objectif tombe.')
    expect(gaugeNames()).toEqual(['Énergie : 1 790 sur 2 000 kcal', 'Protéines : 99 sur 120 g'])
    // Les chiffres défilent, par des valeurs entre les deux, jusqu'à la valeur exacte de la réponse.
    await waitFor(() => expect(plain(journey.textContent)).toBe('Énergie1 790 / 2 000Protéines99 / 120 g'))
    numbers.disconnect()
    expect(rolled).toBe(true)
    expect(fridgeTile()).toBe('Frigo : 17 parts, 2 à sortir')
    expect(streak()).toBe('Série : 7 jours')
    expect(api.posts).toHaveLength(1)
  })

  it('en mouvement réduit : ni confettis ni défilement, les chiffres sautent à leur valeur', async () => {
    const { user } = await opens(before(), { reduced: true })
    let flew = false
    const watch = new MutationObserver(() => (flew ||= document.querySelector('[data-confettis]') !== null))
    watch.observe(document.body, { childList: true, subtree: true })
    const journey = document.querySelector<HTMLElement>('[data-journey]')!
    let rolled = false
    const numbers = new MutationObserver(() => (rolled ||= !/^Énergie(1 240|1 790) \/ 2 000Protéines(68|99) \/ 120 g$/.test(plain(journey.textContent))))
    numbers.observe(journey, { characterData: true, childList: true, subtree: true })
    await user.click(eat())
    await noted()
    expect(plain(journey.textContent)).toBe('Énergie1 790 / 2 000Protéines99 / 120 g')
    await waitFor(() => expect(stamp()).toHaveAttribute('data-tampon', 'arrive'))
    watch.disconnect()
    numbers.disconnect()
    expect(flew).toBe(false)
    expect(rolled).toBe(false)
  })

  it.each([
    ['il manque des protéines', { energy: { value: 1790, goal: 2000 }, protein: { value: 99, goal: 120 } }, 'Bien joué ! Encore 21 g de protéines et l’objectif tombe.'],
    ['il manque des protéines et l’énergie est dépassée', { energy: { value: 2190, goal: 2000 }, protein: { value: 99, goal: 120 } }, 'Bien joué ! Encore 21 g de protéines et l’objectif tombe.'],
    ['protéines atteintes, énergie pas dépassée', { energy: { value: 2000, goal: 2000 }, protein: { value: 120, goal: 120 } }, 'Bien joué ! Objectif protéines atteint.'],
    ['énergie dépassée', { energy: { value: 2190, goal: 2000 }, protein: { value: 131, goal: 120 } }, 'C’est noté. 190 kcal de trop, rien de grave.'],
  ])('la bulle selon la journée après le repas : %s', async (_name, gauges, phrase) => {
    const { user } = await opens(before(), { journeyAfter: { goals_set: true, ...gauges } })
    await user.click(eat())
    await noted()
    expect(bubbleText()).toBe(phrase)
  })

  it.each([
    ['les parts du seul plat au Frigo', { portions: 5, dishes: 1, single_dish: { short_name: 'lasagnes', portions: 5 } }, 'Bon appétit ! Il reste 4 parts de lasagnes.'],
    ['un Frigo de plusieurs plats', { portions: 18, dishes: 2, single_dish: null }, 'Bon appétit !'],
  ])('sans objectifs, la bulle dit %s', async (_name, fridge, phrase) => {
    const noGoals = { goals_set: false, energy: { value: 0, goal: null }, protein: { value: 0, goal: null } }
    const start = before({ journey: noGoals, worlds: { ...todayState().worlds, fridge: { state: 'ok', to_take_out: 0, to_discard: 0, ...fridge } } })
    const { user } = await opens(start, { journeyAfter: { ...noGoals, energy: { value: 550, goal: null }, protein: { value: 31, goal: null } } })
    await user.click(eat())
    await noted()
    expect(bubbleText()).toBe(phrase)
  })

  it('l’état tient après rechargement : P1 dit « Mangé. », le tampon est posé sans mouvement', async () => {
    const { user } = await opens(before())
    await user.click(eat())
    await noted()
    cleanup()
    mountHome()
    await waitFor(() => expect(rowText()).toBe('LMangé !Mangé.Lasagnes aux légumes+ Dessert'))
    expect(stamp()).not.toHaveAttribute('data-tampon')
    expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.')
  })

  it('« + Dessert » ouvre la feuille « Bientôt » tant que le dessert ne se note pas', async () => {
    const { user } = await opens(before())
    await user.click(eat())
    await noted()
    await user.click(rowButton('+ Dessert'))
    const sheet = await screen.findByRole('dialog', { name: 'Bientôt' })
    await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('porte la cible affichée : à 15 h 00 min 10 s, le midi affiché envoie le midi', async () => {
    const lunch = before({ meal: 'lunch', greeting: 'daytime' })
    const { api, user } = await opens(lunch)
    expect(rowText()).toContain('Ce midi')
    await user.click(eat())
    await noted()
    expect(api.posts.map((post) => [post.body.day, post.body.meal])).toEqual([['2026-11-13', 'lunch']])
  })
})

describe('« Mangé » hors ligne', () => {
  it('attend le réseau sans rien montrer de noté, puis repart seul, une seule fois, avec la même clé (capture 38)', async () => {
    const { api, user, container } = await opens(before())
    onlineManager.setOnline(false)
    await user.click(eat())
    await waitFor(() => expect(rowText()).toBe('LEn attente. AnnulerLasagnes aux légumes+ Dessert'))
    expect(bubbleText()).toBe('Part dès que le réseau revient. Je le garde d’ici là.')
    expect(stamp()).toBeNull()
    expect(gaugeNames()).toEqual(['Énergie : 1 240 sur 2 000 kcal', 'Protéines : 68 sur 120 g'])
    expect(api.posts).toHaveLength(0)
    expect(within(row()).getByRole('button', { name: 'Annuler le repas' })).toBeTruthy()
    // La clé et la saisie restent en mémoire de l'écran.
    expect(localStorage.length + sessionStorage.length).toBe(0)
    expect(await verifieAxe(container)).toEqual([])

    act(() => onlineManager.setOnline(true))
    await noted()
    expect(api.posts).toHaveLength(1)
    expect(fridgeTile()).toBe('Frigo : 17 parts, 2 à sortir')
  })

  it('« Annuler » retire l’écriture suspendue : au retour du réseau, aucun envoi, et la ligne retrouve « Ce soir » et « Mangé »', async () => {
    const { api, user } = await opens(before())
    onlineManager.setOnline(false)
    await user.click(eat())
    await user.click(await within(row()).findByRole('button', { name: 'Annuler le repas' }))
    expect(rowText()).toBe('LCe soirLasagnes aux légumesMangé')
    expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    const reads = api.reads
    act(() => onlineManager.setOnline(true))
    // Le retour du réseau relit P1 : quand elle est relue, une écriture restée en file serait déjà repartie.
    await waitFor(() => expect(api.reads).toBeGreaterThan(reads))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(api.posts).toHaveLength(0)
    expect(rowText()).toBe('LCe soirLasagnes aux légumesMangé')
  })
})

describe('« Mangé » sans réponse : l’état incertain', () => {
  it('après les reprises, « Je vérifie… » relit P1 ; sans la saisie, « Pas sûr que ce soit noté. » et « Réessayer » rejoue la même clé', async () => {
    const { api, user } = await opens(before())
    api.answer = 'lose'
    let release: () => void = () => undefined
    api.holdReads = new Promise<void>((resolve) => (release = resolve))
    await user.click(eat())
    await waitFor(() => expect(rowText()).toBe('LJe vérifie…Lasagnes aux légumes…'), AFTER_RETRIES)
    expect(api.posts).toHaveLength(3)
    expect(rowButton('…')).toHaveAttribute('aria-disabled', 'true')
    expect(potState()).toBe('inquiet')
    release()
    api.holdReads = undefined
    await waitFor(() => expect(rowText()).toBe('LPas sûr que ce soit noté.Lasagnes aux légumesRéessayer'))
    expect(bubbleText()).toBe('Pas sûr que ce soit noté.')
    expect(potState()).toBe('inquiet')

    api.answer = 'note'
    await user.click(rowButton('Réessayer'))
    await noted()
    expect(api.posts).toHaveLength(4)
    expect(new Set(api.posts.map((post) => post.key)).size).toBe(1)
    expect(new Set(api.posts.map((post) => post.body.id)).size).toBe(1)
  }, SLOW)

  it('la réponse perdue alors que le serveur a noté : P1 muet, « Vérifier » ; puis P1 relu montre « Mangé. », sans aucun envoi de plus (capture 39)', async () => {
    const { api, user, container } = await opens(before())
    api.answer = 'note-and-lose'
    api.readsFail = true
    await user.click(eat())
    await waitFor(() => expect(rowText()).toBe('LPas sûr que ce soit noté.Lasagnes aux légumesVérifier'), AFTER_RETRIES)
    expect(bubbleText()).toBe('Pas sûr que ce soit noté. Je n’arrive pas à joindre la cuisine.')
    expect(potState()).toBe('inquiet')
    expect(screen.queryByText(/Pas noté/)).toBeNull()
    expect(await verifieAxe(container)).toEqual([])
    const posts = api.posts.length

    api.readsFail = false
    await user.click(rowButton('Vérifier'))
    await noted()
    expect(api.posts).toHaveLength(posts)
    expect(api.noted.size).toBe(1)
    expect(bubbleText()).toBe('Bien joué ! Encore 21 g de protéines et l’objectif tombe.')
  }, SLOW)

  it('« Vérifier » n’envoie rien non plus quand le serveur n’a pas noté : la ligne garde « Pas sûr que ce soit noté. » et propose « Réessayer »', async () => {
    const { api, user } = await opens(before())
    api.answer = 'lose'
    api.readsFail = true
    await user.click(eat())
    await waitFor(() => expect(rowButton('Vérifier')).toBeTruthy(), AFTER_RETRIES)
    const posts = api.posts.length
    api.readsFail = false
    await user.click(rowButton('Vérifier'))
    await waitFor(() => expect(rowText()).toBe('LPas sûr que ce soit noté.Lasagnes aux légumesRéessayer'))
    expect(api.posts).toHaveLength(posts)
  }, SLOW)
})

describe('« Mangé » refusé ou périmé', () => {
  it('une erreur du serveur : « Pas noté. », la marmite inquiète ; « Réessayer » rejoue la même clé et note', async () => {
    const { api, user, container } = await opens(before())
    api.answer = () => problem(500, 'erreur_interne')
    await user.click(eat())
    await waitFor(() => expect(rowText()).toBe('LPas noté.Lasagnes aux légumesRéessayer'))
    expect(bubbleText()).toBe('Oups, pas noté. Réessaie.')
    expect(potState()).toBe('inquiet')
    expect(api.posts).toHaveLength(1)
    expect(await verifieAxe(container)).toEqual([])

    api.answer = 'note'
    await user.click(rowButton('Réessayer'))
    await noted()
    expect(api.posts.map((post) => post.key)).toEqual([api.posts[0]!.key, api.posts[0]!.key])
    expect(api.posts[1]!.body).toEqual(api.posts[0]!.body)
  })

  it('un échec ne se montre plus quand P1 a changé de repas', async () => {
    const { api, user, queryClient } = await opens(before({ meal: 'lunch', greeting: 'daytime' }))
    api.answer = () => problem(500, 'erreur_interne')
    await user.click(eat())
    await waitFor(() => expect(rowText()).toContain('Pas noté.'))
    // La relecture de la minute : le midi est passé.
    api.state = before()
    await act(() => queryClient.refetchQueries({ queryKey: ['today'] }))
    await waitFor(() => expect(rowText()).toBe('LCe soirLasagnes aux légumesMangé'))
  })

  it('un état affiché périmé : le serveur rend P1 à jour, l’écran se met à jour sans rien noter', async () => {
    const { api, user } = await opens(before({ meal: 'lunch', greeting: 'daytime' }))
    const dinner = before({ meal_row: { state: 'planned', dish: { name: 'Curry de pois chiches', short_name: 'curry', image_id: null, portion_id: '00000000-0000-4000-8000-0000000000d2' }, last_entry: null, other_ate_planned: null } })
    api.answer = () => {
      api.state = dinner
      return problem(409, 'repas_change', patchOf(dinner))
    }
    await user.click(eat())
    await waitFor(() => expect(bubbleText()).toBe('Le repas a changé. Regarde, et réessaie.'))
    await waitFor(() => expect(rowText()).toBe('CCe soirCurry de pois chichesMangé'))
    expect(stamp()).toBeNull()
    expect(api.noted.size).toBe(0)
  })

  it('deux membres sur la dernière part : « Léa vient de prendre la dernière part. », « Fermer » rend la salutation', async () => {
    const { api, user } = await opens(before())
    const taken = before({ meal_row: { ...before().meal_row, other_ate_planned: { first_name: 'Léa' } }, worlds: { ...before().worlds, fridge: { ...before().worlds.fridge, portions: 17 } } })
    api.answer = () => {
      api.state = taken
      return problem(409, 'part_plus_disponible', patchOf(taken))
    }
    await user.click(eat())
    await waitFor(() => expect(bubbleText()).toBe('Léa vient de prendre la dernière part.'))
    expect(potState()).toBe('inquiet')
    expect(stamp()).toBeNull()
    expect(fridgeTile()).toBe('Frigo : 17 parts, 2 à sortir')
    await user.click(screen.getByRole('button', { name: 'Fermer' }))
    expect(bubbleText()).toBe('Bonsoir Sam ! Lasagnes ce soir. Léa a déjà mangé sa part.')
    expect(potState()).toBe('repos')
  })
})
