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
import { useBackCloses } from '../../ui/useBackCloses'
import { mealEntries, type MealEntry } from '../entries'
import { applyWeekPatch, type WeekPatch } from '../patch'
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

/** La ligne d'un repas où le focus revient après son changement : celle de ses convives touchés que la semaine relue montre. */
export interface MealLanding {
  day: string
  meal: WeekMeal['meal']
  personIds: readonly string[]
}

/** Un changement ou un déplacement. Son identifiant et sa clé naissent au toucher et se gardent d'un essai à l'autre. */
type MealWrite = {
  key: CleIdempotence
  context: ChangeContext
  /** L'étape du placement quand l'écriture part : la phrase qu'elle laisse s'efface dès que le placement avance. */
  during: PlacementStep
} & (
  | {
      kind: 'change'
      change: MealChange
      /** Le choix de la feuille qui l'a fait partir : seul son bouton tourne. */
      from: string
    }
  | { kind: 'move'; move: MealMove; names: MoveNames }
)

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
 * et le focus va au repas changé (`landOnMeal`, § 16) ; après un déplacement, à la bulle (`land`). Un seul envoi à la fois, même sous
 * un double appui. « Déplacer » ferme la feuille : on touche alors le repas visé, et la carte s'y pose (ou s'échange avec celle qui y est).
 */
export function useMealChange({
  step,
  today,
  land,
  landOnMeal,
}: {
  step: PlacementStep
  /** Le jour de la semaine lue : une phrase dite la veille (« demain », « ce soir ») se retire quand il change. */
  today: string | undefined
  land: () => void
  landOnMeal: (landing: MealLanding) => void
}) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [target, setTarget] = useState<MealTarget | null>(null)
  const [open, setOpen] = useState(false)
  const [failure, setFailure] = useState<MealFailure | null>(null)
  const [said, setSaid] = useState<{ phrase: Phrase | null; during: PlacementStep; on: string | undefined } | null>(null)
  // La ligne dont la carte se déplace, le temps de toucher le repas visé : le placement qui avance (« Remplacer le reste ») y met fin.
  const [picked, setPicked] = useState<{ target: MealTarget; during: PlacementStep } | null>(null)
  const moving = picked !== null && picked.during === step ? picked.target : null
  // Fermée par une écriture, la feuille rend le focus au repas changé, ou à la bulle qui dit la suite ; fermée par la personne, à la
  // ligne qui l'avait ouverte (le dialogue le fait seul).
  const landing = useRef<MealLanding | 'bubble' | null>(null)
  useBackCloses('meal', open, () => setOpen(false))

  const applyPatch = (patch: WeekPatch) => applyWeekPatch(queryClient, patch)

  const finish = (write: MealWrite, phrase: Phrase | null) => {
    setFailure(null)
    setSaid({ phrase, during: write.during, on: write.context.today })
    if (write.kind === 'move') {
      // La feuille est déjà fermée : le focus va tout de suite à la bulle.
      setPicked(null)
      land()
      return
    }
    landing.current = { day: write.change.day, meal: write.change.meal, personIds: touchedByChange(write.change).personIds }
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
     * Ce que Popote dit : où va la carte qu'on déplace, sinon de la dernière écriture, tant que ni le placement ni le jour n'ont bougé
     * depuis ; `null` : la bulle garde sa phrase.
     */
    phrase: moving !== null ? texts.meal.whereTo(moving.entry.name) : said !== null && said.during === step && said.on === today ? said.phrase : null,
    /** Hors ligne, l'écriture attend le réseau : seule l'absence de réseau fait dire « En attente. ». */
    pending: mutation.isPaused && !online,
    busy: mutation.isPending,
    /** Le choix de la feuille dont le changement part : son bouton tourne, les autres attendent sans rond. */
    sending: mutation.isPending && mutation.variables?.kind === 'change' ? mutation.variables.from : null,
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
      setSaid({ phrase, during: step, on: today })
      landing.current = 'bubble'
      setOpen(false)
    },
    /** Une écriture de la bulle, feuille fermée : Popote dit `phrase` (`null` : sa bulle reprend sa phrase), et le focus va à sa bulle. */
    say: (phrase: Phrase | null) => {
      setSaid({ phrase, during: step, on: today })
      land()
    },
    /** La feuille fermée par une écriture : le focus va où elle l'a dit. */
    afterClose: () => {
      const to = landing.current
      landing.current = null
      if (to === 'bubble') land()
      else if (to !== null) landOnMeal(to)
    },
    /**
     * Écrit le changement des convives `persons` du repas ouvert, parti du choix `from` de la feuille ; `dishNames` nomme un plat que
     * la semaine ne montre pas encore.
     */
    change: (week: Week, persons: MealGuest[], from: string, dishNames?: ReadonlyMap<string, string>) => {
      if (target === null) return
      const change = { id: crypto.randomUUID(), day: target.day, meal: target.meal.meal, persons }
      start({ kind: 'change', change, from, key: nouvelleCle(), context: contextOf(week, dishNames), during: step })
    },
    /** « Déplacer » : la feuille se ferme sur la question de Popote, et chaque repas à venir devient une cible. */
    startMove: () => {
      if (target === null) return
      setFailure(null)
      setPicked({ target, during: step })
      landing.current = 'bubble'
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
