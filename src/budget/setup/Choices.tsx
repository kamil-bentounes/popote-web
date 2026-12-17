import { useId, type Ref } from 'react'
import { classes } from '../../ui/classes'

/**
 * Un choix parmi quelques-uns (la périodicité, le mois, la règle du partage, le thème) : des boutons radio, dessinés comme des
 * pastilles, en une ligne, en colonnes (`columns`, les mois) ou sur plusieurs lignes (`wrap`, des noms longs). La légende se cache
 * (`hiddenLegend`) quand la carte dit déjà la question : un lecteur d'écran l'entend quand même. `ref` tient le bouton par où le
 * focus entre dans le groupe : celui choisi, sinon le premier. Une erreur décrit les boutons et marque celui-là : un envoi refusé y
 * porte le focus (`useFocusFirstInvalid`).
 */
export function Choices<Value extends string | number>({
  legend,
  name,
  options,
  value,
  onChange,
  error,
  columns = false,
  wrap = false,
  hiddenLegend = false,
  ref,
}: {
  legend: string
  name: string
  options: { value: Value; text: string }[]
  value: Value | null
  onChange: (value: Value) => void
  error?: string
  columns?: boolean
  wrap?: boolean
  hiddenLegend?: boolean
  ref?: Ref<HTMLInputElement>
}) {
  const entry = options.some((option) => option.value === value) ? value : options[0]?.value
  const errorId = useId()
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className={hiddenLegend ? 'sr-seul' : 'mb-1 text-libelle font-extrabold'}>{legend}</legend>
      <div className={columns ? 'grid grid-cols-6 gap-1' : classes('flex gap-1', wrap && 'flex-wrap')}>
        {options.map((option) => (
          <label
            key={option.value}
            className={classes(
              'grid min-h-11 flex-1 cursor-pointer place-items-center rounded-[12px] border-[length:var(--trait-fin)] border-encre px-1 py-1 text-center text-pastille font-extrabold has-focus-visible:outline-4 has-focus-visible:outline-offset-2 has-focus-visible:outline-encre',
              option.value === value ? 'bg-jaune' : 'bg-papier',
            )}
          >
            <input
              ref={option.value === entry ? ref : undefined}
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              aria-describedby={error ? errorId : undefined}
              data-invalid={error && option.value === entry ? true : undefined}
              className="sr-seul"
            />
            {option.text}
          </label>
        ))}
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-note text-erreur">
          {error}
        </p>
      )}
    </fieldset>
  )
}
