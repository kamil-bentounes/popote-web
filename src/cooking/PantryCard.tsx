import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { PANTRY_REMAINING_MAX, type PantryItem, type PantryCard as PantryTaken } from '../api/ressources/cooking-end'
import { formatQuantity } from '../recipes/format'
import { kitchen } from '../textes/kitchen'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Switch } from '../ui/Switch'

const texts = kitchen.pantry

export interface PantryCardProps {
  card: PantryTaken
  /** Ce qui reste d'un aliment, corrigé à la main ; sinon, ce que l'API a calculé (`after`). */
  corrections: ReadonlyMap<string, number>
  onCorrect: (foodId: string, remaining: number) => void
  /** Faux : « Ne touche pas au placard », rien n'est retiré. */
  touch: boolean
  onTouch: (touch: boolean) => void
}

/**
 * Ce que la session a pris au placard (spec du monde Cuisiner, § 12.4), repliée : « Voir » montre chaque aliment, ce qu'il y avait et
 * ce qui reste ; toucher une ligne corrige ce qui reste. Ce qui ne se compte pas est laissé, et la carte le dit. Sans rien à retirer ni
 * à dire, il n'y a pas de carte.
 */
export function PantryCard({ card, corrections, onCorrect, touch, onTouch }: PantryCardProps) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  // La ligne corrigée reprend le focus que son champ avait : il ne retombe pas au début de la feuille. Un objet neuf par correction.
  const [kept, setKept] = useState<{ foodId: string } | null>(null)
  const keptLine = useRef<HTMLButtonElement>(null)
  const introId = useId()
  useEffect(() => {
    if (kept !== null) keptLine.current?.focus()
  }, [kept])
  if (card.items.length === 0 && card.uncountable === 0) return null

  const remainingOf = (item: PantryItem) => corrections.get(item.food_id) ?? item.after
  return (
    <Block as="section" aria-labelledby={introId} className="flex flex-col gap-3 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        {/* Une zone polie : basculer l'interrupteur fait entendre ce que la carte fera du placard. */}
        <output id={introId}>{touch ? texts.intro : texts.untouchedIntro}</output>
        {touch && (
          <Button variant="blanc" size="petit" aria-expanded={open} onClick={() => setOpen(!open)}>
            {texts.see}
          </Button>
        )}
      </div>
      {touch && open && (
        <ul className="flex flex-col gap-2">
          {card.items.map((item) => (
            <li key={item.food_id}>
              {editing === item.food_id ? (
                <RemainingForm
                  item={item}
                  remaining={remainingOf(item)}
                  onKeep={(remaining) => {
                    onCorrect(item.food_id, remaining)
                    setEditing(null)
                    setKept({ foodId: item.food_id })
                  }}
                />
              ) : (
                <button
                  type="button"
                  ref={item.food_id === kept?.foodId ? keptLine : undefined}
                  onClick={() => setEditing(item.food_id)}
                  className="lien text-left"
                >
                  {texts.line(item.label, quantity(item, item.before), quantity(item, remainingOf(item)))}
                </button>
              )}
            </li>
          ))}
          {card.uncountable > 0 && <li className="text-note">{texts.uncountable(card.uncountable)}</li>}
        </ul>
      )}
      <Switch label={texts.untouched} checked={!touch} onToggle={(untouched) => onTouch(!untouched)} />
    </Block>
  )
}

/**
 * Ce qui reste, en grammes ou en pièces entières, ou en centilitres au dixième près pour un liquide : au plus ce que le placard avait
 * (retirer n'y ajoute rien) ; sinon, le champ dit la borne et reprend le focus.
 */
function RemainingForm({ item, remaining, onKeep }: { item: PantryItem; remaining: number; onKeep: (remaining: number) => void }) {
  const [typed, setTyped] = useState(item.volume ? String(remaining / MILLILITRES_PER_CENTILITRE).replace('.', ',') : String(remaining))
  const [refusal, setRefusal] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  const most = Math.min(Math.floor(item.before), PANTRY_REMAINING_MAX)
  const bounds = item.volume
    ? texts.volumeBounds((most / MILLILITRES_PER_CENTILITRE).toLocaleString('fr-FR'))
    : texts.bounds(quantity(item, most))
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const kept = parseRemaining(item, typed.trim())
    if (kept !== null && kept <= most) return onKeep(kept)
    setRefusal(kept === null ? bounds : texts.most(quantity(item, most)))
    field.current?.focus()
  }
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-2">
      <Field
        ref={field}
        label={texts.remaining(item.label, unitOf(item))}
        autoComplete="off"
        inputMode={item.volume ? 'decimal' : 'numeric'}
        value={typed}
        erreur={refusal ?? undefined}
        onChange={(event) => setTyped(event.target.value)}
      />
      <Button type="submit" variant="blanc" size="petit" className="self-start">
        {texts.keep}
      </Button>
    </form>
  )
}

// Un liquide se compte en millilitres (`volume`) mais se lit et se tape en centilitres, comme sur la brique.
const MILLILITRES_PER_CENTILITRE = 10

/** Ce qui reste, tel que tapé, dans la mesure de l'API (millilitres pour un liquide) ; nul quand ce n'est pas un nombre accepté. */
function parseRemaining(item: PantryItem, typed: string): number | null {
  if (!item.volume) return /^\d+$/.test(typed) ? Number(typed) : null
  return /^\d+([,.]\d)?$/.test(typed) ? Math.round(Number(typed.replace(',', '.')) * MILLILITRES_PER_CENTILITRE) : null
}

function unitOf(item: PantryItem) {
  if (item.volume) return texts.inCentilitres
  if (item.measure === 'mass') return texts.inGrams
  return item.unit === null ? texts.inPieces : texts.inUnits(item.unit)
}

function quantity(item: PantryItem, value: number) {
  if (item.volume) return formatQuantity(value / MILLILITRES_PER_CENTILITRE, 'cl')
  return formatQuantity(value, item.measure === 'mass' ? 'g' : item.unit)
}
