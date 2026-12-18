import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MealConsequence } from '../api/ressources/meals'
import type { Week } from '../api/ressources/week'
import { etats } from '../textes/etats'
import { week as texts } from '../textes/week'
import { verifieAxe } from '../test/axe'
import { refusal, weekPatchOf } from '../test/meals'
import { DESKTOP, setViewport } from '../test/viewport'
import { API, bubbleText, ME, mountWeek as mount, plain } from '../test/week-screen'
import { day, LEA, other, portion, SAM, week } from '../test/week'
import { bubblePhrase } from './phrases'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(ME))))
afterEach(() => {
  serveur.resetHandlers()
  vi.useRealTimers()
})
afterAll(() => serveur.close())

/** Répond `states` dans l'ordre, le dernier ensuite ; rend le nombre de lectures. */
function answers(...states: Week[]) {
  let reads = 0
  serveur.use(
    http.get(`${API}/me/week`, () => {
      reads += 1
      return HttpResponse.json(states[Math.min(reads, states.length) - 1])
    }),
  )
  return () => reads
}

const dayRegion = (name: string) => screen.getByRole('region', { name })
const strip = () => screen.getByRole('navigation', { name: texts.strip })
/** Les points d'une pastille, midi puis soir : pleins ou creux. */
const dotFills = (pill: HTMLElement) => [...pill.querySelectorAll('.rounded-full')].map((dot) => dot.classList.contains('bg-encre'))
/** Ce qu'un lecteur d'écran lit des repas d'un jour, ligne à ligne. */
const spoken = (region: HTMLElement) => within(region).getAllByRole('listitem').map((item) => plain(item.querySelector('.sr-seul')?.textContent ?? null))

async function shows(...states: Week[]) {
  const reads = answers(...states)
  const rendu = mount()
  await waitFor(() => expect(bubbleText()).not.toBe(texts.loading))
  return { reads, ...rendu }
}

const both = [SAM, LEA]

