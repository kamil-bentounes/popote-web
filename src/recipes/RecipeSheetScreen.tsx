import { useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useCanGoBack, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState, type Ref } from 'react'
import {
  isRecipeGone,
  isTooMany,
  listedRecipeTitle,
  SERVINGS_MAX,
  SERVINGS_MIN,
  useRecipeSheet,
  type PreferenceKind,
  type RecipeSheet,
} from '../api/ressources/recipes'
import { parisToday } from '../budget/calendar'
import { MenuOutcomePhrase } from '../cooking/MenuOutcomePhrase'
import { sessionName, sessionNames } from '../cooking/phrases'
import { CadreEtat } from '../etats/CadreEtat'
import { phraseDErreur } from '../etats/phrase-erreur'
import { cooking } from '../textes/cooking'
import { recipes, recipeSheet as texts } from '../textes/recipes'
import { ABOVE_POPOTE, BELOW_A_BAR_ABOVE_POPOTE } from '../today/popote-clearance'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Heart, Minus, Never, Plus, Retour } from '../ui/icones'
import { Screen } from '../ui/Screen'
import { Sheet } from '../ui/Sheet'
import { Sun } from '../ui/Sun'
import { leaveSheet, useBackCloses } from '../ui/useBackCloses'
import { Appliances, InventedBand, Summary, Values } from './RecipeFacts'
import { Ingredients, Steps } from './RecipeLines'
import { RecipePicture } from './RecipePicture'
import { RemovalSheet } from './RemovalSheet'
import { useMenuAddition, type MenuAdditionOutcome } from './useMenuAddition'
import { useCorrection, usePreference, useRemoval, type CorrectionOutcome, type PreferenceOutcome } from './useRecipeWrites'

const route = getRouteApi('/_connecte/recettes/$id')

const ROUND =
  'grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit'

function said(outcome: PreferenceOutcome | null) {
  if (outcome === null) return ''
  if (outcome.kind === 'stale') return texts.said.stale
  if (outcome.kind === 'failed') return phraseDErreur(outcome.error).phrase
  return outcome.preference.kind === null ? texts.said.undone : texts.said[outcome.preference.kind]
}

function refused(outcome: Exclude<CorrectionOutcome, { kind: 'replaced' }>) {
  if (outcome.kind === 'failed') return phraseDErreur(outcome.error).phrase
  return outcome.kind === 'stale' ? texts.fixRefused.stale : texts.fixRefused.tooLarge
}

/** Ce que la fiche dit : le goût ou « Corriger », le dernier appui ayant effacé ce que disait l'autre. */
function Said({ preference, correction }: { preference: PreferenceOutcome | null; correction: CorrectionOutcome | null }) {
  if (correction === null) return said(preference)
  if (correction.kind !== 'replaced') return refused(correction)
  return (
    <>
      {texts.fixRefused.replaced}{' '}
      <Link to="/recettes/$id" params={{ id: correction.recipeId }} className="lien">
        {texts.fixRefused.seeCopy}
      </Link>
    </>
  )
}

/**
 * La fiche d'une recette (spec § 4.4) : sa photo, ses temps, ses valeurs, ses ingrédients et ses étapes, à l'échelle des parts
 * choisies — c'est l'API qui met à l'échelle, l'adresse garde les parts. On y dit son goût (« On aime », « Plus jamais »), on la
 * corrige et on y supprime une recette du foyer.
 */
