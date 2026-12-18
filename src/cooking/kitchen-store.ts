import type { CookingSession, SessionRecipe } from '../api/ressources/cooking'
import type { CardAhead, CardIngredient, CurrentCard, Kitchen, KitchenTimer, OtherCook, PendingGesture } from '../api/ressources/cooking-kitchen'

/*
 * Ce que l'écran de cuisine garde sur l'appareil (spec du monde Cuisiner, § 19 ; K-C14), pour qu'un onglet rechargé ou un téléphone
 * verrouillé sans réseau ne perde rien : dans IndexedDB, sous la clé (foyer, personne, session), le temps de la session seulement. Les
 * étapes (texte, durées), les minuteurs, les gestes pas encore envoyés, la clé du dernier « Fait », et ce qui nomme la session et ses
 * recettes ; jamais un prénom, un objectif, une valeur de nutrition ni un montant. Rien d'autre de l'appli ne s'écrit dans le navigateur
 * (`architecture.test.ts`).
 */

const DATABASE = 'popote-cuisine'
const STORE = 'cuisines'

/** Gardée plus longtemps, une cuisine est oubliée au démarrage de l'appli (§ 19). */
export const KEPT_FOR_MS = 24 * 60 * 60_000

/** Qui a posé ce qui est gardé : un geste en attente ne part que sous ce compte (§ 18, K-C14). */
export interface Owner {
  household: string
  person: string
}

/** Un « Fait » écrit : « Annuler le dernier Fait » rejoue sa clé, sans limite de temps, et l'API dit s'il peut encore l'être. */
export interface LastDone {
  gestureKey: string
  cookId: string | null
}

export interface KeptKitchen extends Owner {
  session: string
  /** L'écran de la personne à sa dernière lecture, réduit à la liste blanche (`whitelisted`). */
  kitchen: Kitchen
  /** L'heure de l'appareil à cette lecture : après un rechargement, la seule mesure du temps écoulé depuis. */
  readOn: number
  /** Les gestes pas encore envoyés, dans l'ordre des appuis. L'écran les fait d'identifiants, de clés et de durées : rien à filtrer. */
  pending: PendingGesture[]
  /** Le dernier « Fait » écrit, pour qu'un rechargement ne le rende pas inannulable ; absent d'une cuisine gardée par une version d'avant. */
  lastDone?: LastDone | null
  /**
   * Le jour de la session et ses recettes (titre, parts), qui la nomment à l'écran ; absents d'une cuisine gardée par une version
   * d'avant, ou quand la session ne s'était pas encore lue.
   */
  labels?: SessionLabels | null
  /** L'heure de l'appareil à la dernière écriture. */
  savedOn: number
}

export type SessionLabels = Pick<CookingSession, 'day' | 'created_on' | 'recipes'>

export const sameOwner = (one: Owner, other: Owner) => one.household === other.household && one.person === other.person

/** Garder une cuisine : elle remplace celle de la même clé. */
export async function keepKitchen(kept: KeptKitchen): Promise<void> {
  await inStore(
    'readwrite',
    (store) => {
      const named = kept.labels == null ? null : labels(kept.labels)
      store.put({ ...kept, kitchen: whitelisted(kept.kitchen), labels: named } satisfies KeptKitchen)
    },
    { create: true },
  )
}

type Food = NonNullable<CardIngredient['food']>
/** Une ligne gardée par une version d'avant : sans son `name`, ou d'avant les noms de tous les jours, son aliment sans `everyday_name`. */
type StoredIngredient = Omit<CardIngredient, 'food' | 'name'> &
  Partial<Pick<CardIngredient, 'name'>> & { food: (Omit<Food, 'everyday_name'> & Partial<Pick<Food, 'everyday_name'>>) | null }
type StoredCard<Card extends { ingredients: CardIngredient[] }> = Omit<Card, 'ingredients'> & { ingredients: StoredIngredient[] }

/**
 * Ce qu'une version d'avant a pu garder : une cuisine sans `undoable_dones` ni `without_food_ids`, des cartes d'avance sans
 * `after_done_min`, des lignes sans leur nom, des aliments sans leur nom de tous les jours.
 */
