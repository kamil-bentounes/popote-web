import { Link, Navigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useCatalogIfAny, useSetup, type Catalog, type Charge, type Setup, type SetupStep } from '../../api/ressources/budget-setup'
import { budget, type Phrase } from '../../textes/budget'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Bubble } from '../../ui/Bubble'
import { Fleche } from '../../ui/icones'
import { Ground } from '../../ui/Ground'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Sun } from '../../ui/Sun'
import { formatAmount } from '../amount'
import { BudgetColumn } from '../BudgetColumn'
import { StrongPhrase } from '../StrongPhrase'
import { Charges, type Shown } from './Charges'
import { Incomes } from './Incomes'
import { saidElsewhere } from './pills'
import { SetupSteps } from './SetupSteps'
import { Share } from './Share'
import { Validated } from './Summary'
import { SHARE, useDraftWrites } from './useDraftWrites'
import { partOf, useShareChoice, type ShareChoice } from './useShareChoice'

/**
 * « Poser le budget » (spec du monde Budget, § 5) : les quatre étapes, Popote, puis l'étape en cours, d'après le brouillon du foyer
 * que rend l'API. Rien n'est gardé dans l'appareil : quitter l'écran laisse le brouillon où il en est, et il se reprend ailleurs.
 */
export function SetupScreen() {
  const { data: setup, dataUpdatedAt, isFetching } = useSetup()
  const writes = useDraftWrites()
  // Un récapitulatif validé ici sans être à jour se relit aux charges, même si l'autre a fait passer le brouillon au partage.
  const step = setup?.step === 'share' && writes.summaryOutdated ? 'charges' : (setup?.step ?? 'incomes')
  const catalog = useCatalogIfAny(step === 'charges')
  const choice = useShareChoice(setup, step === 'share')
  // Un thème passé où l'on est revenu, ou, les sept passés, le récapitulatif ; `null` : la carte où en est le brouillon.
  const [viewing, setViewing] = useState<Shown | null>(null)
  const shown: Shown = setup && viewing !== null && (setup.theme === null || (typeof viewing === 'number' && viewing < setup.theme)) ? viewing : (setup?.theme ?? 'forgotten')
  // Ce que l'écran a vu changer sous ses yeux : l'arrivée aux charges juste après les revenus (« Noté ! »), le thème qu'on vient de
  // finir (« 5 de notées. »), le dernier thème passé (« 7 thèmes passés »), le récapitulatif validé (la fête). Un brouillon repris
  // là n'a rien vu se passer.
  const [seen, setSeen] = useState(setup && { step: setup.step, theme: setup.theme })
  const [justArrived, setJustArrived] = useState(false)
  const [finished, setFinished] = useState<number | null>(null)
  const [themesDoneHere, setThemesDoneHere] = useState(false)
  // L'oubli qu'on vient de poser ou de corriger : Popote dit ce qu'il pèse par mois.
  const [forgottenNoted, setForgottenNoted] = useState<string | null>(null)
  const [justValidated, setJustValidated] = useState(false)
  // Le budget posé par « C'est bon », ici : l'écran dit « C'est réglé ! » avec les parts qu'on a lues.
  const [posedHere, setPosedHere] = useState(false)
  // La fête du récapitulatif validé est finie : le partage prend sa place.
  const [celebrated, setCelebrated] = useState(false)
  if (setup !== undefined && (setup.step !== seen?.step || setup.theme !== seen.theme)) {
    setSeen({ step: setup.step, theme: setup.theme })
    if (seen !== undefined) {
      if (setup.step !== seen.step) setJustArrived(seen.step !== 'charges' && setup.step === 'charges')
      setFinished(seen.step === 'charges' && setup.step === 'charges' && seen.theme !== null && setup.theme === themeAfter(seen.theme) ? seen.theme : null)
      if (seen.step === 'charges' && seen.theme !== null && setup.step === 'charges' && setup.theme === null) setThemesDoneHere(true)
      if (seen.step === 'charges' && setup.step === 'share') setJustValidated(true)
    }
  }
  const celebrating = step === 'share' && justValidated && !celebrated
  // Un budget posé ailleurs (ou en pause) ne se pose plus ici : l'écran Budget le montre. La pose en route n'est pas encore « ici » :
  // le brouillon relu posé arrive juste avant qu'elle le dise.
  if (setup !== undefined && setup.state !== 'drafting' && !posedHere && !writes.busy(SHARE)) return <Navigate to="/budget" replace />
  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun variant="rose" />
      <Ground className="top-57.5" />
      <BudgetColumn>
        <header className="flex items-center gap-2 px-4 pt-4">
          <Link to="/" aria-label={budget.backToHome} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="sr-seul">{texts.heading}</h1>
          {/* Le budget posé, le partage est fait : reste la banque (§ 5.5), que le brouillon ne compte pas comme une étape. */}
          <SetupSteps current={setup?.state === 'posed' ? 'bank' : step} />
        </header>
        <div className="flex min-h-30 items-center gap-2 px-4 pt-2">
          <Pot etat="repos" className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {setup === undefined ? (
              budget.loading
            ) : (
              <StrongPhrase
                phrase={
                  writes.changed ? texts.bubble.changedBy(otherName(setup)) : bubbleOf(setup, step, catalog, shown, choice, { justArrived, finished, themesDoneHere, forgottenNoted, celebrating })
                }
              />
            )}
          </Bubble>
        </div>
        <div className="flex flex-col gap-2.25 px-4 pt-3 pb-6">
          {setup === undefined ? (
            <div aria-hidden="true" className="squelette h-21" />
          ) : step === 'charges' ? (
            <Charges
              setup={setup}
              writes={writes}
              shown={shown}
              // Le thème qu'on vient de finir et l'oubli qu'on vient de poser ne se disent qu'une fois : changer de carte les tait.
              onShow={(next) => {
                setViewing(next)
                setFinished(null)
                setForgottenNoted(null)
              }}
              countedAt={dataUpdatedAt}
              counting={isFetching}
              onNoted={(charge) => setForgottenNoted(charge ?? null)}
              arrived={justArrived}
            />
          ) : celebrating ? (
            <Validated setup={setup} onDone={() => setCelebrated(true)} />
          ) : step === 'share' ? (
            <Share setup={setup} writes={writes} choice={choice} focus={justValidated} onPosed={() => setPosedHere(true)} />
          ) : (
            <Incomes setup={setup} writes={writes} />
          )}
        </div>
      </BudgetColumn>
    </Screen>
  )
}