export function RecipeSheetScreen() {
  const { id } = route.useParams()
  const { servings } = route.useSearch()
  const navigate = route.useNavigate()
  const sheet = useRecipeSheet(id, servings)
  // Écrite pour plus de parts qu'un menu n'en prend, la fiche s'ouvre aux parts qu'il prend : elle montre ce qui part au menu, et
  // jamais, même un instant, la recette telle qu'écrite.
  const oversized = sheet.data?.servings != null && sheet.data.servings > SERVINGS_MAX
  useEffect(() => {
    if (oversized && servings === undefined) void navigate({ search: { servings: SERVINGS_MAX }, replace: true })
  }, [oversized, servings, navigate])

  if (isRecipeGone(sheet.error)) return <RecipeGone />
  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun variant="ciel" />
      {/* La barre des parts, collante, prend sa place à la fin de la fiche ; la coque réserve « Parle-moi » dessous. */}
      <div className="relative z-10 mx-auto flex w-full max-w-300 flex-col gap-4 px-4 pt-4 pb-4">
        <header>
          <BackLink />
        </header>
        {sheet.data === undefined && sheet.fetchStatus === 'paused' ? (
          <Awaited id={id} />
        ) : sheet.data === undefined || oversized ? (
          <div aria-hidden="true" className="squelette h-120 rounded-bloc" />
        ) : (
          // Une clé par recette : ce qui a été dit sur une fiche ne passe pas à la suivante (l'écran reste monté de l'une à l'autre).
          <Loaded key={sheet.data.id} sheet={sheet.data} busy={sheet.isPlaceholderData} />
        )}
      </div>
    </Screen>
  )
}

/** Hors ligne, une fiche pas encore lue attend le réseau : elle dit ce qu'elle attend, sous le titre de sa vignette s'il est connu. */
function Awaited({ id }: { id: string }) {
  const title = listedRecipeTitle(useQueryClient(), id)
  return (
    <div className="flex flex-col gap-2">
      {title !== null && <h1 className="titre text-titre-l break-words">{title}</h1>}
      <p className="text-texte">{texts.offline}</p>
    </div>
  )
}

/** Une page, non une erreur : ni référence ni « Signaler » pour une recette supprimée par l'autre membre du foyer. */
function RecipeGone() {
  return (
    <Screen className="min-h-dvh">
      <CadreEtat marmite="inquiet">
        <h1 className="titre text-titre-s">{texts.gone.title}</h1>
        <p className="mt-2">{texts.gone.help}</p>
        <div className="mt-5 flex justify-center">
          <Link to="/recettes" className="lien">
            {texts.gone.back}
          </Link>
        </div>
      </CadreEtat>
    </Screen>
  )
}

/** « Retour » revient à l'écran d'avant, la liste avec ses filtres ; ouverte d'un lien, la fiche revient à la liste. */
function BackLink() {
  const router = useRouter()
  const canGoBack = useCanGoBack()
  return (
    <Link
      to="/recettes"
      aria-label={texts.back}
      className={classes('lien', ROUND)}
      onClick={(event) => {
        if (!canGoBack) return
        event.preventDefault()
        router.history.back()
      }}
    >
      <Retour className="size-5" />
    </Link>
  )
}

