import { useQuery } from '@tanstack/react-query'
import { useCallback, useState, type ReactNode } from 'react'
import { mealChoicesOptions, type GuestPlan, type MealChoice, type MealGuest } from '../../api/ressources/meals'
import type { MealCard, Week, WeekMeal } from '../../api/ressources/week'
import { urgencyWord } from '../../fridge/phrases'
import { etats } from '../../textes/etats'
import { week as texts } from '../../textes/week'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { Sheet } from '../../ui/Sheet'
import { classes } from '../../ui/classes'
import { focusOnMount } from '../../ui/focusOnMount'
import { EatMore } from '../eat-more/EatMore'
import { momentIn } from './phrases'
import { versionOf, type MealChangeState, type MealTarget } from './useMealChange'
import { WriteLine } from './WriteLine'

const WORD_MAX_LENGTH = 80

type View = 'choices' | 'dishes' | 'other' | 'eatMore'

/** Le même plan pour chacun des convives, avec la version de sa case lue : le serveur refuse tout si l'une a bougé depuis. */
const guests = (meal: WeekMeal, personIds: readonly string[], plan: GuestPlan): MealGuest[] =>
  personIds.map((personId) => ({ person_id: personId, slot_version: versionOf(meal, personId), plan }))

/** Ce qu'on donne à un convive ajouté à une carte : le même plat (le serveur choisit sa part), ou le même mot. */
const samePlan = (card: MealCard): GuestPlan => (card.kind === 'portion' ? { kind: 'portion', dish_id: card.dish_id } : { kind: 'other', label: card.text })

/**
 * La feuille d'un repas (§ 5.2), au nom du moment (« Mardi soir ») : ce qui y est prévu, puis « Un autre plat », « Autre chose », « Je ne
 * mange pas là », « Vider », « Déplacer » et « Pour qui ? ». Chaque choix écrit aussitôt, pour les convives de la ligne touchée (« Je ne
 * mange pas là » : pour moi seul) ; « Déplacer » ferme la feuille pour qu'on touche le repas visé. Ce soir ou ce midi, si j'en suis,
 * « + Manger autre chose en plus » (§ 6.1) : les jours passés se notent depuis leur détail.
 */
export function MealSheet({ week, change }: { week: Week; change: MealChangeState }) {
  const { target } = change
  // Aucun repas touché encore. Ensuite, la cible reste le temps que la feuille glisse et se ferme.
  if (target === null) return null
  return (
    <Sheet open={change.open} onClose={change.dismiss} afterClose={change.afterClose} title={texts.capitalized(momentIn(week.today, target.day, target.meal.meal))}>
      <MealChoices week={week} target={target} change={change} />
    </Sheet>
  )
}

