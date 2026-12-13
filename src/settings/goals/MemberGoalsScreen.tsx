import { useSuspenseQuery } from '@tanstack/react-query'
import { useFoyer } from '../../api/ressources/foyer'
import { memberGoalsOptions, type MemberGauge } from '../../api/ressources/goals'
import { settings } from '../../textes/settings'
import { today } from '../../textes/today'
import { Gauge } from '../../ui/Gauge'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'

const texts = settings.goals.other

/**
 * Les objectifs de l'autre membre du foyer (spec § 5.1), en lecture seule : ce qui vaut aujourd'hui, le changement qui vaudra demain et
 * où il en est aujourd'hui. Ni poignée ni « Enregistrer » : chacun règle les siens.
 */
export function MemberGoalsScreen({ memberId }: { memberId: string }) {
  const { data: goals } = useSuspenseQuery(memberGoalsOptions(memberId))
  const { data: household } = useFoyer()
  const name = household.members.find((member) => member.id === memberId)?.first_name ?? settings.unnamed
  const { current, pending, today: day } = goals
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{texts.title(name)}</h1>
      <div className="flex items-start gap-2">
        <Pot etat="repos" className="size-21 shrink-0" />
        <p data-testid="bulle-objectifs" className="bulle min-w-0 flex-auto text-texte">
          {current ? (
            <>
              <strong className="block">{`${texts.title(name)}.`}</strong> {texts.goal(current.energy_kcal, current.protein_g)}
            </>
          ) : (
            texts.notSet(name)
          )}
        </p>
      </div>
      {pending && <p className="pastille pastille--lilas self-start">{texts.pending(pending.energy_kcal, pending.protein_g)}</p>}
      {current && (
        <div className="bloc flex flex-col gap-4 p-4">
          <MemberGaugeLine words={today.journey.energy} gauge={day.energy} said={texts.today.energy} tone="tomate" />
          <MemberGaugeLine words={today.journey.protein} gauge={day.protein} said={texts.today.protein} tone="ciel" />
        </div>
      )}
    </Screen>
  )
}

type Words = (typeof today.journey)['energy' | 'protein']

function MemberGaugeLine({ words, gauge, said, tone }: { words: Words; gauge: MemberGauge; said: (value: number, goal: number) => string; tone: 'tomate' | 'ciel' }) {
  if (gauge.goal === null) return null
  return (
    <div>
      <p aria-hidden="true" className="mx-0.5 mb-1 flex items-baseline justify-between gap-2 text-note">
        <span>{words.name}</span>
        <span className="font-semibold">{said(gauge.value, gauge.goal)}</span>
      </p>
      <Gauge name={words.label(gauge.value, gauge.goal)} value={(gauge.value / gauge.goal) * 100} tone={gauge.value > gauge.goal && tone === 'tomate' ? 'trop' : tone} />
    </div>
  )
}
