import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { INGREDIENTS_MAX, STEPS_MAX, type DraftIngredient, type DraftStep, type ReadyDraft } from '../api/ressources/recipe-drafts'
import { draftEdits, invention, recipeDraft as texts } from '../textes/recipe-drafts'
import { recipeSheet } from '../textes/recipes'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Coche, Plus, Poignee } from '../ui/icones'
import { asEdit, moving, replacing, without, type FullEdit } from './draftEdit'
import { IngredientForm, ServingsForm, StepForm, TitleForm } from './DraftEditors'
import { formatDuration, formatQuantity } from './format'
import { writesItsQuantity } from './lineText'
import { InventedBand, Values } from './RecipeFacts'
import { HandsBefore, STEP_BODY, STEP_FACTS, STEP_TEXT } from './RecipeLines'
import { UnsavedEditContext, type UnsavedEdit } from './unsavedEdit'

const ROW = 'flex items-start gap-3 border-b-2 border-dashed border-filet py-2.5 last:border-b-0'
const NATURE = { hands: 'pastille--menthe', watch: '', alone: 'pastille--lilas' } as const
const DOUBT = 'pastille pastille--rose'
const NOTHING: ReadonlySet<string> = new Set()
/** Ce qu'un ajustement vient de changer s'éclaire ; un lecteur d'écran l'entend (« changée »). */
const CHANGED = 'bg-jaune-pale'
const HEADING = 'titre text-titre-s'
/** Une ligne se touche pour se corriger : elle en a l'air au survol et au focus, sans un mot de plus dans ce qu'elle dit. */
const TOUCHABLE =
  'cursor-pointer rounded-petit text-left hover:bg-jaune-pale focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-encre'

/**
 * Ce qui est ouvert : le titre, les parts, une ligne ou une étape (par son identifiant), ou l'ajout d'une ligne. La même clé marque
 * dans le ticket ce qui reprend le focus quand le formulaire se referme.
 */
type Target = 'title' | 'servings' | `ingredient:${string}` | `step:${string}` | `move:${string}`

/**
 * Ce qui reprend le focus quand une ligne part : la suivante, sinon celle d'avant, sinon l'ajout. Au clavier, on reste là où on
 * lisait, au lieu de sauter au bas d'une longue liste.
 */
function afterRemoving(lines: readonly { id: string }[], index: number, kind: 'ingredient' | 'step'): Target {
  const neighbour = lines[index + 1] ?? lines[index - 1]
  return neighbour === undefined ? `${kind}:add` : `${kind}:${neighbour.id}`
}

interface DraftTicketProps {
  draft: ReadyDraft
  busy: boolean
  /** Envoie le brouillon corrigé ; faux si une écriture est déjà en cours et que la correction ne part pas. */
  onEdit: (next: FullEdit) => boolean
  /** Les aliments à acheter d'une recette inventée (par leur identifiant), et ce qu'une phrase vient de changer. */
  marks?: { toBuy: ReadonlySet<string>; changed: Changed }
}

/** Ce qu'une phrase vient de changer : le titre, et les lignes et étapes changées ou ajoutées, par leur identifiant. */
export interface Changed {
  title: boolean
  lines: ReadonlySet<string>
}

const UNMARKED = { toBuy: NOTHING, changed: { title: false, lines: NOTHING } }

/**
 * Le récapitulatif d'une recette lue, en ticket (spec § 8.2) : chaque ligne telle que la recette l'écrit, avec sa coche ou ce
 * qui en manque, et l'aliment reconnu dessous ; chaque étape avec sa nature et sa durée, « estimé » si elle n'était pas écrite. Tout
 * texte venu de la source est rendu comme du texte (§ 8.6).
 *
 * Tout s'y corrige (§ 8.4) : toucher une ligne l'ouvre, et une étape se glisse ou se déplace aux flèches. Rien ne change avant la
 * réponse de l'API : le brouillon relu, sur une version neuve, referme ce qui était ouvert, et le focus revient où on en était. Une ligne
 * ouverte où l'on a écrit demande avant d'être jetée, quand on en touche une autre ou qu'on déplace une étape.
 *
 * Une recette inventée porte son bandeau, « à acheter » sur ses lignes et, après un ajustement, ce qui a changé éclairé (§ 8.5).
 */
