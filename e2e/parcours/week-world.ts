import type { BrowserContext, Request, Route } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { AUJOURDHUI } from '../aides/aujourdhui.ts'
import { CURRY as CURRY_SHEET, FRIGO } from '../aides/frigo.ts'
import { QUIET_POPOTE } from '../aides/popote.ts'

/*
 * Le monde des scénarios « Semaine et frigo » (spec § 17) : une seule API simulée, avec son état, que partagent les
 * navigateurs de Sam et de Léa ; ce que l'un écrit, l'autre le lit à sa requête suivante. Le monde garde une case par repas et par
 * personne, et les parts du foyer ; la semaine, le rattrapage et le détail d'un jour se déduisent de ces cases, comme côté serveur.
 * Ce que seul le serveur décide (où le placement pose les parts, la fin d'une part jamais mangée, le jugement d'un jour contre ses
 * objectifs) est donné tel quel : popote-api le prouve (critères 2, 7 et 10). Les réponses suivent `src/api/schema.d.ts`, et les
 * schémas de côté du jour et du bilan tant que leurs routes ne sont pas dans le contrat.
 */

type Schemas = components['schemas']
type Day = components['schemas']['Day']
type DayLine = components['schemas']['DayLine']
type Review = components['schemas']['Review']
type Meal = 'lunch' | 'dinner'
type Slot = Schemas['MealSlot']
type Plan = NonNullable<Slot['plan']>
type PortionPlan = Schemas['PortionPlan']
type Bubble = Schemas['Week']['bubble']
type PlannedOn = Schemas['PlannedOn']
type Block = 'lunch' | 'dinner' | 'rest'
type Fate = Schemas['PortionFateAnswer']['fate']

export const SAM = '00000000-0000-4000-8000-0000000000a1'
export const LEA = '00000000-0000-4000-8000-0000000000a2'
const PEOPLE: Schemas['Member'][] = [
  { person_id: SAM, first_name: 'Sam', color_slot: 1 },
  { person_id: LEA, first_name: 'Léa', color_slot: 2 },
]
const HOUSEHOLD = { id: 'f1', name: 'Foyer de Sam et Léa' }
const THREAD = '00000000-0000-4000-8000-0000000000f1'
const ME: Record<string, object> = { [SAM]: { id: SAM, email: 'sam@exemple.fr', display_name: 'Sam', household: HOUSEHOLD }, [LEA]: { id: LEA, email: 'lea@exemple.fr', display_name: 'Léa', household: HOUSEHOLD } }

export const DISHES = {
  lasagnes: { dish_id: '00000000-0000-4000-8000-0000000000d1', short_name: 'lasagnes', image_id: null },
  gratin: { dish_id: '00000000-0000-4000-8000-0000000000d2', short_name: 'gratin', image_id: null },
  curry: { dish_id: '00000000-0000-4000-8000-0000000000d3', short_name: 'curry', image_id: null },
  chili: { dish_id: '00000000-0000-4000-8000-0000000000d4', short_name: 'chili', image_id: null },
} satisfies Record<string, Schemas['SlotDish']>
type DishName = keyof typeof DISHES

interface Portion {
  portion_id: string
  dish: DishName
  place: 'fridge' | 'freezer'
  /** Le jour où elle a été cuisinée : aucun repas d'avant ne la prend. */
  cooked_on: string
  /** Le dernier jour où la part se mange. */
  due_on: string
  /** Le jour où elle est sortie du congélateur ; `null` si elle n'y a jamais été, ou y est encore. */
  taken_out_on: string | null
  eaten: boolean
}

/** Ce que l'un a mangé d'une part prévue pour l'autre : la bulle 1 de l'autre le dit tant qu'il ne l'a pas lu ni rempli ce repas. */
interface TakenNotice {
  id: string
  person: string
  taker: string
  dish: DishName
  day: string
  meal: Meal
  read: boolean
}

export const addDays = (day: string, offset: number) => new Date(Date.parse(`${day}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10)
const key = (day: string, meal: Meal, person: string) => `${day}|${meal}|${person}`
/** Le jour de cuisson d'un plat, d'une carte : celui de sa plus ancienne part. */
const oldestCooking = (portions: readonly Portion[]) => portions.map(({ cooked_on }) => cooked_on).sort()[0] ?? null
const NOTED: Slot['state'][] = ['eaten', 'eaten_other', 'nothing_eaten']
// Les plats dont la recette dit « ne se congèle pas » (§ 4.2).
const NOT_FREEZABLE: ReadonlySet<DishName> = new Set(['gratin'])
// Congelée, une part se mange dans les 90 jours (§ 4.4).
const FROZEN_DAYS = 90
// Une part sortie du congélateur se mange jusqu'au surlendemain de sa sortie (§ 4.6) : la règle du monde, pas celle du serveur.
const TAKEN_OUT_DAYS = 2
const problem = (status: number, code: string, extra: object = {}) => ({
  status,
  contentType: 'application/problem+json',
  json: { type: `https://notre-popote.fr/problemes/${code}`, title: code, status, code, detail: code, instance: 'req-1', ...extra },
})

/** Ce qu'une requête a écrit : son chemin sans `/api/v1`, sa clé d'idempotence, son `If-Match`, son corps. */
export interface Sent {
  path: string
  key: string | null
  ifMatch: string | null
  body: unknown
}

export interface WeekWorldOptions {
  /** Le jour du serveur (Paris). */
  today: string
  /** L'heure du serveur, UTC. */
  serverNow: string
}

/** Ce que change `PATCH /meal-lines/{id}` : la quantité (ici en grammes), ou les vraies valeurs. */
type LineChange = { quantity?: { amount: number }; values?: Schemas['LineValues'] }

