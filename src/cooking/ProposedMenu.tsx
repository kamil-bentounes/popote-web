import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { ErreurApi } from '../api/erreurs'
import { useSession } from '../api/ressources/cooking'
import { SERVINGS_MAX } from '../api/ressources/recipes'
import {
  isComputing,
  menuMinutesOptions,
  type MenuItem,
  type MenuProposal,
  type MenuReason,
  type UnderstoodFilters,
} from '../api/ressources/menu-proposal'
import { formatAmount } from '../budget/amount'
import { StrongPhrase } from '../budget/StrongPhrase'
import { phraseDErreur } from '../etats/phrase-erreur'
import { formatDuration, formatQuantity } from '../recipes/format'
import { RecipePicture } from '../recipes/RecipePicture'
import { cooking, dayLimitReached } from '../textes/cooking'
import { kitchen } from '../textes/kitchen'
import { recipes as recipeTexts } from '../textes/recipes'
import { TALK_BAR_CLEARANCE } from '../today/popote-clearance'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Confetti } from '../ui/Confetti'
import { Minus, Plus } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Stamp } from '../ui/Stamp'
import { MenuTalkBar } from './MenuTalkBar'
import { useStepLimit } from './step-limit'
import { useProposedMenu, type PendingPress, type ProposalOutcome } from './useProposedMenu'

const texts = cooking.proposal

/** La pause qui laisse lire le tampon « Menu validé » avant l'étape suivante. */
const CELEBRATION_MS = 1200

// Le menu proposé n'a pas de recettes à mettre à côté : sur PC, il garde la colonne du téléphone, centrée.
const COLUMN = 'flex flex-col gap-4 min-[900px]:mx-auto min-[900px]:w-full min-[900px]:max-w-180'

// « − » et « + » : carrés, comme au menu choisi.
const STEP = 'w-11.5 px-0'

const focusLost = () => document.activeElement === null || document.activeElement === document.body

/**
 * Le menu que Popote propose (spec du monde Cuisiner, § 6.2) : une carte par recette, ses parts avec « − » et « + » et sa raison, le
 * résumé à trois chiffres, « Ça me va », « Autre menu » et « Changer » ; ce qu'on en dit, écrit ou au micro, dans sa barre
 * « Parle-moi ». « Je choisis » mène au menu choisi à la main, où « J'en propose » ramène.
 */
