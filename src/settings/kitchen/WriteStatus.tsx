import { StaleKitchen } from '../../api/ressources/kitchen'
import { composants } from '../../textes/composants'
import { settings } from '../../textes/settings'
import { refusalText } from './refusal'

const textes = settings.kitchen

/**
 * « En attente. » et « Annuler », sous ce qui attend sa réponse. La région reste en place, vide, quand rien n'attend : un lecteur
 * d'écran dit alors l'attente dès qu'elle commence.
 */
export function WriteStatus({ pending, onCancel }: { pending: boolean; onCancel: () => void }) {
  return (
    <span className="reglage-attente">
      <output>{pending ? composants.enAttente : ''}</output>
      {pending && (
        <button type="button" className="lien" onClick={onCancel}>
          {composants.annuler}
        </button>
      )}
    </span>
  )
}

/** Le refus d'une écriture, sous ce qui l'a demandée : une cuisine changée entre-temps le dit d'abord, en gras. */
export function Refusal({ error }: { error: Error }) {
  return (
    <p role="alert" className="text-note text-erreur">
      {error instanceof StaleKitchen ? (
        <>
          <strong>{textes.stale.strong}</strong> {textes.stale.after}
        </>
      ) : (
        refusalText(error)
      )}
    </p>
  )
}
