import type { BrowserContext } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { AUJOURDHUI } from '../aides/aujourdhui.ts'
import { chips, recapContent, type RecapLine } from '../parcours/today-popote.ts'
import { BUDGET } from '../parcours/today-world.ts'
import type { AssistantMode, Owner } from './proprietaire.ts'
import {
  ADVANCE_CENTS,
  ADVANCE_SENTENCE,
  CHIPS_SENTENCE,
  DINNER_QUESTION,
  DISH_QUESTION,
  EXPENSE_CENTS,
  EXPENSE_SENTENCE,
  FACTS_QUESTION,
  GOAL_QUESTION,
  GOALS_KCAL,
  GOALS_SENTENCE,
  HELP_QUESTION,
  INJECTED_DISH,
  MEAL_SENTENCE,
  NAVIGATION_SENTENCE,
} from './scenarios.ts'

type Schemas = components['schemas']
type Message = Schemas['ThreadMessage']
type Segment = Message['segments'][number]
type Today = Schemas['Today']
type Block = NonNullable<Schemas['Thread']['pending_block']>
type RecapBlock = Schemas['RecapBlock']
type MoneyContent = Schemas['MoneyContent']
type Advance = Schemas['Avance']

/** Ce que le routeur factice répond à chaque phrase, la journée qu'il rend, et ce en quoi il trahit l'écran (l'auto-contrôle). */
export interface FakeScript {
  today: Today
  replies: Record<string, Segment[]>
  /** Les phrases dont la réponse propose un écran. */
  actions: Record<string, Schemas['GoAction']>
  /** Les phrases dont la réponse pose un récapitulatif, et ses lignes. */
  recaps: Record<string, RecapLine[]>
  /** Les phrases dont la réponse pose une dépense ou une avance, et ce qu'elle a compris. */
  money: Record<string, { kind: 'depense' | 'avance'; content: MoneyContent }>
  /** Les phrases dont la réponse propose un réglage. */
  settings: Record<string, Schemas['SettingContent']>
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

const euros = (cents: number): Schemas['Montant'] => ({ amount_cents: cents, currency: 'EUR' })
// Les phrases que l'API écrit d'après le Budget (`popote-api`, `ia/gabarits_argent.py`), une espace insécable avant l'euro.
const MARKET: MoneyContent = {
  payer: { first_name: 'Sam', is_me: true },
  incurred_on: AUJOURDHUI.day,
  lines: [{ label: 'Marché', amount: euros(EXPENSE_CENTS) }],
  cash: true,
  place: 'marché',
  owed: euros(EXPENSE_CENTS),
  state: 'confirmed',
  deduct_month: '2026-12-01',
  transfer_before: euros(45000),
  transfer_after: euros(43000),
  carried: null,
  summary: [
    { t: 'txt', v: 'Si j’ai bien compris\u202f: ' },
    { t: 'gras', v: 'Marché' },
    { t: 'txt', v: ', 20\u00a0€. En liquide, payé par toi. ' },
    { t: 'gras', v: 'Le compte joint te doit 20\u00a0€.' },
    { t: 'txt', v: ' Je le retire de ton virement de décembre\u202f: 430\u00a0€ au lieu de 450\u00a0€.' },
  ],
}
const RESTAURANT: MoneyContent = {
  payer: { first_name: 'Léa', is_me: false },
  incurred_on: AUJOURDHUI.day,
  lines: [{ label: 'Restaurant', amount: euros(ADVANCE_CENTS) }],
  cash: false,
  place: null,
  owed: euros(ADVANCE_CENTS),
  state: 'pending_confirmation',
  deduct_month: null,
  transfer_before: null,
  transfer_after: null,
  carried: null,
  summary: [
    { t: 'txt', v: 'Si j’ai bien compris\u202f: ' },
    { t: 'gras', v: 'Restaurant' },
    { t: 'txt', v: ', 45\u00a0€, payé par Léa. ' },
    { t: 'gras', v: 'Le compte joint lui doit 45\u00a0€.' },
    { t: 'txt', v: ' Léa le confirmera dans son Budget.' },
  ],
}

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
    // La réponse reprend la phrase du bloc, montant compris : la voix ne doit pas la dire.
    [EXPENSE_SENTENCE]: MARKET.summary,
    [ADVANCE_SENTENCE]: RESTAURANT.summary,
    [GOALS_SENTENCE]: [{ t: 'txt', v: 'Je te propose ce réglage.' }],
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
  money: {
    [EXPENSE_SENTENCE]: { kind: 'depense', content: MARKET },
    [ADVANCE_SENTENCE]: { kind: 'depense', content: RESTAURANT },
  },
  settings: {
    [GOALS_SENTENCE]: {
      action: { kind: 'set_goals', energy_kcal: GOALS_KCAL, protein_g: 120, effective_from: '2026-11-14' },
      de: { energy_kcal: 2000, protein_g: 120 },
      a: { energy_kcal: GOALS_KCAL, protein_g: 120 },
      effet: null,
      summary: [
        { t: 'gras', v: 'Énergie\u202f: 2\u202f200 kcal' },
        { t: 'txt', v: ' au lieu de 2\u202f000, à partir de demain.' },
      ],
      can_validate: true,
    },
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
// Le palier payant coupé, puis l'assistant coupé, par le propriétaire (`ia_limite`, 0323) : ni l'un ni l'autre n'a d'heure de retour.
const LIMITS: Readonly<Record<AssistantMode, Schemas['AssistantLimit']>> = {
  normal: LIMIT,
  reduced: { ...LIMIT, mode: 'reduced', cause: 'off' },
  rest: { ...LIMIT, available: false, mode: 'rest', cause: 'off' },
}
const REDUCED_BY = 'Gemini gratuit'
const REDUCED_REMAINING = 12
// L'avis du mode réduit, tel que l'API le met en tête de la réponse (`popote-api`, `ia/mode_reduit.py`).
const REDUCED_NOTICE: Segment = { t: 'txt', v: `Je suis en mode réduit. Je réponds avec un autre modèle (${REDUCED_BY}) ; il me reste ${REDUCED_REMAINING} réponses d'ici minuit. ` }

/**
 * Le routeur factice : l'API de l'essai, jouée dans le navigateur (`context.route`), pour prouver les scénarios sans appeler un modèle.
 * Il accepte tout code, répond en flux la réponse écrite pour chaque phrase, garde le fil, le bloc, la saisie, les avances et les
 * objectifs qu'il note, que le scénario relit comme il relirait la base de l'essai. Une phrase ou un chemin qu'il ne connaît pas rend
 * une 404 : la garde la relève, le scénario échoue. Il rend les gestes du propriétaire, qu'il joue aussi.
 */
export async function routeFakeApi(context: BrowserContext, script: FakeScript): Promise<Owner> {
  const messages: Message[] = []
  let lastActivityAt: string | null = null
  let block: Block | null = null
  let entry: Entry | null = null
  const advances: Advance[] = []
  let goals = MY_GOALS
  let assistant: AssistantMode = 'normal'

  const proposal = (text: string, id: string): Block | null => {
    const frame = { id, version: 1, state: 'pending', can_validate: true, day: AUJOURDHUI.day, expires_at: `${AUJOURDHUI.day}T22:59:59Z`, recompose_reason: null } as const
    const lines = script.recaps[text]
    const money = script.money[text]
    const setting = script.settings[text]
    if (lines !== undefined) return recapBlock(lines, id, 1, 'pending')
    if (money !== undefined) return { ...frame, ...money }
    if (setting !== undefined) return { ...frame, kind: 'reglage', content: setting, can_validate: setting.can_validate }
    return null
  }

  const today = (): Today => {
    if (entry === null || entry.cancelled) return script.today
    const { meal_row, journey } = script.today
    const { id, total } = entry
    return {
      ...script.today,
      meal_row: { ...meal_row, state: 'eaten', last_entry: { id, version: 1, kind: 'meal', estimated: total.estimated, portions: 0 } },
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
    const cancelledAdvance = /^\/api\/v1\/budget\/advances\/([^/]+)\/cancellations$/.exec(path)
    if (request.method() === 'POST' && validated !== null) {
      const { version } = request.postDataJSON() as Schemas['BlockValidation']
      if (block?.id !== validated[1] || block.state !== 'pending' || block.version !== version || !block.can_validate) return problem(409, 'bloc_deja_traite')
      block = { ...block, version: version + 1, state: 'validated', can_validate: false }
      const json: Schemas['BlockValidated'] = { block, meal_entry: null, advance: null }
      if (block.kind === 'recapitulatif') json.meal_entry = noteMeal(block)
      if (block.kind === 'depense' || block.kind === 'avance') json.advance = noteAdvance(block.content)
      if (block.kind === 'reglage' && block.content.action.kind === 'set_goals') {
        const { energy_kcal, protein_g, effective_from } = block.content.action
        setGoals({ energy_kcal, protein_g, effective_from })
      }
      return route.fulfill({ json })
    }
    if (request.method() === 'POST' && cancelledAdvance !== null) {
      const advance = advances.find(({ id, state }) => id === cancelledAdvance[1] && state !== 'cancelled')
      if (advance === undefined) return notFound()
      Object.assign(advance, { state: 'cancelled', cancelled_at: new Date().toISOString(), version: advance.version + 1 })
      const json: Schemas['GesteSurLAvance'] = { advance, outcome: 'done' }
      return route.fulfill({ json })
    }
    if (request.method() === 'POST' && cancelled !== null) {
      if (entry?.id !== cancelled[1]) return notFound()
      entry.cancelled = true
      const json: Schemas['MealEntryCancelled'] = {
        entry: { id: entry.id, day: script.today.day, meal: 'dinner', kind: 'meal', version: 1, cancelled: true },
        restored_planned: true,
        lost_meals: [],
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
        return route.fulfill({ json: goals })
      // Popote au repos, l'accueil regarde s'il reste une habitude à noter sans elle (« + Dessert ») : aucune ici.
      case 'GET /api/v1/me/habits':
        return route.fulfill({ json: { items: [] } })
      case 'POST /api/v1/me/goal-changes': {
        const { energy_kcal, protein_g, effective_from } = request.postDataJSON() as Schemas['GoalChange']
        setGoals({ energy_kcal, protein_g, effective_from })
        const json: Schemas['GoalChangeRecorded'] = { effective_from, outcome: 'done', patch: { cards: {}, server_now: new Date().toISOString() } }
        return route.fulfill({ json })
      }
      case 'GET /api/v1/budget/advances': {
        const json: Schemas['AvancesDuMois'] = { advances: advances.flatMap(({ state, ...advance }) => (state === 'cancelled' ? [] : [ofTheMonth({ ...advance, state })])) }
        return route.fulfill({ json })
      }
      case 'GET /api/v1/me/settings':
        return route.fulfill({ json: SETTINGS })
      case 'GET /api/v1/household':
        return route.fulfill({ json: HOUSEHOLD })
      case 'GET /api/v1/assistant/limite':
        return route.fulfill({ json: LIMITS[assistant] })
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
        const answer = script.replies[text]
        if (answer === undefined) return notFound()
        const reply = assistant === 'reduced' ? [REDUCED_NOTICE, ...answer] : answer
        // Un bloc remplace le précédent, comme dans l'API.
        const proposed = proposal(text, crypto.randomUUID())
        if (proposed !== null) block = proposed
        lastActivityAt = new Date().toISOString()
        messages.push(
          { role: 'person', at: lastActivityAt, segments: [{ t: 'txt', v: text }], block_ref: null, action: null, turn_id: null },
          {
            role: 'assistant',
            at: lastActivityAt,
            segments: script.disagrees ? [{ t: 'txt', v: 'Autre chose.' }] : reply,
            block_ref: proposed === null ? null : { id: proposed.id, version: proposed.version },
            action: script.actions[text] ?? null,
            turn_id: turnId,
          },
        )
        const served: Pick<Schemas['TurnReply'], 'mode' | 'served_by' | 'reduced_reason' | 'remaining_today'> =
          assistant === 'reduced'
            ? { mode: 'reduced', served_by: REDUCED_BY, reduced_reason: 'off', remaining_today: REDUCED_REMAINING }
            : { mode: 'normal', served_by: 'factice', reduced_reason: null, remaining_today: null }
        const end: Schemas['TurnReply'] = { turn_id: turnId, segments: reply, action: script.actions[text] ?? null, back_at: null, ...served }
        // Le texte arrive en deux fois, puis la réponse : un flux comme celui de l'API, rendu d'un bloc.
        const body = [event('texte', { segments: reply.slice(0, 1) }), event('texte', { segments: reply }), event('fin', end)].join('')
        // Le `charset` que l'API ajoute (Starlette, pour tout `text/*`) : sans lui, Chromium rend à la passe un flux lu en Latin-1.
        return route.fulfill({ status: 200, contentType: 'text/event-stream; charset=utf-8', body })
      }
      default:
        return notFound()
    }
  })

  function noteMeal({ content }: RecapBlock): Schemas['MealEntryNoted'] | null {
    entry = script.forgets ? null : { id: crypto.randomUUID(), total: content.total, cancelled: false }
    if (entry === null) return null
    return {
      entry: { id: entry.id, day: script.today.day, meal: 'dinner', kind: 'meal', version: 1 },
      lines: [],
      lost_meals: [],
      release_offer: null,
      replacement_offers: [],
      pantry: { outcome: 'none', lines: [] },
      patch: { ...mealPatch(), outcome: 'done' },
    }
  }

  function noteAdvance({ payer, state, incurred_on, deduct_month, lines }: MoneyContent): Advance {
    const advance: Advance = {
      id: crypto.randomUUID(),
      cancelled_at: null,
      counted_month: `${incurred_on.slice(0, 7)}-01`,
      deduct_month,
      double_payment: false,
      incurred_on,
      // Des postes : le routeur factice ne note que des dépenses.
      lines: lines.map(({ label, amount }) => ({ label, amount, charge_id: null, kind: 'post' })),
      mode: 'deduct',
      payer,
      recurring: false,
      said_by: { first_name: 'Sam', is_me: true },
      state,
      total: euros(lines.reduce((sum, { amount }) => sum + amount.amount_cents, 0)),
      version: 1,
    }
    advances.push(advance)
    return advance
  }

  // Un objectif posé remplace celui qui attendait ; remis à celui du jour, plus rien n'attend.
  function setGoals(goal: Schemas['DatedGoal']) {
    const { current } = goals
    const unchanged = current !== null && current.energy_kcal === goal.energy_kcal && current.protein_g === goal.protein_g
    goals = { ...goals, pending: unchanged ? null : goal, latest: unchanged ? current : goal }
  }

  return {
    async switchAssistant(mode) {
      assistant = mode
    },
  }
}

/** Une avance que le Budget liste (une annulée n'y est plus) : c'est une dépense quand elle ne porte que sur des postes. */
function ofTheMonth({ id, total, incurred_on, lines, payer, recurring, state, version }: Advance & { state: Schemas['AvanceDuMois']['state'] }): Schemas['AvanceDuMois'] {
  const kind = lines.every((line) => line.kind === 'post') ? 'expense' : 'advance'
  return { id, amount: total, can_cancel: true, incurred_on, kind, label: lines.map(({ label }) => label).join(', '), payer, recurring, state, version }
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
