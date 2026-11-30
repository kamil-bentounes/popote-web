import type { Section } from '../section'
import { Field } from '../../ui/Field'

/** La section « Champ et cases de code » de `reference.html` : le champ ; les cases du code sont dans `cases-du-code.tsx`, fusionné ici par `reference`. */
export const section: Section = {
  reference: 'Champ et cases de code',
  cas: [
    {
      legende: 'Au repos, avec une aide',
      reference: 'Au repos, avec une aide',
      rendu: <Field label="Ton e-mail" type="email" placeholder="toi@exemple.fr" autoComplete="email" aide="Un code part vers cette adresse." />,
    },
    {
      legende: 'En erreur',
      // La référence écrit le message d'erreur comme légende du cas.
      reference: 'Il manque la fin de l’adresse',
      rendu: <Field label="Ton e-mail" type="email" defaultValue="lea@exemple" autoComplete="email" erreur="Il manque la fin de l’adresse, après le point." />,
    },
    { legende: 'Désactivé', reference: 'Désactivé', rendu: <Field label="Ton prénom" defaultValue="Léa" autoComplete="given-name" disabled /> },
  ],
}
