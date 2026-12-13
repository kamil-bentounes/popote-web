import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { help } from '../../textes/help'
import { settings } from '../../textes/settings'
import { SoonSheet } from '../../today/SoonSheet'
import { Bug, Help } from '../../ui/icones'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { MyReports } from './MyReports'

/**
 * « Aide et bugs » (spec § 10) : deux tuiles, puis « Mes signalements ». « Une question » ouvrira Popote, qui répond sur l'appli ; d'ici
 * là, la feuille « Bientôt ».
 */
export function HelpScreen({ arrived }: { arrived: string | undefined }) {
  const [asking, setAsking] = useState(false)
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{settings.cards.help}</h1>
      <ul aria-label={help.tiles} className="cartes-reglages">
        <li>
          <button type="button" className="carte-reglage carte-reglage--ciel" onClick={() => setAsking(true)}>
            <span className="carte-reglage-signe">
              <Help />
            </span>
            {help.question}
          </button>
        </li>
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
      <SoonSheet open={asking} onClose={() => setAsking(false)}>
        <p>{help.questionSoon}</p>
      </SoonSheet>
    </Screen>
  )
}
