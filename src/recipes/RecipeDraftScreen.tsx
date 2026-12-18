import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, Navigate, useCanGoBack, useLocation, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { draftOptions, type Draft, type ReadyDraft } from '../api/ressources/recipe-drafts'
import { phraseDErreur } from '../etats/phrase-erreur'
import { addRecipe, fix, invention, recipeDraft as texts, type Said } from '../textes/recipe-drafts'
import { usePopoteResting } from '../today/usePopoteView'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { Retour } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { DishPhotoChoice, DishPhotoStatus } from './DishPhoto'
import { DraftAdjust } from './DraftAdjust'
import { KeepBar, KeptEnd } from './DraftKeep'
import { DraftParts } from './DraftParts'
import { DraftQuestionCard } from './DraftQuestionCard'
import { DraftTicket, type Changed } from './DraftTicket'
import { formatAmount } from './format'
import { SessionOffer } from './SessionOffer'
import { useDishPhoto } from './useDishPhoto'
import { fixFailure, useDraftWrites, type DraftWriteOutcome } from './useDraftWrites'
import { excluding, inventionFailure, recalled, type InventionMemory } from './useInvention'

const route = getRouteApi('/_connecte/recettes/brouillon/$id')

const ROUND =
  'grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit'

const UNCHANGED: Changed = { title: false, lines: new Set() }

function said(
  draft: Exclude<Draft, { state: 'kept' }>,
  outcome: DraftWriteOutcome | null,
  memory: InventionMemory | undefined,
  resting: boolean,
): { pot: EtatMarmite; said: Said | string } {
  const invented = draft.source === 'invented'
  if (outcome?.kind === 'adjusted')
    return { pot: 'joie', said: invented ? invention.adjusted(outcome.phrase, outcome.changes) : fix.recap(outcome.changes) }
  if (outcome?.kind === 'not_adjusted' && !invented) return { pot: 'inquiet', said: fixFailure(outcome.error) }
  if (outcome?.kind === 'not_adjusted' || outcome?.kind === 'not_invented')
    return { pot: 'inquiet', said: inventionFailure(outcome.error, memory?.request?.scope ?? null) }
  if (outcome?.kind === 'moved') return { pot: 'parole', said: texts.moved }
  if (outcome?.kind === 'failed') return { pot: 'inquiet', said: phraseDErreur(outcome.error).phrase }
  if (outcome?.kind === 'recipe_changed') return { pot: 'inquiet', said: texts.correctionRefused.recipeChanged }
  if (outcome?.kind === 'cooking') return { pot: 'inquiet', said: texts.correctionRefused.cooking }
  if (outcome?.kind === 'replaced') return { pot: 'parole', said: texts.correctionRefused.replaced }
  if (outcome?.kind === 'recipe_deleted') return { pot: 'inquiet', said: texts.correctionRefused.deleted }
  // Séparé, ce brouillon garde la première recette du texte : son titre est le sien.
  if (outcome?.kind === 'separated' && draft.state === 'ready')
    return { pot: 'joie', said: texts.parts.separated(draft.title ?? texts.untitled, outcome.others.map(({ title }) => title)) }
  switch (draft.state) {
    case 'reading':
      return { pot: 'reflexion', said: texts.reading }
    case 'failed':
      if (invented) return { pot: 'inquiet', said: invention.failure(draft.reason) }
      return { pot: 'inquiet', said: addRecipe.failure(draft.reason, draft.source, resting) }
    case 'ready':
      if (draft.parts.length > 0) return { pot: 'parole', said: texts.parts.seen(draft.parts.map(({ title }) => title)) }
      // Ce qu'il manque n'est su qu'au sortir de l'invention : rouverte par son adresse, la recette invite à l'ajuster.
      if (invented) {
        const toBuy = memory === undefined || memory.request === null ? null : memory.toBuy.map((food) => food.spoken_name)
        return { pot: 'parole', said: invention.made(draft.title ?? texts.untitled, toBuy) }
      }
      // Une correction part d'une recette déjà complète : Popote invite à la corriger plutôt qu'à la garder telle quelle.
      if (draft.source === 'correction') return { pot: 'parole', said: texts.correction }
      if (draft.questions.length === 0 && draft.missing.length === 0)
        return { pot: 'joie', said: texts.allThere(draft.values === null ? null : formatAmount(draft.values.kcal, 'kcal')) }
      return { pot: 'parole', said: draft.source === 'manual' ? texts.written : texts.read }
  }
}

