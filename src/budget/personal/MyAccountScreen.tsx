import { Link, Navigate } from '@tanstack/react-router'
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useBudget, type BudgetState } from '../../api/ressources/budget'
import { usePersonalOverview, type PersonalOperation, type PersonalOverview } from '../../api/ressources/budget-personal'
import { useCatalog, useSetup, type Catalog } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { operations } from '../../textes/budget-operations'
import { budgetPersonal as texts } from '../../textes/budget-personal'
import { Block } from '../../ui/Block'
import { Bubble } from '../../ui/Bubble'
import { Fleche } from '../../ui/icones'
import { Ground } from '../../ui/Ground'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Sun } from '../../ui/Sun'
import { toneAmong, type MemberTone } from '../../ui/memberTone'
import { useWideScreen } from '../../ui/useWideScreen'
import { formatAmount, formatSignedAmount } from '../amount'
import { BudgetColumn } from '../BudgetColumn'
import { formatOperationDay } from '../calendar'
import { SignedAmount } from '../operations/OperationRow'
import { CorrectHint, HolderAvatar, OperationLabel, OperationsTable, type Holder } from '../operations/OperationsTable'
import { nameOf } from '../phrases'
import { PostRow } from '../Posts'
import { StrongPhrase } from '../StrongPhrase'

type Owner = 'mine' | 'partner'

/** Les comptes branchés, le mien d'abord : un onglet par compte, aucun pour une place sans compte perso. */
function ownersOf(personal: BudgetState['personal']): Owner[] {
  return [...(personal.mine.connected ? (['mine'] as const) : []), ...(personal.partner.connected ? (['partner'] as const) : [])]
}

/**
 * « Mon compte » (spec du monde Budget, § 8.1) : le mois perso de chacun, en onglets, celui de l'autre en lecture seule. Tout vient
 * de l'API, qui calcule chaque montant ; l'écran ne fait que les écrire. Sans compte perso branché, il n'existe pas : il mène à
 * l'écran Budget.
 */
export function MyAccountScreen() {
  const { data: state } = useBudget()
  const { data: setup } = useSetup()
  const [chosen, setChosen] = useState<Owner | null>(null)
  const wide = useWideScreen()
  if (state && !state.personal.any_connected) return <Navigate to="/budget" replace />
  const owners = state ? ownersOf(state.personal) : []
  // Un compte débranché entre deux lectures emporte son onglet : l'écran revient au premier qui reste.
  const selected = chosen !== null && owners.includes(chosen) ? chosen : owners[0]
  const seat = selected && setup?.places.find((place) => place.is_me === (selected === 'mine'))
  const partner = setup?.places.find((place) => !place.is_me)?.display_name ?? budget.partnerWithoutName
  const phrase = seat ? (selected === 'mine' ? texts.bubble : texts.partnerBubble(partner)) : null
  const month = seat && <Month key={seat.id} seatId={seat.id} tone={toneAmong(seat.color_slot, setup?.places.map((place) => place.color_slot) ?? [])} wide={wide} />
  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun />
      <Ground className="top-57.5" />
      <BudgetColumn wide>
        <header className="flex items-center gap-2 px-4 pt-4">
          <Link to="/budget" aria-label={texts.backToBudget} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{state && !state.personal.mine.connected ? texts.partnerHeading(nameOf(state.partner)) : texts.heading}</h1>
        </header>
        <div className="flex min-h-30 items-center gap-2 px-4 pt-2">
          <Pot etat="repos" className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {phrase ? <StrongPhrase phrase={phrase} /> : texts.loading}
          </Bubble>
        </div>
        <div className="flex flex-col gap-2.25 px-4 pt-3 pb-6">
          {selected && month ? (
            // Un seul compte branché : le titre dit déjà à qui il est, un onglet seul aurait l'air d'un bouton qui ne fait rien.
            owners.length > 1 ? (
              <OwnerTabs owners={owners} selected={selected} partner={partner} onSelect={setChosen}>
                {month}
              </OwnerTabs>
            ) : (
              month
            )
          ) : (
            <div aria-hidden="true" className="squelette h-48" />
          )}
        </div>
      </BudgetColumn>
    </Screen>
  )
}

