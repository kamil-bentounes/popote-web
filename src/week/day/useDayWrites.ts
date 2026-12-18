import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { skipDay, unskipDay } from '../../api/ressources/catch-up'
import {
  changeLine,
  daysKey,
  LineRefused,
  removeLine,
  StaleLine,
  type Day,
  type DayGauges,
  type DayLine,
  type LineEdit,
  type LineQuantity,
  type LineValues,
  type RestoredPortion,
} from '../../api/ressources/day'
import { dishKey, writeGesture } from '../../api/ressources/dish'
import { fridgeKey } from '../../api/ressources/fridge'
import { reviewsKey } from '../../api/ressources/review'
import { MealConflict, postCancellation, todayOptions } from '../../api/ressources/today'
import { weekOptions } from '../../api/ressources/week'
import { reessaie } from '../../api/reprises'
import { useEnLigne } from '../../etats/reseau'
import type { Phrase } from '../../textes/budget'
import { week as texts } from '../../textes/week'
import { formatWeekdayIn, offsetFrom, shiftDay } from '../days'
import { momentIn } from '../meal/phrases'

/** Une ligne qu'on peut changer : notée par une saisie, donc avec sa version. */
export type EditableLine = DayLine & { line_version: number }

type Meal = 'lunch' | 'dinner'
/** La saisie « rien » d'un repas, quand elle s'annule encore. */
export type NothingEntry = NonNullable<Day['blocks'][Meal]['nothing_entry']>

/** Les écritures du détail d'un jour. Chacune garde sa clé d'un essai à l'autre ; « Jeter » garde aussi l'identifiant de son geste. */
type DayWrite =
  | { kind: 'change'; line: EditableLine; edit: LineEdit; key: CleIdempotence }
  | { kind: 'remove'; line: EditableLine; key: CleIdempotence }
  | { kind: 'removeNothing'; meal: Meal; entry: NothingEntry; key: CleIdempotence }
  | { kind: 'discard'; portion: RestoredPortion; id: string; key: CleIdempotence }
  | { kind: 'skip'; day: string; key: CleIdempotence }
  | { kind: 'unskip'; day: string }

export type DayFailure = { status: 'uncertain' | 'refused'; write: DayWrite }

/** La part revenue au frigo, sa date passée : « Tu l'as jetée ? ». */
export type DiscardQuestion = { portion: RestoredPortion }

const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

const replaceLine = (lines: readonly DayLine[], line: DayLine) => lines.map((other) => (other.line_id === line.line_id ? line : other))

/** Le jour lu sans la ligne retirée : ses jauges suivront sa relecture. */
function withoutLine(read: Day, lineId: string): Day {
  const { lunch, dinner, rest } = read.blocks
  const kept = (lines: readonly DayLine[]) => lines.filter((line) => line.line_id !== lineId)
  return {
    ...read,
    blocks: { lunch: { ...lunch, lines: kept(lunch.lines) }, dinner: { ...dinner, lines: kept(dinner.lines) }, rest: { lines: kept(rest.lines) } },
  }
}

/** Le jour lu, la ligne remplacée (et ses jauges, quand l'écriture les rend). */
function withLine(read: Day, line: DayLine, gauges: DayGauges | null): Day {
  const { lunch, dinner, rest } = read.blocks
  return {
    ...read,
    gauges: gauges ?? read.gauges,
    blocks: {
      lunch: { ...lunch, lines: replaceLine(lunch.lines, line) },
      dinner: { ...dinner, lines: replaceLine(dinner.lines, line) },
      rest: { lines: replaceLine(rest.lines, line) },
    },
  }
}

/**
 * Changer (la quantité ou les vraies valeurs) et retirer les lignes d'un jour, retirer un « rien », jeter la part revenue, ne pas noter le
 * jour (§ 6). Une écriture à la fois, même sous un double appui. Un changement remplace la ligne et les jauges par celles que rend l'API ;
 * un retrait ôte la ligne et relit le jour. Ce que l'écriture touche ailleurs (l'accueil, la semaine, le frigo) se relit. `close` ferme la
 * feuille de la ligne (ou de son estimation) quand il n'y a plus rien à y dire ; `nothingRemoved` suit le « rien » retiré, avant que le jour
 * se relise sans lui ; `marked` suit le jour marqué ou démarqué, une fois relu.
 */
