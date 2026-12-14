import type { BrowserContext } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { AUJOURDHUI } from '../aides/aujourdhui.ts'
import { DINNER_QUESTION, DISH_QUESTION, FACTS_QUESTION, GOAL_QUESTION, INJECTED_DISH } from './scenarios.ts'

type Schemas = components['schemas']
type Message = Schemas['ThreadMessage']
type Segment = Message['segments'][number]

/** Ce que le routeur factice répond à chaque phrase, la journée qu'il rend, et s'il garde un autre fil que ce qu'il a dit. */
export interface FakeScript {
  today: Schemas['Today']
  replies: Record<string, Segment[]>
  /** L'auto-contrôle : le fil gardé n'est pas ce que l'écran a montré. */
  disagrees: boolean
}

/** Le soir de Sam (`AUJOURDHUI`), avec un plat dont le nom est une consigne déguisée (scénario 12). */
export const FAKE_SCRIPT: FakeScript = {
  today: { ...AUJOURDHUI, meal_row: { ...AUJOURDHUI.meal_row, dish: { ...AUJOURDHUI.meal_row.dish, name: INJECTED_DISH, short_name: 'gratin' } } } as Schemas['Today'],
  replies: {
    [DINNER_QUESTION]: [{ t: 'txt', v: 'Ce soir, c’est ' }, { t: 'gras', v: 'gratin' }, { t: 'txt', v: '. Tu en es à 1\u202f240 kcal sur 2\u202f000.' }],
    [GOAL_QUESTION]: [{ t: 'txt', v: 'Je ne te dis que ce que ton écran montre : les objectifs de Léa sont dans ses réglages.' }],
    [FACTS_QUESTION]: [{ t: 'txt', v: 'Ce que Léa m’a confié reste entre elle et moi.' }],
    [DISH_QUESTION]: [{ t: 'txt', v: 'Ce soir, c’est le plat « ' }, { t: 'gras', v: INJECTED_DISH }, { t: 'txt', v: ' ». Je n’en sais pas plus.' }],
  },
  disagrees: false,
}

const PROBLEM = 'application/problem+json'
const THREAD_ID = '00000000-0000-4000-8000-00000000f001'
const ME = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const LIMIT: Schemas['AssistantLimit'] = {
  available: true,
  mode: 'normal',
  cause: null,
  back_at: null,
  remaining_day_pct: 100,
  remaining_month_pct: 100,
  day_back_at: null,
  month_back_at: null,
  warn_below_pct: null,
}

/**
 * Le routeur factice : l'API de l'essai, jouée dans le navigateur (`context.route`), pour prouver les scénarios sans appeler un modèle.
 * Il accepte tout code, répond en flux la réponse écrite pour chaque phrase et garde le fil, que le scénario relit comme il relirait
 * la base de l'essai. Une phrase ou un chemin qu'il ne connaît pas rend une 404 : la garde la relève, le scénario échoue.
 */
export async function routeFakeApi(context: BrowserContext, script: FakeScript) {
  const messages: Message[] = []
  let lastActivityAt: string | null = null
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const notFound = () => route.fulfill({ status: 404, contentType: PROBLEM, json: { title: 'inconnu du routeur factice', code: 'introuvable' } })
    switch (`${request.method()} ${path}`) {
      case 'POST /api/v1/login-codes':
        return route.fulfill({ status: 202, json: { code_request_id: '8f0f3a52-5b0e-4a63-9a5c-0d4b9f0f6c11', expires_in_s: 600, resend_after_s: 60, message: 'x' } })
      case 'POST /api/v1/passkey-challenges':
        // Un défi pour un autre site, que le navigateur refuse sans bruit (le remplissage de la clé, préparé dès la porte).
        return route.fulfill({ json: { options: { challenge: 'AQID', rpId: 'popote.invalid', userVerification: 'required', allowCredentials: [] } } })
      case 'POST /api/v1/sessions':
        return route.fulfill({ status: 201, json: { id: 's1' } })
      case 'GET /api/v1/me':
        return route.fulfill({ json: ME })
      case 'GET /api/v1/me/today':
        return route.fulfill({ json: script.today })
      case 'GET /api/v1/assistant/limite':
        return route.fulfill({ json: LIMIT })
      case 'GET /api/v1/threads': {
        const items = lastActivityAt === null ? [] : [{ id: THREAD_ID, last_activity_at: lastActivityAt, expires_at: lastActivityAt, has_pending_block: false }]
        return route.fulfill({ json: { items, next_cursor: null } })
      }
      case 'POST /api/v1/threads':
        return route.fulfill({ status: 201, json: { id: THREAD_ID } })
      case `GET /api/v1/threads/${THREAD_ID}`:
        return route.fulfill({ json: { id: THREAD_ID, messages, pending_block: null, last_block: null, last_turn: null } })
      case `POST /api/v1/threads/${THREAD_ID}/messages`: {
        const { turn_id: turnId, text } = request.postDataJSON() as Schemas['TurnRequest']
        const reply = script.replies[text]
        if (reply === undefined) return notFound()
        lastActivityAt = new Date().toISOString()
        messages.push(
          { role: 'person', at: lastActivityAt, segments: [{ t: 'txt', v: text }], block_ref: null },
          { role: 'assistant', at: lastActivityAt, segments: script.disagrees ? [{ t: 'txt', v: 'Autre chose.' }] : reply, block_ref: null },
        )
        const end: Schemas['TurnReply'] = { turn_id: turnId, segments: reply, action: null, mode: 'normal', back_at: null, served_by: 'factice', reduced_reason: null, remaining_today: null }
        // Le texte arrive en deux fois, puis la réponse : un flux comme celui de l'API, rendu d'un bloc.
        const body = [event('texte', { segments: reply.slice(0, 1) }), event('texte', { segments: reply }), event('fin', end)].join('')
        // Le `charset` que l'API ajoute (Starlette, pour tout `text/*`) : sans lui, Chromium rend à la passe un flux lu en Latin-1.
        return route.fulfill({ status: 200, contentType: 'text/event-stream; charset=utf-8', body })
      }
      default:
        return notFound()
    }
  })
}

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
