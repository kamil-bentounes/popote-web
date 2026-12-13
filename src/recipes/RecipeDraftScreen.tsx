import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, Navigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { draftOptions, type Draft } from '../api/ressources/recipe-drafts'
import { phraseDErreur } from '../etats/phrase-erreur'
import { addRecipe, recipeDraft as texts, type Said } from '../textes/recipe-drafts'
import { Bubble } from '../ui/Bubble'
import { classes } from '../ui/classes'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { Retour } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { KeepBar, KeptEnd } from './DraftKeep'
import { DraftQuestionCard } from './DraftQuestionCard'
import { DraftTicket } from './DraftTicket'
import { formatAmount } from './format'
import { useDraftWrites, type DraftWriteOutcome } from './useDraftWrites'

const route = getRouteApi('/_connecte/recettes/brouillon/$id')

const ROUND =
  'grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit'

function said(draft: Exclude<Draft, { state: 'kept' }>, outcome: DraftWriteOutcome | null): { pot: EtatMarmite; said: Said | string } {
  if (outcome?.kind === 'moved') return { pot: 'parole', said: texts.moved }
  if (outcome?.kind === 'failed') return { pot: 'inquiet', said: phraseDErreur(outcome.error).phrase }
  switch (draft.state) {
    case 'reading':
      return { pot: 'reflexion', said: texts.reading }
    case 'failed':
      return { pot: 'inquiet', said: addRecipe.failure(draft.reason, draft.source) }
    case 'ready':
      if (draft.questions.length === 0 && draft.missing.length === 0)
        return { pot: 'joie', said: texts.allThere(draft.values === null ? null : formatAmount(draft.values.kcal, 'kcal')) }
      return { pot: 'parole', said: draft.source === 'manual' ? texts.written : texts.read }
  }
}

/**
 * Le brouillon d'une recette (spec § 8.2), gardé par le serveur : on peut le quitter au milieu et y revenir par son adresse. Il se
 * relit tant que la lecture tourne (`draftOptions`), dit pourquoi elle a échoué, et un brouillon déjà gardé mène à sa recette.
 * Lu, il pose ses questions une à une (§ 8.3) ; une réponse donnée, le focus va à la question suivante, ou à Popote quand tout y
 * est.
 */
export function RecipeDraftScreen() {
  const { id } = route.useParams()
  const { data: draft } = useSuspenseQuery(draftOptions(id))
  const bubble = useRef<HTMLParagraphElement>(null)
  const prompt = useRef<HTMLParagraphElement>(null)
  const [answers, setAnswers] = useState(0)
  const writes = useDraftWrites(id, { onAnswered: () => setAnswers((count) => count + 1) })
  useEffect(() => {
    if (answers > 0) (prompt.current ?? bubble.current)?.focus()
  }, [answers])

  if (writes.keptRecipe !== null) {
    return (
      <Screen className="relative min-h-dvh overflow-hidden">
        <Sun variant="ciel" />
        <div className="relative z-10 mx-auto w-full max-w-200 px-4 pt-4 pb-32">
          <KeptEnd recipeId={writes.keptRecipe} />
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
  const popote = said(draft, writes.outcome)
  const question = draft.state === 'ready' ? draft.questions[0] : undefined

  return (
    <Screen className="relative min-h-dvh overflow-hidden">
      <Sun variant="ciel" />
      <div className="relative z-10 mx-auto flex w-full max-w-200 flex-col gap-4 px-4 pt-4 pb-32">
        <header>
          <Link to="/recettes/ajouter" aria-label={texts.back} className={classes('lien', ROUND)}>
            <Retour className="size-5" />
          </Link>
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
        {question !== undefined && draft.state === 'ready' && (
          <DraftQuestionCard
            key={question.id}
            draft={draft}
            question={question}
            busy={writes.busy}
            onAnswer={(answer) => writes.answer(question.id, answer)}
            promptRef={prompt}
          />
        )}
        {draft.state === 'ready' ? (
          <DraftTicket draft={draft} busy={writes.busy} onEdit={(next) => writes.edit(draft.version, next)} />
        ) : (
          <h1 className="sr-seul">{addRecipe.heading}</h1>
        )}
        {draft.state === 'ready' && <KeepBar draft={draft} busy={writes.busy} onKeep={(force) => writes.keep(draft.version, force)} />}
        {draft.state === 'failed' && (
          <Link to="/recettes/ajouter" className="bouton self-start">
            {addRecipe.again}
          </Link>
        )}
      </div>
    </Screen>
  )
}
