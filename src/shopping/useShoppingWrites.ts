import { useMutation, useMutationState, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, estRefus } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { removeRecipe, rereadCooking, sessionOptions } from '../api/ressources/cooking'
import {
  addLine,
  checkLine,
  finishShopping,
  keepAtHome,
  LineChanged,
  moveLine,
  proposeReplacement,
  removeLine,
  reportAtHomeOut,
  reportNotFound,
  setRecurring,
  shoppingListOptions,
  substitute,
  uncheckLine,
  type AddedLine,
  type Aisle,
  type AtHomeLine,
  type AtHomeOut,
  type CheckedLine,
  type CompletionMode,
  type MovedLine,
  type NewItem,
  type NotFoundChoice,
  type NotFoundLine,
  type Proposal,
  type Quantity,
  type RecipeToRemove,
  type RecurringLine,
  type RemovedLine,
  type ShoppingLine,
  type ShoppingList,
  type SubstitutedLine,
  type UncheckedLine,
} from '../api/ressources/shopping'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { isUncertain } from '../today/uncertain'

/** Ce que « Pas trouvé » écrit : « Remplacer » cherche d'abord, sans rien écrire (`findReplacement`). */
type NotFoundAnswer = Exclude<NotFoundChoice, 'replace'>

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
  | { kind: 'not_found'; line: ShoppingLine; choice: NotFoundAnswer; key: CleIdempotence }
  | { kind: 'substitute'; line: ShoppingLine; proposal: Proposal; key: CleIdempotence }
  | { kind: 'at_home'; line: ShoppingLine; key: CleIdempotence }

/**
 * Ce que la bulle dit d'un geste, à la place du compte des articles : la ligne a changé entre-temps (`by`, la personne qui l'a cochée,
 * quand la liste à jour le dit), le placard en a déjà utilisé une partie (`removed`, ce qui en est sorti dans chaque unité gardée), un
 * article est ajouté ou l'était déjà, une session est prête, les courses sont finies (`left`, les articles gardés pour plus tard), le
 * remplaçant n'est plus sûr, plus aucune recette ne demande la ligne de « Non, j'en ai », la réponse s'est perdue et la liste relue ne
 * montre pas le geste, le serveur l'a refusé, ou Popote a atteint sa limite du jour.
 */
export type ShoppingOutcome =
  | { kind: 'changed'; by: string | null }
  | { kind: 'used'; removed: Quantity[]; name: string }
  | { kind: 'added'; name: string }
  | { kind: 'finished'; left: number }
  | { kind: 'kept'; left: number }
  | { kind: 'ready' | 'already_on_list' | 'substitute_refused' | 'not_for_a_recipe' | 'unsure' | 'refused' | 'day_limit' }

/** La réponse à « Remplacer » : un remplaçant sûr, ou aucun ; `allergiesKnown` faux, il ne tient pas compte d'allergies que Popote ignore. */
export interface Replacement {
  proposal: Proposal | null
  allergiesKnown: boolean
}

/** « Remplacer » n'a pas pu chercher : la question se repose, rien n'a été écrit. */
export const SEARCH_FAILED = 'search_failed'

/** Une ligne qui retient sa session après « J'ai fini » : la question de « Pas trouvé », pour les recettes de cette session. */
export interface BlockingLine {
  line: ShoppingLine
  recipes: RecipeToRemove[]
}

/** « J'ai fini » : les sessions en courses, dans l'ordre, chacune sous sa clé, et le nombre d'articles qui restaient. */
interface Finish {
  sessions: { id: string; key: CleIdempotence }[]
  mode: CompletionMode
  left: number
}

/** Où en est le geste d'une ligne : parti (`sending`), ou retenu par la page jusqu'au retour du réseau (`waiting`). */
export type LineProgress = 'sending' | 'waiting'

const GESTURE = ['courses', 'geste']

const inAislesOf = (list: ShoppingList) => list.aisles.flatMap((aisle) => aisle.lines)
const linesOf = (list: ShoppingList) => [...inAislesOf(list), ...list.at_home]

