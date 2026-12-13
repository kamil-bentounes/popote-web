import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import type { CatchUpCard, IneligibleReason, PartFate } from '../../api/ressources/catch-up'
import type { Week } from '../../api/ressources/week'
import { StrongPhrase } from '../../budget/StrongPhrase'
import type { Phrase } from '../../textes/budget'
import { today as todayTexts } from '../../textes/today'
import { week as texts } from '../../textes/week'
import { Button } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { formatWeekdayIn } from '../days'
import { momentIn } from '../meal/phrases'
import { WriteLine } from '../meal/WriteLine'
import { catchUpName, fateRefusal, useCatchUp, type CatchUpMeal, type CatchUpState, type CatchUpStep } from './useCatchUp'

const FATES: readonly PartFate[] = ['fridge', 'freezer', 'trash']

/**
 * Une réponse notée, la suivante se pose à la même place : le second clic d'un double appui (`detail` 2) tomberait sur elle. Il ne
 * répond pas ; le clavier (`detail` 0) et un appui simple, si.
 */
const singleTap = (action: () => void) => (event: MouseEvent) => {
  if (event.detail < 2) action()
}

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
          <Heading id="done">{texts.catchUp.done}</Heading>
          <Button variant="blanc" onClick={singleTap(onClose)}>
            {texts.catchUp.close}
          </Button>
        </>
      ) : step.kind === 'soon' ? (
        <>
          <p>{todayTexts.soon.listening}</p>
          <Button variant="blanc" onClick={singleTap(catchUp.back)}>
            {texts.catchUp.back}
          </Button>
        </>
      ) : step.kind === 'nothing' ? (
        <Nothing week={week} catchUp={catchUp} card={card} step={step} />
      ) : (
        <Question week={week} catchUp={catchUp} card={card} />
      )}
      <WriteLine change={catchUp} />
    </div>
  )
}

/** Le titre de ce que montre la feuille : il prend le focus à chaque nouvelle carte, pour qu'un lecteur d'écran la lise. */
function Heading({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => ref.current?.focus(), [id])
  return (
    <h3 ref={ref} tabIndex={-1} className="text-texte outline-none">
      {children}
    </h3>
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

/** La carte et ses réponses : « Oui, mangé » pour une part prévue, ce qu'on a mangé à la place, « Rien », « Je ne sais plus ». */
function Question({ week, catchUp, card }: { week: Week; catchUp: CatchUpState; card: CatchUpCard }) {
  const { busy } = catchUp
  const planned = card.kind === 'planned_portion' && card.dish !== null
  return (
    <>
      <Heading id={cardId(card)}>
        <StrongPhrase phrase={questionOf(card, momentIn(week.today, card.day, card.meal), catchUp.name)} />
      </Heading>
      <div className="grid grid-cols-2 gap-2.5">
        {planned && (
          <Button busy={busy} onClick={singleTap(catchUp.eaten)}>
            {texts.catchUp.eaten}
          </Button>
        )}
        <Button variant="blanc" busy={busy} onClick={singleTap(catchUp.otherThing)}>
          {planned ? texts.catchUp.otherThing : texts.catchUp.sayIt}
        </Button>
        <Button variant="blanc" busy={busy} onClick={singleTap(catchUp.nothing)}>
          {texts.catchUp.nothing}
        </Button>
        <Button variant="blanc" busy={busy} onClick={singleTap(catchUp.forgot)}>
          {texts.catchUp.forgot}
        </Button>
      </div>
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
      <Heading id={`${cardId(card)}-nothing`}>{texts.catchUp.nothingEaten(momentIn(week.today, card.day, card.meal))}</Heading>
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
      <Heading id={`offer-${offer.portion_id}`}>{texts.catchUp.offer(momentIn(week.today, offer.day, offer.meal), catchUp.name)}</Heading>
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
