import { today as texts } from '../textes/today'

/** « Bientôt », de biais sur le coin d'un bouton grisé dont l'écran n'est pas encore construit (le bouton porte `relative`). */
export function SoonMark() {
  return <span className="pastille absolute -top-3 -right-3 rotate-6 bg-jaune text-encre shadow-dur-petit">{texts.soon.title}</span>
}
