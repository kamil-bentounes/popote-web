import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useBudgetSettings, type BudgetSettings } from '../../api/ressources/budget-settings'
import { fetchFreshSetup, putShare, shareOptionsOf, type Setup, type ShareOption, type ShareRule } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup } from '../../textes/budget-setup'
import { budgetSettings as texts } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
import { Parts, RuleChoices, Sliders } from '../setup/ShareParts'
import { overSalary, partOf, useShareChoice } from '../setup/useShareChoice'
import { StrongPhrase } from '../StrongPhrase'
import { ReadFailure } from './ReadFailure'
import { SettingRow } from './SettingRow'
import { SettingsWriteLine } from './SettingsWriteLine'
import { useEditing } from './useEditing'
import { useSettingsWrite } from './useSettingsWrite'

interface ShareSend {
  rule: ShareRule
  customBps: number | null
  planVersion: number
}

/**
 * La ligne Partage (spec du monde Budget, § 12 et § 12.1) : la règle et la part de chacun, puis la carte du § 5.4 pour la changer.
 * Sur un budget posé, la changer est une proposition à l'autre (l'API le décide) ; tant qu'une proposition attend, rien ne se change
 * ici. `waiting` : ce que la ligne dit alors, et `proposed` : le plan porte déjà la règle ou les parts proposées. En pause (§ 11.5), la
 * ligne ne dit plus les parts : à un seul, il n'y a rien à partager.
 */
export function ShareSetting({ setup, waiting, proposed }: { setup: Setup; waiting: string | null; proposed: boolean }) {
  const queryClient = useQueryClient()
  const { editing, opener, row, open, close } = useEditing(waiting === null)
  const settings = useBudgetSettings()
  // Le plan ne dit pas la part d'« Autre » : les réglages la disent. `undefined` tant qu'ils ne sont pas lus.
  const savedBps = setup.share_rule === 'custom' ? firstShareOf(settings.data) : null
  const write = useSettingsWrite<ShareSend>({
    scope: 'budget-settings-share',
    write: ({ rule, customBps, planVersion }) => putShare(rule, customBps, planVersion),
    // Le plan ne dit pas la part d'« Autre » : une règle relue à une version plus récente que l'envoi est celle qu'on a écrite.
    landed: async ({ rule, planVersion }) => {
      const fresh = await fetchFreshSetup(queryClient)
      return fresh.share_rule === rule && fresh.plan_version > planVersion
    },
    // Le `If-Match` d'une règle notée sans réponse a déjà avancé : rejouée, elle serait refusée. La relecture dit ce qu'il en est.
    replayable: false,
    onFinished: close,
  })
  // Un nouvel essai part à la version du plan relu, pas à celle du premier envoi.
  const send = (rule: ShareRule, customBps: number | null) => write.start({ rule, customBps, planVersion: setup.plan_version })
  // Ouverts sans la part posée, les curseurs partiraient de moitié-moitié : un « C'est bon » distrait la changerait.
  let panel = <div aria-hidden="true" className="squelette h-24" />
  if (savedBps !== undefined) panel = <ShareForm setup={setup} savedBps={savedBps} busy={write.busy} onSave={send} onCancel={close} />
  else if (settings.isError) panel = <ReadFailure text={texts.share.failed} onRetry={() => void settings.refetch()} />

  return (
    <SettingRow
      ref={row}
      name={texts.share.name}
      summary={setup.state === 'paused' ? undefined : <ShareSummary setup={setup} savedBps={savedBps} proposed={proposed} />}
      disclosure={waiting === null ? { open: editing, onToggle: editing ? close : open, opener } : undefined}
      panel={panel}
    >
      {waiting !== null && <p className="text-note">{waiting}</p>}
      <SettingsWriteLine write={write} onRetry={({ rule, customBps }) => send(rule, customBps)} />
    </SettingRow>
  )
}

