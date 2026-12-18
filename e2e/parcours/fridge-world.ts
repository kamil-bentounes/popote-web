import type { BrowserContext, Route } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { QUIET_POPOTE } from '../aides/popote.ts'

/*
 * Le monde des scénarios du frigo (spec § 17) : une seule API simulée, avec son état, que partagent les navigateurs de Sam et de Léa.
 * Le monde garde les plats du foyer et leurs parts ; la porte, la bulle, les fiches, les mots d'urgence et ce que chaque part permet s'en
 * déduisent comme côté serveur (§ 4.6, § 9), en plus simple. Ce que seul le serveur décide (les dates exactes, l'ordre des parts les plus
 * pressées, qui gagne quand deux écritures se croisent) est prouvé par popote-api : ici, il est donné tel quel, et l'écran doit montrer ce
 * que le serveur rend, n'écrire que ce que la personne valide, et le dire. Ajouter (§ 11) y range aussi des produits ; l'assistant y a des
 * réponses fixées : ce qu'il comprend de chaque phrase, et ce qu'il voit sur la prochaine photo.
 */

type Schemas = components['schemas']
type Meal = 'lunch' | 'dinner'
type Freezes = Schemas['Allowed']['freeze']
type GestureName = 'take_out' | 'freeze' | 'discard' | 'correct' | 'remove'
type StockPlace = Schemas['NewProduct']['place']
type PhotoItem = Schemas['PhotoRecapProduct']

export const SAM = '00000000-0000-4000-8000-0000000000a1'
export const LEA = '00000000-0000-4000-8000-0000000000a2'
const HOUSEHOLD = { id: 'f1', name: 'Foyer de Sam et Léa' }
const ME: Record<string, object> = { [SAM]: { id: SAM, email: 'sam@exemple.fr', display_name: 'Sam', household: HOUSEHOLD }, [LEA]: { id: LEA, email: 'lea@exemple.fr', display_name: 'Léa', household: HOUSEHOLD } }
const MEMBERS = [
  { id: SAM, first_name: 'Sam', role: 'owner' },
  { id: LEA, first_name: 'Léa', role: 'member' },
]

/** Un plat cuisiné : `freezes` est ce que sa recette dit de la congélation (« oui », « on ne sait pas », « non »). */
interface Dish {
  dish_id: string
  label: string
  short_name: string
  cooked_on: string
  freezes: Freezes
}

interface Portion {
  portion_id: string
  dish_id: string
  version: number
  for_person_id: string | null
  place: 'fridge' | 'freezer'
  /** Le dernier jour où la part se mange. */
  due_on: string
  taken_out_on: string | null
  planned_on: Schemas['PlannedOn'] | null
}

interface Product {
  product_id: string
  version: number
  label: string
  quantity: number | null
  unit: string | null
  place: StockPlace
  due_on: string | null
}

/** Ce qu'une requête a écrit : son chemin sans `/api/v1`, son corps. */
export interface Sent {
  path: string
  body: unknown
}

/** Le corps d'un geste de la fiche : ses parts à leur version lue, et ce que « Congeler » et « Corriger » y ajoutent. */
interface GestureBody {
  id?: string
  parts: { portion_id: string; version: number }[]
  release_planned?: boolean
  cooked_on?: string
}

export interface FridgeWorldOptions {
  /** Le jour du serveur (Paris). */
  today: string
  /** L'heure du serveur, UTC. */
  serverNow: string
}

const addDays = (day: string, offset: number) => new Date(Date.parse(`${day}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10)
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)
const problem = (status: number, code: string, extra: object = {}) => ({
  status,
  contentType: 'application/problem+json',
  json: { type: `https://notre-popote.fr/problemes/${code}`, title: code, status, code, detail: code, instance: 'req-1', ...extra },
})