export class WeekWorld {
  readonly today: string
  readonly serverNow: string
  readonly sent: Sent[] = []
  /** Les parts neuves que la bulle 2 propose de placer ; le placement écrit les rend placées. */
  fresh = 0
  /** Une bulle que le serveur donnerait avant les autres (la bulle 3), tant qu'aucune écriture ne la règle. */
  priorityBubble: Bubble | null = null
  /** Les membres qui n'ont jamais dit quels repas remplir : Popote remplit leurs soirs (critère 56). */
  defaultsFor: Schemas['DefaultMember'][] = []
  /** Les membres du foyer que le serveur rend ; un test peut y changer un prénom. */
  readonly people: Schemas['Member'][] = PEOPLE.map((member) => ({ ...member }))
  /** L'objectif de chacun ; `null`, sans objectif. */
  readonly goals = new Map<string, Schemas['DayGoal'] | null>(PEOPLE.map(({ person_id }) => [person_id, { energy_kcal: 2400, protein_g: 160 }]))
  /** Ce que le serveur juge du bilan d'un membre, à la place de celui des critères 9 et 10. */
  readonly reviews = new Map<string, Partial<Review>>()
  private readonly slots = new Map<string, Slot>()
  private readonly portions: Portion[] = []
  private readonly lines = new Map<string, { day: string; person: string; block: Block; line: DayLine }>()
  private readonly notices: TakenNotice[] = []
  /** Les jours que chacun ne note pas (« Je ne note pas ce jour »), par `personne|jour`. */
  private readonly marks = new Set<string>()
  /** Les parts prévues sur un repas noté « autre chose », qui attendent leur devenir (§ 4.4) : liées à ce repas, jamais libres. */
  private readonly awaiting = new Map<string, { day: string; meal: Meal; person: string }>()
  /** Les identifiants des réponses déjà reçues à « Et ta part ? » : le même renvoyé ne refait rien. */
  private readonly fateAnswers = new Set<string>()
  private fillMeals: Schemas['FillMeals'] | null = null
  /** Le fil du jour de chacun, une fois Popote ouverte : l'écran le relit après chaque tour, il garde la phrase et la réponse. */
  private readonly threads = new Map<string, Schemas['ThreadMessage'][]>()

  constructor({ today, serverNow }: WeekWorldOptions) {
    this.today = today
    this.serverNow = serverNow
  }

  day(offset: number) {
    return addDays(this.today, offset)
  }

  /** `count` parts de `dish` au frigo ou au congélateur, cuisinées le `cooked_on` (hier, par défaut), à manger jusqu'à `due_on` ; rend leurs identifiants. */
  stock(dish: DishName, count: number, place: Portion['place'], due_on: string, cooked_on = this.day(-1)) {
    return Array.from({ length: count }, () => {
      const portion_id = `00000000-0000-4000-8000-${String(this.portions.length + 1).padStart(12, '0')}`
      this.portions.push({ portion_id, dish, place, cooked_on, due_on, taken_out_on: null, eaten: false })
      return portion_id
    })
  }

  /** Pose une part libre de `dish` à chaque personne de `people` pour ce repas. */
  plan(day: string, meal: Meal, dish: DishName, people: readonly string[] = [SAM, LEA]) {
    for (const person of people) {
      const portion = this.freePortions(dish)[0]
      if (portion === undefined) throw new Error(`plus de part libre de ${dish}`)
      this.write(day, meal, person, { state: 'planned', plan: this.portionPlan(portion) })
    }
  }

  /** Ce repas, `people` ont dit « Resto », ou ce qu'ils mangeront ailleurs. */
  planOther(day: string, meal: Meal, label: string, people: readonly string[] = [SAM, LEA]) {
    for (const person of people) this.write(day, meal, person, { state: 'planned', plan: { kind: 'other', label } })
  }

  /** Ce repas, `person` n'est pas là. */
  away(day: string, meal: Meal, person: string) {
    this.write(day, meal, person, { state: 'away', plan: null })
  }

  /** Chaque repas passé encore vide est noté « rien » : la semaine n'a rien à rattraper que ce que le scénario y a posé. */
  noteThePast() {
    for (let day = this.day(-7); day <= this.today; day = addDays(day, 1)) {
      for (const meal of ['lunch', 'dinner'] as const) {
        for (const { person_id } of this.people) {
          if (this.passed(day, meal) && !this.slots.has(key(day, meal, person_id))) this.write(day, meal, person_id, { state: 'nothing_eaten', plan: null })
        }
      }
    }
  }

  /** Cette part est sortie du congélateur ce jour-là : elle est au frigo, et ne se recongèle plus. */
  takeOut(portionId: string, day: string) {
    Object.assign(this.portion(portionId), { place: 'fridge', taken_out_on: day, due_on: addDays(day, TAKEN_OUT_DAYS) })
  }

  /**
   * Ce que Popote note quand `person` lui dit « Autre chose : `label` » sur ce repas, qui prévoyait une part : le repas est noté, la part
   * attend son devenir (§ 4.4). L'assistant ne le choisit jamais à sa place : ce qu'il écrit est prouvé par popote-api.
   */
  ateOther(day: string, meal: Meal, person: string, label: string) {
    const { plan } = this.slot(day, meal, person)
    if (plan?.kind !== 'portion') throw new Error(`aucune part prévue ${day} ${meal}`)
    this.awaiting.set(plan.portion_id, { day, meal, person })
    this.write(day, meal, person, { state: 'eaten_other', plan: { kind: 'other', label } })
  }

  /** La part telle que la verrait le serveur. */
  find(portionId: string): Readonly<Portion> {
    return this.portion(portionId)
  }

  /** Une ligne notée dans le détail du jour d'une personne. */
  note(day: string, person: string, block: Block, line: DayLine) {
    this.lines.set(line.line_id, { day, person, block, line })
  }

  slot(day: string, meal: Meal, person: string): Slot {
    return this.slots.get(key(day, meal, person)) ?? { person_id: person, version: 0, state: 'nothing_planned', plan: null, needs_noting: false, set_by: null, skipped: false }
  }

  freePortions(dish: DishName) {
    const taken = new Set([...this.slots.values()].flatMap((slot) => (slot.state === 'planned' && slot.plan?.kind === 'portion' ? [slot.plan.portion_id] : [])))
    return this.portions.filter(
      (portion) => portion.dish === dish && !portion.eaten && !taken.has(portion.portion_id) && !this.awaiting.has(portion.portion_id) && portion.due_on >= this.today,
    )
  }

  /** Branche ce monde sur le navigateur de `person` : toute requête de l'API passe par lui. */
  async connect(context: BrowserContext, person: string) {
    await context.route('**/api/**', (route) => this.serve(route, person))
  }

  private write(day: string, meal: Meal, person: string, change: Pick<Slot, 'state' | 'plan'> & Partial<Pick<Slot, 'skipped'>>) {
    const before = this.slot(day, meal, person)
    this.slots.set(key(day, meal, person), { ...before, skipped: false, ...change, version: before.version + 1, set_by: change.plan === null ? null : SAM })
  }

  private portionPlan(portion: Portion): PortionPlan {
    const dish = DISHES[portion.dish]
    return { kind: 'portion', dish, portion_id: portion.portion_id, for_person_id: null, label: dish.short_name }
  }