export function DraftTicket({ draft, busy, onEdit, marks = UNMARKED }: DraftTicketProps) {
  const ticket = useRef<HTMLElement>(null)
  const [open, setOpen] = useState<{ target: Target; version: number } | null>(null)
  const editing = open?.version === draft.version ? open.target : null
  const focusAfter = useRef<Target | null>(null)
  const written = useRef(false)
  const [leaving, setLeaving] = useState<{ then: () => void } | null>(null)

  useEffect(() => {
    if (editing !== null || focusAfter.current === null) return
    ticket.current?.querySelector<HTMLElement>(`[data-edit="${CSS.escape(focusAfter.current)}"]`)?.focus()
    focusAfter.current = null
  }, [draft.version, editing])

  /** Ce qui fermerait la ligne ouverte attend la réponse à « Je jette ce que tu as écrit ? » quand on y a écrit. */
  const leave = (then: () => void) => {
    if (editing !== null && written.current) setLeaving({ then })
    else then()
  }
  const forget = () => {
    written.current = false
    setLeaving(null)
  }
  const edit = (target: Target) =>
    leave(() => {
      forget()
      focusAfter.current = null
      setOpen({ target, version: draft.version })
    })
  const close = (target: Target) => {
    forget()
    focusAfter.current = target
    setOpen(null)
  }
  const unsaved: UnsavedEdit = {
    changed: () => {
      written.current = true
    },
    asking: leaving !== null,
    keep: () => setLeaving(null),
    discard: () => {
      forget()
      leaving?.then()
    },
  }
  const send = (next: FullEdit, focus: Target) => {
    if (onEdit(next)) focusAfter.current = focus
  }
  const current = asEdit(draft)
  const shared = { busy, editing, edit, close, leave, current, send, changed: marks.changed.lines }

  return (
    <UnsavedEditContext value={unsaved}>
      <article ref={ticket} aria-label={texts.ticket} className="bloc flex flex-col gap-4 p-5">
        {draft.source === 'invented' && <InventedBand className="rounded-petit">{invention.untested}</InventedBand>}
        <div className="flex flex-col gap-2">
          {/* `wrap-anywhere`, pas `break-words` : avec ce dernier, le bouton prend la largeur du plus long mot, et un titre sans espace déborde. */}
          <h1 className="titre text-titre-l wrap-anywhere">
            {editing === 'title' ? (
              (draft.title ?? texts.untitled)
            ) : (
              <button
                type="button"
                data-edit="title"
                className={classes(TOUCHABLE, marks.changed.title && CHANGED)}
                onClick={() => edit('title')}
              >
                {draft.title ?? texts.untitled}
                {marks.changed.title && <span className="sr-seul"> {invention.changedTitle}</span>}
              </button>
            )}
          </h1>
          {editing === 'title' && (
            <TitleForm
              title={draft.title}
              busy={busy}
              onSave={(title) => send({ ...current, title }, 'title')}
              onCancel={() => close('title')}
            />
          )}
          {editing === 'servings' ? (
            <ServingsForm
              servings={draft.servings}
              busy={busy}
              onSave={(servings) => send({ ...current, servings }, 'servings')}
              onCancel={() => close('servings')}
            />
          ) : (
            <Servings draft={draft} onEdit={() => edit('servings')} />
          )}
        </div>
        <Ingredients lines={draft.ingredients} toBuy={marks.toBuy} {...shared} />
        <Steps steps={draft.steps} {...shared} />
        <DraftValues draft={draft} />
      </article>
    </UnsavedEditContext>
  )
}

interface Editing {
  busy: boolean
  editing: Target | null
  current: FullEdit
  edit: (target: Target) => void
  close: (target: Target) => void
  leave: (then: () => void) => void
  send: (next: FullEdit, focus: Target) => void
  changed: ReadonlySet<string>
}

function Servings({ draft, onEdit }: { draft: ReadyDraft; onEdit: () => void }) {
  return (
    <p className="flex items-center gap-2">
      <button
        type="button"
        data-edit="servings"
        className={classes(TOUCHABLE, draft.servings === null ? DOUBT : 'font-extrabold')}
        onClick={onEdit}
      >
        {draft.servings === null ? texts.noServings : texts.servings(draft.servings)}
      </button>
      {draft.servings !== null && draft.servings_origin === 'assumed' && (
        <span className="pastille bg-papier px-2 py-0">{recipeSheet.assumed}</span>
      )}
    </p>
  )
}

/** « Ajouter… » au pied d'une liste, ou ce qui dit qu'elle est pleine. */
function AddButton({
  target,
  full,
  text,
  fullText,
  onAdd,
}: {
  target: Target
  full: boolean
  text: string
  fullText: string
  onAdd: () => void
}) {
  if (full) return <p className="text-note texte-doux">{fullText}</p>
  return (
    <Button variant="blanc" size="petit" data-edit={target} className="self-start" onClick={onAdd}>
      <Plus />
      {text}
    </Button>
  )
}

