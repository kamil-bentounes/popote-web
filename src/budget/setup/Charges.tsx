import { useState } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import { useCatalog, type Catalog, type CatalogPill, type Forgotten, type Setup } from '../../api/ressources/budget-setup'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Block } from '../../ui/Block'
import { formatAmount } from '../amount'
import { checkedOf, pillsOf, type Pill } from './pills'
import { send, type DraftWrites } from './send'
import { SummaryCheck } from './Summary'
import { ThemeCard } from './ThemeCard'
import { ThemeRail } from './ThemeRail'

/**
 * Ce que montre l'étape des charges : un thème, la carte des oublis une fois les sept passés, ou le récapitulatif qui la suit. Le
 * récapitulatif n'est pas une étape du brouillon : quitter l'écran ramène aux oublis.
 */
export type Shown = number | 'forgotten' | 'summary'

/**
 * La deuxième étape (spec du monde Budget, § 5.2, § 5.3) : la rangée des thèmes, la carte montrée et les deux compteurs. La carte
 * montrée est celle où en est le brouillon, ou un thème passé où l'on est revenu (`shown`, tenu par l'écran) : y revenir n'écrit rien.
 */
export function Charges({
  setup,
  writes,
  shown,
  onShow,
  countedAt,
  counting,
  onNoted,
  arrived,
}: {
  setup: Setup
  writes: DraftWrites
  shown: Shown
  /** Montre un thème, les oublis ou le récapitulatif ; `null` : la carte où en est le brouillon. */
  onShow: (shown: Shown | null) => void
  /** L'heure de la dernière lecture du brouillon, et si une relecture est en cours : les compteurs datent de là. */
  countedAt: number
  counting: boolean
  /** Un oubli est posé, corrigé (la charge) ou retiré (rien) : Popote dit ce qu'il pèse par mois. */
  onNoted: (charge: string | undefined) => void
  /** Les revenus viennent d'être notés, ici : leur champ est parti, la première carte prend le focus. */
  arrived: boolean
}) {
  const { data: catalog } = useCatalog()
  // Le focus va au titre d'un thème qu'on vient d'ouvrir ou de la carte où mènent les revenus notés, pas à celui d'un brouillon repris là.
  const [firstShown] = useState(shown)
  const [moved, setMoved] = useState(false)
  if (!moved && shown !== firstShown) setMoved(true)

  if (catalog === undefined)
    return (
      <Block className="p-4">
        <p className="text-note text-gris">{texts.card.loading}</p>
      </Block>
    )
  const last = catalog.themes.at(-1)?.number ?? 1
  // Où en est le brouillon : un thème, ou les oublis, juste après le dernier.
  const current = setup.theme ?? last + 1
  const theme = catalog.themes.find((other) => other.number === shown)

  // Le bouton d'un thème : sur un thème passé, il mène au suivant sans rien écrire ; sur celui du brouillon, il l'avance.
  const next = (number: number) => {
    if (number < current) return onShow(number + 1 >= current ? null : number + 1)
    send(writes, { kind: 'step', step: 'charges', theme: number < last ? number + 1 : null, key: nouvelleCle() }, true)
  }

  return (
    <>
      <ThemeRail themes={catalog.themes} current={setup.theme} shown={typeof shown === 'number' ? shown : null} onShow={(number) => onShow(number === setup.theme ? null : number)} />
      {shown === 'summary' ? (
        <SummaryCheck setup={setup} writes={writes} onChange={() => onShow(1)} />
      ) : shown === 'forgotten' ? (
        <ForgottenCard catalog={catalog} setup={setup} writes={writes} onNext={() => onShow('summary')} focusHeading={moved || arrived} onNoted={onNoted} />
      ) : (
        theme && (
          <ThemeCard
            key={theme.number}
            label={theme.label}
            pastilles={theme.pastilles.map((pastille) => ({ pastille, theme: theme.number }))}
            pills={pillsOf(theme, setup.charges)}
            next={{ text: themeButton(pillsOf(theme, setup.charges)), onClick: () => next(theme.number) }}
            catalog={catalog}
            setup={setup}
            writes={writes}
            focusHeading={moved || arrived}
          />
        )
      )}
      {shown !== 'summary' && <Totals setup={setup} stale={!counting && writes.chargesChangedAt > countedAt} />}
    </>
  )
}

function themeButton(pills: readonly Pill[]) {
  const checked = checkedOf(pills)
  return checked.some((pill) => !pill.elsewhere) ? texts.card.thatsAll : checked.length > 0 ? texts.card.nothingElse : texts.card.nothingHere
}

// Un oubli se pose comme une pastille du catalogue, dans le thème où l'API le range.
const asPastille = ({ code, label, period, nature }: Forgotten): CatalogPill => ({ code, label, period, nature, credit_code: null, also_in: [] })

/**
 * La carte « On oublie souvent » (§ 5.3) : les oublis que rend l'API, qui ne contiennent jamais une charge posée. Un oubli posé ici
 * quitte la liste de l'API mais reste dans la carte, coché, à sa place : on le voit, on le corrige ou on le retire comme ailleurs.
 */
function ForgottenCard({
  catalog,
  setup,
  writes,
  onNext,
  focusHeading,
  onNoted,
}: {
  catalog: Catalog
  setup: Setup
  writes: DraftWrites
  onNext: () => void
  focusHeading: boolean
  onNoted: (charge: string | undefined) => void
}) {
  const [offered] = useState(setup.forgotten)
  const forgotten = [...offered, ...setup.forgotten.filter((late) => !offered.some((first) => first.code === late.code))]
  const pastilles = forgotten.map((said) => ({ pastille: asPastille(said), theme: said.theme }))
  const pills = pastilles.flatMap(({ pastille }): Pill[] => {
    const said = setup.charges.filter((charge) => charge.code === pastille.code)
    return said.length > 0 ? said.map((charge) => ({ charge, pastille, elsewhere: false })) : [{ pastille }]
  })
  return (
    <ThemeCard
      label={texts.forgotten.heading}
      pastilles={pastilles}
      pills={pills}
      next={{ text: checkedOf(pills).length > 0 ? texts.card.thatsAll : texts.forgotten.nothing, onClick: onNext }}
      catalog={catalog}
      setup={setup}
      writes={writes}
      focusHeading={focusHeading}
      onNoted={onNoted}
    />
  )
}

/** Les deux compteurs (§ 5.2), par mois, tels que l'API les calcule. Une relecture ratée le dit : ils datent d'avant la charge. */
function Totals({ setup, stale }: { setup: Setup; stale: boolean }) {
  const me = setup.places.find((place) => place.is_me)
  const mine = setup.totals.seats.find((seat) => seat.seat_id === me?.id)?.own.amount_cents ?? 0
  return (
    <section aria-label={texts.totals.name} className="flex flex-wrap gap-2.5">
      {[
        { text: texts.totals.shared, cents: setup.totals.shared.amount_cents },
        { text: texts.totals.mine, cents: mine },
      ].map(({ text, cents }) => (
        <Block key={text} className="flex min-w-0 flex-1 flex-col px-3 py-1.75">
          <small className="text-note text-gris">{text}</small>{' '}
          <b className="titre text-titre-s leading-tight">{formatAmount(cents)}</b>{' '}
        </Block>
      ))}
      {stale && <p className="w-full px-1 text-note text-gris">{texts.totals.stale}</p>}
    </section>
  )
}