export class FridgeWorld {
  today: string
  serverNow: string
  readonly sent: Sent[] = []
  /** Le serveur refuse toute annulation, son délai passé (§ 10 : 30 s chez lui, quand l'écran n'offre « Annuler » que 6 s). */
  undoExpired = false
  private readonly dishes: Dish[] = []
  private readonly portions: Portion[] = []
  private readonly products: Product[] = []
  /** Ce que l'assistant comprend de chaque phrase ; une autre phrase, il ne la comprend pas. */
  private readonly readings = new Map<string, Schemas['StockRecap']['items']>()
  /** Ce que l'assistant voit sur la prochaine photo, ou le refus que l'API rend. */
  private photoReading: PhotoItem[] | { status: number; code: string } = []
  /** Ce que chaque geste ou règlement annulable a changé : les parts d'avant, et la version de celles qui restent, juste après. */
  private readonly undoable = new Map<string, { before: Portion[]; after: Map<string, number> }>()
  /** La réponse rendue à chaque clé d'idempotence : la même clé rejoue la même réponse sans réécrire. */
  private readonly replies = new Map<string, { status: number; json: unknown }>()
  private written = 0

  constructor({ today, serverNow }: FridgeWorldOptions) {
    this.today = today
    this.serverNow = serverNow
  }

  /** Le serveur passe au jour `today`, à l'heure `serverNow`. */
  moveTo({ today, serverNow }: FridgeWorldOptions) {
    this.today = today
    this.serverNow = serverNow
  }

  private day(offset: number) {
    return addDays(this.today, offset)
  }

  /** Un plat cuisiné le `cooked_on`, et ses parts ; rend son identifiant. */
  cook(short_name: string, cooked_on: string, freezes: Freezes, label = short_name) {
    const dish_id = `00000000-0000-4000-8000-${String(0xd00 + this.dishes.length + 1).padStart(12, '0')}`
    this.dishes.push({ dish_id, label, short_name, cooked_on, freezes })
    return dish_id
  }

  /** `count` parts de ce plat, au frigo ou au congélateur, à manger jusqu'à `due_on` ; rend leurs identifiants. */
  stock(dishId: string, count: number, place: Portion['place'], due_on: string) {
    return Array.from({ length: count }, () => {
      const portion_id = `00000000-0000-4000-8000-${String(0xf00 + this.portions.length + 1).padStart(12, '0')}`
      this.portions.push({ portion_id, dish_id: dishId, version: 1, for_person_id: null, place, due_on, taken_out_on: null, planned_on: null })
      return portion_id
    })
  }

  /** Prévoit ces parts pour ce repas, une par personne de `people`. */
  plan(portionIds: readonly string[], day: string, meal: Meal, people: readonly string[] = [SAM, LEA]) {
    portionIds.forEach((portionId, index) => {
      const portion = this.portion(portionId)
      portion.planned_on = { day, meal, person_id: people[index % people.length]!, slot_version: 1 }
    })
  }

  /** Un produit rangé dans ce lieu ; rend son identifiant. */
  shelve(label: string, place: StockPlace, quantity: number | null, unit: string | null) {
    const product_id = `00000000-0000-4000-8000-${String(0xa00 + this.products.length + 1).padStart(12, '0')}`
    this.products.push({ product_id, version: 1, label, quantity, unit, place, due_on: null })
    return product_id
  }

  /** Les produits de ce lieu, tels que le serveur les a rangés. */
  productsIn(place: StockPlace) {
    return this.products.filter((product) => product.place === place).map(({ label, quantity, unit }) => ({ label, quantity, unit }))
  }

  /** L'assistant comprend `items` dans cette phrase. */
  understands(text: string, items: Schemas['StockRecap']['items']) {
    this.readings.set(text, items)
  }

  /** Ce que l'assistant lit d'un changement de ce produit : l'avant vient du stock, jamais du modèle. `after` nul : il est fini. */
  stockChange(productId: string, after: Schemas['RecapAmount'] | null): Schemas['RecapStockChange'] {
    const { label, place, version, quantity, unit } = this.product(productId)
    return { type: 'stock_change', name: label, place, product_id: productId, product_version: version, before: { quantity, unit }, after }
  }