  private portion(portionId: string) {
    const portion = this.portions.find((one) => one.portion_id === portionId)
    if (portion === undefined) throw new Error(`part inconnue ${portionId}`)
    return portion
  }

  private passed(day: string, meal: Meal) {
    if (day !== this.today) return day < this.today
    // Un midi est passé à 15 h, heure de Paris (spec § 4.4) ; un soir, à minuit.
    return meal === 'lunch' && new Date(this.serverNow).getUTCHours() + 1 >= 15
  }

  private needsNoting(day: string, meal: Meal, slot: Slot) {
    return this.passed(day, meal) && day >= this.day(-7) && !slot.skipped && !this.marked(slot.person_id, day) && !NOTED.includes(slot.state)
  }

  private marked(person: string, day: string) {
    return this.marks.has(`${person}|${day}`)
  }

  private shownSlot(day: string, meal: Meal, person: string): Slot {
    const slot = this.slot(day, meal, person)
    return { ...slot, needs_noting: this.needsNoting(day, meal, slot) }
  }

  /** Les cartes d'un repas : une par plan identique, avec ses convives ; une part du congélateur porte le jour où la sortir. */
  private cards(day: string, meal: Meal, slots: Slot[]): Schemas['WeekMeal']['cards'] {
    const groups = new Map<string, { plan: Plan; people: string[] }>()
    for (const slot of slots) {
      if (slot.plan === null || !['planned', 'eaten', 'eaten_other'].includes(slot.state)) continue
      const id = slot.plan.kind === 'portion' ? slot.plan.dish.dish_id : `autre:${slot.plan.label}`
      const group = groups.get(id) ?? { plan: slot.plan, people: [] }
      group.people.push(slot.person_id)
      groups.set(id, group)
    }
    return [...groups.values()].map(({ plan, people }) => {
      if (plan.kind === 'other') return { kind: 'other', text: plan.label, person_ids: people, label: null }
      const frozen = this.portion(plan.portion_id).place === 'freezer' && !this.passed(day, meal)
      return { kind: 'portion', dish_id: plan.dish.dish_id, person_ids: people, from_other: [], label: frozen ? { code: 'to_take_out', day: addDays(day, -1) } : null }
    })
  }

  /** Les jours de `person` : une marque « je ne note pas ce jour » n'est jamais rendue pour l'autre membre. */
  private weekDays(person: string, from: number, to: number): Schemas['WeekDay'][] {
    return Array.from({ length: to - from + 1 }, (_, index) => {
      const day = this.day(from + index)
      const meals = (['lunch', 'dinner'] as const).map((meal) => {
        const slots = this.people.map(({ person_id }) => this.shownSlot(day, meal, person_id))
        return { meal, passed: this.passed(day, meal), slots, cards: this.cards(day, meal, slots) }
      })
      return { day, editable: day >= this.day(-7), marked: this.marked(person, day), meals }
    })
  }

  private uncaught(person: string) {
    return this.weekDays(person, -7, 0).flatMap(({ day, meals }) =>
      meals.flatMap(({ meal, slots }) => (slots.find((slot) => slot.person_id === person)?.needs_noting ? [{ day, meal }] : [])),
    )
  }

  /**
   * La bulle du serveur (§ 5, par priorité) : une part que l'autre a mangée, les parts neuves, la bulle 3 si elle est posée, les repas pas
   * notés, puis le premier repas vide.
   */
  private bubble(person: string): Bubble {
    const taken = this.partTaken(person)
    if (taken !== null) return taken
    if (this.fresh > 0) return { kind: 'fresh_portions', count: this.fresh }
    if (this.priorityBubble !== null) return this.priorityBubble
    const uncaught = this.uncaught(person)
    if (uncaught.length > 0) return { kind: 'uncaught_meals', count: uncaught.length, oldest_day: uncaught[0]!.day, newest_day: uncaught.at(-1)!.day }
    const ahead = this.weekDays(person, 0, 6).flatMap(({ day, meals }) =>
      meals.filter(({ passed }) => !passed).map(({ meal, slots }) => ({ day, meal, slot: slots.find((slot) => slot.person_id === person)! })),
    )
    const empty = ahead.find(({ slot }) => slot.state === 'nothing_planned')
    const next = ahead.find(({ slot }) => slot.state === 'planned' && slot.plan !== null)
    const nextPlanned = next === undefined ? null : { day: next.day, meal: next.meal, plan: next.slot.plan! }
    if (empty !== undefined) return { kind: 'empty_meal_ahead', empty: { day: empty.day, meal: empty.meal }, next_planned: nextPlanned }
    return { kind: 'all_set', next: nextPlanned, covered_until: null }
  }

  /**
   * La bulle 1 : les avis pas lus dont le repas est encore vide, et un remplacement pour le premier d'entre eux, du même plat d'abord.
   * Remplir ce repas ou lire les avis la fait passer.
   */
  private partTaken(person: string): Schemas['PartTaken'] | null {
    const open = this.notices
      .filter((notice) => notice.person === person && !notice.read && this.slot(notice.day, notice.meal, person).state === 'nothing_planned')
      .sort((one, other) => `${one.day}${one.meal === 'lunch' ? 0 : 1}`.localeCompare(`${other.day}${other.meal === 'lunch' ? 0 : 1}`))
    const [first] = open
    if (first === undefined) return null
    const part = this.replacementFor(first.dish, new Set())
    return {
      kind: 'part_taken',
      taker_first_name: this.people.find(({ person_id }) => person_id === first.taker)!.first_name,
      dish_short_name: DISHES[first.dish].short_name,
      lost_meals: open.map(({ day, meal }) => ({ day, meal })),
      ids: open.map(({ id }) => id),
      replacement: part === undefined ? null : { dish_id: DISHES[part.dish].dish_id, short_name: DISHES[part.dish].short_name, portion_id: part.portion_id, portion_version: 1 },
    }
  }

  /** Une part libre et bonne pour remplacer une part de `dish` : du même plat d'abord, puis d'un autre ; jamais une de `offered`. */
  private replacementFor(dish: DishName, offered: ReadonlySet<string>) {
    const names = [dish, ...(Object.keys(DISHES) as DishName[]).filter((name) => name !== dish)]
    return names.flatMap((name) => this.freePortions(name)).find((portion) => !offered.has(portion.portion_id))
  }

