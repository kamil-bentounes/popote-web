import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { FridgeBubble } from '../api/ressources/fridge'
import { todayOptions } from '../api/ressources/today'
import { weekOptions } from '../api/ressources/week'
import { fridge as texts } from '../textes/fridge'
import { today as todayTexts } from '../textes/today'
import { week as weekTexts } from '../textes/week'
import { Button } from '../ui/Button'
import { momentIn } from '../week/meal/phrases'
import { ineligibleText } from './phrases'
import type { BubbleGesture } from './useBubbleGesture'

type Bubble<Kind extends FridgeBubble['kind']> = Extract<FridgeBubble, { kind: Kind }>

const FATES = ['fridge', 'freezer', 'trash'] as const

/**
 * Les boutons sous la bulle (§ 8) : ceux de la chose à faire, ou la suite d'une écriture (« Annuler », « Réessayer », « Oui » et
 * « Non » à un repas proposé). `today` : le jour de l'API à Paris, d'où se disent les repas.
 */
export function BubbleActions({ bubble, today, gesture }: { bubble: FridgeBubble; today: string; gesture: BubbleGesture }) {
  if (gesture.pending) return null
  if (gesture.uncertain) {
    return (
      <Actions>
        <Button size="petit" variant="blanc" busy={gesture.busy} onClick={gesture.retry}>
          {texts.gestures.write.retry}
        </Button>
      </Actions>
    )
  }
  if (gesture.offer !== null) {
    const { offer, dish } = gesture.offer
    const plan = { kind: 'portion' as const, dish_id: dish.id, portion_id: offer.portion_id }
    const accept = () =>
      gesture.send({
        kind: 'plan',
        change: { id: crypto.randomUUID(), day: offer.day, meal: offer.meal, persons: [{ person_id: offer.person_id, slot_version: offer.slot_version, plan }] },
        said: weekTexts.meal.moved(dish.shortName, momentIn(today, offer.day, offer.meal), null),
      })
    return (
      <Actions key={`offer:${offer.portion_id}`}>
        <Button size="petit" busy={gesture.busy} onClick={accept}>
          {weekTexts.catchUp.yes}
        </Button>
        <Button size="petit" variant="blanc" pause={gesture.busy} onClick={gesture.decline}>
          {weekTexts.catchUp.no}
        </Button>
      </Actions>
    )
  }
  if (gesture.said !== null) {
    const { undo } = gesture
    return (
      undo !== null && (
        <Actions>
          <Button size="petit" variant="blanc" aria-label={undo.label} onClick={gesture.cancel}>
            {todayTexts.chore.undo}
          </Button>
        </Actions>
      )
    )
  }
  return <ChoreActions bubble={bubble} today={today} gesture={gesture} />
}

/** La rangée des boutons. Une par chose (`key`) : le second appui d'un double appui tombe sur l'ancienne rangée, pas sur la suivante. */
function Actions({ children }: { children: ReactNode }) {
  return <div className="mt-2 flex flex-wrap gap-2">{children}</div>
}

