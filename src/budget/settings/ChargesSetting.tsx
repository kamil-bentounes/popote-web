import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { catalogOptions, type Catalog, type Setup } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup } from '../../textes/budget-setup'
import { budgetSettings as texts } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
import { formatAmount } from '../amount'
import { pillsOf } from '../setup/pills'
import type { DraftWrites } from '../setup/send'
import { ThemeCard } from '../setup/ThemeCard'
import { useDraftWrites } from '../setup/useDraftWrites'
import { ReadFailure } from './ReadFailure'
import { useEditing } from './useEditing'

/**
 * La ligne « Charges à deux » (spec du monde Budget, § 12 et § 12.1) : combien, et leur total par mois, puis la liste par thème avec
 * les pastilles du § 5.2. Sur un budget posé, chaque changement s'écrit tout de suite et devient une proposition à l'autre si elle a
 * déjà dit « D'accord » (l'API le décide) ; tant qu'une proposition attend, la liste ne s'ouvre pas. `waiting` : ce qu'elle dit alors.
 */
export function SharedChargesSetting({ setup, waiting }: { setup: Setup; waiting: string | null }) {
  const { editing, opener, open, close, dismiss } = useEditing()
  const waitingLine = useRef<HTMLParagraphElement>(null)
  // Une proposition ouverte pendant qu'on change la liste (la nôtre, ou celle de l'autre) la referme : le focus va à ce qu'elle attend.
  const [interrupted, setInterrupted] = useState(false)
  if (editing && waiting !== null) {
    dismiss()
    setInterrupted(true)
  }
  useEffect(() => {
    if (interrupted) waitingLine.current?.focus()
  }, [interrupted])
  const shared = setup.charges.filter((charge) => charge.scope === 'shared')

  return (
    <>
      <p>{shared.length === 0 ? texts.sharedCharges.none : texts.sharedCharges.perMonth(shared.length, formatAmount(setup.totals.shared.amount_cents))}</p>
      {waiting !== null ? (
        <p ref={waitingLine} tabIndex={-1} className="text-note">
          {waiting}
        </p>
      ) : editing ? (
        <ChargesEditor onClose={close}>
          {(catalog, writes) =>
            catalog.themes.map((theme, index) => (
              <ThemeCard
                key={theme.number}
                label={theme.label}
                level="h3"
                pastilles={theme.pastilles.map((pastille) => ({ pastille, theme: theme.number }))}
                pills={pillsOf(theme, shared)}
                catalog={catalog}
                setup={setup}
                writes={writes}
                focusHeading={index === 0}
              />
            ))
          }
        </ChargesEditor>
      ) : (
        <Button
          ref={opener}
          variant="blanc"
          size="petit"
          className="self-start"
          onClick={() => {
            setInterrupted(false)
            open()
          }}
        >
          {texts.sharedCharges.change}
        </Button>
      )}
    </>
  )
}

/**
 * La ligne « Charges perso » (§ 12 et § 12.1) : la liste par personne, la sienne d'abord. L'un ou l'autre les change, sans proposition :
 * aucun virement ne bouge. En passer une « à deux » en pose une à deux, qui, elle, passe par une proposition.
 */
export function PersonalChargesSetting({ setup }: { setup: Setup }) {
  const { editing, opener, open, close } = useEditing()
  const places = setup.places.toSorted((first, second) => Number(second.is_me) - Number(first.is_me))
  return (
    <>
      <p>{texts.personalCharges.text}</p>
      {editing ? (
        <ChargesEditor onClose={close}>
          {(catalog, writes) =>
            places.map((place, index) => (
              <ThemeCard
                key={place.id}
                label={place.is_me ? texts.personalCharges.mine : texts.personalCharges.theirs(place.display_name ?? budget.partnerWithoutName)}
                level="h3"
                pastilles={[]}
                pills={setup.charges.filter((charge) => charge.scope === 'seat' && charge.owner_seat_id === place.id).map((charge) => ({ charge, pastille: null, elsewhere: false }))}
                empty={texts.personalCharges.none}
                catalog={catalog}
                setup={setup}
                writes={writes}
                focusHeading={index === 0}
              />
            ))
          }
        </ChargesEditor>
      ) : (
        <Button ref={opener} variant="blanc" size="petit" className="self-start" onClick={open}>
          {texts.personalCharges.change}
        </Button>
      )}
    </>
  )
}

/** Une liste de charges ouverte : ses cartes, une fois le catalogue des thèmes lu, puis « Fermer ». */
function ChargesEditor({ onClose, children }: { onClose: () => void; children: (catalog: Catalog, writes: DraftWrites) => ReactNode }) {
  const { data: catalog, isError, refetch } = useQuery(catalogOptions)
  const writes = useDraftWrites()
  return (
    <div className="flex flex-col gap-2.25 pt-1">
      {catalog !== undefined ? (
        children(catalog, writes)
      ) : isError ? (
        <ReadFailure text={texts.charges.catalogFailed} onRetry={() => void refetch()} />
      ) : (
        <p className="text-note text-gris">{budgetSetup.card.loading}</p>
      )}
      <Button variant="blanc" size="petit" className="self-start" onClick={onClose}>
        {texts.charges.close}
      </Button>
    </div>
  )
}
