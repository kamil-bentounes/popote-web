import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useRef, useState, type FormEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { useSession, type SessionRecipe } from '../api/ressources/cooking'
import { useFoyer, type MembreDuFoyer } from '../api/ressources/foyer'
import { crewOptions, currentPlanOptions, type CrewChange, type PlanRefusal } from '../api/ressources/plan'
import { StrongPhrase } from '../budget/StrongPhrase'
import { phraseDErreur } from '../etats/phrase-erreur'
import type { Phrase } from '../textes/budget'
import { cooking as cookingTexts } from '../textes/cooking'
import { plan as texts } from '../textes/plan'
import { recipes as recipeTexts } from '../textes/recipes'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Croix, Minus, Plus } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { useFocusFirstInvalid } from '../ui/useFocusFirstInvalid'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { useWideScreen } from '../ui/useWideScreen'
import { unlockAlarmSound } from './alarmSound'
import {
  addGuest,
  comparableName,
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
import { memberName } from './phrases'
import { gainedPhrases, headlineOf } from './planPhrases'
import { Bottleneck, Gained, Summary } from './PlanShown'
import { Timeline } from './Timeline'
import { useCountdown } from './useCountdown'
import { usePlanRequests, type PlanOutcome } from './usePlanRequests'

const route = getRouteApi('/_connecte/cuisiner/session/$id/plan')

const STEP = 'w-11.5 px-0'
// Sur PC (§ 15), le menu et les choix à gauche, le plan en grand au centre ; au téléphone, une colonne, dans l'ordre du DOM.
const COLUMNS =
  'flex flex-col gap-4 deux-colonnes:grid deux-colonnes:grid-cols-[18rem_minmax(0,1fr)] deux-colonnes:grid-rows-[auto_1fr] deux-colonnes:items-start deux-colonnes:gap-x-7'
const LEFT_TOP = 'flex flex-col gap-4 deux-colonnes:col-start-1 deux-colonnes:row-start-1'
const LEFT_BOTTOM = 'flex flex-col gap-4 deux-colonnes:col-start-1 deux-colonnes:row-start-2'
const CENTRE = 'flex flex-col gap-4 deux-colonnes:col-start-2 deux-colonnes:row-span-2 deux-colonnes:row-start-1'
const MORE =
  'grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier titre shadow-dur-petit'

/**
 * Le plan d'une session (spec du monde Cuisiner, § 10) : qui cuisine, avec quoi, puis « Préparer le plan » ; le plan préparé, sa
 * frise et ce qu'il a gagné ; puis « C'est parti ! ». L'équipage se choisit à l'écran et ne part qu'à « Préparer le plan » ; un plan
 * calculé (ou « aucun plan »), chaque changement le refait aussitôt. Ce que Popote dit vient de l'API : le plan calculé, ou pourquoi il
 * ne l'est pas. Sur PC, le menu de la session se lit à gauche du plan.
 */
export function PlanStep() {
  const { id } = route.useParams()
  const session = useSession(id)
  const { data: foyer } = useFoyer()
  const { data: crew } = useSuspenseQuery(crewOptions(id))
  const { data: current } = useSuspenseQuery(currentPlanOptions(id))
  const [draft, setDraft] = useState<CrewChange | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const requests = usePlanRequests(id, () => setDraft(null))
  const wide = useWideScreen()
  const reducedMotion = useMouvementReduit()
  const top = useRef<HTMLDivElement>(null)
  const applianceList = useRef<HTMLUListElement>(null)
  const prepareButton = useRef<HTMLButtonElement>(null)
  const countdown = useCountdown(() => {
    if (current?.plan) requests.start(current.version)
  })

  const memberIds = foyer.members.map((member) => member.id)
  const posed = changeOf(crew, memberIds)
  const shown = draft ?? posed
  const computed = draft === null ? current : null
  const timeline = computed?.plan ?? null
  const noPlan = computed !== null && computed.plan === null
  const busy = requests.busy || countdown.count !== null
  const titleOf = (recipeId: string) => session.recipes.find((recipe) => recipe.recipe_id === recipeId)?.title ?? recipeTexts.untitled
  const memberOf = (ref: number) => {
    const personId = timeline?.cooks.find((cook) => cook.ref === ref)?.person_id
    return foyer.members.find((member) => member.id === personId)
  }
  const cookNameOf = (ref: number) => {
    const member = memberOf(ref)
    return member === undefined ? (timeline?.cooks.find((cook) => cook.ref === ref)?.name ?? texts.timeline.someone) : memberName(member)
  }

  // L'équipage posé sur la session ne se repose pas : il est déjà celui du plan demandé.
  const prepare = (next: CrewChange) => {
    const unchanged = crew.source === 'session' && sameChange(next, posed)
    requests.prepare(unchanged ? null : next, crew.version)
  }
  const change = (next: CrewChange) => {
    if (busy) return
    setDraft(sameChange(next, posed) ? null : next)
    if (computed !== null && next.cooks.length > 0) prepare(next)
  }
  const turnOn = (code: string) => {
    const next = setAppliance(shown, code, { available: true })
    setDraft(next)
    prepare(next)
    // « Je rallume » part avec le refus : le focus va à la pastille qu'il allume, non au corps de la page.
    const rank = shown.appliances.findIndex((appliance) => appliance.code === code)
    applianceList.current?.children[rank]?.querySelector('button')?.focus()
  }

  const outcome = standing(requests.outcome, shown)
  // Au téléphone, « Préparer » est en bas et ce que Popote répond en haut : sa réponse, et ce qu'on peut y faire, remontent sous les yeux.
  const bringAnswer = useEffectEvent(() => top.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'instant' : 'smooth' }))
  const answered = requests.busy ? null : outcome
  useEffect(() => {
    if (answered === null) return
    bringAnswer()
    // « Je l'enlève » part avec le refus : le focus va à « Préparer le plan », qui redemande le plan sans la recette.
    if (answered.kind === 'removed') prepareButton.current?.focus()
  }, [answered])
  const shownPlan = computed?.plan && outcome === null && !requests.preparing ? { version: computed.version, timeline: computed.plan } : null
  const said = requests.preparing ? (
    texts.preparing
  ) : countdown.count !== null ? (
    String(countdown.count)
  ) : outcome !== null ? (
    <Said outcome={outcome} titleOf={titleOf} />
  ) : timeline !== null ? (
    <StrongPhrase phrase={headlineOf(timeline)} />
  ) : noPlan ? (
    <StrongPhrase phrase={computed.no_plan_reason === 'not_found' ? texts.planNotFound : texts.noPlan(posed.cooks.length === 1)} />
  ) : (
    <StrongPhrase phrase={texts.who} />
  )

  return (
    <div className="@container">
      <div className={COLUMNS}>
        <div ref={top} className={LEFT_TOP}>
          {wide && <MenuAside recipes={session.recipes} />}
          <div className="flex min-h-30 items-center gap-2">
            <Pot
              etat={requests.preparing ? 'reflexion' : (outcome === null || outcome.kind === 'removed') && !noPlan ? 'repos' : 'inquiet'}
              className="size-24 shrink-0"
            />
            <Bubble announce className="min-w-0 flex-auto text-texte">
              {said}
            </Bubble>
          </div>
          {!requests.busy && outcome?.kind === 'refused' && (
            <RefusalActions
              id={id}
              refusal={outcome.refusal}
              titleOf={titleOf}
              turnOn={turnOn}
              remove={(recipeIds) => requests.remove(recipeIds, recipeIds.map(titleOf))}
              menuSize={session.recipes.length}
            />
          )}
          {!requests.busy && outcome?.kind === 'elsewhere' && (
            <p>
              <Link to="/cuisiner/session/$id" params={{ id: outcome.sessionId }} className="lien">
                {texts.goThere}
              </Link>
            </p>
          )}
          {!requests.busy && noPlan && outcome === null && computed.exits.includes('add_cook') && shown.cooks.length < COOKS_MAX && (
            <Button size="petit" variant="jaune" className="self-start" onClick={() => setAdding(true)}>
              {texts.addCook}
            </Button>
          )}
        </div>
        {shownPlan !== null && (
          // Un autre plan s'envole de nouveau, et son grand chiffre redescend.
          <div key={shownPlan.version} className={CENTRE}>
            <Gained phrases={gainedPhrases(shownPlan.timeline.phrases, { titleOf, cookOf: (ref) => (memberOf(ref)?.is_me ? texts.gained.you : cookNameOf(ref)) })} />
            <Summary timeline={shownPlan.timeline} />
            {shownPlan.timeline.bottleneck !== null && <Bottleneck bottleneck={shownPlan.timeline.bottleneck} open={setEditing} />}
            <Timeline
              timeline={shownPlan.timeline}
              recipeIds={session.recipes.map(({ recipe_id }) => recipe_id)}
              titleOf={titleOf}
              cookNameOf={cookNameOf}
            />
          </div>
        )}
        <div className={LEFT_BOTTOM}>
          <Cooks members={foyer.members} change={shown} busy={busy} onChange={change} memberIds={memberIds} adding={adding} setAdding={setAdding} />
          <Appliances listRef={applianceList} change={shown} busy={busy} onChange={change} editing={editing} setEditing={setEditing} />
          {shownPlan !== null ? (
            <Button
              busy={requests.busy}
              pause={countdown.count !== null}
              onClick={() => {
                // Le geste qui lance la cuisine permet au navigateur de jouer, plus tard, le son des minuteurs (§ 11.3).
                unlockAlarmSound()
                countdown.begin()
              }}
            >
              {texts.start}
            </Button>
          ) : (
            <Button ref={prepareButton} busy={requests.busy} disabled={shown.cooks.length === 0} onClick={() => prepare(shown)}>
              {texts.prepare}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

/** Le menu de la session, à lire à côté du plan (§ 15) : il se change à l'étape d'avant. */
function MenuAside({ recipes }: { recipes: readonly SessionRecipe[] }) {
  return (
    <ul aria-label={cookingTexts.menu.retained} className="flex flex-col gap-2">
      {recipes.map((recipe) => (
        <li key={recipe.recipe_id} className="bloc flex items-baseline gap-3 px-4 py-3">
          <span className="min-w-0 flex-auto titre text-texte break-words">{recipe.title ?? recipeTexts.untitled}</span>
          <span className="shrink-0 text-texte font-extrabold">{cookingTexts.menu.servings(recipe.servings)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Un appareil manquant rallumé par sa pastille : son refus ne tient plus, la bulle le retire (§ 10.1). */
function standing(outcome: PlanOutcome | null, change: CrewChange): PlanOutcome | null {
  if (outcome?.kind !== 'refused' || outcome.refusal.code !== 'appareil_manquant') return outcome
  const { appliance } = outcome.refusal
  return change.appliances.some(({ code, available }) => code === appliance && available) ? null : outcome
}

function Said({ outcome, titleOf }: { outcome: PlanOutcome; titleOf: (recipeId: string) => string }) {
  switch (outcome.kind) {
    case 'refused':
      return <StrongPhrase phrase={refusalPhrase(outcome.refusal, titleOf)} />
    case 'removed':
      return <StrongPhrase phrase={texts.removed(outcome.titles)} />
    case 'not_computed':
      return <StrongPhrase phrase={texts.failed} />
    case 'stale':
      return texts.stale
    case 'cook_left':
      return texts.cookLeft
    case 'elsewhere':
      return texts.elsewhere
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
  remove: (recipeIds: readonly string[]) => void
  /** Le nombre de recettes au menu : un refus qui les prend toutes ne les retire pas, le menu se change à son étape. */
  menuSize: number
}

/** Ce qu'on fait d'un refus : rallumer l'appareil, retirer ses recettes ou retoucher le menu, ou corriger la recette. */
function RefusalActions({ id, refusal, titleOf, turnOn, remove, menuSize }: RefusalActionsProps) {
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
          {refusal.recipeIds.length < menuSize ? (
            <Button size="petit" variant="blanc" onClick={() => remove(refusal.recipeIds)}>
              {words.removeThem(refusal.recipeIds.length)}
            </Button>
          ) : (
            toMenu(words.seeMenu)
          )}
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

interface CooksProps {
  members: readonly MembreDuFoyer[]
  memberIds: readonly string[]
  change: CrewChange
  busy: boolean
  onChange: (next: CrewChange) => void
  /** La feuille de « + Quelqu'un d'autre » ouverte ; « Ajouter quelqu'un » l'ouvre aussi, quand il n'y a aucun plan. */
  adding: boolean
  setAdding: (adding: boolean) => void
}

/** Qui cuisine : les membres du foyer, allumés ou non, puis les autres ; quatre au plus. */
function Cooks({ members, memberIds, change, busy, onChange, adding, setAdding }: CooksProps) {
  useBackCloses('guest', adding, () => setAdding(false))
  const list = useRef<HTMLUListElement>(null)
  const someoneElse = useRef<HTMLButtonElement>(null)
  const full = change.cooks.length >= COOKS_MAX
  // Un invité ne porte pas le prénom d'un autre cuisinier : l'API le refuserait, et la frise aurait deux lignes du même nom.
  const cookingNames = members.flatMap((member) => (isCooking(change, member.id) && member.first_name ? [member.first_name] : []))
  const takenNames = new Set([...cookingNames, ...guestsOf(change).map((guest) => guest.name)].map(comparableName))
  // Le quatrième ajouté, « + Quelqu'un d'autre » n'est plus là pour reprendre le focus : il va au dernier ajouté.
  const afterAdding = () => {
    if (full) list.current?.querySelector<HTMLButtonElement>('li:last-child button')?.focus()
  }
  return (
    <section aria-label={texts.cooks} className="flex flex-col gap-2">
      <ul ref={list} className="flex flex-wrap gap-2">
        {members.map((member) => {
          const on = isCooking(change, member.id)
          const toggled = toggleMember(change, member, memberIds)
          return (
            <li key={member.id}>
              <Button
                size="petit"
                variant={on ? 'jaune' : 'blanc'}
                aria-pressed={on}
                pause={busy || toggled.cooks.length > COOKS_MAX}
                onClick={() => onChange(toggled)}
              >
                {memberName(member)}
              </Button>
            </li>
          )
        })}
        {guestsOf(change).map((guest, rank) => (
          <li key={`${rank}-${guest.name}`} className="max-w-full">
            <Button
              size="petit"
              variant="jaune"
              aria-label={texts.removeGuest(guest.name)}
              pause={busy}
              className="max-w-full"
              onClick={() => {
                // La pastille retirée emporte le focus : il va à « Quelqu'un d'autre », qui revient s'il manquait.
                flushSync(() => onChange(removeGuest(change, rank)))
                someoneElse.current?.focus()
              }}
            >
              <span className="min-w-0 wrap-anywhere">{guest.name}</span>
              <Croix className="size-4 shrink-0" />
            </Button>
          </li>
        ))}
        {!full && (
          <li>
            <Button ref={someoneElse} size="petit" variant="blanc" pause={busy} onClick={() => setAdding(true)}>
              <Plus className="size-5" />
              {texts.someoneElse}
            </Button>
          </li>
        )}
      </ul>
      {full && <p className="text-note">{texts.fourAtMost}</p>}
      <Sheet open={adding} onClose={() => setAdding(false)} afterClose={afterAdding} title={texts.guest.title}>
        <GuestForm
          takenNames={takenNames}
          add={(name) => {
            setAdding(false)
            onChange(addGuest(change, name))
          }}
        />
      </Sheet>
    </section>
  )
}

function GuestForm({ takenNames, add }: { takenNames: ReadonlySet<string>; add: (name: string) => void }) {
  const [name, setName] = useState('')
  const [refusal, setRefusal] = useState<string | null>(null)
  const { form, refused } = useFocusFirstInvalid<HTMLFormElement>()
  const refuse = (reason: string) => {
    setRefusal(reason)
    refused()
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (trimmed === '') return refuse(texts.guest.empty)
    if (takenNames.has(comparableName(trimmed))) return refuse(texts.guest.taken)
    add(trimmed)
  }
  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-3">
      <Field
        label={texts.guest.label}
        autoComplete="off"
        maxLength={GUEST_NAME_MAX}
        value={name}
        erreur={refusal ?? undefined}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit">{texts.guest.add}</Button>
    </form>
  )
}

interface AppliancesProps {
  listRef: RefObject<HTMLUListElement | null>
  change: CrewChange
  busy: boolean
  onChange: (next: CrewChange) => void
  /** L'appareil dont la feuille des places est ouverte ; le goulot l'ouvre aussi. */
  editing: string | null
  setEditing: (code: string | null) => void
}

/** Avec quoi : chaque appareil du catalogue, allumé ou non, et son « … » pour ses places. */
function Appliances({ listRef, change, busy, onChange, editing, setEditing }: AppliancesProps) {
  const appliance = change.appliances.find(({ code }) => code === editing)
  useBackCloses('places', appliance !== undefined, () => setEditing(null))
  return (
    <section aria-label={texts.appliances} className="flex flex-col gap-2">
      <p className="titre text-texte">{texts.withWhat}</p>
      <ul ref={listRef} className="flex flex-wrap gap-2">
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
        <Button size="petit" variant="blanc" className={STEP} aria-label={texts.places.fewer} pause={places <= PLACES_MIN} onClick={() => setPlaces(places - 1)}>
          <Minus className="size-5" />
        </Button>
        <p className="titre text-titre-m" aria-live="polite">
          {texts.places.count(code, places)}
        </p>
        <Button size="petit" variant="blanc" className={STEP} aria-label={texts.places.more} pause={places >= PLACES_MAX} onClick={() => setPlaces(places + 1)}>
          <Plus className="size-5" />
        </Button>
      </div>
      <Button onClick={() => done(places)}>{texts.places.done}</Button>
    </div>
  )
}
