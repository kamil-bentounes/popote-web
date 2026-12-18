import { describe, expect, it } from 'vitest'
import type { CookingBubble, CookingState } from '../api/ressources/cooking'
import { bubbleAction, bubblePhrase, formatTime, sessionName, sessionNames } from './phrases'

const ID = '00000000-0000-4000-8000-000000000001'
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ')
// L'heure où le hub se lit : dimanche 15 novembre, 13 h à Paris.
const NOW = Date.parse('2026-11-15T12:00:00Z')
type World = Pick<CookingState, 'ringing'> & { sessions: Pick<CookingState['sessions'][number], 'id' | 'recipes'>[] }
const said = (bubble: CookingBubble, now = NOW, { ringing, sessions }: World = { ringing: [], sessions: [] }) => {
  const { before = '', strong, after = '' } = bubblePhrase({ bubble, ringing, sessions }, now)
  return { strong: plain(strong), text: plain(`${before}${strong}${after}`) }
}

// Chaque ligne du tableau de la bulle (§ 5), dans l'ordre de priorité.
describe('une heure', () => {
  it('ne se coupe jamais en fin de ligne : ses espaces sont insécables, à l’heure de Paris', () => {
    expect(formatTime('2026-11-15T19:47:00Z')).toBe('20\u00a0h\u00a047')
    expect(formatTime('2026-11-15T08:05:00Z')).toBe('9\u00a0h\u00a005')
    expect(formatTime('2026-11-15T08:00:00Z')).toBe('9\u00a0h')
  })
})

