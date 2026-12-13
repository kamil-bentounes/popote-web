import { settings as textes } from '../textes/settings'
import { Bubble } from '../ui/Bubble'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'

const TITLES = { ...textes.cards, ...textes.lines }

/** La colonne d'un sujet des réglages : seule sur un téléphone, à droite des sujets sur un grand écran. */
export const SUBJECT_SCREEN = 'mx-auto flex max-w-130 flex-col gap-4 px-4.5 pt-4 pb-8 min-[900px]:mx-0 min-[900px]:px-0'

/** Un sujet des réglages dont l'écran n'est pas encore là : son titre, et Popote qui le dit. Chaque sujet remplace cette coquille par son écran. */
export function SettingsSubject({ topic }: { topic: Exclude<keyof typeof TITLES, 'goals' | 'notifications' | 'kitchen' | 'household' | 'popote' | 'account' | 'data' | 'about'> }) {
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{TITLES[topic]}</h1>
      <div className="flex items-center gap-2">
        <Pot etat="repos" className="size-21 shrink-0" />
        <Bubble className="min-w-0 flex-auto text-texte">{textes.soon}</Bubble>
      </div>
    </Screen>
  )
}