  /** L'assistant voit `items` sur la prochaine photo. */
  sees(items: PhotoItem[]) {
    this.photoReading = items
  }

  /** L'API refuse la prochaine photo. */
  refusesPhoto(status: number, code: string) {
    this.photoReading = { status, code }
  }

  /** Ce que l'autre membre vient de faire de cette part, par un autre écran : elle est mangée, et partie du frigo. */
  eatenElsewhere(portionId: string) {
    this.portions.splice(this.portions.indexOf(this.portion(portionId)), 1)
  }

  /** La part telle que la verrait le serveur, ou `undefined` si elle n'existe plus. */
  find(portionId: string) {
    return this.portions.find((portion) => portion.portion_id === portionId)
  }

  /** Les écritures envoyées à ce chemin (sans `/api/v1`). */
  writesTo(path: string | RegExp) {
    return this.sent.filter((sent) => (typeof path === 'string' ? sent.path === path : path.test(sent.path)))
  }

  /** Branche ce monde sur le navigateur de `person` : toute requête de l'API passe par lui. */
  async connect(context: BrowserContext, person: string) {
    await context.route('**/api/**', (route) => this.serve(route, person))
  }

  private portion(portionId: string) {
    const portion = this.find(portionId)
    if (portion === undefined) throw new Error(`part inconnue ${portionId}`)
    return portion
  }

  private product(productId: string) {
    const product = this.products.find((one) => one.product_id === productId)
    if (product === undefined) throw new Error(`produit inconnu ${productId}`)
    return product
  }

  private dish(dishId: string) {
    const dish = this.dishes.find((one) => one.dish_id === dishId)
    if (dish === undefined) throw new Error(`plat inconnu ${dishId}`)
    return dish
  }

  private state(portion: Portion): Schemas['DishPortion']['state'] {
    if (portion.due_on < this.today) return 'to_discard'
    if (portion.place === 'freezer') return 'freezer'
    return portion.taken_out_on === null ? 'fridge' : 'taken_out'
  }

  /** Le mot d'urgence (§ 4.6) : `days` compte aujourd'hui, une part qui se mange jusqu'à demain a encore 2 jours. */
  private urgency(portion: Portion): Schemas['DishPortion']['urgency'] {
    const days = daysBetween(this.today, portion.due_on) + 1
    switch (this.state(portion)) {
      case 'to_discard':
        return { code: 'to_discard', since: portion.due_on }
      case 'freezer':
        return days <= 7 ? { code: 'finish_within', days } : { code: 'freezer_until', until: portion.due_on }
      case 'taken_out':
        return { code: portion.taken_out_on === this.today ? 'taken_out_today' : 'taken_out_yesterday' }
      case 'fridge':
        return days === 1 ? { code: 'eat_today' } : days === 2 ? { code: 'last_day_tomorrow' } : { code: 'days_left', days }
    }
  }

  /** Ce que la part permet (§ 9) : congeler jusqu'au 2e jour après la cuisson, sortir tant qu'il reste plus d'un jour. */
  private allowed(portion: Portion): Schemas['Allowed'] {
    const state = this.state(portion)
    const dish = this.dish(portion.dish_id)
    const fresh = state !== 'to_discard'
    return {
      eat: fresh,
      freeze: state === 'fridge' && this.today <= addDays(dish.cooked_on, 2) ? dish.freezes : 'no',
      take_out: state === 'freezer' && portion.due_on > this.today,
      discard: true,
      correct: fresh,
      remove: true,
      ate_expired: state === 'to_discard' && portion.due_on < this.day(-7),
    }
  }

  private allows(portion: Portion, gesture: GestureName) {
    const allowed = this.allowed(portion)
    return gesture === 'freeze' ? allowed.freeze !== 'no' : allowed[gesture]
  }

