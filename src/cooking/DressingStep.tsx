import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { changeDressing, dressingOptions, OUTDATED, type DressingChange } from '../api/ressources/cooking-dressing'
import { foyerOptions } from '../api/ressources/foyer'
import { StrongPhrase } from '../budget/StrongPhrase'
import { kitchen } from '../textes/kitchen'
import { Bubble } from '../ui/Bubble'
import { Pot } from '../ui/Pot'
import { DressingCard, type DressingEvent } from './DressingCard'

const texts = kitchen.dressing
const SAID = { weighed: texts.weighedSaid, outdated: texts.outdated, failed: texts.failed }

/**
 * Dresser (spec du monde Cuisiner, § 12.1) : une carte par recette cuite, ses barquettes et ce que chacun y met. Les deux téléphones
 * dressent ensemble : le dressage se relit, et un changement fait sur une version dépassée n'écrit rien. La bulle dit le total, ou ce
 * qui vient de se passer ; l'écran n'est jamais lu à voix haute.
 */
export function DressingStep({ id }: { id: string }) {
  const queryClient = useQueryClient()
  const read = useQuery(dressingOptions(id))
  const members = useQuery(foyerOptions).data?.members ?? []
  const [event, setEvent] = useState<DressingEvent | null>(null)
  const bubble = useRef<HTMLParagraphElement>(null)
  // « On range » qui menait ici a disparu avec « C'est cuit ! » : le focus vient sur ce que dit Popote.
  useEffect(() => bubble.current?.focus(), [])

  const change = useMutation({
    scope: { id: `dressage-${id}` },
    mutationFn: ({ version, recipes }: { version: number; recipes: readonly DressingChange[] }) => changeDressing(id, version, recipes),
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
  const waiting = read.isError ? texts.readFailed : texts.reading
  return (
    <>
      <div className="flex min-h-30 items-center gap-2">
        <Pot etat={event === 'outdated' || event === 'failed' ? 'inquiet' : 'repos'} className="size-24 shrink-0" />
        <Bubble ref={bubble} tabIndex={-1} data-focus-arrivee announce className="min-w-0 flex-auto text-texte">
          {dressing === undefined ? waiting : <StrongPhrase phrase={event === null ? texts.said(total) : SAID[event]} />}
        </Bubble>
      </div>
      {dressing !== undefined && (
        <div className="flex flex-col gap-3">
          {dressing.recipes.map((recipe) => (
            <DressingCard
              key={recipe.recipe_id}
              id={id}
              recipe={recipe}
              members={members}
              changing={change.isPending}
              onChange={(recipeChange) => change.mutate({ version: dressing.version, recipes: [recipeChange] })}
              onEvent={setEvent}
            />
          ))}
        </div>
      )}
    </>
  )
}