  /**
   * « Et ta part ? » (§ 4.4, § 8) : la première part de `person` qui attend son devenir. « Au congélateur » est éteint, avec sa raison,
   * pour une part déjà sortie du congélateur ou d'une recette qui ne se congèle pas ; la règle des 2 jours après la cuisson est du serveur.
   */
  private askFate(person: string): Schemas['AskFate'] | null {
    for (const [portionId, { day, meal, person: owner }] of this.awaiting) {
      if (owner !== person) continue
      const portion = this.portion(portionId)
      const refusal = portion.taken_out_on !== null ? 'taken_out' : NOT_FREEZABLE.has(portion.dish) ? 'not_freezable' : null
      const { dish_id, short_name } = DISHES[portion.dish]
      return {
        kind: 'ask_fate',
        dish_id,
        dish_short_name: short_name,
        freeze: refusal === null ? 'yes' : 'no',
        freeze_refusal: refusal,
        meal: { day, meal },
        noted: 'eaten_other',
        person_id: person,
        portion_ids: [portionId],
        portion_version: 1,
      }
    }
    return null
  }

  /**
   * La réponse à « Et ta part ? » (§ 4.4), donnée par `person` pour la part de `owner` qui l'attend : « Au frigo » la libère sans toucher sa date, et propose ce soir
   * s'il est vide (le serveur cherche le prochain repas vide ; ces scénarios n'ont que ce soir) ; « Au congélateur » lui donne 90 jours ;
   * « À la poubelle » la jette.
   */
  private answerFate(portionId: string, owner: string, fate: Fate, person: string): Schemas['PortionFateDone'] {
    this.awaiting.delete(portionId)
    const portion = this.portion(portionId)
    let offer: Schemas['MealOffer'] | null = null
    if (fate === 'trash') portion.eaten = true
    else if (fate === 'freezer') Object.assign(portion, { place: 'freezer', due_on: this.day(FROZEN_DAYS) })
    else {
      const tonight = this.slot(this.today, 'dinner', owner)
      if (tonight.state === 'nothing_planned' && portion.due_on >= this.today) offer = { day: this.today, meal: 'dinner', person_id: owner, portion_id: portionId, slot_version: tonight.version }
    }
    return { outcome: 'done', offer, week_patch: this.weekPatch(person) }
  }

  /** Le repas à venir ou passé qui prévoit cette part, et la version de sa case. */
  private plannedOn(portionId: string): PlannedOn | null {
    for (const [slotKey, slot] of this.slots) {
      if (slot.state !== 'planned' || slot.plan?.kind !== 'portion' || slot.plan.portion_id !== portionId) continue
      const [day, meal] = slotKey.split('|') as [string, Meal]
      return { day, meal, person_id: slot.person_id, slot_version: slot.version }
    }
    return null
  }

  private validUntil() {
    return `${this.today}T23:00:00Z`
  }

  week(person: string): Schemas['Week'] {
    const { today, serverNow } = this
    return { today, server_now: serverNow, valid_until: this.validUntil(), me: person, people: this.people, days: this.weekDays(person, -7, 6), bubble: this.bubble(person), fresh: { count: this.fresh, cursor: this.fresh > 0 ? 'curseur-1' : null } }
  }

  private weekPatch(person: string): Schemas['WeekPatch'] {
    const { days, bubble, people, today, server_now, valid_until } = this.week(person)
    return { today, server_now, valid_until, people, bubble, days: days.filter(({ day }) => day >= this.day(-1)) }
  }

  /**
   * Ce que le placement propose (§ 5.1) : les dîners de dimanche à jeudi pour Sam et Léa, le frigo avant le congélateur ; le chili
   * reste libre. Le choix des parts est celui du serveur (critère 2) : il est donné tel quel.
   */
  private proposal(): Schemas['PlacementProposal'] {
    const order: [number, DishName][] = [
      [0, 'lasagnes'],
      [1, 'lasagnes'],
      [2, 'gratin'],
      [3, 'curry'],
      [4, 'curry'],
    ]
    const taken = new Set<string>()
    const assignments = order.flatMap(([offset, dish]) =>
      this.people.map(({ person_id }) => {
        const portion = this.freePortions(dish).find((one) => !taken.has(one.portion_id))!
        taken.add(portion.portion_id)
        return {
          day: this.day(offset),
          meal: 'dinner' as const,
          person_id,
          slot_version: this.slot(this.day(offset), 'dinner', person_id).version,
          portion_id: portion.portion_id,
          portion_version: 1,
          dish: { dish_id: DISHES[dish].dish_id, short_name: DISHES[dish].short_name },
          portion_state: portion.place,
          kind: 'none' as const,
          for_person_id: null,
        }
      }),
    )
    const chili = this.freePortions('chili').length
    return {
      state: this.fillMeals === null ? 'needs_meals' : 'ready',
      defaults_for: this.defaultsFor,
      assignments: this.fillMeals === null ? [] : assignments,
      left_free: chili > 0 ? [{ count: chili, dish: { dish_id: DISHES.chili.dish_id, short_name: DISHES.chili.short_name }, state: 'freezer' }] : [],
      wont_last: [],
      horizon: this.day(4),
      fresh_cursor: 'curseur-1',
    }
  }

  private mealChoices(): Schemas['MealChoices'] {
    const choices = (Object.keys(DISHES) as DishName[]).flatMap((dish) => {
      const free = this.freePortions(dish)
      const first = free[0]
      if (first === undefined) return []
      return [
        {
          dish: DISHES[dish],
          portion_id: first.portion_id,
          place: first.place,
          portions: free.length,
          due_on: first.due_on,
          urgency: { code: 'days_left' as const, days: 3 },
          take_out_on: null,
          still_frozen: first.place === 'freezer',
        },
      ]
    })
    return { choices }
  }

  /**
   * « Changer un repas » (§ 5.2) : chaque case reçoit son plan ; une case qui tient déjà une part du plat demandé la
   * garde, comme le serveur (0281) ; une part qu'on quitte redevient libre, et le monde le dit.
   */
  private changeMeal({ day, meal, persons }: Schemas['MealChange'], person: string): Schemas['MealChanged'] {
    const consequences: Schemas['MealChanged']['consequences'] = []
    for (const guest of persons) {
      const before = this.slot(day, meal, guest.person_id)
      const plan = guest.plan
      if (plan.kind === 'portion') {
        const held = before.plan?.kind === 'portion' && before.plan.dish.dish_id === plan.dish_id ? before.plan.portion_id : null
        const portion = this.portion(plan.portion_id ?? held ?? this.freePortions(this.dishName(plan.dish_id))[0]!.portion_id)
        this.write(day, meal, guest.person_id, { state: 'planned', plan: this.portionPlan(portion) })
        if (portion.place === 'freezer' && portion.portion_id !== held) consequences.push({ code: 'take_out_needed', dish_id: plan.dish_id, day, meal, take_out_on: addDays(day, -1) })
      } else if (plan.kind === 'other') this.write(day, meal, guest.person_id, { state: 'planned', plan: { kind: 'other', label: plan.label } })
      else this.write(day, meal, guest.person_id, { state: plan.kind === 'away' ? 'away' : 'nothing_planned', plan: null })
      const after = this.slot(day, meal, guest.person_id)
      if (before.plan?.kind === 'portion' && (after.plan?.kind !== 'portion' || after.plan.portion_id !== before.plan.portion_id)) {
        consequences.push({ code: 'part_released', dish_id: before.plan.dish.dish_id, person_id: guest.person_id })
      }
    }
    return { outcome: 'done', meals: [{ day, meal }], consequences, week_patch: this.weekPatch(person) }
  }