describe('la bulle de l’entrée du monde (§ 5)', () => {
  it.each<[string, CookingBubble, string, string, string | null]>([
    // L'API rend toujours le minuteur qui sonne avec la bulle ; sans lui, la bulle n'a rien d'autre à dire.
    ['un minuteur sonne, sans le minuteur lu', { situation: 'ringing', session_id: ID }, 'Dring !', 'Dring ! Un minuteur sonne.', 'Voir'],
    ['une session est en cuisine', { situation: 'cooking', session_id: ID, done: 7, total: 31 }, 'On est en cuisine.', 'On est en cuisine. 7 étapes sur 31.', 'Reprendre'],
    ['une session est à ranger', { situation: 'to_store', session_id: ID, portions: 10 }, 'C’est cuit !', 'C’est cuit ! 10 barquettes à ranger.', 'Ranger'],
    ['une session est en pause', { situation: 'paused', session_id: ID, since: '2026-11-15T10:40:00Z' }, 'En pause', 'En pause depuis 11 h 40. On reprend ?', 'Reprendre'],
    ['une session est prête', { situation: 'ready', session_id: ID }, 'Tout est là.', 'Tout est là. On cuisine quand tu veux.', 'C’est parti'],
    ['une session attend ses courses', { situation: 'shopping', session_id: ID, to_buy: 12 }, '12 articles', '12 articles à prendre.', 'Voir la liste'],
    ['un menu n’est pas fini', { situation: 'menu', session_id: ID, servings: 4, target: 10 }, 'Il manque 6 parts', 'Il manque 6 parts au menu.', 'Finir le menu'],
    // « Nouvelle session », toujours là juste dessous, est sa réponse : un second bouton redirait le même.
    ['rien', { situation: 'nothing' }, 'On cuisine quoi ?', 'On cuisine quoi ?', null],
  ])('%s', (_case, bubble, strong, text, action) => {
    expect(said(bubble)).toEqual({ strong, text })
    expect(bubbleAction(bubble)?.label ?? null).toBe(action)
  })

  describe('un minuteur qui sonne : la phrase de l’alarme de la cuisine (« Dring ! Sors les lasagnes du four. »)', () => {
    const FONDANT = '00000000-0000-4000-8000-000000000011'
    const LASAGNES = '00000000-0000-4000-8000-000000000012'
    const OTHER_SESSION = '00000000-0000-4000-8000-000000000002'
    const sessions = [
      { id: ID, recipes: [{ recipe_id: FONDANT, image_id: null, title: 'Fondant au chocolat' }] },
      { id: OTHER_SESSION, recipes: [{ recipe_id: LASAGNES, image_id: null, title: 'Lasagnes' }] },
    ]
    const timer = (overrides: Partial<CookingState['ringing'][number]> = {}): CookingState['ringing'][number] => ({
      id: '00000000-0000-4000-8000-000000000021',
      session_id: ID,
      step_id: 's4',
      label_code: null,
      appliance: 'micro_ondes',
      recipe_ids: [FONDANT],
      ends_at: '2026-11-15T11:58:00Z',
      ...overrides,
    })
    const ringingSaid = (...ringing: CookingState['ringing']) =>
      said({ situation: 'ringing', session_id: ringing[0]?.session_id ?? ID }, NOW, { ringing, sessions }).text

    it('nomme la recette et le geste sur son appareil', () => {
      expect(ringingSaid(timer())).toBe('Dring ! Sors « Fondant au chocolat » du micro-ondes.')
      expect(ringingSaid(timer({ appliance: 'plaques' }))).toBe('Dring ! Retire « Fondant au chocolat » du feu.')
    })

    it('parle du premier minuteur échu, celui dont « Voir » ouvre la session, et des titres de sa session', () => {
      const first = timer({ session_id: OTHER_SESSION, appliance: 'four', recipe_ids: [LASAGNES], ends_at: '2026-11-15T11:50:00Z' })
      expect(ringingSaid(first, timer())).toBe('Dring ! Sors « Lasagnes » du four.')
    })

    it('un préchauffage dit l’appareil chaud ; un minuteur à la demande, qu’il est fini', () => {
      expect(ringingSaid(timer({ appliance: 'four', label_code: 'preheat', recipe_ids: [] }))).toBe('Dring ! Le four est chaud.')
      expect(ringingSaid(timer({ step_id: null, appliance: null, recipe_ids: [] }))).toBe('Dring ! Le minuteur est fini.')
    })

    it('une recette dont la session n’a pas gardé le titre se dit « Sans titre »', () => {
      const untitled = [{ id: ID, recipes: [{ recipe_id: FONDANT, image_id: null, title: null }] }]
      const text = said({ situation: 'ringing', session_id: ID }, NOW, { ringing: [timer()], sessions: untitled }).text
      expect(text).toBe('Dring ! Sors « Sans titre » du micro-ondes.')
    })
  })

  it('une seule barquette, un seul article, une seule part manquante : au singulier', () => {
    expect(said({ situation: 'to_store', session_id: ID, portions: 1 }).text).toBe('C’est cuit ! 1 barquette à ranger.')
    expect(said({ situation: 'shopping', session_id: ID, to_buy: 1 }).text).toBe('1 article à prendre.')
    expect(said({ situation: 'menu', session_id: ID, servings: 9, target: 10 }).text).toBe('Il manque 1 part au menu.')
  })

  it('aucune étape faite, ou une seule : au singulier', () => {
    expect(said({ situation: 'cooking', session_id: ID, done: 0, total: 6 }).text).toBe('On est en cuisine. 0 étape sur 6.')
    expect(said({ situation: 'cooking', session_id: ID, done: 1, total: 6 }).text).toBe('On est en cuisine. 1 étape sur 6.')
  })

  it('une pause dont le début n’est pas noté ne dit pas d’heure ; une heure pile se dit sans minutes', () => {
    expect(said({ situation: 'paused', session_id: ID, since: null }).text).toBe('En pause. On reprend ?')
    expect(said({ situation: 'paused', session_id: ID, since: '2026-11-15T08:00:00Z' }).text).toBe('En pause depuis 9 h. On reprend ?')
  })

  it('une pause d’un autre jour dit ce jour, pas une heure qui se lirait comme une durée ; passé un jour, on demande aussi s’il faut arrêter (§ 11.6)', () => {
    const paused = (since: string) => said({ situation: 'paused', session_id: ID, since }).text
    expect(paused('2026-11-14T22:00:00Z')).toBe('En pause depuis hier. On reprend ?')
    expect(paused('2026-11-14T11:00:00Z')).toBe('En pause depuis hier. On reprend, ou on arrête ?')
    expect(paused('2026-11-12T08:00:00Z')).toBe('En pause depuis jeudi. On reprend, ou on arrête ?')
    expect(paused('2026-11-07T08:00:00Z')).toBe('En pause depuis samedi 7. On reprend, ou on arrête ?')
  })

  it('une pause notée un peu après l’heure de l’appareil, qui retarde, se dit encore à l’heure', () => {
    expect(said({ situation: 'paused', session_id: ID, since: '2026-11-15T12:01:00Z' }).text).toBe('En pause depuis 13 h 01. On reprend ?')
  })

  it('un menu qui fait déjà ses parts ne dit pas qu’il en manque', () => {
    expect(said({ situation: 'menu', session_id: ID, servings: 12, target: 10 }).text).toBe('12 parts au menu.')
  })

  it('le bouton ouvre la session, sauf pour les courses (la liste du foyer)', () => {
    expect(bubbleAction({ situation: 'ready', session_id: ID })).toMatchObject({ to: 'session', id: ID })
    expect(bubbleAction({ situation: 'shopping', session_id: ID, to_buy: 3 })).toMatchObject({ to: 'courses' })
  })
})