/** Ce qu'un geste occupe : sa ligne, un geste à la fois ; un article ajouté, le sien. */
const slotOf = (gesture: Gesture) => (gesture.kind === 'add' ? gesture.item.id : gesture.line.line_key)

/** La liste relue montre-t-elle le geste fait ? Un article ajouté sous un autre nom (« sopalin ») ne s'y reconnaît pas : « Pas sûr ». */
function shows(list: ShoppingList, gesture: Gesture): boolean {
  const inAisles = inAislesOf(list)
  if (gesture.kind === 'add') {
    const name = gesture.item.name.toLocaleLowerCase('fr')
    return inAisles.some((each) => each.state === 'to_buy' && each.name.toLocaleLowerCase('fr') === name)
  }
  const key = gesture.line.line_key
  const now = inAisles.find((each) => each.line_key === key)
  switch (gesture.kind) {
    case 'check':
      return now?.state === 'checked'
    case 'uncheck':
      return now !== undefined && now.taken === null
    case 'out':
      return !list.at_home.some((each) => each.line_key === key)
    case 'remove':
    case 'substitute':
      return now === undefined
    case 'not_found':
      return gesture.choice === 'later' ? now?.state === 'to_resume' : now === undefined
    case 'at_home':
      return list.at_home.some((each) => each.line_key === key)
    case 'recurring':
      return now?.recurring === gesture.recurring
    case 'move':
      return list.aisles.some((aisle) => aisle.aisle === gesture.aisle && aisle.lines.some((each) => each.line_key === key))
  }
}

/** Ce qui est sorti du placard dans chaque unité qu'il n'avait plus en entier : « 0 g » quand rien n'en est sorti. */
const removedWhereKept = (removed: Quantity[], kept: Quantity[]) =>
  kept.map(({ unit }) => removed.find((each) => each.unit === unit) ?? { amount: 0, unit })

type Written = CheckedLine | UncheckedLine | AtHomeOut | RemovedLine | RecurringLine | MovedLine | AddedLine | NotFoundLine | SubstitutedLine | AtHomeLine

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
    case 'not_found':
      return reportNotFound(gesture.line, gesture.choice, gesture.key)
    case 'substitute':
      return substitute(gesture.line, gesture.proposal, gesture.key)
    case 'at_home':
      return keepAtHome(gesture.line, gesture.key)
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

/** Chaque session l'une après l'autre : une reprise rejoue les mêmes clés, et l'API n'écrit qu'une fois celles déjà passées. */
async function finishAll({ sessions, mode }: Finish) {
  const blocking: { sessionId: string; lineKeys: string[] }[] = []
  for (const { id, key } of sessions) blocking.push({ sessionId: id, lineKeys: (await finishShopping(id, mode, key)).blocking })
  return blocking
}

/**
 * Les lignes qui retiennent une session, dans la liste relue (`keep_them` les a changées), avec les recettes de cette session qui les
 * demandent : celles d'une autre session ne sont pas à retirer.
 */
async function blockingLines(queryClient: QueryClient, list: ShoppingList, blocking: Awaited<ReturnType<typeof finishAll>>) {
  const held = await Promise.all(
    blocking
      .filter(({ lineKeys }) => lineKeys.length > 0)
      .map(async ({ sessionId, lineKeys }) => ({ lineKeys, session: await queryClient.fetchQuery({ ...sessionOptions(sessionId), staleTime: 0 }) })),
  )
  return inAislesOf(list).flatMap((line): BlockingLine[] => {
    const recipes = held
      .filter(({ lineKeys }) => lineKeys.includes(line.line_key))
      .flatMap(({ session }) =>
        session.recipes
          .filter((recipe) => line.for.recipes.some((each) => each.recipe_id === recipe.recipe_id))
          .map((recipe) => ({ session_id: session.id, recipe_id: recipe.recipe_id, title: recipe.title })),
      )
    return recipes.length > 0 ? [{ line, recipes }] : []
  })
}

