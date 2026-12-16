import * as m from 'motion/react-m'
import { useId, useState, type ChangeEvent, type ClipboardEvent, type InputHTMLAttributes, type Ref } from 'react'
import { code as textes } from '../textes/code'
import { nettoieLeCode } from './code'
import { classes } from './classes'
import { Coche, Croix } from './icones'
import { variantesTremblement } from './mouvement'
import { sans } from './nonInteractif'
import { useMouvementReduit } from './useMouvementReduit'

export type EtatDuCode = 'saisie' | 'juste' | 'faux'

const ETATS: readonly EtatDuCode[] = ['saisie', 'juste', 'faux']

// Le nom, la description et l'état du champ sont posés ici : un `aria-*` ou un `style` glissé par un appelant en JavaScript l'emporterait sur eux.
const A_NOUS = /^(aria-.*|style)$/

export type CodeCellsProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'id' | 'type' | 'inputMode' | 'autoComplete' | 'maxLength' | 'pattern' | 'value' | 'defaultValue' | 'onChange' | 'className' | 'children' | `aria-${string}`
> & {
  /** Le libellé du champ (« Ton code ») : son nom pour un lecteur d'écran, au-dessus des cases. */
  label: string
  /** Le jugement de l'écran sur le code. À repasser à `saisie` dans `onChange` : un code qu'on corrige n'est plus faux. */
  etat?: EtatDuCode
  /**
   * Ce que dit la région sous les cases, par état : un écran qui a sa propre voix (la note « Il marche 10 minutes. », « C'est le bon ! ») la pose ici, et le
   * catalogue du composant ne parle plus. Un état sans phrase garde celle du catalogue (`saisie` : aucune).
   */
  messages?: Partial<Record<EtatDuCode, string>>
  /** Le nombre de chiffres attendus ; 6 par défaut (le code reçu par mail). */
  longueur?: number
  /** Un code de départ (nettoyé) : il ne déclenche ni `onChange` ni `onComplete`. Le composant n'est pas contrôlé : pour vider le code, le parent change sa `key`. */
  defaultValue?: string
  /** À chaque changement du code, nettoyé (chiffres seulement, tronqué à `longueur`). */
  onChange?: (code: string) => void
  /**
   * Quand le code atteint `longueur` chiffres, avec ce code : une seule fois par code (un 7e chiffre ou un collage identique ne le redonne pas).
   * Un collage remplace tout le code. Pour passer de `faux` à `faux` (un autre code complet), les cases retremblent, mais la région `status` ne
   * change pas de texte : elle ne le redit pas.
   */
  onComplete?: (code: string) => void
  /** Pour le conteneur, non pour le champ. */
  className?: string
  /** Le champ réel, pour y poser le focus (React 19 : `ref` est une prop que le type doit déclarer). */
  ref?: Ref<HTMLInputElement>
}

/**
 * Les cases du code (`.cases`) : un seul vrai champ, posé par-dessus des cases décoratives. Le champ porte le nom, le clavier numérique, le
 * collage et la saisie automatique du code reçu par SMS ou mail (`one-time-code`) ; les cases ne font que montrer ses chiffres. Il n'a
 * pas de `maxLength` : le navigateur tronquerait « 482 913 » à six caractères avant tout nettoyage et ne garderait que « 48291 ».
 * Les états ne passent jamais par la couleur seule (WCAG 1.4.1) : `juste` ajoute une coche et « Code bon », `faux` une croix, le
 * message, `aria-invalid`, et les cases tremblent une fois (Motion, `variantesTremblement`, coupé en mouvement réduit). Le message
 * s'annonce : la région `status` existe dès le premier rendu, vide.
 */
export function CodeCells({ label, etat = 'saisie', messages, longueur = 6, defaultValue = '', onChange, onComplete, className, ...reste }: CodeCellsProps) {
  const reduit = useMouvementReduit()
  const identifiant = useId()
  const [code, setCode] = useState(() => nettoieLeCode(defaultValue, longueur))
  const [tremble, setTremble] = useState(false)
  // Un nom vide laisserait un champ que personne ne sait nommer : on refuse, comme `Gauge`.
  if (typeof label !== 'string' || label.trim() === '') throw new RangeError('CodeCells : `label` est vide')
  const jugement: EtatDuCode = ETATS.includes(etat) ? etat : 'saisie'
  const faux = jugement === 'faux'
  const message = messages?.[jugement] ?? (jugement === 'saisie' ? '' : textes[jugement])
  const idMessage = `${identifiant}-message`

  function pose(suivant: string) {
    if (suivant === code) return
    setCode(suivant)
    onChange?.(suivant)
    if (suivant.length === longueur) onComplete?.(suivant)
  }

  const saisit = (evenement: ChangeEvent<HTMLInputElement>) => pose(nettoieLeCode(evenement.target.value, longueur))

  // Un collage REMPLACE le code : inséré dans un champ plein, « 135790 » après « 482913 » serait tronqué en « 482913 » et la correction
  // d'un code faux passerait sans bruit. Un collage sans chiffre ne vide rien.
  function colle(evenement: ClipboardEvent<HTMLInputElement>) {
    evenement.preventDefault()
    // Un champ en lecture seule (la pause d'un écran) ne reçoit rien, collé non plus.
    if (reste.readOnly) return
    const colle = nettoieLeCode(evenement.clipboardData.getData('text'), longueur)
    if (colle !== '') pose(colle)
  }

  return (
    <div className={classes('cases-code', className)}>
      <label htmlFor={identifiant}>{label}</label>
      <div className="cases-champ">
        <input
          {...sans(reste, A_NOUS)}
          id={identifiant}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={undefined}
          pattern={undefined}
          value={code}
          onChange={saisit}
          onPaste={colle}
          aria-invalid={faux ? true : undefined}
          aria-describedby={message === '' ? undefined : idMessage}
        />
        <m.div
          // Un faux remplacé par un autre faux (le parent n'a pas eu le temps de repasser à `saisie`) ne change pas `animate` : Motion ne rejouerait rien.
          key={faux ? `faux-${code}` : 'repos'}
          {...variantesTremblement(faux, reduit)}
          className="cases"
          aria-hidden="true"
          data-etat={jugement}
          data-tremble={tremble ? '' : undefined}
          onAnimationStart={() => setTremble(true)}
          onAnimationComplete={() => setTremble(false)}
        >
          {Array.from({ length: longueur }, (_, rang) => (
            <i key={rang}>{code[rang]}</i>
          ))}
        </m.div>
      </div>
      <output id={idMessage} className="cases-message" data-etat={jugement}>
        {jugement === 'juste' && <Coche />}
        {faux && <Croix />}
        {message}
      </output>
    </div>
  )
}
