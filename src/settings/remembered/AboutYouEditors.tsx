import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ErreurApi, estRefus } from '../../api/erreurs'
import { FACT_VALUES, isValueCategory, type Fact, type FactChange, type FactValue } from '../../api/ressources/assistant-facts'
import type { Habit, HabitChange } from '../../api/ressources/all-habits'
import { Choices } from '../../budget/setup/Choices'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { useSaisieEnCours } from '../../pwa/saisie-en-cours'
import { composants } from '../../textes/composants'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { LinkButton } from '../../ui/LinkButton'
import type { AboutYouWriter, Outcome } from './useAboutYouWriter'

const textes = settings.remembered.aboutYou

interface EditorProps<Thing> {
  writer: AboutYouWriter
  announce: (phrase: string) => void
  close: (removed: boolean) => void
  thing: Thing
}

/** Ce que dit la feuille à la réponse : la ligne corrigée reste, la ligne oubliée (ou déjà partie) s'en va. */
const finish =
  ({ announce, close }: Pick<EditorProps<unknown>, 'announce' | 'close'>, done: string, removes: boolean) =>
  (outcome: Outcome) => {
    announce(outcome === 'gone' ? textes.alreadyGone : done)
    close(removes || outcome === 'gone')
  }

/** Le fait que Popote a retenu : « Toujours vrai ? » passé sa date de revue, la portée, la valeur d'une catégorie fermée, puis l'oubli. */
export function FactEditor({ thing: fact, writer, announce, close }: EditorProps<Fact>) {
  const [scope, setScope] = useState(fact.scope)
  const [value, setValue] = useState(fact.value)
  // Le fait relu après un `412` remplace ce qui était choisi : la personne regarde, puis recommence.
  const [version, setVersion] = useState(fact.version)
  if (fact.version !== version) {
    setVersion(fact.version)
    setScope(fact.scope)
    setValue(fact.value)
  }
  // La feuille repart à neuf à chaque ouverture : « Toujours vrai ? » se juge à ce moment-là.
  const [openedAt] = useState(Date.now)
  const reviewDue = Date.parse(fact.review_at) <= openedAt
  useSaisieEnCours(scope !== fact.scope || value !== fact.value)
  const failure = writer.failureOf(fact.id)
  const busy = writer.pending === fact.id
  const corrected = finish({ announce, close }, textes.corrected, false)

  const save = (event: FormEvent) => {
    event.preventDefault()
    const change: FactChange = { ...(scope !== fact.scope && { scope }), ...(value !== null && value !== fact.value && { value }) }
    if (Object.keys(change).length === 0) close(false)
    else writer.correctFact(fact, change, corrected)
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      {reviewDue && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-extrabold">{textes.review.question}</p>
          <Button size="petit" busy={busy} pause={writer.pending !== undefined && !busy} onClick={() => writer.correctFact(fact, {}, corrected)}>
            {textes.review.yes}
          </Button>
        </div>
      )}
      <form noValidate onSubmit={save} className="flex flex-col gap-3">
        <Choices
          legend={textes.scope.legend}
          name={`portee-${fact.id}`}
          options={[
            { value: 'moi', text: textes.scope.moi },
            { value: 'foyer', text: textes.scope.foyer },
          ]}
          value={scope}
          onChange={setScope}
        />
        {isValueCategory(fact.category) && (
          <Choices<FactValue>
            legend={textes.value}
            name={`valeur-${fact.id}`}
            options={FACT_VALUES[fact.category].map((one) => ({ value: one, text: textes.values[one] }))}
            value={value}
            onChange={setValue}
            wrap
          />
        )}
        {failure !== undefined && <Refusal error={failure} />}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" busy={busy} pause={writer.pending !== undefined && !busy}>
            {textes.save}
          </Button>
          <LinkButton onClick={() => close(false)}>{composants.annuler}</LinkButton>
        </div>
      </form>
      <ConfirmForget
        label={textes.forgetFact}
        question={textes.confirm.question(fact.label)}
        after={textes.confirm.fact}
        writer={writer}
        id={fact.id}
        onForget={() => writer.forgetFact(fact, finish({ announce, close }, textes.forgotten, true))}
      />
    </div>
  )
}

