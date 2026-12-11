import type { SetupStep } from '../../api/ressources/budget-setup'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { classes } from '../../ui/classes'

const STEPS = ['incomes', 'charges', 'share', 'bank'] as const satisfies readonly SetupStep[]

/**
 * Les quatre étapes de la mise en place (spec du monde Budget, § 5) : celle en cours est jaune, une étape faite est verte. Un repère,
 * pas une navigation : l'étape vient du brouillon. Le `Steps` du système est une barre d'avancement, pas une rangée nommée.
 */
export function SetupSteps({ current }: { current: SetupStep }) {
  const reached = STEPS.indexOf(current)
  return (
    <ol aria-label={texts.steps.name} className="flex min-w-0 flex-auto gap-1.5">
      {STEPS.map((step, index) => {
        const done = index < reached
        const isCurrent = index === reached
        return (
          <li
            key={step}
            aria-current={isCurrent ? 'step' : undefined}
            className={classes(
              'titre grid h-10 min-w-0 flex-1 place-items-center rounded-[14px] border-[length:var(--trait)] border-encre text-pastille',
              isCurrent ? 'bg-jaune shadow-dur-petit' : done ? 'bg-menthe-pale' : 'bg-papier',
            )}
          >
            {texts.steps[step]}
            {(done || isCurrent) && <span className="sr-seul">, {isCurrent ? texts.steps.current : texts.steps.done}</span>}
          </li>
        )
      })}
    </ol>
  )
}
