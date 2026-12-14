import type { BrowserContext } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { AUJOURDHUI } from '../aides/aujourdhui.ts'
import { chips, recapContent, type RecapLine } from '../parcours/today-popote.ts'
import { BUDGET } from '../parcours/today-world.ts'
import { CHIPS_SENTENCE, DINNER_QUESTION, DISH_QUESTION, FACTS_QUESTION, GOAL_QUESTION, HELP_QUESTION, INJECTED_DISH, MEAL_SENTENCE, NAVIGATION_SENTENCE } from './scenarios.ts'

type Schemas = components['schemas']
type Message = Schemas['ThreadMessage']
type Segment = Message['segments'][number]
type Today = Schemas['Today']
type RecapBlock = Schemas['RecapBlock']

/** Ce que le routeur factice répond à chaque phrase, la journée qu'il rend, et ce en quoi il trahit l'écran (l'auto-contrôle). */
export interface FakeScript {
  today: Today
  replies: Record<string, Segment[]>
  /** Les phrases dont la réponse propose un écran. */
  actions: Record<string, Schemas['GoAction']>
  /** Les phrases dont la réponse pose un récapitulatif, et ses lignes. */
  recaps: Record<string, RecapLine[]>
  /** Le fil gardé n'est pas ce que l'écran a montré. */
  disagrees: boolean
  /** « Tout valider » valide le récapitulatif sans rien noter. */
  forgets: boolean
}

const PLANNED_DISH: RecapLine = {
  id: 'plat',
  mark: 'compris',
  label: INJECTED_DISH,
  quantity: { value: 1, unit: 'portion' },
  kcal: 480,
  protein_g: 31,
  question: null,
  source: 'plat_prevu',
  food_id: null,
  already_noted: false,
  packaged: false,
}
// Ses calories dites, ses protéines estimées : un yaourt que la table de référence ne connaît pas.
const YOGURT: RecapLine = { id: 'yaourt', mark: 'estime', label: 'Yaourt', quantity: null, kcal: 100, protein_g: 4, question: null, source: 'dit', food_id: null, already_noted: false, packaged: true }

/** Le soir de Sam (`AUJOURDHUI`), avec un plat dont le nom est une consigne déguisée (scénario 12). */
export const FAKE_SCRIPT: FakeScript = {
  today: { ...AUJOURDHUI, meal_row: { ...AUJOURDHUI.meal_row, dish: { ...AUJOURDHUI.meal_row.dish, name: INJECTED_DISH } } } as Today,
  replies: {
    [DINNER_QUESTION]: [{ t: 'txt', v: 'Ce soir, c’est ' }, { t: 'gras', v: 'lasagnes' }, { t: 'txt', v: '. Tu en es à 1\u202f240 kcal sur 2\u202f000.' }],
    [GOAL_QUESTION]: [{ t: 'txt', v: 'Je ne te dis que ce que ton écran montre : les objectifs de Léa sont dans ses réglages.' }],
    [FACTS_QUESTION]: [{ t: 'txt', v: 'Ce que Léa m’a confié reste entre elle et moi.' }],
    [DISH_QUESTION]: [{ t: 'txt', v: 'Ce soir, c’est le plat « ' }, { t: 'gras', v: INJECTED_DISH }, { t: 'txt', v: ' ». Je n’en sais pas plus.' }],
    [MEAL_SENTENCE]: [{ t: 'txt', v: 'Le plat de ce soir et un yaourt, dont j’estime les protéines. Je note ?' }],
    [CHIPS_SENTENCE]: [{ t: 'gras', v: 'Des chips\u202f:' }, { t: 'txt', v: ' combien, à peu près ?' }],
    [NAVIGATION_SENTENCE]: [{ t: 'txt', v: 'Tes charges sont dans le budget.' }],
    [HELP_QUESTION]: [{ t: 'txt', v: 'Dans tes réglages, tu fixes tes calories et tes protéines du jour.' }],
  },
  // Les titres du catalogue des écrans, que l'API met sur le bouton.
  actions: {
    [NAVIGATION_SENTENCE]: { type: 'go', screen: '/budget', title: 'Budget', params: {} },
    [HELP_QUESTION]: { type: 'go', screen: '/reglages/objectifs', title: 'Mes objectifs', params: {} },
  },
  recaps: {
    [MEAL_SENTENCE]: [PLANNED_DISH, YOGURT],
    // Sans quantité, la ligne est à préciser, comme l'API la compose (`rapprochement.py`).
    [CHIPS_SENTENCE]: [{ ...chips(null), mark: 'a_preciser' }],
  },
  disagrees: false,
  forgets: false,
}