  /** « Déplacer » (§ 5.2) : les plans passent d'un repas à l'autre ; une part posée après son dernier jour est refusée (`trop_tard`). */
  private moveMeal({ from, to }: Schemas['MealMove'], person: string) {
    const moving = from.persons.map(({ person_id }) => ({ person_id, slot: this.slot(from.day, from.meal, person_id) }))
    for (const { slot } of moving) {
      if (slot.plan?.kind !== 'portion') continue
      const portion = this.portion(slot.plan.portion_id)
      if (portion.due_on < to.day) return problem(422, 'trop_tard', { dish_id: slot.plan.dish.dish_id, due_on: portion.due_on })
    }
    const consequences: Schemas['TakeOutNeeded'][] = []
    for (const { person_id, slot } of moving) {
      this.write(to.day, to.meal, person_id, { state: slot.state, plan: slot.plan })
      this.write(from.day, from.meal, person_id, { state: 'nothing_planned', plan: null })
    }
    const dish = moving.find(({ slot }) => slot.plan?.kind === 'portion')?.slot.plan
    if (dish?.kind === 'portion' && this.portion(dish.portion_id).place === 'freezer') {
      consequences.push({ code: 'take_out_needed', dish_id: dish.dish.dish_id, day: to.day, meal: to.meal, take_out_on: addDays(to.day, -1) })
    }
    const moved: Schemas['MealMoved'] = { outcome: 'done', meals: [from, to].map(({ day, meal }) => ({ day, meal })), consequences, week_patch: this.weekPatch(person) }
    return { status: 201, json: moved }
  }

  private catchUp(person: string): Schemas['CatchUp'] {
    const meals = this.uncaught(person).map(({ day, meal }): Schemas['CatchUpCard'] => {
      const slot = this.slot(day, meal, person)
      const plan = slot.plan
      const portion = plan?.kind === 'portion' ? this.portion(plan.portion_id) : null
      return {
        day,
        meal,
        slot_version: slot.version,
        kind: slot.state === 'away' ? 'away' : plan === null ? 'empty' : plan.kind === 'portion' ? 'planned_portion' : 'planned_other',
        dish: plan?.kind === 'portion' ? plan.dish : null,
        portion: portion === null ? null : { portion_id: portion.portion_id, version: 1, to_discard: portion.due_on < this.today, still_there: !portion.eaten },
        other_label: plan?.kind === 'other' ? plan.label : null,
      }
    })
    return { meals }
  }

  /**
   * Une réponse du rattrapage (§ 5.3) : le repas est noté ; une part prévue et pas mangée suit son devenir ; quand elle reste au frigo et que
   * ce soir est vide, Popote propose de l'y mettre.
   */
  private answerCatchUp({ person_id, day, meal, answer, part_fate }: Schemas['CatchUpAnswer'], person: string): Schemas['CatchUpAnswered'] {
    const slot = this.slot(day, meal, person_id)
    const plan = slot.plan
    let releaseOffer: Schemas['MealOffer'] | null = null
    if (answer === 'eaten_planned') {
      if (plan?.kind === 'portion') this.portion(plan.portion_id).eaten = true
      this.write(day, meal, person_id, { state: 'eaten', plan })
    } else if (answer === 'skip') this.write(day, meal, person_id, { state: slot.state, plan, skipped: true })
    else {
      this.write(day, meal, person_id, { state: 'nothing_eaten', plan: null })
      if (plan?.kind === 'portion' && part_fate === 'trash') this.portion(plan.portion_id).eaten = true
      if (plan?.kind === 'portion' && part_fate === 'freezer') this.portion(plan.portion_id).place = 'freezer'
      const tonight = this.slot(this.today, 'dinner', person_id)
      if (plan?.kind === 'portion' && part_fate === 'fridge' && tonight.state === 'nothing_planned') {
        releaseOffer = { day: this.today, meal: 'dinner', person_id, portion_id: plan.portion_id, slot_version: tonight.version }
      }
    }
    const dayComplete = (['lunch', 'dinner'] as const).every((one) => !this.needsNoting(day, one, this.slot(day, one, person_id)))
    return { outcome: 'done', day_complete: dayComplete, release_offer: releaseOffer, week_patch: this.weekPatch(person) }
  }

  private linesOf(day: string, person: string, block?: Block) {
    return [...this.lines.values()].filter((entry) => entry.day === day && entry.person === person && (block === undefined || entry.block === block)).map(({ line }) => line)
  }

  private gauges(day: string, person: string): NonNullable<Day['gauges']> {
    const lines = this.linesOf(day, person)
    const sum = (pick: (line: DayLine) => number) => Math.round(lines.reduce((total, line) => total + pick(line), 0) * 10) / 10
    return { energy_kcal: sum((line) => line.kcal), protein_g: sum((line) => line.protein_g), goal: this.goals.get(person) ?? null }
  }

  private dayOf(day: string, person: string): Day {
    const editable = day >= this.day(-7)
    const shown = (line: DayLine) => (editable ? line : { ...line, editable: false })
    const block = (meal: Meal) => ({ meal: this.shownSlot(day, meal, person), lines: this.linesOf(day, person, meal).map(shown), nothing_entry: null })
    const complete = (['lunch', 'dinner'] as const).every((meal) => NOTED.includes(this.slot(day, meal, person).state))
    return {
      person_id: person,
      day,
      future: day > this.today,
      editable,
      complete,
      marked: this.marked(person, day),
      gauges: this.gauges(day, person),
      blocks: { lunch: block('lunch'), dinner: block('dinner'), rest: { lines: this.linesOf(day, person, 'rest').map(shown) } },
      server_now: this.serverNow,
    }
  }

