import { useId } from 'react'
import type { DraftPart, ReadyDraft, SplitMode } from '../api/ressources/recipe-drafts'
import { recipeDraft as texts } from '../textes/recipe-drafts'
import { Button } from '../ui/Button'

const HEADING = 'titre text-titre-s'

/**
 * Les recettes qu'un même texte contient (spec § 8.4), chacune avec ses ingrédients et ses étapes, et le choix : « Ensemble » ou
 * « Séparées ». Avant lui, l'API refuse toute autre écriture : ni question, ni correction, ni « Garder ».
 */
export function DraftParts({ draft, busy, onSplit }: { draft: ReadyDraft; busy: boolean; onSplit: (mode: SplitMode) => void }) {
  const ingredients = new Map(draft.ingredients.map(({ id, text }) => [id, text]))
  const steps = new Map(draft.steps.map(({ id, text }) => [id, text]))
  return (
    <>
      <h1 className="sr-seul">{texts.parts.heading}</h1>
      {draft.parts.map((part, rank) => (
        // L'ordre des recettes est celui du texte, fixé à la lecture : leur rang les distingue, deux peuvent avoir le même titre.
        <Part key={rank} part={part} ingredients={ingredients} steps={steps} />
      ))}
      <div className="flex flex-wrap gap-3">
        <Button variant="jaune" busy={busy} onClick={() => onSplit('together')}>
          {texts.parts.together}
        </Button>
        <Button variant="blanc" busy={busy} onClick={() => onSplit('apart')}>
          {texts.parts.apart}
        </Button>
      </div>
    </>
  )
}

function Part({
  part,
  ingredients,
  steps,
}: {
  part: DraftPart
  ingredients: ReadonlyMap<string, string>
  steps: ReadonlyMap<string, string>
}) {
  const headingId = useId()
  const lines = (ids: readonly string[], textOf: ReadonlyMap<string, string>) =>
    ids.flatMap((id) => {
      const text = textOf.get(id)
      return text === undefined ? [] : [<li key={id}>{text}</li>]
    })
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-2 p-5">
      <h2 id={headingId} className="titre text-titre-l break-words">
        {part.title}
      </h2>
      {part.ingredient_ids.length > 0 && (
        <>
          <h3 className={HEADING}>{texts.ingredients}</h3>
          <ul className="flex list-disc flex-col pl-5">{lines(part.ingredient_ids, ingredients)}</ul>
        </>
      )}
      {part.step_ids.length > 0 && (
        <>
          <h3 className={HEADING}>{texts.steps}</h3>
          <ol className="flex list-decimal flex-col pl-5">{lines(part.step_ids, steps)}</ol>
        </>
      )}
    </section>
  )
}
