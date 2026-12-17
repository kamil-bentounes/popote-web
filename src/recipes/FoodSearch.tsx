import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { foodReferencesOptions, FOOD_SEARCH_MIN, type FoodReference } from '../api/ressources/food-references'
import { phraseDErreur } from '../etats/phrase-erreur'
import { draftQuestions as texts } from '../textes/recipe-drafts'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'

/**
 * Chercher un aliment du référentiel par son nom, et le choisir d'un appui : pour répondre à Popote, ou corriger une ligne.
 * Ouverte par un bouton (`focusOnOpen`), elle prend le focus : sinon le clavier resterait sur ce bouton.
 */
export function FoodSearch({
  busy,
  focusOnOpen,
  onPick,
}: {
  busy: boolean
  focusOnOpen: boolean
  onPick: (food: FoodReference) => void
}) {
  const [search, setSearch] = useState('')
  const asked = search.trim()
  const { data, error } = useQuery(foodReferencesOptions(asked))
  const found = asked.length >= FOOD_SEARCH_MIN ? data?.items : undefined
  return (
    <div className="flex flex-col gap-2">
      <Field
        label={texts.searchLabel}
        type="search"
        autoComplete="off"
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- ouverte par un bouton, la recherche est ce qu'on vient de demander
        autoFocus={focusOnOpen}
        maxLength={80}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        // Dans une ligne en correction, Entrée enverrait la ligne : la recherche, elle, n'a rien à envoyer.
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault()
        }}
      />
      {error !== null && <p role="alert">{phraseDErreur(error).phrase}</p>}
      {found?.length === 0 && <output>{texts.noFood}</output>}
      {found !== undefined && found.length > 0 && (
        <ul aria-label={texts.searchLabel} className="flex flex-wrap gap-2">
          {found.map((food) => (
            <li key={food.id}>
              <Button variant="blanc" size="petit" pause={busy} onClick={() => onPick(food)}>
                {food.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
