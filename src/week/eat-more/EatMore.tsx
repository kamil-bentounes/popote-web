import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { habitsOptions } from '../../api/ressources/habits'
import type { ReplacementOffer } from '../../api/ressources/today'
import { StrongPhrase } from '../../budget/StrongPhrase'
import { urgencyWord } from '../../fridge/phrases'
import type { Phrase } from '../../textes/budget'
import { etats } from '../../textes/etats'
import { week as texts } from '../../textes/week'
import { isUsable } from '../../today/dessert'
import { usePopoteResting } from '../../today/usePopoteView'
import { Button } from '../../ui/Button'
import { momentIn } from '../meal/phrases'
import { SaySheet } from '../meal/SaySheet'
import { WriteLine } from '../meal/WriteLine'
import { singleTap } from '../singleTap'
import { StepHeading } from '../StepHeading'
import { useEatMore, type EatMoreState, type EatMoreTarget, type ShelfDish } from './useEatMore'

const COUNTER = 'bouton bouton--blanc bouton--petit min-w-11 font-titre text-titre-s'

/**
 * « + Manger autre chose en plus » (§ 6.1), dans la feuille d'un repas : les étagères et leurs compteurs, le récapitulatif, puis les
 * remplacements proposés. `onDone` reçoit ce que Popote dit, la saisie notée.
 */
export function EatMore({ target, onBack, onDone }: { target: EatMoreTarget; onBack: () => void; onDone: (phrase: Phrase) => void }) {
  const eatMore = useEatMore({ target, onDone })
  const { step } = eatMore
  return (
    <div className="mt-3 flex flex-col gap-3">
      {step.kind === 'offer' ? (
        <Offer eatMore={eatMore} offer={step.offers[0]!} today={target.today} />
      ) : step.kind === 'recap' ? (
        <Recap eatMore={eatMore} />
      ) : (
        <Pick eatMore={eatMore} target={target} onBack={onBack} onDone={onDone} />
      )}
      <WriteLine change={eatMore} />
    </div>
  )
}

function Said({ phrase }: { phrase: Phrase | null }) {
  return (
    phrase !== null && (
      <p>
        <StrongPhrase phrase={phrase} />
      </p>
    )
  )
}

function Pick({ eatMore, target, onBack, onDone }: { eatMore: EatMoreState; target: EatMoreTarget; onBack: () => void; onDone: (phrase: Phrase) => void }) {
  const { fridge, shelves, allCookedAfter } = eatMore
  const [saying, setSaying] = useState(false)
  // Au repos, sans habitude qui se note sans Popote, « Je le dis » ouvrirait une saisie où rien ne se touche.
  const resting = usePopoteResting()
  const habits = useQuery({ ...habitsOptions, enabled: resting, select: (all) => all.some(isUsable) })
  const nothingToSay = resting && habits.data === false
  const onFridge = shelves.filter((shelf) => shelf.place === 'fridge')
  const onFreezer = shelves.filter((shelf) => shelf.place === 'freezer')
  return (
    <>
      <Button variant="blanc" size="petit" className="self-start" onClick={onBack}>
        {texts.meal.back}
      </Button>
      <StepHeading id="pick">{texts.eatMore.title}</StepHeading>
      <Said phrase={eatMore.said} />
      {fridge.isPending ? (
        <p className="text-note">{etats.chargement}</p>
      ) : fridge.isError ? (
        <div className="flex flex-col items-start gap-2">
          <p>{texts.eatMore.unread}</p>
          <Button variant="blanc" size="petit" busy={fridge.isFetching} onClick={() => void fridge.refetch()}>
            {texts.write.retry}
          </Button>
        </div>
      ) : shelves.length === 0 ? (
        <p>{allCookedAfter ? texts.eatMore.allCookedAfter : texts.eatMore.empty}</p>
      ) : (
        <>
          <Shelf title={texts.eatMore.fridge} shelves={onFridge} eatMore={eatMore} />
          <Shelf title={texts.eatMore.freezer} shelves={onFreezer} eatMore={eatMore} />
        </>
      )}
      {/* Les plats sont sur les étagères : la saisie n'offre que les habitudes, et Popote pour le reste. */}
      <section className="flex flex-col items-start gap-2">
        <h4 className="font-extrabold">{texts.eatMore.otherThing}</h4>
        {nothingToSay ? (
          <p>
            <StrongPhrase phrase={texts.eatMore.resting} />
          </p>
        ) : (
          <Button variant="blanc" size="petit" onClick={() => setSaying(true)}>
            {texts.eatMore.sayIt}
          </Button>
        )}
      </section>
      <SaySheet
        me={target.me}
        target={{ day: target.day, block: target.meal, portionId: null, personId: target.me }}
        when={momentIn(target.today, target.day, target.meal)}
        name={null}
        dishes={false}
        open={saying}
        onClose={() => setSaying(false)}
        onNoted={() => onDone(texts.eatMore.noted)}
      />
      <Button busy={eatMore.reading} disabled={!eatMore.ready} onClick={eatMore.review}>
        {texts.eatMore.done}
      </Button>
    </>
  )
}

