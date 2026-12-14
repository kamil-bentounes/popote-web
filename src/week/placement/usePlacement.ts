import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import {
  answerPlacement,
  readProposal,
  saveFillMeals,
  WeekChanged,
  writePlacement,
  type FillMeals,
  type NewPlacement,
  type PlacementChoice,
  type PlacementProposal,
  type PlacementWritten,
} from '../../api/ressources/placement'
import { optionsEcriture, reessaie } from '../../api/reprises'
import { weekOptions, type Week } from '../../api/ressources/week'
import { useEnLigne } from '../../etats/reseau'
import { answerHolds, firstPlacedDay, mergeWritten, placementHolds } from './plan'

/** Où en est le placement : il ne lit, ne propose et n'écrit qu'à la demande de la personne. */
export type PlacementStep =
  | { kind: 'idle' }
  | { kind: 'reading'; dishId: string | null }
  | { kind: 'unread'; dishId: string | null }
  | { kind: 'asking'; dishId: string | null }
  | { kind: 'proposing'; proposal: PlacementProposal; dishId: string | null; changed: boolean }
  | { kind: 'empty'; proposal: PlacementProposal }
  | { kind: 'done'; proposal: PlacementProposal }

/** Une écriture du placement. Son identifiant et sa clé naissent au toucher et se gardent d'un essai à l'autre. */
export type PlacementWrite =
  | { kind: 'place'; proposal: PlacementProposal; dishId: string | null; placement: NewPlacement; key: CleIdempotence }
  | { kind: 'answer'; answer: { id: string; choice: PlacementChoice; fresh_cursor: string | null }; key: CleIdempotence }

/** Où va le focus une fois l'écriture faite : le premier jour rempli, ou la bulle et son nouveau texte. */
export type Landing = { kind: 'day'; day: string } | { kind: 'bubble' }

/** Les trois cas d'une écriture pas encore notée (spec « Aujourd'hui », § 5), comme au Budget. */
export type PlacementFailure = { status: 'checking' | 'uncertain' | 'unverified' | 'refused'; write: PlacementWrite }

const send = (write: PlacementWrite): Promise<PlacementWritten> =>
  write.kind === 'place' ? writePlacement(write.placement, write.key) : answerPlacement(write.answer, write.key)

const holds = (week: Week, write: PlacementWrite) =>
  write.kind === 'place' ? placementHolds(week, write.proposal.assignments) : answerHolds(week, write.answer.fresh_cursor)

/**
 * Les étapes où la personne a un choix à faire : il se pose au-dessus de la barre « Parle-moi », la semaine reste en vue. Les repas
 * pas notés (bulle 4) s'y rattrapent aussi.
 */
export const hasChoices = (step: PlacementStep, { bubble }: Week) =>
  step.kind === 'proposing' ||
  step.kind === 'empty' ||
  step.kind === 'unread' ||
  (step.kind === 'idle' &&
    (bubble.kind === 'part_taken' || bubble.kind === 'fresh_portions' || bubble.kind === 'unplaced_portions' || bubble.kind === 'uncaught_meals'))

// Le serveur traite encore la même clé : son issue n'est pas connue, elle se vérifie comme une réponse perdue.
const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

/**
 * Popote place les parts (spec § 5.1) : « Oui, place-les » lit la proposition ; la première fois, « Je remplis quels repas ? » ; puis
 * l'aperçu et le récapitulatif, sans rien écrire avant « Ça me va ». Un repas ou une part qui a bougé entre-temps : le serveur refuse
 * tout et rend sa nouvelle proposition, qui remplace l'aperçu. Un seul envoi à la fois, même sous un double clic : tant qu'une
 * écriture part ou se vérifie, les boutons qui écrivent sont occupés.
 */
