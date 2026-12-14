import { useId, useRef, useState, type ReactNode } from 'react'
import type { EditableFood } from '../../api/ressources/foods'
import type { Supplement } from '../../api/ressources/kitchen'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import type { KitchenWriter } from './useKitchenWriter'
import { Refusal, WriteStatus } from './WriteStatus'

const textes = settings.kitchen.supplement

interface SupplementCardProps {
  supplement: Supplement | null
  foods: readonly EditableFood[]
  writer: KitchenWriter
  announce: (phrase: string) => void
}

/** « Le complément » : le produit du foyer que Popote propose pour les protéines, ou « Aucun » ; « Changer » ouvre le choix. */
export function SupplementCard({ supplement, foods, writer, announce }: SupplementCardProps) {
  const headingId = useId()
  const [choosing, setChoosing] = useState(false)

  const open = () => {
    writer.dismiss()
    setChoosing(true)
  }

  const onWritten = (written: Supplement | null) => {
    setChoosing(false)
    announce(written === null ? textes.chosenNone : textes.chosen(written.name))
  }

  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-1.5 px-3 pt-2.5 pb-3">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.title}
      </h2>
      <div className="flex items-center gap-3">
        <p className="flex min-w-0 flex-auto flex-col">
          <strong className="text-texte">{supplement?.name ?? textes.none}</strong>
          {supplement !== null && <small className="text-note text-gris">{textes.protein(supplement.protein_100g)}</small>}
        </p>
        <Button variant="blanc" size="petit" pause={writer.pending !== undefined} onClick={open}>
          {textes.change}
        </Button>
      </div>
      <Sheet open={choosing} onClose={() => setChoosing(false)} title={textes.title}>
        <SupplementChoices
          current={supplement?.food_id ?? null}
          foods={foods}
          writer={writer}
          onWritten={onWritten}
          onUnchanged={() => setChoosing(false)}
        />
      </Sheet>
    </section>
  )
}

interface SupplementChoicesProps {
  current: string | null
  foods: readonly EditableFood[]
  writer: KitchenWriter
  onWritten: (supplement: Supplement | null) => void
  /** Le complément touché est déjà le bon : rien à écrire. */
  onUnchanged: () => void
}

/** Les produits aux protéines connues (« Cuisiner », § 12.1), puis « Aucun ». */
function SupplementChoices({ current, foods, writer, onWritten, onUnchanged }: SupplementChoicesProps) {
  const choices = useRef(new Map<string | null, HTMLButtonElement>())
  const { pending, failure } = writer
  const chosen = pending?.kind === 'supplement' ? pending.foodId : undefined
  const candidates = foods.filter((food) => food.per_100g.protein_g > 0)

  const choose = (foodId: string | null) => {
    if (foodId === current) {
      onUnchanged()
      return
    }
    writer.send({ kind: 'supplement', foodId }, (kitchen) => onWritten(kitchen.supplement))
  }

  const cancel = () => {
    writer.cancel()
    if (chosen !== undefined) choices.current.get(chosen)?.focus()
  }

  const choice = (foodId: string | null, content: ReactNode) => (
    <li key={foodId ?? ''}>
      <Button
        ref={(button) => {
          if (button === null) choices.current.delete(foodId)
          else choices.current.set(foodId, button)
        }}
        variant={foodId === current ? 'jaune' : 'blanc'}
        className="flex-col items-start gap-0 text-left"
        aria-pressed={foodId === current}
        busy={chosen === foodId}
        pause={pending !== undefined && chosen !== foodId}
        onClick={() => choose(foodId)}
      >
        {content}
      </Button>
    </li>
  )

  return (
    <div className="mt-4 flex flex-col gap-3">
      {candidates.length === 0 && <p className="text-note text-gris">{textes.noFood}</p>}
      <ul className="flex flex-col gap-2">
        {candidates.map((food) =>
          choice(
            food.id,
            <>
              <span>{food.name}</span>
              <small className="block text-note font-normal">{textes.protein(food.per_100g.protein_g)}</small>
            </>,
          ),
        )}
        {choice(null, textes.none)}
      </ul>
      <WriteStatus pending={chosen !== undefined} onCancel={cancel} />
      {failure?.change.kind === 'supplement' && <Refusal error={failure.error} />}
    </div>
  )
}
