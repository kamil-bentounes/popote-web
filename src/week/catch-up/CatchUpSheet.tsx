import type { CatchUpCard, IneligibleReason, PartFate } from '../../api/ressources/catch-up'
import type { Week } from '../../api/ressources/week'
import { StrongPhrase } from '../../budget/StrongPhrase'
import type { Phrase } from '../../textes/budget'
import { week as texts } from '../../textes/week'
import { useNothingToSay } from '../../today/useNothingToSay'
import { Button } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { useBackCloses } from '../../ui/useBackCloses'
import { formatWeekdayIn } from '../days'
import { momentIn } from '../meal/phrases'
import { SaySheet } from '../meal/SaySheet'
import { WriteLine } from '../meal/WriteLine'
import { singleTap } from '../singleTap'
import { StepHeading } from '../StepHeading'
import { catchUpName, fateRefusal, useCatchUp, type CatchUpMeal, type CatchUpState, type CatchUpStep } from './useCatchUp'

const FATES: readonly PartFate[] = ['fridge', 'freezer', 'trash']

const INELIGIBLE: Partial<Record<IneligibleReason, string>> = texts.catchUp.ineligible
const reasonText = (reason: IneligibleReason) => INELIGIBLE[reason] ?? texts.catchUp.ineligible.other

/**
 * La feuille du rattrapage (§ 5.3) : les repas pas notés d'un membre du foyer, une carte à la fois. Fermée, elle ne garde rien : elle
 * relit les cartes à chaque ouverture. Avec `only`, celle d'un seul repas (« Noter ce repas » du détail d'un jour).
 */
export function CatchUpSheet({
  week,
  personId,
  only,
  open,
  onClose,
  afterClose,
}: {
  week: Week
  personId: string
  only?: CatchUpMeal
  open: boolean
  onClose: () => void
  afterClose?: () => void
}) {
  const name = catchUpName(week, personId)
  useBackCloses('catchUp', open, onClose)
  return (
    <Sheet open={open} onClose={onClose} afterClose={afterClose} title={name === null ? texts.catchUp.title : texts.catchUp.titleFor(name)}>
      <CatchUpCards week={week} personId={personId} only={only} onClose={onClose} />
    </Sheet>
  )
}

function CatchUpCards({ week, personId, only, onClose }: { week: Week; personId: string; only: CatchUpMeal | undefined; onClose: () => void }) {
  const catchUp = useCatchUp({ week, personId, only })
  const { cards, card, step, said, skippedDay } = catchUp

  if (cards.isPending) return <p className="mt-3 text-note">{texts.catchUp.loading}</p>
  if (cards.isError) {
    return (
      <div className="mt-3 flex flex-col gap-3">
        <p>{texts.catchUp.unread}</p>
        <Button variant="blanc" onClick={() => void cards.refetch()}>
          {texts.write.retry}
        </Button>
      </div>
    )
  }
  return (
    <div className="mt-3 flex flex-col gap-3">
      {said !== null && (
        <p>
          <StrongPhrase phrase={said} />
        </p>
      )}
      {skippedDay !== null && (
        <div className="flex flex-wrap items-center gap-x-2">
          <p>{texts.catchUp.daySkipped(formatWeekdayIn(week.today, skippedDay))}</p>
          <button type="button" className="lien" disabled={catchUp.busy} onClick={catchUp.unskipDay}>
            {texts.catchUp.unskipDay}
          </button>
        </div>
      )}
      {step.kind === 'offer' ? (
        <Offer week={week} catchUp={catchUp} step={step} />
      ) : card === null ? (
        <>
          <StepHeading id="done">{only === undefined ? texts.catchUp.done : texts.catchUp.mealDone(momentIn(week.today, only.day, only.meal))}</StepHeading>
          <Button variant="blanc" onClick={singleTap(onClose)}>
            {texts.catchUp.close}
          </Button>
        </>
      ) : step.kind === 'nothing' ? (
        <Nothing week={week} catchUp={catchUp} card={card} step={step} />
      ) : (
        <Question week={week} catchUp={catchUp} card={card} />
      )}
      <WriteLine change={catchUp} />
      {card !== null && <SayIt week={week} personId={personId} card={card} open={step.kind === 'saying'} onClose={() => void catchUp.saidIt()} />}
    </div>
  )
}

/**
 * « Autre chose », « Je le dis » : la saisie d'« Aujourd'hui » (§ 5.5), visée sur le repas de la carte, la part qui y était prévue et
 * le membre du foyer dont ce sont les repas.
 */
function SayIt({ week, personId, card, open, onClose }: { week: Week; personId: string; card: CatchUpCard; open: boolean; onClose: () => void }) {
  return (
    <SaySheet
      me={week.me}
      target={{ day: card.day, block: card.meal, portionId: card.portion?.portion_id ?? null, personId }}
      when={momentIn(week.today, card.day, card.meal)}
      name={catchUpName(week, personId)}
      open={open}
      onClose={onClose}
      onNoted={onClose}
    />
  )
}

const cardId = (card: CatchUpCard) => `${card.day}-${card.meal}`

