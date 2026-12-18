import { useId } from 'react'
import type { RecipeSheet } from '../api/ressources/recipes'
import { recipeSheet as texts } from '../textes/recipes'
import { classes } from '../ui/classes'
import { formatDuration, formatLineQuantity } from './format'

const ROW = 'flex items-start gap-3 border-b-2 border-filet py-2.5 last:border-b-0'
const NATURE = { hands: 'pastille--menthe', watch: '', alone: 'pastille--lilas' } as const

/**
 * Le texte d'une étape garde au moins 16 rem avant que sa pastille et sa durée lui prennent de la place : sur un téléphone, elles
 * passent dessous, en ligne ; sur un écran large, elles restent à côté, en colonne. Le brouillon partage ces classes.
 */
export const STEP_BODY = 'flex min-w-0 flex-auto flex-wrap items-start gap-x-3 gap-y-1'
export const STEP_TEXT = 'min-w-0 grow basis-64 pt-1 break-words'
export const STEP_FACTS = 'ms-auto flex flex-wrap items-center justify-end gap-x-2 gap-y-1 sm:flex-col sm:items-end'

const SECTION = 'bloc flex flex-col gap-1 p-5'
const HEADING = 'titre text-titre-s'

/** Les gestes qu'une étape « sans toi » écrit avant son attente (« Coupe…, enfourne 40 min ») : ils se lisent avant elle. */
export function HandsBefore({ minutes }: { minutes: number | null }) {
  if (minutes === null) return null
  return (
    <span className="text-note">
      <strong>{formatDuration(minutes)}</strong> {texts.handsBefore}
    </span>
  )
}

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
              {line.quantity !== null && <strong className="titre">{formatLineQuantity(line.quantity, line.unit)}</strong>}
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
      {sheet.steps.length === 0 ? (
        <p className="texte-doux">{texts.noSteps}</p>
      ) : (
        <ol aria-labelledby={headingId} aria-busy={busy || undefined} className={classes('flex flex-col', busy && 'opacity-60')}>
          {sheet.steps.map((step, index) => (
            <li key={step.rank} className={ROW}>
              <span
                aria-hidden="true"
                className="titre grid size-8 shrink-0 place-items-center rounded-petit border-[length:var(--trait-fin)] border-encre bg-jaune-pale"
              >
                {index + 1}
              </span>
              <span className={STEP_BODY}>
                <span className={STEP_TEXT}>{step.text}</span>
                {(step.nature !== null || step.minutes !== null || step.needs_check) && (
                  <span className={STEP_FACTS}>
                    <HandsBefore minutes={step.hands_minutes} />
                    {step.nature !== null && <span className={classes('pastille', NATURE[step.nature])}>{texts.nature[step.nature]}</span>}
                    {step.minutes !== null && (
                      <span className="text-note">
                        <strong>{formatDuration(step.minutes)}</strong>
                        {step.time_origin === 'estimated' && <span className="texte-doux"> {texts.estimated}</span>}
                      </span>
                    )}
                    {step.needs_check && <span className="pastille pastille--rose">{texts.toCheck}</span>}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