/** Les flèches passent à l'onglet d'à côté, en boucle ; Début et Fin, au premier et au dernier (motif d'onglets WAI-ARIA). */
const STEPS: Partial<Record<string, (index: number, count: number) => number>> = {
  ArrowRight: (index) => index + 1,
  ArrowLeft: (index) => index - 1,
  Home: () => 0,
  End: (_index, count) => count - 1,
}

interface OwnerTabsProps {
  owners: Owner[]
  selected: Owner
  partner: string
  onSelect: (owner: Owner) => void
  children: ReactNode
}

/** « Moi » et le prénom de l'autre : un seul onglet dans l'ordre du clavier, celui qui est choisi. */
function OwnerTabs({ owners, selected, partner, onSelect, children }: OwnerTabsProps) {
  const prefix = useId()
  const tabId = (owner: Owner) => `${prefix}-${owner}`
  const panelId = `${prefix}-panel`
  const move = (event: KeyboardEvent) => {
    const step = STEPS[event.key]
    if (step === undefined) return
    event.preventDefault()
    const count = owners.length
    const owner = owners[(step(owners.indexOf(selected), count) + count) % count] ?? selected
    onSelect(owner)
    document.getElementById(tabId(owner))?.focus()
  }
  return (
    <>
      <div role="tablist" aria-label={texts.owners} className="flex overflow-hidden rounded-champ border-[length:var(--trait)] border-encre bg-papier shadow-dur-petit">
        {owners.map((owner) => (
          <button
            key={owner}
            type="button"
            role="tab"
            id={tabId(owner)}
            aria-selected={owner === selected}
            aria-controls={panelId}
            tabIndex={owner === selected ? 0 : -1}
            onClick={() => onSelect(owner)}
            onKeyDown={move}
            className="flex h-11.5 min-w-0 flex-auto items-center justify-center px-2 font-titre text-effet whitespace-nowrap text-encre focus-visible:outline-4 focus-visible:-outline-offset-4 focus-visible:outline-encre aria-selected:bg-jaune [&+&]:border-l-[length:var(--trait-fin)] [&+&]:border-encre"
          >
            {owner === 'mine' ? texts.me : partner}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={tabId(selected)} className="flex flex-col gap-2.25">
        {children}
      </div>
    </>
  )
}

/**
 * Le mois perso d'une place : par thème, les charges fixes attendues, « Pas prévu », puis les dernières opérations, en tableau sur PC
 * (§ 14). `tone` : la couleur de membre de la place, celle de l'avatar chez l'autre.
 */
function Month({ seatId, tone, wide }: { seatId: string; tone: MemberTone; wide: boolean }) {
  const { data: overview } = usePersonalOverview(seatId)
  const hintId = useId()
  const { data: catalog } = useCatalog()
  if (overview === undefined || catalog === undefined) return <div aria-hidden="true" className="squelette h-48" />
  // L'avatar du titulaire ne se pose que chez l'autre : sur mon propre compte, il ne dirait rien.
  const holder = overview.owner.is_me ? null : { name: overview.owner.first_name ?? budget.partnerWithoutName, tone }
  // Mes opérations se rangent dans « À ranger » : chaque étiquette y mène ; celles de l'autre se lisent seulement.
  const hint = overview.owner.is_me ? hintId : undefined
  return (
    <>
      {overview.themes.length > 0 && <Themes themes={overview.themes} catalog={catalog} />}
      {overview.expected_fixed.length > 0 && (
        <Section heading={texts.expected}>
          <ul>
            {overview.expected_fixed.map((charge) => (
              <li key={charge.charge_id} className="flex items-baseline justify-between gap-2 py-1 text-effet">
                <span>{charge.name}</span>{' '}
                <span className="titre whitespace-nowrap">
                  {formatAmount(charge.amount.amount_cents)}
                  {texts.per[charge.period]}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {overview.unplanned.count > 0 && (
        <Section heading={texts.unplanned}>
          <p className="flex items-baseline justify-between gap-2 text-effet">
            <span>{texts.unplannedCount(overview.unplanned.count)}</span>{' '}
            <UnplannedTotal cents={overview.unplanned.total.amount_cents} />
          </p>
        </Section>
      )}
      <Section heading={operations.latestHeading}>
        {overview.latest_operations.length === 0 ? (
          <p className="text-note texte-doux">{operations.noOperation}</p>
        ) : wide ? (
          <OperationsTable operations={overview.latest_operations} month={overview.month} holder={holder} correctable={overview.owner.is_me} />
        ) : (
          <>
            <ul>
              {overview.latest_operations.map((operation) => (
                <OperationLine key={operation.id} operation={operation} month={overview.month} holder={holder} hint={hint} />
              ))}
            </ul>
            {hint !== undefined && <CorrectHint id={hint} />}
          </>
        )}
      </Section>
    </>
  )
}

function Themes({ themes, catalog }: { themes: PersonalOverview['themes']; catalog: Catalog }) {
  return (
    <Section heading={texts.themes}>
      <ul>
        {themes.map((theme) => {
          const label = catalog.themes.find((known) => known.number === theme.theme)?.label ?? operations.label.unnamed
          return (
            <PostRow
              key={theme.theme}
              label={label}
              spent={theme.spent}
              planned={theme.planned}
              // L'API dit zéro en deçà du prévu ; la ligne du poste attend « rien » pour se taire.
              overBy={theme.over_by.amount_cents > 0 ? theme.over_by : null}
              remaining={theme.remaining}
            />
          )
        })}
      </ul>
    </Section>
  )
}

/**
 * Une opération, en lecture : le libellé de la banque tel quel (du texte, jamais du HTML), le montant signé, le jour, « estimé »,
 * l'étiquette et sa coche. Le rangement se fait dans « À ranger » (§ 8.1) : avec `hint`, l'étiquette y mène.
 */
function OperationLine({
  operation,
  month,
  holder,
  hint,
}: {
  operation: PersonalOperation
  month: string
  holder: Holder | null
  hint: string | undefined
}) {
  return (
    <li className="flex gap-2 border-t-[2.5px] border-filet py-2.25 first:border-t-0">
      {holder !== null && <HolderAvatar holder={holder} />}
      <div className="min-w-0 flex-auto">
        <div className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-pastille font-extrabold tracking-wide texte-doux">{operation.bank_label}</span>{' '}
          {/* Le contrat signe le montant ; le sens le redit, et c'est lui qui s'écrit. */}
          <SignedAmount cents={Math.abs(operation.amount.amount_cents)} direction={operation.direction} />
        </div>{' '}
        <div className="mt-1.25 flex items-center gap-1.5">
          <span className="mr-auto text-pastille texte-doux">{formatOperationDay(operation.date, operation.counted_month, month)}</span>{' '}
          <OperationLabel operation={operation} hint={hint} holder={holder} />
        </div>
      </div>
    </li>
  )
}

/**
 * Le total de « Pas prévu », dépenses moins rentrées (positif : dépensé). Plus reçu que dépensé, il s'écrit dans le sens de la liste
 * juste dessous, « +15,04 € » et « reçu » au lecteur d'écran : « −15,04 € » se lirait comme une dépense.
 */
function UnplannedTotal({ cents }: { cents: number }) {
  if (cents >= 0) return <span className="titre whitespace-nowrap">{formatAmount(cents)}</span>
  const written = formatSignedAmount(-cents, 'credit')
  return (
    <span className="titre whitespace-nowrap">
      <span aria-hidden="true">{written}</span> <span className="sr-seul">{operations.received(written.slice(1))}</span>
    </span>
  )
}

function Section({ heading, children }: { heading: string; children: ReactNode }) {
  const headingId = useId()
  return (
    <Block as="section" aria-labelledby={headingId} className="px-3.5 pt-2 pb-2.5">
      <h2 id={headingId} className="titre mb-1 text-libelle">
        {heading}
      </h2>
      {children}
    </Block>
  )
}