function Loaded({ sheet, busy }: { sheet: RecipeSheet; busy: boolean }) {
  const navigate = route.useNavigate()
  const router = useRouter()
  const preference = usePreference(sheet.id)
  const [removing, setRemoving] = useState(false)
  useBackCloses('recipeRemoval', removing, () => setRemoving(false))
  const removal = useRemoval(sheet.id, async () => {
    await leaveSheet(router, 'recipeRemoval')
    await navigate({ to: '/recettes', replace: true })
  })
  // Le brouillon s'ajoute à l'historique : son « Retour » revient ici.
  const correction = useCorrection(sheet.id, (draftId) => navigate({ to: '/recettes/brouillon/$id', params: { id: draftId } }))
  const pressed = sheet.preference.kind
  const say = (kind: PreferenceKind) => {
    correction.reset()
    preference.say(kind, sheet.preference.version)
  }
  const toggle = (kind: Exclude<PreferenceKind, null>) => say(pressed === kind ? null : kind)

  // Ce que la fiche dit s'écrit sous ses boutons : la barre des parts, collée en bas de l'écran, le couvrirait quand le bouton
  // touché est juste au-dessus d'elle (au clavier, c'est là qu'une tabulation le laisse). La page monte juste assez pour le lire.
  const saidRef = useRef<HTMLOutputElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const phrase = saidRef.current
    const bar = barRef.current
    if (phrase === null || bar === null || phrase.textContent === '') return
    const covered = phrase.getBoundingClientRect().bottom - bar.getBoundingClientRect().top
    // Arrondi au pixel : un défilement d'une fraction de pixel ne bouge pas la page.
    if (covered > 0) scrollBy({ top: Math.ceil(covered) })
  }, [preference.outcome, correction.outcome])

  return (
    <>
      <article className="bloc overflow-hidden">
        <RecipePicture
          recipe={sheet}
          eager
          className="aspect-2/1 border-b-[length:var(--trait)] border-encre text-titre-xl min-[900px]:aspect-3/1"
        />
        {sheet.provenance === 'invented' && (
          <InventedBand className="border-b-[length:var(--trait)] border-encre">{texts.provenance.invented}</InventedBand>
        )}
        <div className="flex flex-col gap-4 p-5">
          <div className="flex flex-col gap-1">
            {sheet.provenance !== 'invented' && <p className="text-note texte-doux">{texts.provenance[sheet.provenance]}</p>}
            <h1 className="titre text-titre-l break-words">{sheet.title ?? recipes.untitled}</h1>
          </div>
          <Summary sheet={sheet} />
          <Values sheet={sheet} />
          <Appliances sheet={sheet} />
        </div>
      </article>

      <div className="grid gap-4 min-[900px]:grid-cols-[2fr_3fr] min-[900px]:items-start">
        <Ingredients sheet={sheet} busy={busy} />
        <Steps sheet={sheet} busy={busy} />
      </div>

      <section className="bloc flex flex-col p-5">
        <div className="flex flex-wrap gap-2">
          <Button
            size="petit"
            variant={pressed === 'like' ? 'jaune' : 'blanc'}
            aria-pressed={pressed === 'like'}
            pause={preference.busy}
            onClick={() => toggle('like')}
          >
            <Heart className="size-5" /> {texts.like}
          </Button>
          <Button
            size="petit"
            variant={pressed === 'never' ? 'jaune' : 'blanc'}
            aria-pressed={pressed === 'never'}
            pause={preference.busy}
            onClick={() => toggle('never')}
          >
            <Never className="size-5" /> {texts.never}
          </Button>
          <Button
            size="petit"
            variant="blanc"
            pause={correction.busy}
            onClick={() => {
              preference.reset()
              correction.open(sheet.version)
            }}
          >
            {texts.fix}
          </Button>
          {sheet.provenance !== 'catalogue' && (
            <button
              type="button"
              className="lien lien--danger ml-auto"
              onClick={() => {
                removal.reset()
                setRemoving(true)
              }}
            >
              {texts.remove}
            </button>
          )}
        </div>
        {/* Toujours montée, vide tant que rien n'est dit : une région annoncée doit exister avant son texte. */}
        <output ref={saidRef} className="mt-3 block text-texte empty:mt-0">
          <Said preference={preference.outcome} correction={correction.outcome} />
        </output>
      </section>

      {sheet.servings !== null && sheet.recipe_servings !== null && (
        <ServingsBar ref={barRef} recipeId={sheet.id} servings={sheet.servings} recipeServings={sheet.recipe_servings} busy={busy} />
      )}

      <RemovalSheet
        open={removing}
        close={() => setRemoving(false)}
        outcome={removal.outcome}
        busy={removal.busy}
        remove={() => removal.remove(sheet.version)}
        never={() => say('never')}
      />
    </>
  )
}

/** Ce que Popote dit après « Ajouter » : où est la recette, ou pourquoi elle n'y est pas, avec le lien qui y mène. */
function AdditionPhrase({ outcome }: { outcome: MenuAdditionOutcome }) {
  switch (outcome.kind) {
    case 'added':
    case 'already':
      return (
        <>
          {texts.toMenu[outcome.kind](sessionName(outcome.session, parisToday()))}{' '}
          <Link to="/cuisiner/session/$id/menu" params={{ id: outcome.session.id }} className="lien">
            {texts.toMenu.see}
          </Link>
        </>
      )
    case 'no_menu':
      return (
        <>
          {texts.toMenu.noMenu}{' '}
          <Link to="/cuisiner/nouvelle" className="lien">
            {texts.toMenu.open}
          </Link>
        </>
      )
    // Le menu a quitté son étape, ou la session n'est plus : un nouvel appui relit les menus ouverts.
    case 'stale':
    case 'too_late':
      return texts.toMenu.closed
    default:
      return <MenuOutcomePhrase outcome={outcome} />
  }
}

