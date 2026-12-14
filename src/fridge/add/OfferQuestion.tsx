import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type Ref } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import { addLine, shoppingListOptions } from '../../api/ressources/shopping'
import type { ShoppingOffer } from '../../api/ressources/stock'
import { reessaie } from '../../api/reprises'
import { StrongPhrase } from '../../budget/StrongPhrase'
import type { Phrase } from '../../textes/budget'
import { fridge } from '../../textes/fridge'
import { Button } from '../../ui/Button'
import { unknownOutcome } from './useAddSheet'

const texts = fridge.add
const write = fridge.gestures.write

/**
 * Une région qui annonce ce que Popote dit, montée avant la phrase : un lecteur d'écran l'entend quand elle change. Avec `ref`, elle peut
 * prendre le focus, quand ce qu'elle dit remplace la question qu'on vient de quitter.
 */
export function Said({ phrase, ref }: { phrase: Phrase | string | null; ref?: Ref<HTMLOutputElement> }) {
  return <output ref={ref} tabIndex={ref === undefined ? undefined : -1} className="block">{phrase === null ? null : typeof phrase === 'string' ? phrase : <StrongPhrase phrase={phrase} />}</output>
}

/** « Plus de café. Je le mets sur la liste de courses ? » : l'article et sa clé naissent avec la question, et se rejouent tels quels. */
export function OfferQuestion({ offer, onAnswered, ref }: { offer: ShoppingOffer; onAnswered: (added: boolean) => void; ref?: Ref<HTMLParagraphElement> }) {
  const queryClient = useQueryClient()
  // Un double appui ne doit ni ajouter deux fois, ni sauter la question suivante : le verrou ne se lève que sur un échec.
  const asked = useRef(false)
  const [sent] = useState(() => ({ item: { id: crypto.randomUUID(), name: offer.label }, key: nouvelleCle() }))
  const adding = useMutation({
    retry: reessaie,
    mutationFn: () => addLine(sent.item, sent.key),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: shoppingListOptions.queryKey })
      onAnswered(true)
    },
  })
  const yes = () => {
    if (asked.current) return
    asked.current = true
    adding.mutate(undefined, { onError: () => void (asked.current = false) })
  }
  const failure = adding.error === null ? null : unknownOutcome(adding.error) ? 'uncertain' : 'refused'
  return (
    <div className="flex flex-col gap-2">
      <p ref={ref} tabIndex={-1}>
        <StrongPhrase phrase={texts.shoppingOffer(offer.label)} />
      </p>
      <div className="flex gap-2">
        <Button className="flex-1" busy={adding.isPending} onClick={yes}>
          {failure === 'uncertain' ? write.retry : texts.yes}
        </Button>
        <Button variant="blanc" className="flex-1" disabled={adding.isPending} onClick={() => onAnswered(false)}>
          {texts.no}
        </Button>
      </div>
      <Said phrase={failure === null ? null : write[failure]} />
    </div>
  )
}
