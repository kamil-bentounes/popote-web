import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { deleteLabelRule, fetchFreshLabelRules, labelRulesOptions, type LabelRule, type LabelRuleTarget } from '../../api/ressources/budget-label-rules'
import { budgetSettings } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
import { ReadFailure } from './ReadFailure'
import { SettingRow } from './SettingRow'
import { SettingsWriteLine } from './SettingsWriteLine'
import { useSettingsWrite } from './useSettingsWrite'

const texts = budgetSettings.learned

function targetOf({ kind, charge_label, seat_name }: LabelRuleTarget): string {
  if (kind === 'transfer') return texts.targets.transfer(seat_name)
  if (kind === 'post' || kind === 'fixed') return charge_label ?? texts.targets.other
  return texts.targets[kind]
}

/**
 * La ligne « Ce que j'ai retenu » (spec du monde Budget, § 12) : les libellés que le classement range tout seul, et ce qu'il en fait ;
 * en retirer un, il ne le reconnaîtra plus. Le foyer les lit tous ; l'API dit qui peut en retirer un.
 */
export function LearnedSetting() {
  const queryClient = useQueryClient()
  const query = useInfiniteQuery(labelRulesOptions)
  const [open, setOpen] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const row = useRef<HTMLLIElement>(null)

  const write = useSettingsWrite<LabelRule>({
    scope: 'budget-settings-label-rule',
    write: (rule) => deleteLabelRule(rule.id),
    landed: async (rule) => !(await fetchFreshLabelRules(queryClient)).pages.some((page) => page.items.some((item) => item.id === rule.id)),
    // Retirer une règle déjà retirée ne change rien : l'envoi se rejoue sans risque.
    replayable: true,
    // La règle retirée part avec son bouton : le focus va à la ligne, dont le compte dit ce qu'il en reste.
    onFinished: () => row.current?.focus(),
  })
  const remove = (rule: LabelRule) => {
    setRemoving(rule.id)
    write.start(rule)
  }

  if (query.data === undefined) {
    return (
      <SettingRow ref={row} name={texts.name}>
        {query.isError && <ReadFailure text={texts.failed} onRetry={() => void query.refetch()} focusAfter={row} />}
      </SettingRow>
    )
  }

  const rules = query.data.pages.flatMap((page) => page.items)
  // La dernière retirée, il n'y a plus rien à ouvrir : la ligne se referme, pour ne pas se rouvrir seule au prochain libellé appris.
  if (open && rules.length === 0) setOpen(false)
  return (
    <SettingRow
      ref={row}
      name={texts.name}
      summary={texts.count(rules.length, query.hasNextPage)}
      disclosure={rules.length > 0 ? { open, onToggle: () => setOpen(!open) } : undefined}
      panel={
        <>
          <ul aria-label={texts.list} className="flex flex-col gap-1.5">
            {rules.map((rule) => (
              <li key={rule.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 break-words">{texts.rule(rule.pattern, targetOf(rule.target))}</span>
                <Button
                  variant="blanc"
                  size="petit"
                  aria-label={texts.remove(rule.pattern)}
                  busy={write.busy && removing === rule.id}
                  pause={write.busy && removing !== rule.id}
                  onClick={() => remove(rule)}
                >
                  {texts.removeText}
                </Button>
              </li>
            ))}
          </ul>
          {query.hasNextPage && (
            <Button variant="blanc" size="petit" className="self-start" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
              {texts.more}
            </Button>
          )}
        </>
      }
    >
      <SettingsWriteLine write={write} onRetry={remove} />
    </SettingRow>
  )
}
