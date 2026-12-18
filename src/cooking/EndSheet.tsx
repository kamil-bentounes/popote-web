import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { rereadCooking } from '../api/ressources/cooking'
import { forceFinish, stopPreviewOptions, stopSession, type Stop } from '../api/ressources/cooking-end'
import { rereadKitchen, type ForcedFinishOffer } from '../api/ressources/cooking-kitchen'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { StrongPhrase } from '../budget/StrongPhrase'
import { kitchen } from '../textes/kitchen'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { gestureOf } from './kitchenPhrases'
import { PantryCard } from './PantryCard'

const texts = kitchen.end

/** « Arrêter la session », ou « Terminer quand même » avec ce que l'API offre (`forced_finish` de l'écran). */
export type Ending = { kind: 'stop' } | { kind: 'finish'; offer: ForcedFinishOffer | null }

interface EndSheetProps {
  id: string
  ending: Ending
  open: boolean
  onClose: () => void
  titleOf: (recipeId: string) => string
}

/**
 * La fin avant la dernière étape (spec du monde Cuisiner, § 11.6) : pour chaque recette pas finie, « il est cuit ? », une à la fois.
 * Une question répondue reste là, sa réponse marquée et changeable jusqu'à l'envoi : la suivante s'ajoute dessous, hors du doigt qui
 * vient de toucher (un double toucher ne répond pas à une question pas lue). « Terminer quand même » nomme d'abord les étapes qui
 * restent. Pour l'arrêt, une recette commencée et pas cuite montre ensuite ce qu'elle a pris au placard (§ 12.4). La cuisine qui a
 * bougé entre-temps fait tout redemander ; l'arrêt fait, l'écran relu mène au rangement des recettes cuites, ou à l'entrée de
 * Cuisiner sans aucune.
 */
export function EndSheet({ id, ending, open, onClose, titleOf }: EndSheetProps) {
  useBackCloses('end', open, onClose)
  // Chaque « ça a bougé » repart des premières questions, avec une lecture neuve.
  const [round, setRound] = useState(0)
  const [outdated, setOutdated] = useState(false)
  const title = ending.kind === 'stop' ? texts.stop : texts.finish
  return (
    <Sheet open={open} onClose={onClose} afterClose={() => setOutdated(false)} title={title}>
      <EndQuestions
        key={round}
        id={id}
        ending={ending}
        title={title}
        titleOf={titleOf}
        outdated={outdated}
        onOutdated={() => {
          setOutdated(true)
          setRound(round + 1)
        }}
      />
    </Sheet>
  )
}

interface EndQuestionsProps extends Pick<EndSheetProps, 'id' | 'ending' | 'titleOf'> {
  title: string
  outdated: boolean
  onOutdated: () => void
}

