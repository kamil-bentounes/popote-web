import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { changeDressing, dressingOptions, OUTDATED, type DressingChange } from '../api/ressources/cooking-dressing'
import { foyerOptions } from '../api/ressources/foyer'
import { StrongPhrase } from '../budget/StrongPhrase'
import { kitchen } from '../textes/kitchen'
import { plan as planTexts } from '../textes/plan'
import { recipes as recipeTexts } from '../textes/recipes'
import { Bubble } from '../ui/Bubble'
import { Pot } from '../ui/Pot'
import { DressingCard, type DressingEvent } from './DressingCard'
import { memberName } from './phrases'
import type { Stored } from './StoredEnd'
import { StoringCard, type StoringEvent } from './StoringCard'

const texts = kitchen.dressing
const SAID = {
  weighed: texts.weighedSaid,
  outdated: texts.outdated,
  failed: texts.failed,
  pantryChanged: kitchen.storing.pantryChanged,
  tooFar: kitchen.storing.tooFar,
  freezeTooLate: kitchen.storing.freezeTooLate,
}
const said = (event: DressingEvent | StoringEvent) => (typeof event === 'string' ? SAID[event] : kitchen.storing.changed(event.changedBy))

/**
 * Dresser, puis ranger (spec du monde Cuisiner, § 12.1 à § 12.4) : une carte par recette cuite, ses barquettes et ce que chacun y met,
 * puis où les ranger. Les deux téléphones dressent ensemble : le dressage se relit, et un changement fait sur une version dépassée
 * n'écrit rien. La bulle dit le total, ou ce qui vient de se passer ; l'écran n'est jamais lu à voix haute.
 */
export function DressingStep({ id, onStored }: { id: string; onStored: (stored: Stored) => void }) {
  const queryClient = useQueryClient()
  const read = useQuery(dressingOptions(id))
  const members = useQuery(foyerOptions).data?.members ?? []
  const [event, setEvent] = useState<DressingEvent | StoringEvent | null>(null)
  const bubble = useRef<HTMLParagraphElement>(null)
  // « On range » qui menait ici a disparu avec « C'est cuit ! » : le focus vient sur ce que dit Popote.
  useEffect(() => bubble.current?.focus(), [])

  const change = useMutation({
    scope: { id: `dressage-${id}` },
    mutationFn: ({ version, recipes, key }: { version: number; recipes: readonly DressingChange[]; key: CleIdempotence }) =>
      changeDressing(id, version, recipes, key),
    onSuccess: async (answer) => {
      const { queryKey } = dressingOptions(id)
      if (answer === OUTDATED) {
        await queryClient.invalidateQueries({ queryKey })
        setEvent('outdated')
        return
      }
      // Une relecture partie avant l'écriture rendrait l'ancien dressage par-dessus le nouveau.
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData(queryKey, { dressing: answer, etag: null })
      setEvent(null)
    },
    onError: () => setEvent('failed'),
  })

  const dressing = read.data?.dressing
  const total = dressing?.recipes.reduce((sum, recipe) => sum + recipe.containers, 0) ?? 0
  const titleOf = (recipeId: string) => dressing?.recipes.find((recipe) => recipe.recipe_id === recipeId)?.title ?? recipeTexts.untitled
  const nameOf = (personId: string) => {
    const member = members.find((candidate) => candidate.id === personId)
    return member === undefined ? planTexts.timeline.someone : memberName(member)
  }
  const waiting = read.isError ? texts.readFailed : texts.reading
  return (
    <>
      <div className="flex min-h-30 items-center gap-2">
        <Pot etat={event === null || event === 'weighed' ? 'repos' : 'inquiet'} className="size-24 shrink-0" />
        <Bubble ref={bubble} tabIndex={-1} data-focus-arrivee announce className="min-w-0 flex-auto text-texte">
          {dressing === undefined ? waiting : <StrongPhrase phrase={event === null ? texts.said(total) : said(event)} />}
        </Bubble>
      </div>
      {dressing !== undefined && (
        <div className="flex flex-col gap-3">
          {dressing.recipes.map((recipe) => (
            <DressingCard
              key={recipe.recipe_id}
              id={id}
              recipe={recipe}
              version={dressing.version}
              members={members}
              changing={change.isPending}
              onChange={(recipeChange, version) => change.mutate({ version, recipes: [recipeChange], key: nouvelleCle() })}
              onEvent={setEvent}
            />
          ))}
          <StoringCard id={id} dressing={dressing} titleOf={titleOf} nameOf={nameOf} onEvent={setEvent} onStored={onStored} />
        </div>
      )}
    </>
  )
}