/**
 * Les questions de « J'ai fini » encore à poser, sur la liste relue : une ligne partie ou prise ne retient plus la session, et une
 * recette déjà retirée du menu n'est plus à retirer. La ligne relue porte sa version du moment, celle qu'attend « Non, j'en ai ».
 */
function stillBlocking(list: ShoppingList | undefined, questions: BlockingLine[]) {
  if (list === undefined) return questions
  const lines = new Map(inAislesOf(list).map((line) => [line.line_key, line]))
  return questions.flatMap(({ line, recipes }): BlockingLine[] => {
    const fresh = lines.get(line.line_key)
    if (fresh === undefined || fresh.state === 'checked') return []
    const left = recipes.filter((recipe) => fresh.for.recipes.some((each) => each.recipe_id === recipe.recipe_id))
    return left.length > 0 ? [{ line: fresh, recipes: left }] : []
  })
}

/**
 * Popote ne peut pas chercher de remplaçant : la table des voisins n'en avait déjà pas. C'est une réponse (aucun remplaçant sûr), et
 * non un amont absent qu'un nouvel essai guérirait.
 */
const cannotSearch = (error: Error) => estRefus(error, 503, 'pas_encore_possible') || estRefus(error, 503, 'assistant_indisponible')

interface ShoppingWritesOptions {
  me: string
  /** « Je n'en ai plus » est passé : la ligne va arriver dans un rayon. */
  onTakenOut: (lineKey: string) => void
  /**
   * La ligne n'est pas retirée : ces recettes du menu la demandent (`remove_recipe`), c'est à la personne de dire. `notFound` : la
   * question suit « Pas trouvé › On fait sans », et non « Retirer ».
   */
  onRecipesNeedIt: (line: ShoppingLine, recipes: RecipeToRemove[], notFound: boolean) => void
  /** Le cochage de cette ligne a rendu une session prête : tout ce qu'elle demande est là. */
  onReady: (lineKey: string) => void
  /** « Pas trouvé » est passé, la liste relue : la ligne `lineKey` est devenue `now` (son remplaçant), ou elle est partie. */
  onNotFoundDone: (lineKey: string, now: string) => void
  /** « J'ai fini » laisse des sessions retenues par ces lignes : une question pour chacune. */
  onBlocked: (lines: BlockingLine[]) => void
}

/**
 * Cocher, décocher, « Je n'en ai plus », ajouter, retirer, ranger, « Le remettre à chaque fois ». Rien ne change à l'écran avant la
 * réponse : la liste rendue par l'API remplace celle de la page. Un geste à la fois par ligne ; les gestes partent dans l'ordre des
 * appuis (`scope`), pour que la dernière liste rendue soit la plus récente. Sans réseau, un geste attend dans la mémoire de la page,
 * jamais dans le navigateur, et part au retour avec sa clé et sa version. Les rappels sont ceux de la mutation, non de `mutate` : une
 * réponse arrivée après le départ de l'écran met la liste à jour.
 */
