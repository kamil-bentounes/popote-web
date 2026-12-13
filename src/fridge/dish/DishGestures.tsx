import type { Correction, DishDetail, DishPortion, GestureRequest } from '../../api/ressources/dish'
import type { MembreDuFoyer } from '../../api/ressources/foyer'
import { fridge } from '../../textes/fridge'
import { classes } from '../../ui/classes'
import { formatWeekdayIn, formatWeekdayNumber, shiftDay } from '../../week/days'
import { allows, buttonOf, type CorrectedField, type CorrectionOption, type GestureButton, type GestureChoice, type Opening } from './useGestureChoice'
import type { DishGestureState, Landing } from './useDishGesture'

const texts = fridge.gestures
const GESTURES = ['take_out', 'freeze', 'discard'] as const
/** « Corriger » ne remonte le jour de cuisson que d'une semaine au plus : au-delà, les parts seraient à jeter depuis longtemps. */
const EARLIER_DAYS = 6
const mealList = new Intl.ListFormat('fr', { type: 'conjunction' })

/** Les repas que ces parts quittent, chacun une fois, dans l'ordre de la semaine : « mardi soir et jeudi midi ». */
function mealsOf(portions: readonly DishPortion[], today: string): string {
  const meals = new Map<string, string>()
  for (const { planned_on } of portions) {
    if (planned_on === null) continue
    // Le jour, puis le midi avant le soir.
    meals.set(`${planned_on.day} ${planned_on.meal === 'lunch' ? 0 : 1}`, fridge.mealOn(formatWeekdayIn(today, planned_on.day), planned_on.meal))
  }
  return mealList.format([...meals].sort(([left], [right]) => left.localeCompare(right)).map(([, meal]) => meal))
}

/**
 * Ce que « Corriger quoi ? » offre (§ 9) : le jour de cuisson d'un plat cuisiné (un plat acheté n'en a pas), pour qui dans un foyer
 * de plusieurs, et « Il y en a moins » ; chacun seulement si une part le permet.
 */
function correctionsOf(dish: DishDetail['dish'], portions: readonly DishPortion[], members: readonly MembreDuFoyer[]): CorrectionOption[] {
  const correctable = portions.some((portion) => allows(portion, 'correct'))
  const options: CorrectionOption[] = []
  if (correctable && !dish.bought && dish.cooked_on !== null) options.push({ gesture: 'correct', field: 'cooked_on' })
  if (correctable && members.length > 1) options.push({ gesture: 'correct', field: 'for_person_id' })
  if (portions.some((portion) => allows(portion, 'remove'))) options.push({ gesture: 'remove' })
  return options
}

/** Les réponses d'une correction : les jours d'avant la cuisson, les plus proches d'abord ; ou tout le foyer, puis chacun. */
function targetsOf(field: CorrectedField, dish: DishDetail['dish'], members: readonly MembreDuFoyer[]): { key: string; text: string; correction: Correction }[] {
  if (field === 'for_person_id')
    return [
      { key: 'everyone', text: texts.forEveryone, correction: { for_person_id: null } },
      ...members.map((member) => ({ key: member.id, text: member.first_name ?? texts.forUnnamed, correction: { for_person_id: member.id } })),
    ]
  const { cooked_on } = dish
  if (cooked_on === null) return []
  return Array.from({ length: EARLIER_DAYS }, (_, index) => {
    const day = shiftDay(cooked_on, -(index + 1))
    return { key: day, text: formatWeekdayNumber(day), correction: { cooked_on: day } }
  })
}

interface DishGesturesProps {
  detail: DishDetail
  members: readonly MembreDuFoyer[]
  today: string
  choice: GestureChoice
  writing: DishGestureState
  land: (landing: Landing) => void
}

/**
 * Les gestes de la fiche (§ 9) : ceux qu'au moins une part permet, puis « Combien ? », qui dit avant d'écrire ce que le geste vide de la
 * semaine. « Corriger » demande d'abord quoi. La phrase de Popote dit ce qui est fait, ou pourquoi rien ne l'est.
 */
