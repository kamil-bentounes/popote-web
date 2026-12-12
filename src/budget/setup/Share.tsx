import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import type { Seat, Setup, ShareOption, ShareRule } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Button } from '../../ui/Button'
import { classes } from '../../ui/classes'
import { formatAmount } from '../amount'
import { Choices } from './Choices'
import { send, type DraftWrites } from './send'
import { SHARE } from './useDraftWrites'
import { partOf, type ShareChoice } from './useShareChoice'
import { WriteLine } from './WriteLine'

const bySlot = (places: Seat[]) => places.toSorted((first, second) => first.slot - second.slot)

const RULES: ShareRule[] = ['income', 'half', 'custom']
const COLORS = ['bg-menthe', 'bg-rose'] as const

/**
 * La carte du partage (§ 5.4) : la règle, et pour « Autre » les deux curseurs liés ; la barre, ce que chacun verse et la part de son
 * salaire, puis la somme sur le compte joint, tels que l'API les rend. « C'est bon » choisit la règle, à la version des parts
 * affichées, puis pose le budget : on ne valide que des montants rendus pour les pourcentages affichés. Posé, il dit ce que chacun
 * verse, la part de l'autre restant à confirmer tant qu'il ne l'a pas acceptée (§ 12.1).
 */
export function Share({ setup, writes, choice, focus, onPosed }: { setup: Setup; writes: DraftWrites; choice: ShareChoice; focus: boolean; onPosed: () => void }) {
  const id = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focus) headingRef.current?.focus()
  }, [focus])

  const posed = setup.state === 'posed'
  const failure = writes.failureOf(SHARE)
  const sharedCount = setup.charges.filter((charge) => charge.scope === 'shared').length
  const { rule, shown } = choice
  const confirm = () => {
    if (rule === null) return
    send(writes, { kind: 'share', rule, customBps: choice.customBps, planVersion: setup.plan_version }, true, (_charge, version) => {
      // La règle trouvée déjà notée (une réponse perdue) ne dit pas sa version : la pose attend un nouvel appui.
      if (version !== undefined) writes.write({ kind: 'validate', planVersion: version, key: nouvelleCle() }, onPosed)
    })
  }
  return (
    <section aria-labelledby={`${id}-heading`} className="bloc flex flex-col gap-3 px-3 pt-2.5 pb-3">
      <h2 id={`${id}-heading`} ref={headingRef} tabIndex={-1} className="sr-seul">
        {texts.share.heading}
      </h2>
      {!posed && (
        <Choices
          legend={texts.share.rules.name}
          hiddenLegend
          name={`${id}-rule`}
          options={RULES.filter((option) => option !== 'income' || choice.incomeAvailable).map((value) => ({ value, text: texts.share.rules[value] }))}
          value={rule}
          onChange={choice.pick}
        />
      )}
      {!posed && rule === 'custom' && <Sliders places={bySlot(setup.places)} first={choice.first} onChange={choice.setFirst} />}
      {choice.failed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p>{texts.share.failed}</p>
          <Button variant="jaune" size="petit" onClick={choice.retry}>
            {texts.share.retry}
          </Button>
        </div>
      ) : choice.calculating && rule !== null ? (
        <p className="text-gris">{texts.share.calculating}</p>
      ) : (
        shown && <Parts places={bySlot(setup.places)} option={shown} posed={posed} sharedCount={sharedCount} />
      )}
      {posed ? (
        <Link to="/budget" className="bouton self-stretch">
          {texts.share.seeBudget}
        </Link>
      ) : (
        <>
          <Button busy={writes.busy(SHARE)} pause={rule === null || choice.calculating || shown === undefined} onClick={confirm}>
            {texts.share.confirm}
          </Button>
          {failure?.status === 'invalid' && (
            <p role="alert" className="text-note text-erreur">
              {texts.share.incomplete}
            </p>
          )}
          <WriteLine writes={writes} failure={failure} pending={writes.pending} />
        </>
      )}
    </section>
  )
}

/** La barre partagée en deux couleurs (le texte dit les montants : elle ne fait que les montrer), puis une ligne par place, et la somme. */
function Parts({ places, option, posed, sharedCount }: { places: Seat[]; option: ShareOption; posed: boolean; sharedCount: number }) {
  const lines = places.flatMap((place, index) => {
    const part = partOf(option, place)
    return part ? [{ place, part, color: COLORS[index] ?? COLORS[0] }] : []
  })
  return (
    <>
      <div aria-hidden="true" className="flex h-4 overflow-hidden rounded-full border-[length:var(--trait-fin)] border-encre">
        {lines.map(({ place, part, color }) => (
          <i key={place.id} className={classes('basis-0', color)} style={{ flexGrow: part.share.amount_cents }} />
        ))}
      </div>
      <ul aria-label={texts.share.parts} className="flex flex-col gap-1.5">
        {lines.map(({ place, part, color }) => (
          <li key={place.id} className="flex items-baseline gap-2">
            <i aria-hidden="true" className={classes('size-3 shrink-0 self-center rounded-full border-[length:var(--trait-fin)] border-encre', color)} />
            <span className="min-w-0 flex-auto">{place.display_name === null ? texts.share.youPay : texts.share.pays(place.display_name)}</span>{' '}
            <span className="text-right">
              <b className="titre font-semibold whitespace-nowrap">{formatAmount(part.share.amount_cents)}</b>{' '}
              <small className="text-note text-gris">
                {part.effort_percent === null ? texts.share.noIncome : texts.share.effort(part.effort_percent)}
                {posed && !place.is_me && !place.share_accepted && `, ${texts.share.toConfirm}`}
              </small>
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t-[length:var(--trait-fin)] border-dashed border-encre pt-1.5">{texts.share.sum(formatAmount(option.sum?.amount_cents ?? 0), sharedCount)}</p>
    </>
  )
}

/** Les deux curseurs d'« Autre », par place, liés : ils font toujours 100. Au clavier, les flèches avancent d'un pour cent. */
function Sliders({ places, first, onChange }: { places: Seat[]; first: number; onChange: (first: number) => void }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      {places.map((place, index) => {
        const percent = index === 0 ? first : 100 - first
        return (
          <div key={place.id} className="flex flex-col gap-1">
            <div className="flex justify-between gap-2 text-libelle font-extrabold">
              <label htmlFor={`${id}-${place.id}`}>{place.is_me ? texts.share.mine : texts.share.theirs(place.display_name ?? budget.partnerWithoutName)}</label>
              <span aria-hidden="true">{texts.share.percent(percent)}</span>
            </div>
            <input
              id={`${id}-${place.id}`}
              type="range"
              min={0}
              max={100}
              step={1}
              value={percent}
              aria-valuetext={texts.share.percent(percent)}
              onChange={(event) => onChange(index === 0 ? Number(event.target.value) : 100 - Number(event.target.value))}
              className="h-11 w-full cursor-pointer accent-encre"
            />
          </div>
        )
      })}
    </div>
  )
}
