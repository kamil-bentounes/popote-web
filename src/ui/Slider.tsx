import { useId, useImperativeHandle, useRef, useState, type CSSProperties, type KeyboardEvent, type Ref } from 'react'
import { classes } from './classes'

const numbers = new Intl.NumberFormat('fr-FR')

export interface SliderProps {
  /** Ce que règle la poignée (« Énergie ») : le nom du curseur et du champ. */
  name: string
  /** Sous le nom (« par jour »). */
  hint?: string
  /** L'unité écrite après le chiffre (« kcal »). */
  unit: string
  /** L'unité lue après le chiffre (« kilocalories par jour ») : un lecteur d'écran dit « Énergie, 2 200 kilocalories par jour ». */
  spokenUnit: string
  value: number
  /** Les bornes et le pas viennent de l'API : l'écran n'en écrit aucun. */
  min: number
  max: number
  step: number
  /** Ce que dit le champ quand on y tape une valeur hors bornes (« Entre 1 200 et 4 000 kcal. »). */
  outOfRangeMessage: string
  /** Un refus venu d'ailleurs (le serveur), affiché à la même place. */
  error?: string
  /** `gris` : une valeur de départ que personne n'a encore choisie. */
  tone?: 'tomate' | 'ciel' | 'gris'
  onChange: (value: number) => void
  /** La poignée, pour lui rendre le focus (après un refus du serveur, par exemple). */
  ref?: Ref<HTMLInputElement>
  /** Le champ, pour l'écran qui enregistre. */
  fieldRef?: Ref<SliderField>
}

export interface SliderField {
  /**
   * La valeur que montre le champ, la saisie en cours comprise, rendue comme à Entrée ; `null` quand elle est hors bornes, que le champ
   * dit alors. L'écran la lit à son bouton : le champ n'a pas toujours perdu le focus avant le clic (souris d'un PC, doigt), et ce
   * que le champ aurait rendu en le quittant n'a pas encore atteint l'état de l'écran.
   */
  read: () => number | null
  focus: () => void
}

/**
 * Le curseur à poignée, ajouté au système par le monde « Foyer et réglages » (`.curseur`) : un `<input type="range">` natif, dont le
 * navigateur donne le rôle, les bornes et les flèches (d'un pas), habillé de la piste rayée de la jauge, et un champ pour taper la valeur.
 * Le champ ne rend une valeur qu'à Entrée ou en le quittant, ramenée au pas ; hors bornes, il garde la saisie et dit les bornes, jusqu'à
 * Échap ou une valeur venue d'ailleurs.
 */
export function Slider({ name, hint, unit, spokenUnit, value, min, max, step, outOfRangeMessage, error, tone = 'tomate', onChange, ref, fieldRef }: SliderProps) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [refused, setRefused] = useState(false)
  const [shownValue, setShownValue] = useState(value)
  // La poignée ou l'écran a changé la valeur : la saisie d'avant ne dit plus rien.
  if (value !== shownValue) {
    setShownValue(value)
    setDraft(null)
    setRefused(false)
  }
  if (!(min < max) || !(step > 0)) throw new RangeError(`Slider : bornes ou pas impossibles (${min} à ${max}, pas de ${step})`)

  const message = refused ? outOfRangeMessage : error
  const nameId = `${id}-nom`
  const unitId = `${id}-unite`
  const messageId = `${id}-message`
  const part = Math.min(1, Math.max(0, (value - min) / (max - min)))

  const commit = (): number | null => {
    if (draft === null) return value
    const typed = draft.replace(/\s/g, '')
    if (typed === '') {
      setDraft(null)
      setRefused(false)
      return value
    }
    // « 1 850,7 » comme « 1850.7 » : un nombre à virgule dans les bornes se ramène au pas, comme un entier.
    const decimal = typed.replace(',', '.')
    const asked = /^\d+(?:\.\d+)?$/.test(decimal) ? Number(decimal) : Number.NaN
    if (!(asked >= min && asked <= max)) {
      setRefused(true)
      return null
    }
    const next = Math.min(max, min + Math.round((asked - min) / step) * step)
    setDraft(null)
    setRefused(false)
    onChange(next)
    return next
  }
  useImperativeHandle(fieldRef, () => ({ read: commit, focus: () => field.current?.focus() }))

  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') commit()
    if (event.key === 'Escape') {
      setDraft(null)
      setRefused(false)
    }
  }

  return (
    <div className={classes('curseur', tone !== 'tomate' && `curseur--${tone}`)}>
      <div className="curseur-tete">
        <span>
          <span id={nameId} className="titre curseur-nom">
            {name}
          </span>
          {hint !== undefined && <small>{hint}</small>}
        </span>
        <span className="curseur-valeur">
          <input
            ref={field}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            enterKeyHint="done"
            aria-labelledby={`${nameId} ${unitId}`}
            aria-invalid={refused || undefined}
            aria-describedby={message === undefined ? undefined : messageId}
            value={draft ?? numbers.format(value)}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onFieldKey}
            onBlur={commit}
          />
          <span id={unitId} className="titre">
            {unit}
          </span>
        </span>
      </div>
      <div className="curseur-glissiere" style={{ '--part': String(part) } as CSSProperties}>
        <span className="curseur-piste" aria-hidden="true">
          <i />
        </span>
        <input
          ref={ref}
          type="range"
          aria-labelledby={nameId}
          aria-valuetext={`${numbers.format(value)} ${spokenUnit}`}
          aria-describedby={message === undefined ? undefined : messageId}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
      {message !== undefined && (
        <small key={refused ? 'bornes' : 'refus'} id={messageId} role="alert">
          {message}
        </small>
      )}
    </div>
  )
}