  /**
   * Changer une ligne (§ 6) : sa quantité, dont les valeurs suivent au prorata, comme celles du jour ; ou ses vraies valeurs (« estimé »
   * → « Je les donne »), qui ne sont plus estimées.
   */
  private changeLine(lineId: string, ifMatch: string | null, { quantity, values }: LineChange) {
    const entry = this.lines.get(lineId)
    if (entry === undefined) return problem(404, 'introuvable')
    const { line } = entry
    if (ifMatch !== `"v${line.line_version}"`) return problem(412, 'version_perimee')
    const line_version = line.line_version! + 1
    if (values !== undefined) entry.line = { ...line, ...values, estimated: false, line_version }
    else {
      const ratio = quantity!.amount / line.quantity!.amount
      entry.line = { ...line, quantity: { amount: quantity!.amount, unit: 'g' }, kcal: Math.round(line.kcal * ratio), protein_g: Math.round(line.protein_g * ratio * 10) / 10, line_version }
    }
    const changed: components['schemas']['LineChanged'] = {
      line: { ...entry.line, entry_id: entry.line.entry_id!, line_version: entry.line.line_version! },
      gauges: this.gauges(entry.day, entry.person),
      patch: this.mealPatch(),
    }
    return { status: 200, json: changed }
  }

  /**
   * La fiche d'un plat : ses parts pas mangées, avec le repas qui les prévoit. Une part du frigo qu'aucun repas ne prend se congèle (la
   * bulle 3 y mène) ; une part après son dernier jour est « à jeter » et ne se mange plus.
   */
  private dishSheet(dishId: string): Schemas['DishDetail'] {
    const name = this.dishName(dishId)
    const portions = this.portions.filter((portion) => portion.dish === name && !portion.eaten)
    const template = CURRY_SHEET.portions[3]!
    return {
      dish: { ...CURRY_SHEET.dish, dish_id: dishId, label: DISHES[name].short_name, short_name: DISHES[name].short_name, cooked_on: oldestCooking(portions) },
      portions: portions.map((portion, index) => {
        const toDiscard = portion.due_on < this.today
        return {
          ...template,
          portion_id: portion.portion_id,
          cooked_on: portion.cooked_on,
          place: portion.place,
          state: toDiscard ? 'to_discard' : portion.taken_out_on !== null ? 'taken_out' : portion.place,
          due_on: portion.due_on,
          urgency: toDiscard ? { code: 'to_discard', since: portion.due_on } : { code: 'days_left', days: 2 },
          planned_on: this.plannedOn(portion.portion_id),
          allowed: { ...template.allowed, eat: !toDiscard, freeze: 'yes', correct: index === 0 },
        }
      }),
    }
  }

  /** Les parts que le serveur choisit pour « manger » : les bonnes, libres d'abord, puis celles qu'un repas prévoit. */
  private selection(dishId: string, count: number): Schemas['Selection'] {
    const name = this.dishName(dishId)
    const good = this.portions.filter((portion) => portion.dish === name && !portion.eaten && portion.due_on >= this.today)
    const ordered = [...good.filter((portion) => this.plannedOn(portion.portion_id) === null), ...good.filter((portion) => this.plannedOn(portion.portion_id) !== null)]
    return { portions: ordered.slice(0, count).map(({ portion_id }) => ({ portion_id, version: 1 })) }
  }

  /** Le frigo du monde, quand le scénario y a posé des parts : un plat par étagère, ses parts pas mangées ; la bulle demande « Et ta part ? ». */
  private fridge(person: string): Schemas['FridgeView'] {
    const shelf = (place: Portion['place']) => ({
      dishes: (Object.keys(DISHES) as DishName[]).flatMap((name) => {
        const portions = this.portions.filter((portion) => portion.dish === name && portion.place === place && !portion.eaten)
        if (portions.length === 0) return []
        const toDiscard = portions.filter((portion) => portion.due_on < this.today).length
        const urgency = place === 'freezer' ? { code: 'freezer_until' as const, until: portions[0]!.due_on } : { code: 'days_left' as const, days: 2 }
        return [{ dish_id: DISHES[name].dish_id, image_id: null, cooked_on: oldestCooking(portions), short_name: DISHES[name].short_name, portions: portions.length, take_out: null, to_discard: toDiscard, urgency }]
      }),
      products: [],
    })
    return { ...FRIGO, server_now: this.serverNow, bubble: this.askFate(person) ?? { kind: 'all_fresh' }, places: { fridge: shelf('fridge'), freezer: shelf('freezer'), pantry: { products: [] } } } as Schemas['FridgeView']
  }

  /** Ce que rend une écriture du jour (§ 6) : la ligne du repas et les mondes ne sont pas ceux que ces scénarios regardent. */
  private mealPatch(): Schemas['MealPatch'] {
    return {
      meal_row: { state: 'nothing_planned', dish: null, label: null, last_entry: null, other_ate_planned: null },
      journey: AUJOURDHUI.journey,
      streak: AUJOURDHUI.streak,
      chore: null,
      worlds: { week: { state: 'nothing_planned' }, fridge: AUJOURDHUI.worlds.fridge as Schemas['Fridge'] },
      server_now: this.serverNow,
    }
  }