const NAME_MAX = 80
const WHOLE = /^\d{1,3}$/
// Les bornes de l'API : au gramme, un multiple de 5 de 5 à 200 ; à la pièce, de 1 à 20.
const quantityOf = (step: number, text: string): number | null => {
  const trimmed = text.trim()
  const quantity = Number(trimmed)
  const valid = WHOLE.test(trimmed) && (step === 5 ? quantity >= 5 && quantity <= 200 && quantity % 5 === 0 : quantity >= 1 && quantity <= 20)
  return valid ? quantity : null
}
// Ce que l'API pointe dans un `422` : `/items/<rang>/usual_quantity`.
const QUANTITY_POINTER = /^\/items\/(\d+)\/usual_quantity$/
const NONE: ReadonlySet<number> = new Set()

/**
 * Une habitude d'« Aujourd'hui » : son nom et la quantité habituelle de chaque ligne, puis l'oubli. Une ligne dont l'aliment a changé ne
 * peut plus être renvoyée telle quelle : seul le nom se corrige alors.
 */
export function HabitEditor({ thing: habit, writer, announce, close }: EditorProps<Habit>) {
  const draftOf = () => ({ name: habit.name, quantities: habit.items.map((item) => String(item.usual_quantity)) })
  const [draft, setDraft] = useState(draftOf)
  const [nameInvalid, setNameInvalid] = useState(false)
  const [invalid, setInvalid] = useState(NONE)
  // L'habitude relue après un `412` remplace ce qui était écrit.
  const [version, setVersion] = useState(habit.version)
  if (habit.version !== version) {
    setVersion(habit.version)
    setDraft(draftOf())
    setNameInvalid(false)
    setInvalid(NONE)
  }
  const lines = habit.items.map((item, index) => ({ item, text: draft.quantities[index] ?? '' }))
  const editable = habit.items.every((item) => item.available && item.food_id !== null)
  const quantitiesChanged = lines.some(({ item, text }) => text.trim() !== String(item.usual_quantity))
  useSaisieEnCours(draft.name !== habit.name || quantitiesChanged)
  const failure = writer.failureOf(habit.id)
  const busy = writer.pending === habit.id
  const nameTaken = estRefus(failure, 409, 'habitude_existe')
  const refused = new Set(
    failure instanceof ErreurApi && failure.status === 422 ? (failure.errors ?? []).flatMap(({ pointer }) => QUANTITY_POINTER.exec(pointer ?? '')?.[1] ?? []).map(Number) : [],
  )

  const editQuantity = (index: number, text: string) => {
    setDraft((current) => ({ ...current, quantities: current.quantities.map((one, at) => (at === index ? text : one)) }))
    setInvalid((current) => new Set([...current].filter((at) => at !== index)))
  }

  const save = (event: FormEvent) => {
    event.preventDefault()
    const name = draft.name.trim()
    const read = lines.map(({ item, text }) => ({ foodId: item.food_id, quantity: quantityOf(item.step, text) }))
    const badName = name.length === 0 || name.length > NAME_MAX
    const badQuantities = editable ? read.flatMap(({ quantity }, index) => (quantity === null ? [index] : [])) : []
    setNameInvalid(badName)
    setInvalid(new Set(badQuantities))
    if (badName || badQuantities.length > 0) return
    const items = read.flatMap(({ foodId, quantity }) => (foodId === null || quantity === null ? [] : [{ food_id: foodId, usual_quantity: quantity }]))
    const change: HabitChange = { ...(name !== habit.name && { name }), ...(editable && quantitiesChanged && { items }) }
    if (Object.keys(change).length === 0) close(false)
    else writer.correctHabit(habit, change, finish({ announce, close }, textes.corrected, false))
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      <form noValidate onSubmit={save} className="flex flex-col gap-2">
        <Field
          label={textes.name}
          autoComplete="off"
          value={draft.name}
          onChange={(event) => {
            setDraft((current) => ({ ...current, name: event.target.value }))
            if (nameTaken) writer.dismiss()
          }}
          erreur={nameInvalid ? textes.nameInvalid : nameTaken ? textes.nameTaken : undefined}
        />
        {lines.map(({ item, text }, index) => (
          <Field
            // Les lignes d'une habitude gardent leur ordre : le rang les nomme.
            key={index}
            label={textes.quantity(item.name, item.unit)}
            autoComplete="off"
            inputMode="numeric"
            readOnly={!editable}
            aide={editable ? textes.quantityRange(item.step) : undefined}
            value={text}
            onChange={(event) => editQuantity(index, event.target.value)}
            erreur={invalid.has(index) || refused.has(index) ? textes.quantityRange(item.step) : undefined}
          />
        ))}
        {!editable && <p className="text-note">{textes.outdated}</p>}
        {failure !== undefined && !nameTaken && refused.size === 0 && <Refusal error={failure} />}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" busy={busy} pause={writer.pending !== undefined && !busy}>
            {textes.save}
          </Button>
          <LinkButton onClick={() => close(false)}>{composants.annuler}</LinkButton>
        </div>
      </form>
      <ConfirmForget
        label={textes.forgetHabit}
        question={textes.confirm.question(habit.name)}
        after={textes.confirm.habit}
        writer={writer}
        id={habit.id}
        onForget={() => writer.forgetHabit(habit, finish({ announce, close }, textes.forgotten, true))}
      />
    </div>
  )
}

