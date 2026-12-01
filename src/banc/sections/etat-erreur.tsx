import type { Section } from '../section'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { ContenuErreur } from '../../etats/ErreurEcran'
import { etats } from '../../textes/etats'
import { LinkButton } from '../../ui/LinkButton'

// Des erreurs inventées : la référence est un identifiant d'exemple, le `detail` un texte piège que l'écran ne doit jamais montrer.
const DE_L_API = new ErreurApi({
  status: 500,
  title: 'Internal Server Error',
  type: 'https://notre-popote.fr/problemes/erreur_interne',
  detail: 'NullPointerException at com.exemple.Service.execute(Service.java:42)',
  instance: 'req_exemple_01',
})
const DE_RESEAU = new ErreurReseau('coupure', { cause: new TypeError('Failed to fetch') })
const INATTENDUE = new TypeError('x is undefined')
const MODULE = new TypeError('Failed to fetch dynamically imported module: https://exemple.test/assets/entrer-abc.js')

const scene = (erreur: unknown) => (
  <div className="scene scene--erreur">
    <ContenuErreur erreur={erreur} reessayer={() => undefined} retour={<LinkButton>{etats.retourAccueil}</LinkButton>} />
  </div>
)

/**
 * L'écran d'erreur d'une route (F19) : le contenu seul, en scène (le vrai est dans la coque, sous le lien d'évitement). Une erreur de l'API
 * (la phrase de son `type` et la référence ; son `title` et son `detail`, en anglais ici, n'apparaissent pas), une coupure de réseau,
 * une erreur inattendue (la phrase générique) et un morceau de code introuvable. Les erreurs qu'on ne peut pas réessayer (404, 403) n'ont ni bouton ni aide : ils sont dans les tests. Sans pendant dans `reference.html`.
 */
export const section: Section = {
  titre: 'Écran d’erreur',
  colonne: 320,
  cas: [
    { legende: 'Une erreur de l’API : la phrase de son type, et la référence à donner', rendu: scene(DE_L_API) },
    { legende: 'Le réseau est coupé : la phrase du catalogue, sans référence', rendu: scene(DE_RESEAU) },
    { legende: 'Une erreur inattendue : la phrase générique, rien du message d’origine', rendu: scene(INATTENDUE) },
    { legende: 'Un morceau de code introuvable : la phrase dit de vérifier la connexion', rendu: scene(MODULE) },
  ],
}
