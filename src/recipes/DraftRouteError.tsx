import { Link, type ErrorComponentProps } from '@tanstack/react-router'
import { useEffect } from 'react'
import { estRefus } from '../api/erreurs'
import { ErreurRoute } from '../etats/ErreurRoute'
import { ContenuIntrouvable } from '../etats/NonTrouvee'
import { navigation } from '../textes/navigation'
import { recipeDraft as texts } from '../textes/recipe-drafts'

/**
 * La frontière d'erreur d'un brouillon. Un brouillon que l'API ne trouve pas (un lien gardé, un brouillon échu, celui d'un autre membre)
 * n'est pas une panne : une page simple le dit, avec le retour aux recettes, sans référence ni « Signaler ». Toute autre erreur garde
 * l'écran d'erreur des routes.
 */
export function DraftRouteError(props: ErrorComponentProps) {
  if (estRefus(props.error, 404, 'brouillon_introuvable')) return <DraftGone />
  return <ErreurRoute {...props} />
}

function DraftGone() {
  // Le titre de la route dirait « Ta recette lue » : la page dit ce qu'elle montre (WCAG 2.4.2).
  useEffect(() => void (document.title = navigation.titreBrouillonIntrouvable), [])
  const back = (
    <Link to="/recettes" className="lien">
      {texts.backToRecipes}
    </Link>
  )
  return <ContenuIntrouvable titre={texts.gone.title} aide={texts.gone.help} retour={back} />
}
