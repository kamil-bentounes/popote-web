import { useQueries } from '@tanstack/react-query'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { CookingSession } from '../api/ressources/cooking'
import type { CurrentCard, IngredientFood, IngredientMissing, StepFailed } from '../api/ressources/cooking-kitchen'
import { recipeSheetOptions } from '../api/ressources/recipes'
import { StrongPhrase } from '../budget/StrongPhrase'
import { writtenQuantities } from '../shopping/written'
import { kitchen as texts } from '../textes/kitchen'
import { capitalized } from '../textes/plan'
import { shopping } from '../textes/shopping'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { namedOrAll } from './kitchenVoice'
import type { MissingChosen } from './useKitchenGestures'

/** La carte vue à l'ouverture de « Un souci ». */
export type TroubledCard = Pick<CurrentCard, 'step_id' | 'text' | 'recipe_ids' | 'ingredients'>

/**
 * Ce qui peut manquer à une carte : ses aliments reconnus, une fois chacun, par leur nom de tous les jours. Une recette dont l'étape
 * n'est liée à aucune ligne (les recettes héritées) donne, comme au dos de la carte, ceux de sa fiche que l'étape nomme, ou toute sa
 * fiche : l'API accepte tout aliment des recettes de l'étape. Une ligne que l'API n'a pas reconnue ne peut pas se dire manquante.
 */
function useMissableFoods({ text, recipe_ids, ingredients }: TroubledCard, recipes: CookingSession['recipes']) {
  const unlinked = recipe_ids.filter((recipeId) => !ingredients.some((line) => line.recipe_id === recipeId))
  const sheets = useQueries({
    queries: unlinked.map((recipeId) => recipeSheetOptions(recipeId, recipes.find((each) => each.recipe_id === recipeId)?.servings)),
  })
  const lines = [...ingredients, ...sheets.flatMap(({ data }) => (data === undefined ? [] : namedOrAll(text, data.ingredients)))]
  const foods = new Map<string, IngredientFood>()
  for (const { food } of lines) if (food !== null && !foods.has(food.id)) foods.set(food.id, { id: food.id, name: food.everyday_name })
  return {
    foods: [...foods.values()],
    fromSheets: unlinked.length > 0,
    reading: sheets.some(({ isPending }) => isPending),
    unreadable: sheets.some(({ isError }) => isError),
  }
}

type Stage =
  | { kind: 'choices' | 'failed' | 'which' }
  /** La réponse à « Il me manque … » : ce qu'on peut faire sans cet aliment. */
  | { kind: 'options'; food: IngredientFood; answer: IngredientMissing }

interface TroubleSheetProps {
  open: boolean
  card: TroubledCard
  recipes: CookingSession['recipes']
  titleOf: (recipeId: string) => string
  onClose: () => void
  afterClose: () => void
  onFail: (choice: StepFailed['choice']) => void
  onPause: () => void
  /** La question : ce qu'on peut faire, ou rien quand la bulle a déjà répondu (la feuille se ferme). */
  ask: (food: IngredientFood) => Promise<IngredientMissing | null>
  onMissing: (chosen: MissingChosen) => void
}

/**
 * « Un souci » sur une carte (§ 11.2) : « Il me manque un ingrédient », « C'est raté » ou « Pause ». Il me manque : lequel, puis ce qu'on
 * peut faire, comme « Pas trouvé » (§ 9.4) : le remplaçant sûr, faire sans un ingrédient mineur, ou retirer les recettes d'un ingrédient
 * qui compte. Chaque réponse remplace le bouton touché : son premier bouton prend le focus.
 */
