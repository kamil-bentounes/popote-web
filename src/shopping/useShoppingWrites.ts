import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { delaiDeReprise, reessaie } from '../api/reprises'
import {
  checkLine,
  type AtHomeOut,
  type CheckedLine,
  type UncheckedLine,
  LineChanged,
  reportAtHomeOut,
  shoppingListOptions,
  uncheckLine,
  type Quantity,
  type ShoppingLine,
  type ShoppingList,
} from '../api/ressources/shopping'
import { isUncertain } from '../today/uncertain'

/** Un geste sur une ligne, telle que la personne l'avait sous les yeux : sa version, et pour un cochage la quantité qu'elle affichait. */
type Gesture =
  | { kind: 'check'; line: ShoppingLine; taken: Quantity[]; key: CleIdempotence }
  | { kind: 'uncheck'; line: ShoppingLine }
  | { kind: 'out'; line: ShoppingLine; key: CleIdempotence }

/**
 * Ce que la bulle dit d'un geste, à la place du compte des articles : la ligne a changé entre-temps (`by`, la personne qui l'a cochée,
 * quand la liste à jour le dit), le placard en a déjà utilisé une partie (`removed`, ce qui en est sorti dans chaque unité gardée), la
 * réponse s'est perdue et la liste relue ne montre pas le geste, ou le serveur l'a refusé.
 */
export type ShoppingOutcome =
  | { kind: 'changed'; by: string | null }
  | { kind: 'used'; removed: Quantity[]; name: string }
  | { kind: 'unsure' | 'refused' }

/** Où en est le geste d'une ligne : parti (`sending`), ou retenu par la page jusqu'au retour du réseau (`waiting`). */
export type LineProgress = 'sending' | 'waiting'

const GESTURE = ['courses', 'geste']

const linesOf = (list: ShoppingList) => [...list.aisles.flatMap((aisle) => aisle.lines), ...list.at_home]

/** La liste relue montre-t-elle le geste fait ? */
function shows(list: ShoppingList, { kind, line }: Gesture): boolean {
  if (kind === 'out') return !list.at_home.some((each) => each.line_key === line.line_key)
  const now = list.aisles.flatMap((aisle) => aisle.lines).find((each) => each.line_key === line.line_key)
  return kind === 'check' ? now?.taken != null : now?.taken == null
}

/** Ce qui est sorti du placard dans chaque unité qu'il n'avait plus en entier : « 0 g » quand rien n'en est sorti. */
const removedWhereKept = (removed: Quantity[], kept: Quantity[]) =>
  kept.map(({ unit }) => removed.find((each) => each.unit === unit) ?? { amount: 0, unit })

function write(gesture: Gesture): Promise<CheckedLine | UncheckedLine | AtHomeOut> {
  switch (gesture.kind) {
    case 'check':
      return checkLine(gesture.line, gesture.taken, gesture.key)
    case 'uncheck':
      return uncheckLine(gesture.line)
    case 'out':
      return reportAtHomeOut(gesture.line, gesture.key)
  }
}

/**
 * Cocher, décocher, « Je n'en ai plus ». Rien ne change à l'écran avant la réponse : la liste rendue par l'API remplace celle de la page.
 * Un geste à la fois par ligne ; les gestes partent dans l'ordre des appuis (`scope`), pour que la dernière liste rendue soit la plus
 * récente. Sans réseau, un geste attend dans la mémoire de la page, jamais dans le navigateur, et part au retour avec sa clé et sa
 * version. Les rappels sont ceux de la mutation, non de `mutate` : une réponse arrivée après le départ de l'écran met la liste à jour.
 */
export function useShoppingWrites({ me, onTakenOut }: { me: string; onTakenOut: (lineKey: string) => void }) {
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
      if ('kept' in result && result.kept.length > 0) {
        setOutcome({ kind: 'used', removed: removedWhereKept(result.removed, result.kept), name: gesture.line.name })
      }
      if (gesture.kind !== 'out') return
      onTakenOut(gesture.line.line_key)
      // La ligne reste « en cours » jusqu'à la liste relue : elle ne quitte « Déjà chez toi » qu'avec sa nouvelle place.
      return queryClient.invalidateQueries({ queryKey: shoppingListOptions.queryKey })
    },
    onError: (error, gesture) => {
      if (error instanceof LineChanged) {
        show(error.list)
        const now = linesOf(error.list).find((each) => each.line_key === gesture.line.line_key)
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
      sending.current.delete(gesture.line.line_key)
    },
  })

  const progress = new Map(
    useMutationState({
      filters: { mutationKey: GESTURE, status: 'pending' },
      select: (pending) => [(pending.state.variables as Gesture).line.line_key, pending.state.isPaused] as const,
    }),
  )

  const start = (gesture: Gesture) => {
    if (sending.current.has(gesture.line.line_key)) return false
    sending.current.add(gesture.line.line_key)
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
    /** Rend vrai si le geste part : faux pendant celui de la même ligne. */
    check: (line: ShoppingLine) => start({ kind: 'check', line, taken: line.to_buy, key: nouvelleCle() }),
    uncheck: (line: ShoppingLine) => start({ kind: 'uncheck', line }),
    takeOut: (line: ShoppingLine) => start({ kind: 'out', line, key: nouvelleCle() }),
  }
}
