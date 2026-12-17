import { focusManager } from '@tanstack/react-query'
import { act, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MealRow, Today } from '../api/ressources/today'
import { verifieAxe } from '../test/axe'
import { API, bubbleText, mountHome, plain, row, rowText } from '../test/home'
import { todayState } from '../test/today'

const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const LASAGNES = { name: 'Lasagnes aux légumes', short_name: 'lasagnes', image_id: null, portion_id: '00000000-0000-4000-8000-0000000000d1' }
const ENTRY = { id: '00000000-0000-4000-8000-0000000000e1', version: 1, kind: 'meal' as const, estimated: false, portions: 0 }

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM))))
afterEach(() => {
  server.resetHandlers()
  vi.useRealTimers()
})
afterAll(() => server.close())

const answers = (state: Today) => server.use(http.get(`${API}/me/today`, () => HttpResponse.json(state)))
const mealRow = (row: Partial<MealRow>): Partial<Today> => ({ meal_row: { ...todayState().meal_row, ...row } })

const journey = () => document.querySelector<HTMLElement>('[data-journey]')!
const worlds = () => document.querySelector<HTMLElement>('[data-worlds]')!
const tile = (name: string) => screen.getByRole('link', { name: new RegExp(`^${name} : `) })
const tileName = (name: string) => plain(tile(name).textContent)

async function shows(state: Today, address = '/') {
  answers(state)
  const rendu = mountHome({ address })
  await waitFor(() => expect(bubbleText()).not.toBe(''))
  return rendu
}

