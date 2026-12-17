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
 * mange pas là » : pour moi seul, ou pour l'autre s'il est seul choisi) ; sur un repas vide à deux, « Pour qui ? » dit d'abord pour
 * lesquels. « Déplacer » ferme la feuille pour qu'on touche le repas visé. Ce soir ou ce midi, si j'en suis, « + Manger autre chose en
 * plus » (§ 6.1) : les jours passés se notent depuis leur détail.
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
  // Une ligne sans carte à plusieurs (un repas vide pour les deux) n'a rien à changer de convives : « Pour qui ? » y choisit pour qui
  // part le choix suivant, eux tous d'abord.
  const choosesFor = entry.card === null && entry.personIds.length > 1
  const [forIds, setForIds] = useState(entry.personIds)
  const write = (from: string, persons: MealGuest[], dishNames?: ReadonlyMap<string, string>) => change.change(week, persons, from, dishNames)
  const all = (from: string, plan: GuestPlan) => write(from, guests(meal, forIds, plan))
  // Pendant qu'un changement part, le bouton qui l'a fait partir tourne, les autres attendent sans rond.
  const hold: Hold = (from) => ({ busy: change.sending === from, pause: change.busy && change.sending !== from })
  // « Je ne mange pas là » ne parle que de moi : sur une ligne à deux, l'autre garde son repas. Sur la ligne d'un autre, ou quand
  // « Pour qui ? » ne choisit que lui, le bouton le nomme.
  const mine = forIds.includes(week.me)
  const awayIds = mine ? [week.me] : forIds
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
          personIds={forIds}
          week={week}
          busy={change.busy}
          onChoose={(choice) => {
            // La part montrée est celle d'un seul convive : à deux, le serveur choisit celle de chacun.
            const plan: GuestPlan = { kind: 'portion', dish_id: choice.dish.dish_id, ...(forIds.length === 1 && { portion_id: choice.portion_id }) }
            write(`dish ${choice.dish.dish_id}`, guests(meal, forIds, plan), new Map([[choice.dish.dish_id, choice.dish.short_name]]))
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
        <OtherThing hold={hold} onChoose={(from, label) => all(from, { kind: 'other', label })} />
      </Panel>
    )
  }
  return (
    <Panel change={change}>
      <p className="bloc flex min-h-14 flex-col justify-center px-4 py-2">
        <span className="font-extrabold wrap-break-word hyphens-auto">{entry.text}</span>
        {entry.details.length > 0 && <span className="text-note text-gris">{entry.details.join(' · ')}</span>}
      </p>
      {choosesFor && (
        <ForWhomRow week={week} personIds={entry.personIds} pressed={(ids) => sameIds(ids, new Set(forIds))} hold={() => ({ busy: false, pause: change.busy })} onChoose={setForIds} />
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button ref={focusIfLeft('dishes')} variant="jaune" pause={change.busy} onClick={() => setView('dishes')}>
          {texts.meal.otherDish}
        </Button>
        <Button ref={focusIfLeft('other')} variant="blanc" pause={change.busy} onClick={() => setView('other')}>
          {texts.meal.otherThing}
        </Button>
        <Button variant="blanc" {...hold('away')} onClick={() => write('away', guests(meal, awayIds, { kind: 'away' }))}>
          {awayText}
        </Button>
        {(entry.kind === 'dish' || entry.kind === 'away') && (
          <Button variant="blanc" {...hold('clear')} onClick={() => all('clear', { kind: 'empty' })}>
            {texts.meal.clear}
          </Button>
        )}
        {entry.card !== null && (
          <Button variant="blanc" pause={change.busy} onClick={change.startMove}>
            {texts.meal.move}
          </Button>
        )}
      </div>
      {target.day === week.today && entry.personIds.includes(week.me) && (
        <Button ref={focusIfLeft('eatMore')} variant="blanc" pause={change.busy} onClick={() => setView('eatMore')}>
          {texts.eatMore.open}
        </Button>
      )}
      {target.together && entry.card !== null && <ForWhom week={week} target={target} card={entry.card} hold={hold} onChange={write} />}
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

type Hold = (from: string) => { busy: boolean; pause: boolean }

/** Les boutons de « Pour qui ? » : « Vous deux » (tous ceux de `personIds`), puis chacun d'eux ; `pressed` dit le choix en cours. */
function ForWhomRow({ week, personIds, pressed, hold, onChoose }: { week: Week; personIds: readonly string[]; pressed: (ids: readonly string[]) => boolean; hold: Hold; onChoose: (ids: readonly string[]) => void }) {
  const options = [
    { name: texts.meal.both, ids: personIds },
    ...week.people.filter((person) => personIds.includes(person.person_id)).map((person) => ({ name: person.first_name, ids: [person.person_id] })),
  ]
  return (
    <fieldset>
      <legend className="mb-2 font-extrabold">{texts.meal.forWhom}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(({ name, ids }) => (
          <Button key={name} size="petit" variant={pressed(ids) ? 'jaune' : 'blanc'} aria-pressed={pressed(ids)} {...hold(`for ${ids.join(' ')}`)} onClick={() => onChoose(ids)}>
            {name}
          </Button>
        ))}
      </div>
    </fieldset>
  )
}

const sameIds = (ids: readonly string[], others: ReadonlySet<string>) => ids.length === others.size && ids.every((id) => others.has(id))

/**
 * « Pour qui ? » d'une carte : retirer quelqu'un vide sa case (sa part redevient libre), l'ajouter lui donne le même plat ou le même mot.
 * Ceux qui restent partent aussi, avec leur plat (le serveur leur garde leur part) : leur version lue y est confrontée, et un changement
 * fait ailleurs depuis refuse tout plutôt que de laisser le repas sans personne.
 */
function ForWhom({ week, target, card, hold, onChange }: { week: Week; target: MealTarget; card: MealCard; hold: Hold; onChange: (from: string, persons: MealGuest[]) => void }) {
  const current = new Set(target.entry.personIds)
  const everyone = week.people.map((person) => person.person_id)
  const choose = (wanted: readonly string[]) => {
    if (sameIds(wanted, current)) return
    const kept = new Set(wanted)
    const persons = everyone.flatMap((personId): MealGuest[] => {
      if (kept.has(personId)) return guests(target.meal, [personId], samePlan(card))
      return current.has(personId) ? guests(target.meal, [personId], { kind: 'empty' }) : []
    })
    onChange(`for ${wanted.join(' ')}`, persons)
  }
  return <ForWhomRow week={week} personIds={everyone} pressed={(ids) => sameIds(ids, current)} hold={hold} onChoose={choose} />
}

/** « Un autre plat » : les plats qui ont une part libre et bonne pour ce repas, le frigo d'abord, chacun avec son mot d'urgence. */
function Dishes({ target, personIds, week, busy, onChoose }: { target: MealTarget; personIds: readonly string[]; week: Week; busy: boolean; onChoose: (choice: MealChoice) => void }) {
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

/**
 * « Autre chose » : « Resto », « Sandwich », « Chez des amis », ou un mot (bords retirés, 80 caractères au plus). Un mot trop long se
 * dit et ne part pas, plutôt que d'être coupé en silence au milieu d'un mot.
 */
function OtherThing({ hold, onChoose }: { hold: Hold; onChoose: (from: string, label: string) => void }) {
  const [word, setWord] = useState('')
  const label = word.trim()
  // Le serveur compte les caractères, pas les unités UTF-16 de `length` : un emoji en vaut un, et non deux.
  const tooLong = Array.from(label).length > WORD_MAX_LENGTH
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {texts.meal.suggestions.map((suggestion) => (
          <Button key={suggestion} variant="blanc" {...hold(`other ${suggestion}`)} onClick={() => onChoose(`other ${suggestion}`, suggestion)}>
            {suggestion}
          </Button>
        ))}
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (label !== '' && !tooLong) onChoose('word', label)
        }}
      >
        <Field
          label={texts.meal.word}
          autoComplete="off"
          // Une marge au-delà de la borne : un mot trop long se dit, plutôt que d'être coupé sans un mot au collage.
          maxLength={WORD_MAX_LENGTH * 2}
          erreur={tooLong ? texts.meal.wordTooLong : undefined}
          value={word}
          onChange={(event) => setWord(event.target.value)}
        />
        <Button type="submit" {...hold('word')} disabled={label === '' || tooLong}>
          {texts.meal.confirm}
        </Button>
      </form>
    </>
  )
}
