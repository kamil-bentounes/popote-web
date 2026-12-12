import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { estRefus } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { myGoalsOptions, postGoalChange, type GoalChange, type MyGoals } from '../../api/ressources/goals'
import { delaiDeReprise, optionsEcriture } from '../../api/reprises'
import { isUncertain } from '../../today/uncertain'

export interface GoalValues {
  energy: number
  protein: number
}

/**
 * Où en est « Enregistrer » : `asking` (la bulle demande), `sending` (« Oui » est parti), `pending` (hors ligne, il attend le réseau),
 * `failed` (la bulle redemande sous l'erreur), `out-of-bounds` (le serveur a refusé une jauge), `done`.
 */
export type GoalChangeStep =
  | { name: 'asking' | 'sending' | 'pending' | 'done'; values: GoalValues }
  | { name: 'failed'; values: GoalValues; error: Error }
  | { name: 'out-of-bounds'; values: GoalValues; goal: 'energy_kcal' | 'protein_g' }

type Attempt = { change: GoalChange; cle: CleIdempotence }

const sameValues = (attempt: Attempt, values: GoalValues) => attempt.change.energy_kcal === values.energy && attempt.change.protein_g === values.protein

/**
 * « Enregistrer », la bulle qui demande, puis « Oui ». Un appui sur « Oui » est un changement à son identifiant et à sa clé : après une
 * réponse incertaine (réseau, amont absent), « Oui » le rejoue tel quel, et l'API le reconnaît s'il était passé. Un refus du serveur
 * l'oublie : le prochain « Oui » en fait un nouveau. Le jour d'effet est celui que l'API a dit (`effective_from_next`), jamais calculé.
 */
export function useGoalChange(goals: MyGoals) {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    ...optionsEcriture(postGoalChange),
    retryDelay: delaiDeReprise,
    onSettled: () => queryClient.invalidateQueries({ queryKey: myGoalsOptions.queryKey }),
  })
  const [step, setStep] = useState<GoalChangeStep | null>(null)
  const attempt = useRef<Attempt>(undefined)
  const controller = useRef<AbortController>(undefined)
  // L'état React arrive au rendu suivant : deux appuis dans la même image passeraient tous deux sans cette garde.
  const busy = useRef(false)

  const confirm = () => {
    if (busy.current || step === null || (step.name !== 'asking' && step.name !== 'failed')) return
    const { values } = step
    if (attempt.current === undefined || !sameValues(attempt.current, values)) {
      attempt.current = {
        change: { id: crypto.randomUUID(), energy_kcal: values.energy, protein_g: values.protein, effective_from: goals.effective_from_next },
        cle: nouvelleCle(),
      }
    }
    const sent = attempt.current
    const abort = new AbortController()
    controller.current = abort
    busy.current = true
    setStep({ name: 'sending', values })
    mutation.mutate(
      { ...sent, signal: abort.signal },
      {
        onSuccess: () => {
          attempt.current = undefined
          setStep({ name: 'done', values })
        },
        onError: async (error) => {
          if (!isUncertain(error)) attempt.current = undefined
          if (estRefus(error, 422, 'objectif_hors_bornes')) {
            setStep({ name: 'out-of-bounds', values, goal: error.errors?.[0]?.pointer === '/protein_g' ? 'protein_g' : 'energy_kcal' })
          } else if (estRefus(error, 409, 'date_d_effet_changee')) {
            // Minuit est passé : rien n'est écrit. La question revient, pour le jour que l'API dit maintenant.
            await queryClient.refetchQueries({ queryKey: myGoalsOptions.queryKey })
            setStep({ name: 'asking', values })
          } else setStep({ name: 'failed', values, error })
        },
        onSettled: () => {
          busy.current = false
        },
      },
    )
  }

  return {
    step: step?.name === 'sending' && mutation.isPaused ? { ...step, name: 'pending' as const } : step,
    ask: (values: GoalValues) => setStep({ name: 'asking', values }),
    confirm,
    /** « Non », une jauge qui bouge, « Comme avant » : la bulle se tait. Ne retire pas une écriture partie. */
    dismiss: () => {
      if (!busy.current) setStep(null)
    },
    /**
     * « Annuler » d'une écriture qui attend le réseau : elle ne partira pas. La bulle redemande, et « Oui » rejouera le même appui, au cas
     * où il serait passé avant l'abandon.
     */
    withdraw: () => {
      controller.current?.abort()
      mutation.reset()
      busy.current = false
      setStep((current) => current && { name: 'asking', values: current.values })
    },
  }
}