  private dishPortion(portion: Portion): Schemas['DishPortion'] {
    const { portion_id, version, for_person_id, place, due_on, planned_on } = portion
    const { cooked_on } = this.dish(portion.dish_id)
    return { portion_id, version, for_person_id, cooked_on, grams: 320, kcal: 480, protein_g: 28, values_unknown: false, values_estimated: false, place, state: this.state(portion), due_on, urgency: this.urgency(portion), planned_on, allowed: this.allowed(portion), take_out_releases_meal: false }
  }

  /** Les parts vivantes du plat, les plus pressées d'abord. */
  private portionsOf(dishId: string) {
    return this.portions.filter((portion) => portion.dish_id === dishId).sort((one, other) => one.due_on.localeCompare(other.due_on))
  }

  private detail(dishId: string): Schemas['DishDetail'] | null {
    const portions = this.portionsOf(dishId)
    if (portions.length === 0) return null
    const { label, short_name, cooked_on } = this.dish(dishId)
    return { dish: { dish_id: dishId, label, short_name, image_id: null, recipe_id: null, bought: false, cooked_on }, portions: portions.map((portion) => this.dishPortion(portion)) }
  }

  private fridgeDishes(place: Portion['place']): Schemas['FridgeDish'][] {
    return this.dishes.flatMap((dish) => {
      const here = this.portionsOf(dish.dish_id).filter((portion) => portion.place === place)
      const first = here[0]
      if (first === undefined) return []
      const planned = here.filter((portion) => portion.planned_on !== null && place === 'freezer')
      return [
        {
          dish_id: dish.dish_id,
          short_name: dish.short_name,
          image_id: null,
          cooked_on: dish.cooked_on,
          portions: here.length,
          to_discard: here.filter((portion) => this.state(portion) === 'to_discard').length,
          urgency: this.urgency(first),
          take_out: planned[0]?.planned_on ? { count: planned.length, day: planned[0].planned_on.day } : null,
        },
      ]
    })
  }

  /** La porte compte les parts bonnes du frigo ; une part à jeter n'est plus comptée (critère 13). */
  private door(): Schemas['Fridge'] {
    const inFridge = this.portions.filter((portion) => portion.place === 'fridge')
    const good = inFridge.filter((portion) => this.state(portion) !== 'to_discard')
    const goodDishes = [...new Set(good.map((portion) => portion.dish_id))]
    const toDiscard = this.portions.filter((portion) => this.state(portion) === 'to_discard').length
    const toTakeOut = this.takeOutChore()?.portion_ids.length ?? 0
    const single = goodDishes.length === 1 ? { portions: good.length, short_name: this.dish(goodDishes[0]!).short_name } : null
    const state = toDiscard > 0 ? 'to_discard' : toTakeOut > 0 ? 'to_take_out' : good.length === 0 ? 'empty' : 'ok'
    return { state, portions: good.length, dishes: goodDishes.length, single_dish: single, to_discard: toDiscard, to_take_out: toTakeOut }
  }

  /** La chose à sortir : les parts du congélateur prévues demain. */
  private takeOutChore(): Schemas['TakeOutChore'] | null {
    const planned = this.portions.filter((portion) => portion.place === 'freezer' && portion.planned_on?.day === this.day(1) && this.allowed(portion).take_out)
    const first = planned[0]
    if (first?.planned_on == null) return null
    const { dish_id, short_name } = this.dish(first.dish_id)
    const same = planned.filter((portion) => portion.dish_id === dish_id)
    return { kind: 'take_out', dish_id, dish_short_name: short_name, for: { day: first.planned_on.day, meal: first.planned_on.meal }, portion_ids: same.map((portion) => portion.portion_id) }
  }

