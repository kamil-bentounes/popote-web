import { useEffect, useImperativeHandle, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import type { Asker, Block, LineCorrection } from '../api/ressources/assistant'
import { StrongPhrase } from '../budget/StrongPhrase'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { LabelReader } from './LabelReader'
import { NumberField } from './NumberField'
import { asksSomething, learnsFromLabel, MEAL_ANSWERS, readRecap, type Recap, type RecapLine } from './recap'
import { useRecap, type Correction } from './useRecap'

const words = texts.popote.recap

// Une réponse proposée qui donne une quantité en grammes (« Une poignée, 30 g ») : elle corrige la ligne sans rien demander d'autre.
const GRAMS = /(\d+(?:[.,]\d+)?)\s*g$/

/** Ce que le mode vocal demande au récapitulatif qu'il montre : le valider sur un « oui » ; faux s'il ne peut pas l'être. */
export interface RecapHandle {
  validate: () => boolean
}

interface RecapProps {
  threadId: string
  block: Block
  /** Le mode vocal : ses écritures disent elles-mêmes le réveil de l'API, et ses boutons sont « Valider » et « Corriger » (§ 7). */
  asker?: Asker
  onValidation?: (validated: boolean) => void
  ref?: Ref<RecapHandle>
}

/**
 * Un récapitulatif de Popote (spec § 5.6, § 5.7, § 6), dans le fil : ses lignes et leurs marques, son total, « Tout valider » et
 * « Modifier ». Il montre le bloc tel que le serveur le tient : une charge illisible n'est pas montrée du tout, pour ne jamais faire
 * valider des lignes que la personne n'a pas vues.
 */
export function RecapBlock({ block, ...props }: RecapProps) {
  // L'API ne compose encore que des récapitulatifs : un autre genre viendra avec l'écran qui le montre.
  const recap = block.kind === 'recapitulatif' ? readRecap(block.content) : null
  return (
    <div data-block className="flex flex-col gap-2.5">
      {recap === null ? (
        <p>
          <StrongPhrase phrase={words.unreadable} />
        </p>
      ) : (
        <ReadableRecap block={block} recap={recap} {...props} />
      )}
    </div>
  )
}

function ReadableRecap({ threadId, block, recap, asker = 'app', onValidation, ref }: RecapProps & { recap: Recap }) {
  const { validate, modify, busy, notice, lost } = useRecap(threadId, block, { asker, onValidation })
  // La correction ouverte vaut pour la version vue : le bloc recomposé (ou refusé) la referme.
  const [editing, setEditing] = useState<{ version: number; focus: Focus } | null>(null)
  const pending = block.state === 'pending' && !lost
  const openEdit = pending && editing?.version === block.version ? editing : null
  const isEditing = openEdit !== null
  const asking = asksSomething(recap)
  const validatable = pending && block.can_validate && !asking && !busy
  const heading = useRef<HTMLParagraphElement>(null)
  const wasEditing = useRef(false)
  const actions = asker === 'voice' ? { validate: texts.voice.validate, modify: texts.voice.correct } : { validate: words.validate, modify: words.modify }

  useImperativeHandle(ref, () => ({
    validate: () => {
      if (!validatable) return false
      validate(block)
      return true
    },
  }))

  // Les lignes refermées, le focus revient au récapitulatif plutôt que de se perdre dans la feuille.
  useEffect(() => {
    if (wasEditing.current && !isEditing) heading.current?.focus()
    wasEditing.current = isEditing
  }, [isEditing])

  const correct = (correction: Correction) => modify(block, correction)
  const edit = (line: string, field: Focus['field'] = 'quantity') => setEditing({ version: block.version, focus: { line, field } })

  function answerLine(line: RecapLine, answer: string) {
    const grams = GRAMS.exec(answer)?.[1]
    if (grams === undefined) edit(line.id)
    else correct({ meal: null, lines: [{ id: line.id, remove: false, quantity: { value: Number(grams.replace(',', '.')), unit: 'g' } }] })
  }

  function answerMeal(answer: string) {
    const meal = MEAL_ANSWERS.get(answer)
    if (meal !== undefined) correct({ meal, lines: [] })
  }

  return (
    <>
      <p ref={heading} tabIndex={-1} className="focus-visible:outline-none">
        <StrongPhrase phrase={recap.meal !== null && recap.missing === 0 ? words.heading(recap.meal) : words.missing(recap.missing)} />
      </p>
      {openEdit !== null ? (
        <RecapEdit lines={recap.lines} focus={openEdit.focus} busy={busy} onSave={(lines) => correct({ meal: null, lines })} onKeep={() => setEditing(null)} />
      ) : (
        <ul className="flex flex-col gap-1.5">
          {recap.lines.map((line) => (
            <li key={line.id}>
              <Mark mark={line.mark} /> <LineText line={line} />
              {pending && line.question !== null && line.question.answers.length > 0 && (
                <Answers answers={line.question.answers} busy={busy} onAnswer={(answer) => answerLine(line, answer)} />
              )}
              {pending && asker === 'app' && learnsFromLabel(line) && (
                <LabelReader
                  food={line.label}
                  asksValues={line.question !== null}
                  paused={busy}
                  onSay={() => edit(line.id, 'kcal')}
                  // Le produit appris, le serveur recompose la ligne d'après lui : la correction n'a rien d'autre à dire.
                  onLearned={() => correct({ meal: null, lines: [{ id: line.id, remove: false }] })}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {recap.question !== null && (
        <p>
          <strong>{recap.question.text}</strong>
          {pending && <Answers answers={recap.question.answers.filter((answer) => MEAL_ANSWERS.has(answer))} busy={busy} onAnswer={answerMeal} />}
        </p>
      )}
      <p>{words.total(recap.total.kcal, recap.total.protein_g)}</p>
      {notice !== null && (
        <p>
          <StrongPhrase phrase={notice} />
        </p>
      )}
      {!isEditing && (
        <div className="flex flex-wrap gap-2">
          {!asking && (
            <Button size="petit" busy={busy} disabled={!pending || !block.can_validate} onClick={() => validate(block)}>
              {actions.validate}
            </Button>
          )}
          {pending && (
            <Button size="petit" variant="blanc" pause={busy} onClick={() => edit(recap.lines[0]!.id)}>
              {actions.modify}
            </Button>
          )}
        </div>
      )}
    </>
  )
}

const MARK_SIGN = { compris: '✓', estime: '?', a_preciser: '?' } as const

function Mark({ mark }: { mark: RecapLine['mark'] }) {
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- un signe, pas une image : un `<img>` ne le contiendrait pas
    <span role="img" aria-label={words.marks[mark]}>
      {MARK_SIGN[mark]}
    </span>
  )
}

/**
 * « Lasagnes aux légumes, **480 kcal, 31 g prot.** », « Chips, 30 g, estimé, **environ 160 kcal, 2 g prot.** » ; une ligne qui
 * attend une réponse dit ce qu'elle sait puis sa question : « Granola : 400 kcal, 10 g prot. **Pour quelle quantité ?** ».
 */
function LineText({ line }: { line: RecapLine }) {
  // Une portion du plat prévu va sans dire.
  const shownQuantity = line.quantity !== null && !(line.quantity.unit === 'portion' && line.quantity.value === 1)
  const quantity = shownQuantity ? words.quantity(line.quantity!.value, line.quantity!.unit) : null
  const values = words.values(line.kcal, line.protein_g, line.mark === 'estime')
  if (line.question !== null) {
    const known = [quantity, values].filter((part) => part !== null).join(', ')
    return (
      <>
        {line.label}
        {'\u202f: '}
        {known !== '' && `${known}${known.endsWith('.') ? '' : '.'} `}
        <strong>{line.question.text}</strong>
      </>
    )
  }
  const parts: ReactNode[] = [
    line.label,
    quantity,
    line.mark === 'estime' && (
      <span key="estimated" className="pastille">
        {words.estimated}
      </span>
    ),
    values !== null && <strong key="values">{values}</strong>,
    line.already_noted && words.alreadyNoted,
  ].filter((part) => part !== null && part !== false)
  return parts.map((part, index) => (
    // oxlint-disable-next-line react/no-array-index-key -- les morceaux d'une ligne ont un ordre fixe
    <span key={index}>
      {index > 0 && ', '}
      {part}
    </span>
  ))
}

/** Les réponses proposées, des boutons séparés par une espace (que le texte du fil, lu d'un bloc, garde aussi). */
function Answers({ answers, busy, onAnswer }: { answers: string[]; busy: boolean; onAnswer: (answer: string) => void }) {
  return (
    <span className="mt-1.5 flex flex-wrap gap-2">
      {answers.map((answer) => (
        <span key={answer}>
          {' '}
          <Button size="petit" variant="blanc" pause={busy} onClick={() => onAnswer(answer)}>
            {answer}
          </Button>
        </span>
      ))}
    </span>
  )
}

interface Draft {
  quantity: string
  kcal: string
  protein: string
  removed: boolean
}

const draftOf = (line: RecapLine): Draft => ({
  quantity: line.quantity === null ? '' : String(line.quantity.value),
  kcal: line.kcal === null ? '' : String(line.kcal),
  protein: line.protein_g === null ? '' : String(line.protein_g),
  removed: false,
})

/** Ce qui a changé d'une ligne ; `null` si rien. Un champ vide qui l'était déjà n'est pas une correction. */
function correctionOf(line: RecapLine, draft: Draft): LineCorrection | null {
  if (draft.removed) return { id: line.id, remove: true }
  const correction: LineCorrection = { id: line.id, remove: false }
  const quantity = changed(draft.quantity, line.quantity?.value ?? null)
  if (quantity !== null) correction.quantity = { value: quantity, unit: line.quantity?.unit ?? 'g' }
  const kcal = changed(draft.kcal, line.kcal)
  if (kcal !== null) correction.kcal = kcal
  const protein = changed(draft.protein, line.protein_g)
  if (protein !== null) correction.protein_g = protein
  return Object.keys(correction).length > 2 ? correction : null
}

function changed(text: string, known: number | null): number | null {
  if (text === '') return null
  const value = Number(text)
  return value === known ? null : value
}

/** Le champ que « Modifier » (la quantité) ou « Les dire » (les calories) ouvre prêt à taper. */
interface Focus {
  line: string
  field: 'quantity' | 'kcal'
}

/**
 * « Modifier » (§ 5.7) : chaque ligne avec sa quantité, ses valeurs et « Retirer ». Seules les corrections partent ; le serveur
 * recompose le récapitulatif. La dernière ligne ne se retire pas : un récapitulatif vide ne se valide pas.
 */
function RecapEdit({ lines, focus, busy, onSave, onKeep }: { lines: RecapLine[]; focus: Focus; busy: boolean; onSave: (lines: LineCorrection[]) => void; onKeep: () => void }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(lines.map((line) => [line.id, draftOf(line)])))
  const focused = useRef<HTMLInputElement>(null)
  const kept = lines.filter((line) => !drafts[line.id]!.removed).length

  useEffect(() => focused.current?.focus(), [])

  const update = (id: string, change: Partial<Draft>) => setDrafts((current) => ({ ...current, [id]: { ...current[id]!, ...change } }))

  function save(event: FormEvent) {
    event.preventDefault()
    const corrections = lines.flatMap((line) => correctionOf(line, drafts[line.id]!) ?? [])
    if (corrections.length === 0) onKeep()
    else onSave(corrections)
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-2.5">
      <ul className="flex flex-col gap-2.5">
        {lines.map((line) => {
          const draft = drafts[line.id]!
          return (
            <li key={line.id} className="flex flex-col gap-1.5">
              <span className={classes(draft.removed && 'line-through')}>{line.label}</span>
              <span className="flex flex-wrap items-center gap-2">
                <NumberField
                  label={words.edit.quantity(line.label)}
                  unit={words.unit(line.quantity?.unit ?? 'g')}
                  value={draft.quantity}
                  min="0.1"
                  required={line.quantity !== null}
                  disabled={draft.removed}
                  onChange={(quantity) => update(line.id, { quantity })}
                  ref={line.id === focus.line && focus.field === 'quantity' ? focused : undefined}
                />
                <NumberField
                  label={words.edit.kcal(line.label)}
                  unit="kcal"
                  value={draft.kcal}
                  min="0"
                  required={line.kcal !== null}
                  disabled={draft.removed}
                  onChange={(kcal) => update(line.id, { kcal })}
                  ref={line.id === focus.line && focus.field === 'kcal' ? focused : undefined}
                />
                <NumberField
                  label={words.edit.protein(line.label)}
                  unit="g prot."
                  value={draft.protein}
                  min="0"
                  required={line.protein_g !== null}
                  disabled={draft.removed}
                  onChange={(protein) => update(line.id, { protein })}
                />
                <Button
                  size="petit"
                  variant="blanc"
                  aria-pressed={draft.removed}
                  disabled={!draft.removed && kept === 1}
                  onClick={() => update(line.id, { removed: !draft.removed })}
                >
                  {words.edit.remove(line.label)}
                </Button>
              </span>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="petit" busy={busy}>
          {words.edit.save}
        </Button>
        <Button size="petit" variant="blanc" pause={busy} onClick={onKeep}>
          {words.edit.keep}
        </Button>
      </div>
    </form>
  )
}
