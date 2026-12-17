import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { changeMeal, MealRefused, type MealChange, type MealChanged, type MealGuest } from '../../api/ressources/meals'
import { readTakenNotices, weekOptions, type PartTakenBubble, type Week } from '../../api/ressources/week'
import { reessaie } from '../../api/reprises'
import { useEnLigne } from '../../etats/reseau'
import type { Phrase } from '../../textes/budget'
import { week as texts } from '../../textes/week'
import { dishNamesOf, momentIn, refusalPhrase, takeOutPhrase, touchedByChange, type ChangeContext } from '../meal/phrases'
import { applyWeekPatch } from '../patch'
import type { Replacement } from './replacement'

/** Une réponse à la bulle. Son identifiant et sa clé naissent au toucher et se gardent d'un essai à l'autre. */
type TakenWrite =
  | { kind: 'replace'; change: MealChange; name: string; context: ChangeContext; key: CleIdempotence }
  | { kind: 'read'; ids: readonly string[]; lookAt: string | null; key: CleIdempotence }

/** Une réponse pas encore notée : son issue est inconnue (à rejouer à l'identique), ou elle est refusée sans raison à dire. */
export type TakenFailure = { status: 'uncertain' | 'refused'; write: TakenWrite }

// Le serveur traite encore la même clé : l'issue n'est pas connue, et rejouer la même clé ne fera pas la réponse deux fois.
const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

/**
 * La bulle d'une part que l'autre a mangée (§ 5, priorité 1 ; § 6.1). Avec un remplacement, « Oui » le pose sur mon premier repas
 * perdu et « Je verrai » laisse ce repas à remplir ; sans, « Je regarde » amène à ce repas. « Je verrai » et « Je regarde » lisent les
 * avis : la bulle passe à la suite. Popote dit ce qui est fait par `say`, la bulle de l'écran. Un seul envoi à la fois.
 */
export function usePartTaken({ say, lookAt }: { say: (phrase: Phrase | null) => void; lookAt: (day: string) => void }) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [failure, setFailure] = useState<TakenFailure | null>(null)

  const mutation = useMutation<MealChanged | Awaited<ReturnType<typeof readTakenNotices>>, Error, TakenWrite>({
    retry: reessaie,
    mutationFn: (write) => (write.kind === 'replace' ? changeMeal(write.change, write.key) : readTakenNotices(write.ids, write.key)),
    onSuccess: async (result, write) => {
      await applyWeekPatch(queryClient, result.week_patch)
      setFailure(null)
      if (write.kind === 'replace') {
        // Une part du congélateur se dit avec le soir où la sortir (§ 5.2), comme à la feuille d'un repas.
        const consequences = 'consequences' in result ? result.consequences : []
        say(takeOutPhrase(consequences, write.context) ?? texts.meal.moved(write.name, momentIn(write.context.today, write.change.day, write.change.meal), null))
      } else {
        say(null)
        if (write.lookAt !== null) lookAt(write.lookAt)
      }
    },
    onError: async (error, write) => {
      if (unknownOutcome(error)) setFailure({ status: 'uncertain', write })
      else if (error instanceof MealRefused && write.kind === 'replace') {
        if (error.weekPatch !== null) await applyWeekPatch(queryClient, error.weekPatch)
        else await queryClient.invalidateQueries({ queryKey: weekOptions.queryKey })
        setFailure(null)
        say(refusalPhrase(error, touchedByChange(write.change), write.context))
      } else setFailure({ status: 'refused', write })
    },
  })

  // L'état de la mutation ne se rend qu'après coup : deux appuis dans la même tâche (un double appui) le verraient libre tous les deux.
  const sending = useRef(false)
  const start = (write: TakenWrite) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    mutation.mutate(write, { onSettled: () => void (sending.current = false) })
  }

  return {
    failure,
    /** Hors ligne, la réponse attend le réseau : seule l'absence de réseau fait dire « En attente. ». */
    pending: mutation.isPaused && !online,
    busy: mutation.isPending,
    /** « Oui » : le remplacement se pose sur le repas perdu, pour moi seul. */
    accept: (week: Week, { lost, dish, slotVersion }: Replacement) => {
      const guest: MealGuest = { person_id: week.me, slot_version: slotVersion, plan: { kind: 'portion', dish_id: dish.dish_id, portion_id: dish.portion_id } }
      const change = { id: crypto.randomUUID(), day: lost.day, meal: lost.meal, persons: [guest] }
      const dishNames = new Map([...dishNamesOf(week), [dish.dish_id, dish.short_name]])
      const context = { today: week.today, me: week.me, people: week.people, dishNames }
      start({ kind: 'replace', change, name: dish.short_name, context, key: nouvelleCle() })
    },
    /** « Je verrai » (`lookAt` : `null`) ou « Je regarde » (le jour du repas perdu) : les avis de la bulle sont lus. */
    read: (bubble: PartTakenBubble, lookAt: string | null) => start({ kind: 'read', ids: bubble.ids, lookAt, key: nouvelleCle() }),
    /** Rejoue la réponse à l'issue inconnue, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: (failed: TakenFailure) => start(failed.write),
  }
}

export type PartTaken = ReturnType<typeof usePartTaken>