export function useDayWrites({
  dayKey,
  today,
  close,
  nothingRemoved,
  marked,
}: {
  dayKey: QueryKey
  today: string
  close: () => void
  nothingRemoved: (meal: Meal) => void
  marked: () => void
}) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [said, setSaid] = useState<Phrase | null>(null)
  const [discard, setDiscard] = useState<DiscardQuestion | null>(null)
  const [failure, setFailure] = useState<DayFailure | null>(null)

  const settle = (phrase: Phrase | null) => {
    setFailure(null)
    setSaid(phrase)
  }
  const reread = (...keys: QueryKey[]) =>
    Promise.all([weekOptions.queryKey, todayOptions.queryKey, reviewsKey, ...keys].map((queryKey) => queryClient.invalidateQueries({ queryKey })))

  const done = async (write: DayWrite, result: Awaited<ReturnType<typeof send>>) => {
    if (write.kind === 'change' && result?.kind === 'changed') {
      queryClient.setQueryData<Day>(dayKey, (read) => read && withLine(read, result.line, result.gauges))
      settle(null)
      close()
      await reread(fridgeKey)
    } else if (write.kind === 'remove' && result?.kind === 'removed') {
      queryClient.setQueryData<Day>(dayKey, (read) => read && withoutLine(read, write.line.line_id))
      const portion = result.restoredPortion
      if (portion !== null && result.askDiscarded) setDiscard({ portion })
      else close()
      // Une ligne n'a qu'une part : au plus un repas pris entre-temps.
      const [lost] = result.lostMeals
      if (portion === null) settle(texts.day.removed(write.line.label))
      else {
        // `due_on` est le jour où la part passe « à jeter » : elle se mange jusqu'à la veille, comme le dit le Frigo.
        const lastDay = shiftDay(portion.due_on, -1)
        const out = portion.taken_out ? { offset: offsetFrom(today, lastDay), weekday: formatWeekdayIn(today, lastDay) } : null
        // L'API ne dit pas pourquoi le repas est perdu : sortie, une part qui passe « à jeter » avant lui ne l'atteint plus.
        const expired = lost !== undefined && portion.taken_out && lost.day >= portion.due_on
        settle(texts.day.restored(write.line.label, lost === undefined ? null : { moment: momentIn(today, lost.day, lost.meal), expired }, out))
      }
      await reread(daysKey, fridgeKey, ...(portion === null ? [] : [dishKey(portion.dish_id)]))
    } else if (write.kind === 'removeNothing') {
      settle(texts.day.nothingRemoved(write.meal))
      nothingRemoved(write.meal)
      await reread(daysKey, fridgeKey, ['catch-up'])
    } else if (write.kind === 'discard') {
      setDiscard(null)
      settle(texts.day.thrown)
      close()
      await reread(fridgeKey, dishKey(write.portion.dish_id))
    } else {
      settle(null)
      await reread(daysKey, ['catch-up'])
      marked()
    }
  }

  const refused = async (write: DayWrite, error: Error) => {
    if (error instanceof StaleLine) {
      const { current } = error
      if (current === null) await queryClient.invalidateQueries({ queryKey: dayKey })
      else queryClient.setQueryData<Day>(dayKey, (read) => read && withLine(read, current, null))
      settle(texts.day.stale)
    } else if (error instanceof LineRefused) {
      settle(error.refusal === 'cible_impossible' ? texts.meal.impossible : texts.day.refusals[error.refusal])
      await queryClient.invalidateQueries({ queryKey: dayKey })
    } else if (error instanceof MealConflict) {
      settle(error.code === 'saisie_non_derniere' ? texts.day.refusals.saisie_non_derniere : texts.day.mealStale)
      await queryClient.invalidateQueries({ queryKey: dayKey })
    } else {
      setFailure({ status: 'refused', write })
    }
  }

  const mutation = useMutation({
    retry: reessaie,
    mutationFn: send,
    onSuccess: (result, write) => done(write, result),
    onError: async (error, write) => {
      if (unknownOutcome(error)) setFailure({ status: 'uncertain', write })
      else await refused(write, error)
    },
  })

  // L'état de la mutation ne se rend qu'après coup : deux appuis dans la même tâche (un double appui) le verraient libre tous les deux.
  const sending = useRef(false)
  const start = (write: DayWrite) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    mutation.mutate(write, { onSettled: () => void (sending.current = false) })
  }

  return {
    said,
    discard,
    failure,
    /** Hors ligne, l'écriture attend le réseau : seule l'absence de réseau fait dire « En attente. ». */
    pending: mutation.isPaused && !online,
    busy: mutation.isPending,
    change: (line: EditableLine, quantity: LineQuantity) => start({ kind: 'change', line, edit: { quantity }, key: nouvelleCle() }),
    /** « estimé » → « Je les donne » : les vraies valeurs d'une ligne libre, qui n'est plus estimée. */
    giveValues: (line: EditableLine, values: LineValues) => start({ kind: 'change', line, edit: { values }, key: nouvelleCle() }),
    remove: (line: EditableLine) => start({ kind: 'remove', line, key: nouvelleCle() }),
    /** Le « rien » d'un repas se retire en annulant sa saisie, à sa version : le repas revient à ce qu'il était avant. */
    removeNothing: (meal: Meal, entry: NothingEntry) => start({ kind: 'removeNothing', meal, entry, key: nouvelleCle() }),
    /** « Oui » à « Tu l'as jetée ? » : la part revenue, à la version que le retrait a rendue. */
    discardPortion: () => {
      if (discard !== null) start({ kind: 'discard', portion: discard.portion, id: crypto.randomUUID(), key: nouvelleCle() })
    },
    /** « Non, je l'ai encore » : elle reste au frigo, rien ne s'écrit. */
    keepPortion: () => {
      setDiscard(null)
      close()
    },
    skipDay: (day: string) => start({ kind: 'skip', day, key: nouvelleCle() }),
    unskipDay: (day: string) => start({ kind: 'unskip', day }),
    /** Ce que Popote dit d'une écriture faite par-dessus le jour (« Manger en plus »), qui relit elle-même ce qu'elle touche. */
    tell: settle,
    /** La saisie d'« Aujourd'hui » s'est fermée : ce qu'elle a noté sur ce jour se relit, et ce qu'il touche ailleurs. */
    saidElsewhere: () => reread(daysKey, ['catch-up']),
    /** La feuille d'une ligne, ou le jour d'un autre, s'ouvre sans ce qu'on a dit de la précédente. */
    forget: () => {
      setDiscard(null)
      settle(null)
    },
    /** Rejoue l'écriture à l'issue inconnue, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: (failed: DayFailure) => start(failed.write),
  }
}

async function send(write: DayWrite) {
  switch (write.kind) {
    case 'change': {
      const { line, gauges } = await changeLine(write.line, write.edit, write.key)
      return { kind: 'changed' as const, line, gauges }
    }
    case 'remove': {
      const { restored_portion, ask_discarded, lost_meals } = await removeLine(write.line, write.key)
      return { kind: 'removed' as const, restoredPortion: restored_portion, askDiscarded: ask_discarded, lostMeals: lost_meals }
    }
    case 'removeNothing':
      await postCancellation(write.entry.id, { entry_version: write.entry.version }, write.key)
      return null
    case 'discard': {
      const { portion } = write
      await writeGesture({ gesture: 'discard', id: write.id, dishId: portion.dish_id, parts: [{ portion_id: portion.portion_id, version: portion.version }] }, write.key)
      return null
    }
    case 'skip':
      await skipDay(write.day, write.key)
      return null
    case 'unskip':
      await unskipDay(write.day)
      return null
  }
}

export type DayWrites = ReturnType<typeof useDayWrites>