  /**
   * « Manger en plus » (§ 6.1) : chaque part se note sur le repas, en plus de ce qui y est. Une part du congélateur est sortie puis mangée
   * dans la même écriture. Le repas qui prévoyait une part la perd et redevient vide ; l'autre membre l'apprend par sa bulle, et je reçois
   * un remplacement pour chacun de mes repas à venir.
   */
  private eatMore({ id, day, meal, items }: Schemas['NewMealEntry'], person: string): Schemas['MealEntryNoted'] {
    const lost: (Schemas['ReleasedMeal'] & { dish: DishName })[] = []
    const lines = items.map((item, index): Schemas['LineResult'] => {
      if (item.type !== 'chosen_portion') throw new Error(`saisie inattendue ${item.type}`)
      const portion = this.portion(item.portion_id)
      if (portion.place === 'freezer') {
        portion.place = 'fridge'
        portion.taken_out_on = day
        portion.due_on = addDays(day, TAKEN_OUT_DAYS)
      }
      const planned = this.plannedOn(portion.portion_id)
      portion.eaten = true
      if (planned !== null) {
        this.write(planned.day, planned.meal, planned.person_id, { state: 'nothing_planned', plan: null })
        lost.push({ day: planned.day, meal: planned.meal, person_id: planned.person_id, dish: portion.dish })
        if (planned.person_id !== person) {
          this.notices.push({ id: `${id}-${index}`, person: planned.person_id, taker: person, dish: portion.dish, day: planned.day, meal: planned.meal, read: false })
        }
      }
      const { kcal, protein_g } = CURRY_SHEET.portions[3]!
      this.note(day, person, meal, {
        line_id: portion.portion_id,
        entry_id: id,
        kind: 'portion',
        provenance: 'portion',
        label: DISHES[portion.dish].short_name,
        quantity: null,
        kcal,
        protein_g,
        estimated: false,
        values_unknown: false,
        editable: true,
        line_version: 1,
      })
      return { index, kcal, protein_g, result: 'noted' }
    })
    const offered = new Set<string>()
    const replacement_offers = lost.flatMap(({ day: lostDay, meal: lostMeal, person_id, dish }): Schemas['ReplacementOffer'][] => {
      if (person_id !== person || this.passed(lostDay, lostMeal)) return []
      const part = this.replacementFor(dish, offered)
      if (part === undefined) return []
      offered.add(part.portion_id)
      const { dish_id, short_name } = DISHES[part.dish]
      return [{ day: lostDay, meal: lostMeal, person_id, portion_id: part.portion_id, slot_version: this.slot(lostDay, lostMeal, person).version, dish_id, short_name }]
    })
    return {
      entry: { id, day, meal, kind: 'addition', version: 1 },
      lines,
      lost_meals: lost.map(({ day: lostDay, meal: lostMeal, person_id }) => ({ day: lostDay, meal: lostMeal, person_id })),
      pantry: null,
      patch: { ...this.mealPatch(), outcome: 'done' },
      release_offer: null,
      replacement_offers,
    }
  }

  /** Retirer une ligne (§ 6) : une part mangée revient où elle était, sortie si elle l'avait été ; après son dernier jour, on demande si elle est jetée. */
  private removeLine(lineId: string): Schemas['LineRemoved'] | null {
    const entry = this.lines.get(lineId)
    if (entry === undefined) return null
    this.lines.delete(lineId)
    const portion = this.portions.find((one) => one.portion_id === lineId)
    if (portion !== undefined) portion.eaten = false
    const others = [...this.lines.values()].some(({ line }) => line.entry_id === entry.line.entry_id)
    return {
      ask_discarded: portion !== undefined && portion.due_on < this.today,
      lost_meals: [],
      patch: this.mealPatch(),
      removed: others ? 'line' : 'entry',
      restored_portion:
        portion === undefined
          ? null
          : { dish_id: DISHES[portion.dish].dish_id, portion_id: portion.portion_id, version: 2, taken_out: portion.taken_out_on !== null, due_on: portion.due_on },
    }
  }

  private household(person: string) {
    const members = this.people.map(({ person_id, first_name }) => ({ id: person_id, first_name, role: person_id === SAM ? 'owner' : 'member', is_me: person_id === person }))
    return { ...HOUSEHOLD, seats: 2, members }
  }

  private dishName(dishId: string) {
    const name = (Object.keys(DISHES) as DishName[]).find((dish) => DISHES[dish].dish_id === dishId)
    if (name === undefined) throw new Error(`plat inconnu ${dishId}`)
    return name
  }

  private async record(request: Request, path: string) {
    if (request.method() === 'GET') return
    this.sent.push({ path, key: await request.headerValue('Idempotency-Key'), ifMatch: await request.headerValue('If-Match'), body: request.postDataJSON() })
  }