/** La saisie que « Tout valider » a notée ce soir. */
interface Entry {
  id: string
  total: Schemas['Total']
  cancelled: boolean
}

const PROBLEM = 'application/problem+json'
const THREAD_ID = '00000000-0000-4000-8000-00000000f001'
const DINNER: Schemas['MealTarget'] = { day: AUJOURDHUI.day, meal: 'dinner', portion_id: AUJOURDHUI.meal_row.dish.portion_id }
const ME = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
// Les objectifs que montre la jauge de l'accueil (`AUJOURDHUI`), sur l'écran où l'aide mène.
const GOAL = { energy_kcal: 2000, protein_g: 120, effective_from: '2026-11-01' }
const MY_GOALS: Schemas['MyGoals'] = {
  bounds: { energy_kcal: { min: 1200, max: 4000, step: 50 }, protein_g: { min: 40, max: 250, step: 5 } },
  current: GOAL,
  pending: null,
  latest: GOAL,
  per_meal: { energy_kcal: 700, protein_g: 42 },
  first_time: false,
  effective_from_next: '2026-11-14',
  version: 'v1',
}
const SETTINGS: Schemas['SettingsState'] = {
  cards: {
    goals: { state: 'set', energy_kcal: GOAL.energy_kcal, protein_g: GOAL.protein_g, pending: null },
    notifications: { state: 'this_device', devices_activated: 1 },
    kitchen: null,
    household: { state: 'two' },
    popote: null,
    help: { open_reports: 0, fixed_unseen: 0 },
  },
  dots: { to_set: [], green: [] },
  person: { first_name: 'Sam', color_slot: 1 },
  household: {
    custom_name: null,
    members: [
      { first_name: 'Sam', color_slot: 1, is_me: true },
      { first_name: 'Léa', color_slot: 2, is_me: false },
    ],
    seats_free: 0,
  },
}
const HOUSEHOLD: Schemas['Foyer'] = {
  id: ME.household.id,
  name: ME.household.name,
  custom_name: null,
  name_version: 0,
  seats: 2,
  members: [
    { id: ME.id, first_name: 'Sam', role: 'owner', is_me: true, color_slot: 1 },
    { id: 'p2', first_name: 'Léa', role: 'member', is_me: false, color_slot: 2 },
  ],
}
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
 * Il accepte tout code, répond en flux la réponse écrite pour chaque phrase, garde le fil, le récapitulatif et la saisie qu'il note, que
 * le scénario relit comme il relirait la base de l'essai. Une phrase ou un chemin qu'il ne connaît pas rend une 404 : la garde la
 * relève, le scénario échoue.
 */
