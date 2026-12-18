import { useQuery } from '@tanstack/react-query'
import { catchUpOptions, type MealOffer } from '../../api/ressources/catch-up'
import { correctionPreviewOptions, type Correction, type DishDetail, type DishPortion, type GestureRequest, type Meal } from '../../api/ressources/dish'
import type { MembreDuFoyer } from '../../api/ressources/foyer'
import { useMoi } from '../../api/ressources/moi'
import { todayOptions } from '../../api/ressources/today'
import { fridge } from '../../textes/fridge'
import { week } from '../../textes/week'
import { classes } from '../../ui/classes'
import { formatWeekdayIn, formatWeekdayNumber, shiftDay } from '../../week/days'
import { momentIn } from '../../week/meal/phrases'
import { mealsLeft } from '../phrases'
import {
  allows,
  buttonOf,
  type CorrectedField,
  type CorrectionOption,
  type CountedOpening,
  type GestureButton,
  type GestureChoice,
  type Opening,
} from './useGestureChoice'
import type { DishGestureState, Landing } from './useDishGesture'

const texts = fridge.gestures
const GESTURES = ['eat', 'take_out', 'freeze', 'discard', 'ate_expired'] as const
/** « Corriger » ne remonte le jour de cuisson que d'une semaine au plus : au-delà, les parts seraient à jeter depuis longtemps. */
const EARLIER_DAYS = 6
/** À jeter depuis 7 jours ou plus, une part n'a plus de repas où se noter : « Je l'ai mangée » la retire (§ 9). */
const NOTABLE_DAYS = 7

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
      {writing.offer !== null && (
        <PlaceOffer key={writing.offer.portion_id} offer={writing.offer} shortName={dish.short_name} members={members} today={today} writing={writing} />
      )}
      {choice.choice?.gesture === 'ate_expired' ? (
        <AteIt today={today} choice={choice} writing={writing} land={land} />
      ) : choice.choice !== null ? (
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
            {offered.map((gesture) => {
              // « à vérifier » passe sous le verbe : à côté, dans un demi-bouton de téléphone, les deux se coupaient en colonnes.
              const toCheck = gesture === 'freeze' && portions.some((portion) => portion.allowed.freeze === 'check')
              return (
                <button
                  key={gesture}
                  type="button"
                  data-gesture={gesture}
                  className={toCheck ? 'bouton bouton--blanc flex-col gap-0' : 'bouton bouton--blanc'}
                  onClick={() => open({ gesture })}
                >
                  {texts.name[gesture]}
                  {toCheck && (
                    <>
                      {' '}
                      <span className="text-note text-gris">{fridge.toCheck}</span>
                    </>
                  )}
                </button>
              )
            })}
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

interface PlaceOfferProps {
  offer: MealOffer
  shortName: string
  members: readonly MembreDuFoyer[]
  today: string
  writing: DishGestureState
}

/** « Sortie ! Je te la mets demain midi ? » (§ 4.6) : la part sortie sans repas se pose sur le repas vide proposé, ou reste libre. */
function PlaceOffer({ offer, shortName, members, today, writing }: PlaceOfferProps) {
  const when = momentIn(today, offer.day, offer.meal)
  const member = members.find(({ id }) => id === offer.person_id)
  const question = member?.is_me ? week.catchUp.offer(when, null) : member?.first_name ? week.catchUp.offer(when, member.first_name) : texts.placeUnnamed(when)
  return (
    <div className="flex flex-col gap-3">
      <p data-landing="question" tabIndex={-1} className="font-extrabold">
        {question}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" className="bouton bouton--jaune" aria-busy={writing.busy} onClick={() => writing.place(week.meal.moved(shortName, when, null))}>
          {week.catchUp.yes}
        </button>
        <button type="button" className="bouton bouton--blanc" aria-busy={writing.busy} onClick={writing.decline}>
          {week.catchUp.no}
        </button>
      </div>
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

/** Une lecture dont l'étape a besoin n'a pas abouti : la dire, et la relire. */
function ReadFailed({ text, retry }: { text: string; retry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-texte">{text}</p>
      <button type="button" className="bouton bouton--blanc bouton--petit" onClick={retry}>
        {fridge.dish.retry}
      </button>
    </div>
  )
}

const isMeal = (planned: DishPortion['planned_on'], meal: Meal) => planned !== null && planned.day === meal.day && planned.meal === meal.meal

type HowManyProps = DishGesturesProps & { opening: CountedOpening }

function HowMany({ opening, detail, members, today, choice, writing, land }: HowManyProps) {
  const eating = opening.gesture === 'eat'
  // « En manger une » note le repas qu'« Aujourd'hui » montre (§ 5), jamais déduit de l'heure : le bouton le dit, et c'est lui qui part.
  const shown = useQuery({ ...todayOptions, enabled: eating })
  const target: Meal | null = shown.data === undefined ? null : { day: shown.data.day, meal: shown.data.meal }
  // Les parts mangées au repas même où elles étaient prévues ne le quittent pas.
  const planned = choice.chosenPortions.flatMap(({ planned_on }) => (planned_on === null || (target !== null && isMeal(planned_on, target)) ? [] : [planned_on]))
  const meals = mealsLeft(planned, today, members)
  // Corriger le jour de cuisson vide les repas où une part serait déjà à jeter : le serveur le calcule sans rien écrire (§ 9).
  const cookedOn = choice.correction !== null && 'cooked_on' in choice.correction ? choice.correction.cooked_on : null
  const portionIds = choice.chosen?.map(({ portion_id }) => portion_id) ?? []
  const recooking = opening.gesture === 'correct' && cookedOn !== null && portionIds.length > 0
  const preview = useQuery({ ...correctionPreviewOptions(detail.dish.dish_id, portionIds, cookedOn ?? ''), enabled: recooking })
  // La correction attend l'aperçu pour le dire avant. Refusé, en panne ou hors ligne, il ne la retient pas : elle dira après ce qu'elle a vidé.
  const previewing = recooking && preview.isPending && preview.fetchStatus === 'fetching'
  const request = (releasePlanned: boolean): GestureRequest | null => {
    const parts = choice.chosen
    if (parts === undefined) return null
    switch (opening.gesture) {
      case 'eat':
        return target === null ? null : { gesture: 'eat', parts, meal: target }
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
    if (previewing) return
    if (opening.gesture === 'freeze' && planned.length > 0) {
      choice.ask()
      land({ on: 'question' })
    } else send(false)
  }
  // Un geste qui vide des repas prévus le dit avant : ceux de ses parts, ceux que la correction rendrait à jeter, ou ceux qu'une part
  // sortie ne tiendrait pas (le serveur le dit de chaque part) ; congeler le demande.
  const leaving =
    opening.gesture === 'correct'
      ? (preview.data ?? [])
      : opening.gesture === 'take_out'
        ? choice.chosenPortions.flatMap(({ planned_on, take_out_releases_meal }) => (take_out_releases_meal && planned_on !== null ? [planned_on] : []))
        : opening.gesture === 'eat' || opening.gesture === 'discard' || opening.gesture === 'remove'
          ? planned
          : []
  const failed =
    choice.selection.isError && choice.chosen === undefined
      ? { text: texts.unread, retry: () => void choice.selection.refetch() }
      : eating && shown.isError && target === null
        ? { text: texts.unreadMeals, retry: () => void shown.refetch() }
        : null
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
      {failed !== null ? (
        <ReadFailed {...failed} />
      ) : choice.chosen === undefined || (eating && target === null) ? (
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
              <legend className="mb-2 font-extrabold">{texts.target(opening.field, choice.count)}</legend>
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
          {previewing ? (
            <div aria-hidden="true" className="squelette h-6" />
          ) : (
            leaving.length > 0 && <p className="font-extrabold">{texts.leaves(leaving.length, mealsLeft(leaving, today, members))}</p>
          )}
          <button
            type="button"
            className="bouton bouton--jaune"
            aria-busy={writing.busy}
            aria-disabled={opening.gesture === 'correct' ? choice.correction === null || previewing : undefined}
            onClick={confirm}
          >
            {opening.gesture === 'eat' ? target !== null && texts.confirm.eat(choice.count, target.meal) : texts.confirm[opening.gesture](choice.count)}
          </button>
        </>
      )}
      <BackButton choice={choice} land={land} to={buttonOf(opening)} />
    </div>
  )
}

type AteItProps = Pick<DishGesturesProps, 'today' | 'choice' | 'writing' | 'land'>

/**
 * « Je l'ai mangée » (§ 9, § 10) : la part à jeter se note sur un repas passé, sans être comptée jetée. Liée à un repas pas noté, c'est
 * « Tu l'as mangée mercredi soir ? » (§ 4.4, règle 3) ; sinon, l'un des repas pas notés de la personne, et « Il y a plus longtemps »
 * quand elle est à jeter depuis assez longtemps pour n'en avoir plus aucun.
 */
function AteIt({ today, choice, writing, land }: AteItProps) {
  const portion = choice.chosenPortions[0]
  const linked = portion?.planned_on ?? null
  const send = (meal: Meal | null) => {
    if (portion !== undefined) writing.send({ gesture: 'ate_expired', parts: [{ portion_id: portion.portion_id, version: portion.version }], meal })
  }
  return (
    <div className="flex flex-col gap-3">
      <h3 data-landing="heading" tabIndex={-1} className="font-titre text-titre-s">
        {linked === null ? texts.ateWhen : texts.ateOn(fridge.mealOn(formatWeekdayIn(today, linked.day), linked.meal))}
      </h3>
      {portion === undefined ? (
        <p className="text-texte">{texts.noneLeft}</p>
      ) : linked !== null ? (
        <button type="button" className="bouton bouton--jaune" aria-busy={writing.busy} onClick={() => send(linked)}>
          {texts.ateYes}
        </button>
      ) : (
        <NotNotedMeals
          today={today}
          cookedOn={portion.cooked_on}
          longAgo={portion.due_on <= shiftDay(today, -NOTABLE_DAYS)}
          busy={writing.busy}
          send={send}
        />
      )}
      <BackButton choice={choice} land={land} to="ate_expired" />
    </div>
  )
}

type NotNotedMealsProps = { today: string; cookedOn: string | null; longAgo: boolean; busy: boolean; send: (meal: Meal | null) => void }

/**
 * Les repas pas notés de la personne, lus sur son rattrapage (§ 5.3), les plus récents d'abord (proposé) ; seulement ceux depuis que
 * le plat existe : l'API refuse une part mangée avant d'être cuisinée.
 */
function NotNotedMeals({ today, cookedOn, longAgo, busy, send }: NotNotedMealsProps) {
  const { data: me } = useMoi()
  const notNoted = useQuery(catchUpOptions(me.id))
  if (notNoted.isError && notNoted.data === undefined) return <ReadFailed text={texts.unreadMeals} retry={() => void notNoted.refetch()} />
  if (notNoted.data === undefined) return <div aria-hidden="true" className="squelette h-15" />
  const meals = notNoted.data.meals.filter(({ day }) => cookedOn === null || day >= cookedOn).toReversed()
  if (meals.length === 0 && !longAgo) return <p className="text-texte">{notNoted.data.meals.length === 0 ? texts.allNoted : texts.noneSince}</p>
  return (
    <div className="grid grid-cols-2 gap-3">
      {meals.map(({ day, meal }) => (
        <button key={`${day} ${meal}`} type="button" className="bouton bouton--blanc" aria-busy={busy} onClick={() => send({ day, meal })}>
          {fridge.mealOn(formatWeekdayIn(today, day), meal)}
        </button>
      ))}
      {longAgo && (
        <button type="button" className="bouton bouton--blanc" aria-busy={busy} onClick={() => send(null)}>
          {texts.ateEarlier}
        </button>
      )}
    </div>
  )
}