interface ConfirmForgetProps {
  label: string
  question: string
  after: string
  yes?: string
  writer: AboutYouWriter
  id: string
  onForget: () => void
}

/** « Oublier… », qui demande d'abord : le focus passe à « Garder », puis revient au bouton si la personne garde. */
export function ConfirmForget({ label, question, after, yes = textes.confirm.yes, writer, id, onForget }: ConfirmForgetProps) {
  const [confirming, setConfirming] = useState(false)
  const askButton = useRef<HTMLButtonElement>(null)
  const keepButton = useRef<HTMLButtonElement>(null)
  const toggled = useRef(false)
  const busy = writer.pending === id

  useEffect(() => {
    if (toggled.current) (confirming ? keepButton : askButton).current?.focus()
  }, [confirming])

  const toggle = (next: boolean) => {
    writer.dismiss()
    toggled.current = true
    setConfirming(next)
  }

  if (!confirming) {
    return (
      <Button ref={askButton} variant="blanc" className="self-start" pause={writer.pending !== undefined} onClick={() => toggle(true)}>
        {label}
      </Button>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <p>
        <strong>{question}</strong> {after}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="danger" busy={busy} pause={writer.pending !== undefined && !busy} onClick={onForget}>
          {yes}
        </Button>
        <Button ref={keepButton} variant="blanc" pause={writer.pending !== undefined} onClick={() => toggle(false)}>
          {textes.confirm.keep}
        </Button>
      </div>
    </div>
  )
}

/** Un refus sans champ : le fait déjà su ou le plafond du foyer, la chose changée entre-temps, sinon la phrase de l'erreur. */
function Refusal({ error }: { error: Error }) {
  const phrase = estRefus(error, 409, 'fait_deja_retenu')
    ? textes.factTaken
    : estRefus(error, 409, 'faits_au_plafond')
      ? textes.factsFull
      : error instanceof ErreurApi && error.status === 412
        ? null
        : phraseDErreur(error).phrase
  return (
    <p role="alert" className="text-note text-erreur">
      {phrase ?? (
        <>
          <strong>{textes.stale.strong}</strong> {textes.stale.after}
        </>
      )}
    </p>
  )
}
