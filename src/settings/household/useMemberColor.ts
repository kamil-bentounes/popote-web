import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { estRefus } from '../../api/erreurs'
import { nouvelleCle } from '../../api/idempotence'
import { foyerOptions } from '../../api/ressources/foyer'
import { householdOptions, putMemberColor, type ColorSlot, type ColorVariables, type Household } from '../../api/ressources/household-settings'
import { delaiDeReprise, optionsEcriture } from '../../api/reprises'
import { isUncertain } from '../../today/uncertain'

export interface ColorOutcome {
  onChosen: () => void
  /** Quelqu'un a pris cette couleur entre-temps (`409 couleur_prise`) : rien n'est écrit ; reçoit le foyer relu, qui dit qui l'a prise. */
  onTaken: (household: Household | undefined) => void
  /** La couleur du membre a changé depuis sa lecture (`409 couleur_changee`) : rien n'est écrit ; reçoit le foyer relu. */
  onChanged: (household: Household | undefined) => void
}

/**
 * La couleur d'un membre, une écriture à la fois pour tout le foyer. Après une réponse incertaine, la même couleur pour le même membre
 * rejoue la même clé ; un refus l'oublie.
 */
export function useMemberColor() {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    ...optionsEcriture(putMemberColor),
    retryDelay: delaiDeReprise,
    // Le préfixe `['foyer']` : l'en-tête des réglages relit aussi les couleurs.
    onSettled: () => queryClient.invalidateQueries({ queryKey: foyerOptions.queryKey }),
  })
  const attempt = useRef<ColorVariables>(undefined)
  const busy = useRef(false)
  const [failure, setFailure] = useState<{ memberId: string; error: Error }>()

  const choose = (memberId: string, colorSlot: ColorSlot, expectedColorSlot: ColorSlot, { onChosen, onTaken, onChanged }: ColorOutcome) => {
    if (busy.current) return
    const previous = attempt.current
    const sent =
      previous?.memberId === memberId && previous.colorSlot === colorSlot ? previous : { memberId, colorSlot, expectedColorSlot, cle: nouvelleCle() }
    attempt.current = sent
    busy.current = true
    setFailure(undefined)
    mutation.mutate(sent, {
      onSuccess: ({ colors }) => {
        attempt.current = undefined
        busy.current = false
        const slots = new Map(colors.map((color) => [color.member_id, color.color_slot]))
        queryClient.setQueryData(
          householdOptions.queryKey,
          (household?: Household) =>
            household && { ...household, members: household.members.map((member) => ({ ...member, color_slot: slots.get(member.id) ?? member.color_slot })) },
        )
        onChosen()
      },
      onError: async (error) => {
        if (!isUncertain(error)) attempt.current = undefined
        const outcome = estRefus(error, 409, 'couleur_prise') ? onTaken : estRefus(error, 409, 'couleur_changee') ? onChanged : undefined
        if (outcome) {
          await queryClient.refetchQueries({ queryKey: householdOptions.queryKey })
          outcome(queryClient.getQueryData(householdOptions.queryKey))
        } else setFailure({ memberId, error })
        busy.current = false
      },
    })
  }

  return {
    choose,
    /** La couleur qui part, sans réponse encore. */
    pending: mutation.isPending ? mutation.variables : undefined,
    paused: mutation.isPaused,
    failure,
    dismiss: () => setFailure(undefined),
  }
}
