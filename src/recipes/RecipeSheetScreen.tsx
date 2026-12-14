import { getRouteApi, Link, useCanGoBack, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { isTooMany, SERVINGS_MAX, SERVINGS_MIN, useRecipeSheet, type PreferenceKind, type RecipeSheet } from '../api/ressources/recipes'
import { phraseDErreur } from '../etats/phrase-erreur'
import { recipes, recipeSheet as texts } from '../textes/recipes'
import { SoonMark } from '../today/SoonMark'
import { ABOVE_POPOTE, LEFT_OF_POPOTE } from '../today/popote-clearance'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Heart, Minus, Never, Plus, Retour } from '../ui/icones'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { Appliances, Summary, Values } from './RecipeFacts'
import { Ingredients, Steps } from './RecipeLines'
import { RecipePicture } from './RecipePicture'
import { RemovalSheet } from './RemovalSheet'
import { useCorrection, usePreference, useRemoval, type CorrectionOutcome, type PreferenceOutcome } from './useRecipeWrites'

const route = getRouteApi('/_connecte/recettes/$id')

const ROUND =
  'grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit'
const STRIPES = 'bg-[repeating-linear-gradient(-45deg,var(--color-rose)_0_14px,var(--color-rose-pale)_14px_28px)]'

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
  const sheet = useRecipeSheet(id, servings)

  return (
    <Screen className="relative min-h-dvh overflow-hidden">
      <Sun variant="ciel" />
      {/* Le bas réserve la barre des parts ; la coque réserve « Parle-moi » dessous. */}
      <div className="relative z-10 mx-auto flex w-full max-w-300 flex-col gap-4 px-4 pt-4 pb-32">
        <header>
          <BackLink />
        </header>
        {sheet.data === undefined ? (
          <div aria-hidden="true" className="squelette h-120 rounded-bloc" />
        ) : (
          // Une clé par recette : ce qui a été dit sur une fiche ne passe pas à la suivante (l'écran reste monté de l'une à l'autre).
          <Loaded key={sheet.data.id} sheet={sheet.data} busy={sheet.isPlaceholderData} />
        )}
      </div>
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
  const preference = usePreference(sheet.id)
  const [removing, setRemoving] = useState(false)
  const removal = useRemoval(sheet.id, () => navigate({ to: '/recettes', replace: true }))
  // Le brouillon s'ajoute à l'historique : son « Retour » revient ici.
  const correction = useCorrection(sheet.id, (draftId) => navigate({ to: '/recettes/brouillon/$id', params: { id: draftId } }))
  const pressed = sheet.preference.kind
  const say = (kind: PreferenceKind) => {
    correction.reset()
    preference.say(kind, sheet.preference.version)
  }
  const toggle = (kind: Exclude<PreferenceKind, null>) => say(pressed === kind ? null : kind)

  return (
    <>
      <article className="bloc overflow-hidden">
        <RecipePicture
          recipe={sheet}
          eager
          className="aspect-2/1 border-b-[length:var(--trait)] border-encre text-titre-xl min-[900px]:aspect-3/1"
        />
        {sheet.provenance === 'invented' && (
          <p className={classes('border-b-[length:var(--trait)] border-encre px-5 py-2 text-center', STRIPES)}>
            <span className="pastille bg-papier">{texts.provenance.invented}</span>
          </p>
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
        <output className="mt-3 block text-texte empty:mt-0">
          <Said preference={preference.outcome} correction={correction.outcome} />
        </output>
      </section>

      {sheet.servings !== null && sheet.recipe_servings !== null && (
        <ServingsBar servings={sheet.servings} recipeServings={sheet.recipe_servings} />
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

/** Les parts, en bas de l'écran au-dessus de « Parle-moi » : − et + relisent la fiche à l'échelle ; les parts de la recette ne s'écrivent pas dans l'adresse. */
function ServingsBar({ servings, recipeServings }: { servings: number; recipeServings: number }) {
  const navigate = route.useNavigate()
  const change = (step: number) =>
    navigate({
      search: (previous) => {
        const next = Math.min(SERVINGS_MAX, Math.max(SERVINGS_MIN, (previous.servings ?? recipeServings) + step))
        return { servings: next === recipeServings ? undefined : next }
      },
      replace: true,
    })

  return (
    <div className={`fixed inset-x-0 z-20 px-3 ${ABOVE_POPOTE} ${LEFT_OF_POPOTE}`}>
      <div className="bloc mx-auto flex max-w-300 flex-col gap-1 p-3">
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
          <Button disabled className="relative min-w-0 flex-auto">
            {texts.add(servings)} <SoonMark />
          </Button>
        </div>
        <output className="block text-note font-extrabold">{isTooMany(servings, recipeServings) ? texts.tooMany : ''}</output>
      </div>
    </div>
  )
}