function ChoreActions({ bubble, today, gesture }: { bubble: FridgeBubble; today: string; gesture: BubbleGesture }) {
  const key = 'portion_ids' in bubble ? `${bubble.kind}:${bubble.portion_ids.join(',')}` : bubble.kind
  const { busy, send } = gesture
  switch (bubble.kind) {
    case 'discard':
      return (
        <Actions key={key}>
          <Button size="petit" variant="blanc" pause={busy} onClick={() => send({ kind: 'discard', portionIds: bubble.portion_ids, notEaten: false })}>
            {todayTexts.chore.discardButton}
          </Button>
        </Actions>
      )
    case 'take_out': {
      const when = momentIn(today, bubble.for.day, bubble.for.meal)
      return (
        <Actions key={key}>
          <Button size="petit" variant="jaune" pause={busy} onClick={() => send({ kind: 'take_out', portionIds: bubble.portion_ids, when })}>
            {todayTexts.chore.takeOutButton(bubble.portion_ids.length)}
          </Button>
        </Actions>
      )
    }
    case 'ask_eaten': {
      const { person_id, meal, slot_version } = bubble
      const eaten = () =>
        send({ kind: 'eaten', answer: { id: crypto.randomUUID(), person_id, day: meal.day, meal: meal.meal, answer: 'eaten_planned', slot_version } })
      return (
        <Actions key={key}>
          <Button size="petit" pause={busy} onClick={eaten}>
            {weekTexts.catchUp.yes}
          </Button>
          <Button size="petit" variant="blanc" pause={busy} onClick={() => send({ kind: 'discard', portionIds: bubble.portion_ids, notEaten: true })}>
            {weekTexts.catchUp.no}
          </Button>
        </Actions>
      )
    }
    case 'ask_fate':
      return <FateActions key={key} bubble={bubble} gesture={gesture} />
    case 'eat_today':
      return <EatToday key={key} bubble={bubble} today={today} gesture={gesture} />
    case 'all_fresh':
    case 'nothing_to_take_out':
      return null
  }
}

/** « Et ta part de lasagnes ? » : « Au congélateur » reste affiché, éteint avec sa raison, quand la part ne se recongèle pas (§ 4.4). */
function FateActions({ bubble, gesture }: { bubble: Bubble<'ask_fate'>; gesture: BubbleGesture }) {
  const portionId = bubble.portion_ids[0]
  if (portionId === undefined) return null
  const refusal = bubble.freeze === 'no' ? ineligibleText(bubble.freeze_refusal) : null
  const reasonId = `fate-refusal-${portionId}`
  const dish = { id: bubble.dish_id, shortName: bubble.dish_short_name }
  return (
    <>
      <Actions>
        {FATES.map((fate) => {
          const refused = fate === 'freezer' && refusal !== null
          return (
            <Button
              key={fate}
              size="petit"
              variant="blanc"
              disabled={refused}
              aria-describedby={refused ? reasonId : undefined}
              pause={gesture.busy}
              onClick={() => gesture.send({ kind: 'fate', portionId, answer: { id: crypto.randomUUID(), fate, version: bubble.portion_version }, dish })}
            >
              {weekTexts.catchUp.fates[fate]}
            </Button>
          )
        })}
      </Actions>
      {refusal !== null && (
        <p id={reasonId} className="mt-1 text-note">
          {refusal}
        </p>
      )}
    </>
  )
}

/**
 * « Je la mange ce soir » : la part va sur le repas que montre l'accueil (« ce midi » jusqu'à 15 h), à la version lue de ma case, et
 * remplace ce qui y était prévu. Le bouton attend l'accueil et la semaine.
 */
function EatToday({ bubble, today, gesture }: { bubble: Bubble<'eat_today'>; today: string; gesture: BubbleGesture }) {
  const { data: shown } = useQuery(todayOptions)
  const { data: planned } = useQuery(weekOptions)
  const portionId = bubble.portion_ids[0]
  if (shown === undefined || planned === undefined || portionId === undefined) return null
  const { day, meal } = shown
  const slot = planned.days
    .find((candidate) => candidate.day === day)
    ?.meals.find((candidate) => candidate.meal === meal)
    ?.slots.find((candidate) => candidate.person_id === planned.me)
  const plan = { kind: 'portion' as const, dish_id: bubble.dish_id, portion_id: portionId }
  const eat = () =>
    gesture.send({
      kind: 'plan',
      change: { id: crypto.randomUUID(), day, meal, persons: [{ person_id: planned.me, slot_version: slot?.version ?? 0, plan }] },
      said: weekTexts.meal.moved(bubble.dish_short_name, momentIn(today, day, meal), null),
    })
  return (
    <Actions>
      <Button size="petit" variant="jaune" pause={gesture.busy} onClick={eat}>
        {texts.bubble.eatNow(meal)}
      </Button>
    </Actions>
  )
}
