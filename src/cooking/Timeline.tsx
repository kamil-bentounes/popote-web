import * as m from 'motion/react-m'
import { useState } from 'react'
import type { PlanTimeline, TimelineStep } from '../api/ressources/plan'
import { formatDuration } from '../recipes/format'
import { plan as texts } from '../textes/plan'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { variantesBrique, type PlaceDeBrique } from '../ui/mouvement'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { recipeColor } from './recipeColor'

/** Une étape et son numéro dans l'ordre du plan, tels qu'on les a touchés. */
interface NumberedStep {
  step: TimelineStep
  number: number
}

const words = texts.timeline
// La hauteur d'une ligne de la frise, en rem.
const LINE = 3
// La place d'un numéro à deux chiffres, entier, en rem : la largeur d'une brique au plus court.
const NUMBER_ROOM = 2.25
// Une étape fusionnée prend sa couleur, hors de celles des recettes.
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
 * la ligne du cuisinier et sa copie, muette, sur celle de l'appareil. Chaque brique porte son numéro dans l'ordre du plan, puis son
 * nom ; deux briques qui partent à la même minute sur une ligne s'empilent. Toucher une brique montre l'étape ; la liste des briques,
 * dans l'ordre du plan, dit la frise entière à qui ne la voit pas.
 */
export function Timeline({ timeline, recipeIds, titleOf, cookNameOf }: TimelineProps) {
  const reduit = useMouvementReduit()
  // L'étape montrée reste là pendant que sa feuille redescend.
  const [shown, setShown] = useState<NumberedStep | null>(null)
  const [open, setOpen] = useState(false)
  useBackCloses('timeline', open, () => setOpen(false))
  const show = (step: TimelineStep, number: number) => {
    setShown({ step, number })
    setOpen(true)
  }
  const stack = stackOf(timeline.steps)
  const lines = linesOf(timeline, cookNameOf).map((line) => ({ ...line, laneCount: stack.laneCount(line.key) }))
  // La première rangée de chaque ligne, et le nombre de rangées de la frise.
  const firstLanes = new Map<string, number>()
  let laneTotal = 0
  for (const { key, laneCount } of lines) {
    firstLanes.set(key, laneTotal)
    laneTotal += laneCount
  }
  const span = Math.max(1, ...timeline.steps.map((step) => step.start_min + step.duration_min))
  const minWidth = `${span * minuteWidth(stack.startsByLine)}rem`
  const departures = departuresOf(timeline.steps, recipeIds, span)
  const describe = (step: TimelineStep, number: number) => describeStep(step, number, titleOf, cookNameOf)
  const placeOf = (step: TimelineStep, key: string, lane: number): PlaceDeBrique => ({
    top: `${(firstLanes.get(key)! + lane) * LINE}rem`,
    left: percent(step.start_min, span),
  })
  const brickProps = (step: TimelineStep, rank: number, key: string, lane: number) => ({
    ...variantesBrique(departures[rank]!, placeOf(step, key, lane), rank, reduit),
    // Une brique passe devant celles qui commencent avant elle : son numéro, à sa gauche, reste visible. Assez large pour lui, entier :
    // le seul repère d'une brique trop courte pour son nom.
    style: { width: percent(step.duration_min, span), minWidth: `${NUMBER_ROOM}rem`, height: `${LINE}rem`, zIndex: step.start_min },
    className: 'absolute p-0.5',
  })
  const brickClass = (step: TimelineStep) =>
    classes(
      'flex size-full items-center gap-1 overflow-hidden rounded-petit border-[length:var(--trait-fin)] border-encre px-1 text-left text-note',
      step.recipe_ids.length > 1 ? MERGED_COLOR : recipeColor(recipeIds, step.recipe_ids[0] ?? ''),
      step.nature === 'alone' && 'border-dashed',
    )

  return (
    <section aria-label={words.label} className="bloc flex gap-2 p-3">
      {/* Un prénom de 40 caractères ne prend pas la place des briques : la colonne s'arrête à 6 rem, le prénom s'y coupe. */}
      <ul aria-hidden="true" className="flex max-w-24 shrink-0 flex-col">
        {lines.map(({ key, name, laneCount }) => (
          <li key={key} className="flex items-center titre text-note" style={{ height: `${laneCount * LINE}rem` }}>
            <span className="truncate">{name}</span>
          </li>
        ))}
      </ul>
      <div className="flex-auto overflow-x-auto overflow-y-hidden" style={{ height: `${laneTotal * LINE}rem` }}>
        {/* La largeur d'une brique au plus court, laissée au bout : la dernière, même courte, ne sort pas de la frise. */}
        <div className="relative isolate h-full" style={{ minWidth, marginInlineEnd: `${NUMBER_ROOM}rem` }}>
          <ol aria-label={words.steps}>
            {timeline.steps.map((step, rank) => {
              const { title, rest } = describe(step, rank + 1)
              return (
                <m.li key={step.step_id} {...brickProps(step, rank, mainLineOf(step), stack.lanes[rank]!.main)}>
                  <button type="button" aria-label={[title, ...rest].join(', ')} className={brickClass(step)} onClick={() => show(step, rank + 1)}>
                    <BrickText step={step} number={rank + 1} titleOf={titleOf} />
                  </button>
                </m.li>
              )
            })}
          </ol>
          <div aria-hidden="true">
            {timeline.steps.map((step, rank) => {
              const copyLine = copyLineOf(step)
              return copyLine === null ? null : (
                <m.div key={step.step_id} {...brickProps(step, rank, copyLine, stack.lanes[rank]!.copy)}>
                  <button type="button" tabIndex={-1} className={brickClass(step)} onClick={() => show(step, rank + 1)}>
                    <BrickText step={step} number={rank + 1} titleOf={titleOf} />
                  </button>
                </m.div>
              )
            })}
          </div>
        </div>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={shown === null ? words.label : describe(shown.step, shown.number).title}>
        {shown !== null && <StepDetails {...describe(shown.step, shown.number)} close={() => setOpen(false)} />}
      </Sheet>
    </section>
  )
}