function Shelf({ title, shelves, eatMore }: { title: string; shelves: readonly ShelfDish[]; eatMore: EatMoreState }) {
  const id = useId()
  if (shelves.length === 0) return null
  return (
    <section className="flex flex-col gap-2">
      <h4 id={id} className="font-extrabold">
        {title}
      </h4>
      <ul aria-labelledby={id} className="flex flex-col gap-2">
        {shelves.map((shelf) => (
          <li key={shelf.key} className="flex flex-col gap-1">
            <Counter shelf={shelf} eatMore={eatMore} />
            {shelf.unread && (
              <p className="flex flex-wrap items-center gap-2 text-note">
                {texts.meal.dishesUnread}
                <Button variant="blanc" size="petit" onClick={shelf.retry}>
                  {texts.write.retry}
                </Button>
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Un plat et son compteur : « − » et « + » restent dans l'ordre du clavier, même éteints. */
function Counter({ shelf, eatMore }: { shelf: ShelfDish; eatMore: EatMoreState }) {
  const id = useId()
  const name = shelf.dish.short_name
  const word = shelf.place === 'freezer' ? texts.eatMore.thaw : urgencyWord(shelf.dish.urgency)
  return (
    <fieldset aria-labelledby={id} className="bloc flex min-h-14 items-center gap-2 px-3 py-2">
      <span className="flex min-w-0 flex-1 flex-col">
        <span id={id} className="font-extrabold break-words">
          {name}
        </span>{' '}
        <span className="text-note text-gris">{`${word}, ${texts.meal.portions(shelf.dish.portions)}`}</span>
      </span>{' '}
      <button type="button" className={COUNTER} aria-label={texts.eatMore.less(name)} aria-disabled={shelf.count === 0 || undefined} onClick={() => eatMore.less(shelf)}>
        −
      </button>{' '}
      <output aria-live="polite" className="min-w-6 text-center font-titre text-titre-s">
        {shelf.count}
      </output>{' '}
      <button
        type="button"
        className={COUNTER}
        aria-label={texts.eatMore.more(name)}
        aria-disabled={shelf.loading || shelf.count >= shelf.max || undefined}
        onClick={() => eatMore.more(shelf)}
      >
        +
      </button>
    </fieldset>
  )
}

function Recap({ eatMore }: { eatMore: EatMoreState }) {
  return (
    <>
      <StepHeading id="recap">{texts.eatMore.title}</StepHeading>
      <p>
        <StrongPhrase phrase={eatMore.recap} />
      </p>
      {eatMore.missing.map((phrase) => (
        <p key={phrase.strong}>
          <StrongPhrase phrase={phrase} />
        </p>
      ))}
      <div className="grid grid-cols-2 gap-2">
        <Button busy={eatMore.busy} onClick={eatMore.note}>
          {texts.eatMore.note}
        </Button>
        <Button variant="blanc" disabled={eatMore.busy} onClick={eatMore.edit}>
          {texts.eatMore.edit}
        </Button>
      </div>
    </>
  )
}

/** « Je te mets une part de gratin lundi soir ? » : chaque réponse fait venir la proposition suivante à la même place. */
function Offer({ eatMore, offer, today }: { eatMore: EatMoreState; offer: ReplacementOffer; today: string }) {
  return (
    <>
      <StepHeading id={`offer-${offer.portion_id}`}>{texts.eatMore.replace(offer.short_name, momentIn(today, offer.day, offer.meal))}</StepHeading>
      <Said phrase={eatMore.said} />
      <div className="grid grid-cols-2 gap-2">
        <Button busy={eatMore.busy} onClick={singleTap(eatMore.accept)}>
          {texts.eatMore.yes}
        </Button>
        <Button variant="blanc" disabled={eatMore.busy} onClick={singleTap(eatMore.decline)}>
          {texts.eatMore.later}
        </Button>
      </div>
    </>
  )
}