type StoredKitchen = Omit<KeptKitchen, 'kitchen'> & {
  kitchen: Omit<Kitchen, 'undoable_dones' | 'without_food_ids' | 'current' | 'ahead'> &
    Partial<Pick<Kitchen, 'undoable_dones' | 'without_food_ids'>> & {
      current: StoredCard<CurrentCard> | null
      ahead: (Omit<StoredCard<CardAhead>, 'after_done_min'> & Partial<Pick<CardAhead, 'after_done_min'>>)[]
    }
}

/** La cuisine gardée d'une session, la plus récente si deux comptes en avaient une (`forgetKitchens` l'empêche). */
export async function keptKitchenOf(session: string): Promise<KeptKitchen | null> {
  const kept = await inStore('readonly', (store) => store.index('session').getAll(session) as IDBRequest<StoredKitchen[]>)
  const latest = (kept ?? []).reduce<StoredKitchen | null>((found, each) => (found === null || each.savedOn > found.savedOn ? each : found), null)
  if (latest === null) return null
  const { current, ahead, undoable_dones, without_food_ids } = latest.kitchen
  return {
    ...latest,
    kitchen: {
      ...latest.kitchen,
      current: current === null ? null : { ...current, ingredients: current.ingredients.map(named) },
      ahead: ahead.map((card) => ({ ...card, after_done_min: card.after_done_min ?? null, ingredients: card.ingredients.map(named) })),
      // Sans la liste de l'API, aucun « Fait » ne se dit annulable : la prochaine lecture la rend.
      undoable_dones: undoable_dones ?? [],
      without_food_ids: without_food_ids ?? [],
    },
  }
}

/**
 * Sans réseau, rien ne relit les noms : le texte de la ligne tient lieu du sien (sa mesure s'y lit deux fois, le temps d'une cuisine), et
 * le nom de la table sans ses précisions (« Oignon, cru ») du nom de tous les jours.
 */
const named = ({ food, name, ...line }: StoredIngredient): CardIngredient => ({
  ...line,
  name: name ?? line.text,
  food: food === null ? null : { ...food, everyday_name: food.everyday_name ?? food.name.replace(/,.*/s, '').trim() },
})

/** Oublier les cuisines gardées que `which` désigne. */
export async function forgetKitchens(which: (kept: KeptKitchen) => boolean): Promise<void> {
  await inStore('readwrite', (store) => {
    const cursor = store.openCursor()
    cursor.onsuccess = () => {
      if (cursor.result === null) return
      if (which(cursor.result.value as KeptKitchen)) cursor.result.delete()
      cursor.result.continue()
    }
  })
}

/** Une cuisine de plus de 24 heures, d'un côté ou de l'autre : une horloge remise en arrière ne la garde pas pour toujours. */
export const isStale = (kept: KeptKitchen, now: number) => Math.abs(now - kept.savedOn) > KEPT_FOR_MS

/**
 * La liste blanche, champ par champ et à chaque niveau : un champ que l'API ajouterait n'est pas gardé (et le type refuse qu'on
 * l'oublie ici). Le prénom d'un cuisinier sans compte n'est jamais gardé, ni qui écoute en mains libres (un bail d'une minute) ; ce
 * que les autres ont à faire (« Aider ») ne sert pas sans réseau ; le bilan et la fin forcée sont des écrans d'après la cuisine.
 */
function whitelisted(kitchen: Kitchen): Kitchen {
  return {
    session_state: kitchen.session_state,
    my_cook_id: kitchen.my_cook_id,
    my_absent_cook_id: kitchen.my_absent_cook_id,
    hands_free: null,
    appliances_out: kitchen.appliances_out.map(({ appliance, out_since, waiting_recipes }) => ({
      appliance,
      out_since,
      waiting_recipes: waiting_recipes.map(({ recipe_id, removable }) => ({ recipe_id, removable })),
    })),
    current: kitchen.current === null ? null : currentCard(kitchen.current),
    waiting_for: kitchen.waiting_for.map(({ step_id, ready_in_min }) => ({ step_id, ready_in_min })),
    ahead: kitchen.ahead.map(cardAhead),
    progress: { done: kitchen.progress.done, total: kitchen.progress.total },
    finish_at: kitchen.finish_at,
    // Sans réseau, rien ne se refait : la fin gardée se dit.
    replanning: false,
    others: kitchen.others.map(otherCook),
    others_todo: [],
    timers: kitchen.timers.map(timer),
    finished: null,
    forced_finish: null,
    undoable_dones: [...kitchen.undoable_dones],
    without_food_ids: [...kitchen.without_food_ids],
    server_now: kitchen.server_now,
    sync_token: kitchen.sync_token,
  }
}

