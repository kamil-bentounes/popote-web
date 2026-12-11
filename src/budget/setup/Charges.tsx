import { useEffect, useId, useRef, useState } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import { useCatalog, type Catalog, type CatalogTheme, type Charge, type Setup } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Avatar } from '../../ui/Avatar'
import { Block } from '../../ui/Block'
import { Button } from '../../ui/Button'
import { classes } from '../../ui/classes'
import { Coche } from '../../ui/icones'
import { formatAmount } from '../amount'
import { ChargeLine, type Opened } from './ChargeLine'
import { pillsOf } from './pills'
import { ThemeRail } from './ThemeRail'
import { STEP } from './useDraftWrites'
import { send, type DraftWrites } from './send'
import { WriteLine } from './WriteLine'

/**
 * La deuxième étape (spec du monde Budget, § 5.2) : la rangée des thèmes, la carte du thème montré et les deux compteurs. Le thème
 * montré est celui du brouillon, ou un thème passé où l'on est revenu (`shown`, tenu par l'écran) : y revenir n'écrit rien.
 */
export function Charges({
  setup,
  writes,
  shown,
  onShow,
  countedAt,
  counting,
}: {
  setup: Setup
  writes: DraftWrites
  shown: number
  /** Montre un thème ; `null` : celui où en est le brouillon. */
  onShow: (theme: number | null) => void
  /** L'heure de la dernière lecture du brouillon, et si une relecture est en cours : les compteurs datent de là. */
  countedAt: number
  counting: boolean
}) {
  const { data: catalog } = useCatalog()
  // Le focus va au titre d'un thème qu'on vient d'ouvrir, pas à celui de l'arrivée sur l'écran.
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
  const current = setup.theme === null ? last : setup.theme
  const theme = catalog.themes.find((other) => other.number === shown)

  // Le bouton de la carte : sur un thème passé, il mène au suivant sans rien écrire ; sur celui du brouillon, il l'avance.
  const next = () => {
    if (shown < current) return onShow(shown + 1 >= current ? null : shown + 1)
    if (setup.theme === null) return
    send(writes, { kind: 'step', step: 'charges', theme: setup.theme < last ? setup.theme + 1 : null, key: nouvelleCle() }, true)
  }

  return (
    <>
      <ThemeRail themes={catalog.themes} current={setup.theme} shown={shown} onShow={(number) => onShow(number === current ? null : number)} />
      {theme && <ThemeCard key={theme.number} theme={theme} catalog={catalog} setup={setup} writes={writes} onNext={next} focusHeading={moved} />}
      <Totals setup={setup} stale={!counting && writes.chargesChangedAt > countedAt} />
    </>
  )
}

type OpenKey = { kind: 'new'; code: string } | { kind: 'edit'; id: string }