/**
 * Les parts, en bas de l'écran au-dessus de « Parle-moi » : − et + relisent la fiche à l'échelle ; les parts de la recette ne s'écrivent
 * pas dans l'adresse. « Ajouter » retient la recette aux parts montrées : il attend que la fiche relue les montre (`busy`). Une recette
 * écrite pour plus de parts qu'un menu n'en prend s'ouvre au plus qu'il prend (`RecipeSheetScreen`), et le dit.
 */
function ServingsBar({
  ref,
  recipeId,
  servings,
  recipeServings,
  busy,
}: {
  ref: Ref<HTMLDivElement>
  recipeId: string
  servings: number
  recipeServings: number
  busy: boolean
}) {
  const navigate = route.useNavigate()
  const addition = useMenuAddition(recipeId)
  useBackCloses('whichMenu', addition.choice !== null, addition.dismiss)
  const menus = addition.choice?.menus ?? []
  const nameOf = sessionNames(menus, parisToday())
  const change = (step: number) =>
    navigate({
      search: (previous) => {
        const from = previous.servings ?? recipeServings
        const next = Math.min(SERVINGS_MAX, Math.max(SERVINGS_MIN, from + step))
        return { servings: next === recipeServings ? undefined : next }
      },
      replace: true,
    })

  // Collante plutôt que fixe : plus haute d'un avertissement ou d'une phrase de Popote, elle ne couvre jamais le bas de la fiche.
  return (
    <div ref={ref} className={`sticky z-20 ${ABOVE_POPOTE} ${BELOW_A_BAR_ABOVE_POPOTE}`}>
      <div className="bloc flex flex-col gap-1 p-3">
        <div className="flex items-center gap-3">
          <fieldset className="flex shrink-0 items-center gap-2">
            <legend className="sr-seul">{texts.servingsLabel}</legend>
            <Button
              size="petit"
              variant="blanc"
              className="w-11.5 px-0"
              aria-label={texts.fewer}
              disabled={servings <= SERVINGS_MIN}
              onClick={() => change(-1)}
            >
              <Minus className="size-5" />
            </Button>
            <Button
              size="petit"
              variant="blanc"
              className="w-11.5 px-0"
              aria-label={texts.more}
              disabled={servings >= SERVINGS_MAX}
              onClick={() => change(1)}
            >
              <Plus className="size-5" />
            </Button>
          </fieldset>
          <Button className="min-w-0 flex-auto" busy={addition.busy} pause={busy} onClick={() => addition.add(servings)}>
            {texts.add(servings)}
          </Button>
        </div>
        <output className="block text-note font-extrabold">
          {recipeServings > SERVINGS_MAX && servings === SERVINGS_MAX
            ? texts.menuMax(recipeServings, SERVINGS_MAX)
            : isTooMany(servings, recipeServings)
              ? texts.tooMany
              : ''}
        </output>
        {/* Toujours montée, vide tant que rien n'est dit : une région annoncée doit exister avant son texte. */}
        <output className="block text-note">{addition.outcome !== null && <AdditionPhrase outcome={addition.outcome} />}</output>
      </div>
      <Sheet open={addition.choice !== null} onClose={addition.dismiss} title={texts.toMenu.which}>
        <ul className="flex flex-col gap-3">
          {menus.map((session) => (
            <li key={session.id}>
              <Button variant="blanc" className="w-full justify-between" onClick={() => addition.choose(session)}>
                <span>{nameOf(session)}</span> <span className="text-note">{cooking.servings(session.target_servings)}</span>
              </Button>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  )
}
