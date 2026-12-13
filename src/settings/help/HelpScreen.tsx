import { Link } from '@tanstack/react-router'
import { help } from '../../textes/help'
import { settings } from '../../textes/settings'
import { useOpenPopote } from '../../today/open-popote'
import { Bug, Help } from '../../ui/icones'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { MyReports } from './MyReports'

/**
 * « Aide et bugs » (spec § 10) : deux tuiles, puis « Mes signalements ». « Une question » ouvre Popote, qui répond sur l'appli ; sans
 * Popote (une personne sans foyer), pas de tuile.
 */
export function HelpScreen({ arrived }: { arrived: string | undefined }) {
  const openPopote = useOpenPopote()
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{settings.cards.help}</h1>
      <ul aria-label={help.tiles} className="cartes-reglages">
        {openPopote !== null && (
          <li>
            <button type="button" className="carte-reglage carte-reglage--ciel" onClick={openPopote}>
              <span className="carte-reglage-signe">
                <Help />
              </span>
              {help.question}
            </button>
          </li>
        )}
        <li>
          <Link to="/reglages/aide/signaler" search={{ ecran: 'reglages/aide' }} className="carte-reglage carte-reglage--tomate">
            <span className="carte-reglage-signe">
              <Bug />
            </span>
            {help.report}
          </Link>
        </li>
      </ul>
      <MyReports arrived={arrived} />
    </Screen>
  )
}
