import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { catalogOptions, type Catalog, type CatalogTheme, type Charge, type Setup } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup } from '../../textes/budget-setup'
import { budgetSettings as texts } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
import { formatAmount } from '../amount'
import { StrongPhrase } from '../StrongPhrase'
import { pillsOf, type Pill } from '../setup/pills'
import { ThemeCard } from '../setup/ThemeCard'
import { useDraftWrites } from '../setup/useDraftWrites'
import { ReadFailure } from './ReadFailure'
import { SettingRow } from './SettingRow'
import { useEditing } from './useEditing'

/**
 * La ligne « Charges à deux » (spec du monde Budget, § 12 et § 12.1) : combien, et leur total par mois, puis la liste par thème avec
 * les pastilles du § 5.2. Sur un budget posé, chaque changement s'écrit tout de suite et devient une proposition à l'autre si elle a
 * déjà dit « D'accord » (l'API le décide) ; tant qu'une proposition attend, la liste ne s'ouvre pas. `waiting` : ce qu'elle dit alors,
 * et `proposed` : le plan porte déjà les charges proposées.
 */
export function SharedChargesSetting({ setup, waiting, proposed }: { setup: Setup; waiting: string | null; proposed: boolean }) {
  const { editing, opener, open, close, dismiss } = useEditing()
  const writes = useDraftWrites()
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
  const summary = shared.length === 0 ? texts.sharedCharges.none : texts.sharedCharges.perMonth(shared.length, formatAmount(setup.totals.shared.amount_cents))

  return (
    <SettingRow
      name={texts.sharedCharges.name}
      summary={proposed ? texts.proposed(summary) : summary}
      disclosure={
        waiting === null
          ? {
              open: editing,
              onToggle: () => {
                if (editing) return close()
                setInterrupted(false)
                writes.forget()
                open()
              },
              opener,
            }
          : undefined
      }
      panel={
        <ChargesEditor onClose={close}>
          {(catalog) =>
            catalog.themes.map((theme, index) => (
              <ThemeCard
                key={theme.number}
                label={theme.label}
                level="h3"
                pastilles={theme.pastilles.map((pastille) => ({ pastille, theme: theme.number }))}
                pills={sharedPillsOf(theme, setup.charges)}
                catalog={catalog}
                setup={setup}
                writes={writes}
                focusHeading={index === 0}
              />
            ))
          }
        </ChargesEditor>
      }
    >
      <ChangedNote setup={setup} shown={writes.changed && (editing || waiting !== null)} />
      {waiting !== null && (
        <p ref={waitingLine} tabIndex={-1} className="text-note">
          {waiting}
        </p>
      )}
    </SettingRow>
  )
}

/**
 * Les pastilles d'un thème dans « Charges à deux » : une pastille du catalogue dite « à moi » ou « à Léa » y reste cochée, à qui elle
 * est (§ 5.2), sinon la toucher ouvrirait une ligne vierge, d'où un doublon ; hors du catalogue, seules les charges à deux.
 */
const sharedPillsOf = (theme: CatalogTheme, charges: readonly Charge[]): Pill[] =>
  pillsOf(theme, charges).filter((pill) => !('charge' in pill) || pill.pastille !== null || pill.charge.scope === 'shared')

/**
 * La ligne « Charges perso » (§ 12 et § 12.1) : la liste par personne, la sienne d'abord. L'un ou l'autre les change, sans proposition :
 * aucun virement ne bouge. En passer une « à deux » en pose une à deux, qui, elle, passe par une proposition.
 */
export function PersonalChargesSetting({ setup }: { setup: Setup }) {
  const { editing, opener, open, close } = useEditing()
  const writes = useDraftWrites()
  // En pause (§ 11.5), la place partie n'a plus de charges, et rien ne se pose à un seul : seule la sienne.
  const places = setup.places.filter((place) => setup.state !== 'paused' || place.is_me).toSorted((first, second) => Number(second.is_me) - Number(first.is_me))
  return (
    <SettingRow
      name={texts.personalCharges.name}
      summary={texts.personalCharges.text}
      disclosure={{
        open: editing,
        onToggle: () => {
          if (editing) return close()
          writes.forget()
          open()
        },
        opener,
      }}
      panel={
        <ChargesEditor onClose={close}>
          {(catalog) =>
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
      }
    >
      <ChangedNote setup={setup} shown={writes.changed && editing} />
    </SettingRow>
  )
}

/**
 * Ce que Popote dit quand l'autre a changé le budget juste avant notre envoi (`412`, `409 plan_perime`) : la liste montre la sienne,
 * ou se referme sur la proposition qu'il a ouverte. Toujours posée, pour que la phrase s'annonce.
 */
function ChangedNote({ setup, shown }: { setup: Setup; shown: boolean }) {
  const partner = setup.places.find((place) => !place.is_me)?.display_name ?? budget.partnerWithoutName
  return <output className="text-note">{shown && <StrongPhrase phrase={budgetSetup.bubble.changedBy(partner)} />}</output>
}

/** Une liste de charges ouverte : ses cartes, une fois le catalogue des thèmes lu, puis « Fermer ». */
function ChargesEditor({ onClose, children }: { onClose: () => void; children: (catalog: Catalog) => ReactNode }) {
  const { data: catalog, isError, refetch } = useQuery(catalogOptions)
  return (
    <div className="flex flex-col gap-2.25">
      {catalog !== undefined ? (
        children(catalog)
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
