import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import {
  changeMeal,
  MealRefused,
  moveMeal,
  type MealChange,
  type MealChanged,
  type MealGuest,
  type MealMove,
  type MealMoved,
  type MealMoveEnd,
} from '../../api/ressources/meals'
import { reessaie } from '../../api/reprises'
import { weekOptions, type Week, type WeekMeal } from '../../api/ressources/week'
import { useEnLigne } from '../../etats/reseau'
import type { Phrase } from '../../textes/budget'
import { week as texts } from '../../textes/week'
import { mealEntries, type MealEntry } from '../entries'
import { mergePatch, type WeekPatch } from '../patch'
import type { PlacementStep } from '../placement/usePlacement'
import { changePhrase, dishNamesOf, movePhrase, refusalPhrase, touchedByChange, touchedByMove, type ChangeContext, type MoveNames } from './phrases'

/** Le repas dont la feuille est ouverte, et la ligne touchée : ses convives sont ceux que le changement touche. */
export interface MealTarget {
  day: string
  meal: WeekMeal
  entry: MealEntry
  /** Les deux membres sont montrés : « Pour qui ? » a un sens. */
  together: boolean
}

/** La version lue de la case d'un membre à ce repas ; 0 s'il n'en a pas encore. */
export const versionOf = (meal: WeekMeal, personId: string) => meal.slots.find((slot) => slot.person_id === personId)?.version ?? 0

/** Un changement ou un déplacement. Son identifiant et sa clé naissent au toucher et se gardent d'un essai à l'autre. */
type MealWrite = {
  key: CleIdempotence
  context: ChangeContext
  /** L'étape du placement quand l'écriture part : la phrase qu'elle laisse s'efface dès que le placement avance. */
  during: PlacementStep
} & ({ kind: 'change'; change: MealChange } | { kind: 'move'; move: MealMove; names: MoveNames })

/** Une écriture pas encore notée : son issue est inconnue (à rejouer à l'identique), ou elle est refusée sans raison à dire. */
export type MealFailure = { status: 'uncertain' | 'refused'; write: MealWrite }

// Le serveur traite encore la même clé : l'issue n'est pas connue, et rejouer la même clé ne fera pas le changement deux fois.
const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

/** Une extrémité d'un déplacement : le repas, et la case lue de chacun des convives de la carte. */
const endOf = (day: string, meal: WeekMeal, personIds: readonly string[]): MealMoveEnd => ({
  day,
  meal: meal.meal,
  persons: personIds.map((personId) => ({ person_id: personId, slot_version: versionOf(meal, personId) })),
})

/**
 * Changer un repas (§ 5.2) : la feuille d'un repas et son écriture, tout ou rien. Fait ou refusé pour une raison connue, la feuille se
 * ferme, la semaine se montre telle que le serveur l'a relue, Popote dit ce que le changement entraîne ou pourquoi il n'est pas fait,
 * et le focus va à sa bulle. Un seul envoi à la fois, même sous un double appui. « Déplacer » ferme la feuille : on touche alors le
 * repas visé, et la carte s'y pose (ou s'échange avec celle qui y est).
 */