  private async serve(route: Route, person: string) {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api/v1', '')
    const method = request.method()
    await this.record(request, path)
    const body = () => request.postDataJSON()
    const day = path.match(/^\/days\/(\d{4}-\d{2}-\d{2})$/)?.[1]
    const line = path.match(/^\/meal-lines\/([0-9a-f-]+)$/)?.[1]
    const dish = path.match(/^\/dishes\/([0-9a-f-]+)$/)?.[1]
    const selection = path.match(/^\/dishes\/([0-9a-f-]+)\/selections$/)?.[1]
    const removal = path.match(/^\/meal-lines\/([0-9a-f-]+)\/removals$/)?.[1]
    const markedDay = path.match(/^\/me\/day-marks\/(\d{4}-\d{2}-\d{2})$/)?.[1]
    const fate = path.match(/^\/parts\/([0-9a-f-]+)\/fates$/)?.[1]

    if (path === '/me') return route.fulfill({ json: ME[person] })
    if (path === '/me/week') return route.fulfill({ json: this.week(person) })
    if (path === '/me/placement-proposal') return route.fulfill({ json: this.proposal() })
    if (path === '/me/placement-settings') {
      if (method === 'PUT') this.fillMeals = (body() as { fill_meals: Schemas['FillMeals'] }).fill_meals
      return route.fulfill({ json: { fill_meals: this.fillMeals } })
    }
    if (path === '/me/placements' && method === 'POST') {
      for (const assignment of (body() as Schemas['NewPlacement']).assignments) {
        this.write(assignment.day, assignment.meal, assignment.person_id, { state: 'planned', plan: this.portionPlan(this.portion(assignment.portion_id)) })
      }
      this.fresh = 0
      return route.fulfill({ status: 201, json: { outcome: 'done', week_patch: this.weekPatch(person), fresh: { count: 0, cursor: 'curseur-2' } } })
    }
    if (path === '/meal-choices') return route.fulfill({ json: this.mealChoices() })
    if (path === '/meal-changes' && method === 'POST') {
      this.priorityBubble = null
      return route.fulfill({ status: 201, json: this.changeMeal(body() as Schemas['MealChange'], person) })
    }
    if (path === '/meal-moves' && method === 'POST') return route.fulfill(this.moveMeal(body() as Schemas['MealMove'], person))
    if (markedDay !== undefined && method === 'PUT') {
      this.marks.add(`${person}|${markedDay}`)
      return route.fulfill({ json: { day: markedDay, marked: true, outcome: 'done', week_patch: this.weekPatch(person) } satisfies Schemas['DayMarked'] })
    }
    if (markedDay !== undefined && method === 'DELETE') {
      this.marks.delete(`${person}|${markedDay}`)
      return route.fulfill({ json: { day: markedDay, marked: false, outcome: 'done', week_patch: this.weekPatch(person) } satisfies Schemas['DayMarked'] })
    }
    if (path === '/me/catch-up') return route.fulfill({ json: this.catchUp(url.searchParams.get('for_person_id') ?? person) })
    if (path === '/catch-up-answers' && method === 'POST') return route.fulfill({ status: 201, json: this.answerCatchUp(body() as Schemas['CatchUpAnswer'], person) })
    if (day !== undefined) return route.fulfill({ json: this.dayOf(day, url.searchParams.get('person_id') ?? person) })
    if (line !== undefined && method === 'PATCH') {
      return route.fulfill(this.changeLine(line, await request.headerValue('If-Match'), body() as LineChange))
    }
    if (path === '/me/review') return route.fulfill({ json: this.review(url.searchParams.get('person_id') ?? person) })
    if (dish !== undefined) return route.fulfill({ json: this.dishSheet(dish) })
    if (selection !== undefined) return route.fulfill({ json: this.selection(selection, Number(url.searchParams.get('count'))) })
    if (path === '/me/meal-entries' && method === 'POST') return route.fulfill({ status: 201, json: this.eatMore(body() as Schemas['NewMealEntry'], person) })
    if (removal !== undefined && method === 'POST') {
      const removed = this.removeLine(removal)
      return route.fulfill(removed === null ? problem(404, 'introuvable') : { json: removed })
    }
    if (path === '/me/taken-notices/reads' && method === 'POST') {
      const { ids } = body() as Schemas['TakenNoticesRead']
      const read = this.notices.filter((notice) => ids.includes(notice.id))
      const outcome = read.every((notice) => notice.read) ? 'already_done' : 'done'
      for (const notice of read) notice.read = true
      return route.fulfill({ json: { outcome, week_patch: this.weekPatch(person) } satisfies Schemas['TakenNoticesDone'] })
    }
    // Sans parts posées par le scénario, le frigo est celui des captures du Frigo (scénario 11).
    if (path === '/me/fridge') return route.fulfill({ json: this.portions.length === 0 ? FRIGO : this.fridge(person) })
    if (fate !== undefined && method === 'POST') {
      const answer = body() as Schemas['PortionFateAnswer']
      if (this.fateAnswers.has(answer.id)) {
        return route.fulfill({ json: { outcome: 'already_done', offer: null, week_patch: this.weekPatch(person) } satisfies Schemas['PortionFateDone'] })
      }
      const waiting = this.awaiting.get(fate)
      if (waiting === undefined) return route.fulfill(problem(409, 'parts_changees'))
      this.fateAnswers.add(answer.id)
      return route.fulfill({ status: 201, json: this.answerFate(fate, waiting.person, answer.fate, person) })
    }
    if (path === '/household') return route.fulfill({ json: this.household(person) })
    // Les scénarios de la semaine n'ont aucune habitude : la saisie d'un repas n'offre que les plats du frigo.
    if (path === '/me/habits') return route.fulfill({ json: { items: [], next_cursor: null } satisfies Schemas['Page_Habit_'] })
    if (path === '/me/today') {
      return route.fulfill({ json: { ...AUJOURDHUI, day: this.today, valid_until: this.validUntil(), chore: this.askFate(person), worlds: { ...AUJOURDHUI.worlds, fridge: FRIGO.door } } })
    }
    if (path === '/cooking/state') return route.fulfill({ json: { bubble: { situation: 'nothing' }, ringing: [], sessions: [] } })
    // Popote écoute sans rien écrire : ce qu'on lui dit se lit dans `sent`.
    const thread = this.threads.get(person)
    if (path === '/threads' && method === 'GET') return route.fulfill({ json: this.threadList(thread) })
    if (path === '/threads' && method === 'POST') {
      this.threads.set(person, [])
      return route.fulfill({ status: 201, json: { id: THREAD } })
    }
    if (path === `/threads/${THREAD}` && method === 'GET' && thread !== undefined) {
      const read: Schemas['Thread'] = { id: THREAD, messages: thread, pending_block: null, last_block: null, last_turn: { state: 'finished', issue: null } }
      return route.fulfill({ json: read })
    }
    if (path === `/threads/${THREAD}/messages` && method === 'POST' && thread !== undefined) {
      const { turn_id, text } = body() as Schemas['TurnRequest']
      const reply: Schemas['TurnReply'] = { turn_id, segments: [{ t: 'txt', v: 'C’est noté.' }], action: null, mode: 'normal', back_at: null, reduced_reason: null, remaining_today: null, served_by: null }
      const said = { at: this.serverNow, block_ref: null, action: null }
      thread.push({ ...said, role: 'person', segments: [{ t: 'txt', v: text }], turn_id: null }, { ...said, role: 'assistant', segments: reply.segments, turn_id })
      return route.fulfill({ json: reply })
    }
    if (url.pathname in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[url.pathname] })
    return route.fulfill(problem(404, 'introuvable'))
  }

  /** La liste des fils (`?limit=1`) : le fil du jour, s'il est ouvert. */
  private threadList(thread: Schemas['ThreadMessage'][] | undefined): Schemas['Page_ThreadSummary_'] {
    const summary: Schemas['ThreadSummary'] = { id: THREAD, last_activity_at: this.serverNow, expires_at: `${this.day(1)}T03:00:00Z`, has_pending_block: false }
    return { items: thread === undefined ? [] : [summary], next_cursor: null }
  }

  /**
   * Le bilan des 7 jours jusqu'à hier (§ 7), tel que le serveur le juge (critères 9 et 10) : lundi, seul un yaourt est noté (incomplet,
   * hors des moyennes) ; mardi, « rien », « rien » et un yaourt (complet, à 60 kcal, dans les moyennes). `reviews` en remplace des parties.
   */
  private review(person: string): Review {
    const goal = { energy_kcal: 2400, protein_g: 160 }
    const reviewed = (offset: number, overrides: Partial<Review['days'][number]> = {}) => ({
      day: this.day(offset),
      complete: true,
      marked: false,
      energy_kcal: 2300,
      protein_g: 162,
      goal,
      in_goals: true,
      ...overrides,
    })
    return {
      person_id: person,
      period: 'last_7_days',
      days: [
        reviewed(-7),
        reviewed(-6, { complete: false, energy_kcal: 60, protein_g: 4, in_goals: null }),
        reviewed(-5, { energy_kcal: 60, protein_g: 4, in_goals: false }),
        reviewed(-4),
        reviewed(-3),
        reviewed(-2),
        reviewed(-1),
      ],
      complete_days: 6,
      averages: { energy_kcal: 1927, protein_g: 136, goal, variable_goal: false },
      in_goals: { days: 5, out_of: 6 },
      streak: { days: 5, counts_today: false },
      discarded: 0,
      phrase: 'protein_below',
      server_now: this.serverNow,
      ...this.reviews.get(person),
    }
  }
}
