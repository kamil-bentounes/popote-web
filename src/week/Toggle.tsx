import type { Week } from '../api/ressources/week'
import { week as texts } from '../textes/week'
import { Button } from '../ui/Button'

/** Un choix parmi quelques-uns, en boutons pressés ou non : la personne, la période. */
export function Toggle<Value extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string
  options: readonly { value: Value; label: string }[]
  value: Value
  onChange: (value: Value) => void
}) {
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-seul">{legend}</legend>
      {options.map((option) => (
        <Button
          key={option.value}
          size="petit"
          variant={option.value === value ? 'jaune' : 'blanc'}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </fieldset>
  )
}

/** « Moi » et l'autre membre du foyer ; seul dans son foyer, il n'y a rien à choisir. */
export function PersonToggle({ week, legend, personId, onChange }: { week: Week; legend: string; personId: string; onChange: (personId: string) => void }) {
  const others = week.people.filter((person) => person.person_id !== week.me)
  if (others.length === 0) return null
  const options = [{ value: week.me, label: texts.me }, ...others.map((person) => ({ value: person.person_id, label: person.first_name }))]
  return <Toggle legend={legend} options={options} value={personId} onChange={onChange} />
}
