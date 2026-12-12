import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useRef, useState, type FormEvent } from 'react'
import { useSession } from '../api/ressources/cooking'
import { useFoyer, type MembreDuFoyer } from '../api/ressources/foyer'
import { crewOptions, currentPlanOptions, type CrewChange, type PlanRefusal, type PlanTimeline } from '../api/ressources/plan'
import { StrongPhrase } from '../budget/StrongPhrase'
import { phraseDErreur } from '../etats/phrase-erreur'
import { formatDuration } from '../recipes/format'
import type { Phrase } from '../textes/budget'
import { plan as texts } from '../textes/plan'
import { recipes as recipeTexts } from '../textes/recipes'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Minus, Plus } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Sheet } from '../ui/Sheet'
import {
  addGuest,
  changeOf,
  COOKS_MAX,
  GUEST_NAME_MAX,
  guestsOf,
  isCooking,
  PLACES_MAX,
  PLACES_MIN,
  removeGuest,
  sameChange,
  setAppliance,
  toggleMember,
} from './crew'
import { formatTime } from './phrases'
import { usePlanPreparation, type PreparationOutcome } from './usePlanPreparation'

const route = getRouteApi('/_connecte/cuisiner/session/$id/plan')

const STEP = 'w-11.5 px-0'
const MORE =
  'grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier titre shadow-dur-petit'

/**
 * Le plan d'une session (spec du monde Cuisiner, § 10.1 et § 10.2) : qui cuisine, avec quoi, puis « Préparer le plan ». L'équipage se
 * choisit à l'écran et ne part qu'à « Préparer le plan » ; un plan affiché, chaque changement le refait aussitôt. Ce que Popote dit
 * vient de l'API : le plan calculé, ou pourquoi il ne l'est pas.
 */
export function PlanStep() {
  const { id } = route.useParams()
  const session = useSession(id)
  const { data: foyer } = useFoyer()
  const { data: crew } = useSuspenseQuery(crewOptions(id))
  const { data: current } = useSuspenseQuery(currentPlanOptions(id))
  const [draft, setDraft] = useState<CrewChange | null>(null)
  const preparation = usePlanPreparation(id, () => setDraft(null))

  const memberIds = foyer.members.map((member) => member.id)
  const posed = changeOf(crew, memberIds)
  const shown = draft ?? posed
  const timeline = draft === null ? (current?.plan ?? null) : null
  const titleOf = (recipeId: string) => session.recipes.find((recipe) => recipe.recipe_id === recipeId)?.title ?? recipeTexts.untitled

  // L'équipage posé sur la session ne se repose pas : il est déjà celui du plan demandé.
  const prepare = (next: CrewChange) => {
    const unchanged = crew.source === 'session' && sameChange(next, posed)
    preparation.prepare(unchanged ? null : next, crew.version)
  }
  const change = (next: CrewChange) => {
    if (preparation.busy) return
    setDraft(sameChange(next, posed) ? null : next)
    if (timeline !== null && next.cooks.length > 0) prepare(next)
  }
  const turnOn = (code: string) => {
    const next = setAppliance(shown, code, { available: true })
    setDraft(next)
    prepare(next)
  }

  const outcome = preparation.outcome
  const said = preparation.busy ? (
    texts.preparing
  ) : outcome !== null ? (
    <Said outcome={outcome} titleOf={titleOf} />
  ) : timeline !== null ? (
    <StrongPhrase phrase={headlineOf(timeline)} />
  ) : (
    <StrongPhrase phrase={texts.who} />
  )

  return (
    <>
      <div className="flex min-h-30 items-center gap-2">
        <Pot etat={preparation.busy ? 'reflexion' : outcome === null ? 'repos' : 'inquiet'} className="size-24 shrink-0" />
        <Bubble announce className="min-w-0 flex-auto text-texte">
          {said}
        </Bubble>
      </div>
      {!preparation.busy && outcome?.kind === 'refused' && (
        <RefusalActions id={id} refusal={outcome.refusal} titleOf={titleOf} turnOn={turnOn} />
      )}
      {!preparation.busy && timeline !== null && outcome === null && <Summary timeline={timeline} />}
      <Cooks members={foyer.members} change={shown} busy={preparation.busy} onChange={change} memberIds={memberIds} />
      <Appliances change={shown} busy={preparation.busy} onChange={change} />
      <Button busy={preparation.busy} disabled={shown.cooks.length === 0} onClick={() => prepare(shown)}>
        {texts.prepare}
      </Button>
    </>
  )
}

const headlineOf = (timeline: PlanTimeline) =>
  texts.headline(
    formatDuration(timeline.leave_min),
    timeline.cooks.length,
    timeline.sequential_min === null ? null : formatDuration(timeline.sequential_min),
  )