describe('l’accueil', () => {
  it('pose l’en-tête, la marmite et des formes vides avant la réponse, sans un mot de P1, puis les remplit', async () => {
    let answer: () => void = () => undefined
    const answered = new Promise<void>((resolve) => (answer = resolve))
    server.use(
      http.get(`${API}/me/today`, async () => {
        await answered
        return HttpResponse.json(todayState())
      }),
    )
    const { container } = mountHome()
    expect(await screen.findByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Réglages' })).toBeTruthy()
    expect(container.querySelector('.marmite')).not.toBeNull()
    expect(bubbleText()).toBe('')
    expect(row().querySelectorAll('.squelette').length).toBeGreaterThan(0)
    expect(rowText()).toBe('')
    for (const region of [journey(), worlds()]) {
      expect(region.querySelectorAll('.squelette').length).toBeGreaterThan(0)
      expect(plain(region.textContent)).toBe('')
    }
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(container.textContent).not.toMatch(/lasagnes|jours|Semaine|Frigo|Budget|Cuisiner/i)
    answer()
    await waitFor(() => expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.'))
    for (const region of [row(), journey(), worlds()]) expect(region.querySelectorAll('.squelette')).toHaveLength(0)
  })

  it('montre le soir de Sam (capture 08) : la série, la salutation, le plat prévu', async () => {
    const { container } = await shows(todayState())
    expect(document.title).toBe('Aujourd’hui · Popote')
    expect(plain(screen.getByText('7 jours').closest('p')!.textContent)).toBe('Série : 7 jours')
    expect(screen.getByRole('link', { name: 'Réglages' }).getAttribute('href')).toBe('/reglages')
    expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    expect(rowText()).toBe('LCe soir Autre chose ?Lasagnes aux légumesMangé')
    expect(screen.getAllByRole('progressbar').map((gauge) => plain(gauge.getAttribute('aria-label')))).toEqual(['Énergie : 1 240 sur 2 000 kcal', 'Protéines : 68 sur 120 g'])
    expect(['Semaine', 'Frigo', 'Budget', 'Cuisiner'].map(tileName)).toEqual([
      'Semaine : Demain : chili, puis curry',
      'Frigo : 18 parts, 2 à sortir',
      'Budget : 1 150 € pour finir novembre',
      'Cuisiner : Nouvelle session',
    ])
    expect(await verifieAxe(container)).toEqual([])
  })

  it('lit tout l’écran en une requête : ni le budget ni rien d’autre', async () => {
    const paths: string[] = []
    const record = ({ request }: { request: Request }) => void paths.push(new URL(request.url).pathname)
    server.events.on('request:start', record)
    await shows(todayState())
    server.events.removeListener('request:start', record)
    // La coque lit la session et, pour le micro de sa barre, la limite de Popote : ce ne sont pas des lectures de l'écran.
    const shell = ['/api/v1/me', '/api/v1/assistant/limite']
    expect(paths.filter((path) => !shell.includes(path))).toEqual(['/api/v1/me/today'])
  })

  it('l’avatar porte le prénom que dit P1, pas le nom du compte', async () => {
    await shows(todayState({ person: { first_name: 'léa', color_slot: 1 } }))
    const avatar = screen.getByRole('img', { name: 'léa' })
    expect(avatar.textContent).toBe('L')
    expect(screen.getByRole('link', { name: 'Réglages' }).contains(avatar)).toBe(true)
  })

  describe('la salutation (§ 4.2) vient du moment que dit P1', () => {
    it.each<[string, Partial<Today>, string]>([
      ['un plat est prévu, le midi', { greeting: 'daytime', meal: 'lunch', meal_row: { ...todayState().meal_row, dish: { ...LASAGNES, short_name: 'chili' } } }, 'Bonjour Sam ! Ce midi, c’est chili.'],
      ['un plat est prévu, le soir de jour (avant 18 h)', { greeting: 'daytime', meal: 'dinner' }, 'Bonjour Sam ! Ce soir, c’est lasagnes.'],
      ['rien n’est prévu', mealRow({ state: 'nothing_planned', dish: null }), 'Bonsoir Sam ! Rien au menu ce soir.'],
      ['rien n’est prévu, le midi', { greeting: 'daytime', meal: 'lunch', ...mealRow({ state: 'nothing_planned', dish: null }) }, 'Bonjour Sam ! Rien au menu ce midi.'],
      // Cas 59 : « Resto » et « pas là » sont prévus, jamais « rien au menu ».
      ['autre chose est prévu', mealRow({ state: 'other_planned', dish: null, label: 'Resto' }), 'Bonsoir Sam ! Ce soir, c’est resto.'],
      ['le nom du plat perd sa majuscule au milieu de la phrase', { meal_row: { ...todayState().meal_row, dish: { ...LASAGNES, short_name: 'Lasagnes' } } }, 'Bonsoir Sam ! Ce soir, c’est lasagnes.'],
      ['pas là', mealRow({ state: 'away', dish: null }), 'Bonsoir Sam ! Tu ne manges pas là ce soir.'],
      [
        'l’autre a déjà mangé le plat prévu',
        { person: { first_name: 'Léa', color_slot: 2 }, ...mealRow({ other_ate_planned: { first_name: 'Sam' } }) },
        'Bonsoir Léa ! Lasagnes ce soir. Sam a déjà mangé sa part.',
      ],
      // Proposé : un repas déjà noté ne s'annonce plus ; la ligne dit déjà « Mangé. », « Noté. » ou « Ajouté. ».
      ['le plat prévu est mangé', mealRow({ state: 'eaten' }), 'Bonsoir Sam !'],
      ['autre chose est noté à la place', mealRow({ state: 'other_noted', dish: { ...LASAGNES, short_name: 'crumble aux pommes' } }), 'Bonsoir Sam !'],
      [
        'noté, quand l’autre a mangé le même plat',
        { person: { first_name: 'Léa', color_slot: 2 }, ...mealRow({ state: 'eaten', other_ate_planned: { first_name: 'Sam' } }) },
        'Bonsoir Léa !',
      ],
    ])('%s', async (_case, overrides, greeting) => {
      await shows(todayState(overrides))
      expect(bubbleText()).toBe(greeting)
    })
  })

  describe('la ligne du repas (§ 4.3), dans ses états de lecture', () => {
    it.each<[string, Partial<MealRow>, string]>([
      ['un plat est prévu', {}, 'LCe soir Autre chose ?Lasagnes aux légumesMangé'],
      ['mangé', { state: 'eaten', last_entry: ENTRY }, 'LMangé !Mangé. AnnulerLasagnes aux légumes+ Dessert'],
      ['autre chose, estimé', { state: 'other_noted', dish: { ...LASAGNES, name: 'Kebab-frites', short_name: 'kebab', portion_id: null }, last_entry: { ...ENTRY, estimated: true } }, '≈Estimé. AnnulerKebab-frites+ Dessert'],
      ['autre chose, aux valeurs connues', { state: 'other_noted', dish: { ...LASAGNES, name: 'Kebab-frites', short_name: 'kebab', portion_id: null }, last_entry: ENTRY }, '≈Noté. AnnulerKebab-frites+ Dessert'],
      ['un dessert ajouté après le repas', { state: 'eaten', last_entry: { ...ENTRY, kind: 'addition' } }, 'LMangé !Ajouté. AnnulerLasagnes aux légumes+ Dessert'],
      ['rien de prévu', { state: 'nothing_planned', dish: null }, '?Ce soirRien de prévuNoter'],
      ['autre chose de prévu, aux valeurs estimées (§ 4.4)', { state: 'other_planned', dish: null, label: 'Resto' }, '≈Ce soirResto'],
      ['pas là', { state: 'away', dish: null }, '?Ce soirJe ne mange pas là'],
    ])('%s', async (_case, overrides, text) => {
      await shows(todayState(mealRow(overrides)))
      expect(rowText()).toBe(text)
    })

    it('un plat sans photo montre un carré de couleur à son initiale, caché des lecteurs d’écran', async () => {
      await shows(todayState(mealRow({ dish: { ...LASAGNES, name: 'épinards à la crème' } })))
      const square = row().querySelector('[data-dish-initial]')!
      expect(square.textContent).toBe('É')
      expect(square.closest('[aria-hidden="true"]')).not.toBeNull()
    })

    it('un nom très long tient sur deux lignes, coupé, et reste lisible en entier', async () => {
      const name = 'Lasagnes aux légumes du marché, sauce béchamel maison et gratin de trois fromages au four'
      await shows(todayState(mealRow({ dish: { ...LASAGNES, name } })))
      const title = screen.getByText(name)
      expect(title.className).toContain('line-clamp-2')
    })

    it('un nom de plat qui contient du HTML s’affiche tel quel, sans être interprété', async () => {
      const name = '<img src=x onerror=alert(1)>Lasagnes'
      const { container } = await shows(todayState(mealRow({ dish: { ...LASAGNES, name, short_name: '<b>lasagnes</b>' } })))
      expect(screen.getByText(name)).toBeTruthy()
      expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est <b>lasagnes</b>.')
      expect(container.querySelector('img, b')).toBeNull()
    })
  })

  describe('l’en-tête (§ 4.1)', () => {
    it('une série d’un jour se dit au singulier', async () => {
      await shows(todayState({ streak: { days: 1, counts_today: true } }))
      expect(screen.getByText('1 jour')).toBeTruthy()
    })

    it('une série à zéro laisse la place à la date de P1', async () => {
      await shows(todayState({ streak: { days: 0, counts_today: false } }))
      expect(screen.getByText('Vendredi 13 nov.')).toBeTruthy()
      expect(screen.queryByText(/jours?$/)).toBeNull()
    })

    // Le soleil n'a que deux teintes ; l'avatar prend la couleur choisie dans « Notre foyer » (jaune, menthe, ciel, rose, orange, lilas).
    it.each([
      [1, false, 'avatar'],
      [2, true, 'avatar avatar--menthe'],
      [3, false, 'avatar avatar--ciel'],
      [6, true, 'avatar avatar--lilas'],
    ])('la couleur %i donne la teinte du soleil (rose : %s) et la couleur de l’avatar (%s)', async (slot, second, avatar) => {
      const { container } = await shows(todayState({ person: { first_name: 'Sam', color_slot: slot } }))
      expect(container.querySelector('.soleil')!.classList.contains('soleil--rose')).toBe(second)
      expect(screen.getByRole('img', { name: 'Sam' }).className.split(' ').filter((name) => name.startsWith('avatar')).join(' ')).toBe(avatar)
    })
  })

  describe('la journée (§ 4.4, § 4.7)', () => {
    it('deux jauges : la valeur du jour sur l’objectif, à l’œil et en mots', async () => {
      await shows(todayState())
      const [energy, protein] = screen.getAllByRole('progressbar') as [HTMLElement, HTMLElement]
      expect(energy.getAttribute('aria-valuenow')).toBe('62')
      expect(protein.getAttribute('aria-valuenow')).toBe('56.67')
      expect(plain(journey().textContent)).toBe('Énergie1 240 / 2 000Protéines68 / 120 g')
    })

    it('au-delà de l’objectif, la jauge reste pleine, l’énergie se hachure en rouge et le chiffre dit la vraie valeur', async () => {
      await shows(todayState({ journey: { goals_set: true, energy: { value: 2190, goal: 2000 }, protein: { value: 130, goal: 120 } } }))
      const energy = screen.getByRole('progressbar', { name: /^Énergie/ })
      const protein = screen.getByRole('progressbar', { name: /^Protéines/ })
      expect(plain(energy.getAttribute('aria-label'))).toBe('Énergie : 2 190 sur 2 000 kcal')
      expect([energy.getAttribute('aria-valuenow'), protein.getAttribute('aria-valuenow')]).toEqual(['100', '100'])
      expect(energy.classList.contains('jauge--trop')).toBe(true)
      expect(protein.classList.contains('jauge--trop')).toBe(false)
      expect(plain(journey().textContent)).toContain('2 190 / 2 000')
    })

    it('sans objectifs, une bande remplace les jauges, « Régler » mène aux objectifs, et le reste de l’accueil est là', async () => {
      const { container } = await shows(
        todayState({ person: { first_name: 'Léa', color_slot: 2 }, journey: { goals_set: false, energy: { value: 640, goal: null }, protein: { value: 21, goal: null } } }),
      )
      expect(screen.queryByRole('progressbar')).toBeNull()
      expect(plain(journey().textContent)).toBe('Tes objectifs ? Je doserai tes parts pour toi.Régler')
      expect(screen.getByRole('link', { name: 'Régler' }).getAttribute('href')).toBe('/reglages/objectifs')
      expect(rowText()).toBe('LCe soir Autre chose ?Lasagnes aux légumesMangé')
      expect(tileName('Frigo')).toBe('Frigo : 18 parts, 2 à sortir')
      expect(await verifieAxe(container)).toEqual([])
    })
  })

  describe('les quatre tuiles (§ 4.5)', () => {
    it.each([
      ['Semaine', '/semaine'],
      ['Frigo', '/frigo'],
      ['Budget', '/budget'],
      ['Cuisiner', '/cuisiner'],
    ])('la tuile %s mène à %s', async (name, path) => {
      await shows(todayState())
      expect(tile(name).getAttribute('href')).toBe(path)
    })

    // La phrase est celle de la tuile du budget (spec « Budget », § 13), qui ordonne tous ses états ; « Aujourd'hui » (§ 4.5) n'en
    // cite que deux, et l'écrit « restent en novembre » : une seule tournure tient pour la tuile, celle du budget.
    it.each<[string, Today['worlds']['budget'], string]>([
      ['le mois est commencé', { state: 'remaining', remaining_cents: 115_000, month: '2026-11' }, 'Budget : 1 150 € pour finir novembre'],
      ['pas commencé', { state: 'not_set' }, 'Budget : À régler'],
      ['une lecture qui date, sans montant', { state: 'bank_stale' }, 'Budget : Banque pas à jour'],
    ])('la tuile Budget écrit la phrase du budget à partir de P1 : %s', async (_case, budget, name) => {
      await shows(todayState({ worlds: { ...todayState().worlds, budget } }))
      expect(tileName('Budget')).toBe(name)
    })

    it('plus rien de prévu (§ 4.8) : Semaine « Rien de prévu », seule Cuisiner est mise en avant', async () => {
      const { container } = await shows(
        todayState({
          ...mealRow({ state: 'nothing_planned', dish: null }),
          worlds: { ...todayState().worlds, week: { state: 'nothing_planned' }, kitchen: { state: 'new_session', highlight: true, suggested_day: '2026-11-15' } },
        }),
      )
      expect(tileName('Semaine')).toBe('Semaine : Rien de prévu')
      expect(tileName('Cuisiner')).toBe('Cuisiner : On cuisine dimanche ?')
      expect(['Semaine', 'Frigo', 'Budget', 'Cuisiner'].filter((name) => tile(name).hasAttribute('data-highlight'))).toEqual(['Cuisiner'])
      expect(await verifieAxe(container)).toEqual([])
    })

    it('plus rien de prévu mais une session en cuisine : la tuile dit où elle en est, sans mise en avant (monde Cuisiner, § 14)', async () => {
      await shows(
        todayState({
          ...mealRow({ state: 'nothing_planned', dish: null }),
          worlds: { ...todayState().worlds, week: { state: 'nothing_planned' }, kitchen: { state: 'cooking', done: 7, total: 31 } },
        }),
      )
      expect(tileName('Cuisiner')).toBe('Cuisiner : En cuisine : 7 / 31')
      expect(tile('Cuisiner').hasAttribute('data-highlight')).toBe(false)
    })

    it('rien ce soir mais des repas ensuite : seule la ligne du repas change', async () => {
      await shows(todayState(mealRow({ state: 'nothing_planned', dish: null })))
      expect(rowText()).toBe('?Ce soirRien de prévuNoter')
      expect(tileName('Semaine')).toBe('Semaine : Demain : chili, puis curry')
      expect(tileName('Cuisiner')).toBe('Cuisiner : Nouvelle session')
      expect(tile('Cuisiner').hasAttribute('data-highlight')).toBe(false)
      expect(bubbleText()).toBe('Bonsoir Sam ! Rien au menu ce soir.')
    })

    it('le nom du lien est le texte vu, nom et phrase, séparés pour l’oreille seule (WCAG 2.5.3)', async () => {
      await shows(todayState())
      const frigo = tile('Frigo')
      const seen = [...frigo.children].filter((child) => !child.classList.contains('sr-seul'))
      expect(plain(seen.map((child) => child.textContent).join(''))).toBe('Frigo18 parts, 2 à sortir')
      expect(frigo.hasAttribute('aria-label')).toBe(false)
    })
  })

  describe('le moment change pendant que l’écran est ouvert', () => {
    it('au retour sur la fenêtre, l’écran relit P1 : nouveau jour, nouveau repas, nouvelle salutation', async () => {
      await shows(todayState())
      answers(
        todayState({
          day: '2026-11-14',
          meal: 'lunch',
          greeting: 'daytime',
          streak: { days: 0, counts_today: false },
          ...mealRow({ dish: { ...LASAGNES, name: 'Chili sin carne', short_name: 'chili' } }),
          worlds: { ...todayState().worlds, week: { state: 'upcoming', next: [{ day: '2026-11-15', meal: 'lunch', kind: 'portion', short_name: 'curry' }] }, fridge: { state: 'empty', portions: 0, dishes: 0, to_take_out: 0, to_discard: 0, single_dish: null } },
        }),
      )
      act(() => {
        focusManager.setFocused(false)
        focusManager.setFocused(true)
      })
      await waitFor(() => expect(bubbleText()).toBe('Bonjour Sam ! Ce midi, c’est chili.'))
      expect(rowText()).toBe('CCe midi Autre chose ?Chili sin carneMangé')
      expect(screen.getByText('Samedi 14 nov.')).toBeTruthy()
      expect([tileName('Semaine'), tileName('Frigo')]).toEqual(['Semaine : Demain : curry', 'Frigo : Vide'])
      focusManager.setFocused(undefined)
    })

    it('sans rien toucher, l’écran relit P1 au bout d’une minute', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      await shows(todayState())
      answers(todayState({ greeting: 'daytime', meal: 'lunch', ...mealRow({ state: 'nothing_planned', dish: null }) }))
      await act(() => vi.advanceTimersByTimeAsync(59_000))
      expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.')
      await act(() => vi.advanceTimersByTimeAsync(1_500))
      await waitFor(() => expect(bubbleText()).toBe('Bonjour Sam ! Rien au menu ce midi.'))
    })
  })

  it('une première lecture en panne montre l’écran d’erreur, et « Réessayer » relit', async () => {
    let calls = 0
    server.use(
      http.get(`${API}/me/today`, () => {
        calls += 1
        return calls === 1
          ? HttpResponse.json({ title: 'x', code: 'base_indisponible' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })
          : HttpResponse.json(todayState())
      }),
    )
    mountHome()
    const retry = await screen.findByRole('button', { name: 'Réessayer' })
    await act(() => retry.click())
    await waitFor(() => expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.'))
  })

  it('une relecture en panne garde l’écran déjà lu', async () => {
    await shows(todayState())
    server.use(http.get(`${API}/me/today`, () => HttpResponse.json({ title: 'x' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })))
    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    focusManager.setFocused(undefined)
  })
})

describe('l’adresse de l’accueil', () => {
  it('est `/`, et un ancien lien `/accueil` y mène', async () => {
    answers(todayState())
    const { routeur } = mountHome({ address: '/accueil' })
    await waitFor(() => expect(bubbleText()).not.toBe(''))
    expect(routeur.state.location.href).toBe('/')
  })
})