export function ProposedMenu({ id, saidRef }: { id: string; saidRef: Ref<HTMLParagraphElement> }) {
  const session = useSession(id)
  const menu = useProposedMenu(session)
  const { shown, outcome } = menu

  // « Changer » remplace la carte par une autre, rangée ailleurs ; « − » à une part la retire : le bouton touché part avec elle. Le
  // focus, perdu avec lui, va au « Changer » de la remplaçante, ou au « − » de la voisine (son « Changer » si « − » ne s'offre
  // plus) ; posé ailleurs entre-temps, il y reste.
  const fewerButtons = useRef(new Map<string, HTMLButtonElement>())
  const changeButtons = useRef(new Map<string, HTMLButtonElement>())
  const leaving = useRef<{ card: string; row: number; before: ReadonlySet<string> } | null>(null)
  const cards = shown.data?.proposal.menu
  useEffect(() => {
    const left = leaving.current
    if (left === null || cards === undefined || cards.some((item) => item.recipe_id === left.card)) return
    leaving.current = null
    if (!focusLost()) return
    const arrived = cards.find((item) => !left.before.has(item.recipe_id))
    if (arrived !== undefined) return changeButtons.current.get(arrived.recipe_id)?.focus()
    const neighbour = cards[left.row] ?? cards[left.row - 1]
    if (neighbour === undefined) return
    const fewer = fewerButtons.current.get(neighbour.recipe_id)
    ;(fewer === undefined || fewer.disabled ? changeButtons.current.get(neighbour.recipe_id) : fewer)?.focus()
  }, [cards])
  const fewerRef = (card: string) => (button: HTMLButtonElement | null) => {
    if (button === null) fewerButtons.current.delete(card)
    else fewerButtons.current.set(card, button)
  }
  const changeRef = (card: string) => (button: HTMLButtonElement | null) => {
    if (button === null) changeButtons.current.delete(card)
    else changeButtons.current.set(card, button)
  }

  if (shown.isPending) {
    return (
      <div className={COLUMN}>
        <Said ref={saidRef} worried={false}>{texts.loading}</Said>
      </div>
    )
  }
  if (shown.isError) {
    const nothing = shown.error instanceof ErreurApi && shown.error.code === 'plus_de_menu'
    return (
      <div className={COLUMN}>
        <Said ref={saidRef} worried>{nothing ? <StrongPhrase phrase={texts.nothing} /> : phraseDErreur(shown.error).phrase}</Said>
        <ToChosen />
      </div>
    )
  }

  const { proposal } = shown.data
  const confirmed = outcome?.kind === 'confirmed'
  let said: ReactNode = <Here proposal={proposal} />
  if (menu.pending?.kind === 'say') said = texts.reading
  else if (outcome !== null) said = <Outcome outcome={outcome} />
  const leaves = (card: string, row: number) => {
    leaving.current = { card, row, before: new Set(proposal.menu.map((item) => item.recipe_id)) }
  }
  const change = (card: string, row: number) => {
    leaves(card, row)
    menu.change(card)
  }
  const resize = (card: string, row: number, servings: number) => {
    if (servings < 1) leaves(card, row)
    menu.resize(card, servings)
  }
  // La barre de la coque part avec sa place : le menu réserve la sienne.
  return (
    <div className={classes(COLUMN, TALK_BAR_CLEARANCE)}>
      <Said ref={saidRef} worried={outcome?.kind === 'failed'}>{said}</Said>
      {confirmed && <Celebration onDone={menu.celebrated} />}
      {proposal.allergy_notice === 'unknown' && (
        <p className="text-note">
          <StrongPhrase phrase={texts.allergiesUnknown} />
        </p>
      )}
      <ul aria-label={texts.list} className="flex flex-col gap-2">
        {proposal.menu.map((item, row) => (
          <Card
            key={item.recipe_id}
            item={item}
            pending={menu.pending}
            alone={proposal.menu.length === 1}
            fewerRef={fewerRef(item.recipe_id)}
            changeRef={changeRef(item.recipe_id)}
            edits={
              confirmed
                ? undefined
                : { change: () => change(item.recipe_id, row), resize: (servings) => resize(item.recipe_id, row, servings) }
            }
          />
        ))}
      </ul>
      <Summary id={session.id} summary={proposal.summary} />
      {!confirmed && (
        <>
          <Button busy={menu.pending?.kind === 'confirm' || shown.isFetching} onClick={menu.confirm}>
            {texts.fine}
          </Button>
          <Button variant="blanc" busy={menu.pending?.kind === 'another'} onClick={menu.another}>
            {texts.another}
          </Button>
          <ToChosen />
        </>
      )}
      <MenuTalkBar say={menu.say} heard={menu.heard} />
    </div>
  )
}

function Said({ ref, worried, children }: { ref: Ref<HTMLParagraphElement>; worried: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-30 items-center gap-2">
      <Pot etat={worried ? 'inquiet' : 'repos'} className="size-24 shrink-0" />
      <Bubble ref={ref} tabIndex={-1} announce className="min-w-0 flex-auto text-texte">
        {children}
      </Bubble>
    </div>
  )
}

function Here({ proposal }: { proposal: MenuProposal }) {
  return <StrongPhrase phrase={proposal.reduced_to === null ? texts.here(proposal.all_freeze) : texts.reducedTo(proposal.reduced_to)} />
}