/** La part de la première place, en points de base, que les réglages disent pour « Autre ». */
function firstShareOf(settings: BudgetSettings | undefined): number | null | undefined {
  if (settings === undefined) return undefined
  return settings.seats.toSorted((first, second) => first.slot - second.slot)[0]?.share_bps ?? null
}

/** « Selon les revenus : Sam 65 %, Léa 35 % » : les parts que l'API rend pour la règle du plan ; sans elles, la règle seule. */
function ShareSummary({ setup, savedBps, proposed }: { setup: Setup; savedBps: number | null | undefined; proposed: boolean }) {
  const { data } = useQuery({ ...shareOptionsOf(setup.plan_version, savedBps ?? null), enabled: savedBps !== undefined })
  if (setup.share_rule === null) return null
  const option = data?.rules.find((candidate) => candidate.rule === setup.share_rule && candidate.available)
  const summary = texts.share.summary(budgetSetup.share.rules[setup.share_rule], option ? percentsOf(option, setup) : null)
  return <>{proposed ? texts.proposed(summary) : summary}</>
}

/** La part de chacun dans la somme versée, la sienne d'abord, en pour cent entiers qui font 100 : la dernière prend le reste de l'arrondi. */
function percentsOf(option: ShareOption, setup: Setup): string[] | null {
  const sum = option.sum?.amount_cents ?? 0
  const places = setup.places.toSorted((first, second) => Number(second.is_me) - Number(first.is_me))
  const shares = places.flatMap((place) => {
    const part = partOf(option, place)
    return part ? [{ place, cents: part.share.amount_cents }] : []
  })
  if (sum === 0 || shares.length !== places.length) return null
  let left = 100
  return shares.map(({ place, cents }, index) => {
    const percent = index === shares.length - 1 ? left : Math.round((cents * 100) / sum)
    left -= percent
    return texts.share.part(place.display_name ?? (place.is_me ? texts.share.you : budget.partnerWithoutName), percent)
  })
}

/**
 * La carte du partage (§ 5.4), ouverte sur la règle du plan et, sous « Autre », sur la part posée (`savedBps`). « C'est bon » ne part
 * qu'avec des parts rendues pour ce qui est affiché ; ce qui ne change rien referme sans rien envoyer.
 */
function ShareForm({
  setup,
  savedBps,
  busy,
  onSave,
  onCancel,
}: {
  setup: Setup
  savedBps: number | null
  busy: boolean
  onSave: (rule: ShareRule, customBps: number | null) => void
  onCancel: () => void
}) {
  const choice = useShareChoice(setup, true, savedBps)
  const form = useRef<HTMLDivElement>(null)
  useEffect(() => form.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus(), [])
  const sharedCount = setup.charges.filter((charge) => charge.scope === 'shared').length
  const { rule } = choice
  const warning = rule === 'custom' ? overSalary(setup, choice.shown) : undefined

  const confirm = () => {
    if (rule === null) return
    if (rule === setup.share_rule && choice.customBps === savedBps) onCancel()
    else onSave(rule, choice.customBps)
  }

  return (
    <div ref={form} className="flex flex-col gap-3">
      <RuleChoices choice={choice} />
      {rule === 'custom' && <Sliders places={setup.places} first={choice.first} onChange={choice.setFirst} />}
      <Parts places={setup.places} choice={choice} toConfirm={false} sharedCount={sharedCount} />
      {/* Toujours posée : la phrase s'annonce quand un curseur la fait paraître. Elle prévient, elle ne retient pas « C'est bon ». */}
      <output className="text-note">{warning && <StrongPhrase phrase={warning} />}</output>
      <div className="flex flex-wrap gap-2">
        <Button size="petit" busy={busy} pause={rule === null || choice.calculating || choice.shown === undefined} onClick={confirm}>
          {texts.share.confirm}
        </Button>
        <Button variant="blanc" size="petit" onClick={onCancel}>
          {texts.share.cancel}
        </Button>
      </div>
    </div>
  )
}
