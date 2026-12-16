import { getRouteApi, Link, useLocation, useRouter } from '@tanstack/react-router'
import { useId, useState, type FormEvent } from 'react'
import { WISH_MAX, type Scope } from '../api/ressources/recipe-drafts'
import { Choices } from '../budget/setup/Choices'
import { invention as texts, type Said } from '../textes/recipe-drafts'
import { usePopoteResting } from '../today/usePopoteView'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Fleche } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { cleanSaying, sayingRefusal, useInvention } from './useInvention'

const route = getRouteApi('/_connecte/recettes/inventer')

const SCOPES: { value: Scope; text: string }[] = (['fridge', 'plus3', 'free'] as const).map((scope) => ({
  value: scope,
  text: texts.scope[scope],
}))

/**
 * « Invente-moi une recette » (spec du monde Cuisiner, § 8.5) : une envie et un périmètre, que l'API change en une recette de 4 parts
 * dans un brouillon, puis le brouillon s'ouvre. Après un échec, l'envie reste dans son champ ; la redonner après une coupure rejoue
 * la même invention.
 */
export function InventScreen() {
  const navigate = route.useNavigate()
  const router = useRouter()
  const fromRecipes = useLocation({ select: (location) => location.state.fromRecipes === true })
  const fieldId = useId()
  const [scope, setScope] = useState<Scope>('fridge')
  const [wish, setWish] = useState('')
  const [error, setError] = useState<string>()
  const resting = usePopoteResting(true)
  const invention = useInvention(
    (id, memory) =>
      void navigate({ to: '/recettes/brouillon/$id', params: { id }, state: (previous) => ({ ...previous, invention: memory }) }),
  )

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (resting) return
    const cleaned = cleanSaying(wish)
    const refusal = sayingRefusal(cleaned, texts.wishRefused)
    if (refusal === null) invention.invent({ wish: cleaned, scope, titles: [] })
    else setError(refusal)
  }
  const popote: Said | string = invention.busy ? texts.inventing : resting ? texts.resting : (invention.failure ?? texts.hello)
  const pot = invention.busy ? 'reflexion' : resting ? 'sommeil' : invention.failure === null ? 'parole' : 'inquiet'

  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun variant="ciel" />
      <div className="relative z-10 mx-auto flex w-full max-w-200 flex-col gap-4 px-4 pt-4 pb-32">
        <header className="flex items-center gap-2">
          <Link
            to={fromRecipes ? '/recettes' : '/recettes/ajouter'}
            aria-label={fromRecipes ? texts.backToRecipes : texts.back}
            onClick={(event) => {
              if (!fromRecipes) return
              // L'historique rend la liste telle qu'on l'a quittée, avec sa recherche et ses filtres.
              event.preventDefault()
              router.history.back()
            }}
            className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit"
          >
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="titre text-titre-l">{texts.heading}</h1>
        </header>
        <div className="flex items-center gap-2">
          <Pot etat={pot} className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {typeof popote === 'string' ? (
              popote
            ) : (
              <>
                <strong>{popote.strong}</strong>
                {popote.after}
              </>
            )}
          </Bubble>
        </div>
        <form noValidate onSubmit={submit} className="bloc flex flex-col gap-4 p-5">
          <Choices legend={texts.scopes} hiddenLegend name={`${fieldId}-scope`} options={SCOPES} value={scope} onChange={setScope} />
          <Field
            label={texts.wish}
            autoComplete="off"
            enterKeyHint="send"
            // Une marge au-delà de la borne : une envie trop longue se dit, plutôt que d'être coupée sans un mot au collage.
            maxLength={WISH_MAX * 2}
            aide={texts.wishHelp}
            erreur={error}
            disabled={resting}
            value={wish}
            onChange={(event) => {
              setWish(event.target.value)
              setError(undefined)
            }}
          />
          <Button type="submit" busy={invention.busy} disabled={resting}>
            {texts.invent}
          </Button>
        </form>
      </div>
    </Screen>
  )
}