  /** La chose à faire (§ 8) : jeter d'abord, puis sortir. */
  private chore(): Schemas['DiscardChore'] | Schemas['TakeOutChore'] | null {
    const expired = this.portions.filter((portion) => this.state(portion) === 'to_discard')
    const first = expired[0]
    if (first === undefined) return this.takeOutChore()
    const same = expired.filter((portion) => portion.dish_id === first.dish_id)
    const origin = first.place === 'freezer' ? 'freezer' : first.taken_out_on === null ? 'fridge' : 'taken_out'
    return {
      kind: 'discard',
      dish_id: first.dish_id,
      dish_short_name: this.dish(first.dish_id).short_name,
      due_on: first.due_on,
      origin,
      portion_ids: same.map((portion) => portion.portion_id),
      taken_out_on: first.taken_out_on,
    }
  }

  private fridgeView(): Schemas['FridgeView'] {
    return {
      server_now: this.serverNow,
      door: this.door(),
      bubble: this.chore() ?? { kind: 'all_fresh' },
      places: this.places(),
    }
  }

  private places(): Schemas['Places'] {
    const shelf = (place: StockPlace) =>
      this.products
        .filter((product) => product.place === place)
        .map(({ product_id, version, label, quantity, unit, due_on }) => ({ product_id, version, label, quantity, unit, due_on, to_check: due_on !== null && due_on < this.today }))
    return {
      fridge: { dishes: this.fridgeDishes('fridge'), products: shelf('fridge') },
      freezer: { dishes: this.fridgeDishes('freezer'), products: shelf('freezer') },
      pantry: { products: shelf('pantry') },
    }
  }

  private patch(outcome: Schemas['ChorePatchWithOutcome']['outcome']): Schemas['ChorePatchWithOutcome'] {
    return { chore: this.chore(), outcome, server_now: this.serverNow, worlds: { fridge: this.door() } }
  }

  private change(portion: Portion, change: Partial<Portion>) {
    Object.assign(portion, change, { version: portion.version + 1 })
  }

  /** Fait `apply` sur ces parts et garde de quoi l'annuler sous `id` : les parts d'avant, et leur version juste après. */
  private undoably(id: string, touched: readonly Portion[], apply: () => void) {
    const before = touched.map((portion) => ({ ...portion }))
    apply()
    const after = new Map(touched.flatMap((portion) => (this.find(portion.portion_id) === undefined ? [] : [[portion.portion_id, portion.version] as const])))
    this.undoable.set(id, { before, after })
  }

  /** Rend les parts d'avant si personne ne les a touchées depuis ; une part retirée (jetée) revient. */
  private undo(id: string) {
    const entry = this.undoable.get(id)
    if (entry === undefined) return { restored: [] as string[], notRestored: [] as string[] }
    this.undoable.delete(id)
    const restored: string[] = []
    const notRestored: string[] = []
    for (const before of entry.before) {
      const now = this.find(before.portion_id)
      const untouched = now === undefined ? !entry.after.has(before.portion_id) : now.version === entry.after.get(before.portion_id)
      if (!untouched) {
        notRestored.push(before.portion_id)
        continue
      }
      if (now === undefined) this.portions.push({ ...before, version: before.version + 1 })
      else Object.assign(now, before, { version: now.version + 1 })
      restored.push(before.portion_id)
    }
    return { restored, notRestored }
  }

  private gestureId() {
    this.written += 1
    return `00000000-0000-4000-8000-${String(0xb00 + this.written).padStart(12, '0')}`
  }

  private released(portions: readonly Portion[]): Schemas['ReleasedMeal'][] {
    return portions.flatMap((portion) => (portion.planned_on === null ? [] : [{ day: portion.planned_on.day, meal: portion.planned_on.meal, person_id: portion.planned_on.person_id }]))
  }

