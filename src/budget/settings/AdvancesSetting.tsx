import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { patchRecurring, recurringAdvancesOptions, type AdvanceEntry } from '../../api/ressources/budget-advances'
import { useBudgetSettings, type BudgetSettings } from '../../api/ressources/budget-settings'
import { budget } from '../../textes/budget'
import { budgetSettings } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
import { formatAmount } from '../amount'
import { ReadFailure } from './ReadFailure'
import { SettingRow } from './SettingRow'
import { SettingsWriteLine } from './SettingsWriteLine'
import { useSettingsWrite } from './useSettingsWrite'

const texts = budgetSettings.advances

interface StopSend {
  advance: AdvanceEntry
  key: CleIdempotence
}

/** « 3 charges payées par Sam, chaque mois » pour chaque place qui en paie, la sienne d'abord. */
function linesOf(settings: BudgetSettings): { seatId: string; text: string }[] {
  return settings.seats
    .filter((seat) => seat.recurring_advance_charges > 0)
    .toSorted((first, second) => Number(second.person?.is_me ?? false) - Number(first.person?.is_me ?? false))
    .map((seat) => ({ seatId: seat.seat_id, text: texts.paidBy(seat.recurring_advance_charges, seat.person?.first_name ?? budget.partnerWithoutName) }))
}

/**
 * La ligne « Avances » (spec du monde Budget, § 12) : les charges à deux que chacun paie lui-même chaque mois, par une avance qui se
 * répète. Ouverte, elle liste chaque série ; son payeur seul l'arrête (§ 12.1), et les copies des mois déjà préparés restent.
 */
export function AdvancesSetting() {
  const queryClient = useQueryClient()
  const { data: settings, isError, refetch } = useBudgetSettings()
  const [open, setOpen] = useState(false)
  const row = useRef<HTMLLIElement>(null)
  const advances = useQuery({ ...recurringAdvancesOptions, enabled: open })
  const [stopping, setStopping] = useState<string | null>(null)

  const write = useSettingsWrite<StopSend>({
    scope: 'budget-settings-recurring-advance',
    write: ({ advance, key }) => patchRecurring(advance, false, key),
    // Chaque mois préparé recopie la série sous un autre identifiant, et l'API n'en donne aucun à la série : elle n'est arrêtée que si
    // plus aucune des miennes ne porte son nom.
    landed: async ({ advance }) =>
      !(await queryClient.fetchQuery({ ...recurringAdvancesOptions, staleTime: 0 })).advances.some(
        (candidate) => candidate.id === advance.id || (candidate.payer.is_me && candidate.label === advance.label),
      ),
    // Sous sa clé, l'envoi se rejoue sans risque : l'API rend la réponse du premier, sans relire la version.
    replayable: true,
    // L'avance arrêtée part avec son bouton : le focus va à la ligne, dont le compte dit ce qu'il en reste.
    onFinished: () => row.current?.focus(),
  })
  const stop = (advance: AdvanceEntry) => {
    setStopping(advance.id)
    // Un arrêt déjà tenté repart avec sa clé : s'il était passé, l'API ne l'écrit pas deux fois. Refusé pour de bon, la liste relue
    // donne la version à jour, sous une clé neuve.
    const tried = write.failure
    write.start(tried !== null && tried.status !== 'final' && tried.send.advance.id === advance.id ? tried.send : { advance, key: nouvelleCle() })
  }

  if (settings === undefined) {
    return (
      <SettingRow ref={row} name={texts.name}>
        {isError && <ReadFailure text={texts.failed} onRetry={() => void refetch()} focusAfter={row} />}
      </SettingRow>
    )
  }
  const lines = linesOf(settings)
  // La dernière arrêtée, il n'y a plus rien à ouvrir : la ligne se referme, pour ne pas se rouvrir seule à la prochaine avance répétée.
  if (open && lines.length === 0) setOpen(false)
  return (
    <SettingRow
      ref={row}
      name={texts.name}
      summary={lines.length === 0 ? texts.none : lines.map((line) => <p key={line.seatId}>{line.text}</p>)}
      disclosure={lines.length > 0 ? { open, onToggle: () => setOpen(!open) } : undefined}
      panel={
        advances.data ? (
          <ul aria-label={texts.list} className="flex flex-col gap-1.5">
            {advances.data.advances.map((advance) => (
              <li key={advance.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 break-words">
                  {texts.advance(advance.label, formatAmount(advance.amount.amount_cents), advance.payer.is_me ? texts.you : (advance.payer.first_name ?? budget.partnerWithoutName))}
                </span>
                {advance.payer.is_me && (
                  <Button
                    variant="blanc"
                    size="petit"
                    aria-label={texts.stop(advance.label)}
                    busy={write.busy && stopping === advance.id}
                    pause={write.busy && stopping !== advance.id}
                    onClick={() => stop(advance)}
                  >
                    {texts.stopText}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          advances.isError && <ReadFailure text={texts.failed} onRetry={() => void advances.refetch()} focusAfter={row} />
        )
      }
    >
      <SettingsWriteLine write={write} onRetry={write.start} />
    </SettingRow>
  )
}
