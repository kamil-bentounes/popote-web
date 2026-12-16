import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import * as m from 'motion/react-m'
import { useEffect, useRef, useState } from 'react'
import { rereadCooking } from '../api/ressources/cooking'
import { weekOptions } from '../api/ressources/week'
import { StrongPhrase } from '../budget/StrongPhrase'
import { kitchen } from '../textes/kitchen'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Confetti } from '../ui/Confetti'
import { variantesBarquette } from '../ui/mouvement'
import { Stamp } from '../ui/Stamp'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { SessionEndCard, type EndedRecipe } from './SessionEndCard'
import { TOKEN } from './StorePlaces'

const texts = kitchen.storing

/** Une barquette rangée, comme son jeton la montrait : la couleur de sa recette, l'initiale de sa personne. */
export interface StoredToken {
  color: string
  initial: string
}

/**
 * Rangé par un autre « Tout ranger » : qui (nul : soi, d'un autre appareil), le jour de cuisson qu'il a dit, écrit pour une phrase
 * (« hier »), et si ce que cet écran avait choisi est perdu.
 */
export interface StoredElsewhere {
  by: string | null
  cookedDay: string
  lost: boolean
}

/**
 * Ce que « Tout ranger » a rangé : le nombre de barquettes que dit l'API, les jetons qui s'envolent, les recettes de la session, et,
 * rangé par un autre, ce qu'il en dit.
 */
export interface Stored {
  portions: number
  tokens: readonly StoredToken[]
  recipes: readonly EndedRecipe[]
  elsewhere: StoredElsewhere | null
}

/**
 * La fin du rangement (spec du monde Cuisiner, § 12.3) : les jetons s'envolent, le tampon « Rangé » se pose sous les confettis, et
 * Popote propose de placer les parts dans la semaine ; dessous, la carte « La session ». Le focus vient sur sa phrase (§ 19), et y
 * revient quand la carte se ferme. En mouvement réduit, rien ne s'envole.
 * La session se relit à l'arrivée ici, les cartes du rangement parties : ses étapes passent faites et le monde la sait rangée, sans
 * relire ni la proposition ni le dressage. La semaine aussi, que les parts rangées changent : « Oui, place-les » y va sans reposer la
 * question.
 */
export function StoredEnd({ id, stored }: { id: string; stored: Stored }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const reduced = useMouvementReduit()
  const { elsewhere } = stored
  const message = useRef<HTMLParagraphElement>(null)
  const [burst, setBurst] = useState({ count: 0, origin: { x: 0, y: 0 } })
  const [cardOpen, setCardOpen] = useState(true)
  useEffect(() => message.current?.focus(), [cardOpen])
  useEffect(() => void rereadCooking(queryClient, id), [queryClient, id])
  useEffect(() => void queryClient.invalidateQueries({ queryKey: weekOptions.queryKey }), [queryClient])
  const celebrate = () => {
    const box = message.current?.getBoundingClientRect()
    setBurst({ count: 1, origin: box === undefined ? { x: 0, y: 0 } : { x: box.left + box.width / 2, y: box.top } })
  }

  return (
    <section className="relative flex min-h-[70dvh] flex-col items-center justify-center gap-5 text-center">
      {!reduced && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap justify-center gap-1.5">
          {stored.tokens.map((token, rank) => (
            <m.span key={rank} data-envol {...variantesBarquette(rank)} className={classes(TOKEN, token.color)}>
              {token.initial}
            </m.span>
          ))}
        </div>
      )}
      <Stamp onArrive={celebrate}>{texts.stamp}</Stamp>
      <p ref={message} tabIndex={-1} data-focus-arrivee className="text-titre-s">
        <StrongPhrase
          phrase={
            elsewhere === null ? texts.stored(stored.portions) : texts.storedElsewhere(elsewhere.by, stored.portions, elsewhere.cookedDay)
          }
        />
      </p>
      {elsewhere?.lost === true && <p>{texts.lost}</p>}
      <div className="flex flex-wrap justify-center gap-2.5">
        <Button variant="jaune" onClick={() => void navigate({ to: '/semaine', state: { placePortions: true } })}>
          {texts.place}
        </Button>
        <Button variant="blanc" onClick={() => void navigate({ to: '/cuisiner' })}>
          {texts.later}
        </Button>
      </div>
      {cardOpen && <SessionEndCard id={id} recipes={stored.recipes} onClose={() => setCardOpen(false)} />}
      <Confetti className="fixed z-30" declencheur={burst.count} origine={burst.origin} />
    </section>
  )
}
