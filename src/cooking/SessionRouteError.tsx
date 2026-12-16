import { Link, type ErrorComponentProps } from '@tanstack/react-router'
import { useEffect } from 'react'
import { estRefus } from '../api/erreurs'
import { ErreurRoute } from '../etats/ErreurRoute'
import { ContenuIntrouvable } from '../etats/NonTrouvee'
import { cooking as texts } from '../textes/cooking'
import { navigation } from '../textes/navigation'
import { useHidesTalkBar } from '../today/talk-bar-visibility'

/**
 * La frontière d'erreur d'une session et de ses étapes. Une session que l'API ne trouve pas (un lien gardé, un second onglet, une session
 * d'un autre foyer) n'est pas une panne : une page simple le dit, avec le retour à Cuisiner, sans référence ni « Signaler ». Toute autre
 * erreur garde l'écran d'erreur des routes.
 */
export function SessionRouteError(props: ErrorComponentProps) {
  if (estRefus(props.error, 404, 'session_introuvable')) return <SessionGone />
  return <ErreurRoute {...props} />
}

function SessionGone() {
  useHidesTalkBar()
  // Le titre de la route dirait « Une session » : la page dit ce qu'elle montre (WCAG 2.4.2).
  useEffect(() => void (document.title = navigation.titreSessionIntrouvable), [])
  const back = (
    <Link to="/cuisiner" className="lien">
      {texts.backToWorld}
    </Link>
  )
  return <ContenuIntrouvable titre={texts.gone.title} aide={texts.gone.help} retour={back} />
}
