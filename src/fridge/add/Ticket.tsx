import { useEffect, useId, useRef } from 'react'
import { StrongPhrase } from '../../budget/StrongPhrase'
import { Choices } from '../../budget/setup/Choices'
import { fridge } from '../../textes/fridge'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { Croix } from '../../ui/icones'
import { numberOf, type ChangeLine, type DishValues, type LineErrors, type NewLine, type TicketLine } from './ticketLines'
import type { AddSheetState, TicketOrigin } from './useAddSheet'

const texts = fridge.add
const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** Le premier champ d'une ligne en saisie (son nom), sinon son texte à toucher ; la case à cocher n'est pas un début de ligne. */
const lineStart = (id: string) => {
  const line = `[data-line="${CSS.escape(id)}"]`
  return `${line} input:not([type="checkbox"]), ${line} button`
}

/** Une photo du frigo, d'un ticket de caisse ou d'une étiquette : ses lignes, que Popote a pu inventer, se comptent et s'enlèvent. */
const readOnPhoto = (origin: TicketOrigin) => origin === 'photo' || origin === 'label'

const amount = (quantity: number | null, unit: string | null) =>
  [quantity === null ? null : number.format(quantity), quantity === null || unit === null ? unit : fridge.unit(quantity, unit)].filter(Boolean).join('\u00a0')

/** Ce qu'il reste d'un produit changé, tel qu'écrit : « fini », « Combien ? » ou la quantité et son unité. */
function leftText(line: ChangeLine) {
  const left = numberOf(line.left)
  if (left === 0) return texts.ticket.finished
  return left === null ? texts.ticket.howMany : amount(left, line.unit)
}

/**
 * Le ticket (§ 11.1 à § 11.3) : une ligne par chose, cochée pour être rangée. « Modifier », ou toucher une ligne, rouvre ses champs ;
 * une ligne s'enlève, une autre s'ajoute à la main. « Ranger » (« Ajouter N produits » pour une photo, qui suit le compte des lignes
 * cochées) écrit les lignes cochées, tout d'un coup. Un lot à l'issue inconnue fige le ticket : seul « Réessayer » le rejoue tel quel,
 * un lot corrigé le rangerait deux fois.
 */