  /** Un geste de la fiche : tout ou rien, sur les parts à leur version lue (§ 10). */
  private gesture(dishId: string, gesture: GestureName, body: GestureBody) {
    const touched = body.parts.map((part) => this.find(part.portion_id))
    const changed = body.parts.some((part, index) => touched[index]?.version !== part.version)
    if (changed) return problem(409, 'parts_changees', { dish: this.detail(dishId) })
    const portions = touched as Portion[]
    const ineligible = portions.filter((portion) => !this.allows(portion, gesture))
    if (ineligible.length > 0) {
      const reason = gesture === 'take_out' ? 'take_out_too_late' : gesture === 'freeze' ? 'freeze_too_late' : 'to_discard'
      return problem(409, 'part_non_eligible', { dish: this.detail(dishId), parts: ineligible.map((portion) => ({ portion_id: portion.portion_id, reason })) })
    }
    // Ni corriger ni retirer ne s'annule (§ 10) : rien à garder.
    if (gesture === 'correct') {
      const released = this.recook(dishId, portions, body.cooked_on!)
      return { status: 200, json: { dish: this.detail(dishId), released_meals: released, week_patch: {} } }
    }
    const released = gesture === 'discard' || gesture === 'remove' || body.release_planned === true ? this.released(portions) : []
    if (gesture === 'remove') {
      this.discard(portions)
      return { status: 200, json: { dish: this.detail(dishId), released_meals: released, week_patch: {} } }
    }
    const id = body.id ?? this.gestureId()
    this.undoably(id, portions, () => {
      if (gesture === 'discard') this.discard(portions)
      else if (gesture === 'take_out') this.takeOut(portions)
      else for (const portion of portions) this.change(portion, { place: 'freezer', taken_out_on: null, due_on: this.day(90), planned_on: body.release_planned ? null : portion.planned_on })
    })
    const done = { outcome: 'done', gesture_id: id, undo_until: new Date(Date.parse(this.serverNow) + 30_000).toISOString(), dish: this.detail(dishId), week_patch: {} }
    return { status: 201, json: gesture === 'take_out' ? { ...done, released_meals: released, offers: [] } : { ...done, released_meals: released } }
  }

  private discard(portions: readonly Portion[]) {
    for (const portion of portions) this.portions.splice(this.portions.indexOf(portion), 1)
  }

  /** Sorties, les parts sont au frigo, à manger le lendemain au plus tard (§ 4.6). */
  private takeOut(portions: readonly Portion[]) {
    for (const portion of portions) this.change(portion, { place: 'fridge', taken_out_on: this.today, due_on: this.day(1) })
  }

  /**
   * Une autre cuisson décale la date de chaque part d'autant ; une part qu'elle rend déjà à jeter pour son repas le quitte (§ 4.2).
   * L'aperçu le dit sans rien changer (§ 9).
   */
  private recooked(dishId: string, portions: readonly Portion[], cooked_on: string) {
    const shift = daysBetween(this.dish(dishId).cooked_on, cooked_on)
    return portions.map((portion) => {
      const due_on = addDays(portion.due_on, shift)
      return { portion, due_on, expired: portion.planned_on !== null && portion.planned_on.day >= due_on }
    })
  }

  private correctionPreview(dishId: string, portionIds: readonly string[], cooked_on: string): Schemas['CorrectionPreview'] {
    const recooked = this.recooked(dishId, portionIds.flatMap((id) => this.find(id) ?? []), cooked_on)
    return { released_meals: this.released(recooked.flatMap(({ portion, expired }) => (expired ? [portion] : []))) }
  }

  private recook(dishId: string, portions: readonly Portion[], cooked_on: string): Schemas['ReleasedMeal'][] {
    const recooked = this.recooked(dishId, portions, cooked_on)
    const released = this.released(recooked.flatMap(({ portion, expired }) => (expired ? [portion] : [])))
    this.dish(dishId).cooked_on = cooked_on
    for (const { portion, due_on, expired } of recooked) this.change(portion, expired ? { due_on, planned_on: null } : { due_on })
    return released
  }

