import { Link } from '@tanstack/react-router'
import { legalLinks } from '../textes/legal-links'
import { classes } from '../ui/classes'

/** Les deux pages publiques, là où on peut vouloir les lire : avant d'entrer, dans les réglages, et de l'une à l'autre. */
export function LegalLinks({ className }: { className?: string }) {
  return (
    <ul className={classes('flex flex-wrap justify-center gap-x-4', className)}>
      <li>
        <Link to="/confidentialite" className="lien inline-flex items-center">
          {legalLinks.privacy}
        </Link>
      </li>
      <li>
        <Link to="/conditions" className="lien inline-flex items-center">
          {legalLinks.terms}
        </Link>
      </li>
    </ul>
  )
}