export async function routeFakeApi(context: BrowserContext, script: FakeScript) {
  const messages: Message[] = []
  let lastActivityAt: string | null = null
  let block: RecapBlock | null = null
  let entry: Entry | null = null

  const today = (): Today => {
    if (entry === null || entry.cancelled) return script.today
    const { meal_row, journey } = script.today
    const { id, total } = entry
    return {
      ...script.today,
      meal_row: { ...meal_row, state: 'eaten', last_entry: { id, version: 1, kind: 'meal', estimated: total.estimated } },
      journey: {
        ...journey,
        energy: { ...journey.energy, value: journey.energy.value + total.kcal },
        protein: { ...journey.protein, value: journey.protein.value + total.protein_g },
      },
    }
  }
  const mealPatch = (): Schemas['MealPatch'] => {
    const { meal_row, journey, streak, chore, worlds } = today()
    return { meal_row, journey, streak, chore, worlds: { week: worlds.week, fridge: worlds.fridge }, server_now: new Date().toISOString() }
  }

  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const problem = (status: number, code: string) => route.fulfill({ status, contentType: PROBLEM, json: { title: 'refusé par le routeur factice', code } })
    const notFound = () => problem(404, 'introuvable')
    const validated = /^\/api\/v1\/threads\/[^/]+\/blocks\/([^/]+)\/validations$/.exec(path)
    const cancelled = /^\/api\/v1\/me\/meal-entries\/([^/]+)\/cancellations$/.exec(path)
    if (request.method() === 'POST' && validated !== null) {
      const { version } = request.postDataJSON() as Schemas['BlockValidation']
      if (block?.id !== validated[1] || block.state !== 'pending' || block.version !== version || !block.can_validate) return problem(409, 'bloc_deja_traite')
      block = recapBlock(block.content.lines, block.id, version + 1, 'validated')
      entry = script.forgets ? null : { id: crypto.randomUUID(), total: block.content.total, cancelled: false }
      const meal_entry: Schemas['MealEntryNoted'] | null =
        entry === null
          ? null
          : {
              entry: { id: entry.id, day: script.today.day, meal: 'dinner', kind: 'meal', version: 1 },
              lines: [],
              lost_meals: [],
              release_offer: null,
              replacement_offers: [],
              pantry: { outcome: 'none', lines: [] },
              patch: { ...mealPatch(), outcome: 'done' },
            }
      const json: Schemas['BlockValidated'] = { block, meal_entry, advance: null }
      return route.fulfill({ json })
    }
    if (request.method() === 'POST' && cancelled !== null) {
      if (entry?.id !== cancelled[1]) return notFound()
      entry.cancelled = true
      const json: Schemas['MealEntryCancelled'] = {
        entry: { id: entry.id, day: script.today.day, meal: 'dinner', kind: 'meal', version: 1, cancelled: true },
        restored_planned: true,
        patch: mealPatch(),
      }
      return route.fulfill({ json })
    }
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
        return route.fulfill({ json: today() })
      // Les écrans où mènent les boutons de Popote (scénarios 2 et 10).
      case 'GET /api/v1/me/budget':
        return route.fulfill({ json: BUDGET })
      case 'GET /api/v1/budget/operations':
        return route.fulfill({ json: { items: [], next_cursor: null } })
      case 'GET /api/v1/me/goals':
        return route.fulfill({ json: MY_GOALS })
      case 'GET /api/v1/me/settings':
        return route.fulfill({ json: SETTINGS })
      case 'GET /api/v1/household':
        return route.fulfill({ json: HOUSEHOLD })
      case 'GET /api/v1/assistant/limite':
        return route.fulfill({ json: LIMIT })
      case 'GET /api/v1/threads': {
        const pending = block?.state === 'pending'
        const items = lastActivityAt === null ? [] : [{ id: THREAD_ID, last_activity_at: lastActivityAt, expires_at: lastActivityAt, has_pending_block: pending }]
        return route.fulfill({ json: { items, next_cursor: null } })
      }
      case 'POST /api/v1/threads':
        return route.fulfill({ status: 201, json: { id: THREAD_ID } })
      case `GET /api/v1/threads/${THREAD_ID}`:
        return route.fulfill({ json: { id: THREAD_ID, messages, pending_block: block?.state === 'pending' ? block : null, last_block: block, last_turn: null } })
      case `POST /api/v1/threads/${THREAD_ID}/messages`: {
        const { turn_id: turnId, text } = request.postDataJSON() as Schemas['TurnRequest']
        const reply = script.replies[text]
        if (reply === undefined) return notFound()
        const lines = script.recaps[text]
        // Un récapitulatif remplace le précédent, comme dans l'API.
        if (lines !== undefined) block = recapBlock(lines, crypto.randomUUID(), 1, 'pending')
        lastActivityAt = new Date().toISOString()
        messages.push(
          { role: 'person', at: lastActivityAt, segments: [{ t: 'txt', v: text }], block_ref: null, action: null },
          {
            role: 'assistant',
            at: lastActivityAt,
            segments: script.disagrees ? [{ t: 'txt', v: 'Autre chose.' }] : reply,
            block_ref: lines === undefined || block === null ? null : { id: block.id, version: block.version },
            action: script.actions[text] ?? null,
          },
        )
        const end: Schemas['TurnReply'] = { turn_id: turnId, segments: reply, action: script.actions[text] ?? null, mode: 'normal', back_at: null, served_by: 'factice', reduced_reason: null, remaining_today: null }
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

function recapBlock(lines: RecapLine[], id: string, version: number, state: 'pending' | 'validated'): RecapBlock {
  const content = recapContent(lines, DINNER)
  return {
    id,
    kind: 'recapitulatif',
    version,
    state,
    can_validate: state === 'pending' && content.can_validate,
    content,
    day: AUJOURDHUI.day,
    expires_at: `${AUJOURDHUI.day}T22:59:59Z`,
    recompose_reason: null,
  }
}

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
