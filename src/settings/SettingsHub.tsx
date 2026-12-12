import { Link } from '@tanstack/react-router'
import { useFoyer } from '../api/ressources/foyer'
import { useMoi } from '../api/ressources/moi'
import { settings as textes } from '../textes/settings'
import { Avatar } from '../ui/Avatar'
import { Bubble } from '../ui/Bubble'
import { Enter } from '../ui/Enter'
import { Ground } from '../ui/Ground'
import { Retour } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { SettingsTopics } from './SettingsTopics'

const initial = (name: string) => (Array.from(name)[0] ?? '').toLocaleUpperCase('fr')

/** Les réglages (spec « Foyer et réglages », § 4) : qui est là et son foyer, Popote, puis les sujets. Sans foyer, ni ligne du foyer ni cartes du foyer. */
export function SettingsHub({ inHousehold }: { inHousehold: boolean }) {
  const { data: me } = useMoi()
  const name = me.display_name ?? me.email ?? ''
  return (
    <Screen className="relative min-h-dvh overflow-hidden pb-8">
      <Sun />
      <Ground className="top-67" />
      <div className="relative z-10 mx-auto flex max-w-130 flex-col gap-3 px-4.5 pt-4">
        <Enter rang={0} className="flex items-center gap-2">
          <Link to="/accueil" aria-label={textes.back} className="bouton bouton--blanc bouton--petit size-11.5 p-0 text-[22px]">
            <Retour />
          </Link>
          <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{textes.title}</h1>
        </Enter>
        <Enter rang={1} className="flex items-center gap-3">
          <Avatar name={name} letter={initial(name)} className="size-17.5 shrink-0 text-[34px]" />
          <div className="min-w-0">
            <p className="titre truncate text-titre-s">{name}</p>
            {inHousehold && <HouseholdLine myName={name} />}
          </div>
        </Enter>
        <Enter rang={2} className="flex min-h-23 items-center gap-2">
          <Pot etat="repos" className="size-21 shrink-0" />
          <Bubble className="min-w-0 flex-auto text-texte">
            <strong className="block">{textes.bubble.strong}</strong> {textes.bubble.after}
          </Bubble>
        </Enter>
        <Enter rang={3}>
          <SettingsTopics inHousehold={inHousehold} />
        </Enter>
      </div>
    </Screen>
  )
}

/** « Foyer Sam et Léa » et ses membres : soi en jaune, l'autre en menthe (les couleurs choisies viendront avec « Notre foyer », R6). */
function HouseholdLine({ myName }: { myName: string }) {
  const { data: household } = useFoyer()
  return (
    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-libelle text-gris">
      <span className="min-w-0 break-words">{textes.household(household.name)}</span>
      {household.members.map((member) => {
        const name = member.first_name ?? (member.is_me ? myName : textes.unnamed)
        return <Avatar key={member.id} name={name} letter={initial(name)} tone={member.is_me ? 'jaune' : 'menthe'} className="size-8 text-[15px] shadow-none" />
      })}
    </p>
  )
}
