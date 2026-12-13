import { useRef, useState, type ReactNode, type Ref } from 'react'
import type { MealRow, Today } from '../api/ressources/today'
import { today as texts } from '../textes/today'
import { Block } from '../ui/Block'
import { Button, type ButtonVariant } from '../ui/Button'
import { Stamp } from '../ui/Stamp'
import { SoonSheet } from './SoonSheet'
import type { useEaten } from './useEaten'

// La ligne du repas du moment (spec, § 4.3) : la photo du plat, la petite ligne et son « Annuler », le nom, et un bouton, toujours
// le même élément d'un état à l'autre (« Mangé », « … », « + Dessert ») pour que le focus reste dessus. « Autre chose ? » et
// « Noter » viennent avec leurs écritures (H6).

type Eaten = ReturnType<typeof useEaten>

const SQUARE = 'grid size-14.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] titre text-titre-s'
const STAMP_PLACE = 'px-1.5 py-0 text-pastille whitespace-nowrap'

function smallLine(state: Today): string {
  const { meal_row: row } = state
  if (row.last_entry?.kind === 'addition') return texts.mealRow.added
  switch (row.state) {
    case 'eaten':
      return texts.mealRow.eaten
    case 'other_noted':
      return row.last_entry?.estimated === true ? texts.mealRow.estimated : texts.mealRow.noted
    case 'planned':
    case 'nothing_planned':
    case 'away':
    case 'other_planned':
      return texts.mealRow.moment(state.meal)
  }
}

/** « Resto » et « pas là » sont prévus, jamais « Rien de prévu » (§ 4.4, cas 59). */
function rowName(row: MealRow): string {
  if (row.state === 'away') return texts.mealRow.away
  return row.dish?.name ?? row.label ?? texts.mealRow.nothingPlanned
}

/** La petite ligne d'une écriture qui n'a pas abouti ; sinon, celle que dit P1. */
function stepLine(step: Eaten['step']): string | undefined {
  switch (step?.name) {
    case 'pending':
      return texts.mealRow.pending
    case 'checking':
      return texts.mealRow.checking
    case 'uncertain':
    case 'unverified':
      return texts.mealRow.unsure
    case 'refused':
      return texts.mealRow.refused
  }
}

/** Le lien de la petite ligne : son texte reste « Annuler », son nom dit ce qu'il retire. */
function CancelLink({ label, held = false, onClick, ref }: { label: string; held?: boolean; onClick: () => void; ref?: Ref<HTMLButtonElement> }) {
  return (
    <>
      {' '}
      <button ref={ref} type="button" className="lien min-h-6 px-1 text-encre" aria-label={label} aria-disabled={held || undefined} onClick={onClick}>
        {texts.mealRow.cancel}
      </button>
    </>
  )
}

type Action = { label: string; variant: ButtonVariant; act: () => void } | { label: string; held: true }

function action(state: Today, eaten: Eaten, openSoon: () => void): Action | undefined {
  const dessert = { label: texts.mealRow.dessert, variant: 'jaune', act: openSoon } as const
  switch (eaten.step?.name) {
    case 'sending':
    case 'checking':
      return { label: texts.mealRow.waiting, held: true }
    case 'pending':
      return dessert
    case 'uncertain':
    case 'refused':
      return { label: texts.mealRow.retry, variant: 'jaune', act: eaten.retry }
    case 'unverified':
      return { label: texts.mealRow.verify, variant: 'jaune', act: eaten.verify }
  }
  const { meal_row: row } = state
  if (row.state === 'planned' && row.dish?.portion_id != null) return { label: texts.mealRow.eat, variant: 'principal', act: eaten.eat }
  if (row.state === 'eaten' || row.state === 'other_noted') return dessert
}

