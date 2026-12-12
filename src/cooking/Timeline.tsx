import * as m from 'motion/react-m'
import { useState } from 'react'
import type { PlanTimeline, TimelineStep } from '../api/ressources/plan'
import { formatDuration } from '../recipes/format'
import { plan as texts } from '../textes/plan'
import { classes } from '../ui/classes'
import { variantesBrique, type PlaceDeBrique } from '../ui/mouvement'
import { Sheet } from '../ui/Sheet'
import { useMouvementReduit } from '../ui/useMouvementReduit'

const words = texts.timeline
// La hauteur d'une ligne de la frise, en rem.
const LINE = 3
// Une couleur par recette, dans l'ordre du menu ; une étape fusionnée prend la sienne.
const RECIPE_COLORS = ['bg-jaune-pale', 'bg-menthe-pale', 'bg-rose-pale', 'bg-lilas-pale', 'bg-ciel-clair'] as const
const MERGED_COLOR = 'bg-jaune'

interface TimelineProps {
  timeline: PlanTimeline
  /** Les recettes, dans l'ordre du menu : les briques partent de là. */
  recipeIds: readonly string[]
  titleOf: (recipeId: string) => string
  cookNameOf: (ref: number) => string
}

/**
 * La frise du plan (§ 10.2) : une ligne par cuisinier, une par appareil occupé, et une brique par étape, large de sa durée. Les
 * briques partent rangées par recette et s'envolent vers leur ligne. Une étape qui prend un cuisinier et un appareil a sa brique sur
 * la ligne du cuisinier et sa copie, muette, sur celle de l'appareil. Toucher une brique montre l'étape ; la liste des briques, dans
 * l'ordre du plan, dit la frise entière à qui ne la voit pas.
 */
export function Timeline({ timeline, recipeIds, titleOf, cookNameOf }: TimelineProps) {
  const reduit = useMouvementReduit()
  // L'étape montrée reste là pendant que sa feuille redescend.
  const [shown, setShown] = useState<TimelineStep | null>(null)
  const [open, setOpen] = useState(false)
  const show = (step: TimelineStep) => {
    setShown(step)
    setOpen(true)
  }
  const lines = linesOf(timeline, cookNameOf)
  const keys = lines.map(({ key }) => key)
  const span = Math.max(1, ...timeline.steps.map((step) => step.start_min + step.duration_min))
  const departures = departuresOf(timeline.steps, recipeIds, span)
  const describe = (step: TimelineStep) => describeStep(step, titleOf, cookNameOf)
  const placeOf = (step: TimelineStep, key: string): PlaceDeBrique => ({
    top: `${keys.indexOf(key) * LINE}rem`,
    left: percent(step.start_min, span),
  })
  const brickProps = (step: TimelineStep, rank: number, key: string) => ({
    ...variantesBrique(departures[rank]!, placeOf(step, key), rank, reduit),
    style: { width: percent(step.duration_min, span), height: `${LINE}rem` },
    className: 'absolute min-w-6 p-0.5',
  })
  const brickClass = (step: TimelineStep) =>
    classes(
      'size-full truncate rounded-petit border-[length:var(--trait-fin)] border-encre px-1 text-left text-note',
      step.recipe_ids.length > 1 ? MERGED_COLOR : RECIPE_COLORS[Math.max(0, recipeIds.indexOf(step.recipe_ids[0] ?? '')) % RECIPE_COLORS.length],
      step.nature === 'alone' && 'border-dashed',
    )

  return (
    <section aria-label={words.label} className="bloc flex gap-2 p-3">
      <ul aria-hidden="true" className="flex shrink-0 flex-col">
        {lines.map(({ key, name }) => (
          <li key={key} className="flex h-12 items-center truncate titre text-note">
            {name}
          </li>
        ))}
      </ul>
      <div className="relative flex-auto overflow-hidden" style={{ height: `${lines.length * LINE}rem` }}>
        <ol aria-label={words.steps}>
          {timeline.steps.map((step, rank) => {
            const { name, rest } = describe(step)
            return (
              <m.li key={step.step_id} {...brickProps(step, rank, mainLineOf(step))}>
                <button type="button" aria-label={[name, ...rest].join(', ')} className={brickClass(step)} onClick={() => show(step)}>
                  {name}
                </button>
              </m.li>
            )
          })}
        </ol>
        <div aria-hidden="true">
          {timeline.steps.map((step, rank) =>
            step.cook_ref !== null && step.appliance !== null ? (
              <m.div key={step.step_id} {...brickProps(step, rank, applianceLine(step.appliance))}>
                <button type="button" tabIndex={-1} className={brickClass(step)} onClick={() => show(step)}>
                  {describe(step).name}
                </button>
              </m.div>
            ) : null,
          )}
        </div>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={shown === null ? words.label : describe(shown).name}>
        {shown !== null && <StepDetails {...describe(shown)} />}
      </Sheet>
    </section>
  )
}