export function useShoppingWrites({ me, onTakenOut, onRecipesNeedIt, onReady, onNotFoundDone, onBlocked }: ShoppingWritesOptions) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<ShoppingOutcome | null>(null)
  // L'état de la mutation arrive au rendu suivant : deux appuis dans la même image partiraient tous deux sans cette garde.
  const sending = useRef(new Set<string>())

  // Une relecture partie pendant le geste rendrait la liste d'avant lui : annulée, elle n'écrase pas celle qu'il rend.
  const show = (list: ShoppingList) => {
    void queryClient.cancelQueries({ queryKey: shoppingListOptions.queryKey })
    queryClient.setQueryData(shoppingListOptions.queryKey, list)
  }
  const reread = () => queryClient.invalidateQueries({ queryKey: shoppingListOptions.queryKey })

  // Une ligne que l'autre a changée rend la liste à jour : rien n'est écrit, la bulle dit pourquoi.
  const changed = (error: LineChanged, lineKey: string) => {
    show(error.list)
    if (error.code === 'remplacant_refuse') return setOutcome({ kind: 'substitute_refused' })
    if (error.code === 'pas_une_recette') return setOutcome({ kind: 'not_for_a_recipe' })
    const now = linesOf(error.list).find((each) => each.line_key === lineKey)
    const other = now?.checked_by != null && now.checked_by !== me ? now.checked_by : null
    setOutcome({ kind: 'changed', by: other === null ? null : (error.list.checked_by[other]?.name ?? null) })
  }

  const mutation = useMutation({
    mutationKey: GESTURE,
    scope: { id: 'courses' },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: write,
    onSuccess: async (result, gesture) => {
      if ('shopping_list' in result) show(result.shopping_list)
      if ('kept' in result && result.kept.length > 0 && gesture.kind === 'uncheck') {
        setOutcome({ kind: 'used', removed: removedWhereKept(result.removed, result.kept), name: gesture.line.name })
      }
      if (gesture.kind !== 'add' && 'ready_sessions' in result && result.ready_sessions.length > 0) {
        setOutcome({ kind: 'ready' })
        // L'entrée du monde et la session disent « Prête » à la prochaine lecture.
        for (const id of result.ready_sessions) void rereadCooking(queryClient, id)
        onReady(gesture.line.line_key)
      }
      if ('recipes' in result && result.outcome === 'remove_recipe' && gesture.kind !== 'add') {
        onRecipesNeedIt(gesture.line, result.recipes, gesture.kind === 'not_found')
      }
      if (gesture.kind === 'add' && 'line_key' in result) {
        setOutcome(result.outcome === 'added' ? { kind: 'added', name: gesture.item.name } : { kind: 'already_on_list' })
      }
      if (gesture.kind === 'out') onTakenOut(gesture.line.line_key)
      // L'API ne rend pas la liste : le geste reste « en cours » jusqu'à la liste relue, qui montre la ligne à sa nouvelle place.
      if (gesture.kind === 'out' || gesture.kind === 'add') return reread()
      // `remove_recipe` n'a rien écrit : la question des recettes suit.
      if ((gesture.kind !== 'not_found' && gesture.kind !== 'substitute') || result.outcome === 'remove_recipe') return
      await reread()
      onNotFoundDone(gesture.line.line_key, 'line_key' in result ? result.line_key : gesture.line.line_key)
    },
    onError: (error, gesture) => {
      if (error instanceof LineChanged) return changed(error, slotOf(gesture))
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

  // « Remplacer » n'écrit rien : il n'attend pas le tour des gestes, et « Je repasserai » reste possible pendant qu'il cherche.
  const replacement = useMutation({
    retry: (count, error) => !cannotSearch(error) && reessaie(count, error),
    retryDelay: delaiDeReprise,
    mutationFn: proposeReplacement,
    onError: (error, line) => {
      if (error instanceof LineChanged) return changed(error, line.line_key)
      if (estRefus(error, 429, 'limite_assistant')) setOutcome({ kind: 'day_limit' })
    },
  })

  const finish = useMutation({
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: finishAll,
    onSuccess: async (blocking, { sessions, mode, left }) => {
      for (const { id } of sessions) void rereadCooking(queryClient, id)
      await reread()
      if (blocking.every(({ lineKeys }) => lineKeys.length === 0)) return setOutcome({ kind: 'finished', left })
      // « Je repasserai » a marqué ces lignes « à reprendre » : la session les attend, rien n'est à retirer du menu (§ 9.4).
      if (mode === 'keep_them') return setOutcome({ kind: 'kept', left })
      const list = queryClient.getQueryData(shoppingListOptions.queryKey)
      if (list !== undefined) onBlocked(await blockingLines(queryClient, list, blocking))
    },
    onError: (error) => setOutcome({ kind: isUncertain(error) ? 'unsure' : 'refused' }),
  })

  const pending = useMutationState({
    filters: { mutationKey: GESTURE, status: 'pending' },
    select: (each) => ({ gesture: each.state.variables as Gesture, paused: each.state.isPaused }),
  })
  const progress = new Map(pending.map(({ gesture, paused }) => [slotOf(gesture), paused]))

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
    /** Sans réseau, les articles ajoutés qui attendent son retour : aucune ligne de la liste ne les montre encore. */
    waitingAdds: (online: boolean) =>
      online ? [] : pending.flatMap(({ gesture, paused }) => (paused && gesture.kind === 'add' ? [gesture.item.name] : [])),
    /** Rend vrai si le geste part : faux pendant celui de la même ligne. */
    check: (line: ShoppingLine) => start({ kind: 'check', line, taken: line.to_buy, key: nouvelleCle() }),
    uncheck: (line: ShoppingLine) => start({ kind: 'uncheck', line }),
    takeOut: (line: ShoppingLine) => start({ kind: 'out', line, key: nouvelleCle() }),
    remove: (line: ShoppingLine) => start({ kind: 'remove', line }),
    setRecurring: (line: ShoppingLine, recurring: boolean) => start({ kind: 'recurring', line, recurring, key: nouvelleCle() }),
    move: (line: ShoppingLine, aisle: Aisle) => start({ kind: 'move', line, aisle, key: nouvelleCle() }),
    add: (name: string, quantity: Quantity | null) => start({ kind: 'add', item: { id: crypto.randomUUID(), name, quantity }, key: nouvelleCle() }),
    /** « Je repasserai » ou « On fait sans » à « Pas d'épinards ? » ; « Non, je le fais sans » à la question des recettes qui suit. */
    notFound: (line: ShoppingLine, choice: NotFoundAnswer) => start({ kind: 'not_found', line, choice, key: nouvelleCle() }),
    /**
     * « Remplacer » : la réponse ; rien quand la ligne a changé ou que Popote a atteint sa limite (la bulle le dit) ; `SEARCH_FAILED` pour
     * toute autre erreur, qui n'a rien pu écrire.
     */
    findReplacement: async (line: ShoppingLine): Promise<Replacement | typeof SEARCH_FAILED | null> => {
      setOutcome(null)
      try {
        const answer = await replacement.mutateAsync(line)
        return { proposal: answer.proposal, allergiesKnown: answer.allergies_known }
      } catch (error) {
        if (error instanceof LineChanged || estRefus(error, 429, 'limite_assistant')) return null
        return error instanceof Error && cannotSearch(error) ? { proposal: null, allergiesKnown: true } : SEARCH_FAILED
      }
    },
    /** « D'accord » au remplaçant proposé. */
    substitute: (line: ShoppingLine, proposal: Proposal) => start({ kind: 'substitute', line, proposal, key: nouvelleCle() }),
    /** « Non, j'en ai » : la ligne passe dans « Déjà chez toi ». */
    keepAtHome: (line: ShoppingLine) => start({ kind: 'at_home', line, key: nouvelleCle() }),
    /** « J'ai fini » pour ces sessions, `left` articles encore à prendre. */
    finish: (sessionIds: string[], mode: CompletionMode, left: number) => {
      setOutcome(null)
      finish.mutate({ sessions: sessionIds.map((id) => ({ id, key: nouvelleCle() })), mode, left })
    },
    finishing: finish.isPending,
    /** « Oui » est parti : le menu change, puis la liste se relit. */
    changingMenu: menu.isPending,
    /**
     * « Oui » à « Sans épinards, pas de lasagnes. » : ces recettes quittent le menu. Rendue la liste relue, que le menu ait changé ou
     * non (la bulle dit un refus) : jamais rejetée.
     */
    removeRecipes: (recipes: RecipeToRemove[]): Promise<void> => {
      setOutcome(null)
      return menu.mutateAsync(recipes).then(
        () => undefined,
        () => undefined,
      )
    },
    /** Ce qui reste à demander de ces questions, sur la liste en cache. */
    stillBlocking: (questions: BlockingLine[]) => stillBlocking(queryClient.getQueryData(shoppingListOptions.queryKey), questions),
  }
}
