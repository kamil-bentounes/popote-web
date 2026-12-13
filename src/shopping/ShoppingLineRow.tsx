import { useId, type Ref } from 'react'
import type { ShoppingLine } from '../api/ressources/shopping'
import { shopping as texts } from '../textes/shopping'
import { Coche, FlecheRonde, Horloge } from '../ui/icones'
import { atHomeOf, purposeOf } from './details'
import type { LineProgress } from './useShoppingWrites'
import { writtenQuantities } from './written'

interface ShoppingLineRowProps {
  line: ShoppingLine
  progress: LineProgress | null
  onToggle: () => void
  boxRef: Ref<HTMLButtonElement>
}

/**
 * Une ligne (§ 9.2) : une grande case, le nom, la quantité à droite, en petit pour quoi elle est là et ce qu'on en a. La case est un
 * bouton `role="checkbox"` : elle ne change qu'avec la réponse de l'API. Une ligne déjà prise dont le besoin a monté, ou sans quantité,
 * n'a pas de quantité à prendre que l'API sache écrire : sa case ne se coche pas.
 */
export function ShoppingLineRow({ line, progress, onToggle, boxRef }: ShoppingLineRowProps) {
  const id = useId()
  const checked = line.state === 'checked'
  const checkable = checked || (line.taken === null && line.to_buy.length > 0)
  const quantity = checked && line.taken !== null ? texts.line.taken(writtenQuantities(line.taken)) : writtenQuantities(line.to_buy)
  const atHome = atHomeOf(line)
  const details = [...(line.state === 'to_resume' ? [texts.line.toResume] : []), ...purposeOf(line), ...(atHome === null ? [] : [atHome])]

  return (
    <li className="flex items-start gap-3 py-2">
      <button
        ref={boxRef}
        type="button"
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- une case native change sous le doigt ; celle-ci attend la réponse (comme `Switch`)
        role="checkbox"
        aria-checked={checked}
        aria-labelledby={`${id}-nom`}
        aria-describedby={`${id}-details`}
        aria-busy={progress !== null}
        disabled={!checkable}
        onClick={onToggle}
        className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 disabled:opacity-50"
      >
        {checked && <Coche className="size-6" />}
      </button>
      <div className="min-w-0 flex-auto pt-2">
        <p className="flex items-baseline justify-between gap-2">
          <span id={`${id}-nom`} className={checked ? 'line-through' : undefined}>
            {line.name}
          </span>{' '}
          {quantity !== '' && <span className="shrink-0 text-right">{quantity}</span>}
        </p>{' '}
        <p id={`${id}-details`} className="text-note texte-doux">
          {line.state === 'to_resume' && <FlecheRonde className="mr-1 inline size-4" />}
          {details.join(' · ')}
          {progress === 'waiting' && (
            <>
              {' '}
              <Horloge className="mr-1 inline size-4" />
              {texts.line.pending}
            </>
          )}
        </p>
      </div>
    </li>
  )
}