describe('le nom d’une session (§ 4.2)', () => {
  // Le vendredi 13 novembre 2026.
  const TODAY = '2026-11-13'

  it('d’après son jour prévu, sinon le jour où elle est née', () => {
    expect(sessionName({ day: '2026-11-15', created_on: '2026-11-13' }, TODAY)).toBe('Session de dimanche')
    expect(sessionName({ day: null, created_on: '2026-11-13' }, TODAY)).toBe('Session du 13 nov.')
    expect(sessionName({ day: null, created_on: '2026-12-01' }, '2026-12-03')).toBe('Session du 1er déc.')
  })

  it('le nom du jour seulement dans la semaine qui vient : plus loin ou passé, la date, et son année si ce n’est pas celle-ci', () => {
    const named = (day: string) => sessionName({ day, created_on: '2026-11-10' }, TODAY)
    expect(named('2026-11-13')).toBe('Session de vendredi')
    expect(named('2026-11-19')).toBe('Session de jeudi')
    expect(named('2026-11-20')).toBe('Session du 20 nov.')
    expect(named('2026-11-12')).toBe('Session du 12 nov.')
    expect(named('2099-01-01')).toBe('Session du 1er janv. 2099')
    expect(sessionName({ day: null, created_on: '2026-12-30' }, '2027-01-02')).toBe('Session du 30 déc. 2026')
  })

  it('dans une liste, deux sessions du même nom prennent l’heure où elles sont nées ; les autres gardent le leur', () => {
    const open = (id: string, created_at: string, day: string | null = null) => ({ id, day, created_on: '2026-11-13', created_at })
    const morning = open('a', '2026-11-13T10:40:00Z')
    const afternoon = open('b', '2026-11-13T13:05:00Z')
    const sunday = open('c', '2026-11-13T14:00:00Z', '2026-11-15')

    const nameOf = sessionNames([morning, afternoon, sunday], TODAY)

    expect([morning, afternoon, sunday].map((session) => plain(nameOf(session)))).toEqual([
      'Session du 13 nov., 11 h 40',
      'Session du 13 nov., 14 h 05',
      'Session de dimanche',
    ])
  })

  it('deux sessions nées dans la même minute prennent en plus leur rang de naissance, quel que soit l’ordre de la liste', () => {
    const open = (id: string, created_at: string) => ({ id, day: null, created_on: '2026-11-13', created_at })
    const first = open('b', '2026-11-13T20:12:03Z')
    const second = open('a', '2026-11-13T20:12:41Z')
    const earlier = open('c', '2026-11-13T18:00:00Z')

    const nameOf = sessionNames([second, earlier, first], TODAY)

    expect([first, second, earlier].map((session) => plain(nameOf(session)))).toEqual([
      'Session du 13 nov., 21 h 12 (1)',
      'Session du 13 nov., 21 h 12 (2)',
      'Session du 13 nov., 19 h',
    ])
  })

  it('nées au même instant, deux sessions se rangent par leur identifiant', () => {
    const open = (id: string) => ({ id, day: null, created_on: '2026-11-13', created_at: '2026-11-13T20:12:00Z' })

    const nameOf = sessionNames([open('b'), open('a')], TODAY)

    expect(['a', 'b'].map((id) => plain(nameOf(open(id))))).toEqual(['Session du 13 nov., 21 h 12 (1)', 'Session du 13 nov., 21 h 12 (2)'])
  })
})