function Said({ outcome, titleOf }: { outcome: PreparationOutcome; titleOf: (recipeId: string) => string }) {
  switch (outcome.kind) {
    case 'refused':
      return <StrongPhrase phrase={refusalPhrase(outcome.refusal, titleOf)} />
    case 'not_computed':
      return <StrongPhrase phrase={texts.failed} />
    case 'stale':
      return texts.stale
    case 'cook_left':
      return texts.cookLeft
    case 'invalid':
      return texts.invalid
    case 'failed':
      return phraseDErreur(outcome.error).phrase
  }
}

/** Les rangs des étapes en boucle, lus de leurs identifiants (`<recette>:<rang>`) ; un seul illisible, la phrase n'en dit aucun. */
function loopRanks(steps: readonly string[]): number[] {
  const ranks = steps.map((step) => /:(\d+)$/.exec(step)?.[1])
  if (ranks.some((rank) => rank === undefined)) return []
  return ranks.map(Number).sort((one, other) => one - other)
}

function refusalPhrase(refusal: PlanRefusal, titleOf: (recipeId: string) => string): Phrase {
  const words = texts.refusal
  switch (refusal.code) {
    case 'recette_introuvable':
      return words.gone
    case 'plan_trop_gros':
      return words.tooBig
    case 'appareil_manquant':
      return words.missingAppliance(refusal.appliance, refusal.recipeIds.map(titleOf))
    case 'appareil_trop_petit':
      return words.tooSmall(refusal.appliance, refusal.places, refusal.needed)
    case 'dependance_en_boucle':
      return words.loop(titleOf(refusal.recipeId), loopRanks(refusal.steps))
    case 'durees_manquantes':
      return words.missingDurations(refusal.steps.length)
  }
}

interface RefusalActionsProps {
  id: string
  refusal: PlanRefusal
  titleOf: (recipeId: string) => string
  turnOn: (code: string) => void
}

/** Ce qu'on fait d'un refus : rallumer l'appareil, retoucher le menu, ou corriger la recette. */
function RefusalActions({ id, refusal, titleOf, turnOn }: RefusalActionsProps) {
  const words = texts.refusal
  const toMenu = (label: string) => (
    <Link to="/cuisiner/session/$id/menu" params={{ id }} className="lien">
      {label}
    </Link>
  )
  const toRecipe = (recipeId: string, label: string) => (
    <Link to="/recettes/$id" params={{ id: recipeId }} className="lien">
      {label}
    </Link>
  )
  switch (refusal.code) {
    case 'recette_introuvable':
    case 'plan_trop_gros':
      return <p>{toMenu(words.seeMenu)}</p>
    case 'appareil_manquant':
      return (
        <div className="flex flex-wrap items-center gap-4">
          <Button size="petit" variant="jaune" onClick={() => turnOn(refusal.appliance)}>
            {words.turnOn(refusal.appliance)}
          </Button>
          {toMenu(words.removeThem)}
        </div>
      )
    case 'appareil_trop_petit':
      return <p>{toMenu(words.reduceServings)}</p>
    case 'dependance_en_boucle':
      return <p>{toRecipe(refusal.recipeId, words.fixRecipe(titleOf(refusal.recipeId)))}</p>
    case 'durees_manquantes':
      return (
        <ul aria-label={words.missingDurations(refusal.steps.length).strong} className="flex flex-col gap-1">
          {refusal.steps.map(({ recipeId, rank }) => (
            <li key={`${recipeId}:${rank}`}>{toRecipe(recipeId, words.missingDuration(titleOf(recipeId), rank))}</li>
          ))}
        </ul>
      )
  }
}

/** Le temps en cuisine en grand, et l'heure de fin si on commence maintenant (§ 10.2). */
function Summary({ timeline }: { timeline: PlanTimeline }) {
  return (
    <div className="bloc flex flex-col gap-1 px-5 py-4">
      <p className="titre text-titre-xl">{formatDuration(timeline.leave_min)}</p>
      <p className="text-texte">
        <StrongPhrase phrase={texts.finish(formatTime(timeline.finish_at))} />
      </p>
    </div>
  )
}

interface CooksProps {
  members: readonly MembreDuFoyer[]
  memberIds: readonly string[]
  change: CrewChange
  busy: boolean
  onChange: (next: CrewChange) => void
}

