import { useId } from 'react'
import type { RecipeSheet } from '../api/ressources/recipes'
import { recipeSheet as texts } from '../textes/recipes'
import { classes } from '../ui/classes'
import { formatDuration, formatQuantity } from './format'

const ROW = 'flex items-start gap-3 border-b-2 border-filet py-2.5 last:border-b-0'
const NATURE = { hands: 'pastille--menthe', watch: '', alone: 'pastille--lilas' } as const

const SECTION = 'bloc flex flex-col gap-1 p-5'
const HEADING = 'titre text-titre-s'

const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase('fr') + text.slice(1)

/**
 * Les ingrédients, à l'échelle des parts choisies. L'aliment reconnu est toujours montré (spec § 4.4), et la ligne telle que la
 * recette l'écrit dessous : ses nombres sont ceux de la recette, la quantité à droite celle des parts choisies. Une ligne sans
 * aliment ou sans quantité porte son étiquette (« pas compté », « quelle quantité ? »…).
 */
export function Ingredients({ sheet, busy }: { sheet: RecipeSheet; busy: boolean }) {
  const headingId = useId()
  return (
    <section className={SECTION}>
      <h2 id={headingId} className={HEADING}>
        {texts.ingredients}
      </h2>
      <ul aria-labelledby={headingId} aria-busy={busy || undefined} className={classes('flex flex-col', busy && 'opacity-60')}>
        {sheet.ingredients.map((line) => (
          <li key={line.rank} className={ROW}>
            <span className="flex min-w-0 flex-auto flex-col">
              <span className="font-extrabold break-words">{line.food === null ? line.text : capitalized(line.food.name)}</span>
              {line.food !== null && <span className="text-note break-words texte-doux">{line.text}</span>}
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              {line.quantity !== null && <strong className="titre">{formatQuantity(line.quantity, line.unit)}</strong>}
              {line.state !== 'recognized' && <span className="pastille pastille--rose">{texts.lineState[line.state]}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Les étapes, numérotées, avec leur pilule (« tes gestes », « à surveiller », « sans toi ») et leur durée à l'échelle des parts. */
export function Steps({ sheet, busy }: { sheet: RecipeSheet; busy: boolean }) {
  const headingId = useId()
  return (
    <section className={SECTION}>
      <h2 id={headingId} className={HEADING}>
        {texts.steps}
      </h2>
      <ol aria-labelledby={headingId} aria-busy={busy || undefined} className={classes('flex flex-col', busy && 'opacity-60')}>
        {sheet.steps.map((step, index) => (
          <li key={step.rank} className={ROW}>
            <span
              aria-hidden="true"
              className="titre grid size-8 shrink-0 place-items-center rounded-petit border-[length:var(--trait-fin)] border-encre bg-jaune-pale"
            >
              {index + 1}
            </span>
            <span className="min-w-0 flex-auto pt-1 break-words">{step.text}</span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              {step.nature !== null && <span className={classes('pastille', NATURE[step.nature])}>{texts.nature[step.nature]}</span>}
              {step.minutes !== null && (
                <span className="text-note">
                  <strong>{formatDuration(step.minutes)}</strong>
                  {step.time_origin === 'estimated' && <span className="texte-doux"> {texts.estimated}</span>}
                </span>
              )}
              {step.needs_check && <span className="pastille pastille--rose">{texts.toCheck}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