describe('l’écran Semaine : les repas (§ 4.4, § 16)', () => {
  it('lit chaque repas comme un lecteur d’écran : le plat, pour qui, son étiquette', async () => {
    await shows(
      week({
        meals: {
          0: {
            lunch: [{ people: both, state: 'eaten', plan: portion('lasagnes'), label: { code: 'eaten' } }],
            dinner: [
              { people: [SAM], state: 'planned', plan: portion('curry', { dish_id: 'c' }), label: { code: 'eat_today' } },
              { people: [LEA], state: 'away' },
            ],
          },
          1: { lunch: [{ people: [SAM], state: 'planned', plan: other('Resto') }] },
          2: { lunch: [{ people: [SAM], state: 'planned', plan: portion('gratin', { dish_id: 'g', for_person_id: LEA }), label: { code: 'taken_out' } }] },
          3: { dinner: [{ people: both, state: 'planned', plan: portion('curry', { dish_id: 'c' }), label: { code: 'to_take_out', day: day(2) } }] },
          4: { dinner: [{ people: both, state: 'planned', plan: portion('curry', { dish_id: 'c' }), label: { code: 'still_frozen' } }] },
        },
      }),
    )
    expect(spoken(dayRegion('Aujourd’hui'))).toEqual([
      'dimanche 15, midi : lasagnes, pour Sam et Léa, mangé',
      'dimanche 15, soir : curry, pour Sam, à manger aujourd’hui',
      'dimanche 15, soir : pas là, pour Léa',
    ])
    expect(spoken(dayRegion('Demain'))).toEqual(['lundi 16, midi : Resto, pour Sam', 'lundi 16, midi : rien de prévu, pour Léa', 'lundi 16, soir : rien de prévu'])
    // Ce qui se lit à l'écran garde l'espace fine insécable devant les deux-points, comme les textes du catalogue.
    expect(within(dayRegion('Aujourd’hui')).getByText(/pas là$/).textContent).toBe('Soir\u202f: pas là')
    expect(spoken(dayRegion('mar. 17'))).toContain('mardi 17, midi : gratin, pour Sam, part de Léa, sortie')
    expect(spoken(dayRegion('mer. 18'))).toContain('mercredi 18, soir : curry, pour Sam et Léa, à sortir mardi soir')
    expect(spoken(dayRegion('jeu. 19'))).toContain('jeudi 19, soir : curry, pour Sam et Léa, encore congelée')
  })

  it('montre le plat, les initiales de ceux qui le mangent et l’étiquette en mots, jamais par la seule couleur', async () => {
    await shows(week({ meals: { 3: { dinner: [{ people: both, state: 'planned', plan: portion('curry'), label: { code: 'to_take_out', day: day(2) } }] } } }))
    const wednesday = dayRegion('mer. 18')
    expect(within(wednesday).getByText('curry')).toBeTruthy()
    expect(within(wednesday).getByText('à sortir mardi soir')).toBeTruthy()
    expect(within(wednesday).getAllByRole('img', { hidden: true }).map((avatar) => avatar.getAttribute('aria-label'))).toEqual(['Sam', 'Léa'])
  })

  it('donne à chacun la couleur choisie dans « Notre foyer »', async () => {
    await shows(
      week({
        meals: { 3: { dinner: [{ people: both, state: 'planned', plan: portion('curry') }] } },
        people: [
          { person_id: SAM, first_name: 'Sam', color_slot: 4 },
          { person_id: LEA, first_name: 'Léa', color_slot: 1 },
        ],
      }),
    )
    const [sam, lea] = within(dayRegion('mer. 18')).getAllByRole('img', { hidden: true }) as [HTMLElement, HTMLElement]
    expect(sam).toHaveClass('avatar--rose')
    expect(lea.className.split(' ').filter((name) => name.startsWith('avatar'))).toEqual(['avatar'])
  })

  it('un repas passé et pas noté le dit, plat compris ; « rien » mangé porte sa coche ; « pas là » passé reste à noter', async () => {
    await shows(
      week({
        meals: {
          [-1]: {
            lunch: [{ people: both, state: 'nothing_eaten' }],
            dinner: [{ people: both, state: 'planned', plan: portion('lasagnes') }],
          },
          [-2]: { dinner: [{ people: both, state: 'away' }] },
        },
      }),
    )
    await userEvent.click(screen.getByRole('button', { name: texts.daysBefore }))
    expect(spoken(dayRegion('sam. 14'))).toEqual(['samedi 14, midi : rien, noté', 'samedi 14, soir : pas noté : lasagnes, pour Sam et Léa'])
    expect(within(dayRegion('sam. 14')).getByText('pas noté : lasagnes')).toBeTruthy()
    expect(spoken(dayRegion('ven. 13'))).toEqual(['vendredi 13, midi : pas noté', 'vendredi 13, soir : pas là, pas noté'])
  })

  it('un repas passé au rattrapage (« Je ne sais plus ») reste pas noté, sur la liste comme sur le bandeau (§ 4.4)', async () => {
    await shows(
      week({
        meals: {
          [-1]: {
            lunch: [{ people: both, state: 'planned', plan: portion('lasagnes'), skipped: true }],
            dinner: [{ people: both, state: 'nothing_planned', skipped: true }],
          },
        },
      }),
    )
    await userEvent.click(screen.getByRole('button', { name: texts.daysBefore }))
    expect(spoken(dayRegion('sam. 14'))).toEqual(['samedi 14, midi : pas noté : lasagnes, pour Sam et Léa', 'samedi 14, soir : pas noté'])
    expect(within(strip()).getByRole('button', { name: 'samedi 14, midi\u202f: pas noté, soir\u202f: pas noté' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: texts.onlyMe }))
    expect(spoken(dayRegion('sam. 14'))).toEqual(['samedi 14, midi : pas noté : lasagnes', 'samedi 14, soir : pas noté'])
  })

  it('un jour que je ne note pas porte son étiquette', async () => {
    await shows(week({ marked: [-3] }))
    await userEvent.click(screen.getByRole('button', { name: texts.daysBefore }))
    expect(within(dayRegion('jeu. 12')).getByText(texts.dayMarked)).toBeTruthy()
    expect(within(dayRegion('sam. 14')).queryByText(texts.dayMarked)).toBeNull()
  })

  it('un foyer d’une personne : ni « Moi seulement », ni « pour Sam », ni initiales', async () => {
    await shows(week({ household: [SAM], meals: { 0: { dinner: [{ people: [SAM], state: 'planned', plan: portion('curry') }] } } }))
    expect(spoken(dayRegion('Aujourd’hui'))).toEqual(['dimanche 15, midi : pas noté', 'dimanche 15, soir : curry'])
    expect(screen.queryByRole('button', { name: texts.onlyMe })).toBeNull()
    expect(within(dayRegion('Aujourd’hui')).queryAllByRole('img', { hidden: true })).toEqual([])
  })
})

