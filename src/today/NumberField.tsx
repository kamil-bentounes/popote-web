import type { Ref } from 'react'

/** Un nombre à corriger, suivi de son unité (« kcal », « g prot. ») ; son nom accessible dit de quoi il s'agit. */
export function NumberField({
  label,
  unit,
  ref,
  onChange,
  ...input
}: {
  label: string
  unit: string
  value: string
  min: string
  max?: string
  required: boolean
  disabled?: boolean
  onChange: (value: string) => void
  ref?: Ref<HTMLInputElement>
}) {
  return (
    <span className="champ inline-flex w-auto items-center gap-1.5">
      <input {...input} ref={ref} type="number" inputMode="decimal" step="any" aria-label={label} className="w-20" onChange={(event) => onChange(event.target.value)} />
      <span>{unit}</span>
    </span>
  )
}
