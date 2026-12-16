import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { cookingStateOptions } from '../api/ressources/cooking'
import { recipeSheetOptions, SERVINGS_MAX } from '../api/ressources/recipes'
import { MenuOutcomePhrase } from '../cooking/MenuOutcomePhrase'
import { useMenuWrites } from '../cooking/useMenuWrites'
import { recipeDraft } from '../textes/recipe-drafts'
import { Button } from '../ui/Button'

const texts = recipeDraft.kept.session

/**
 * « Je l'ajoute à la session ? » (spec § 8.4), sous une recette tout juste gardée, seulement si une session est au menu, avec les
 * parts que la recette écrit, comme au menu. La session est celle de la première lecture : si elle quitte le menu entre-temps, la
 * réponse de l'API le dit, la question ne disparaît pas sans un mot. Une lecture en panne ne pose pas la question : la recette, elle,
 * est gardée. La réponse emporte les boutons, et le focus avec : « Oui » le pose sur « C'est au menu. », « Pas cette fois » le rend à
 * l'écran (`onDecline`).
 */
export function SessionOffer({ recipeId, onDecline }: { recipeId: string; onDecline: () => void }) {
  const { data: state } = useQuery(cookingStateOptions)
  const [menuId, setMenuId] = useState<string | null>(null)
  const menu = state?.sessions.find((session) => session.state === 'menu')
  if (menuId === null && menu !== undefined) setMenuId(menu.id)
  const { data: sheet } = useQuery({ ...recipeSheetOptions(recipeId, undefined), enabled: menuId !== null })
  if (menuId === null || sheet === undefined || sheet.recipe_servings === null) return null
  return (
    <Offer sessionId={menuId} recipeId={recipeId} servings={Math.min(sheet.recipe_servings, SERVINGS_MAX)} onDecline={onDecline} />
  )
}

function Offer({
  sessionId,
  recipeId,
  servings,
  onDecline,
}: {
  sessionId: string
  recipeId: string
  servings: number
  onDecline: () => void
}) {
  const writes = useMenuWrites(sessionId)
  const [answer, setAnswer] = useState<'yes' | 'no' | null>(null)
  const added = useRef<HTMLOutputElement>(null)
  const busy = writes.pending.has(recipeId)
  // Une recette déjà au menu (retenue sur l'autre téléphone) ne laisse pas de refus : elle y est, comme si l'envoi avait abouti.
  const retained = answer === 'yes' && !busy && writes.outcome === null
  useEffect(() => {
    if (retained) added.current?.focus()
  }, [retained])
  if (answer === 'no') return null
  if (retained) {
    return (
      <>
        <output ref={added} tabIndex={-1}>
          {texts.added}
        </output>
        <Link to="/cuisiner/session/$id" params={{ id: sessionId }} className="bouton bouton--blanc">
          {texts.see}
        </Link>
      </>
    )
  }
  return (
    <>
      <output>{writes.outcome === null ? texts.ask : <MenuOutcomePhrase outcome={writes.outcome} />}</output>
      <div className="flex flex-wrap justify-center gap-3">
        <Button
          variant="jaune"
          busy={busy}
          onClick={() => {
            setAnswer('yes')
            writes.retain(recipeId)
          }}
        >
          {texts.yes(servings)}
        </Button>
        <Button
          variant="blanc"
          pause={busy}
          onClick={() => {
            onDecline()
            setAnswer('no')
          }}
        >
          {texts.no}
        </Button>
      </div>
    </>
  )
}