  private cancelGesture(gestureId: string) {
    const dishId = this.undoable.get(gestureId)?.before[0]?.dish_id
    if (this.undoExpired || dishId === undefined) return problem(409, 'annulation_trop_tard', { dish: dishId === undefined ? null : this.detail(dishId) })
    // Une part rendue retrouve son `planned_on` d'avant : ce monde ne prend jamais son repas entre-temps.
    const { restored, notRestored } = this.undo(gestureId)
    return { status: 200, json: { dish: this.detail(dishId), restored, not_restored: notRestored, lost_meals: [] } }
  }

  /** « Jeté » ou « Je les sors » sous la bulle : une part déjà réglée (par l'autre) ne l'est pas deux fois. */
  private resolveChore({ kind, portion_ids }: Schemas['ChoreResolution']) {
    const portions = portion_ids.flatMap((portionId) => {
      const portion = this.find(portionId)
      if (portion === undefined) return []
      return kind === 'discard' ? (this.state(portion) === 'to_discard' ? [portion] : []) : this.allowed(portion).take_out ? [portion] : []
    })
    if (portions.length === 0) return { status: 200, json: { patch: this.patch('already_done'), resolution_id: null, resolved: 0, skipped: portion_ids.length } }
    const id = this.gestureId()
    this.undoably(id, portions, () => (kind === 'discard' ? this.discard(portions) : this.takeOut(portions)))
    const outcome = portions.length === portion_ids.length ? 'done' : 'partly_done'
    return { status: 200, json: { patch: this.patch(outcome), resolution_id: id, resolved: portions.length, skipped: portion_ids.length - portions.length } }
  }

  private cancelChore(resolutionId: string) {
    if (this.undoExpired) return problem(409, 'annulation_trop_tard')
    const { restored } = this.undo(resolutionId)
    return { status: 200, json: { patch: this.patch('done'), restored: restored.length } }
  }

  private selections(dishId: string, gesture: GestureName, count: number) {
    const chosen = this.portionsOf(dishId).filter((portion) => this.allows(portion, gesture)).slice(0, count)
    return { portions: chosen.map(({ portion_id, version }) => ({ portion_id, version })) }
  }

  /** Le lot de « Ranger » : des parts, des produits nouveaux, des produits changés ; un produit tombé à zéro part, et revient en question des courses. */
  private storeBatch({ items }: Schemas['StockBatch']) {
    const changes: Schemas['StockChangeDone'][] = []
    const offers: Schemas['ShoppingOffer'][] = []
    for (const item of items) {
      if (item.type === 'dish') {
        const due = item.best_before ?? this.day(item.place === 'freezer' ? 90 : 3)
        this.stock(this.cook(item.label, this.today, 'check'), item.parts, item.place, due)
      } else if (item.type === 'product') {
        const { id, label, place, quantity = null, unit = null, best_before = null } = item
        this.products.push({ product_id: id, version: 1, label, quantity, unit, place, due_on: best_before })
      } else {
        const product = this.product(item.product_id)
        const before = { quantity: product.quantity, unit: product.unit }
        const now = product.quantity ?? 0
        const quantity = item.quantity ?? 0
        const left = { set: quantity, add: now + quantity, remove: now - quantity, finish: 0 }[item.change]
        if (left > 0) Object.assign(product, { quantity: left, version: product.version + 1 })
        else {
          this.products.splice(this.products.indexOf(product), 1)
          offers.push({ product_id: product.product_id, label: product.label, food_id: null })
        }
        changes.push({ product_id: product.product_id, label: product.label, place: product.place, before, after: left > 0 ? { quantity: left, unit: product.unit } : null })
      }
    }
    return { status: 201, json: { outcome: 'done', changes, shopping_offers: offers, places: this.places(), door: this.door() } satisfies Schemas['StockBatchDone'] }
  }

  private readRecap({ text }: { text: string }): Schemas['StockRecap'] {
    const items = this.readings.get(text) ?? []
    return { understood: items.length > 0, items, warnings: [] }
  }