function EndQuestions({ id, ending, title, titleOf, outdated, onOutdated }: EndQuestionsProps) {
  const queryClient = useQueryClient()
  const stopping = ending.kind === 'stop'
  const [answers, setAnswers] = useState<Readonly<Record<string, boolean>>>({})
  const [corrections, setCorrections] = useState<ReadonlyMap<string, number>>(new Map())
  const [touch, setTouch] = useState(true)
  const questionIds = useId()
  // La clé d'un envoi qui n'est pas parti resservira au même envoi : l'API ne l'écrit qu'une fois.
  const sent = useRef<{ body: string; key: CleIdempotence } | null>(null)
  const questionRef = useRef<HTMLParagraphElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  const preview = useQuery({ ...stopPreviewOptions(id, []), enabled: stopping })
  const asked = stopping ? preview.data?.recipes.map(({ recipe_id }) => recipe_id) : (ending.offer?.recipe_ids ?? [])
  const next = asked?.find((recipeId) => !(recipeId in answers))
  // Une recette pas commencée laisse ses ingrédients au placard : seules les commencées et pas cuites en retirent.
  const notCooked = (preview.data?.recipes ?? [])
    .filter(({ recipe_id, started }) => started && answers[recipe_id] === false)
    .map(({ recipe_id }) => recipe_id)
  const answered = asked !== undefined && next === undefined
  const shown = asked === undefined ? [] : next === undefined ? asked : asked.slice(0, asked.indexOf(next) + 1)
  const pantry = useQuery({ ...stopPreviewOptions(id, notCooked), enabled: answered && notCooked.length > 0 })
  const ready = answered && (notCooked.length === 0 || pantry.data !== undefined)

  useEffect(() => {
    if (next !== undefined) questionRef.current?.focus()
  }, [next])
  useEffect(() => {
    if (ready) confirmRef.current?.focus()
  }, [ready])

  const end = useMutation({
    scope: { id: `cuisine-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ key, ...stop }: Stop & { key: CleIdempotence }) =>
      stopping ? stopSession(id, stop, key) : forceFinish(id, stop.cooked, key),
    onSuccess: async (answer) => {
      await rereadKitchen(queryClient, id)
      if (answer === 'outdated') onOutdated()
      else await rereadCooking(queryClient, id)
    },
  })

  const submit = () => {
    const stop: Stop = {
      cooked: Object.fromEntries((asked ?? []).map((recipeId) => [recipeId, answers[recipeId] === true])),
      corrections: touch && notCooked.length > 0 ? [...corrections].map(([food_id, remaining]) => ({ food_id, remaining })) : [],
      touchPantry: touch,
    }
    const body = JSON.stringify(stop)
    if (sent.current?.body !== body) sent.current = { body, key: nouvelleCle() }
    end.mutate({ ...stop, key: sent.current.key })
  }

  const offer = ending.kind === 'finish' ? ending.offer : null
  return (
    <div className="mt-5 flex flex-col gap-4">
      {offer !== null && (
        <div>
          <p>{texts.stepsLeft}</p>
          <ul className="list-disc pl-5">
            {offer.steps.map((step) => (
              <li key={step.step_id}>{gestureOf(step)}</li>
            ))}
          </ul>
        </div>
      )}
      {outdated && (
        <p>
          <StrongPhrase phrase={texts.outdated} />
        </p>
      )}
      {(preview.isPending && stopping) || pantry.isFetching ? <p>{texts.reading}</p> : null}
      {preview.isError || pantry.isError ? <p>{texts.readFailed}</p> : null}
      {shown.map((recipeId) => (
        <fieldset key={recipeId} aria-labelledby={`${questionIds}-${recipeId}`} className="flex min-w-0 flex-col gap-4">
          <p id={`${questionIds}-${recipeId}`} ref={recipeId === next ? questionRef : undefined} tabIndex={-1}>
            <StrongPhrase phrase={texts.cooked(titleOf(recipeId))} />
          </p>
          <div className="flex gap-2.5">
            {[true, false].map((cooked) => (
              <Button
                key={String(cooked)}
                variant={answers[recipeId] === cooked ? 'jaune' : 'blanc'}
                aria-pressed={answers[recipeId] === cooked}
                onClick={() => setAnswers((previous) => ({ ...previous, [recipeId]: cooked }))}
              >
                {cooked ? texts.yes : texts.no}
              </Button>
            ))}
          </div>
        </fieldset>
      ))}
      {ready && (
        <>
          {pantry.data !== undefined && (
            <PantryCard
              card={pantry.data.pantry}
              corrections={corrections}
              onCorrect={(foodId, remaining) => setCorrections(new Map(corrections).set(foodId, remaining))}
              touch={touch}
              onTouch={setTouch}
            />
          )}
          {end.isError && (
            <p role="alert">
              <StrongPhrase phrase={texts.failed} />
            </p>
          )}
          <Button ref={confirmRef} variant="jaune" busy={end.isPending} onClick={submit}>
            {title}
          </Button>
        </>
      )}
    </div>
  )
}