function Outcome({ outcome }: { outcome: ProposalOutcome }) {
  switch (outcome.kind) {
    case 'confirmed':
      return <StrongPhrase phrase={texts.validated} />
    case 'no_more':
      return texts.noMore
    case 'stale':
      return texts.stale
    case 'last_card':
      return texts.lastCard
    case 'understood':
      return <StrongPhrase phrase={texts.understood(understoodPhrase(outcome.filters))} />
    case 'not_understood':
      return texts.notUnderstood
    case 'too_many':
      return texts.tooMany
    case 'unreadable':
      return texts.unreadable
    case 'day_limit':
      return <StrongPhrase phrase={dayLimitReached} />
    case 'silence':
      return <StrongPhrase phrase={kitchen.voice.silence} />
    case 'unheard':
      return <StrongPhrase phrase={outcome.trouble === 'refused' ? texts.refused : texts.failed} />
    case 'failed':
      return phraseDErreur(outcome.error).phrase
  }
}

const understoodPhrase = (filters: UnderstoodFilters) => ({
  dishTypes: filters.exclude_dish_types,
  foods: filters.exclude_foods.map((food) => food.name),
  appliance: filters.want_appliance,
  duration: filters.max_minutes === null ? null : formatDuration(filters.max_minutes),
})

function ToChosen() {
  return (
    <Link from="/cuisiner/session/$id/menu" to="." search={{}} className="bouton bouton--blanc">
      {texts.choose}
    </Link>
  )
}

interface CardProps {
  item: MenuItem
  pending: PendingPress | null
  /** La seule carte du menu : « − » ne la retire pas. */
  alone: boolean
  /** « Changer », et ses parts à changer ; aucun une fois le menu validé. */
  edits: { change: () => void; resize: (servings: number) => void } | undefined
  fewerRef: Ref<HTMLButtonElement>
  changeRef: Ref<HTMLButtonElement>
}

/**
 * Une carte : la photo et le titre (ils ouvrent la fiche), ses parts, sa raison ; tant que le menu n'est pas validé, une part de moins
 * (à 0 la carte s'en va), une de plus (20 au plus) et « Changer » ; une limite atteinte dit pourquoi.
 */
function Card({ item, pending, alone, edits, fewerRef, changeRef }: CardProps) {
  const title = item.title ?? recipeTexts.untitled
  const reason = reasonOf(item.reason)
  const pendingHere = pending !== null && 'card' in pending && pending.card === item.recipe_id ? pending.kind : null
  const resizing = pendingHere === 'resize'
  const fewerOff = alone && item.servings <= 1
  const moreOff = item.servings >= SERVINGS_MAX
  const limit = edits === undefined ? null : moreOff ? cooking.menu.atMost(SERVINGS_MAX) : fewerOff ? texts.lastCard : null
  const steps = useStepLimit(limit)
  return (
    // Au téléphone, une colonne serrée entre la photo et « Changer » cassait le titre, les parts et la raison : le titre a la place à côté
    // de la photo, les boutons et la raison toute la largeur de la carte.
    <li className="bloc relative grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-3 py-2.5">
      {/* Le carré se pose sur son cadre : la photo, elle, prend toute la largeur qu'on lui donne. */}
      <div className="size-16">
        <RecipePicture
          recipe={{ id: item.recipe_id, title: item.title, image_id: item.image_id }}
          className="aspect-square rounded-petit border-[length:var(--trait)] border-encre text-titre-m"
        />
      </div>
      <Link
        to="/recettes/$id"
        params={{ id: item.recipe_id }}
        className="titre text-texte break-words after:absolute after:inset-0 after:content-['']"
      >
        {title}
      </Link>
      <div ref={steps.row} onFocus={steps.onFocus} className="col-span-2 flex flex-wrap items-center gap-2">
        {edits !== undefined && (
          <Button
            size="petit"
            variant="blanc"
            ref={fewerRef}
            className={classes(STEP, 'relative z-10')}
            aria-label={cooking.menu.fewer(title)}
            aria-describedby={steps.describedBy}
            busy={resizing}
            disabled={fewerOff}
            onClick={() => edits.resize(item.servings - 1)}
          >
            <Minus className="size-5" />
          </Button>
        )}
        <span className="text-note font-extrabold whitespace-nowrap">{texts.servings(item.servings)}</span>
        {edits !== undefined && (
          <>
            <Button
              size="petit"
              variant="blanc"
              className={classes(STEP, 'relative z-10')}
              aria-label={cooking.menu.more(title)}
              aria-describedby={steps.describedBy}
              busy={resizing}
              disabled={moreOff}
              onClick={() => edits.resize(item.servings + 1)}
            >
              <Plus className="size-5" />
            </Button>
            <Button
              size="petit"
              variant="blanc"
              ref={changeRef}
              className="relative z-10 ml-auto"
              aria-label={texts.changeLabel(title)}
              busy={pendingHere === 'change'}
              onClick={edits.change}
            >
              {texts.change}
            </Button>
          </>
        )}
      </div>
      {limit !== null && (
        <p id={steps.noteId} className="col-span-2 text-note">
          {limit}
        </p>
      )}
      {reason !== null && (
        <span className="pastille pastille--menthe col-span-2 max-w-full justify-self-start whitespace-normal">{reason}</span>
      )}
    </li>
  )
}

