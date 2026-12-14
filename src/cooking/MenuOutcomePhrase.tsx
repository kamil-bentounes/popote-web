import { StrongPhrase } from '../budget/StrongPhrase'
import { phraseDErreur } from '../etats/phrase-erreur'
import { cooking as texts } from '../textes/cooking'
import { RECIPES_MAX, type MenuOutcome } from './useMenuWrites'

/** Ce que Popote dit du dernier appui : au menu, et sous une recette qu'on vient de garder. */
export function MenuOutcomePhrase({ outcome }: { outcome: MenuOutcome }) {
  switch (outcome.kind) {
    case 'short':
      return <StrongPhrase phrase={texts.menu.goAnyway(outcome.missing)} />
    case 'no_servings':
      return <StrongPhrase phrase={texts.menu.noServings} />
    case 'never':
      return texts.menu.never
    case 'too_many_recipes':
      return texts.menu.tooManyRecipes(RECIPES_MAX)
    case 'stale':
      return texts.menu.stale
    case 'too_late':
      return texts.menu.tooLate
    case 'failed':
      return phraseDErreur(outcome.error).phrase
  }
}
