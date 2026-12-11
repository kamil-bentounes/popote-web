import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { deleteLabelRule, fetchFreshLabelRules, labelRulesOptions, type LabelRule, type LabelRuleTarget } from '../../api/ressources/budget-label-rules'
import { budgetSettings } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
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
  const listId = useId()
  const count = useRef<HTMLParagraphElement>(null)

  const write = useSettingsWrite<LabelRule>({
    scope: 'budget-settings-label-rule',
    write: (rule) => deleteLabelRule(rule.id),
    landed: async (rule) => !(await fetchFreshLabelRules(queryClient)).pages.some((page) => page.items.some((item) => item.id === rule.id)),
    // Retirer une règle déjà retirée ne change rien : l'envoi se rejoue sans risque.
    replayable: true,
    // La ligne retirée part avec son bouton : le focus va au compte, qui reste et dit ce qu'il en reste.
    onFinished: () => count.current?.focus(),
  })
  const remove = (rule: LabelRule) => {
    setRemoving(rule.id)
    write.start(rule)
  }

  if (query.data === undefined) {
    return query.isError ? (
      <div className="flex flex-wrap items-center gap-2">
        <p>{texts.failed}</p>
        <Button variant="jaune" size="petit" onClick={() => void query.refetch()}>
          {texts.retry}
        </Button>
      </div>
    ) : null
  }

  const rules = query.data.pages.flatMap((page) => page.items)
  return (
    <>
      <p ref={count} tabIndex={-1}>
        {texts.count(rules.length, query.hasNextPage)}
      </p>
      {rules.length > 0 && (
        <Button variant="blanc" size="petit" className="self-start" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(!open)}>
          {open ? texts.hide : texts.show}
        </Button>
      )}
      {open && rules.length > 0 && (
        <ul id={listId} aria-label={texts.list} className="flex flex-col gap-1.5">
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
      )}
      {open && query.hasNextPage && (
        <Button variant="blanc" size="petit" className="self-start" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          {texts.more}
        </Button>
      )}
      <SettingsWriteLine write={write} onRetry={remove} />
    </>
  )
}