/** Aucune route ne sert encore la photo d'un plat : il montre un carré de couleur à son initiale (le cas « plat sans photo »). */
function Picture({ row, stamp, pictureRef }: { row: MealRow; stamp: ReactNode; pictureRef: Ref<HTMLSpanElement> }) {
  if (row.state === 'other_noted' || row.state === 'other_planned') {
    return (
      <span aria-hidden="true" className={`${SQUARE} border-encre bg-jaune-pale`}>
        {texts.mealRow.estimateMark}
      </span>
    )
  }
  if (row.dish === null) {
    return (
      <span aria-hidden="true" className={`${SQUARE} border-dashed border-gris text-gris`}>
        {texts.mealRow.unknownMark}
      </span>
    )
  }
  return (
    <span ref={pictureRef} aria-hidden="true" className="relative shrink-0">
      <span data-dish-initial className={`${SQUARE} border-encre bg-rose-pale`}>
        {row.dish.name.charAt(0).toLocaleUpperCase('fr')}
      </span>
      {row.state === 'eaten' && <span className="absolute inset-0 grid place-items-center">{stamp}</span>}
    </span>
  )
}

/**
 * La ligne du repas ; avant la réponse, sa forme vide, sans un mot. Le tampon ne se pose en mouvement que sur le repas qu'on vient
 * de noter (`onStampArrive` lance alors la fête, depuis la photo) ; relu de P1, il est déjà posé.
 */
export function MealRowView({
  state,
  eaten,
  onStampArrive,
  actionRef,
  cancelRef,
}: {
  state: Today | undefined
  eaten: Eaten
  onStampArrive: (picture: HTMLElement) => void
  actionRef: Ref<HTMLButtonElement>
  cancelRef: Ref<HTMLButtonElement>
}) {
  const [soonOpen, setSoonOpen] = useState(false)
  const picture = useRef<HTMLSpanElement>(null)
  if (state === undefined) {
    return (
      <Block data-meal-row className="flex min-h-19 items-center gap-3 py-2 pr-3 pl-2">
        <span aria-hidden="true" className="squelette size-14.5 shrink-0" />
        <span aria-hidden="true" className="flex flex-auto flex-col gap-1.5">
          <span className="squelette h-3.5 w-16" />
          <span className="squelette h-5 w-44" />
        </span>
      </Block>
    )
  }
  const button = action(state, eaten, () => setSoonOpen(true))
  const line = stepLine(eaten.step)
  const shown = state.meal_row.last_entry
  const stamp =
    eaten.step?.name === 'noted' ? (
      <Stamp className={STAMP_PLACE} onArrive={() => picture.current && onStampArrive(picture.current)}>
        {texts.mealRow.stamp}
      </Stamp>
    ) : (
      <span className={`tampon ${STAMP_PLACE}`}>{texts.mealRow.stamp}</span>
    )
  return (
    <Block data-meal-row className="flex min-h-19 items-center gap-3 py-2 pr-3 pl-2">
      <Picture row={state.meal_row} stamp={stamp} pictureRef={picture} />
      <div className="flex min-w-0 flex-auto flex-col">
        <span className="text-note text-gris">
          {line ?? smallLine(state)}
          {/* Une annulation en attente n'a pas d'« Annuler » : elle part au retour du réseau, et la saisie reste à annuler sinon. */}
          {eaten.step?.name === 'pending' && eaten.step.write === 'note' && <CancelLink label={texts.mealRow.cancelMeal} onClick={eaten.withdraw} />}
          {line === undefined && shown !== null && (
            <CancelLink
              ref={cancelRef}
              label={shown.kind === 'addition' ? texts.mealRow.cancelDessert : texts.mealRow.cancelMeal}
              held={eaten.step?.name === 'sending'}
              onClick={eaten.cancelEntry}
            />
          )}
        </span>
        <span className="line-clamp-2 text-champ leading-[1.1] font-extrabold">{rowName(state.meal_row)}</span>
      </div>
      {button && (
        <Button
          ref={actionRef}
          size="petit"
          variant={'held' in button ? 'principal' : button.variant}
          pause={'held' in button}
          onClick={'held' in button ? undefined : button.act}
          className="shrink-0"
        >
          {button.label}
        </Button>
      )}
      <SoonSheet open={soonOpen} onClose={() => setSoonOpen(false)} />
    </Block>
  )
}
