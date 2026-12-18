import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { help } from '../../textes/help'
import { settings } from '../../textes/settings'
import { useOpenPopote } from '../../today/open-popote'
import { usePopoteResting } from '../../today/usePopoteView'
import { Bug, Help } from '../../ui/icones'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { MyReports } from './MyReports'

/**
 * « Aide et bugs » (spec § 10) : deux tuiles, puis « Mes signalements ». « Une question » ouvre Popote, qui répond sur l'appli ; sans
 * Popote (une personne sans foyer), pas de tuile. Au repos (P9), Popote ne répond pas : la tuile s'éteint et dit pourquoi, au lieu
 * d'ouvrir une feuille muette ou de viser le champ éteint de sa colonne.
 */
export function HelpScreen({ arrived }: { arrived: string | undefined }) {
  const openPopote = useOpenPopote()
  const resting = usePopoteResting()
  const restingId = useId()
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{settings.cards.help}</h1>
      <ul aria-label={help.tiles} className="cartes-reglages">
        {openPopote !== null && (
          <li>
            <button
              type="button"
              className="carte-reglage carte-reglage--ciel aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
              aria-disabled={resting || undefined}
              aria-describedby={resting ? restingId : undefined}
              onClick={resting ? undefined : openPopote}
            >
              <span className="carte-reglage-signe">
                <Help />
              </span>
              {help.question}
            </button>
          </li>
        )}
        <li>
          <Link to="/reglages/aide/bug" search={{ ecran: 'reglages/aide' }} className="carte-reglage carte-reglage--tomate">
            <span className="carte-reglage-signe">
              <Bug />
            </span>
            {help.report}
          </Link>
        </li>
      </ul>
      {openPopote !== null && resting && (
        <p id={restingId} className="text-note">
          {help.questionResting}
        </p>
      )}
      <MyReports arrived={arrived} />
    </Screen>
  )
}
