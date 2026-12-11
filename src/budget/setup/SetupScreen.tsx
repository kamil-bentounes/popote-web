import { Link } from '@tanstack/react-router'
import { useSetup, type Setup } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Bubble } from '../../ui/Bubble'
import { Fleche } from '../../ui/icones'
import { Ground } from '../../ui/Ground'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Sun } from '../../ui/Sun'
import { StrongPhrase } from '../StrongPhrase'
import { Incomes } from './Incomes'
import { SetupSteps } from './SetupSteps'
import { useDraftWrites } from './useDraftWrites'

/**
 * « Poser le budget » (spec du monde Budget, § 5) : les quatre étapes, Popote, puis l'étape en cours, d'après le brouillon du foyer
 * que rend l'API. Rien n'est gardé dans l'appareil : quitter l'écran laisse le brouillon où il en est, et il se reprend ailleurs.
 */
export function SetupScreen() {
  const { data: setup } = useSetup()
  const writes = useDraftWrites()
  const step = setup?.step ?? 'incomes'
  return (
    <Screen className="relative min-h-dvh overflow-hidden">
      <Sun variant="rose" />
      <Ground className="top-57.5" />
      <header className="relative z-10 flex items-center gap-2 px-4 pt-4">
        <Link to="/" aria-label={budget.backToHome} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
          <Fleche className="size-5 rotate-180" />
        </Link>
        <h1 className="sr-seul">{texts.heading}</h1>
        <SetupSteps current={step} />
      </header>
      <div className="relative z-10 flex min-h-30 items-center gap-2 px-4 pt-2">
        <Pot etat="repos" className="size-24 shrink-0" />
        <Bubble announce className="min-w-0 flex-auto text-texte">
          {setup === undefined ? budget.loading : <StrongPhrase phrase={writes.changed ? texts.bubble.changedBy(otherName(setup)) : step === 'incomes' ? texts.bubble.incomes : texts.bubble.noted} />}
        </Bubble>
      </div>
      <div className="relative z-10 flex flex-col gap-2.25 px-4 pt-3 pb-6">
        {setup ? <Incomes setup={setup} writes={writes} /> : <div aria-hidden="true" className="squelette h-21" />}
      </div>
    </Screen>
  )
}

const otherName = (setup: Setup) => setup.places.find((place) => !place.is_me)?.display_name ?? budget.partnerWithoutName