export function Ticket({ add }: { add: AddSheetState }) {
  const headingId = useId()
  const root = useRef<HTMLDivElement>(null)
  const intro = useRef<HTMLParagraphElement>(null)
  const addForgotten = useRef<HTMLButtonElement>(null)
  const { lines } = add
  const frozen = add.failure === 'uncertain'
  const editing = add.editing && !frozen
  const onlyPantry = lines.length > 0 && lines.every((line) => line.kind === 'change' && line.place === 'pantry')
  const fromPhoto = readOnPhoto(add.origin)
  const checkedCount = lines.filter((line) => line.checked).length

  useEffect(() => {
    if (add.invalidAttempts > 0) root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [add.invalidAttempts])

  // Où va le focus une fois les lignes rendues : à l'arrivée, ce que Popote a compris, vu ou gardé, ou le nom de la ligne à écrire ; puis la
  // ligne touchée, la nouvelle, ou celle qui prend la place d'une ligne enlevée (la précédente pour la dernière, l'ajout s'il n'en reste
  // aucune). Gardé hors de l'état : le poser ne doit rien rendre de plus.
  const nextFocus = useRef<number | 'intro' | null>(add.origin === 'hand' ? 0 : 'intro')
  useEffect(() => {
    const target = nextFocus.current
    if (target === null) return
    nextFocus.current = null
    if (target === 'intro') {
      intro.current?.focus()
      return
    }
    const line = lines[Math.min(target, lines.length - 1)]
    const start = line === undefined ? null : root.current?.querySelector<HTMLElement>(lineStart(line.id))
    const focused = start ?? addForgotten.current
    focused?.focus()
  }, [lines, editing])

  const remove = (index: number, id: string) => {
    nextFocus.current = index
    add.remove(id)
  }

  return (
    <div ref={root} className="flex flex-col gap-3">
      {add.origin === 'said' && (
        <p ref={intro} tabIndex={-1} className="titre text-titre-s">
          {texts.ticket.understood}
        </p>
      )}
      {add.origin === 'label' && (
        <p ref={intro} tabIndex={-1}>
          <StrongPhrase phrase={texts.ticket.kept} />
        </p>
      )}
      {add.origin === 'photo' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p ref={intro} tabIndex={-1}>
            <StrongPhrase phrase={texts.ticket.seen(add.seenCount)} />
          </p>
          {!frozen && (
            <Button variant="blanc" size="petit" onClick={add.checkAll}>
              {texts.ticket.checkAll}
            </Button>
          )}
        </div>
      )}
      {add.written !== null && <p className="wrap-anywhere">{texts.ticket.written(add.written)}</p>}
      {add.truncated && (
        <p>
          <StrongPhrase phrase={texts.ticket.truncated} />
        </p>
      )}
      <section aria-labelledby={headingId} className="flex flex-col gap-2 rounded-bloc border-[length:var(--trait)] border-encre bg-papier p-3 shadow-dur-petit">
        <h3 id={headingId} className="titre text-titre-s">
          {onlyPantry ? texts.ticket.inPantry : texts.ticket.toStore}
        </h3>
        <ul className="flex flex-col divide-y-2 divide-dashed divide-encre">
          {lines.map((line, index) => (
            <li key={line.id} data-line={line.id} className="flex items-start gap-2 py-2">
              <Check line={line} position={index + 1} add={add} frozen={frozen} />
              {editing ? (
                <LineFields line={line} position={index + 1} add={add} onRemove={() => remove(index, line.id)} />
              ) : frozen ? (
                <span className="min-w-0 flex-auto">{line.kind === 'change' ? <ChangeText line={line} /> : <NewText line={line} />}</span>
              ) : (
                <button
                  type="button"
                  className="min-w-0 flex-auto cursor-pointer text-left"
                  onClick={() => {
                    nextFocus.current = index
                    add.edit()
                  }}
                >
                  {line.kind === 'change' ? <ChangeText line={line} /> : <NewText line={line} />}
                </button>
              )}
              {fromPhoto && !editing && !frozen && (
                <Button variant="blanc" size="petit" className="min-w-(--cible) shrink-0" aria-label={texts.ticket.remove(nameOf(line, index + 1))} onClick={() => remove(index, line.id)}>
                  <Croix className="size-5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
        {!frozen && (
          <button
            ref={addForgotten}
            type="button"
            className="lien self-start font-extrabold"
            onClick={() => {
              nextFocus.current = lines.length
              add.addForgotten()
            }}
          >
            {texts.ticket.addForgotten}
          </button>
        )}
      </section>
      <div hidden={frozen} className="flex gap-2">
        <Button className="flex-1" busy={add.storing} disabled={checkedCount === 0} onClick={add.store}>
          {fromPhoto ? texts.ticket.addProducts(checkedCount) : texts.ticket.store}
        </Button>
        {!editing && (
          <Button
            variant="blanc"
            className="flex-1"
            onClick={() => {
              nextFocus.current = 0
              add.edit()
            }}
          >
            {texts.ticket.edit}
          </Button>
        )}
      </div>
    </div>
  )
}

/** Le nom d'une ligne pour ses commandes ; `position` compte depuis un. */
const nameOf = (line: TicketLine, position: number) => line.name.trim() || texts.ticket.unnamed(position)

/** Un produit que Popote n'a pas trouvé ne se range pas : sa case reste décochée. L'étiquette porte la cible de 44 px autour de la case. */
function Check({ line, position, add, frozen }: { line: TicketLine; position: number; add: AddSheetState; frozen: boolean }) {
  return (
    <label className="-mt-1.5 -mb-2.5 -ml-2.5 flex size-(--cible) shrink-0 cursor-pointer items-center justify-center">
      <input
        type="checkbox"
        aria-label={texts.ticket.checked(nameOf(line, position))}
        className="size-6"
        checked={line.checked}
        disabled={frozen || (line.kind === 'change' && line.productId === null)}
        onChange={(event) => add.change(line.id, { checked: event.target.checked })}
      />
    </label>
  )
}

function NewText({ line }: { line: NewLine }) {
  const quantity = numberOf(line.quantity)
  const values = line.asDish ? line.dish : null
  const kcal = numberOf(values?.kcalPerPart ?? '')
  const protein = numberOf(values?.proteinPerPart ?? '')
  return (
    // Les espaces entre les morceaux ne se voient pas (flex) : ils séparent les mots du nom que la ligne donne à son bouton.
    <span className="flex flex-col">
      <span className="flex flex-wrap items-center gap-x-2">
        <b>{line.seen === 'guess' ? texts.ticket.guess(line.name) : line.name}</b> <span className="pastille bg-menthe-pale">{fridge.place[line.place]}</span>{' '}
        {line.seen === 'sure' && <span className="pastille">{texts.ticket.sure}</span>}{' '}
        {line.alreadyThere && <span className="pastille bg-jaune-pale">{texts.ticket.alreadyThere}</span>}
      </span>{' '}
      <small className="text-note">{line.asDish ? texts.ticket.parts(quantity ?? 0) : quantity === null ? texts.ticket.howMany : amount(quantity, line.unit.trim() || null)}</small>{' '}
      {values !== null && kcal !== null && protein !== null && (
        <small className="text-note">
          {texts.ticket.perPart(whole.format(kcal), whole.format(protein), values.estimated)}{' '}
          <span className="pastille">{values.estimated ? texts.ticket.estimated : texts.ticket.known}</span>
        </small>
      )}
      {values === null && line.known && <span className="pastille self-start">{texts.ticket.known}</span>}
    </span>
  )
}

function ChangeText({ line }: { line: ChangeLine }) {
  if (line.productId === null) return <span>{texts.ticket.notFound(line.name)}</span>
  return (
    <span>
      <b>{texts.ticket.change(line.name, texts.placeInLine[line.place])}</b> {line.before === null ? '' : `${amount(line.before.quantity, line.before.unit)} `}→{' '}
      {leftText(line)}
    </span>
  )
}

const PLACES = ['fridge', 'freezer', 'pantry'] as const

/** Les champs d'une ligne. Ses erreurs ne se montrent qu'après un « Ranger » refusé, et suivent ce qui s'écrit ensuite. */
function LineFields({ line, position, add, onRemove }: { line: TicketLine; position: number; add: AddSheetState; onRemove: () => void }) {
  const choiceName = useId()
  const fromPhoto = readOnPhoto(add.origin)
  const errors = add.showErrors ? add.lineErrors(line) : {}
  return (
    <fieldset className="flex min-w-0 flex-auto flex-col gap-2">
      <legend className="sr-seul">{line.name.trim() || texts.ticket.unnamedGroup(position)}</legend>
      <Field label={texts.field.name} autoComplete="off" maxLength={80} value={line.name} erreur={errors.name} onChange={(event) => add.change(line.id, { name: event.target.value })} />
      {line.kind === 'change' ? (
        <Field
          label={texts.field.left}
          aide={texts.field.leftHint}
          autoComplete="off"
          inputMode="decimal"
          value={line.left}
          erreur={errors.left}
          onChange={(event) => add.change(line.id, { left: event.target.value })}
        />
      ) : (
        <>
          {line.dish !== null && (
            <Choices
              legend={texts.field.kind}
              name={`${choiceName}-kind`}
              options={[
                { value: 'dish', text: texts.field.dish },
                { value: 'product', text: texts.field.product },
              ]}
              value={line.asDish ? 'dish' : 'product'}
              // Des parts ne vont pas au placard : le plat retourne au frigo.
              onChange={(kind) => add.change(line.id, kind === 'dish' ? { asDish: true, place: line.place === 'pantry' ? 'fridge' : line.place } : { asDish: false })}
            />
          )}
          <Choices
            legend={texts.field.place}
            name={`${choiceName}-place`}
            options={PLACES.filter((place) => !line.asDish || place !== 'pantry').map((place) => ({ value: place, text: fridge.place[place] }))}
            value={line.place}
            onChange={(place) => add.change(line.id, { place })}
          />
          <Field
            label={line.asDish ? texts.field.parts : texts.field.quantity}
            autoComplete="off"
            inputMode={line.asDish ? 'numeric' : 'decimal'}
            value={line.quantity}
            erreur={errors.quantity}
            onChange={(event) => add.change(line.id, { quantity: event.target.value })}
          />
          {line.asDish && line.dish !== null && <DishValueFields line={line} dish={line.dish} errors={errors} add={add} name={`${choiceName}-values`} />}
          {!line.asDish && (
            <Field
              label={texts.field.unit}
              aide={texts.field.unitHint}
              autoComplete="off"
              value={line.unit}
              onChange={(event) => add.change(line.id, { unit: event.target.value })}
            />
          )}
          <Field
            label={texts.field.bestBefore}
            type="date"
            autoComplete="off"
            value={line.bestBefore}
            erreur={errors.bestBefore}
            onChange={(event) => add.change(line.id, { bestBefore: event.target.value })}
          />
        </>
      )}
      {/* Une ligne lue sur une photo s'enlève comme un produit que Popote aurait inventé : le bouton le dit, sans autre nom. */}
      {fromPhoto ? (
        <Button variant="blanc" size="petit" className="self-start" onClick={onRemove}>
          {texts.ticket.removeProduct}
        </Button>
      ) : (
        <Button variant="blanc" size="petit" className="self-start" aria-label={texts.ticket.remove(nameOf(line, position))} onClick={onRemove}>
          {texts.ticket.removeShort}
        </Button>
      )}
    </fieldset>
  )
}

/** Les valeurs par part d'un plat : celles de Popote se corrigent, celles d'un plat tout prêt s'écrivent, lues ou estimées (§ 11.3). */
function DishValueFields({ line, dish, errors, add, name }: { line: NewLine; dish: DishValues; errors: LineErrors; add: AddSheetState; name: string }) {
  const change = (patch: Partial<DishValues>) => add.change(line.id, { dish: { ...dish, ...patch } })
  return (
    <>
      <Field
        label={texts.field.kcal}
        autoComplete="off"
        inputMode="numeric"
        value={dish.kcalPerPart}
        erreur={errors.kcal}
        onChange={(event) => change({ kcalPerPart: event.target.value })}
      />
      <Field
        label={texts.field.protein}
        autoComplete="off"
        inputMode="decimal"
        value={dish.proteinPerPart}
        erreur={errors.protein}
        onChange={(event) => change({ proteinPerPart: event.target.value })}
      />
      <Choices
        legend={texts.field.values}
        name={name}
        options={[
          { value: 'read', text: texts.field.read },
          { value: 'estimated', text: texts.field.estimatedValues },
        ]}
        value={dish.estimated ? 'estimated' : 'read'}
        onChange={(values) => change({ estimated: values === 'estimated' })}
      />
    </>
  )
}