export function DishGestures({ detail, members, today, choice, writing, land }: DishGesturesProps) {
  const { dish, portions } = detail
  const open = (opening: Opening) => {
    writing.forget()
    choice.open(opening)
    land({ on: 'heading' })
  }
  const correct = () => {
    writing.forget()
    choice.correct()
    land({ on: 'heading' })
  }
  const corrections = correctionsOf(dish, portions, members)
  const offered = GESTURES.filter((gesture) => portions.some((portion) => allows(portion, gesture)))
  const message = writing.failure === 'uncertain' ? texts.write.uncertain : writing.failure === 'refused' ? texts.write.refused : writing.pending ? texts.write.pending : null
  return (
    <div className="flex flex-col gap-3">
      {/* Toujours là, même vide : une région qui naît avec son texte n'est pas toujours lue. */}
      <output data-landing="phrase" tabIndex={-1} className="text-texte empty:hidden">
        {message ??
          (writing.said && (
            <>
              <strong>{writing.said.strong}</strong>
              {writing.said.after}
            </>
          ))}
      </output>
      {(writing.undoable || writing.failure === 'uncertain') && (
        <div className="flex gap-3">
          {writing.failure === 'uncertain' && (
            <button type="button" className="bouton bouton--blanc bouton--petit" onClick={writing.retry}>
              {texts.write.retry}
            </button>
          )}
          {writing.undoable && (
            <button type="button" className="bouton bouton--blanc bouton--petit" onClick={writing.cancel}>
              {texts.undo}
            </button>
          )}
        </div>
      )}
      {choice.choice !== null ? (
        <HowMany opening={choice.choice} detail={detail} members={members} today={today} choice={choice} writing={writing} land={land} />
      ) : choice.correcting ? (
        <div className="flex flex-col gap-3">
          <h3 data-landing="heading" tabIndex={-1} className="font-titre text-titre-s">
            {texts.correctWhat}
          </h3>
          {corrections.map((option) => (
            <button key={buttonOf(option)} type="button" data-gesture={buttonOf(option)} className="bouton bouton--blanc" onClick={() => open(option)}>
              {texts.name[buttonOf(option)]}
            </button>
          ))}
          <BackButton choice={choice} land={land} to="correct" />
        </div>
      ) : (
        (offered.length > 0 || corrections.length > 0) && (
          <div className="grid grid-cols-2 gap-3">
            {offered.map((gesture) => (
              <button key={gesture} type="button" data-gesture={gesture} className="bouton bouton--blanc" onClick={() => open({ gesture })}>
                {texts.name[gesture]}
                {gesture === 'freeze' && portions.some((portion) => portion.allowed.freeze === 'check') && (
                  <>
                    {' '}
                    <span className="text-note text-gris">{fridge.toCheck}</span>
                  </>
                )}
              </button>
            ))}
            {corrections.length > 0 && (
              <button type="button" data-gesture="correct" className="bouton bouton--blanc" onClick={correct}>
                {texts.name.correct}
              </button>
            )}
          </div>
        )
      )}
    </div>
  )
}

/** « Retour » : une étape en arrière, le focus sur le bouton qui avait ouvert celle-ci. */
function BackButton({ choice, land, to }: { choice: GestureChoice; land: (landing: Landing) => void; to: GestureButton }) {
  return (
    <button
      type="button"
      className="bouton bouton--blanc"
      onClick={() => {
        choice.back()
        land({ on: 'gesture', button: to })
      }}
    >
      {texts.back}
    </button>
  )
}

type HowManyProps = DishGesturesProps & { opening: Opening }

