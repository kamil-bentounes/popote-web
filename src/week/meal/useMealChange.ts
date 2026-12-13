import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { changeMeal, MealRefused, type MealChange, type MealChanged, type MealGuest } from '../../api/ressources/meals'
import { reessaie } from '../../api/reprises'
import { weekOptions, type Week, type WeekMeal } from '../../api/ressources/week'
import { useEnLigne } from '../../etats/reseau'
import type { Phrase } from '../../textes/budget'
import type { MealEntry } from '../entries'
import { mergePatch, type WeekPatch } from '../patch'
import type { PlacementStep } from '../placement/usePlacement'
import { changePhrase, dishNamesOf, refusalPhrase, type ChangeContext } from './phrases'

/** Le repas dont la feuille est ouverte, et la ligne touchée : ses convives sont ceux que le changement touche. */
export interface MealTarget {
  day: string
  meal: WeekMeal
  entry: MealEntry
  /** Les deux membres sont montrés : « Pour qui ? » a un sens. */
  together: boolean
}

/** Un changement. Son identifiant et sa clé naissent au toucher et se gardent d'un essai à l'autre. */
interface MealWrite {
  change: MealChange
  key: CleIdempotence
  context: ChangeContext
  /** L'étape du placement quand le changement part : la phrase qu'il laisse s'efface dès que le placement avance. */
  during: PlacementStep
}

/** Une écriture pas encore notée : son issue est inconnue (à rejouer à l'identique), ou elle est refusée sans raison à dire. */
export type MealFailure = { status: 'uncertain' | 'refused'; write: MealWrite }

// Le serveur traite encore la même clé : l'issue n'est pas connue, et rejouer la même clé ne fera pas le changement deux fois.
const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

/**
 * Changer un repas (§ 5.2) : la feuille d'un repas et son écriture, tout ou rien. Fait ou refusé pour une raison connue, la feuille se
 * ferme, la semaine se montre telle que le serveur l'a relue, Popote dit ce que le changement entraîne ou pourquoi il n'est pas fait,
 * et le focus va à sa bulle. Un seul envoi à la fois, même sous un double appui.
 */
export function useMealChange({ step, land }: { step: PlacementStep; land: () => void }) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [target, setTarget] = useState<MealTarget | null>(null)
  const [open, setOpen] = useState(false)
  const [failure, setFailure] = useState<MealFailure | null>(null)
  const [said, setSaid] = useState<{ phrase: Phrase | null; during: PlacementStep } | null>(null)
  // Fermée par une écriture, la feuille rend le focus à la bulle, qui dit la suite ; fermée par la personne, au repas touché.
  const landsOnBubble = useRef(false)

  const applyPatch = async (patch: WeekPatch) => {
    // Une lecture partie avant l'écriture ne doit pas remettre l'ancienne semaine par-dessus celle que le serveur vient de rendre.
    await queryClient.cancelQueries({ queryKey: weekOptions.queryKey })
    const current = queryClient.getQueryData<Week>(weekOptions.queryKey)
    const merged = current === undefined ? null : mergePatch(current, patch)
    if (merged === null) await queryClient.invalidateQueries({ queryKey: weekOptions.queryKey })
    else queryClient.setQueryData(weekOptions.queryKey, merged)
  }

  const finish = (write: MealWrite, phrase: Phrase | null) => {
    setFailure(null)
    setSaid({ phrase, during: write.during })
    landsOnBubble.current = true
    setOpen(false)
  }

  const refused = async (refusal: MealRefused, write: MealWrite) => {
    if (refusal.weekPatch !== null) await applyPatch(refusal.weekPatch)
    // Un repas passé ou hors d'atteinte : le jour a tourné depuis la lecture, la semaine se relit.
    else if (refusal.refusal === 'repas_passe' || refusal.refusal === 'cible_impossible') await queryClient.invalidateQueries({ queryKey: weekOptions.queryKey })
    finish(write, refusalPhrase(refusal, write.change, write.context))
  }

  const mutation = useMutation<MealChanged, Error, MealWrite>({
    retry: reessaie,
    mutationFn: (write) => changeMeal(write.change, write.key),
    onSuccess: async (changed, write) => {
      await applyPatch(changed.week_patch)
      finish(write, changePhrase(changed.consequences, write.change, write.context))
    },
    onError: async (error, write) => {
      if (unknownOutcome(error)) setFailure({ status: 'uncertain', write })
      else if (error instanceof MealRefused) await refused(error, write)
      else setFailure({ status: 'refused', write })
    },
  })

  // L'état de la mutation ne se rend qu'après coup : deux appuis dans la même tâche (un double appui) le verraient libre tous les deux.
  const sending = useRef(false)
  const start = (write: MealWrite) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    mutation.mutate(write, { onSettled: () => void (sending.current = false) })
  }

  return {
    target,
    open,
    failure,
    /** Ce que Popote dit du dernier changement, tant que le placement n'a pas bougé depuis ; `null` : la bulle garde sa phrase. */
    phrase: said !== null && said.during === step ? said.phrase : null,
    /** Hors ligne, l'écriture attend le réseau : seule l'absence de réseau fait dire « En attente. ». */
    pending: mutation.isPaused && !online,
    busy: mutation.isPending,
    /**
     * Toucher un repas : sa feuille s'ouvre, sans rien de l'essai d'un autre repas. Tant qu'un changement part (hors ligne, il attend
     * le réseau), c'est sa feuille qui se rouvre et dit où il en est : une autre feuille recevrait sa réponse.
     */
    show: (meal: MealTarget) => {
      if (!sending.current) {
        setFailure(null)
        setTarget(meal)
      }
      setOpen(true)
    },
    /** La personne ferme la feuille. */
    dismiss: () => setOpen(false),
    /** La feuille fermée : le focus va à la bulle si une écriture l'a fermée. */
    afterClose: () => {
      if (!landsOnBubble.current) return
      landsOnBubble.current = false
      land()
    },
    /** Écrit le changement des convives `persons` du repas ouvert ; `dishNames` nomme un plat que la semaine ne montre pas encore. */
    change: (week: Week, persons: MealGuest[], dishNames: ReadonlyMap<string, string> = new Map()) => {
      if (target === null) return
      const context = { today: week.today, me: week.me, people: week.people, dishNames: new Map([...dishNamesOf(week), ...dishNames]) }
      const change = { id: crypto.randomUUID(), day: target.day, meal: target.meal.meal, persons }
      start({ change, key: nouvelleCle(), context, during: step })
    },
    /** Rejoue l'écriture à l'issue inconnue, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: (failed: MealFailure) => start(failed.write),
  }
}

export type MealChangeState = ReturnType<typeof useMealChange>
