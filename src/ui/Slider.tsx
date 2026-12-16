import { useEffect, useEffectEvent, useId, useState, type CSSProperties, type KeyboardEvent, type Ref } from 'react'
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
  /** Le champ refusé ou plus : l'écran n'enregistre pas une valeur que le champ ne montre plus. */
  onRefusedChange?: (refused: boolean) => void
  /** La poignée, pour lui rendre le focus (après un refus du serveur, par exemple). */
  ref?: Ref<HTMLInputElement>
  /** Le champ, pour y mettre le focus quand sa saisie est refusée. */
  fieldRef?: Ref<HTMLInputElement>
}

/**
 * Le curseur à poignée, ajouté au système par le monde « Foyer et réglages » (`.curseur`) : un `<input type="range">` natif, dont le
 * navigateur donne le rôle, les bornes et les flèches (d'un pas), habillé de la piste rayée de la jauge, et un champ pour taper la valeur.
 * Le champ ne rend une valeur qu'à Entrée ou en le quittant, ramenée au pas ; hors bornes, il garde la saisie et dit les bornes, jusqu'à
 * Échap ou une valeur venue d'ailleurs.
 */
export function Slider({ name, hint, unit, spokenUnit, value, min, max, step, outOfRangeMessage, error, tone = 'tomate', onChange, onRefusedChange, ref, fieldRef }: SliderProps) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [refused, setRefused] = useState(false)
  const [shownValue, setShownValue] = useState(value)
  // La poignée ou l'écran a changé la valeur : la saisie d'avant ne dit plus rien.
  if (value !== shownValue) {
    setShownValue(value)
    setDraft(null)
    setRefused(false)
  }
  const reportRefused = useEffectEvent((next: boolean) => onRefusedChange?.(next))
  useEffect(() => reportRefused(refused), [refused])
  if (!(min < max) || !(step > 0)) throw new RangeError(`Slider : bornes ou pas impossibles (${min} à ${max}, pas de ${step})`)

  const message = refused ? outOfRangeMessage : error
  const nameId = `${id}-nom`
  const unitId = `${id}-unite`
  const messageId = `${id}-message`
  const part = Math.min(1, Math.max(0, (value - min) / (max - min)))

  const commit = () => {
    if (draft === null) return
    const typed = draft.replace(/\s/g, '')
    if (typed === '') {
      setDraft(null)
      setRefused(false)
      return
    }
    const asked = /^\d+$/.test(typed) ? Number(typed) : Number.NaN
    if (!(asked >= min && asked <= max)) {
      setRefused(true)
      return
    }
    setDraft(null)
    setRefused(false)
    onChange(Math.min(max, min + Math.round((asked - min) / step) * step))
  }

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
            ref={fieldRef}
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