const currentCard = (card: CurrentCard): CurrentCard => ({
  step_id: card.step_id,
  nature: card.nature,
  label_code: card.label_code,
  text: card.text,
  duration_min: card.duration_min,
  appliance: card.appliance,
  temperature: card.temperature,
  recipe_ids: [...card.recipe_ids],
  passable: card.passable,
  given_at: card.given_at,
  ingredients: card.ingredients.map(ingredient),
})

const cardAhead = (card: CardAhead): CardAhead => ({
  step_id: card.step_id,
  nature: card.nature,
  label_code: card.label_code,
  text: card.text,
  duration_min: card.duration_min,
  appliance: card.appliance,
  temperature: card.temperature,
  recipe_ids: [...card.recipe_ids],
  passable: card.passable,
  not_before: card.not_before,
  after_done_min: card.after_done_min,
  ingredients: card.ingredients.map(ingredient),
})

const ingredient = ({ recipe_id, text, name, quantity, unit, food }: CardIngredient): CardIngredient => ({
  recipe_id,
  text,
  name,
  quantity,
  unit,
  food: food === null ? null : { id: food.id, name: food.name, everyday_name: food.everyday_name },
})

const otherCook = (cook: OtherCook): OtherCook => ({
  cook_id: cook.cook_id,
  person_id: cook.person_id,
  display_name: null,
  name: null,
  current: cook.current === null ? null : { step_id: cook.current.step_id, label_code: cook.current.label_code, text: cook.current.text },
})

const labels = ({ day, created_on, recipes }: SessionLabels): SessionLabels => ({ day, created_on, recipes: recipes.map(sessionRecipe) })

const sessionRecipe = ({ recipe_id, title, image_id, servings, recipe_servings }: SessionRecipe): SessionRecipe => ({
  recipe_id,
  title,
  image_id,
  servings,
  recipe_servings,
})

const timer = (each: KitchenTimer): KitchenTimer => ({
  id: each.id,
  step_id: each.step_id,
  label_code: each.label_code,
  appliance: each.appliance,
  recipe_ids: [...each.recipe_ids],
  state: each.state,
  ends_at: each.ends_at,
})

/**
 * La base, ou `null` si l'appareil n'en a pas encore et que `create` ne la demande pas : lire ou purger ne crée rien dans le
 * navigateur de qui n'a jamais cuisiné. Une création interrompue (la transaction de mise à niveau annulée) ne laisse aucune base.
 */
function open(create: boolean): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => {
      if (!create) {
        request.transaction!.abort()
        return
      }
      request.result.createObjectStore(STORE, { keyPath: ['household', 'person', 'session'] }).createIndex('session', 'session')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = (event) => {
      if (create || request.error?.name !== 'AbortError') return reject(request.error)
      event.preventDefault()
      resolve(null)
    }
  })
}

// Les opérations passent une à une, dans l'ordre des appels : une purge demandée après une écriture la suit toujours.
let previous: Promise<unknown> = Promise.resolve()

/** Une transaction, ouverte et refermée : rien ne reste ouvert entre deux lectures de l'écran, ni ne bloque une autre version de l'appli. */
function inStore<Result>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<Result> | void,
  { create = false } = {},
): Promise<Result | undefined> {
  const done = previous.then(() => transact(mode, work, create))
  previous = done.catch(() => undefined)
  return done
}

async function transact<Result>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<Result> | void,
  create: boolean,
): Promise<Result | undefined> {
  const database = await open(create)
  if (database === null) return undefined
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode)
      const request = work(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request?.result)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}