function HowMany({ opening, detail, members, today, choice, writing, land }: HowManyProps) {
  const planned = choice.chosenPortions.filter((portion) => portion.planned_on !== null)
  const meals = mealsOf(planned, today)
  const request = (releasePlanned: boolean): GestureRequest | null => {
    const parts = choice.chosen
    if (parts === undefined) return null
    switch (opening.gesture) {
      case 'freeze':
        return { gesture: 'freeze', parts, releasePlanned }
      case 'correct':
        return choice.correction === null ? null : { gesture: 'correct', parts, correction: choice.correction }
      default:
        return { gesture: opening.gesture, parts }
    }
  }
  const send = (releasePlanned: boolean) => {
    const ready = request(releasePlanned)
    if (ready !== null) writing.send(ready)
  }
  const confirm = () => {
    if (opening.gesture === 'freeze' && planned.length > 0) {
      choice.ask()
      land({ on: 'question' })
    } else send(false)
  }
  // Un geste qui vide les repas prévus de ses parts le dit avant ; congeler le demande, corriger ne le sait pas d'avance.
  const leaves = (opening.gesture === 'discard' || opening.gesture === 'remove') && planned.length > 0
  return (
    <div className="flex flex-col gap-3">
      <h3 data-landing="heading" tabIndex={-1} className="font-titre text-titre-s">
        {texts.howMany}
      </h3>
      <div className="flex items-center justify-center gap-4">
        <button type="button" className="bouton bouton--blanc bouton--petit min-w-14 font-titre text-titre-s" aria-label={texts.less} aria-disabled={choice.count <= 1} onClick={choice.less}>
          −
        </button>
        <span aria-live="polite" className="min-w-10 text-center font-titre text-case">
          {choice.count}
        </span>
        <button type="button" className="bouton bouton--blanc bouton--petit min-w-14 font-titre text-titre-s" aria-label={texts.more} aria-disabled={choice.count >= choice.max} onClick={choice.more}>
          +
        </button>
      </div>
      {choice.selection.isError && choice.chosen === undefined ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-texte">{texts.unread}</p>
          <button type="button" className="bouton bouton--blanc bouton--petit" onClick={() => void choice.selection.refetch()}>
            {fridge.dish.retry}
          </button>
        </div>
      ) : choice.chosen === undefined ? (
        <div aria-hidden="true" className="squelette h-15" />
      ) : choice.chosen.length === 0 ? (
        <p className="text-texte">{texts.noneLeft}</p>
      ) : choice.asking ? (
        <>
          <p data-landing="question" tabIndex={-1} className="font-extrabold">
            {texts.askRelease(planned.length, meals)}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="bouton bouton--jaune" aria-busy={writing.busy} onClick={() => send(true)}>
              {texts.release}
            </button>
            <button type="button" className="bouton bouton--blanc" aria-busy={writing.busy} onClick={() => send(false)}>
              {texts.keep(planned.length)}
            </button>
          </div>
        </>
      ) : (
        <>
          {opening.gesture === 'correct' && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 font-extrabold">{texts.target[opening.field]}</legend>
              <div className="flex flex-wrap gap-2">
                {targetsOf(opening.field, detail.dish, members).map((target) => (
                  <button
                    key={target.key}
                    type="button"
                    aria-pressed={choice.isCorrection(target.correction)}
                    className={classes('bouton bouton--petit', choice.isCorrection(target.correction) ? 'bouton--jaune' : 'bouton--blanc')}
                    onClick={() => choice.choose(target.correction)}
                  >
                    {target.text}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {leaves && <p className="font-extrabold">{texts.leaves(planned.length, meals)}</p>}
          <button
            type="button"
            className="bouton bouton--jaune"
            aria-busy={writing.busy}
            aria-disabled={opening.gesture === 'correct' ? choice.correction === null : undefined}
            onClick={confirm}
          >
            {texts.confirm[opening.gesture](choice.count)}
          </button>
        </>
      )}
      <BackButton choice={choice} land={land} to={buttonOf(opening)} />
    </div>
  )
}