function Ingredients({
  lines,
  toBuy,
  busy,
  editing,
  current,
  edit,
  close,
  send,
  changed,
}: Editing & { lines: DraftIngredient[]; toBuy: ReadonlySet<string> }) {
  const headingId = useId()
  const add: Target = 'ingredient:add'
  return (
    <section className="flex flex-col gap-1">
      <h2 id={headingId} className={HEADING}>
        {texts.ingredients}
      </h2>
      {lines.length > 0 && (
        <ul aria-labelledby={headingId} className="flex flex-col">
          {lines.map((line, index) => {
            const target: Target = `ingredient:${line.id}`
            return (
              <li key={line.id} className={classes(ROW, changed.has(line.id) && CHANGED)}>
                {editing === target ? (
                  <IngredientForm
                    line={line}
                    busy={busy}
                    onSave={(next) => send({ ...current, ingredients: replacing(current.ingredients, next) }, target)}
                    onRemove={() =>
                      send({ ...current, ingredients: without(current.ingredients, line.id) }, afterRemoving(lines, index, 'ingredient'))
                    }
                    onCancel={() => close(target)}
                  />
                ) : (
                  <button
                    type="button"
                    data-edit={target}
                    className={classes(TOUCHABLE, 'flex w-full items-start gap-3')}
                    onClick={() => edit(target)}
                  >
                    <IngredientLine line={line} toBuy={line.food !== null && toBuy.has(line.food.id)} changed={changed.has(line.id)} />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {editing === add ? (
        <IngredientForm
          line={null}
          busy={busy}
          onSave={(next) => send({ ...current, ingredients: [...current.ingredients, next] }, add)}
          onCancel={() => close(add)}
        />
      ) : (
        <AddButton
          target={add}
          full={lines.length >= INGREDIENTS_MAX}
          text={draftEdits.addIngredient}
          fullText={draftEdits.full.ingredients}
          onAdd={() => edit(add)}
        />
      )}
    </section>
  )
}

function IngredientLine({ line, toBuy, changed }: { line: DraftIngredient; toBuy: boolean; changed: boolean }) {
  return (
    <>
      <span className="flex min-w-0 flex-auto flex-col">
        <span className="break-words">
          {line.text}
          {line.quantity !== null && !writesItsQuantity(line) && (
            <>
              {' '}
              <strong>{formatQuantity(line.quantity, line.unit)}</strong>
            </>
          )}
        </span>
        {line.food !== null && <span className="text-note break-words texte-doux">{line.food.name}</span>}
        {changed && <span className="sr-seul">{invention.changed}</span>}
      </span>
      {toBuy && <span className="pastille pastille--lilas shrink-0">{invention.toBuy}</span>}
      {line.state === 'recognized' ? (
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-menthe-pale">
          <Coche className="size-4" />
          <span className="sr-seul">{texts.recognized}</span>
        </span>
      ) : (
        <span className={classes(DOUBT, 'shrink-0')}>{recipeSheet.lineState[line.state]}</span>
      )}
    </>
  )
}

function Steps({ steps, busy, editing, current, edit, close, leave, send, changed }: Editing & { steps: DraftStep[] }) {
  const headingId = useId()
  const helpId = useId()
  const add: Target = 'step:add'
  const move = (from: number, to: number) => {
    const step = steps[from]
    if (step === undefined || to < 0 || to >= steps.length || to === from) return
    send({ ...current, steps: moving(current.steps, from, to) }, `move:${step.id}`)
  }
  return (
    <section className="flex flex-col gap-1">
      <h2 id={headingId} className={HEADING}>
        {texts.steps}
      </h2>
      <p id={helpId} hidden>
        {draftEdits.moveHelp}
      </p>
      {steps.length > 0 && (
        <ol aria-labelledby={headingId} className="flex flex-col">
          {steps.map((step, index) => {
            const target: Target = `step:${step.id}`
            return (
              <li key={step.id} className={classes(ROW, 'relative', changed.has(step.id) ? CHANGED : 'bg-papier')}>
                {editing === target ? (
                  <StepForm
                    step={step}
                    rank={index + 1}
                    busy={busy}
                    onSave={(next) => send({ ...current, steps: replacing(current.steps, next) }, target)}
                    onRemove={() => send({ ...current, steps: without(current.steps, step.id) }, afterRemoving(steps, index, 'step'))}
                    onCancel={() => close(target)}
                  />
                ) : (
                  <>
                    <MoveHandle
                      target={`move:${step.id}`}
                      rank={index + 1}
                      helpId={helpId}
                      onMove={(offset) => leave(() => move(index, Math.min(Math.max(index + offset, 0), steps.length - 1)))}
                    />
                    <button
                      type="button"
                      data-edit={target}
                      className={classes(TOUCHABLE, 'flex min-w-0 flex-auto items-start gap-3')}
                      onClick={() => edit(target)}
                    >
                      <StepLine step={step} rank={index + 1} changed={changed.has(step.id)} />
                    </button>
                  </>
                )}
              </li>
            )
          })}
        </ol>
      )}
      {editing === add ? (
        <StepForm
          step={null}
          rank={steps.length + 1}
          busy={busy}
          onSave={(next) => send({ ...current, steps: [...current.steps, next] }, add)}
          onCancel={() => close(add)}
        />
      ) : (
        <AddButton
          target={add}
          full={steps.length >= STEPS_MAX}
          text={draftEdits.addStep}
          fullText={draftEdits.full.steps}
          onAdd={() => edit(add)}
        />
      )}
    </section>
  )
}

/**
 * La poignée d'une étape : flèche haut ou bas d'une place au clavier ; au doigt ou à la souris, l'étape suit le pointeur et, lâchée,
 * prend la place la plus proche. Elle ne fait pas défiler la page (`touch-none`) : le doigt l'emporte aussitôt.
 */
function MoveHandle({ target, rank, helpId, onMove }: { target: Target; rank: number; helpId: string; onMove: (offset: number) => void }) {
  const release = useRef(() => {})
  useEffect(() => () => release.current(), [])

  const keys = (event: KeyboardEvent) => {
    const offset = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (offset === undefined) return
    event.preventDefault()
    onMove(offset)
  }
  const grab = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    release.current()
    const { pointerId, clientY: startY } = event
    const row = event.currentTarget.closest('li')
    if (row === null) return
    const height = row.getBoundingClientRect().height
    const shift = (y: number) => y - startY

    const onPointerMove = (moved: PointerEvent) => {
      if (moved.pointerId !== pointerId) return
      row.style.transform = `translateY(${shift(moved.clientY)}px)`
    }
    const onPointerUp = (released: PointerEvent) => {
      if (released.pointerId !== pointerId) return
      release.current()
      const offset = Math.round(shift(released.clientY) / height)
      if (offset !== 0) onMove(offset)
    }
    const onPointerCancel = (cancelled: PointerEvent) => {
      if (cancelled.pointerId === pointerId) release.current()
    }
    row.style.zIndex = '1'
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    release.current = () => {
      row.style.transform = ''
      row.style.zIndex = ''
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      release.current = () => {}
    }
  }

  return (
    <button
      type="button"
      data-edit={target}
      aria-label={draftEdits.move(rank)}
      aria-describedby={helpId}
      className={classes(TOUCHABLE, 'grid size-11 shrink-0 touch-none place-items-center')}
      onKeyDown={keys}
      onPointerDown={grab}
    >
      <Poignee className="size-5" />
    </button>
  )
}

function StepLine({ step, rank, changed }: { step: DraftStep; rank: number; changed: boolean }) {
  return (
    <>
      <span
        aria-hidden="true"
        className="titre grid size-8 shrink-0 place-items-center rounded-petit border-[length:var(--trait-fin)] border-encre bg-jaune-pale"
      >
        {rank}
      </span>
      <span className={STEP_BODY}>
        <span className={STEP_TEXT}>
          {step.text}
          {changed && <span className="sr-seul"> {invention.changed}</span>}
        </span>
        <span className={STEP_FACTS}>
          <HandsBefore minutes={step.hands_minutes} />
          {step.nature !== null && <span className={classes('pastille', NATURE[step.nature])}>{recipeSheet.nature[step.nature]}</span>}
          {step.minutes === null ? (
            <span className={DOUBT}>{texts.howLong}</span>
          ) : (
            <span className="text-note">
              <strong>{formatDuration(step.minutes)}</strong>
              {step.time_origin === 'estimated' && <span className="texte-doux"> {recipeSheet.estimated}</span>}
            </span>
          )}
          {step.checks.length > 0 && <span className={DOUBT}>{recipeSheet.toCheck}</span>}
        </span>
      </span>
    </>
  )
}

/**
 * Les valeurs d'une part : « à calculer » tant que Popote a des questions ou qu'il n'y a rien à peser, puis calculées, ou inconnues
 * avec leur raison.
 */
function DraftValues({ draft }: { draft: ReadyDraft }) {
  const nothingToWeigh = draft.values_unknown === null
  if (draft.values === null && (draft.questions.length > 0 || nothingToWeigh)) {
    return (
      <p className="flex flex-wrap items-center gap-2">
        <strong>{texts.values}</strong> <span className="pastille bg-papier">{texts.toCompute}</span>
      </p>
    )
  }
  return <Values sheet={draft} />
}
