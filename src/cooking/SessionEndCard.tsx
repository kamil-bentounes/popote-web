import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { costOptions } from '../api/ressources/cooking-cost'
import { kitchenOptions } from '../api/ressources/cooking-kitchen'
import { giveThumb, type Thumb } from '../api/ressources/cooking-storing'
import { optionsEcriture } from '../api/reprises'
import { formatAmount } from '../budget/amount'
import { formatDuration } from '../recipes/format'
import { kitchen } from '../textes/kitchen'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { Pouce } from '../ui/icones'

const texts = kitchen.sessionEnd

/** Une recette de la session, telle que le dressage la nommait. */
export interface EndedRecipe {
  recipeId: string
  title: string
}

/**
 * La carte « La session », à la fin du rangement (spec du monde Cuisiner, § 12.5) : le temps passé en cuisine, lu dans le bilan de la
 * cuisine, les courses par part quand la banque les connaît (§ 13), et pour chaque recette « On refait ? ». Rien n'est obligatoire :
 * la carte se ferme.
 */
export function SessionEndCard({ id, recipes, onClose }: { id: string; recipes: readonly EndedRecipe[]; onClose: () => void }) {
  const heading = useId()
  // Une lecture, pas un suivi : la cuisine est finie, son bilan ne bouge plus.
  const finished = useQuery({
    ...kitchenOptions(id, null),
    refetchInterval: false,
    refetchOnWindowFocus: false,
    select: (read) => read.kitchen.finished,
  }).data
  const cost = useQuery(costOptions(id)).data

  return (
    <Block as="section" aria-labelledby={heading} className="flex w-full flex-col gap-3 px-5 py-4 text-left text-texte">
      <h2 id={heading} className="titre text-titre-s">
        {texts.title}
      </h2>
      {finished != null && <p>{texts.duration(formatDuration(finished.real_min))}</p>}
      {cost !== undefined && cost.cents_per_part !== null && <p>{texts.perPart(formatAmount(cost.cents_per_part), cost.approximate)}</p>}
      <ul className="flex flex-col gap-3">
        {recipes.map((recipe) => (
          <Thumbs key={recipe.recipeId} id={id} recipe={recipe} />
        ))}
      </ul>
      <Button variant="blanc" size="petit" className="self-start" onClick={onClose}>
        {texts.close}
      </Button>
    </Block>
  )
}

/** Ce que la personne a répondu : la préférence que l'API rend, ou « Pas tout de suite », qui n'écrit rien. */
type Answer = 'like' | 'never' | 'not_now' | null

/**
 * Les deux pouces d'une recette. Levé : « On aime ». Baissé : la question « Plus jamais, ou juste pas tout de suite ? », dont la réponse
 * rend le focus au pouce baissé. Un pouce ne se montre posé qu'une fois l'API d'accord.
 */
function Thumbs({ id, recipe }: { id: string; recipe: EndedRecipe }) {
  const [answer, setAnswer] = useState<Answer>(null)
  const [asking, setAsking] = useState(false)
  // Un objet neuf par réponse : répondre deux fois rend le focus deux fois.
  const [answered, setAnswered] = useState<object | null>(null)
  const down = useRef<HTMLButtonElement>(null)
  const firstChoice = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (answered !== null) down.current?.focus()
  }, [answered])
  useEffect(() => {
    if (asking) firstChoice.current?.focus()
  }, [asking])

  const thumb = useMutation({
    ...optionsEcriture(({ cle, thumb: given }: { cle: CleIdempotence; thumb: Thumb }) => giveThumb(id, given, cle)),
    onSuccess: ({ preference }) => setAnswer(preference),
  })
  const give = (given: Omit<Thumb, 'recipe_id'>) => thumb.mutate({ cle: nouvelleCle(), thumb: { recipe_id: recipe.recipeId, ...given } })
  const answerDown = (reason: 'never' | 'not_now') => {
    setAsking(false)
    setAnswered({})
    // « Juste pas tout de suite » ne change rien au goût du foyer : il n'y a rien à écrire.
    if (reason === 'not_now') setAnswer('not_now')
    else give({ kind: 'down', reason })
  }

  return (
    <li className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 flex-col">
          <span className="font-extrabold">{recipe.title}</span>
          <span>{texts.again}</span>
        </p>
        <div className="flex gap-2">
          <Button
            size="petit"
            variant={answer === 'like' ? 'jaune' : 'blanc'}
            aria-label={texts.up(recipe.title)}
            aria-pressed={answer === 'like'}
            busy={thumb.isPending}
            onClick={() => give({ kind: 'up', reason: null })}
          >
            <Pouce className="size-5" />
          </Button>
          <Button
            ref={down}
            size="petit"
            variant={answer === 'never' || answer === 'not_now' ? 'jaune' : 'blanc'}
            aria-label={texts.down(recipe.title)}
            aria-pressed={answer === 'never' || answer === 'not_now'}
            busy={thumb.isPending}
            onClick={() => setAsking(true)}
          >
            <Pouce className="size-5 rotate-180" />
          </Button>
        </div>
      </div>
      {asking && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2">{texts.ask}</legend>
          <div className="flex flex-wrap gap-2">
            <Button ref={firstChoice} size="petit" variant="blanc" onClick={() => answerDown('never')}>
              {texts.never}
            </Button>
            <Button size="petit" variant="blanc" onClick={() => answerDown('not_now')}>
              {texts.notNow}
            </Button>
          </div>
        </fieldset>
      )}
      <output className="block empty:hidden">{thumb.isError ? texts.failed : null}</output>
    </li>
  )
}