/** Le numéro, entier même sur la brique la plus étroite, puis le nom, coupé s'il le faut. */
function BrickText({ step, number, titleOf }: { step: TimelineStep; number: number; titleOf: (recipeId: string) => string }) {
  return (
    <>
      <span className="shrink-0 font-extrabold">{words.rank(number)}</span>{' '}
      <span className="min-w-0 truncate">{nameOf(step, titleOf)}</span>
    </>
  )
}

function StepDetails({ text, how, when, close }: { text: string | null; how: string[]; when: string[]; close: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 text-texte">
        {text !== null && <p className="font-bold">{text}</p>}
        <p>{words.capitalized(how.join(', '))}</p>
        <p>{words.capitalized(when.join(', '))}</p>
      </div>
      <Button variant="blanc" onClick={close}>
        {words.close}
      </Button>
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

/** La ligne de la copie muette d'une étape qui prend un cuisinier et un appareil : celle de l'appareil. */
const copyLineOf = (step: TimelineStep) => (step.cook_ref !== null && step.appliance !== null ? applianceLine(step.appliance) : null)

/**
 * La rangée de chaque brique dans sa ligne, et celle de sa copie : deux briques qui partent à la même minute se couvriraient entières,
 * la suivante passe dessous. Une ligne a autant de rangées que de briques qui y partent ensemble, une au moins.
 */
function stackOf(steps: readonly TimelineStep[]) {
  const startsByLine = new Map<string, Map<number, number>>()
  const laneOn = (line: string, start: number) => {
    const starts = startsByLine.get(line) ?? new Map<number, number>()
    const lane = starts.get(start) ?? 0
    startsByLine.set(line, starts.set(start, lane + 1))
    return lane
  }
  const lanes = steps.map((step) => {
    const copyLine = copyLineOf(step)
    return { main: laneOn(mainLineOf(step), step.start_min), copy: copyLine === null ? 0 : laneOn(copyLine, step.start_min) }
  })
  const laneCount = (line: string) => Math.max(1, ...(startsByLine.get(line)?.values() ?? []))
  return { lanes, laneCount, startsByLine }
}

/**
 * La largeur d'une minute, en rem, au moins : deux briques qui se suivent sur une ligne laissent à la première la place de son
 * numéro, même à une minute d'écart. Plus large que l'écran, la frise défile.
 */
function minuteWidth(startsByLine: ReadonlyMap<string, ReadonlyMap<number, number>>): number {
  const gaps = [...startsByLine.values()].flatMap((starts) => {
    const ordered = [...starts.keys()].sort((one, other) => one - other)
    return ordered.slice(1).map((start, index) => start - ordered[index]!)
  })
  return gaps.length === 0 ? 0 : NUMBER_ROOM / Math.min(...gaps)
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

/** Le nom d'une étape : l'étape ajoutée, ses recettes. */
const nameOf = (step: TimelineStep, titleOf: (recipeId: string) => string) =>
  words.name(step.label_code === null ? null : words.added[step.label_code], step.recipe_ids.map(titleOf))

/**
 * Ce qu'on dit d'une étape : son numéro et son nom, son geste écrit, puis qui, comment, avec quoi ; puis quand, et combien de temps.
 */
function describeStep(step: TimelineStep, number: number, titleOf: (recipeId: string) => string, cookNameOf: (ref: number) => string) {
  const title = words.numbered(number, nameOf(step, titleOf))
  const how = [
    ...(step.cook_ref === null ? [] : [cookNameOf(step.cook_ref)]),
    words.nature[step.nature],
    ...(step.appliance === null ? [] : [words.with(step.appliance)]),
    ...(step.temperature === null ? [] : [words.temperature(step.temperature)]),
  ]
  const when = [words.from(step.start_min === 0 ? null : formatDuration(step.start_min)), words.during(formatDuration(step.duration_min))]
  const gesture = step.text === null ? [] : [words.gesture(step.text)]
  return { title, text: step.text, how, when, rest: [...gesture, ...how, ...when] }
}