function ThemeCard({
  theme,
  catalog,
  setup,
  writes,
  onNext,
  focusHeading,
}: {
  theme: CatalogTheme
  catalog: Catalog
  setup: Setup
  writes: DraftWrites
  onNext: () => void
  focusHeading: boolean
}) {
  const headingId = useId()
  const lineId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const cardRef = useRef<HTMLElement>(null)
  const [open, setOpen] = useState<OpenKey | null>(null)
  // Une écriture notée ferme la ligne et rend le focus à sa pastille, une fois posée à l'écran.
  const focusTo = useRef<string | null>(null)
  // Un brouillon rechargé (l'autre a changé le budget) ferme la ligne : elle montrait ce qui n'est plus.
  const [openedAt, setOpenedAt] = useState(writes.reloads)
  if (openedAt !== writes.reloads) {
    setOpenedAt(writes.reloads)
    setOpen(null)
  }

  useEffect(() => {
    if (focusHeading) headingRef.current?.focus()
  }, [focusHeading])
  useEffect(() => {
    const target = focusTo.current
    if (target === null) return
    const pill = [...(cardRef.current?.querySelectorAll<HTMLElement>('[data-pill]') ?? [])].find((element) => element.dataset.pill === target)
    focusTo.current = null
    // Une charge retirée sans pastille à rendre (hors catalogue, ou sa jumelle reste) : le focus revient au titre du thème.
    ;(pill ?? headingRef.current)?.focus()
  })

  const pills = pillsOf(theme, setup.charges)
  const opened: Opened | undefined = (() => {
    if (open?.kind === 'new') {
      const pastille = theme.pastilles.find((other) => other.code === open.code)
      if (pastille === undefined) return undefined
      const credit = pastille.credit_code && { code: pastille.credit_code, label: labelOf(catalog, pastille.credit_code) ?? texts.line.loan.credit }
      return { kind: 'new', pastille, credit: credit || null }
    }
    const charge = open && setup.charges.find((other) => other.id === open.id)
    return charge ? { kind: 'edit', charge } : undefined
  })()
  // Notée plus tard, une écriture ne ferme que sa ligne : si l'on en a ouvert une autre entre-temps, elle reste ouverte.
  const openNow = useRef(open)
  useEffect(() => {
    openNow.current = open
  })
  const done = (line: OpenKey, fallback: string) => (charge: string | undefined) => {
    if (JSON.stringify(openNow.current) !== JSON.stringify(line)) return
    focusTo.current = charge ?? fallback
    setOpen(null)
  }
  const checked = pills.filter((pill) => 'charge' in pill)
  const buttonText = checked.some((pill) => !pill.elsewhere) ? texts.card.thatsAll : checked.length > 0 ? texts.card.nothingElse : texts.card.nothingHere
  // Retirée, une charge rend le focus à sa pastille redevenue vide (celle du catalogue où elle était montrée).
  const emptyPill = (charge: Charge) => `pill:${checked.find((pill) => pill.charge.id === charge.id)?.pastille?.code ?? charge.code}`

  return (
    <section ref={cardRef} aria-labelledby={headingId} className="bloc px-3 pt-2.5 pb-3">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className="titre text-titre-s leading-tight">
          {theme.label}
        </h2>
        <Button variant="blanc" size="petit" onClick={onNext}>
          {buttonText}
        </Button>
      </div>
      <ul className="flex flex-wrap gap-1.75">
        {pills.map((pill) => {
          const key = 'charge' in pill ? pill.charge.id : `pill:${pill.pastille.code}`
          const isOpen = 'charge' in pill ? open?.kind === 'edit' && open.id === pill.charge.id : open?.kind === 'new' && open.code === pill.pastille.code
          const toggle = () => setOpen(isOpen ? null : 'charge' in pill ? { kind: 'edit', id: pill.charge.id } : { kind: 'new', code: pill.pastille.code })
          return (
            <li key={key} className="max-w-full">
              {'charge' in pill ? (
                <CheckedPill
                  charge={pill.charge}
                  setup={setup}
                  elsewhere={pill.elsewhere ? { theme: catalog.themes.find((other) => other.number === pill.charge.theme)?.label ?? null } : null}
                  pill={key}
                  expanded={isOpen}
                  controls={lineId}
                  onClick={toggle}
                />
              ) : (
                <button type="button" data-pill={key} aria-expanded={isOpen} aria-controls={isOpen ? lineId : undefined} onClick={toggle} className={classes(PILL, 'bg-papier')}>
                  {pill.pastille.label}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {opened && (
        <div id={lineId}>
          <ChargeLine
            key={open?.kind === 'new' ? `new:${open.code}` : open?.id}
            opened={opened}
            theme={theme.number}
            setup={setup}
            writes={writes}
            onDone={done(open as OpenKey, opened.kind === 'new' ? `pill:${opened.pastille.code}` : emptyPill(opened.charge))}
          />
        </div>
      )}
      <WriteLine writes={writes} failure={writes.failureOf(STEP)} pending={writes.pending && opened === undefined} />
    </section>
  )
}

const PILL =
  'lien inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-[13px] border-[length:var(--trait-fin)] border-encre px-2.75 text-left text-pastille font-extrabold text-encre no-underline'

function whoseOf(charge: Charge, setup: Setup) {
  if (charge.scope === 'shared') return { whose: texts.pill.shared, seats: setup.places }
  const seat = setup.places.find((place) => place.id === charge.owner_seat_id)
  if (seat?.is_me) return { whose: texts.pill.mine, seats: [seat] }
  return { whose: texts.pill.theirs(seat?.display_name ?? budget.partnerWithoutName), seats: seat ? [seat] : [] }
}

/** Une charge dite : son nom, son montant par période, à qui. Un lecteur d'écran l'entend d'une traite, « cochée » (ou « déjà dite dans … », en pointillés) à la fin. */
function CheckedPill({
  charge,
  setup,
  elsewhere,
  pill,
  expanded,
  controls,
  onClick,
}: {
  charge: Charge
  setup: Setup
  /** Dite dans un autre thème : en pointillés, le nom dit lequel. */
  elsewhere: { theme: string | null } | null
  pill: string
  expanded: boolean
  controls: string
  onClick: () => void
}) {
  const amount = `${formatAmount(charge.amount.amount_cents)}${texts.pill.per[charge.period]}`
  const { whose, seats } = whoseOf(charge, setup)
  return (
    <button
      type="button"
      data-pill={pill}
      aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}
      onClick={onClick}
      className={classes(PILL, 'flex-wrap bg-menthe-pale py-1 pr-1.5 pl-2.25', elsewhere !== null && 'border-dashed')}
    >
      <Coche className="size-4 shrink-0" />
      <span className="min-w-0 break-words">{charge.label}</span>{' '}
      <span className="titre font-semibold whitespace-nowrap">{amount}</span>
      <span className="sr-seul">{elsewhere ? texts.pill.elsewhere(whose, elsewhere.theme) : texts.pill.checked(whose)}</span>
      {/* Le nom vient du contenu (WCAG 2.5.3) et dit déjà à qui elle est : les initiales ne sont que le dessin. */}
      <span aria-hidden="true" className="flex">
        {seats.map((seat) => {
          const name = seat.display_name ?? (seat.is_me ? texts.incomes.you : budget.partnerWithoutName)
          return (
            <Avatar
              key={seat.id}
              name={name}
              letter={name.charAt(0).toUpperCase()}
              tone={seat.is_me ? 'jaune' : 'menthe'}
              className="size-5.5 rounded-[8px] border-2 text-[0.72rem] shadow-none not-first:-ml-1.5"
            />
          )
        })}
      </span>
    </button>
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

const labelOf = (catalog: Catalog, code: string) => catalog.themes.flatMap((theme) => theme.pastilles).find((pastille) => pastille.code === code)?.label
