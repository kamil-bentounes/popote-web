import { useEffect, useRef } from 'react'
import type { ColorSlot, HouseholdMember } from '../../api/ressources/household-settings'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { settings } from '../../textes/settings'
import { MEMBER_TONES, type MemberTone } from '../../ui/memberTone'
import { classes } from '../../ui/classes'
import { Coche } from '../../ui/icones'
import type { ColorOutcome, useMemberColor } from './useMemberColor'

const textes = settings.ourHousehold.color

// Écrits en entier : Tailwind ne voit pas une classe composée à l'exécution.
const BACKGROUND: Record<MemberTone, string> = { jaune: 'bg-jaune', menthe: 'bg-menthe', ciel: 'bg-ciel', rose: 'bg-rose', orange: 'bg-orange', lilas: 'bg-lilas' }

interface ColorPaletteProps {
  member: HouseholdMember
  members: HouseholdMember[]
  nameOf: (member: HouseholdMember) => string
  color: ReturnType<typeof useMemberColor>
  /** Ce que l'écran fait de la réponse, pour la couleur touchée. */
  outcomeFor: (slot: ColorSlot) => ColorOutcome
}

/**
 * Les six couleurs de membre, pour un membre : la sienne est choisie, celle d'un autre est grisée et le dit (deux membres n'ont jamais
 * la même). Le focus arrive sur la sienne.
 */
export function ColorPalette({ member, members, nameOf, color, outcomeFor }: ColorPaletteProps) {
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => current.current?.focus(), [])
  const name = nameOf(member)
  const failure = color.failure?.memberId === member.id ? color.failure.error : undefined

  return (
    <fieldset className="bloc px-3 pt-2.5 pb-3">
      <legend className="titre float-left mb-2.5 w-full text-titre-s">{textes.legend(name)}</legend>
      <div className="clear-both flex flex-wrap justify-center gap-2.5">
        {MEMBER_TONES.map((tone, index) => {
          const slot = (index + 1) as ColorSlot
          const chosen = member.color_slot === slot
          const holder = members.find((other) => other.id !== member.id && other.color_slot === slot)
          const sending = color.pending?.memberId === member.id && color.pending.colorSlot === slot
          return (
            <button
              key={tone}
              ref={chosen ? current : undefined}
              type="button"
              className={classes('pastille-couleur', BACKGROUND[tone])}
              aria-label={holder === undefined ? textes.names[index] : textes.takenBy(textes.names[index] ?? '', nameOf(holder))}
              aria-pressed={chosen}
              aria-disabled={holder === undefined ? undefined : true}
              aria-busy={sending || undefined}
              onClick={() => {
                if (!chosen && holder === undefined) color.choose(member.id, slot, outcomeFor(slot))
              }}
            >
              {chosen && <Coche className="size-5" />}
            </button>
          )
        })}
      </div>
      {failure !== undefined && (
        <p role="alert" className="mt-2.5 text-note text-erreur">
          {phraseDErreur(failure).phrase}
        </p>
      )}
    </fieldset>
  )
}