function StepDetails({ how, when }: { how: string[]; when: string[] }) {
  return (
    <div className="flex flex-col gap-1 text-texte">
      <p>{words.capitalized(how.join(', '))}</p>
      <p>{words.capitalized(when.join(', '))}</p>
    </div>
  )
}

const percent = (minutes: number, span: number) => `${Math.round((minutes / span) * 10000) / 100}%`

const cookLine = (ref: number) => `cook:${ref}`
const applianceLine = (code: string) => `appliance:${code}`
const BY_ITSELF = 'byItself'

/** La ligne d'une étape : son cuisinier, sinon son appareil, sinon celle des étapes qui se font seules. */
function mainLineOf(step: TimelineStep): string {
  if (step.cook_ref !== null) return cookLine(step.cook_ref)
  return step.appliance === null ? BY_ITSELF : applianceLine(step.appliance)
}

/** Les lignes : les cuisiniers par rang, puis les appareils dans l'ordre où le plan les prend, puis les étapes qui se font seules. */
function linesOf({ cooks, steps }: PlanTimeline, cookNameOf: (ref: number) => string): { key: string; name: string }[] {
  const refs = new Set([...cooks.map(({ ref }) => ref), ...steps.flatMap(({ cook_ref }) => (cook_ref === null ? [] : [cook_ref]))])
  const appliances = new Set(steps.flatMap(({ appliance }) => (appliance === null ? [] : [appliance])))
  return [
    ...[...refs].sort((one, other) => one - other).map((ref) => ({ key: cookLine(ref), name: cookNameOf(ref) })),
    ...[...appliances].map((code) => ({ key: applianceLine(code), name: words.appliance(code) })),
    ...(steps.some((step) => mainLineOf(step) === BY_ITSELF) ? [{ key: BY_ITSELF, name: words.byItself }] : []),
  ]
}

/** D'où part chaque brique : la ligne de sa première recette, dans l'ordre du menu, à la suite des étapes d'avant de cette recette. */
function departuresOf(steps: readonly TimelineStep[], recipeIds: readonly string[], span: number): PlaceDeBrique[] {
  const elapsed = new Map<number, number>()
  return steps.map((step) => {
    const index = recipeIds.indexOf(step.recipe_ids[0] ?? '')
    const row = index === -1 ? recipeIds.length : index
    const start = elapsed.get(row) ?? 0
    elapsed.set(row, start + step.duration_min)
    return { top: `${row * LINE}rem`, left: percent(start, span) }
  })
}

/** Ce qu'on dit d'une étape : son nom (l'étape ajoutée, ses recettes), puis qui, comment, avec quoi ; puis quand, et combien de temps. */
function describeStep(step: TimelineStep, titleOf: (recipeId: string) => string, cookNameOf: (ref: number) => string) {
  const name = words.name(step.label_code === null ? null : words.added[step.label_code], step.recipe_ids.map(titleOf))
  const how = [
    ...(step.cook_ref === null ? [] : [cookNameOf(step.cook_ref)]),
    words.nature[step.nature],
    ...(step.appliance === null ? [] : [words.with(step.appliance)]),
    ...(step.temperature === null ? [] : [words.temperature(step.temperature)]),
  ]
  const when = [words.from(step.start_min === 0 ? null : formatDuration(step.start_min)), words.during(formatDuration(step.duration_min))]
  return { name, how, when, rest: [...how, ...when] }
}