const LAST_THEME = 7

/** Le thème qui suit ; après le dernier, les oublis, où le brouillon n'a plus de thème. */
const themeAfter = (theme: number) => (theme === LAST_THEME ? null : theme + 1)

/**
 * Ce que Popote dit (§ 5.1 à § 5.4) : l'étape, puis la carte montrée. Ce qui suit le thème qu'on vient de finir (le thème suivant,
 * ou les oublis) dit d'abord ce que pèse par mois chaque charge de ce thème qui ne tombe pas chaque mois ; un thème qui montre une
 * charge dite ailleurs dit qu'elle l'a déjà ; le dernier sans charge dite dit qu'on peut passer. Les oublis s'annoncent par
 * « 7 thèmes passés » quand on vient de finir les thèmes, et par ce qu'ils proposent quand on y revient ; un oubli posé qui ne
 * tombe pas chaque mois dit ce qu'il pèse par mois. Le récapitulatif validé dit le total, le temps de la fête.
 */
function bubbleOf(
  setup: Setup,
  step: SetupStep,
  catalog: Catalog | undefined,
  shown: Shown,
  choice: ShareChoice,
  {
    justArrived,
    finished,
    themesDoneHere,
    forgottenNoted,
    celebrating,
  }: { justArrived: boolean; finished: number | null; themesDoneHere: boolean; forgottenNoted: string | null; celebrating: boolean },
): Phrase {
  if (step === 'incomes') return texts.bubble.incomes
  if (step === 'share') return celebrating ? texts.bubble.validated(formatAmount(setup.totals.shared.amount_cents)) : shareBubble(setup, choice)
  if (step !== 'charges') return texts.bubble.noted
  if (shown === 'forgotten') {
    const noted = setup.charges.find((charge) => charge.id === forgottenNoted)
    if (noted && noted.period !== 'month') return texts.bubble.forgottenNoted(formatAmount(noted.monthly.amount_cents), noted.scope === 'shared')
    return themesDoneHere ? afterThemeNoted(setup, finished, texts.bubble.themesDone) : texts.bubble.forgotten
  }
  if (shown === 'summary') return setup.charges.some((charge) => charge.scope === 'shared') ? texts.bubble.summary : texts.bubble.noSharedCharge
  const said = (theme: number) => setup.charges.some((charge) => charge.theme === theme)
  if (justArrived && shown === setup.theme && setup.theme === 1 && !said(1)) return texts.bubble.noted
  const opening = themeOpening(setup, catalog, shown, said)
  return shown === setup.theme ? afterThemeNoted(setup, finished, opening) : opening
}

/**
 * Ce qui vient d'être noté au thème qu'on a fini, s'il a une charge qui ne tombe pas chaque mois, puis ce qui s'ouvre (le thème
 * suivant, ou les oublis) : sans l'un, la bulle tairait la conversion ; sans l'autre, elle ne dirait que le thème quitté.
 */