describe('l’écran Semaine : « Moi seulement » et le bandeau (§ 5)', () => {
  const resto = week({
    meals: {
      1: {
        lunch: [{ people: [SAM], state: 'planned', plan: other('Resto') }, { people: [LEA], state: 'away' }],
        dinner: [{ people: [SAM], state: 'planned', plan: other('Resto') }],
      },
      2: { lunch: [{ people: [LEA], state: 'planned', plan: portion('gratin') }] },
    },
  })

  it('« Moi seulement » ne garde que mes repas, sur la liste comme sur les points', async () => {
    await shows(resto)
    const onlyMe = screen.getByRole('button', { name: texts.onlyMe })
    expect(onlyMe.getAttribute('aria-pressed')).toBe('false')
    const everyone = ['lundi 16, midi : Resto, pour Sam', 'lundi 16, midi : pas là, pour Léa', 'lundi 16, soir : Resto, pour Sam', 'lundi 16, soir : rien de prévu, pour Léa']
    expect(spoken(dayRegion('Demain'))).toEqual(everyone)
    // § 5 : plein dès qu'un repas est prévu, même si l'autre n'a rien de prévu.
    expect(within(strip()).getByRole('button', { name: 'lundi 16, midi\u202f: prévu, soir\u202f: prévu' })).toBeTruthy()
    expect(within(strip()).getByRole('button', { name: 'mardi 17, midi\u202f: prévu, soir\u202f: rien de prévu' })).toBeTruthy()
    expect(spoken(dayRegion('mar. 17'))).toContain('mardi 17, midi : gratin, pour Léa')
    await userEvent.click(onlyMe)
    expect(onlyMe.getAttribute('aria-pressed')).toBe('true')
    expect(spoken(dayRegion('mar. 17'))).toEqual(['mardi 17, midi : rien de prévu', 'mardi 17, soir : rien de prévu'])
    // Seul montré, « pour Sam » et mes initiales n'apprennent plus rien.
    expect(spoken(dayRegion('Demain'))).toEqual(['lundi 16, midi : Resto', 'lundi 16, soir : Resto'])
    expect(within(dayRegion('Demain')).queryAllByRole('img', { hidden: true })).toEqual([])
    expect(within(strip()).getByRole('button', { name: 'lundi 16, midi\u202f: prévu, soir\u202f: prévu' })).toBeTruthy()
    await userEvent.click(onlyMe)
    expect(spoken(dayRegion('Demain'))).toEqual(everyone)
  })

  it('nomme chaque pastille et ses points ; « Resto » est prévu, « pas là » seul ne l’est pas, une note est notée', async () => {
    await shows(
      week({
        meals: {
          0: { lunch: [{ people: both, state: 'nothing_eaten' }], dinner: [{ people: [SAM], state: 'planned', plan: other('Resto') }, { people: [LEA], state: 'away' }] },
          [-1]: { lunch: [{ people: [SAM], state: 'eaten', plan: portion('chili') }] },
          3: { dinner: [{ people: [LEA], state: 'away' }] },
          4: { lunch: [{ people: [SAM], state: 'away' }] },
          5: { lunch: [{ people: both, state: 'away' }] },
        },
      }),
    )
    const today = within(strip()).getByRole('button', { name: 'dimanche 15, midi\u202f: noté, soir\u202f: prévu' })
    expect(today.getAttribute('aria-current')).toBe('date')
    expect(within(strip()).getAllByRole('button')).toHaveLength(14)
    // Un repas passé qui attend la note d'un membre montré le dit, comme la liste, même noté par l'autre ; le point reste plein.
    const saturday = within(strip()).getByRole('button', { name: 'samedi 14, midi\u202f: pas noté, soir\u202f: pas noté' })
    expect(dotFills(saturday)).toEqual([true, false])
    expect(within(strip()).getByRole('button', { name: 'mercredi 18, midi\u202f: rien de prévu, soir\u202f: rien de prévu' })).toBeTruthy()
    expect(within(strip()).getByRole('button', { name: 'samedi 21, midi\u202f: rien de prévu, soir\u202f: rien de prévu' }).getAttribute('aria-current')).toBeNull()
    // « Pas là » se dit quand tous ceux qu'on montre ne sont pas là ; l'un pas là et l'autre sans rien, le repas n'a rien de prévu.
    expect(within(strip()).getByRole('button', { name: 'jeudi 19, midi\u202f: rien de prévu, soir\u202f: rien de prévu' })).toBeTruthy()
    expect(dotFills(within(strip()).getByRole('button', { name: 'vendredi 20, midi\u202f: pas là, soir\u202f: rien de prévu' }))).toEqual([false, false])
    // Moi seul montré, le midi de samedi est noté, et je ne suis pas là jeudi midi.
    await userEvent.click(screen.getByRole('button', { name: texts.onlyMe }))
    expect(dotFills(within(strip()).getByRole('button', { name: 'samedi 14, midi\u202f: noté, soir\u202f: pas noté' }))).toEqual([true, false])
    expect(within(strip()).getByRole('button', { name: 'jeudi 19, midi\u202f: pas là, soir\u202f: rien de prévu' })).toBeTruthy()
  })

  it('montre aujourd’hui et les six jours à venir ; les sept jours d’avant s’ouvrent au-dessus', async () => {
    await shows(week())
    const list = screen.getByRole('region', { name: texts.days })
    const headings = () => within(list).getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
    expect(headings()).toEqual(['Aujourd’hui', 'Demain', 'mar. 17', 'mer. 18', 'jeu. 19', 'ven. 20', 'sam. 21'])
    const before = screen.getByRole('button', { name: texts.daysBefore })
    expect(before.getAttribute('aria-expanded')).toBe('false')
    await userEvent.click(before)
    expect(before.getAttribute('aria-expanded')).toBe('true')
    expect(headings()).toEqual(['dim. 8', 'lun. 9', 'mar. 10', 'mer. 11', 'jeu. 12', 'ven. 13', 'sam. 14', 'Aujourd’hui', 'Demain', 'mar. 17', 'mer. 18', 'jeu. 19', 'ven. 20', 'sam. 21'])
  })

  it('toucher une pastille amène la liste à ce jour et y pose le focus, même un jour d’avant', async () => {
    await shows(week())
    await userEvent.click(within(strip()).getByRole('button', { name: /^mercredi 18,/ }))
    expect(screen.getByRole('heading', { level: 2, name: 'mer. 18' })).toHaveFocus()
    await userEvent.click(within(strip()).getByRole('button', { name: /^mardi 10,/ }))
    expect(screen.getByRole('button', { name: texts.daysBefore }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('heading', { level: 2, name: 'mar. 10' })).toHaveFocus()
  })
})

describe('l’écran Semaine sur PC (§ 12)', () => {
  it.each([900, DESKTOP.width])('à %i px, la grille montre déjà les sept jours : pas de bandeau', async (width) => {
    setViewport({ ...DESKTOP, width })
    await shows(week())
    expect(screen.queryByRole('navigation', { name: texts.strip })).toBeNull()
    expect(within(screen.getByRole('region', { name: texts.days })).getAllByRole('heading', { level: 2 })).toHaveLength(7)
  })

  it('à 899 px, le bandeau est là', async () => {
    setViewport({ ...DESKTOP, width: 899 })
    await shows(week())
    expect(within(strip()).getAllByRole('button')).toHaveLength(14)
  })

  it('le premier jour de chaque rangée de sept nomme la ligne du midi et celle du soir, pour l’œil seulement', async () => {
    await shows(week())
    const rowNames = (name: string) => within(dayRegion(name)).queryAllByText(/^(Midi|Soir)$/).map((label) => [label.textContent, label.getAttribute('aria-hidden')])
    expect(rowNames('Aujourd’hui')).toEqual([['Midi', 'true'], ['Soir', 'true']])
    expect(rowNames('Demain')).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: texts.daysBefore }))
    expect(rowNames('dim. 8')).toEqual([['Midi', 'true'], ['Soir', 'true']])
    expect(rowNames('Aujourd’hui')).toEqual([['Midi', 'true'], ['Soir', 'true']])
    expect(rowNames('lun. 9')).toEqual([])
  })
})