/** La raison d'une carte, prise dans la liste fermée ; une autre, que l'API ne rend pas, ne s'affiche pas. */
function reasonOf(reason: MenuReason): string | null {
  switch (reason.code) {
    case 'with_stock':
      return texts.reason.withStock(reason.food_name)
    case 'protein':
      return texts.reason.protein(formatQuantity(reason.grams, 'g'))
    case 'never_tried':
      return texts.reason.neverTried(formatDuration(reason.minutes))
    case 'liked':
      return texts.reason.liked
    case 'quick':
      return texts.reason.quick(formatDuration(reason.minutes))
    case 'freezes_well':
      return texts.reason.freezesWell
    default:
      return null
  }
}

/** « 10 parts », le temps du plan de ce menu (absent si aucun plan ne tient), « ≈ 62 € » s'il est connu. */
function Summary({ id, summary }: { id: string; summary: MenuProposal['summary'] }) {
  return (
    <ul aria-label={texts.summary} className="flex flex-wrap gap-2">
      <li className="pastille">{texts.servings(summary.servings)}</li>
      {summary.minutes_two !== null ? (
        <li className="pastille">{formatDuration(summary.minutes_two)}</li>
      ) : (
        summary.minutes_job_id !== null && <ComputedMinutes id={id} jobId={summary.minutes_job_id} />
      )}
      {summary.estimate_cents !== null && (
        <li className="pastille">{texts.estimate(formatAmount(Math.round(summary.estimate_cents / 100) * 100))}</li>
      )}
    </ul>
  )
}

/** Le temps que l'API calcule encore : relu jusqu'à la fin du calcul, puis écrit ; rien si le calcul échoue ou si aucun plan ne tient. */
function ComputedMinutes({ id, jobId }: { id: string; jobId: string }) {
  const { data: job } = useQuery(menuMinutesOptions(id, jobId))
  if (isComputing(job)) return <li className="pastille texte-doux">{texts.computing}</li>
  if (job?.state !== 'done' || job.minutes_two === null) return null
  return <li className="pastille">{formatDuration(job.minutes_two)}</li>
}

/** Le tampon « Menu validé », les confettis qui partent de lui (aucun en mouvement réduit), puis la pause avant l'étape suivante. */
function Celebration({ onDone }: { onDone: () => void }) {
  const stampRef = useRef<HTMLDivElement>(null)
  const [burst, setBurst] = useState({ count: 0, origin: { x: 0, y: 0 } })
  useEffect(() => {
    if (burst.count === 0) return
    const timer = setTimeout(onDone, CELEBRATION_MS)
    return () => clearTimeout(timer)
  }, [burst.count, onDone])
  const arrive = () => {
    const box = stampRef.current?.getBoundingClientRect()
    setBurst({ count: 1, origin: box === undefined ? { x: 0, y: 0 } : { x: box.left + box.width / 2, y: box.top + box.height / 2 } })
  }
  return (
    <>
      <div ref={stampRef} className="pointer-events-none self-center">
        <Stamp className="bg-menthe" onArrive={arrive}>
          {texts.stamp}
        </Stamp>
      </div>
      <Confetti className="fixed z-30" declencheur={burst.count} origine={burst.origin} />
    </>
  )
}