/** Qui cuisine : les membres du foyer, allumés ou non, puis les autres ; quatre au plus. */
function Cooks({ members, memberIds, change, busy, onChange }: CooksProps) {
  const [adding, setAdding] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  const full = change.cooks.length >= COOKS_MAX
  // Le quatrième ajouté, « + Quelqu'un d'autre » n'est plus là pour reprendre le focus : il va au dernier ajouté.
  const afterAdding = () => {
    if (full) list.current?.querySelector<HTMLButtonElement>('li:last-child button')?.focus()
  }
  const nameOf = (member: MembreDuFoyer) => member.first_name ?? (member.is_me ? texts.me : texts.otherPerson)
  return (
    <section aria-label={texts.cooks} className="flex flex-col gap-2">
      <ul ref={list} className="flex flex-wrap gap-2">
        {members.map((member) => {
          const on = isCooking(change, member.id)
          return (
            <li key={member.id}>
              <Button
                size="petit"
                variant={on ? 'jaune' : 'blanc'}
                aria-pressed={on}
                pause={busy || (!on && full)}
                onClick={() => onChange(toggleMember(change, member.id, memberIds))}
              >
                {nameOf(member)}
              </Button>
            </li>
          )
        })}
        {guestsOf(change).map((guest, rank) => (
          <li key={`${rank}-${guest.name}`}>
            <Button size="petit" variant="jaune" aria-pressed pause={busy} onClick={() => onChange(removeGuest(change, rank))}>
              {guest.name}
            </Button>
          </li>
        ))}
        {!full && (
          <li>
            <Button size="petit" variant="blanc" pause={busy} onClick={() => setAdding(true)}>
              <Plus className="size-5" />
              {texts.someoneElse}
            </Button>
          </li>
        )}
      </ul>
      {full && <p className="text-note">{texts.fourAtMost}</p>}
      <Sheet open={adding} onClose={() => setAdding(false)} afterClose={afterAdding} title={texts.guest.title}>
        <GuestForm
          add={(name) => {
            setAdding(false)
            onChange(addGuest(change, name))
          }}
        />
      </Sheet>
    </section>
  )
}

function GuestForm({ add }: { add: (name: string) => void }) {
  const [name, setName] = useState('')
  const [empty, setEmpty] = useState(false)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (trimmed === '') return setEmpty(true)
    add(trimmed)
  }
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <Field
        label={texts.guest.label}
        autoComplete="off"
        maxLength={GUEST_NAME_MAX}
        value={name}
        erreur={empty ? texts.guest.empty : undefined}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit">{texts.guest.add}</Button>
    </form>
  )
}

interface AppliancesProps {
  change: CrewChange
  busy: boolean
  onChange: (next: CrewChange) => void
}

/** Avec quoi : chaque appareil du catalogue, allumé ou non, et son « … » pour ses places. */
function Appliances({ change, busy, onChange }: AppliancesProps) {
  const [editing, setEditing] = useState<string | null>(null)
  const appliance = change.appliances.find(({ code }) => code === editing)
  return (
    <section aria-label={texts.appliances} className="flex flex-col gap-2">
      <p className="titre text-texte">{texts.withWhat}</p>
      <ul className="flex flex-wrap gap-2">
        {change.appliances.map(({ code, places, available }) => (
          <li key={code} className="flex items-center gap-1">
            <Button
              size="petit"
              variant={available ? 'jaune' : 'blanc'}
              aria-pressed={available}
              pause={busy}
              onClick={() => onChange(setAppliance(change, code, { available: !available }))}
            >
              {texts.appliance(code, places)}
            </Button>
            <button type="button" aria-label={texts.placesOf(code)} disabled={busy} onClick={() => setEditing(code)} className={MORE}>
              <span aria-hidden="true">…</span>
            </button>
          </li>
        ))}
      </ul>
      <Sheet open={appliance !== undefined} onClose={() => setEditing(null)} title={texts.places.title(editing ?? '')}>
        {appliance !== undefined && (
          <PlacesForm
            code={appliance.code}
            start={appliance.places}
            done={(places) => {
              setEditing(null)
              onChange(setAppliance(change, appliance.code, { places }))
            }}
          />
        )}
      </Sheet>
    </section>
  )
}

function PlacesForm({ code, start, done }: { code: string; start: number; done: (places: number) => void }) {
  const [places, setPlaces] = useState(start)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-center gap-3">
        <Button size="petit" variant="blanc" className={STEP} aria-label={texts.places.fewer} disabled={places <= PLACES_MIN} onClick={() => setPlaces(places - 1)}>
          <Minus className="size-5" />
        </Button>
        <p className="titre text-titre-m" aria-live="polite">
          {texts.places.count(code, places)}
        </p>
        <Button size="petit" variant="blanc" className={STEP} aria-label={texts.places.more} disabled={places >= PLACES_MAX} onClick={() => setPlaces(places + 1)}>
          <Plus className="size-5" />
        </Button>
      </div>
      <Button onClick={() => done(places)}>{texts.places.done}</Button>
    </div>
  )
}