function questionOf(card: CatchUpCard, when: string, name: string | null): Phrase {
  switch (card.kind) {
    case 'planned_portion':
      return card.dish === null ? texts.catchUp.empty(when, name) : texts.catchUp.planned(when, name, card.dish.short_name)
    case 'planned_other':
      return texts.catchUp.plannedOther(when, name, card.other_label ?? '')
    case 'away':
      return texts.catchUp.away(when, name)
    case 'empty':
      return texts.catchUp.empty(when, name)
  }
}

/**
 * La carte et ses réponses : « Oui, mangé » pour une part prévue, ce qu'on a mangé à la place, « Rien », « Je ne sais plus ». Ce qu'on a
 * mangé à la place ne s'offre pas quand sa saisie n'aurait rien à proposer sans Popote : la carte dit qu'elle se repose.
 */
function Question({ week, catchUp, card }: { week: Week; catchUp: CatchUpState; card: CatchUpCard }) {
  const { busy } = catchUp
  const planned = card.kind === 'planned_portion' && card.dish !== null
  const nothingToSay = useNothingToSay(card.day)
  return (
    <>
      <StepHeading id={cardId(card)}>
        <StrongPhrase phrase={questionOf(card, momentIn(week.today, card.day, card.meal), catchUp.name)} />
      </StepHeading>
      <div className="grid grid-cols-2 gap-2.5">
        {planned && (
          <Button busy={busy} onClick={singleTap(catchUp.eaten)}>
            {texts.catchUp.eaten}
          </Button>
        )}
        {!nothingToSay && (
          <Button variant="blanc" busy={busy} onClick={singleTap(catchUp.otherThing)}>
            {planned ? texts.catchUp.otherThing : texts.catchUp.sayIt}
          </Button>
        )}
        <Button variant="blanc" busy={busy} onClick={singleTap(catchUp.nothing)}>
          {texts.catchUp.nothing}
        </Button>
        <Button variant="blanc" busy={busy} onClick={singleTap(catchUp.forgot)}>
          {texts.catchUp.forgot}
        </Button>
      </div>
      {nothingToSay && (
        <p>
          <StrongPhrase phrase={texts.say.resting} />
        </p>
      )}
      {catchUp.me && (
        <button type="button" className="lien self-start" disabled={busy} onClick={singleTap(catchUp.skipDay)}>
          {texts.catchUp.skipDay}
        </button>
      )}
    </>
  )
}

/** Le récapitulatif de « Rien » : ce que devient la part prévue encore là ; sans réponse, elle reste où elle est. */
function Nothing({ week, catchUp, card, step }: { week: Week; catchUp: CatchUpState; card: CatchUpCard; step: Extract<CatchUpStep, { kind: 'nothing' }> }) {
  const dish = card.dish?.short_name ?? ''
  const refusals = FATES.map((fate) => ({ fate, reason: fateRefusal(card, step, fate) }))
  const reasons = [...new Set(refusals.flatMap(({ reason }) => (reason === null ? [] : [reason])))]
  return (
    <>
      <StepHeading id={`${cardId(card)}-nothing`}>{texts.catchUp.nothingEaten(momentIn(week.today, card.day, card.meal))}</StepHeading>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2">{texts.catchUp.partFate(dish, catchUp.name)}</legend>
        <div className="flex flex-wrap gap-2">
          {refusals.map(({ fate, reason }) => (
            <Button
              key={fate}
              size="petit"
              variant={step.fate === fate ? 'jaune' : 'blanc'}
              aria-pressed={step.fate === fate}
              disabled={reason !== null}
              onClick={() => catchUp.chooseFate(fate)}
            >
              {texts.catchUp.fates[fate]}
            </Button>
          ))}
        </div>
        {reasons.map((reason) => (
          <p key={reason} className="text-note">
            {reasonText(reason)}
          </p>
        ))}
      </fieldset>
      <div className="grid grid-cols-2 gap-2.5">
        <Button busy={catchUp.busy} onClick={singleTap(catchUp.noteNothing)}>
          {texts.catchUp.note}
        </Button>
        <Button variant="blanc" disabled={catchUp.busy} onClick={singleTap(catchUp.back)}>
          {texts.catchUp.back}
        </Button>
      </div>
    </>
  )
}

/** La part reposée au frigo : Popote propose le premier repas vide où la remettre. */
function Offer({ week, catchUp, step }: { week: Week; catchUp: CatchUpState; step: Extract<CatchUpStep, { kind: 'offer' }> }) {
  const { offer } = step
  return (
    <>
      <StepHeading id={`offer-${offer.portion_id}`}>{texts.catchUp.offer(momentIn(week.today, offer.day, offer.meal), catchUp.name)}</StepHeading>
      <div className="grid grid-cols-2 gap-2.5">
        <Button busy={catchUp.busy} onClick={singleTap(catchUp.acceptOffer)}>
          {texts.catchUp.yes}
        </Button>
        <Button variant="blanc" disabled={catchUp.busy} onClick={singleTap(catchUp.declineOffer)}>
          {texts.catchUp.no}
        </Button>
      </div>
    </>
  )
}