export function TroubleSheet({ open, card, recipes, titleOf, onClose, afterClose, onFail, onPause, ask, onMissing }: TroubleSheetProps) {
  useBackCloses('trouble', open, onClose)
  const { foods, fromSheets, reading, unreadable } = useMissableFoods(card, recipes)
  const [stage, setStage] = useState<Stage>({ kind: 'choices' })
  const [asking, setAsking] = useState<string | null>(null)
  // La question en cours : une réponse arrivée après la fermeture ne s'affiche pas à la suivante.
  const asked = useRef(0)
  const firstRef = useRef<HTMLButtonElement>(null)
  const noteRef = useRef<HTMLParagraphElement>(null)
  const which = stage.kind === 'which'
  const listed = foods.length > 0
  const note = !which ? null : reading ? texts.ingredientsLoading : unreadable ? texts.ingredientsFailed : listed ? null : texts.missing.noneKnown
  // Les fiches lues après « Lequel ? » remplacent la phrase qui avait le focus : il passe à leur premier aliment.
  useEffect(() => {
    if (stage.kind !== 'choices') (firstRef.current ?? noteRef.current)?.focus()
  }, [stage, listed, note])

  const askFor = async (food: IngredientFood) => {
    const question = ++asked.current
    setAsking(food.id)
    const answer = await ask(food)
    if (question !== asked.current) return
    setAsking(null)
    if (answer === null) onClose()
    else setStage({ kind: 'options', food, answer })
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      afterClose={() => {
        asked.current += 1
        setAsking(null)
        setStage({ kind: 'choices' })
        afterClose()
      }}
      title={texts.trouble}
    >
      {stage.kind === 'failed' && (
        <p>
          <StrongPhrase phrase={texts.failedQuestion} />
        </p>
      )}
      {which && <p>{texts.missing.which}</p>}
      {note !== null && (
        <p ref={noteRef} tabIndex={-1} className="mt-2 text-note text-gris">
          {note}
        </p>
      )}
      {stage.kind === 'options' && <MissingOptions food={stage.food} answer={stage.answer} titleOf={titleOf} />}
      <div className="mt-5 flex flex-col gap-3">
        {stage.kind === 'choices' && (
          <>
            {(listed || fromSheets) && (
              <Button variant="blanc" onClick={() => setStage({ kind: 'which' })}>
                {texts.missing.open}
              </Button>
            )}
            <Button variant="blanc" onClick={() => setStage({ kind: 'failed' })}>
              {texts.failed}
            </Button>
            <Button variant="blanc" onClick={onPause}>
              {texts.paused.open}
            </Button>
          </>
        )}
        {stage.kind === 'failed' && (
          <>
            <Button ref={firstRef} variant="blanc" onClick={() => onFail('redo')}>
              {texts.redo}
            </Button>
            <Button variant="blanc" onClick={() => onFail('drop')}>
              {texts.drop}
            </Button>
          </>
        )}
        {which &&
          foods.map((food, index) => (
            <Button
              key={food.id}
              ref={index === 0 ? firstRef : undefined}
              variant="blanc"
              busy={asking === food.id}
              pause={asking !== null && asking !== food.id}
              onClick={() => void askFor(food)}
            >
              {capitalized(food.name)}
            </Button>
          ))}
        {stage.kind === 'options' && <MissingChoices {...stage} firstRef={firstRef} onMissing={onMissing} />}
      </div>
    </Sheet>
  )
}

// Un ingrédient mineur se laisse ; un ingrédient qui compte retire ses recettes, s'il n'y a pas d'autre choix (§ 9.4).
const dropsRecipe = ({ can_continue_without, can_drop_recipe }: IngredientMissing) => can_drop_recipe && !can_continue_without

function MissingOptions({ food, answer, titleOf }: { food: IngredientFood; answer: IngredientMissing; titleOf: (recipeId: string) => string }) {
  const { replacement } = answer
  return (
    <div className="flex flex-col gap-2">
      <p>
        <strong>{shopping.notFound.title(food.name)}</strong>
      </p>
      {replacement === null ? (
        <p>{shopping.notFound.noProposal}</p>
      ) : (
        <p>
          <strong>{replacement.name}</strong>
          {shopping.notFound.proposal(writtenQuantities(replacement.quantities))}
        </p>
      )}
      {replacement !== null && !answer.allergies_known && (
        <p className="text-note">
          <StrongPhrase phrase={shopping.notFound.allergiesUnknown} />
        </p>
      )}
      {dropsRecipe(answer) && (
        <p>
          <strong>{shopping.removeRecipe.title(food.name, answer.recipe_ids.map(titleOf))}</strong>
        </p>
      )}
    </div>
  )
}

interface MissingChoicesProps {
  food: IngredientFood
  answer: IngredientMissing
  firstRef: RefObject<HTMLButtonElement | null>
  onMissing: (chosen: MissingChosen) => void
}

function MissingChoices({ food, answer, firstRef, onMissing }: MissingChoicesProps) {
  const { replacement } = answer
  const choices = [
    ...(replacement === null ? [] : [{ label: shopping.notFound.accept, chosen: { food, choice: 'replace', replacement } as const }]),
    ...(answer.can_continue_without ? [{ label: shopping.notFound.without, chosen: { food, choice: 'without' } as const }] : []),
    ...(dropsRecipe(answer) ? [{ label: texts.missing.dropRecipe, chosen: { food, choice: 'drop_recipe' } as const }] : []),
  ]
  return choices.map(({ label, chosen }, index) => (
    <Button key={chosen.choice} ref={index === 0 ? firstRef : undefined} variant="blanc" onClick={() => onMissing(chosen)}>
      {label}
    </Button>
  ))
}
