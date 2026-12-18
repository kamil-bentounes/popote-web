import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { householdOptions } from '../api/ressources/household-settings'
import { useMoi } from '../api/ressources/moi'
import { settings as textes } from '../textes/settings'
import { usePopoteResting } from '../today/usePopoteView'
import { Avatar } from '../ui/Avatar'
import { memberTone, type MemberTone } from '../ui/memberTone'
import { Bubble } from '../ui/Bubble'
import { Enter } from '../ui/Enter'
import { Ground } from '../ui/Ground'
import { Retour } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { currentName } from './household/name'
import { SettingsTopics } from './SettingsTopics'

const initial = (name: string) => (Array.from(name)[0] ?? '').toLocaleUpperCase('fr')

/** Les réglages (spec « Foyer et réglages », § 4) : qui est là et son foyer, Popote, puis les sujets. Sans foyer, ni ligne du foyer ni cartes du foyer. */
export function SettingsHub({ inHousehold }: { inHousehold: boolean }) {
  const { data: me } = useMoi()
  const name = me.display_name ?? me.email ?? ''
  // Sans foyer, Popote est injoignable (`403 aucun_foyer`) ; au repos, il ne fait rien de ce qu'on lui dit : la bulle n'invite à le lui
  // dire que s'il écoute.
  const resting = usePopoteResting(inHousehold)
  const listens = inHousehold && !resting
  return (
    <Screen className="relative min-h-dvh overflow-clip pb-8">
      <Sun />
      <Ground className="top-67" />
      <div className="relative z-10 mx-auto flex max-w-130 flex-col gap-3 px-4.5 pt-4">
        <Enter rang={0} className="flex items-center gap-2">
          <Link to="/" aria-label={textes.back} className="bouton bouton--blanc bouton--petit size-11.5 p-0 text-[22px]">
            <Retour />
          </Link>
          <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{textes.title}</h1>
        </Enter>
        <Enter rang={1} className="flex items-center gap-3">
          {inHousehold ? <HouseholdIdentity myName={name} /> : <Identity name={name} />}
        </Enter>
        <Enter rang={2} className="flex min-h-23 items-center gap-2">
          <Pot etat="repos" className="size-21 shrink-0" />
          <Bubble className="min-w-0 flex-auto text-texte">
            <strong className="block">{textes.bubble.strong}</strong>
            {listens && ` ${textes.bubble.after}`}
          </Bubble>
        </Enter>
        <Enter rang={3}>
          <SettingsTopics inHousehold={inHousehold} />
        </Enter>
      </div>
    </Screen>
  )
}

/** La personne : son grand avatar, à sa couleur, et son nom ; dessous, son foyer quand elle en a un. */
function Identity({ name, tone, children }: { name: string; tone?: MemberTone; children?: ReactNode }) {
  return (
    <>
      <Avatar name={name} letter={initial(name)} tone={tone} className="size-17.5 shrink-0 text-[34px]" />
      <div className="min-w-0">
        <p className="titre truncate text-titre-s">{name}</p>
        {children}
      </div>
    </>
  )
}

/** Le nom du foyer et ses membres, chacun à la couleur choisie dans « Notre foyer » (R6). */
function HouseholdIdentity({ myName }: { myName: string }) {
  const { data: household } = useSuspenseQuery(householdOptions)
  const me = household.members.find((member) => member.is_me)
  return (
    <Identity name={myName} tone={me === undefined ? undefined : memberTone(me.color_slot)}>
      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-libelle text-gris">
        <span className="min-w-0 break-words">{currentName(household, myName)}</span>
        {household.members.map((member) => {
          const name = member.first_name ?? (member.is_me ? myName : textes.unnamed)
          return <Avatar key={member.id} name={name} letter={initial(name)} tone={memberTone(member.color_slot)} className="size-8 text-[15px] shadow-none" />
        })}
      </p>
    </Identity>
  )
}