function afterThemeNoted(setup: Setup, finished: number | null, next: Phrase): Phrase {
  if (finished === null) return next
  const noted = setup.charges.filter((charge) => charge.theme === finished)
  const converted = noted.filter((charge) => charge.period !== 'month')
  if (converted.length === 0) return next
  const done = texts.bubble.themeNoted(noted.length, converted.map((charge) => ({ label: charge.label, perMonth: formatAmount(charge.monthly.amount_cents) })))
  return { strong: done.strong, after: `${done.after ?? ''} ${next.strong}${next.after ?? ''}` }
}

/** Ce que Popote dit en ouvrant un thème : son nom, et ce qu'il montre de déjà dit ailleurs ; le dernier, vide, se passe. */
function themeOpening(setup: Setup, catalog: Catalog | undefined, shown: number, said: (theme: number) => boolean): Phrase {
  const theme = catalog?.themes.find((other) => other.number === shown)
  const opening = texts.bubble.themes[shown as keyof typeof texts.bubble.themes]
  const already = theme ? [...new Set(saidElsewhere(theme, setup.charges).map((charge) => alreadySaid(charge, shown)))] : []
  if (opening !== undefined && already.length > 0) return { strong: opening.strong, after: ` ${already.join(' ')}` }
  if (shown === LAST_THEME && !said(LAST_THEME)) return texts.bubble.nothingForKids
  return opening ?? texts.bubble.noted
}

const CREDITS_THEME = 2

function alreadySaid(charge: Charge, shown: number): string {
  if (charge.code === 'home_loan') return shown === CREDITS_THEME ? texts.bubble.already.home_loan[2] : texts.bubble.already.home_loan.other
  if (charge.code === 'car_loan') return texts.bubble.already.car_loan
  return texts.bubble.already.other(charge.label)
}

const otherName = (setup: Setup) => setup.places.find((place) => !place.is_me)?.display_name ?? budget.partnerWithoutName

/** Ce que Popote dit du partage : la règle proposée ou choisie, ce qu'elle demande à chacun, puis ce que chacun verse. */
function shareBubble(setup: Setup, choice: ShareChoice): Phrase {
  const other = otherName(setup)
  const { shown } = choice
  const mine = shown && partOf(shown, setup.places.find((place) => place.is_me))
  const theirs = shown && partOf(shown, setup.places.find((place) => !place.is_me))
  if (setup.state === 'posed') return texts.bubble.settled(mine && theirs ? { mine: formatAmount(mine.share.amount_cents), other, theirs: formatAmount(theirs.share.amount_cents) } : null)
  if (choice.rule === null) return texts.bubble.shareUnproposed
  if (choice.rule === 'custom') return (mine && theirs ? overSalary(mine.effort_percent, theirs.effort_percent, other) : undefined) ?? texts.bubble.custom
  if (!mine || !theirs) return texts.bubble.share
  if (choice.rule === 'income') {
    // Un revenu à 0 : la règle met tout sur l'autre, et Popote le dit avant qu'on valide.
    if (mine.effort_percent === null) return texts.bubble.allOnOther(other)
    if (theirs.effort_percent === null) return texts.bubble.allOnMe(other)
    return choice.proposed ? texts.bubble.share : texts.bubble.sameEffort(mine.effort_percent)
  }
  return texts.bubble.halfEach(formatAmount(mine.share.amount_cents), halfEffort(mine.effort_percent, theirs.effort_percent, other))
}

const FULL_SALARY = 100

// Une part sans revenu ne dépasse aucun salaire : elle est déjà dite « sans revenu ».
function overSalary(mine: number | null, theirs: number | null, other: string): Phrase | undefined {
  const mineOver = mine !== null && mine > FULL_SALARY
  const theirsOver = theirs !== null && theirs > FULL_SALARY
  if (mineOver && theirsOver) return texts.bubble.overSalary.both(mine, other, theirs)
  if (mineOver) return texts.bubble.overSalary.mine(mine)
  if (theirsOver) return texts.bubble.overSalary.theirs(other, theirs)
  return undefined
}

// Ce que la moitié pèse, le plus lourd d'abord ; sans revenu, il n'y a pas d'effort à dire.
function halfEffort(mine: number | null, theirs: number | null, other: string): string {
  if (theirs !== null && (mine === null || theirs >= mine)) return texts.bubble.halfEffort.theirs(other, theirs, mine)
  if (mine !== null) return texts.bubble.halfEffort.mine(mine, other, theirs)
  return ''
}
