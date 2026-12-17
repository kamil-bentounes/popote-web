import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import type { Setup } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Block } from '../../ui/Block'
import { Button } from '../../ui/Button'
import { Confetti } from '../../ui/Confetti'
import { Stamp } from '../../ui/Stamp'
import { formatAmount } from '../amount'
import { send, type DraftWrites } from './send'
import { STEP } from './useDraftWrites'
import { WriteLine } from './WriteLine'

// Le temps de lire le tampon posé avant que le partage prenne sa place.
const CELEBRATION_MS = 1200

/**
 * Le récapitulatif en ticket (spec du monde Budget, § 5.3) : « À deux », son total par mois et ses charges, chacune avec sa
 * périodicité d'origine ; puis une ligne par personne qui a des charges à elle, avec son total et leur nombre. Les totaux sont ceux
 * de l'API.
 */
function Ticket({ setup, focus, stamp }: { setup: Setup; focus: boolean; stamp?: ReactNode }) {
  const headingId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focus) headingRef.current?.focus()
  }, [focus])

  const shared = setup.charges.filter((charge) => charge.scope === 'shared')
  const people = setup.places.flatMap((place) => {
    const count = setup.charges.filter((charge) => charge.scope === 'seat' && charge.owner_seat_id === place.id).length
    if (count === 0) return []
    const name = place.is_me ? texts.summary.mine : texts.summary.theirs(place.display_name ?? budget.partnerWithoutName)
    const cents = setup.totals.seats.find((seat) => seat.seat_id === place.id)?.own.amount_cents ?? 0
    return [{ id: place.id, name, count, cents }]
  })
  return (
    <>
      <section aria-labelledby={headingId} className="bloc relative px-3 pt-2.5 pb-3">
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className="titre text-titre-s leading-tight">
          {texts.summary.shared}
        </h2>{' '}
        <p>
          <b className="titre text-titre-m">{formatAmount(setup.totals.shared.amount_cents)}</b> <small className="text-note text-gris">{texts.summary.per.month}</small>
        </p>{' '}
        <ul className="mt-2 border-t-[length:var(--trait-fin)] border-dashed border-encre pt-1.5">
          {shared.map((charge) => (
            <li key={charge.id} className="flex items-baseline justify-between gap-2 py-0.5">
              <span className="min-w-0 break-words">{charge.label}</span>{' '}
              <span className="whitespace-nowrap">
                <b className="titre font-semibold">{formatAmount(charge.amount.amount_cents)}</b> <small className="text-note text-gris">{texts.summary.per[charge.period]}</small>
              </span>{' '}
            </li>
          ))}
        </ul>
        {stamp}
      </section>
      {people.length > 0 && (
        <ul aria-label={texts.summary.people} className="flex flex-col gap-2">
          {people.map((person) => (
            <li key={person.id}>
              <Block className="flex items-baseline justify-between gap-2 px-3 py-2">
                <span className="min-w-0">
                  <b>{person.name}</b> <small className="text-note text-gris">{texts.summary.count(person.count)}</small>
                </span>{' '}
                <span className="whitespace-nowrap">
                  <b className="titre font-semibold">{formatAmount(person.cents)}</b> <small className="text-note text-gris">{texts.summary.per.month}</small>
                </span>
              </Block>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/**
 * Le récapitulatif à relire, à la place de la carte des oublis : « C'est tout bon » fait passer le brouillon au partage, sur la
 * version affichée (un récapitulatif périmé est refusé, rechargé et réaffiché) ; « Modifier » rouvre les thèmes. Sans charge à deux,
 * il n'y a pas de virement à calculer : « C'est tout bon » reste en pause.
 */
export function SummaryCheck({ setup, writes, onChange }: { setup: Setup; writes: DraftWrites; onChange: () => void }) {
  const anyShared = setup.charges.some((charge) => charge.scope === 'shared')
  return (
    <>
      <Ticket setup={setup} focus />
      <div className="flex gap-2.5">
        <Button variant="blanc" className="w-auto shrink-0" onClick={onChange}>
          {texts.summary.change}
        </Button>
        <Button pause={!anyShared} onClick={() => send(writes, { kind: 'step', step: 'share', theme: null, key: nouvelleCle() }, true)}>
          {texts.summary.allGood}
        </Button>
      </div>
      <WriteLine writes={writes} failure={writes.failureOf(STEP)} pending={writes.pending} />
    </>
  )
}

/**
 * Le récapitulatif validé, juste après « C'est tout bon » : le focus y va, le tampon « Validé » s'y pose, des confettis partent (aucun en
 * mouvement réduit), puis le partage prend sa place (`onDone`). La pause laisse lire le tampon, mouvement réduit compris : sans
 * elle, la carte changerait sous les yeux à l'instant du geste.
 */
export function Validated({ setup, onDone }: { setup: Setup; onDone: () => void }) {
  const columnRef = useRef<HTMLDivElement>(null)
  const [burst, setBurst] = useState({ count: 0, origin: { x: 0, y: 0 } })
  const [arrived, setArrived] = useState(false)
  const done = useEffectEvent(onDone)
  useEffect(() => {
    if (!arrived) return
    const timer = setTimeout(done, CELEBRATION_MS)
    return () => clearTimeout(timer)
  }, [arrived])
  const arrive = () => {
    setBurst(({ count }) => ({ count: count + 1, origin: { x: (columnRef.current?.offsetWidth ?? 0) / 2, y: 0 } }))
    setArrived(true)
  }
  return (
    // Le jet part du haut du ticket : son origine se mesure dans cette colonne, le parent positionné du calque.
    <div ref={columnRef} className="relative flex flex-col gap-2.25">
      <Ticket
        setup={setup}
        focus
        stamp={
          <Stamp className="absolute top-2 right-3" onArrive={arrive}>
            {texts.summary.stamp}
          </Stamp>
        }
      />
      <Confetti declencheur={burst.count} origine={burst.origin} />
    </div>
  )
}
