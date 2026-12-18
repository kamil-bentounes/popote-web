import { useEffect, useId, useRef, useState } from 'react'
import type { Catalog, CatalogPill, Charge, Setup } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Avatar } from '../../ui/Avatar'
import { Button } from '../../ui/Button'
import { classes } from '../../ui/classes'
import { Coche } from '../../ui/icones'
import { toneAmong } from '../../ui/memberTone'
import { formatAmount } from '../amount'
import { ChargeLine, type LineHandle, type LoanCodes, type Opened } from './ChargeLine'
import { checkedOf, type Pill } from './pills'
import type { DraftWrites } from './send'
import { STEP } from './useDraftWrites'
import { WriteLine } from './WriteLine'

type OpenKey = { kind: 'new'; code: string } | { kind: 'edit'; id: string }

/**
 * Une carte de pastilles : celle d'un thème, des oublis, ou des charges d'une personne (les réglages). Chaque pastille vide dit dans
 * quel thème sa charge se range ; chaque pastille cochée se rouvre pour corriger sa charge, la donner à quelqu'un d'autre ou la retirer.
 */
export function ThemeCard({
  label,
  level = 'h2',
  pastilles,
  pills,
  empty,
  next,
  catalog,
  setup,
  writes,
  focusHeading,
  onNoted,
}: {
  label: string
  /** Le titre de la carte : un `h3` quand elle est rangée sous un autre titre. */
  level?: 'h2' | 'h3'
  pastilles: readonly { pastille: CatalogPill; theme: number }[]
  pills: readonly Pill[]
  /** Ce que dit une carte sans pastille. */
  empty?: string
  /** Le bouton de la carte, qui mène plus loin (« C'est tout », « Rien ici »). */
  next?: { text: string; onClick: () => void }
  catalog: Catalog
  setup: Setup
  writes: DraftWrites
  focusHeading: boolean
  /** Une écriture de la carte est notée : la charge posée ou corrigée, rien après un retrait. */
  onNoted?: (charge: string | undefined) => void
}) {
  const Heading = level
  const headingId = useId()
  const lineId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const cardRef = useRef<HTMLElement>(null)
  const lineRef = useRef<LineHandle>(null)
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

  const checked = checkedOf(pills)
  const opened: Opened | undefined = (() => {
    if (open?.kind === 'new') {
      const placed = pastilles.find((other) => other.pastille.code === open.code)
      if (placed === undefined) return undefined
      const { pastille, theme } = placed
      return { kind: 'new', pastille, theme, credit: loanOf(catalog, pastille) }
    }
    const pill = open && checked.find((other) => other.charge.id === open.id)
    if (!pill) return undefined
    // Dite dans un autre thème, la charge y reste : rouverte ici, elle ne redemande pas « loyer, ou crédit ? », et une autre se pose là-bas.
    const here = pill.pastille === null || pill.elsewhere ? null : pill.pastille
    return {
      kind: 'edit',
      charge: pill.charge,
      credit: here === null ? null : loanOf(catalog, here),
      pastille: here !== null && pastilles.some((placed) => placed.pastille.code === here.code) ? here : null,
    }
  })()
  // Notée plus tard, une écriture ne ferme que sa ligne : si l'on en a ouvert une autre entre-temps, elle reste ouverte.
  const openNow = useRef(open)
  useEffect(() => {
    openNow.current = open
  })
  const done = (line: OpenKey, fallback: string) => (charge: string | undefined) => {
    onNoted?.(charge)
    if (JSON.stringify(openNow.current) !== JSON.stringify(line)) return
    focusTo.current = charge ?? fallback
    setOpen(null)
  }
  // Retirée, une charge rend le focus à sa pastille redevenue vide (celle du catalogue où elle était montrée).
  const emptyPill = (charge: Charge) => `pill:${checked.find((pill) => pill.charge.id === charge.id)?.pastille?.code ?? charge.code}`

  return (
    <section ref={cardRef} aria-labelledby={headingId} className="bloc px-3 pt-2.5 pb-3">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <Heading id={headingId} ref={headingRef} tabIndex={-1} className="titre text-titre-s leading-tight">
          {label}
        </Heading>
        {/* Une saisie de la ligne ouverte, pas encore notée, se garde avant de passer plus loin : sinon elle se perdrait sans un mot. */}
        {next && (
          <Button
            variant="blanc"
            size="petit"
            onClick={() => {
              if (!lineRef.current?.keep()) next.onClick()
            }}
          >
            {next.text}
          </Button>
        )}
      </div>
      {pills.length === 0 && empty !== undefined && <p className="text-note text-gris">{empty}</p>}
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
            ref={lineRef}
            key={open?.kind === 'new' ? `new:${open.code}` : open?.id}
            opened={opened}
            setup={setup}
            writes={writes}
            onDone={done(open as OpenKey, opened.kind === 'new' ? `pill:${opened.pastille.code}` : emptyPill(opened.charge))}
            onAnother={() => {
              if (opened.kind === 'edit' && opened.pastille) setOpen({ kind: 'new', code: opened.pastille.code })
            }}
          />
        </div>
      )}
      {/* L'écriture de la carte elle-même est celle de son bouton : l'étape du brouillon. */}
      {next && <WriteLine writes={writes} failure={writes.failureOf(STEP)} pending={writes.pending && opened === undefined} />}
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

/** Une charge dite : son nom, ce qu'elle pèse par mois (sa période d'origine est au récapitulatif), à qui. Un lecteur d'écran l'entend d'une traite, « cochée » (ou « déjà dite dans … », en pointillés) à la fin. */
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
  const amount = formatAmount(charge.monthly.amount_cents)
  const { whose, seats } = whoseOf(charge, setup)
  const taken = setup.places.map((place) => place.color_slot)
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
              tone={toneAmong(seat.color_slot, taken)}
              className="size-5.5 rounded-[8px] border-2 text-[0.72rem] shadow-none not-first:-ml-1.5"
            />
          )
        })}
      </span>
    </button>
  )
}

const labelOf = (catalog: Catalog, code: string) => catalog.themes.flatMap((theme) => theme.pastilles).find((pastille) => pastille.code === code)?.label
const loanOf = (catalog: Catalog, pastille: CatalogPill): LoanCodes | null =>
  pastille.credit_code ? { code: pastille.credit_code, label: labelOf(catalog, pastille.credit_code) ?? texts.line.loan.credit, rent: pastille.code } : null
