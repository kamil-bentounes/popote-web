import { useMutation, useMutationState, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { removeRecipe, rereadCooking, sessionOptions } from '../api/ressources/cooking'
import {
  addLine,
  checkLine,
  LineChanged,
  moveLine,
  removeLine,
  reportAtHomeOut,
  setRecurring,
  shoppingListOptions,
  uncheckLine,
  type AddedLine,
  type Aisle,
  type AtHomeOut,
  type CheckedLine,
  type MovedLine,
  type NewItem,
  type Quantity,
  type RecipeToRemove,
  type RecurringLine,
  type RemovedLine,
  type ShoppingLine,
  type ShoppingList,
  type UncheckedLine,
} from '../api/ressources/shopping'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { isUncertain } from '../today/uncertain'

/**
 * Un geste sur une ligne, telle que la personne l'avait sous les yeux : sa version, et pour un cochage la quantité qu'elle affichait ;
 * ou un article ajouté, que son `id` identifie.
 */
type Gesture =
  | { kind: 'check'; line: ShoppingLine; taken: Quantity[]; key: CleIdempotence }
  | { kind: 'uncheck'; line: ShoppingLine }
  | { kind: 'out'; line: ShoppingLine; key: CleIdempotence }
  | { kind: 'remove'; line: ShoppingLine }
  | { kind: 'recurring'; line: ShoppingLine; recurring: boolean; key: CleIdempotence }
  | { kind: 'move'; line: ShoppingLine; aisle: Aisle; key: CleIdempotence }
  | { kind: 'add'; item: NewItem; key: CleIdempotence }

/**
 * Ce que la bulle dit d'un geste, à la place du compte des articles : la ligne a changé entre-temps (`by`, la personne qui l'a cochée,
 * quand la liste à jour le dit), le placard en a déjà utilisé une partie (`removed`, ce qui en est sorti dans chaque unité gardée), un
 * article est ajouté ou l'était déjà, une session est prête, la réponse s'est perdue et la liste relue ne montre pas le geste, ou le
 * serveur l'a refusé.
 */
export type ShoppingOutcome =
  | { kind: 'changed'; by: string | null }
  | { kind: 'used'; removed: Quantity[]; name: string }
  | { kind: 'added'; name: string }
  | { kind: 'ready' | 'already_on_list' | 'unsure' | 'refused' }

/** Où en est le geste d'une ligne : parti (`sending`), ou retenu par la page jusqu'au retour du réseau (`waiting`). */
export type LineProgress = 'sending' | 'waiting'

const GESTURE = ['courses', 'geste']

const linesOf = (list: ShoppingList) => [...list.aisles.flatMap((aisle) => aisle.lines), ...list.at_home]

/** Ce qu'un geste occupe : sa ligne, un geste à la fois ; un article ajouté, le sien. */
const slotOf = (gesture: Gesture) => (gesture.kind === 'add' ? gesture.item.id : gesture.line.line_key)

/** La liste relue montre-t-elle le geste fait ? Un article ajouté sous un autre nom (« sopalin ») ne s'y reconnaît pas : « Pas sûr ». */
function shows(list: ShoppingList, gesture: Gesture): boolean {
  const inAisles = list.aisles.flatMap((aisle) => aisle.lines)
  if (gesture.kind === 'add') {
    const name = gesture.item.name.toLocaleLowerCase('fr')
    return inAisles.some((each) => each.state === 'to_buy' && each.name.toLocaleLowerCase('fr') === name)
  }
  const key = gesture.line.line_key
  const now = inAisles.find((each) => each.line_key === key)
  switch (gesture.kind) {
    case 'check':
      return now?.taken != null
    case 'uncheck':
      return now !== undefined && now.taken === null
    case 'out':
      return !list.at_home.some((each) => each.line_key === key)
    case 'remove':
      return now === undefined
    case 'recurring':
      return now?.recurring === gesture.recurring
    case 'move':
      return list.aisles.some((aisle) => aisle.aisle === gesture.aisle && aisle.lines.some((each) => each.line_key === key))
  }
}

/** Ce qui est sorti du placard dans chaque unité qu'il n'avait plus en entier : « 0 g » quand rien n'en est sorti. */
const removedWhereKept = (removed: Quantity[], kept: Quantity[]) =>
  kept.map(({ unit }) => removed.find((each) => each.unit === unit) ?? { amount: 0, unit })

type Written = CheckedLine | UncheckedLine | AtHomeOut | RemovedLine | RecurringLine | MovedLine | AddedLine

function write(gesture: Gesture): Promise<Written> {
  switch (gesture.kind) {
    case 'check':
      return checkLine(gesture.line, gesture.taken, gesture.key)
    case 'uncheck':
      return uncheckLine(gesture.line)
    case 'out':
      return reportAtHomeOut(gesture.line, gesture.key)
    case 'remove':
      return removeLine(gesture.line)
    case 'recurring':
      return setRecurring(gesture.line, gesture.recurring, gesture.key)
    case 'move':
      return moveLine(gesture.line, gesture.aisle, gesture.key)
    case 'add':
      return addLine(gesture.item, gesture.key)
  }
}

/** Une recette déjà retirée du menu (l'autre téléphone, un envoi rejoué) : c'est fait. */
function unlessGone(error: unknown) {
  if (!(error instanceof ErreurApi && error.code === 'recette_introuvable')) throw error
}

/** Retirer ces recettes du menu, chacune à la version de sa session lue juste avant : deux recettes d'une session se suivent. */
async function removeRecipes(queryClient: QueryClient, recipes: RecipeToRemove[]) {
  for (const { session_id: id, recipe_id: recipeId } of recipes) {
    const { version } = await queryClient.fetchQuery({ ...sessionOptions(id), staleTime: 0 })
    await removeRecipe(id, recipeId, version).catch(unlessGone)
  }
}

interface ShoppingWritesOptions {
  me: string
  /** « Je n'en ai plus » est passé : la ligne va arriver dans un rayon. */
  onTakenOut: (lineKey: string) => void
  /** La ligne n'est pas retirée : ces recettes du menu la demandent (`remove_recipe`), c'est à la personne de dire. */
  onRecipesNeedIt: (line: ShoppingLine, recipes: RecipeToRemove[]) => void
  /** Le cochage de cette ligne a rendu une session prête : tout ce qu'elle demande est là. */
  onReady: (lineKey: string) => void
}

/**
 * Cocher, décocher, « Je n'en ai plus », ajouter, retirer, ranger, « Le remettre à chaque fois ». Rien ne change à l'écran avant la
 * réponse : la liste rendue par l'API remplace celle de la page. Un geste à la fois par ligne ; les gestes partent dans l'ordre des
 * appuis (`scope`), pour que la dernière liste rendue soit la plus récente. Sans réseau, un geste attend dans la mémoire de la page,
 * jamais dans le navigateur, et part au retour avec sa clé et sa version. Les rappels sont ceux de la mutation, non de `mutate` : une
 * réponse arrivée après le départ de l'écran met la liste à jour.
 */
export function useShoppingWrites({ me, onTakenOut, onRecipesNeedIt, onReady }: ShoppingWritesOptions) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<ShoppingOutcome | null>(null)
  // L'état de la mutation arrive au rendu suivant : deux appuis dans la même image partiraient tous deux sans cette garde.
  const sending = useRef(new Set<string>())

  // Une relecture partie pendant le geste rendrait la liste d'avant lui : annulée, elle n'écrase pas celle qu'il rend.
  const show = (list: ShoppingList) => {
    void queryClient.cancelQueries({ queryKey: shoppingListOptions.queryKey })
    queryClient.setQueryData(shoppingListOptions.queryKey, list)
  }

  const mutation = useMutation({
    mutationKey: GESTURE,
    scope: { id: 'courses' },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: write,
    onSuccess: (result, gesture) => {
      if ('shopping_list' in result) show(result.shopping_list)
      if ('kept' in result && result.kept.length > 0 && gesture.kind === 'uncheck') {
        setOutcome({ kind: 'used', removed: removedWhereKept(result.removed, result.kept), name: gesture.line.name })
      }
      if (gesture.kind === 'check' && 'ready_sessions' in result && result.ready_sessions.length > 0) {
        setOutcome({ kind: 'ready' })
        // L'entrée du monde et la session disent « Prête » à la prochaine lecture.
        for (const id of result.ready_sessions) void rereadCooking(queryClient, id)
        onReady(gesture.line.line_key)
      }
      if (gesture.kind === 'remove' && 'recipes' in result && result.outcome === 'remove_recipe') onRecipesNeedIt(gesture.line, result.recipes)
      if (gesture.kind === 'add' && 'line_key' in result) {
        setOutcome(result.outcome === 'added' ? { kind: 'added', name: gesture.item.name } : { kind: 'already_on_list' })
      }
      if (gesture.kind === 'out') onTakenOut(gesture.line.line_key)
      if (gesture.kind !== 'out' && gesture.kind !== 'add') return
      // L'API ne rend pas la liste : le geste reste « en cours » jusqu'à la liste relue, qui montre la ligne à sa nouvelle place.
      return queryClient.invalidateQueries({ queryKey: shoppingListOptions.queryKey })
    },
    onError: (error, gesture) => {
      if (error instanceof LineChanged) {
        show(error.list)
        const now = linesOf(error.list).find((each) => each.line_key === slotOf(gesture))
        const other = now?.checked_by != null && now.checked_by !== me ? now.checked_by : null
        return setOutcome({ kind: 'changed', by: other === null ? null : (error.list.checked_by[other]?.name ?? null) })
      }
      if (!isUncertain(error)) return setOutcome({ kind: 'refused' })
      // Le serveur a pu écrire : seule la liste relue le dit.
      return queryClient.fetchQuery({ ...shoppingListOptions, staleTime: 0 }).then(
        (fresh) => {
          if (!shows(fresh, gesture)) setOutcome({ kind: 'unsure' })
        },
        () => setOutcome({ kind: 'unsure' }),
      )
    },
    onSettled: (_result, _error, gesture) => {
      sending.current.delete(slotOf(gesture))
    },
  })

  const menu = useMutation({
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: (recipes: RecipeToRemove[]) => removeRecipes(queryClient, recipes),
    onError: (error) => setOutcome({ kind: isUncertain(error) ? 'unsure' : 'refused' }),
    // Retirée ou non, la liste relue dit ce que le menu demande encore.
    onSettled: (_result, _error, recipes) => {
      for (const id of new Set(recipes.map((recipe) => recipe.session_id))) void rereadCooking(queryClient, id)
      return queryClient.invalidateQueries({ queryKey: shoppingListOptions.queryKey })
    },
  })

  const progress = new Map(
    useMutationState({
      filters: { mutationKey: GESTURE, status: 'pending' },
      select: (pending) => [slotOf(pending.state.variables as Gesture), pending.state.isPaused] as const,
    }),
  )

  const start = (gesture: Gesture) => {
    if (sending.current.has(slotOf(gesture))) return false
    sending.current.add(slotOf(gesture))
    setOutcome(null)
    mutation.mutate(gesture)
    return true
  }

  return {
    outcome,
    /**
     * Où en est la ligne. `online` : sans réseau, un geste suspendu attend son retour ; en ligne, il attend seulement son tour derrière
     * un autre (`scope`), ce que la page ne dit pas.
     */
    progressOf: (lineKey: string, online: boolean): LineProgress | null => {
      const paused = progress.get(lineKey)
      if (paused === undefined) return null
      return paused && !online ? 'waiting' : 'sending'
    },
    /** Sans réseau, un geste au moins attend son retour dans la page. */
    waiting: (online: boolean) => !online && [...progress.values()].some((paused) => paused),
    /** Rend vrai si le geste part : faux pendant celui de la même ligne. */
    check: (line: ShoppingLine) => start({ kind: 'check', line, taken: line.to_buy, key: nouvelleCle() }),
    uncheck: (line: ShoppingLine) => start({ kind: 'uncheck', line }),
    takeOut: (line: ShoppingLine) => start({ kind: 'out', line, key: nouvelleCle() }),
    remove: (line: ShoppingLine) => start({ kind: 'remove', line }),
    setRecurring: (line: ShoppingLine, recurring: boolean) => start({ kind: 'recurring', line, recurring, key: nouvelleCle() }),
    move: (line: ShoppingLine, aisle: Aisle) => start({ kind: 'move', line, aisle, key: nouvelleCle() }),
    add: (name: string, quantity: Quantity | null) => start({ kind: 'add', item: { id: crypto.randomUUID(), name, quantity }, key: nouvelleCle() }),
    /** « Oui » à « Sans épinards, pas de lasagnes. » : ces recettes quittent le menu. */
    removeRecipes: (recipes: RecipeToRemove[]) => {
      setOutcome(null)
      menu.mutate(recipes)
    },
  }
}
