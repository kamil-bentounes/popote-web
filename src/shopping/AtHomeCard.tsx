import { useId, useState } from 'react'
import type { ShoppingLine } from '../api/ressources/shopping'
import { shopping as texts } from '../textes/shopping'
import { Button } from '../ui/Button'
import { coveredOf, recipesOf } from './details'

interface AtHomeCardProps {
  lines: ShoppingLine[]
  onOut: (line: ShoppingLine) => void
}

/**
 * « Déjà chez toi » (§ 9.2) : repliée, elle compte ; dépliée, chaque ingrédient dit ce qu'il en faut, ce qu'on en a et pour quelles
 * recettes (§ 9.1), de quoi juger au magasin s'il en reste assez, et s'il vient à manquer.
 */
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
          <AtHomeItem key={line.line_key} line={line} onOut={() => onOut(line)} />
        ))}
      </ul>
      )}
    </section>
  )
}

function AtHomeItem({ line, onOut }: { line: ShoppingLine; onOut: () => void }) {
  const covered = coveredOf(line)
  const recipes = recipesOf(line)
  return (
    <li className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p>
          {line.name}
          {covered !== '' && `\u00a0: ${covered}`}
        </p>{' '}
        {recipes !== null && <p className="text-note texte-doux">{recipes}</p>}
      </div>{' '}
      <Button variant="blanc" size="petit" className="w-auto shrink-0" onClick={onOut}>
        {texts.atHome.outOf}
        <span className="sr-seul"> : {line.name}</span>
      </Button>
    </li>
  )
}