export function useMealChange({ step, land }: { step: PlacementStep; land: () => void }) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [target, setTarget] = useState<MealTarget | null>(null)
  const [open, setOpen] = useState(false)
  const [failure, setFailure] = useState<MealFailure | null>(null)
  const [said, setSaid] = useState<{ phrase: Phrase | null; during: PlacementStep } | null>(null)
  // La ligne dont la carte se déplace, le temps de toucher le repas visé : le placement qui avance (« Remplacer le reste ») y met fin.
  const [picked, setPicked] = useState<{ target: MealTarget; during: PlacementStep } | null>(null)
  const moving = picked !== null && picked.during === step ? picked.target : null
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
    if (write.kind === 'move') {
      // La feuille est déjà fermée : le focus va tout de suite à la bulle.
      setPicked(null)
      land()
      return
    }
    landsOnBubble.current = true
    setOpen(false)
  }

  const refused = async (refusal: MealRefused, write: MealWrite) => {
    if (refusal.weekPatch !== null) await applyPatch(refusal.weekPatch)
    // Un repas passé ou hors d'atteinte : le jour a tourné depuis la lecture, la semaine se relit.
    else if (refusal.refusal === 'repas_passe' || refusal.refusal === 'cible_impossible') await queryClient.invalidateQueries({ queryKey: weekOptions.queryKey })
    finish(write, refusalPhrase(refusal, write.kind === 'change' ? touchedByChange(write.change) : touchedByMove(write.move), write.context))
  }

  const mutation = useMutation<MealChanged | MealMoved, Error, MealWrite>({
    retry: reessaie,
    mutationFn: (write) => (write.kind === 'change' ? changeMeal(write.change, write.key) : moveMeal(write.move, write.key)),
    onSuccess: async (written, write) => {
      await applyPatch(written.week_patch)
      finish(
        write,
        write.kind === 'change'
          ? changePhrase(written.consequences, write.change, write.context)
          : movePhrase(written.consequences, write.move, write.names, write.context),
      )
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

  const contextOf = (week: Week, dishNames: ReadonlyMap<string, string> = new Map()): ChangeContext => ({
    today: week.today,
    me: week.me,
    people: week.people,
    dishNames: new Map([...dishNamesOf(week), ...dishNames]),
  })

  return {
    target,
    open,
    failure,
    moving,
    /**
     * Ce que Popote dit : où va la carte qu'on déplace, sinon de la dernière écriture, tant que le placement n'a pas bougé depuis ;
     * `null` : la bulle garde sa phrase.
     */
    phrase: moving !== null ? texts.meal.whereTo(moving.entry.name) : said !== null && said.during === step ? said.phrase : null,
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
    /** Une écriture de la feuille faite ailleurs (« Manger en plus ») : la feuille se ferme, Popote dit `phrase`, le focus va à sa bulle. */
    close: (phrase: Phrase) => {
      setFailure(null)
      setSaid({ phrase, during: step })
      landsOnBubble.current = true
      setOpen(false)
    },
    /** La feuille fermée : le focus va à la bulle si une écriture l'a fermée. */
    afterClose: () => {
      if (!landsOnBubble.current) return
      landsOnBubble.current = false
      land()
    },
    /** Écrit le changement des convives `persons` du repas ouvert ; `dishNames` nomme un plat que la semaine ne montre pas encore. */
    change: (week: Week, persons: MealGuest[], dishNames?: ReadonlyMap<string, string>) => {
      if (target === null) return
      const change = { id: crypto.randomUUID(), day: target.day, meal: target.meal.meal, persons }
      start({ kind: 'change', change, key: nouvelleCle(), context: contextOf(week, dishNames), during: step })
    },
    /** « Déplacer » : la feuille se ferme sur la question de Popote, et chaque repas à venir devient une cible. */
    startMove: () => {
      if (target === null) return
      setFailure(null)
      setPicked({ target, during: step })
      landsOnBubble.current = true
      setOpen(false)
    },
    /**
     * On glisse la carte d'une ligne, sans sa feuille : chaque repas à venir devient une cible. Pas tant qu'une écriture part : sa
     * réponse doit trouver sa feuille. Rend si la carte est prise.
     */
    pickUp: (from: MealTarget) => {
      if (sending.current) return false
      setFailure(null)
      setPicked({ target: from, during: step })
      return true
    },
    /** Rien ne se déplace : on ne choisit plus. Un déplacement parti ne s'abandonne pas, sa réponse arrive. */
    stopMove: () => {
      if (!sending.current) setPicked(null)
    },
    /**
     * Pose la carte sur le repas visé, pour chacun de ses convives, même ceux que « Moi seulement » cache : une carte à deux se déplace
     * pour les deux. Ce qui était prévu à l'arrivée pour eux prend sa place.
     */
    moveTo: (week: Week, day: string, meal: WeekMeal) => {
      const card = moving?.entry.card
      if (moving === null || card == null) return
      const everyone = new Set(week.people.map((person) => person.person_id))
      const view = { today: week.today, day, people: week.people, shown: everyone }
      const swapped = mealEntries(meal, view).find((entry) => entry.card !== null && entry.personIds.some((personId) => card.person_ids.includes(personId)))
      const move = { id: crypto.randomUUID(), from: endOf(moving.day, moving.meal, card.person_ids), to: endOf(day, meal, card.person_ids) }
      start({ kind: 'move', move, names: { moved: moving.entry.name, swapped: swapped?.name ?? null }, key: nouvelleCle(), context: contextOf(week), during: step })
    },
    /** Rejoue l'écriture à l'issue inconnue, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: (failed: MealFailure) => start(failed.write),
  }
}

export type MealChangeState = ReturnType<typeof useMealChange>