function MealChoices({ week, target, change }: { week: Week; target: MealTarget; change: MealChangeState }) {
  const [view, setView] = useState<View>('choices')
  // La vue quittée par « Retour » : le bouton qui l'avait ouverte reprend le focus, que le changement de vue rendrait au corps de la page.
  const [left, setLeft] = useState<View | null>(null)
  const focusIfLeft = (opened: View) => (left === opened ? focusOnMount : undefined)
  const { meal, entry } = target
  const write = (persons: MealGuest[], dishNames?: ReadonlyMap<string, string>) => change.change(week, persons, dishNames)
  const all = (plan: GuestPlan) => write(guests(meal, entry.personIds, plan))
  // « Je ne mange pas là » ne parle que de moi : sur une ligne à deux, l'autre garde son repas. Sur la ligne d'un autre, le bouton
  // le nomme.
  const mine = entry.personIds.includes(week.me)
  const awayIds = mine ? [week.me] : entry.personIds
  const awayNames = week.people.filter((person) => awayIds.includes(person.person_id)).map((person) => person.first_name)
  const awayText = mine ? texts.meal.away : texts.meal.awayFor(awayNames)
  const back = () => {
    setLeft(view)
    setView('choices')
  }

  if (view === 'dishes') {
    return (
      <Panel change={change} onBack={back}>
        <Dishes
          target={target}
          week={week}
          busy={change.busy}
          onChoose={(choice) => {
            // La part montrée est celle d'un seul convive : à deux, le serveur choisit celle de chacun.
            const plan: GuestPlan = { kind: 'portion', dish_id: choice.dish.dish_id, ...(entry.personIds.length === 1 && { portion_id: choice.portion_id }) }
            write(guests(meal, entry.personIds, plan), new Map([[choice.dish.dish_id, choice.dish.short_name]]))
          }}
        />
      </Panel>
    )
  }
  if (view === 'eatMore') {
    const eatMoreTarget = { today: week.today, me: week.me, people: week.people, day: target.day, meal: meal.meal }
    return <EatMore target={eatMoreTarget} onBack={back} onDone={change.close} />
  }
  if (view === 'other') {
    return (
      <Panel change={change} onBack={back}>
        <OtherThing busy={change.busy} onChoose={(label) => all({ kind: 'other', label })} />
      </Panel>
    )
  }
  return (
    <Panel change={change}>
      <p className="bloc flex min-h-14 flex-col justify-center px-4 py-2">
        <span className="font-extrabold">{entry.text}</span>
        {entry.details.length > 0 && <span className="text-note text-gris">{entry.details.join(' · ')}</span>}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button ref={focusIfLeft('dishes')} variant="jaune" onClick={() => setView('dishes')}>
          {texts.meal.otherDish}
        </Button>
        <Button ref={focusIfLeft('other')} variant="blanc" onClick={() => setView('other')}>
          {texts.meal.otherThing}
        </Button>
        <Button variant="blanc" busy={change.busy} onClick={() => write(guests(meal, awayIds, { kind: 'away' }))}>
          {awayText}
        </Button>
        {(entry.kind === 'dish' || entry.kind === 'away') && (
          <Button variant="blanc" busy={change.busy} onClick={() => all({ kind: 'empty' })}>
            {texts.meal.clear}
          </Button>
        )}
        {entry.card !== null && (
          <Button variant="blanc" busy={change.busy} onClick={change.startMove}>
            {texts.meal.move}
          </Button>
        )}
      </div>
      {target.day === week.today && entry.personIds.includes(week.me) && (
        <Button ref={focusIfLeft('eatMore')} variant="blanc" onClick={() => setView('eatMore')}>
          {texts.eatMore.open}
        </Button>
      )}
      {target.together && entry.card !== null && <ForWhom week={week} target={target} card={entry.card} busy={change.busy} onChange={write} />}
    </Panel>
  )
}

/** Le cadre commun : le retour aux choix, qui prend le focus quand la vue s'ouvre, ce qu'on y fait, puis la ligne de l'écriture. */
function Panel({ change, onBack, children }: { change: MealChangeState; onBack?: () => void; children: ReactNode }) {
  return (
    <div className="mt-3 flex flex-col gap-3">
      {onBack && (
        <Button ref={focusOnMount} variant="blanc" size="petit" className="self-start" onClick={onBack}>
          {texts.meal.back}
        </Button>
      )}
      {children}
      <WriteLine change={change} />
    </div>
  )
}

/** « Pour qui ? » : retirer quelqu'un vide sa case (sa part redevient libre), l'ajouter lui donne le même plat ou le même mot. */
function ForWhom({ week, target, card, busy, onChange }: { week: Week; target: MealTarget; card: MealCard; busy: boolean; onChange: (persons: MealGuest[]) => void }) {
  const current = new Set(target.entry.personIds)
  const everyone = week.people.map((person) => person.person_id)
  const options = [
    { name: texts.meal.both, ids: everyone },
    ...week.people.map((person) => ({ name: person.first_name, ids: [person.person_id] })),
  ]
  const choose = (wanted: readonly string[]) => {
    const kept = new Set(wanted)
    const persons = everyone.flatMap((personId): MealGuest[] => {
      if (current.has(personId) && !kept.has(personId)) return guests(target.meal, [personId], { kind: 'empty' })
      if (!current.has(personId) && kept.has(personId)) return guests(target.meal, [personId], samePlan(card))
      return []
    })
    if (persons.length > 0) onChange(persons)
  }
  return (
    <fieldset>
      <legend className="mb-2 font-extrabold">{texts.meal.forWhom}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(({ name, ids }) => {
          const pressed = ids.length === current.size && ids.every((id) => current.has(id))
          return (
            <Button key={name} size="petit" variant={pressed ? 'jaune' : 'blanc'} aria-pressed={pressed} busy={busy} onClick={() => choose(ids)}>
              {name}
            </Button>
          )
        })}
      </div>
    </fieldset>
  )
}