  private write(path: string, body: unknown): { status: number; json?: unknown; contentType?: string } | null {
    const dishGesture = /^\/dishes\/([^/]+)\/(take-outs|freezings|discards|corrections|removals)$/.exec(path)
    if (dishGesture !== null) {
      const gesture = ({ 'take-outs': 'take_out', freezings: 'freeze', discards: 'discard', corrections: 'correct', removals: 'remove' } as const)[dishGesture[2] as 'take-outs']
      return this.gesture(dishGesture[1]!, gesture, body as GestureBody)
    }
    const gestureCancel = /^\/gestures\/([^/]+)\/cancellations$/.exec(path)
    if (gestureCancel !== null) return this.cancelGesture(gestureCancel[1]!)
    if (path === '/me/chore-resolutions') return this.resolveChore(body as Schemas['ChoreResolution'])
    const choreCancel = /^\/me\/chore-resolutions\/([^/]+)\/cancellations$/.exec(path)
    if (choreCancel !== null) return this.cancelChore(choreCancel[1]!)
    if (path === '/stock-recaps') return { status: 200, json: this.readRecap(body as { text: string }) }
    if (path === '/stock-batches') return this.storeBatch(body as Schemas['StockBatch'])
    if (path === '/shopping-lines') return { status: 201, json: { outcome: 'added', line_key: `label:${(body as { name: string }).name}`, version: 1 } }
    return null
  }

  private read(path: string, query: URLSearchParams, person: string): unknown {
    if (path === '/me') return ME[person]
    if (path === '/household') return { ...HOUSEHOLD, seats: 2, members: MEMBERS.map((member) => ({ ...member, is_me: member.id === person })) }
    if (path === '/me/fridge') return this.fridgeView()
    // Le monde du frigo ne tient pas de repas : aucun n'est à rattraper.
    if (path === '/me/catch-up') return { meals: [] }
    const selections = /^\/dishes\/([^/]+)\/selections$/.exec(path)
    if (selections !== null) return this.selections(selections[1]!, query.get('gesture') as GestureName, Number(query.get('count')))
    const preview = /^\/dishes\/([^/]+)\/correction-preview$/.exec(path)
    if (preview !== null) return this.correctionPreview(preview[1]!, query.getAll('portion_id'), query.get('cooked_on')!)
    const dish = /^\/dishes\/([^/]+)$/.exec(path)
    if (dish !== null) return this.detail(dish[1]!) ?? undefined
    return undefined
  }

  /** La photo part en `multipart/form-data` : le monde garde ce qu'elle visait et combien de photos sont parties, jamais leurs octets. */
  private look(form: Buffer | null) {
    const text = form?.toString('latin1') ?? ''
    this.sent.push({ path: '/stock-photo-recaps', body: { kind: /name="kind"\r\n\r\n(\w+)/.exec(text)?.[1] ?? null, photos: text.split('name="photo"').length - 1 } })
    const reading = this.photoReading
    if (!Array.isArray(reading)) return problem(reading.status, reading.code)
    return { json: { understood: reading.length > 0, items: reading, warnings: [] } satisfies Schemas['StockPhotoRecap'] }
  }

  private async serve(route: Route, person: string) {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    if (request.method() === 'GET') {
      const json = this.read(path, url.searchParams, person) ?? QUIET_POPOTE[url.pathname]
      return json === undefined ? route.fulfill(problem(404, 'introuvable')) : route.fulfill({ json })
    }
    if (path === '/stock-photo-recaps') return route.fulfill(this.look(request.postDataBuffer()))
    const key = request.headers()['idempotency-key'] ?? null
    const body = request.postDataJSON() as unknown
    this.sent.push({ path, body })
    const replayed = key === null ? undefined : this.replies.get(key)
    if (replayed !== undefined) return route.fulfill(replayed)
    const reply = this.write(path, body)
    if (reply === null) return route.fulfill(problem(404, 'introuvable'))
    if (key !== null) this.replies.set(key, reply as { status: number; json: unknown })
    return route.fulfill(reply)
  }
}
