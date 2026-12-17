import type { ColorSlot, HouseholdMember } from '../../api/ressources/household-settings'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { settings } from '../../textes/settings'
import { ColorPicker } from '../../ui/ColorPicker'
import { MEMBER_TONES, type MemberTone } from '../../ui/memberTone'
import type { ColorOutcome, useMemberColor } from './useMemberColor'

const textes = settings.ourHousehold.color

/** La couleur d'une place de l'API (`color_slot`, de 1 à 6) ; aucune pour une place hors du contrat. */
const toneOf = (slot: number): MemberTone | undefined => MEMBER_TONES[slot - 1]
const slotOf = (tone: MemberTone) => MEMBER_TONES.indexOf(tone) + 1

interface ColorPaletteProps {
  member: HouseholdMember
  members: HouseholdMember[]
  nameOf: (member: HouseholdMember) => string
  color: ReturnType<typeof useMemberColor>
  /** Ce que l'écran fait de la réponse, pour la couleur touchée. */
  outcomeFor: (slot: ColorSlot) => ColorOutcome
}

/** Les six couleurs de membre, pour un membre : la sienne est choisie, celle d'un autre est grisée. Le focus arrive sur la sienne. */
export function ColorPalette({ member, members, nameOf, color, outcomeFor }: ColorPaletteProps) {
  const takenBy: Partial<Record<MemberTone, string>> = {}
  for (const other of members) {
    const tone = toneOf(other.color_slot)
    if (other.id !== member.id && tone !== undefined) takenBy[tone] = nameOf(other)
  }
  const failure = color.failure?.memberId === member.id ? color.failure.error : undefined

  return (
    <ColorPicker
      legend={textes.legend(nameOf(member))}
      chosen={toneOf(member.color_slot)}
      takenBy={takenBy}
      pending={color.pending?.memberId === member.id ? toneOf(color.pending.colorSlot) : undefined}
      focusChosen
      onChoose={(tone) => {
        const slot = slotOf(tone)
        color.choose(member.id, slot, member.color_slot, outcomeFor(slot))
      }}
    >
      {failure !== undefined && (
        <p role="alert" className="mt-2.5 text-note text-erreur">
          {phraseDErreur(failure).phrase}
        </p>
      )}
    </ColorPicker>
  )
}