export function usePlacement() {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [step, setStep] = useState<PlacementStep>({ kind: 'idle' })
  const [failure, setFailure] = useState<PlacementFailure | null>(null)
  const [celebrations, setCelebrations] = useState(0)
  const [landing, setLanding] = useState<Landing | null>(null)
  const landed = useCallback(() => setLanding(null), [])

  // Chaque étape change les boutons sous le doigt : le focus va à la bulle, qui dit la suite ; la question des repas a sa feuille.
  const show = (next: PlacementStep) => {
    setStep(next)
    if (next.kind !== 'asking') setLanding({ kind: 'bubble' })
  }

  const settle = (proposal: PlacementProposal, dishId: string | null, changed: boolean) => {
    if (proposal.state === 'needs_meals') show({ kind: 'asking', dishId })
    else if (proposal.state === 'nothing_to_place' || proposal.assignments.length === 0) show({ kind: 'empty', proposal })
    else show({ kind: 'proposing', proposal, dishId, changed })
  }

  const read = async (dishId: string | null, changed = false) => {
    setStep({ kind: 'reading', dishId })
    try {
      settle(await readProposal(dishId), dishId, changed)
    } catch {
      show({ kind: 'unread', dishId })
    }
  }

  const applyWritten = async (written: Pick<PlacementWritten, 'week_patch' | 'fresh'>) => {
    const current = queryClient.getQueryData<Week>(weekOptions.queryKey)
    const merged = current === undefined ? null : mergeWritten(current, written)
    if (merged === null) await queryClient.invalidateQueries({ queryKey: weekOptions.queryKey })
    else queryClient.setQueryData(weekOptions.queryKey, merged)
  }

  const succeeded = (write: PlacementWrite) => {
    setFailure(null)
    const first = write.kind === 'place' ? firstPlacedDay(write.proposal) : undefined
    setLanding(first === undefined ? { kind: 'bubble' } : { kind: 'day', day: first })
    if (write.kind === 'place') {
      setStep({ kind: 'done', proposal: write.proposal })
      setCelebrations((count) => count + 1)
    } else setStep({ kind: 'idle' })
  }

  const check = async (write: PlacementWrite) => {
    setFailure({ status: 'checking', write })
    try {
      const week = await queryClient.fetchQuery({ ...weekOptions, staleTime: 0 })
      if (holds(week, write)) succeeded(write)
      else setFailure({ status: 'uncertain', write })
    } catch {
      setFailure({ status: 'unverified', write })
    }
  }

  const refused = async (error: Error, write: PlacementWrite) => {
    if (!(error instanceof WeekChanged) || write.kind !== 'place') return setFailure({ status: 'refused', write })
    setFailure(null)
    if (error.written !== null) await applyWritten(error.written)
    if (error.proposal === null) return read(write.dishId, true)
    settle(error.proposal, write.dishId, true)
  }

  const mutation = useMutation<PlacementWritten, Error, PlacementWrite>({
    retry: reessaie,
    mutationFn: send,
    onSuccess: async (written, write) => {
      await applyWritten(written)
      succeeded(write)
    },
    onError: (error, write) => (unknownOutcome(error) ? check(write) : refused(error, write)),
  })

  // L'état de la mutation ne se rend qu'après coup : deux appuis dans la même tâche (un double clic) le verraient libre tous les deux.
  const sending = useRef(false)
  const start = (write: PlacementWrite) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    mutation.mutate(write, { onSettled: () => void (sending.current = false) })
  }

  const settings = useFillMealsSave()
  const proposeAfterChoice = async (dishId: string | null) => {
    try {
      const proposal = await readProposal(dishId)
      // Le choix est noté : une proposition qui le redemande encore ne rouvre pas la question en boucle.
      if (proposal.state === 'needs_meals') show({ kind: 'unread', dishId })
      else settle(proposal, dishId, false)
    } catch {
      show({ kind: 'unread', dishId })
    }
  }

  return {
    step,
    failure,
    /** Hors ligne, l'écriture attend le réseau : seule l'absence de réseau fait dire « En attente. ». */
    pending: mutation.isPaused && !online,
    busy: mutation.isPending || failure?.status === 'checking',
    celebrations,
    landing,
    landed,
    /** « Oui, place-les », ou « Place-les » pour les parts d'un seul plat. */
    place: (dishId: string | null) => {
      if (sending.current) return
      setFailure(null)
      void read(dishId)
    },
    /** « C'est ça » : les repas que la personne veut voir remplis, puis la proposition qui les suit. */
    chooseMeals: (fillMeals: FillMeals) => {
      if (step.kind !== 'asking' || settings.isPending) return
      const { dishId } = step
      settings.mutate({ fillMeals, cle: nouvelleCle() }, { onSuccess: () => void proposeAfterChoice(dishId) })
    },
    choosing: settings.isPending,
    chooseFailed: settings.isError,
    /** La feuille fermée sans choix : rien n'est proposé. */
    dismiss: () => setStep({ kind: 'idle' }),
    /** « Ça me va » : le placement s'écrit, tel que proposé. */
    accept: () => {
      if (step.kind !== 'proposing') return
      // Retoucher « Ça me va » après un échec rejoue l'essai manqué : un placement peut-être fait ne s'envoie pas sous un autre identifiant.
      if (failure?.write.kind === 'place') return start(failure.write)
      const { proposal, dishId } = step
      const assignments = proposal.assignments.map(({ day, meal, person_id, portion_id, portion_version, slot_version }) => ({
        day,
        meal,
        person_id,
        portion_id,
        portion_version,
        slot_version,
      }))
      start({ kind: 'place', proposal, dishId, placement: { id: crypto.randomUUID(), assignments, fresh_cursor: proposal.fresh_cursor }, key: nouvelleCle() })
    },
    /** « Je change », « Je le fais », « D'accord » : la personne place à la main ; les parts neuves vues ne reviennent plus dans la bulle. */
    answer: (choice: PlacementChoice, cursor: string | null) => {
      if (cursor === null) return show({ kind: 'idle' })
      if (failure?.write.kind === 'answer' && failure.write.answer.choice === choice) return start(failure.write)
      start({ kind: 'answer', answer: { id: crypto.randomUUID(), choice, fresh_cursor: cursor }, key: nouvelleCle() })
    },
    /** Rejoue l'écriture manquée, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: (failed: PlacementFailure) => start(failed.write),
    verify: (failed: PlacementFailure) => void check(failed.write),
  }
}

export type Placement = ReturnType<typeof usePlacement>

/** « C'est ça » : noter les repas à remplir. La bulle de la semaine ne regarde que ceux-là (§ 5) : elle se relit avec le choix. */
export function useFillMealsSave() {
  const queryClient = useQueryClient()
  return useMutation({
    ...optionsEcriture(({ fillMeals, cle }: { fillMeals: FillMeals; cle: CleIdempotence }) => saveFillMeals(fillMeals, cle)),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: weekOptions.queryKey }),
  })
}