describe('l’écran Semaine : la bulle, la lecture et sa relecture (§ 3, § 5, § 16)', () => {
  it('mène au frigo (§ 3)', async () => {
    await shows(week())
    expect(screen.getByRole('link', { name: texts.seeFridge }).getAttribute('href')).toBe('/frigo')
  })

  it('dit la situation que l’API a choisie', async () => {
    await shows(week({ bubble: { kind: 'part_taken', taker_first_name: 'Léa', dish_short_name: 'gratin', lost_meals: [{ day: day(0), meal: 'dinner' }], ids: ['n1'], replacement: null } }))
    expect(bubbleText()).toBe('Léa a mangé ta part de gratin. Ton repas de ce soir est à remplir.')
    expect(screen.getByText('Léa a mangé ta part de gratin.').tagName).toBe('STRONG')
  })

  it('pose l’en-tête, Popote et les formes vides avant la réponse, sans un repas inventé', async () => {
    let release = () => {}
    serveur.use(http.get(`${API}/me/week`, () => new Promise<Response>((resolve) => (release = () => resolve(HttpResponse.json(week()))))))
    mount()
    expect(await screen.findByRole('heading', { level: 1, name: texts.heading })).toBeTruthy()
    await waitFor(() => expect(bubbleText()).toBe(texts.loading))
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
    expect(screen.queryByText(texts.slot.nothing_planned)).toBeNull()
    expect(document.querySelectorAll('.squelette').length).toBeGreaterThan(0)
    release()
    expect(await screen.findByRole('region', { name: 'Aujourd’hui' })).toBeTruthy()
  })

  it('une lecture en échec ne se montre jamais comme une semaine vide : « Réessayer » relit', async () => {
    let reads = 0
    serveur.use(
      http.get(`${API}/me/week`, () => {
        reads += 1
        return reads === 1
          ? HttpResponse.json({ title: 'x' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })
          : HttpResponse.json(week())
      }),
    )
    mount()
    await userEvent.click(await screen.findByRole('button', { name: etats.reessayer }))
    expect(await screen.findByRole('region', { name: 'Aujourd’hui' })).toBeTruthy()
    expect(reads).toBe(2)
  })

  it('relit à 15 h, quand le midi passe, sans compter l’heure sur l’appareil (même fausse)', async () => {
    // L'appareil croit être en 2020 : seul l'écart que dit l'API compte.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2020-01-01T08:00:00Z') })
    const lunch = [{ people: both, state: 'planned' as const, plan: portion('lasagnes') }]
    const before = week({ lunchPassed: false, meals: { 0: { lunch } }, server_now: '2026-11-15T13:59:59Z', valid_until: '2026-11-15T14:00:00Z' })
    const after = week({ meals: { 0: { lunch } }, server_now: '2026-11-15T14:00:01Z' })
    const { reads } = await shows(before, after)
    expect(spoken(dayRegion('Aujourd’hui'))[0]).toBe('dimanche 15, midi : lasagnes, pour Sam et Léa')
    await waitFor(() => expect(spoken(dayRegion('Aujourd’hui'))[0]).toBe('dimanche 15, midi : pas noté : lasagnes, pour Sam et Léa'), { timeout: 3000 })
    expect(reads()).toBe(2)
  })

  it('relit à minuit : le soir passe et le jour change, l’écran ne calcule rien', async () => {
    const dinner = [{ people: both, state: 'planned' as const, plan: portion('curry') }]
    const before = week({ meals: { 0: { dinner } }, server_now: '2026-11-15T22:59:59Z', valid_until: '2026-11-15T23:00:00Z' })
    const after = week({ today: '2026-11-16', meals: { [-1]: { dinner } }, server_now: '2026-11-15T23:00:01Z' })
    await shows(before, after)
    await waitFor(() => expect(within(strip()).getByRole('button', { name: /^lundi 16,/ }).getAttribute('aria-current')).toBe('date'), { timeout: 3000 })
    expect(screen.getByRole('heading', { level: 2, name: 'Aujourd’hui' }).closest('section')).toBe(dayRegion('Aujourd’hui'))
    await userEvent.click(screen.getByRole('button', { name: texts.daysBefore }))
    expect(spoken(dayRegion('dim. 15'))).toContain('dimanche 15, soir : pas noté : curry, pour Sam et Léa')
  })

  it('passe axe, liste ouverte', async () => {
    const { container } = await shows(
      week({ marked: [-1], meals: { 0: { dinner: [{ people: both, state: 'planned', plan: portion('curry'), label: { code: 'eat_today' } }] }, [-1]: { lunch: [{ people: [SAM], state: 'nothing_eaten' }] } } }),
    )
    await userEvent.click(screen.getByRole('button', { name: texts.daysBefore }))
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('l’écran Semaine : la bulle d’une part mangée par l’autre (§ 5, priorité 1 ; § 6.1)', () => {
  const lost = { day: day(1), meal: 'dinner' as const }
  const replacement = { dish_id: 'l', short_name: 'lasagnes', portion_id: 'p9', portion_version: 2 }
  const taken = (withReplacement: boolean): Week['bubble'] => ({
    kind: 'part_taken',
    taker_first_name: 'Léa',
    dish_short_name: 'gratin',
    lost_meals: [lost],
    ids: ['n1', 'n2'],
    replacement: withReplacement ? replacement : null,
  })
  // Mon soir de demain a perdu sa part : il est « rien de prévu », sa case est à la version 1.
  const lostDinner = { 1: { dinner: [{ people: [SAM], state: 'nothing_planned' as const }, { people: [LEA], state: 'planned' as const, plan: portion('gratin') }] } }
  const before = (withReplacement: boolean) => week({ bubble: taken(withReplacement), meals: lostDinner })
  // Les avis lus : la bulle passe à la suite, rien d'autre ne change.
  const read = week({ meals: lostDinner })
  const after = week({ meals: { 1: { dinner: [{ people: [SAM], state: 'planned', plan: portion('lasagnes', { dish_id: 'l' }) }, { people: [LEA], state: 'planned', plan: portion('gratin') }] } } })
  const said = (phrase: { strong: string; after?: string }) => plain(phrase.strong + (phrase.after ?? ''))

  function writes(consequences: readonly MealConsequence[] = []) {
    const sent: { path: string; key: string | null; body: unknown }[] = []
    serveur.use(
      http.post(`${API}/meal-changes`, async ({ request }) => {
        sent.push({ path: 'meal-changes', key: request.headers.get('Idempotency-Key'), body: await request.json() })
        return HttpResponse.json({ outcome: 'done', meals: [lost], consequences, week_patch: weekPatchOf(after) }, { status: 201 })
      }),
      http.post(`${API}/me/taken-notices/reads`, async ({ request }) => {
        sent.push({ path: 'reads', key: request.headers.get('Idempotency-Key'), body: await request.json() })
        return HttpResponse.json({ outcome: 'done', week_patch: weekPatchOf(read) })
      }),
    )
    return sent
  }

  it('propose le remplacement que le serveur a choisi ; « Oui » le pose sur mon repas perdu, rien d’autre', async () => {
    const sent = writes()
    await shows(before(true))
    expect(bubbleText()).toBe('Léa a mangé ta part de gratin. Je te mets une part de lasagnes demain soir ?')
    expect(screen.queryByRole('button', { name: texts.bubble.look })).toBeNull()
    const yes = screen.getByRole('button', { name: texts.eatMore.yes })
    await userEvent.dblClick(yes)
    await waitFor(() => expect(bubbleText()).toBe('Lasagnes demain soir.'))
    expect(sent).toEqual([
      {
        path: 'meal-changes',
        key: expect.any(String),
        body: { id: expect.any(String), day: day(1), meal: 'dinner', persons: [{ person_id: SAM, slot_version: 1, plan: { kind: 'portion', dish_id: 'l', portion_id: 'p9' } }] },
      },
    ])
    expect(spoken(dayRegion('Demain'))).toContain('lundi 16, soir : lasagnes, pour Sam')
    expect(screen.queryByRole('button', { name: texts.eatMore.later })).toBeNull()
    expect(document.activeElement).toBe(screen.getAllByRole('status').find((region) => region.closest('.bulle') !== null))
  })

  it('« Oui » sur un remplacement au congélateur dit quand le sortir, comme la feuille d’un repas (§ 5.2)', async () => {
    writes([{ code: 'take_out_needed', dish_id: 'l', day: lost.day, meal: lost.meal, take_out_on: day(0) }])
    await shows(before(true))
    await userEvent.click(screen.getByRole('button', { name: texts.eatMore.yes }))
    await waitFor(() => expect(bubbleText()).toBe('Lasagnes demain soir. À sortir ce soir, du coup.'))
  })

  it('« Je verrai » lit les avis : la bulle passe à la suite, le repas reste à remplir', async () => {
    const sent = writes()
    await shows(before(true))
    await userEvent.click(screen.getByRole('button', { name: texts.eatMore.later }))
    await waitFor(() => expect(bubbleText()).toBe(said(bubblePhrase(read))))
    expect(sent).toEqual([{ path: 'reads', key: expect.any(String), body: { ids: ['n1', 'n2'] } }])
    expect(spoken(dayRegion('Demain'))).toContain('lundi 16, soir : rien de prévu, pour Sam')
    expect(screen.queryByRole('button', { name: texts.eatMore.yes })).toBeNull()
  })

  it('sans remplacement, « Je regarde » lit les avis et amène au jour du repas perdu', async () => {
    const sent = writes()
    await shows(before(false))
    expect(bubbleText()).toBe('Léa a mangé ta part de gratin. Ton repas de demain soir est à remplir.')
    expect(screen.queryByRole('button', { name: texts.eatMore.yes })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: texts.bubble.look }))
    await waitFor(() => expect(sent).toEqual([{ path: 'reads', key: expect.any(String), body: { ids: ['n1', 'n2'] } }]))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Demain' })))
  })

  it('une lecture des avis à l’issue inconnue le dit, et « Réessayer » rejoue la même clé', async () => {
    const keys: (string | null)[] = []
    serveur.use(
      http.post(`${API}/me/taken-notices/reads`, ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'))
        return keys.length === 1 ? refusal(409, 'requete_en_cours') : HttpResponse.json({ outcome: 'already_done', week_patch: weekPatchOf(read) })
      }),
    )
    await shows(before(true))
    await userEvent.click(screen.getByRole('button', { name: texts.eatMore.later }))
    expect(await screen.findByText(texts.write.uncertain)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: texts.write.retry }))
    await waitFor(() => expect(bubbleText()).toBe(said(bubblePhrase(read))))
    expect(keys).toHaveLength(2)
    expect(keys[1]).toBe(keys[0])
    expect(screen.queryByText(texts.write.uncertain)).toBeNull()
  })

  it('un remplacement que le serveur refuse le dit, avec la semaine qu’il a relue, puis la question à laquelle « Regarder » répond', async () => {
    serveur.use(http.post(`${API}/meal-changes`, () => refusal(409, 'plus_de_part', { person_ids: [SAM], dish_id: 'l', week_patch: weekPatchOf(before(false)) })))
    await shows(before(true))
    await userEvent.click(screen.getByRole('button', { name: texts.eatMore.yes }))
    await waitFor(() => expect(bubbleText()).toBe(`Il n’y a plus de lasagnes pour toi. ${said(bubblePhrase(before(false)))}`))
    expect(screen.getByRole('button', { name: texts.bubble.look })).toBeTruthy()
  })
})
