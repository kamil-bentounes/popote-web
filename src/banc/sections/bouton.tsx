import type { Section } from '../section'
import { Button } from '../../ui/Button'
import { HoldButton } from '../../ui/HoldButton'
import { LinkButton } from '../../ui/LinkButton'

const MAINTIEN = { onHold: () => undefined, label: 'Maintiens pour supprimer', doneLabel: 'Supprimé', preuveFaite: true } as const

/** La section « Bouton » de `reference.html` : le bouton, le petit bouton et les deux liens d'action. */
export const section: Section = {
  reference: 'Bouton',
  cas: [
    { legende: 'Principal, au repos', reference: 'Principal, au repos', rendu: <Button>Continuer</Button> },
    { legende: 'Appuyé (:active)', reference: 'Appuyé', rendu: <Button data-appuye>Continuer</Button> },
    { legende: 'Occupé (aria-busy)', reference: 'Occupé', rendu: <Button busy>Un instant</Button> },
    { legende: 'Désactivé', reference: 'Désactivé', rendu: <Button disabled>Continuer</Button> },
    { legende: 'Jaune', reference: 'Jaune', rendu: <Button variant="jaune">Envoyer l’invitation</Button> },
    { legende: 'Blanc', reference: 'Blanc', rendu: <Button variant="blanc">Recevoir un code</Button> },
    { legende: 'Danger', reference: 'Danger', rendu: <Button variant="danger">Supprimer</Button> },
    {
      legende: 'Petit bouton, lien, lien de danger',
      reference: 'Petit bouton, lien, lien de danger',
      rendu: (
        <div className="rangee">
          <Button variant="blanc" size="petit">Renvoyer</Button>
          <LinkButton>Annuler</LinkButton>
          <LinkButton variant="danger">Quitter Popote</LinkButton>
        </div>
      ),
    },
    // Le bouton à maintenir (F10) : le premier est vivant (maintien, deux appuis brefs) ; les trois suivants figent un état que la référence ne montre pas.
    { legende: 'À maintenir 2 s, au repos', reference: 'À maintenir', rendu: <HoldButton {...MAINTIEN} /> },
    { legende: 'À maintenir : tenu à mi-course', rendu: <HoldButton {...MAINTIEN} forceEtat="tenu" /> },
    { legende: 'À maintenir : armé (un appui bref)', rendu: <HoldButton {...MAINTIEN} forceEtat="arme" /> },
    { legende: 'À maintenir : abouti', rendu: <HoldButton {...MAINTIEN} forceEtat="abouti" /> },
    { legende: 'À maintenir : sans preuve d’identité', rendu: <HoldButton {...MAINTIEN} preuveFaite={false} /> },
    // Sans pendant dans la référence : le bouton en pause (aria-disabled, focalisable) du compte à rebours de F20.
    { legende: 'En pause (aria-disabled), focalisable', rendu: <Button pause>Renvoyer dans 30 s</Button> },
  ],
}
