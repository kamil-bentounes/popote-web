import { useId, useState } from 'react'
import type { ShoppingLine } from '../api/ressources/shopping'
import { shopping as texts } from '../textes/shopping'
import { Button } from '../ui/Button'
import { atHomeOf } from './details'

interface AtHomeCardProps {
  lines: ShoppingLine[]
  onOut: (line: ShoppingLine) => void
}

/** « Déjà chez toi » (§ 9.2) : repliée, elle compte ; dépliée, chaque ingrédient dit ce qu'on en a et s'il vient à manquer. */
export function AtHomeCard({ lines, onOut }: AtHomeCardProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const count = texts.atHome.count(lines.length)

  return (
    <section aria-labelledby={`${id}-titre`} className="bloc flex flex-col gap-3 rounded-champ p-3 shadow-dur-petit">
      <div className="flex items-center justify-between gap-2">
        <h2 id={`${id}-titre`} className="titre text-titre-s">
          {count}
        </h2>
        <Button variant="blanc" size="petit" className="w-auto shrink-0" aria-expanded={open} aria-controls={open ? `${id}-liste` : undefined} onClick={() => setOpen(!open)}>
          {texts.atHome.see}
        </Button>
      </div>
      {open && (
      <ul id={`${id}-liste`} aria-label={count} className="flex flex-col gap-2">
        {lines.map((line) => (
          <li key={line.line_key} className="flex items-center justify-between gap-2">
            <p>
              {line.name} <span className="text-note texte-doux">{atHomeOf(line)}</span>
            </p>{' '}
            <Button variant="blanc" size="petit" className="w-auto shrink-0" onClick={() => onOut(line)}>
              {texts.atHome.outOf}
              <span className="sr-seul"> : {line.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      )}
    </section>
  )
}
