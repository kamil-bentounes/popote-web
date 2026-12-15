import { describe, expect, it } from 'vitest'
import type { CookingBubble } from '../api/ressources/cooking'
import { bubbleAction, bubblePhrase, formatTime, sessionName } from './phrases'

const ID = '00000000-0000-4000-8000-000000000001'
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ')
const said = (bubble: CookingBubble) => {
  const { before = '', strong, after = '' } = bubblePhrase(bubble)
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
    ['un minuteur sonne', { situation: 'ringing', session_id: ID }, 'Dring !', 'Dring ! Un minuteur sonne.', 'Voir'],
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

  it('un menu qui fait déjà ses parts ne dit pas qu’il en manque', () => {
    expect(said({ situation: 'menu', session_id: ID, servings: 12, target: 10 }).text).toBe('12 parts au menu.')
  })

  it('le bouton ouvre la session, sauf pour les courses (la liste du foyer)', () => {
    expect(bubbleAction({ situation: 'ready', session_id: ID })).toMatchObject({ to: 'session', id: ID })
    expect(bubbleAction({ situation: 'shopping', session_id: ID, to_buy: 3 })).toMatchObject({ to: 'courses' })
  })
})

describe('le nom d’une session (§ 4.2)', () => {
  it('d’après son jour prévu, sinon le jour où elle est née', () => {
    expect(sessionName({ day: '2026-11-15', created_on: '2026-11-13' })).toBe('Session de dimanche')
    expect(sessionName({ day: null, created_on: '2026-11-15' })).toBe('Session du 15 nov.')
    expect(sessionName({ day: null, created_on: '2026-12-01' })).toBe('Session du 1er déc.')
  })
})
