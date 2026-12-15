import { Link, Outlet, useMatch } from '@tanstack/react-router'
import { settings as textes } from '../textes/settings'
import { Retour } from '../ui/icones'
import { SettingsTopics } from './SettingsTopics'

/**
 * Le cadre d'un sujet des réglages : le retour aux réglages au-dessus du sujet et, sur un grand écran, les sujets en colonne à sa gauche
 * (spec § 15). La page des réglages, elle, est déjà la liste des sujets : elle s'affiche seule.
 */
export function SettingsLayout({ inHousehold }: { inHousehold: boolean }) {
  const atHub = useMatch({ from: '/_connecte/reglages/', shouldThrow: false }) !== undefined
  // « Ce que j'ai retenu » s'ouvre depuis « La cuisine », « Ce que je mange » depuis « Mes objectifs », « Ce que je sais de toi » depuis « Popote et moi » : leur retour y mène.
  const atRemembered = useMatch({ from: '/_connecte/reglages/cuisine_/retenu', shouldThrow: false }) !== undefined
  const atFood = useMatch({ from: '/_connecte/reglages/objectifs_/ce-que-je-mange', shouldThrow: false }) !== undefined
  const atKnowledge = useMatch({ from: '/_connecte/reglages/popote_/savoir', shouldThrow: false }) !== undefined
  if (atHub) return <Outlet />
  const back = atRemembered
    ? { to: '/reglages/cuisine', label: textes.remembered.back }
    : atFood
      ? { to: '/reglages/objectifs', label: textes.food.back }
      : atKnowledge
        ? { to: '/reglages/popote', label: textes.popote.knowledge.back }
      : { to: '/reglages', label: textes.back }
  // Les sujets en colonne (`sujets-en-colonne:`) se décident aussi sur la place que laisse Popote, d'où le conteneur.
  return (
    <div className="@container">
      <div className="mx-auto sujets-en-colonne:grid sujets-en-colonne:max-w-300 sujets-en-colonne:grid-cols-[300px_minmax(0,1fr)] sujets-en-colonne:gap-7 sujets-en-colonne:px-7 sujets-en-colonne:pt-6">
        <div className="hidden sujets-en-colonne:block">
          <SettingsTopics inHousehold={inHousehold} compact />
        </div>
        <div className="min-w-0">
          <div className="px-4.5 pt-4 sujets-en-colonne:px-0 sujets-en-colonne:pt-0">
            <Link
              to={back.to}
              activeOptions={{ exact: true }}
              aria-label={back.label}
              className="bouton bouton--blanc bouton--petit size-11.5 p-0 text-[22px]"
            >
              <Retour />
            </Link>
          </div>
          <Outlet />
        </div>
      </div>
    </div>
  )
}
