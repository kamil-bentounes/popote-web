import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, estRefus } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { correctFact, factsOptions, forgetFact, type Fact, type FactChange } from '../../api/ressources/assistant-facts'
import { correctHabit, forgetHabit, HABITS_KEY, type Habit, type HabitChange } from '../../api/ressources/all-habits'
import { forgetAboutMe, rememberedOptions } from '../../api/ressources/remembered'
import { delaiDeReprise, reessaie } from '../../api/reprises'
import { isUncertain } from '../../today/uncertain'

/** `gone` : la chose n'existe plus (l'autre appareil l'a oubliée entre-temps) ; la liste est relue. */
export type Outcome = 'done' | 'gone'

/** Ce qui s'écrit : un fait, une habitude, ou tout ce que Popote sait de la personne (`ALL`). */
export const ALL = 'all'

interface Attempt {
  id: string
  version: number
  change: string
  cle: CleIdempotence
}

/**
 * Les écritures de « De toi », une à la fois. Une correction rejoue sa clé après une réponse incertaine, tant que la chose, sa version et
 * ce qui change sont les mêmes : l'API la reconnaît si elle était passée. Rien ne change à l'écran avant la réponse ; chaque écriture relit
 * sa liste avant de rendre la main, pour que le focus trouve les lignes à jour. Un `412` relit la liste : la personne regarde, puis recommence.
 */
export function useAboutYouWriter() {
  const queryClient = useQueryClient()
  const write = useMutation({ mutationFn: (job: () => Promise<unknown>) => job(), retry: reessaie, retryDelay: delaiDeReprise })
  // L'état d'une mutation n'est vu qu'au rendu suivant : deux appuis dans la même image passeraient tous deux sans cette garde.
  const busy = useRef(false)
  const attempt = useRef<Attempt>(undefined)
  const aboutMe = useRef<{ id: string; cle: CleIdempotence }>(undefined)
  const [pending, setPending] = useState<string>()
  const [failure, setFailure] = useState<{ id: string; error: Error }>()

  // Le nombre de choses retenues compte aussi les faits et les habitudes : chaque écriture le relit.
  const rereadSummary = () => queryClient.invalidateQueries({ queryKey: rememberedOptions.queryKey, exact: true })
  const rereadFacts = () => Promise.all([queryClient.invalidateQueries({ queryKey: factsOptions.queryKey }), rereadSummary()])
  const rereadHabits = () => Promise.all([queryClient.invalidateQueries({ queryKey: HABITS_KEY }), rereadSummary()])

  const keyFor = (id: string, version: number, change: object) => {
    const previous = attempt.current
    const sent = JSON.stringify(change)
    const cle = previous?.id === id && previous.version === version && previous.change === sent ? previous.cle : nouvelleCle()
    attempt.current = { id, version, change: sent, cle }
    return cle
  }

  const settle = async (id: string, job: () => Promise<unknown>, reread: () => Promise<unknown>, gone: string | null, onDone: (outcome: Outcome) => void) => {
    const error = await write.mutateAsync(job).then(
      () => null,
      (caught: Error) => caught,
    )
    if (error === null || !isUncertain(error)) attempt.current = undefined
    if (error === null || (gone !== null && estRefus(error, 404, gone))) {
      await reread()
      onDone(error === null ? 'done' : 'gone')
      return
    }
    if (error instanceof ErreurApi && error.status === 412) await reread()
    setFailure({ id, error })
  }

  // La garde tient jusqu'à la relecture : TanStack Query n'attend pas un `onSuccess` asynchrone, un second appui passerait avant.
  const run = (id: string, job: () => Promise<unknown>, reread: () => Promise<unknown>, gone: string | null, onDone: (outcome: Outcome) => void) => {
    if (busy.current) return
    busy.current = true
    setFailure(undefined)
    setPending(id)
    void settle(id, job, reread, gone, onDone).finally(() => {
      busy.current = false
      setPending(undefined)
    })
  }

  return {
    /** L'écriture en cours : l'identifiant de la chose, ou `ALL`. */
    pending,
    failureOf: (id: string) => (failure?.id === id ? failure.error : undefined),
    dismiss: () => setFailure(undefined),
    correctFact: (fact: Fact, change: FactChange, onDone: (outcome: Outcome) => void) =>
      run(fact.id, () => correctFact({ fact, change, cle: keyFor(fact.id, fact.version, change) }), rereadFacts, 'fait_introuvable', onDone),
    correctHabit: (habit: Habit, change: HabitChange, onDone: (outcome: Outcome) => void) =>
      run(habit.id, () => correctHabit({ habit, change, cle: keyFor(habit.id, habit.version, change) }), rereadHabits, 'habitude_introuvable', onDone),
    forgetFact: (fact: Fact, onDone: (outcome: Outcome) => void) => run(fact.id, () => forgetFact(fact.id), rereadFacts, null, onDone),
    forgetHabit: (habit: Habit, onDone: (outcome: Outcome) => void) => run(habit.id, () => forgetHabit(habit), rereadHabits, null, onDone),
    /** Tout ou rien. Reprendre après une réponse incertaine rejoue le même oubli : l'API le reconnaît s'il était passé. */
    forgetMe: (onDone: (outcome: Outcome) => void) =>
      run(
        ALL,
        () => {
          const cle = keyFor(ALL, 0, {})
          if (aboutMe.current?.cle !== cle) aboutMe.current = { id: crypto.randomUUID(), cle }
          return forgetAboutMe(aboutMe.current)
        },
        () => Promise.all([rereadFacts(), rereadHabits()]),
        null,
        onDone,
      ),
  }
}

export type AboutYouWriter = ReturnType<typeof useAboutYouWriter>
