import { useId, type CSSProperties } from 'react'
import type { Seat, ShareOption, ShareRule } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup } from '../../textes/budget-setup'
import { Button } from '../../ui/Button'
import { classes } from '../../ui/classes'
import { toneAmong, type MemberTone } from '../../ui/memberTone'
import { formatAmount } from '../amount'
import { Choices } from './Choices'
import { partOf, type ShareChoice } from './useShareChoice'

// Ce que la carte du partage (§ 5.4) montre, à la pose du budget comme dans ses réglages (§ 12).
const texts = budgetSetup.share
const RULES: ShareRule[] = ['income', 'half', 'custom']
// Les classes écrites en entier : Tailwind ne génère que celles qu'il lit dans le code.
const BACKGROUNDS: Record<MemberTone, string> = { jaune: 'bg-jaune', menthe: 'bg-menthe', ciel: 'bg-ciel', rose: 'bg-rose', orange: 'bg-orange', lilas: 'bg-lilas' }

const bySlot = (places: Seat[]) => places.toSorted((first, second) => first.slot - second.slot)

/** Les trois règles ; « Selon les revenus » seulement quand un revenu est dit (B4). */
export function RuleChoices({ choice, hiddenLegend = false }: { choice: ShareChoice; hiddenLegend?: boolean }) {
  const name = useId()
  return (
    <Choices
      legend={texts.rules.name}
      hiddenLegend={hiddenLegend}
      name={name}
      options={RULES.filter((option) => option !== 'income' || choice.incomeAvailable).map((value) => ({ value, text: texts.rules[value] }))}
      value={choice.rule}
      onChange={choice.pick}
    />
  )
}

/**
 * Les parts de la règle choisie, telles que l'API les rend : le calcul en cours, sa panne, ou la barre et ce que chacun verse.
 * `toConfirm` : dire la part que l'autre n'a pas encore acceptée (§ 12.1).
 */
export function Parts({ places, choice, toConfirm, sharedCount }: { places: Seat[]; choice: ShareChoice; toConfirm: boolean; sharedCount: number }) {
  if (choice.failed) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p>{texts.failed}</p>
        <Button variant="jaune" size="petit" onClick={choice.retry}>
          {texts.retry}
        </Button>
      </div>
    )
  }
  if (choice.calculating && choice.rule !== null) return <p className="text-gris">{texts.calculating}</p>
  return choice.shown ? <Bar places={bySlot(places)} option={choice.shown} toConfirm={toConfirm} sharedCount={sharedCount} /> : null
}

/**
 * La barre partagée aux couleurs de chacun au foyer (le texte dit les montants : elle ne fait que les montrer), puis une ligne par
 * place, et la somme.
 */
function Bar({ places, option, toConfirm, sharedCount }: { places: Seat[]; option: ShareOption; toConfirm: boolean; sharedCount: number }) {
  const taken = places.map((place) => place.color_slot)
  const lines = places.flatMap((place) => {
    const part = partOf(option, place)
    return part ? [{ place, part, color: BACKGROUNDS[toneAmong(place.color_slot, taken)] }] : []
  })
  return (
    <>
      <div aria-hidden="true" className="flex h-4 overflow-hidden rounded-full border-[length:var(--trait-fin)] border-encre">
        {lines.map(({ place, part, color }) => (
          <i key={place.id} className={classes('basis-0', color)} style={{ flexGrow: part.share.amount_cents }} />
        ))}
      </div>
      <ul aria-label={texts.parts} className="flex flex-col gap-1.5">
        {lines.map(({ place, part, color }) => (
          <li key={place.id} className="flex items-baseline gap-2">
            <i aria-hidden="true" className={classes('size-3 shrink-0 self-center rounded-full border-[length:var(--trait-fin)] border-encre', color)} />
            <span className="min-w-0 flex-auto">{place.display_name === null ? texts.youPay : texts.pays(place.display_name)}</span>{' '}
            <span className="text-right">
              <b className="titre font-semibold whitespace-nowrap">{formatAmount(part.share.amount_cents)}</b>{' '}
              <small className="text-note text-gris">
                {part.effort_percent === null ? texts.noIncome : texts.effort(part.effort_percent)}
                {toConfirm && !place.is_me && !place.share_accepted && `, ${texts.toConfirm}`}
              </small>
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t-[length:var(--trait-fin)] border-dashed border-encre pt-1.5">{texts.sum(formatAmount(option.sum?.amount_cents ?? 0), sharedCount)}</p>
    </>
  )
}

/** Les deux curseurs d'« Autre », par place, liés : ils font toujours 100. Au clavier, les flèches avancent d'un pour cent. */
export function Sliders({ places, first, onChange }: { places: Seat[]; first: number; onChange: (first: number) => void }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      {bySlot(places).map((place, index) => {
        const percent = index === 0 ? first : 100 - first
        return (
          <div key={place.id} className="flex flex-col gap-1">
            <div className="flex justify-between gap-2 text-libelle font-extrabold">
              <label htmlFor={`${id}-${place.id}`}>{place.is_me ? texts.mine : texts.theirs(place.display_name ?? budget.partnerWithoutName)}</label>
              <span aria-hidden="true">{texts.percent(percent)}</span>
            </div>
            {/* La glissière du curseur du système (`Slider`) : la piste native de WebKit sur iPhone est d'un gris presque invisible. */}
            <div className="curseur-glissiere" style={{ '--part': String(percent / 100) } as CSSProperties}>
              <span className="curseur-piste" aria-hidden="true">
                <i />
              </span>
              <input
                id={`${id}-${place.id}`}
                type="range"
                min={0}
                max={100}
                step={1}
                value={percent}
                aria-valuetext={texts.percent(percent)}
                onChange={(event) => onChange(index === 0 ? Number(event.target.value) : 100 - Number(event.target.value))}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}
