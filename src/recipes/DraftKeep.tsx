import { Link } from '@tanstack/react-router'
import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import type { ReadyDraft } from '../api/ressources/recipe-drafts'
import { recipeDraft as texts } from '../textes/recipe-drafts'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import { Stamp } from '../ui/Stamp'

/** Ce qui manque encore : les questions qui restent, et ce que seule la fiche peut donner (le titre, une ligne). Les parts, quand une question les demande déjà, ne comptent qu'une fois. */
function missingCount(draft: ReadyDraft): number {
  const asked = new Set(draft.questions.map((question) => question.kind))
  return draft.questions.length + draft.missing.filter((thing) => !(thing === 'servings' && asked.has('servings'))).length
}

/**
 * Le bas du récapitulatif (spec § 8.2, § 8.3) : « Il me manque N choses » et « Garder la recette », en pause tant qu'il manque le
 * titre, les parts, ou un ingrédient ou une étape. Avec des questions encore posées, « Garder quand même » : elles restent marquées
 * sur la fiche. Une recette inventée ne se garde pas avec une étape à vérifier (§ 8.6) : l'API la refuserait.
 */
export function KeepBar({ draft, busy, onKeep }: { draft: ReadyDraft; busy: boolean; onKeep: (force: boolean) => void }) {
  const count = missingCount(draft)
  const incomplete = draft.missing.length > 0
  const unverified = draft.source === 'invented' && draft.questions.some((question) => question.kind === 'verify_step')
  const force = !incomplete && draft.questions.length > 0
  return (
    <div className="flex flex-wrap items-center gap-3">
      {count > 0 && <p className="font-bold">{texts.missing(count)}</p>}
      {unverified && (
        <p>
          <strong>{texts.toVerify.strong}</strong>
          {texts.toVerify.after}
        </p>
      )}
      <Button variant={force ? 'blanc' : 'jaune'} busy={busy} pause={incomplete || unverified} onClick={() => onKeep(force)}>
        {force ? texts.keepAnyway : texts.keep}
      </Button>
    </div>
  )
}

/**
 * « Garder la recette » a gardé (spec § 8.4) : le tampon « Gardée » se pose sous les confettis, et la phrase, titre de l'écran, prend
 * le focus. Ce qui suit encore la recette (sa photo, la session au menu) se dit sous la phrase (`children`) ; l'écran garde la
 * phrase (`message`) pour y rendre le focus quand ce qui suit s'en va.
 */
export function KeptEnd({
  recipeId,
  message,
  children,
}: {
  recipeId: string
  message: RefObject<HTMLHeadingElement | null>
  children?: ReactNode
}) {
  const [burst, setBurst] = useState({ count: 0, origin: { x: 0, y: 0 } })
  useEffect(() => message.current?.focus(), [message])
  const celebrate = () => {
    const box = message.current?.getBoundingClientRect()
    setBurst({
      count: 1,
      origin: box === undefined ? { x: 0, y: 0 } : { x: box.left + box.width / 2, y: box.top },
    })
  }
  return (
    <section className="relative flex min-h-[50dvh] flex-col items-center justify-center gap-5 text-center">
      <Stamp onArrive={celebrate}>{texts.kept.stamp}</Stamp>
      <h1 ref={message} tabIndex={-1} data-focus-arrivee className="text-titre-s">
        <strong>{texts.kept.said}</strong>
      </h1>
      {children}
      <Link to="/recettes/$id" params={{ id: recipeId }} className="bouton bouton--jaune">
        {texts.kept.see}
      </Link>
      <Confetti className="fixed z-30" declencheur={burst.count} origine={burst.origin} />
    </section>
  )
}
