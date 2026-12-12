import { Link } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { useMoi } from '../api/ressources/moi'
import { DecorEntree } from '../entrer/DecorEntree'
import { compte as textes } from '../textes/compte'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Enter } from '../ui/Enter'
import { TelechargerMesDonnees } from './TelechargerMesDonnees'

const JOUR_MS = 86_400_000
const date = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' })

/** Les jours qui restent avant l'effacement, le dernier entamé compté pour un ; aucun une fois l'heure passée (la tâche du jour efface). */
const joursRestants = (effacement: string, maintenant: number) => Math.ceil((Date.parse(effacement) - maintenant) / JOUR_MS)

/**
 * `/sans-foyer` (spec « Entrer », § 4.10) : la personne est partie, ou on l'a retirée. Ce qui reste : le décompte avant l'effacement de son
 * compte, ses données à télécharger, une nouvelle invitation (le lien du mail, sur cet appareil), ou tout supprimer tout de suite. Sans
 * départ connu (l'API ne dit ni quand ni pourquoi), la page n'a que son titre et ses gestes.
 */
export function PageSansFoyer() {
  const { data: moi } = useMoi()
  const [maintenant] = useState(Date.now)
  const [invitationOuverte, setInvitationOuverte] = useState(false)
  const invitationId = useId()
  // Le contrat épinglé les dit encore facultatifs : la route du départ (API #303) les rend toujours, nuls dans un foyer.
  const parti = moi.left_household_at ?? null
  const effacement = moi.scheduled_deletion_at ?? null
  const raison = moi.left_reason ?? null
  const autre = moi.other_member_first_name ?? null
  const depuis = parti === null ? null : date.format(new Date(parti))
  const efface = effacement === null ? null : date.format(new Date(effacement))
  const jours = effacement === null ? 0 : joursRestants(effacement, maintenant)

  return (
    <DecorEntree soleil="ciel" marmite="inquiet" disposition="issue">
      <div className="flex flex-col gap-3 pt-6 pb-8 text-center min-[900px]:pt-0 min-[900px]:pb-0">
        {jours > 0 && (
          <Enter rang={1}>
            <Badge tone="lilas">{textes.encoreNJours(jours)}</Badge>
          </Enter>
        )}
        <Enter rang={2}>
          <h1 className="titre text-titre-m">
            {raison === 'removed' ? textes.tuNEsPlusDansLeFoyer : raison === 'left' ? textes.tuAsQuitteLeFoyer : textes.tuNAsPasDeFoyer}
          </h1>
        </Enter>
        {(raison === 'left' || raison === 'removed') && depuis !== null && efface !== null && (
          <Enter rang={3}>
            <p className="text-gris">{raison === 'removed' ? textes.depuisRetiree(depuis, autre, efface) : textes.depuisPartie(depuis, autre, efface)}</p>
          </Enter>
        )}
        <Enter rang={4} className="mt-3 flex flex-col gap-3">
          <TelechargerMesDonnees variant="jaune" />
          <Button variant="blanc" aria-expanded={invitationOuverte} aria-controls={invitationId} onClick={() => setInvitationOuverte((avant) => !avant)}>
            {textes.nouvelleInvitation}
          </Button>
          <p id={invitationId} hidden={!invitationOuverte} className="text-gris">
            {textes.ouvreLeLien}
          </p>
          <Link to="/compte/supprimer" className="lien lien--danger self-center">
            {textes.supprimerMaintenant}
          </Link>
        </Enter>
      </div>
    </DecorEntree>
  )
}
