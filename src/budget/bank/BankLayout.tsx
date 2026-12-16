import { Link } from '@tanstack/react-router'
import { useEffect, useRef, type ReactNode } from 'react'
import type { AccountUse, AuthorizationPurpose } from '../../api/ressources/budget-bank'
import type { Phrase } from '../../textes/budget'
import { budgetBank as texts } from '../../textes/budget-bank'
import { Bubble } from '../../ui/Bubble'
import { Fleche } from '../../ui/icones'
import { Ground } from '../../ui/Ground'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Sun } from '../../ui/Sun'
import { BudgetColumn } from '../BudgetColumn'
import { StrongPhrase } from '../StrongPhrase'

export type Purpose = AuthorizationPurpose['purpose']

/** Le titre du parcours : brancher le joint ou un compte perso, renouveler un accès, reprendre le joint de l'autre membre, changer de banque. */
export const headingOf = (use: AccountUse, purpose: Purpose) =>
  purpose === 'new' ? (use === 'joint' ? texts.heading : texts.personal.heading) : texts.renewal[purpose].heading

const BACK = 'lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit'

/**
 * Le décor de « Brancher le compte joint » : le retour, Popote et sa bulle, puis l'étape. La bulle reste montée d'une étape à
 * l'autre : son texte qui change est annoncé.
 */
export function BankLayout({
  bubble,
  heading = texts.heading,
  onBack,
  worried = false,
  children,
}: {
  bubble: Phrase | null
  heading?: string
  onBack?: () => void
  worried?: boolean
  children: ReactNode
}) {
  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun />
      <Ground className="top-57.5" />
      <BudgetColumn>
        <header className="flex items-center gap-2 px-4 pt-4">
          {onBack ? (
            <button type="button" aria-label={texts.previousStep} onClick={onBack} className={BACK}>
              <Fleche className="size-5 rotate-180" />
            </button>
          ) : (
            <Link to="/budget" aria-label={texts.backToBudget} className={BACK}>
              <Fleche className="size-5 rotate-180" />
            </Link>
          )}
          <h1 className="sr-seul">{heading}</h1>
        </header>
        <div className="flex min-h-30 items-center gap-2 px-4 pt-2">
          <Pot etat={worried ? 'inquiet' : 'repos'} className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {bubble && <StrongPhrase phrase={bubble} />}
          </Bubble>
        </div>
        <div className="flex flex-col gap-2.25 px-4 pt-3 pb-6">{children}</div>
      </BudgetColumn>
    </Screen>
  )
}

/**
 * Le titre d'une étape, pour les lecteurs d'écran. `focus` : le focus y va quand l'étape paraît (elle remplace la précédente dans
 * la même page, et le focus resterait sinon sur un bouton qui n'est plus là).
 */
export function StepTitle({ children, focus = false }: { children: ReactNode; focus?: boolean }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focus) title.current?.focus()
  }, [focus])
  return (
    <h2 ref={title} tabIndex={-1} className="sr-seul">
      {children}
    </h2>
  )
}
