import { useId, useState, type ReactNode } from 'react'
import type { Appliance, RecipeSheet } from '../api/ressources/recipes'
import { recipeSheet as texts } from '../textes/recipes'
import { classes } from '../ui/classes'
import { Hob, Oven } from '../ui/icones'
import { formatAmount, formatDuration } from './format'

const STRIPES = 'bg-[repeating-linear-gradient(-45deg,var(--color-rose)_0_14px,var(--color-rose-pale)_14px_28px)]'

/** Le bandeau rayé d'une recette inventée, et ce qu'il en dit. */
export function InventedBand({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={classes('px-5 py-2 text-center', STRIPES, className)}>
      <span className="pastille bg-papier">{children}</span>
    </p>
  )
}

const TILE = 'flex flex-col items-center rounded-champ border-[length:var(--trait)] border-encre px-1 py-2 text-center shadow-dur-petit'

function Tile({ value, label, className, children }: { value: string; label: string; className: string; children?: ReactNode }) {
  return (
    <li className={classes(TILE, className)}>
      <span className="titre text-titre-s leading-tight">{value}</span> <span className="text-note">{label}</span>
      {children}
    </li>
  )
}

/** Les trois temps d'une recette (spec § 4.4) : pour toi, en tout, et les parts. Un temps que l'API ne connaît pas n'a pas de tuile. */
export function Summary({ sheet }: { sheet: RecipeSheet }) {
  const { for_you, in_all } = sheet.times
  return (
    <ul aria-label={texts.summary} className="grid grid-cols-3 gap-2">
      {for_you !== null && <Tile value={formatDuration(for_you)} label={texts.forYou} className="bg-lilas-pale" />}
      {in_all !== null && <Tile value={formatDuration(in_all)} label={texts.inAll} className="bg-jaune-pale" />}
      {sheet.servings !== null && (
        <Tile value={texts.servings.value(sheet.servings)} label={texts.servings.label(sheet.servings)} className="bg-menthe-pale">
          {sheet.servings_origin === 'assumed' && <span className="pastille mt-1 bg-papier px-2 py-0">{texts.assumed}</span>}
        </Tile>
      )}
    </ul>
  )
}

/**
 * Les valeurs d'une part de la recette telle qu'elle est écrite (elles ne suivent pas les parts choisies), avec leur fourchette ; un
 * appui déplie le reste. Sans elles, la raison (spec § 4.4) : « Valeurs inconnues : 2 ingrédients sans quantité ».
 */
export function Values({ sheet }: { sheet: Pick<RecipeSheet, 'values' | 'values_unknown'> }) {
  const [open, setOpen] = useState(false)
  const detailId = useId()
  const { values, values_unknown: unknown } = sheet
  if (values === null) {
    if (unknown === null) return null
    return (
      <p className="text-note">
        <strong>{texts.unknown}</strong> {texts.unknownReason(unknown.reason, unknown.count)}
      </p>
    )
  }
  const detail = [
    [texts.detail.fiber, values.fiber_g],
    [texts.detail.carb, values.carb_g],
    [texts.detail.fat, values.fat_g],
  ] as const
  return (
    <section aria-label={texts.values} className="flex flex-col gap-2">
      <p className="flex flex-wrap items-center gap-2">
        <span className="pastille pastille--lilas">{formatAmount(values.kcal, 'kcal')}</span>
        <span className="pastille pastille--menthe">{texts.protein(formatAmount(values.protein_g, 'g'))}</span>
        <span className="text-note texte-doux">{texts.perServing}</span>
        <button
          type="button"
          className="lien ml-auto text-note"
          aria-expanded={open}
          aria-controls={detailId}
          onClick={() => setOpen((was) => !was)}
        >
          {texts.valuesDetail}
        </button>
      </p>
      {/* Une valeur en fourchette (« 16,4 à 17,2 g ») ne se coupe pas : sa tuile passe à la ligne plutôt que de la laisser déborder (une
          tuile ne rétrécit pas sous sa valeur). */}
      <ul id={detailId} hidden={!open} aria-label={texts.valuesDetail} className="flex flex-wrap gap-2">
        {open &&
          detail.map(([label, amount]) => (
            <li key={label} className="flex flex-1 flex-col rounded-petit bg-lilas-pale px-3 py-1.5">
              <span className="text-note texte-doux">{label}</span> <strong>{formatAmount(amount, 'g')}</strong>
            </li>
          ))}
      </ul>
    </section>
  )
}

// Seuls le four et les plaques ont leur dessin ; les autres appareils se disent par leur nom.
const ICONS: Partial<Record<Appliance, typeof Oven>> = { four: Oven, plaques: Hob }

/** Les appareils, dans l'ordre où les étapes s'en servent, et les températures du four : « Four, 180 °C puis 220 °C ». */
export function Appliances({ sheet }: { sheet: RecipeSheet }) {
  const temperatures = new Map<Appliance, number[]>()
  for (const { appliance_type: appliance, temperature_c: celsius } of sheet.steps) {
    if (appliance === null) continue
    const known = temperatures.get(appliance) ?? []
    if (celsius !== null && !known.includes(celsius)) known.push(celsius)
    temperatures.set(appliance, known)
  }
  if (temperatures.size === 0) return null
  return (
    <ul aria-label={texts.appliances} className="flex flex-wrap gap-2">
      {[...temperatures].map(([appliance, degrees]) => {
        const Icon = ICONS[appliance]
        return (
          <li key={appliance} className="pastille gap-1.5 bg-papier py-1.5 text-texte">
            {Icon && <Icon className="size-5" />}
            {degrees.length === 0 ? texts.appliance[appliance] : `${texts.appliance[appliance]}, ${texts.temperatures(degrees)}`}
          </li>
        )
      })}
    </ul>
  )
}
