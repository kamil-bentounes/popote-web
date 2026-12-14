import { useId } from 'react'
import type { DraftIngredient, DraftStep, ReadyDraft } from '../api/ressources/recipe-drafts'
import { recipeDraft as texts } from '../textes/recipe-drafts'
import { recipeSheet } from '../textes/recipes'
import { classes } from '../ui/classes'
import { Coche } from '../ui/icones'
import { formatDuration } from './format'
import { Values } from './RecipeFacts'

const ROW = 'flex items-start gap-3 border-b-2 border-dashed border-filet py-2.5 last:border-b-0'
const NATURE = { hands: 'pastille--menthe', watch: '', alone: 'pastille--lilas' } as const
const DOUBT = 'pastille pastille--rose'
const HEADING = 'titre text-titre-s'

/**
 * Le récapitulatif d'une recette lue, en ticket (spec § 8.2) : chaque ligne telle que la recette l'écrit, avec sa coche ou ce
 * qui en manque, et l'aliment reconnu dessous ; chaque étape avec sa nature et sa durée, « estimé » si elle n'était pas écrite. Tout
 * texte venu de la source est rendu comme du texte (§ 8.6).
 */
export function DraftTicket({ draft }: { draft: ReadyDraft }) {
  return (
    <article aria-label={texts.ticket} className="bloc flex flex-col gap-4 p-5">
      <div className="flex flex-col gap-2">
        <h1 className="titre text-titre-l break-words">{draft.title ?? texts.untitled}</h1>
        <Servings draft={draft} />
      </div>
      <Ingredients lines={draft.ingredients} />
      <Steps steps={draft.steps} />
      <DraftValues draft={draft} />
    </article>
  )
}

function Servings({ draft }: { draft: ReadyDraft }) {
  if (draft.servings === null) return <p className={classes(DOUBT, 'self-start')}>{texts.noServings}</p>
  return (
    <p className="flex items-center gap-2">
      <strong>{texts.servings(draft.servings)}</strong>
      {draft.servings_origin === 'assumed' && <span className="pastille bg-papier px-2 py-0">{recipeSheet.assumed}</span>}
    </p>
  )
}

function Ingredients({ lines }: { lines: DraftIngredient[] }) {
  const headingId = useId()
  if (lines.length === 0) return null
  return (
    <section className="flex flex-col gap-1">
      <h2 id={headingId} className={HEADING}>
        {texts.ingredients}
      </h2>
      <ul aria-labelledby={headingId} className="flex flex-col">
        {lines.map((line) => (
          <li key={line.id} className={ROW}>
            <span className="flex min-w-0 flex-auto flex-col">
              <span className="break-words">{line.text}</span>
              {line.food !== null && <span className="text-note break-words texte-doux">{line.food.name}</span>}
            </span>
            {line.state === 'recognized' ? (
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-menthe-pale">
                <Coche className="size-4" />
                <span className="sr-seul">{texts.recognized}</span>
              </span>
            ) : (
              <span className={classes(DOUBT, 'shrink-0')}>{recipeSheet.lineState[line.state]}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Steps({ steps }: { steps: DraftStep[] }) {
  const headingId = useId()
  if (steps.length === 0) return null
  return (
    <section className="flex flex-col gap-1">
      <h2 id={headingId} className={HEADING}>
        {texts.steps}
      </h2>
      <ol aria-labelledby={headingId} className="flex flex-col">
        {steps.map((step, index) => (
          <li key={step.id} className={ROW}>
            <span
              aria-hidden="true"
              className="titre grid size-8 shrink-0 place-items-center rounded-petit border-[length:var(--trait-fin)] border-encre bg-jaune-pale"
            >
              {index + 1}
            </span>
            <span className="min-w-0 flex-auto pt-1 break-words">{step.text}</span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              {step.nature !== null && <span className={classes('pastille', NATURE[step.nature])}>{recipeSheet.nature[step.nature]}</span>}
              {step.minutes === null ? (
                <span className={DOUBT}>{texts.howLong}</span>
              ) : (
                <span className="text-note">
                  <strong>{formatDuration(step.minutes)}</strong>
                  {step.time_origin === 'estimated' && <span className="texte-doux"> {recipeSheet.estimated}</span>}
                </span>
              )}
              {step.checks.length > 0 && <span className={DOUBT}>{recipeSheet.toCheck}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** Les valeurs d'une part : « à calculer » tant que Popote a des questions, puis calculées, ou inconnues avec leur raison. */
function DraftValues({ draft }: { draft: ReadyDraft }) {
  if (draft.values === null && draft.questions.length > 0) {
    return (
      <p className="flex flex-wrap items-center gap-2">
        <strong>{texts.values}</strong> <span className="pastille bg-papier">{texts.toCompute}</span>
      </p>
    )
  }
  return <Values sheet={draft} />
}