/**
 * Le retour d'un brouillon : à l'ajout d'une recette ; pour une correction, à l'écran d'avant, sa fiche (le brouillon ne dit pas
 * quelle recette il corrige), ou aux recettes s'il a été ouvert d'un lien.
 */
function BackLink({ correction }: { correction: boolean }) {
  const router = useRouter()
  const canGoBack = useCanGoBack()
  if (!correction)
    return (
      <Link to="/recettes/ajouter" aria-label={texts.back} className={classes('lien', ROUND)}>
        <Retour className="size-5" />
      </Link>
    )
  return (
    <Link
      to="/recettes"
      aria-label={texts.backFromCorrection}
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

/** Le titre et les lignes qu'une phrase vient de changer ou d'ajouter, sur la version qu'elle a écrite. */
function changedBy(draft: ReadyDraft, outcome: DraftWriteOutcome | null): Changed {
  if (outcome?.kind !== 'adjusted' || outcome.version !== draft.version) return UNCHANGED
  return {
    title: outcome.changes.some(({ part }) => part === 'title'),
    lines: new Set(outcome.changes.flatMap((change) => (change.part === 'title' || change.change === 'removed' ? [] : [change.id]))),
  }
}

/**
 * Le brouillon d'une recette (spec § 8.2), gardé par le serveur : on peut le quitter au milieu et y revenir par son adresse. Il se
 * relit tant que la lecture tourne (`draftOptions`), dit pourquoi elle a échoué, et un brouillon déjà gardé mène à sa recette.
 * Lu d'un texte qui contient plusieurs recettes, il demande d'abord s'il les garde ensemble ou séparées (§ 8.4). Lu, il pose ses
 * questions une à une (§ 8.3) ; une réponse ou ce choix donné, le focus va à la question suivante, ou à Popote quand tout y est.
 * Une recette se réécrit en parlant : inventée, elle s'ajuste ou cède la place à une autre idée (§ 8.5), et ce que l'invention a
 * dit d'elle (quoi acheter, les allergies) voyage dans l'historique (`InventionMemory`) ; lue ou écrite, Popote y corrige ce qui ne va
 * pas et récapitule ce qu'elle a changé (§ 8.4).
 */
export function RecipeDraftScreen() {
  const { id } = route.useParams()
  const navigate = route.useNavigate()
  const memory = useLocation({ select: (location) => recalled(location.state.invention) })
  const { data: draft } = useSuspenseQuery(draftOptions(id))
  const bubble = useRef<HTMLParagraphElement>(null)
  const prompt = useRef<HTMLParagraphElement>(null)
  const keptMessage = useRef<HTMLHeadingElement>(null)
  const [movedOn, setMovedOn] = useState(0)
  const [phrase, setPhrase] = useState('')
  const dishPhoto = useDishPhoto(id)
  const resting = usePopoteResting()
  const writes = useDraftWrites(id, {
    onMovedOn: () => setMovedOn((count) => count + 1),
    onAdjusted: (result) => {
      setPhrase('')
      if (draft.source !== 'invented') return
      void navigate({
        to: '/recettes/brouillon/$id',
        params: { id },
        replace: true,
        state: (previous) => ({ ...previous, invention: { request: previous.invention?.request ?? null, ...result } }),
      })
    },
    onInvented: (draftId, next) =>
      void navigate({ to: '/recettes/brouillon/$id', params: { id: draftId }, state: (previous) => ({ ...previous, invention: next }) }),
    onKept: dishPhoto.kept,
  })
  useEffect(() => {
    if (movedOn > 0) (prompt.current ?? bubble.current)?.focus()
  }, [movedOn])

  if (writes.keptRecipe !== null) {
    return (
      <Screen className="relative min-h-dvh overflow-clip">
        <Sun variant="ciel" />
        <div className="relative z-10 mx-auto flex w-full max-w-200 flex-col gap-4 px-4 pt-4 pb-32">
          <header>
            <BackLink correction={draft.source === 'correction'} />
          </header>
          <KeptEnd recipeId={writes.keptRecipe} message={keptMessage}>
            <DishPhotoStatus sending={dishPhoto.sending} retry={dishPhoto.retry} />
            <SessionOffer recipeId={writes.keptRecipe} onDecline={() => keptMessage.current?.focus()} />
          </KeptEnd>
        </div>
      </Screen>
    )
  }
  if (draft.state === 'kept') {
    return draft.recipe_id === null ? (
      <Navigate to="/recettes" replace />
    ) : (
      <Navigate to="/recettes/$id" params={{ id: draft.recipe_id }} replace />
    )
  }
  const invented = draft.source === 'invented'
  const popote = writes.inventing
    ? { pot: 'reflexion' as const, said: invented ? invention.inventing : fix.fixing }
    : said(draft, writes.outcome, memory, resting)
  const request = memory?.request ?? null
  // Les recettes d'un même texte attendent leur choix avant tout le reste : questions, corrections, « Garder ».
  const choosing = draft.state === 'ready' && draft.parts.length > 0 ? draft : null
  const ready = draft.state === 'ready' && choosing === null ? draft : null
  const question = ready?.questions[0]
  const deleted = writes.outcome?.kind === 'recipe_deleted' ? writes.outcome : null

  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun variant="ciel" />
      <div className="relative z-10 mx-auto flex w-full max-w-200 flex-col gap-4 px-4 pt-4 pb-32">
        <header>
          <BackLink correction={draft.source === 'correction'} />
        </header>
        <div className="flex items-center gap-2">
          <Pot etat={popote.pot} className="size-24 shrink-0" />
          <Bubble ref={bubble} tabIndex={-1} announce className="min-w-0 flex-auto text-texte">
            {typeof popote.said === 'string' ? (
              popote.said
            ) : (
              <>
                <strong>{popote.said.strong}</strong>
                {popote.said.after}
              </>
            )}
          </Bubble>
        </div>
        {writes.outcome?.kind === 'replaced' && (
          <Link to="/recettes/$id" params={{ id: writes.outcome.recipeId }} className="bouton self-start">
            {texts.correctionRefused.seeCopy}
          </Link>
        )}
        {deleted !== null && ready !== null && (
          <Button className="self-start" busy={writes.busy} onClick={() => writes.keepAsNew(ready.version, deleted.force)}>
            {texts.correctionRefused.keepAsNew}
          </Button>
        )}
        {writes.outcome?.kind === 'separated' && (
          <ul className="flex flex-wrap gap-3">
            {writes.outcome.others.map((other) => (
              <li key={other.id}>
                <Link to="/recettes/brouillon/$id" params={{ id: other.id }} className="bouton">
                  {texts.parts.open(other.title)}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {draft.state === 'ready' && invented && memory?.allergiesUnknown === true && <p>{invention.allergiesUnknown}</p>}
        {choosing !== null && (
          <DraftParts draft={choosing} busy={writes.busy} onSplit={(mode) => writes.split(choosing.version, mode, choosing.parts)} />
        )}
        {question !== undefined && ready !== null && (
          <DraftQuestionCard
            key={question.id}
            draft={ready}
            question={question}
            busy={writes.busy}
            onAnswer={(answer) => writes.answer(question.id, answer)}
            promptRef={prompt}
          />
        )}
        {ready !== null && (
          <DraftTicket
            draft={ready}
            busy={writes.busy}
            onEdit={(next) => writes.edit(ready.version, next)}
            marks={{ toBuy: new Set(memory?.toBuy.map((food) => food.id)), changed: changedBy(ready, writes.outcome) }}
          />
        )}
        {draft.state !== 'ready' && <h1 className="sr-seul">{addRecipe.heading}</h1>}
        {ready !== null && (ready.ingredients.length > 0 || ready.steps.length > 0) && (
          <DraftAdjust
            words={invented ? invention.adjusting : fix.adjusting}
            busy={writes.busy}
            resting={resting}
            phrase={phrase}
            onPhrase={setPhrase}
            onAdjust={(cleaned) => writes.adjust(ready.version, cleaned)}
            onAnother={
              !invented || request === null ? null : () => writes.another({ ...request, titles: excluding(request.titles, ready.title) })
            }
          />
        )}
        {ready !== null && dishPhoto.photo !== null && (
          <DishPhotoChoice photo={dishPhoto.photo} chosen={dishPhoto.chosen} onChoose={dishPhoto.choose} />
        )}
        {ready !== null && <KeepBar draft={ready} busy={writes.busy} onKeep={(force) => writes.keep(ready.version, force)} />}
        {draft.state === 'failed' && (
          <Link to={invented ? '/recettes/inventer' : '/recettes/ajouter'} className="bouton self-start">
            {addRecipe.again}
          </Link>
        )}
      </div>
    </Screen>
  )
}
