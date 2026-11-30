import * as m from 'motion/react-m'
import { useId, useState, type ChangeEvent, type InputHTMLAttributes } from 'react'
import { code as textes } from '../textes/code'
import { nettoieLeCode } from './code'
import { classes } from './classes'
import { Coche, Croix } from './icones'
import { variantesTremblement } from './mouvement'
import { useMouvementReduit } from './useMouvementReduit'

export type EtatDuCode = 'saisie' | 'juste' | 'faux'

const ETATS: readonly EtatDuCode[] = ['saisie', 'juste', 'faux']

export type CodeCellsProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'id' | 'type' | 'inputMode' | 'autoComplete' | 'maxLength' | 'pattern' | 'value' | 'defaultValue' | 'onChange' | 'className' | 'children' | `aria-${string}`
> & {
  /** Le libellé du champ (« Ton code ») : son nom pour un lecteur d'écran, au-dessus des cases. */
  label: string
  /** Le jugement de l'écran sur le code. À repasser à `saisie` dans `onChange` : un code qu'on corrige n'est plus faux. */
  etat?: EtatDuCode
  /** Le nombre de chiffres attendus ; 6 par défaut (le code reçu par mail). */
  longueur?: number
  /** Un code de départ (nettoyé) : il ne déclenche ni `onChange` ni `onComplete`. */
  defaultValue?: string
  /** À chaque changement du code, nettoyé (chiffres seulement, tronqué à `longueur`). */
  onChange?: (code: string) => void
  /** Quand le code atteint `longueur` chiffres, avec ce code : une seule fois par code (un 7e chiffre ou un collage identique ne le redonne pas). */
  onComplete?: (code: string) => void
  /** Pour le conteneur, non pour le champ. */
  className?: string
}

/**
 * Les cases du code (`.cases`) : un seul vrai champ, posé par-dessus des cases décoratives. Le champ porte le nom, le clavier numérique, le
 * collage et la saisie automatique du code reçu par SMS ou mail (`one-time-code`) ; les cases ne font que montrer ses chiffres. Il n'a
 * pas de `maxLength` : le navigateur tronquerait « 482 913 » à six caractères avant tout nettoyage et ne garderait que « 48291 ».
 * Les états ne passent jamais par la couleur seule (WCAG 1.4.1) : `juste` ajoute une coche et « Code bon », `faux` une croix, le
 * message, `aria-invalid`, et les cases tremblent une fois (Motion, `variantesTremblement`, coupé en mouvement réduit). Le message
 * s'annonce : la région `status` existe dès le premier rendu, vide.
 */
export function CodeCells({ label, etat = 'saisie', longueur = 6, defaultValue = '', onChange, onComplete, className, ...reste }: CodeCellsProps) {
  const reduit = useMouvementReduit()
  const identifiant = useId()
  const [code, setCode] = useState(() => nettoieLeCode(defaultValue, longueur))
  const [tremble, setTremble] = useState(false)
  // Un nom vide laisserait un champ que personne ne sait nommer : on refuse, comme `Gauge`.
  if (typeof label !== 'string' || label.trim() === '') throw new RangeError('CodeCells : `label` est vide')
  const jugement: EtatDuCode = ETATS.includes(etat) ? etat : 'saisie'
  const faux = jugement === 'faux'
  const message = jugement === 'saisie' ? '' : textes[jugement]
  const idMessage = `${identifiant}-message`

  function saisit(evenement: ChangeEvent<HTMLInputElement>) {
    const suivant = nettoieLeCode(evenement.target.value, longueur)
    if (suivant === code) return
    setCode(suivant)
    onChange?.(suivant)
    if (suivant.length === longueur) onComplete?.(suivant)
  }

  return (
    <div className={classes('cases-code', className)}>
      <label htmlFor={identifiant}>{label}</label>
      <div className="cases-champ">
        <input
          {...reste}
          id={identifiant}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={undefined}
          pattern={undefined}
          value={code}
          onChange={saisit}
          aria-invalid={faux ? true : undefined}
          aria-describedby={message === '' ? undefined : idMessage}
        />
        <m.div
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