/** « Un autre plat » : les plats qui ont une part libre et bonne pour ce repas, le frigo d'abord, chacun avec son mot d'urgence. */
function Dishes({ target, week, busy, onChoose }: { target: MealTarget; week: Week; busy: boolean; onChoose: (choice: MealChoice) => void }) {
  const { personIds } = target.entry
  // La part proposée est celle d'un convive : moi si j'en suis, sinon l'autre.
  const personId = personIds.includes(week.me) ? week.me : personIds[0]!
  const choices = useQuery(mealChoicesOptions(target.day, target.meal.meal, personId))
  const [retried, setRetried] = useState(false)
  // La réponse emporte « Réessayer » : ce qui le remplace prend le focus, une fois.
  const replacing = useCallback((node: HTMLElement | null) => void (retried && node?.focus()), [retried])
  if (choices.isPending) return <p className="text-note">{etats.chargement}</p>
  if (choices.isError) {
    return (
      <>
        <p>{texts.meal.dishesUnread}</p>
        <Button
          variant="blanc"
          busy={choices.isFetching}
          onClick={() => {
            setRetried(true)
            void choices.refetch()
          }}
        >
          {texts.write.retry}
        </Button>
      </>
    )
  }
  if (choices.data.choices.length === 0) {
    return (
      <p ref={replacing} tabIndex={-1} className="outline-none">
        {texts.meal.noDish}
      </p>
    )
  }
  return (
    <ul ref={replacing} tabIndex={-1} className="flex flex-col gap-2 outline-none">
      {choices.data.choices.map((choice) => {
        const takeOut = choice.still_frozen
          ? texts.label.still_frozen
          : choice.take_out_on === null
            ? null
            : texts.label.toTakeOut(momentIn(week.today, choice.take_out_on, 'dinner'))
        const details = [urgencyWord(choice.urgency), takeOut, texts.meal.portions(choice.portions)].filter((detail): detail is string => detail !== null)
        return (
          <li key={choice.dish.dish_id}>
            <button
              type="button"
              aria-disabled={busy || undefined}
              onClick={() => !busy && onChoose(choice)}
              className={classes('bloc flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left', busy && 'opacity-60')}
            >
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-petit border-2 border-encre bg-jaune-pale font-extrabold">
                {choice.dish.short_name.charAt(0).toUpperCase()}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="font-extrabold break-words">{choice.dish.short_name}</span> <span className="text-note text-gris">{details.join(', ')}</span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** « Autre chose » : « Resto », « Sandwich », « Chez des amis », ou un mot (bords retirés, 80 signes au plus). */
function OtherThing({ busy, onChoose }: { busy: boolean; onChoose: (label: string) => void }) {
  const [word, setWord] = useState('')
  const label = word.trim()
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {texts.meal.suggestions.map((suggestion) => (
          <Button key={suggestion} variant="blanc" busy={busy} onClick={() => onChoose(suggestion)}>
            {suggestion}
          </Button>
        ))}
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (label !== '') onChoose(label)
        }}
      >
        <Field label={texts.meal.word} autoComplete="off" maxLength={WORD_MAX_LENGTH} value={word} onChange={(event) => setWord(event.target.value)} />
        <Button type="submit" busy={busy} disabled={label === ''}>
          {texts.meal.confirm}
        </Button>
      </form>
    </>
  )
}
