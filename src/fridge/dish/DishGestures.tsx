import type { DishPortion, Gesture } from '../../api/ressources/dish'
import { fridge } from '../../textes/fridge'
import { formatWeekdayIn } from '../../week/days'
import { allows, type GestureChoice } from './useGestureChoice'
import type { DishGestureState, Landing } from './useDishGesture'

const texts = fridge.gestures
const GESTURES: readonly Gesture[] = ['take_out', 'freeze', 'discard']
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

interface DishGesturesProps {
  portions: readonly DishPortion[]
  today: string
  choice: GestureChoice
  writing: DishGestureState
  land: (landing: Landing) => void
}

/**
 * Les gestes de la fiche (§ 9) : ceux qu'au moins une part permet, puis « Combien ? », qui dit avant d'écrire ce que le geste vide de la
 * semaine. La phrase de Popote dit ce qui est fait, ou pourquoi rien ne l'est.
 */
export function DishGestures({ portions, today, choice, writing, land }: DishGesturesProps) {
  const open = (gesture: Gesture) => {
    writing.forget()
    choice.open(gesture)
    land({ on: 'heading' })
  }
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
      {choice.choice === null ? (
        offered.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            {offered.map((gesture) => (
              <button key={gesture} type="button" data-gesture={gesture} className="bouton bouton--blanc" onClick={() => open(gesture)}>
                {texts.name[gesture]}
                {gesture === 'freeze' && portions.some((portion) => portion.allowed.freeze === 'check') && (
                  <>
                    {' '}
                    <span className="text-note text-gris">{fridge.toCheck}</span>
                  </>
                )}
              </button>
            ))}
          </div>
        )
      ) : (
        <HowMany gesture={choice.choice.gesture} today={today} choice={choice} writing={writing} land={land} />
      )}
    </div>
  )
}

type HowManyProps = Omit<DishGesturesProps, 'portions'> & { gesture: Gesture }

function HowMany({ gesture, today, choice, writing, land }: HowManyProps) {
  const planned = choice.chosenPortions.filter((portion) => portion.planned_on !== null)
  const meals = mealsOf(planned, today)
  const send = (releasePlanned: boolean) => {
    if (choice.chosen !== undefined) writing.send({ gesture, parts: choice.chosen, releasePlanned })
  }
  const confirm = () => {
    if (gesture === 'freeze' && planned.length > 0) {
      choice.ask()
      land({ on: 'question' })
    } else send(false)
  }
  const back = () => {
    choice.close()
    land({ on: 'gesture', gesture })
  }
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
          {gesture === 'discard' && planned.length > 0 && <p className="font-extrabold">{texts.leaves(planned.length, meals)}</p>}
          <button type="button" className="bouton bouton--jaune" aria-busy={writing.busy} onClick={confirm}>
            {texts.confirm[gesture](choice.count)}
          </button>
        </>
      )}
      <button type="button" className="bouton bouton--blanc" onClick={back}>
        {texts.back}
      </button>
    </div>
  )
}
